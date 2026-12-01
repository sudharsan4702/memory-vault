import { BlurView } from 'expo-blur';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
  type AppStateStatus,
} from 'react-native';

import { Palette } from '../constants/theme';
import {
  getAutoLockMs,
  getClipboardAutoClearSec,
} from '../db/repositories/vaultMetaRepo';
import { isAutoLockSuppressed } from '../security/autoLockGuard';
import {
  createNewVault,
  hasVaultPin,
  isVaultInitialized,
  lockVaultSession,
  setVaultPinChallengeHandler,
  unlockExistingVault,
  unlockVaultWithRecoveryKey,
  verifyVaultPin,
  type VaultSession,
} from '../security/vaultSession';
import { clearSessionAvatarCache } from '../services/fileService';
import { clearSensitiveClipboard } from '../utils/clipboard';

export type VaultStatus = 'loading' | 'uninitialized' | 'locked' | 'unlocked';
export type DataRefreshScope = 'people' | 'documents' | 'canvas' | 'timeline';

export interface DataRevisions {
  people: number;
  documents: number;
  canvas: number;
  timeline: number;
}

interface VaultContextValue {
  status: VaultStatus;
  session: VaultSession | null;
  pinEnabled: boolean;
  isPrivacyCurtainActive: boolean;
  autoLockMs: number;
  clipboardClearSec: number;
  pendingRecoveryKey: string | null;
  errorMessage: string | null;
  dataRevision: number;
  revisions: DataRevisions;
  notifyDataChanged: (scope?: 'all' | DataRefreshScope | DataRefreshScope[]) => void;
  reloadVaultPreferences: () => Promise<void>;
  initializeVault: () => Promise<void>;
  acknowledgeRecoveryKey: () => void;
  unlockVault: (pinOverride?: string) => Promise<void>;
  unlockWithRecovery: (recoveryKey: string) => Promise<void>;
  lockVault: () => Promise<void>;
  refreshAfterRestore: () => Promise<void>;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<VaultStatus>('loading');
  const [session, setSession] = useState<VaultSession | null>(null);
  const [pinEnabled, setPinEnabled] = useState(false);
  const [isPrivacyCurtainActive, setIsPrivacyCurtainActive] = useState(false);
  const [autoLockMs, setAutoLockMs] = useState(120_000);
  const [clipboardClearSec, setClipboardClearSec] = useState(30);
  const [pendingRecoveryKey, setPendingRecoveryKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [dataRevision, setDataRevision] = useState(0);
  const [revisions, setRevisions] = useState<DataRevisions>({
    people: 0,
    documents: 0,
    canvas: 0,
    timeline: 0,
  });

  const sessionRef = useRef<VaultSession | null>(null);
  const sessionEpochRef = useRef(0);
  const autoLockMsRef = useRef(120_000);
  const backgroundedAtRef = useRef<number | null>(null);
  const backgroundLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];
  const [pinPrompt, setPinPrompt] = useState<{ message: string } | null>(null);
  const [pinChallengeInput, setPinChallengeInput] = useState('');
  const [pinChallengeError, setPinChallengeError] = useState<string | null>(null);
  const pinChallengeResolverRef = useRef<((ok: boolean) => void) | null>(null);

  const finishPinChallenge = useCallback((ok: boolean) => {
    const resolver = pinChallengeResolverRef.current;
    pinChallengeResolverRef.current = null;
    setPinPrompt(null);
    setPinChallengeInput('');
    setPinChallengeError(null);
    resolver?.(ok);
  }, []);

  useEffect(() => {
    setVaultPinChallengeHandler((message) => {
      if (pinChallengeResolverRef.current) {
        pinChallengeResolverRef.current(false);
        pinChallengeResolverRef.current = null;
      }
      setPinChallengeInput('');
      setPinChallengeError(null);
      setPinPrompt({ message });
      return new Promise<boolean>((resolve) => {
        pinChallengeResolverRef.current = resolve;
      });
    });
    return () => {
      setVaultPinChallengeHandler(null);
      pinChallengeResolverRef.current?.(false);
      pinChallengeResolverRef.current = null;
    };
  }, []);

  useEffect(() => {
    autoLockMsRef.current = autoLockMs;
  }, [autoLockMs]);

  const clearBackgroundTimer = useCallback(() => {
    if (backgroundLockTimerRef.current) {
      clearTimeout(backgroundLockTimerRef.current);
      backgroundLockTimerRef.current = null;
    }
  }, []);

