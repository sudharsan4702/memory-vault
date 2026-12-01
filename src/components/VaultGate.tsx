import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Palette, TabularNums } from '@/constants/theme';
import { runWithAutoLockSuppressed } from '@/security/autoLockGuard';
import { hasBiometricOrDeviceAuth } from '@/security/vaultSession';
import { restoreFromEncryptedBackup } from '@/services/backupAndAuditService';
import { useVault } from '@/state/VaultContext';
import { copyTextToClipboard } from '@/utils/clipboard';
import { triggerSuccessHaptic } from '@/utils/haptics';

export function VaultGate() {
  const {
    status,
    pinEnabled,
    pendingRecoveryKey,
    clipboardClearSec,
    errorMessage,
    initializeVault,
    acknowledgeRecoveryKey,
    unlockVault,
    unlockWithRecovery,
    refreshAfterRestore,
  } = useVault();

  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [pinInput, setPinInput] = useState('');
  const [showRecoveryInput, setShowRecoveryInput] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [biometricsAvailable, setBiometricsAvailable] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const auth = await hasBiometricOrDeviceAuth();
      if (active) {
        setBiometricsAvailable(auth.hasHardware && auth.isEnrolled);
      }
    })();
    return () => {
      active = false;
    };
  }, [status]);

  const handleRestoreBackup = async () => {
    try {
      const picked = await runWithAutoLockSuppressed(() =>
        DocumentPicker.getDocumentAsync({
          copyToCacheDirectory: true,
          multiple: false,
        })
      );
      if (picked.canceled || !picked.assets.length) return;
      const uri = picked.assets[0].uri;

      if (!recoveryInput.trim()) {
        Alert.alert(
          'Recovery Key Required',
          'Enter your Recovery Key first, then pick your .mvault backup file to restore.'
        );
        setShowRecoveryInput(true);
        return;
      }

      setBusy(true);
      await restoreFromEncryptedBackup({
        archiveUri: uri,
        recoveryKeyInput: recoveryInput.trim(),
      });
      await refreshAfterRestore();
      triggerSuccessHaptic();
      Alert.alert('Vault Restored', 'Your encrypted backup was verified and restored.');
    } catch (err) {
      Alert.alert('Restore Failed', err instanceof Error ? err.message : 'Unable to restore backup');
    } finally {
      setBusy(false);
    }
  };

  if (status === 'loading') {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: t.background }]}>
        <ActivityIndicator size="large" color={t.accent} />
        <Text style={[styles.subtle, { color: t.textSecondary }]}>Opening Memory Vault…</Text>
      </SafeAreaView>
    );
  }

  if (status === 'unlocked' && pendingRecoveryKey) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: t.background }]}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={[styles.iconBadge, { backgroundColor: t.warningSoft }]}>
            <Ionicons name="key-outline" size={24} color={t.warning} />
          </View>
          <Text style={[styles.title, { color: t.text }]}>Save Your Backup Key</Text>
          <Text style={[styles.body, { color: t.textSecondary }]}>
            Memory Vault stays 100% private on this device with no cloud account. Save this key in
            a password manager or somewhere safe in case you ever switch phones:
          </Text>
          <View style={[styles.keyBox, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Text selectable style={[styles.keyText, TabularNums, { color: t.text }]}>
              {pendingRecoveryKey}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              void copyTextToClipboard(pendingRecoveryKey, true, clipboardClearSec).then(() => {
                triggerSuccessHaptic();
                setCopiedKey(true);
              });
            }}
            style={[
              styles.copyKeyButton,
              {
                backgroundColor: copiedKey ? t.accentSoft : t.surface,
                borderColor: copiedKey ? t.accent : t.border,
              },
            ]}>
            <Ionicons
              name={copiedKey ? 'checkmark-circle-outline' : 'copy-outline'}
              size={16}
              color={copiedKey ? t.accentText : t.text}
            />
            <Text
              style={[
                styles.secondaryButtonText,
                { color: copiedKey ? t.accentText : t.text },
              ]}>
              {copiedKey
                ? clipboardClearSec > 0
                  ? `Copied · clears in ${clipboardClearSec}s`
                  : 'Copied Recovery Key'
                : 'Copy Recovery Key'}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              triggerSuccessHaptic();
              setCopiedKey(false);
              acknowledgeRecoveryKey();
            }}
            style={[styles.primaryButton, { backgroundColor: t.accent }]}>
            <Text style={styles.primaryButtonText}>I Saved My Backup Key</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (status === 'unlocked') {
    return null;
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: t.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={[styles.crestOuter, { backgroundColor: t.accentSoft }]}>
          <View style={[styles.crestInner, { borderColor: t.accent, backgroundColor: t.surface }]}>
            <Ionicons name="shield-checkmark" size={26} color={t.accentText} />
          </View>
        </View>

        <View style={styles.titleBlock}>
          <Text style={[styles.title, { color: t.text }]}>Memory Vault</Text>
          <Text style={[styles.body, { color: t.textSecondary }]}>
            {status === 'uninitialized'
              ? 'Private, offline organizer for your inner circle.'
              : 'Your personal memory, your control'}
          </Text>
        </View>

        {errorMessage ? (
          <View style={[styles.errorBox, { backgroundColor: t.dangerSoft }]}>
            <Text style={[styles.errorText, { color: t.danger }]}>{errorMessage}</Text>
          </View>
        ) : null}

        {status === 'uninitialized' ? (
          <View style={styles.introBlock}>
            <View style={[styles.featureCard, { backgroundColor: t.surface, borderColor: t.border }]}>
              {[
                {
                  icon: 'people-outline' as const,
                  title: 'People & Family',
                  desc: 'Birthdays, IDs, emergency contacts, gifts & notes',
                },
                {
                  icon: 'document-lock-outline' as const,
                  title: 'Encrypted Files & Links',
                  desc: 'Keep documents, cards, websites & favorites handy',
                },
                {
                  icon: 'lock-closed-outline' as const,
                  title: '100% On-Device',
                  desc: 'Locked with your biometrics or PIN — no cloud sync',
                },
              ].map((item, idx) => (
                <View
                  key={item.title}
                  style={[
                    styles.featureRow,
                    idx < 2 && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: t.border,
                    },
                  ]}>
                  <View style={[styles.featureIcon, { backgroundColor: t.accentSoft }]}>
                    <Ionicons name={item.icon} size={17} color={t.accentText} />
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={[styles.featureTitle, { color: t.text }]}>{item.title}</Text>
                    <Text style={[styles.featureDesc, { color: t.textSecondary }]}>{item.desc}</Text>
                  </View>
                </View>
              ))}
            </View>

            <Pressable
              disabled={busy}
              onPress={() => {
                setBusy(true);
                void initializeVault().finally(() => setBusy(false));
              }}
              style={[styles.primaryButton, { backgroundColor: t.accent }]}>
              <Text style={styles.primaryButtonText}>
                {busy ? 'Creating Encrypted Vault…' : 'Create Private Vault'}
              </Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.authBlock}>
            {!pinEnabled || biometricsAvailable ? (
              <Pressable
                disabled={busy}
                onPress={() => {
                  setBusy(true);
                  void unlockVault().finally(() => setBusy(false));
                }}
                style={({ pressed }) => [styles.bioArea, pressed && { opacity: 0.78 }]}>
                <View style={[styles.bioRingOuter, { backgroundColor: t.accentSoft }]}>
                  <View style={[styles.bioRingInner, { borderColor: t.accent, backgroundColor: t.surface }]}>
                    <Ionicons
                      name={biometricsAvailable ? 'finger-print' : 'lock-open-outline'}
                      size={30}
                      color={t.accentText}
                    />
                  </View>
                </View>
                <Text style={[styles.bioLabel, { color: t.text }]}>
                  {busy
                    ? 'Unlocking…'
                    : pinEnabled
                      ? 'Tap to unlock with biometrics'
                      : 'Unlock your vault'}
                </Text>
              </Pressable>
            ) : null}

            {pinEnabled ? (
              <View style={[styles.pinBox, { backgroundColor: t.surface, borderColor: t.border }]}>
                <Text style={[styles.label, { color: t.textSecondary }]}>Vault PIN</Text>
                <View style={styles.pinRow}>
                  <TextInput
                    value={pinInput}
                    onChangeText={setPinInput}
                    placeholder="Enter PIN"
                    placeholderTextColor={t.textMuted}
                    secureTextEntry
                    keyboardType="number-pad"
                    style={[
                      styles.pinInput,
                      TabularNums,
                      { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
                    ]}
                  />
                  <Pressable
                    disabled={busy || pinInput.trim().length < 4}
                    onPress={() => {
                      setBusy(true);
                      void unlockVault(pinInput).finally(() => {
                        setBusy(false);
                        setPinInput('');
                      });
                    }}
                    style={[
                      styles.pinSubmit,
                      {
                        backgroundColor: t.accent,
                        opacity: pinInput.trim().length >= 4 ? 1 : 0.5,
                      },
                    ]}>
                    <Text style={styles.primaryButtonText}>Unlock</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        )}

        <View style={styles.orRow}>
          <View style={[styles.orLine, { backgroundColor: t.border }]} />
          <Text style={[styles.orText, { color: t.textMuted }]}>or</Text>
          <View style={[styles.orLine, { backgroundColor: t.border }]} />
        </View>

        <Pressable
          onPress={() => setShowRecoveryInput((v) => !v)}
          style={[
            styles.recoveryToggleBtn,
            { backgroundColor: t.surface, borderColor: t.border },
          ]}>
          <Text style={[styles.secondaryLinkText, { color: t.textSecondary }]}>
            {showRecoveryInput ? 'Hide Recovery Options' : 'Use Recovery Key'}
          </Text>
        </Pressable>

        {showRecoveryInput ? (
          <View style={[styles.recoveryCard, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Text style={[styles.label, { color: t.text }]}>Offline Recovery Key</Text>
            <TextInput
              value={recoveryInput}
              onChangeText={setRecoveryInput}
              placeholder="XXXX-XXXX-XXXX-..."
              placeholderTextColor={t.textMuted}
              autoCapitalize="characters"
              autoCorrect={false}
              multiline
              style={[
                styles.input,
                TabularNums,
                { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted },
              ]}
            />
            <View style={styles.recoveryActions}>
              {status === 'locked' ? (
                <Pressable
                  disabled={busy || !recoveryInput.trim()}
                  onPress={() => {
                    setBusy(true);
                    void unlockWithRecovery(recoveryInput.trim()).finally(() => setBusy(false));
                  }}
                  style={[
                    styles.secondaryButton,
                    { borderColor: t.accent, opacity: recoveryInput.trim() ? 1 : 0.5 },
                  ]}>
                  <Text style={[styles.secondaryButtonText, { color: t.accentText }]}>
                    Unlock with Key
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                disabled={busy}
                onPress={handleRestoreBackup}
                style={[styles.secondaryButton, { borderColor: t.border }]}>
                <Text style={[styles.secondaryButtonText, { color: t.text }]}>
                  Restore .mvault File
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  screen: { flex: 1 },
  scrollContent: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 },
  crestOuter: {
    width: 72,
    height: 72,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  crestInner: {
    width: 54,
    height: 54,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  titleBlock: { gap: 4, alignItems: 'center' },
  title: { fontSize: 24, fontWeight: '700', textAlign: 'center', letterSpacing: -0.3 },
  body: { fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  subtle: { fontSize: 13 },
  authBlock: { gap: 14, marginTop: 4 },
  bioArea: { alignItems: 'center', gap: 10, paddingVertical: 6 },
  bioRingOuter: {
    width: 78,
    height: 78,
    borderRadius: 39,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bioRingInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bioLabel: { fontSize: 13.5, fontWeight: '600' },
  keyBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14 },
  keyText: { fontSize: 13.5, fontWeight: '600', lineHeight: 20, letterSpacing: 0.5 },
  copyKeyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
  },
  introBlock: { gap: 14 },
  featureCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    overflow: 'hidden',
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  featureIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitle: { fontSize: 13.5, fontWeight: '700' },
  featureDesc: { fontSize: 12, lineHeight: 16 },
  pinBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12, gap: 8 },
  pinRow: { flexDirection: 'row', gap: 8 },
  pinInput: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    letterSpacing: 3,
  },
  pinSubmit: { borderRadius: 10, paddingHorizontal: 16, justifyContent: 'center' },
  primaryButton: { borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '600' },
  orRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  orLine: { flex: 1, height: StyleSheet.hairlineWidth },
  orText: { fontSize: 12, fontWeight: '500' },
  recoveryToggleBtn: {
    alignSelf: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  secondaryLinkText: { fontSize: 13, fontWeight: '600' },
  recoveryCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12, gap: 10 },
  label: { fontSize: 12, fontWeight: '600' },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 9, padding: 10, fontSize: 13, minHeight: 60 },
  recoveryActions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  secondaryButton: {
    flex: 1,
    minWidth: 120,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 9,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryButtonText: { fontSize: 13, fontWeight: '600' },
  errorBox: { borderRadius: 9, padding: 10 },
  errorText: { fontSize: 13, textAlign: 'center' },
});