  const notifyDataChanged = useCallback(
    (scope: 'all' | DataRefreshScope | DataRefreshScope[] = 'all') => {
      setDataRevision((n) => n + 1);
      setRevisions((prev) => {
        if (scope === 'all') {
          return {
            people: prev.people + 1,
            documents: prev.documents + 1,
            canvas: prev.canvas + 1,
            timeline: prev.timeline + 1,
          };
        }
        const scopes = Array.isArray(scope) ? scope : [scope];
        const next = { ...prev };
        for (const s of scopes) {
          next[s] = next[s] + 1;
        }
        return next;
      });
    },
    []
  );

  const loadSessionPreferences = useCallback(async (activeSession: VaultSession) => {
    const [lockMs, clearSec, pinOn] = await Promise.all([
      getAutoLockMs(activeSession.db),
      getClipboardAutoClearSec(activeSession.db),
      hasVaultPin(),
    ]);
    setAutoLockMs(lockMs);
    autoLockMsRef.current = lockMs;
    setClipboardClearSec(clearSec);
    setPinEnabled(pinOn);
  }, []);

  const checkInit = useCallback(async () => {
    try {
      const [initialized, pinOn] = await Promise.all([isVaultInitialized(), hasVaultPin()]);
      setPinEnabled(pinOn);
      setStatus(initialized ? 'locked' : 'uninitialized');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to inspect vault state');
      setStatus('locked');
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [initialized, pinOn] = await Promise.all([isVaultInitialized(), hasVaultPin()]);
        if (!active) return;
        setPinEnabled(pinOn);
        setStatus(initialized ? 'locked' : 'uninitialized');
      } catch (err) {
        if (active) {
          setErrorMessage(err instanceof Error ? err.message : 'Failed to inspect vault state');
          setStatus('locked');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const reloadVaultPreferences = useCallback(async () => {
    if (!sessionRef.current) return;
    await loadSessionPreferences(sessionRef.current);
  }, [loadSessionPreferences]);

  const lockVault = useCallback(async () => {
    finishPinChallenge(false);
    sessionEpochRef.current += 1;
    clearBackgroundTimer();
    backgroundedAtRef.current = null;
    clearSessionAvatarCache();
    void clearSensitiveClipboard();

    const current = sessionRef.current;
    sessionRef.current = null;

    // Transition status synchronously with clearing session so mounted protected routes
    // unmount before any render can call useActiveSession() with session === null.
    setPendingRecoveryKey(null);
    setStatus('locked');
    setSession(null);

    // Yield a microtask before closing DB so unmounting screens finish cleanly.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await lockVaultSession(current);
    const [initialized, pinOn] = await Promise.all([isVaultInitialized(), hasVaultPin()]);
    setPinEnabled(pinOn);
    setStatus(initialized ? 'locked' : 'uninitialized');
  }, [clearBackgroundTimer, finishPinChallenge]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'inactive' || nextState === 'background') {
        if (!isAutoLockSuppressed()) {
          setIsPrivacyCurtainActive(true);
        }
        if (nextState === 'background') {
          if (isAutoLockSuppressed()) return;
          if (backgroundedAtRef.current === null) {
            backgroundedAtRef.current = Date.now();
          }
          const limit = autoLockMsRef.current;
          if (limit >= 0 && sessionRef.current) {
            clearBackgroundTimer();
            if (limit === 0) {
              void lockVault();
            } else {
              backgroundLockTimerRef.current = setTimeout(() => {
                if (!isAutoLockSuppressed() && sessionRef.current) {
                  void lockVault();
                }
              }, limit);
            }
          }
        }
      } else if (nextState === 'active') {
        clearBackgroundTimer();
        setIsPrivacyCurtainActive(false);
        const bgAt = backgroundedAtRef.current;
        backgroundedAtRef.current = null;
        if (isAutoLockSuppressed()) return;

        const limit = autoLockMsRef.current;
        if (
          bgAt &&
          limit >= 0 &&
          Date.now() - bgAt > limit &&
          sessionRef.current
        ) {
          void lockVault();
        }
      }
    });
    return () => {
      clearBackgroundTimer();
      sub.remove();
    };
  }, [clearBackgroundTimer, lockVault]);

  const activateSession = useCallback(
    async (newSession: VaultSession, myEpoch: number, recoveryKey?: string) => {
      if (sessionEpochRef.current !== myEpoch) {
        await lockVaultSession(newSession);
        return;
      }
      const prev = sessionRef.current;
      sessionRef.current = newSession;
      await loadSessionPreferences(newSession);
      if (sessionEpochRef.current !== myEpoch) {
        sessionRef.current = null;
        await lockVaultSession(newSession);
        return;
      }
      if (prev && prev !== newSession) {
        await lockVaultSession(prev);
      }
      setSession(newSession);
      if (recoveryKey) {
        setPendingRecoveryKey(recoveryKey);
      }
      setStatus('unlocked');
    },
    [loadSessionPreferences]
  );

  const initializeVault = useCallback(async () => {
    setErrorMessage(null);
    const myEpoch = ++sessionEpochRef.current;
    try {
      const { session: newSession, formattedRecoveryKey } = await createNewVault();
      await activateSession(newSession, myEpoch, formattedRecoveryKey);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create vault');
    }
  }, [activateSession]);

  const acknowledgeRecoveryKey = useCallback(() => {
    setPendingRecoveryKey(null);
  }, []);

  const unlockVault = useCallback(
    async (pinOverride?: string) => {
      setErrorMessage(null);
      const myEpoch = ++sessionEpochRef.current;
      try {
        const active = await unlockExistingVault(pinOverride);
        await activateSession(active, myEpoch);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to unlock vault');
      }
    },
    [activateSession]
  );

  const unlockWithRecovery = useCallback(
    async (recoveryKey: string) => {
      setErrorMessage(null);
      const myEpoch = ++sessionEpochRef.current;
      try {
        const active = await unlockVaultWithRecoveryKey(recoveryKey);
        await activateSession(active, myEpoch);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Invalid recovery key');
      }
    },
    [activateSession]
  );

  const refreshAfterRestore = useCallback(async () => {
    await lockVault();
    await checkInit();
  }, [checkInit, lockVault]);

  return (
    <VaultContext.Provider
      value={{
        status,
        session,
        pinEnabled,
        isPrivacyCurtainActive,
        autoLockMs,
        clipboardClearSec,
        pendingRecoveryKey,
        errorMessage,
        dataRevision,
        revisions,
        notifyDataChanged,
        reloadVaultPreferences,
        initializeVault,
        acknowledgeRecoveryKey,
        unlockVault,
        unlockWithRecovery,
        lockVault,
        refreshAfterRestore,
      }}>
      {children}
      {pinPrompt ? (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={() => finishPinChallenge(false)}>
          <KeyboardAvoidingView
            style={pinStyles.backdrop}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <View style={[pinStyles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Text style={[pinStyles.title, { color: t.text }]}>Confirm Vault PIN</Text>
              <Text style={{ color: t.textSecondary, fontSize: 13 }}>{pinPrompt.message}</Text>
              <TextInput
                value={pinChallengeInput}
                onChangeText={(txt) => {
                  setPinChallengeInput(txt.replace(/\D/g, '').slice(0, 8));
                  setPinChallengeError(null);
                }}
                placeholder="Enter Vault PIN"
                placeholderTextColor={t.textMuted}
                keyboardType="number-pad"
                secureTextEntry
                autoFocus
                style={[
                  pinStyles.input,
                  { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                ]}
              />
              {pinChallengeError ? (
                <Text style={{ color: t.danger, fontSize: 12.5 }}>{pinChallengeError}</Text>
              ) : null}
              <View style={pinStyles.actions}>
                <Pressable
                  onPress={() => finishPinChallenge(false)}
                  style={[pinStyles.btn, { backgroundColor: t.surfaceMuted }]}>
                  <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    const ok = await verifyVaultPin(pinChallengeInput);
                    if (ok) {
                      finishPinChallenge(true);
                    } else {
                      setPinChallengeError('Incorrect PIN');
                    }
                  }}
                  style={[pinStyles.btn, { backgroundColor: t.accent }]}>
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Confirm</Text>
                </Pressable>
              </View>
            </View>
            {isPrivacyCurtainActive ? (
              <BlurView intensity={95} tint={scheme} style={StyleSheet.absoluteFill} />
            ) : null}
          </KeyboardAvoidingView>
        </Modal>
      ) : null}
    </VaultContext.Provider>
  );
}

const pinStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
    gap: 10,
  },
  title: { fontSize: 16, fontWeight: '700' },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    letterSpacing: 3,
    textAlign: 'center',
  },
  actions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  btn: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
});

export function useVault(): VaultContextValue {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error('useVault must be used within VaultProvider');
  return ctx;
}

export function useActiveSession(): VaultSession {
  const { session } = useVault();
  if (!session) throw new Error('Vault is locked');
  return session;
}
