import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import { DateNotificationControls } from '@/components/settings/DateNotificationControls';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Palette, TabularNums } from '@/constants/theme';
import {
  setAutoLockMs,
  setClipboardAutoClearSec,
} from '@/db/repositories/vaultMetaRepo';
import { clearVaultPin, setVaultPin } from '@/security/vaultSession';
import {
  exportEncryptedVaultBackup,
  exportReadableJsonSnapshot,
  runVaultIntegrityAudit,
  type VaultIntegrityReport,
} from '@/services/backupAndAuditService';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { triggerLightHaptic, triggerSuccessHaptic } from '@/utils/haptics';

const AUTO_LOCK_OPTIONS: { label: string; value: number }[] = [
  { label: 'Immediate', value: 0 },
  { label: '1 min', value: 60_000 },
  { label: '2 min', value: 120_000 },
  { label: '5 min', value: 300_000 },
  { label: 'Manual', value: -1 },
];

const CLIPBOARD_CLEAR_OPTIONS: { label: string; value: number }[] = [
  { label: 'Off', value: 0 },
  { label: '15s', value: 15 },
  { label: '30s', value: 30 },
  { label: '60s', value: 60 },
];

export default function VaultSettingsScreen() {
  const session = useActiveSession();
  const {
    lockVault,
    pinEnabled,
    autoLockMs,
    clipboardClearSec,
    reloadVaultPreferences,
  } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [auditReport, setAuditReport] = useState<VaultIntegrityReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const handleSavePin = async () => {
    const clean = pinDraft.trim();
    if (clean.length < 4 || clean.length > 8) {
      Alert.alert('Invalid PIN', 'Enter a 4 to 8 digit PIN.');
      return;
    }
    if (clean !== pinConfirm.trim()) {
      Alert.alert('PIN Mismatch', 'Both PIN entries must match.');
      return;
    }
    setSavingPin(true);
    try {
      await setVaultPin(clean);
      await reloadVaultPreferences();
      setPinDraft('');
      setPinConfirm('');
      setPinModalOpen(false);
      triggerSuccessHaptic();
      showToast('Vault PIN saved', 'success');
    } catch (err) {
      Alert.alert('PIN Error', err instanceof Error ? err.message : 'Unable to save PIN');
    } finally {
      setSavingPin(false);
    }
  };

  const handleRemovePin = () => {
    Alert.alert(
      'Remove Vault PIN?',
      'Your vault will rely on device biometrics / passcode authentication.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove PIN',
          style: 'destructive',
          onPress: async () => {
            await clearVaultPin();
            await reloadVaultPreferences();
            showToast('Vault PIN removed');
          },
        },
      ]
    );
  };

  const handleSelectAutoLock = async (ms: number) => {
    triggerLightHaptic();
    await setAutoLockMs(session.db, ms);
    await reloadVaultPreferences();
    showToast('Updated auto-lock timer');
  };

  const handleSelectClipboardClear = async (sec: number) => {
    triggerLightHaptic();
    await setClipboardAutoClearSec(session.db, sec);
    await reloadVaultPreferences();
    showToast(sec > 0 ? `Sensitive copies auto-clear in ${sec}s` : 'Clipboard auto-clear off');
  };

  const handleAudit = async () => {
    setBusy('Auditing SQLite & asset checksums…');
    try {
      const report = await runVaultIntegrityAudit(session);
      setAuditReport(report);
      triggerSuccessHaptic();
    } catch (err) {
      Alert.alert('Audit Failed', err instanceof Error ? err.message : 'Unable to complete audit');
    } finally {
      setBusy(null);
    }
  };

  const handleEncryptedBackup = async () => {
    setBusy('Building encrypted .mvault backup…');
    try {
      await exportEncryptedVaultBackup(session);
      triggerSuccessHaptic();
    } catch (err) {
      Alert.alert('Backup Error', err instanceof Error ? err.message : 'Unable to export backup');
    } finally {
      setBusy(null);
    }
  };

  const handleReadableExport = () => {
    Alert.alert(
      'Export Unencrypted Index?',
      'This creates a human-readable JSON snapshot of your metadata outside encryption for zero lock-in portability.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Export JSON',
          onPress: async () => {
            setBusy('Preparing readable export…');
            try {
              await exportReadableJsonSnapshot(session);
              triggerSuccessHaptic();
            } catch (err) {
              Alert.alert('Export Error', err instanceof Error ? err.message : 'Export failed');
            } finally {
              setBusy(null);
            }
          },
        },
      ]
    );
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: t.background }]}
      contentContainerStyle={styles.content}>
      {!session.isSqlCipherActive ? (
        <View style={[styles.banner, { backgroundColor: t.warningSoft }]}>
          <Text style={{ color: t.warning, fontWeight: '600', fontSize: 12, lineHeight: 17 }}>
            Expo Go Preview Mode: Asset blobs and keys are encrypted, while SQLCipher database
            encryption requires an Expo Development Build.
          </Text>
        </View>
      ) : null}

      {busy ? (
        <View style={[styles.banner, { backgroundColor: t.accentSoft }]}>
          <Text style={{ color: t.accentText, fontWeight: '600', fontSize: 13 }}>{busy}</Text>
        </View>
      ) : null}

      {/* Security & Privacy Controls */}
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Text style={[styles.sectionTitle, { color: t.text }]}>Security & Privacy</Text>

        <View style={styles.prefRow}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text, fontWeight: '600', fontSize: 14 }}>Vault PIN Lock</Text>
            <Text style={{ color: t.textSecondary, fontSize: 12 }}>
              {pinEnabled
                ? 'Active — unlocks with PIN or biometrics'
                : 'Optional 4–8 digit backup PIN for fast unlock'}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {pinEnabled ? (
              <Pressable
                onPress={handleRemovePin}
                style={[styles.miniBtn, { backgroundColor: t.dangerSoft }]}>
                <Text style={{ color: t.danger, fontSize: 12, fontWeight: '700' }}>Remove</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => {
                setPinDraft('');
                setPinConfirm('');
                setPinModalOpen(true);
              }}
              style={[styles.miniBtn, { backgroundColor: t.accentSoft }]}>
              <Text style={{ color: t.accentText, fontSize: 12, fontWeight: '700' }}>
                {pinEnabled ? 'Change' : 'Set PIN'}
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: t.border }]} />

        <View style={{ gap: 6 }}>
          <Text style={{ color: t.text, fontWeight: '600', fontSize: 14 }}>
            Auto-Lock in Background
          </Text>
          <View style={styles.chipRow}>
            {AUTO_LOCK_OPTIONS.map((opt) => {
              const active = autoLockMs === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => void handleSelectAutoLock(opt.value)}
                  style={[
                    styles.choiceChip,
                    { backgroundColor: active ? t.accent : t.surfaceMuted },
                  ]}>
                  <Text
                    style={[
                      TabularNums,
                      { color: active ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' },
                    ]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: t.border }]} />

        <View style={{ gap: 6 }}>
          <Text style={{ color: t.text, fontWeight: '600', fontSize: 14 }}>
            Sensitive Clipboard Auto-Clear
          </Text>
          <Text style={{ color: t.textSecondary, fontSize: 12 }}>
            Clears copied IDs, bank numbers, and restricted values automatically.
          </Text>
          <View style={styles.chipRow}>
            {CLIPBOARD_CLEAR_OPTIONS.map((opt) => {
              const active = clipboardClearSec === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => void handleSelectClipboardClear(opt.value)}
                  style={[
                    styles.choiceChip,
                    { backgroundColor: active ? t.accent : t.surfaceMuted },
                  ]}>
                  <Text
                    style={[
                      TabularNums,
                      { color: active ? '#FFFFFF' : t.text, fontSize: 12, fontWeight: '600' },
                    ]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        <DateNotificationControls />
      </View>

      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Text style={[styles.sectionTitle, { color: t.text }]}>Integrity Check</Text>
        <Text style={{ color: t.textSecondary, fontSize: 12.5, lineHeight: 18 }}>
          Checks SQLite structure and verifies SHA-256 checksums for stored files.
        </Text>
        <Pressable
          disabled={Boolean(busy)}
          onPress={handleAudit}
          style={[styles.primaryBtn, { backgroundColor: t.accent }]}>
          <Ionicons name="checkmark-done-outline" size={18} color="#FFFFFF" />
          <Text style={styles.primaryBtnText}>Run Vault Integrity Audit</Text>
        </Pressable>

        {auditReport ? (
          <View style={[styles.reportBox, { backgroundColor: t.surfaceMuted }]}>
            <Text style={{ color: t.text, fontWeight: '700', fontSize: 14 }}>
              SQLite Check: {auditReport.sqliteCheckPassed ? 'PASS (ok)' : auditReport.sqliteCheckMessage}
            </Text>
            <Text style={[{ color: t.textSecondary, fontSize: 13 }, TabularNums]}>
              Verified Assets: {auditReport.verifiedAssets} / {auditReport.totalAssets}
            </Text>
            <Text style={[{ color: t.textSecondary, fontSize: 13 }, TabularNums]}>
              Missing Blobs: {auditReport.missingAssetIds.length} · Corrupted:{' '}
              {auditReport.corruptedAssetIds.length} · Orphans: {auditReport.orphanDiskFiles.length}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Text style={[styles.sectionTitle, { color: t.text }]}>Backup & Export</Text>
        <Pressable
          disabled={Boolean(busy)}
          onPress={handleEncryptedBackup}
          style={[styles.secondaryBtn, { borderColor: t.accent }]}>
          <Ionicons name="archive-outline" size={18} color={t.accentText} />
          <Text style={{ color: t.accentText, fontWeight: '600', fontSize: 14 }}>
            Export Encrypted Backup (.mvault)
          </Text>
        </Pressable>
        <Pressable
          disabled={Boolean(busy)}
          onPress={handleReadableExport}
          style={[styles.secondaryBtn, { borderColor: t.border }]}>
          <Ionicons name="code-download-outline" size={18} color={t.text} />
          <Text style={{ color: t.text, fontWeight: '600', fontSize: 14 }}>
            Export Readable JSON Index
          </Text>
        </Pressable>
      </View>

      <Pressable
        onPress={() => void lockVault()}
        style={[styles.lockBtn, { backgroundColor: t.dangerSoft }]}>
        <Ionicons name="lock-closed-outline" size={18} color={t.danger} />
        <Text style={{ color: t.danger, fontWeight: '700', fontSize: 15 }}>Lock Vault Now</Text>
      </Pressable>

      <BottomSheetModal visible={pinModalOpen} onClose={() => setPinModalOpen(false)}>
        <Text style={[styles.sectionTitle, { color: t.text }]}>
          {pinEnabled ? 'Change Vault PIN' : 'Set Vault PIN'}
        </Text>
        <Text style={{ color: t.textSecondary, fontSize: 13 }}>
          Choose a 4–8 digit PIN stored salted with SHA-256 on device SecureStore.
        </Text>
        <TextInput
          value={pinDraft}
          onChangeText={(txt) => setPinDraft(txt.replace(/\D/g, '').slice(0, 8))}
          placeholder="Enter PIN (4–8 digits)"
          placeholderTextColor={t.textMuted}
          keyboardType="number-pad"
          secureTextEntry
          style={[styles.pinInput, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
        />
        <TextInput
          value={pinConfirm}
          onChangeText={(txt) => setPinConfirm(txt.replace(/\D/g, '').slice(0, 8))}
          placeholder="Confirm PIN"
          placeholderTextColor={t.textMuted}
          keyboardType="number-pad"
          secureTextEntry
          style={[styles.pinInput, { color: t.text, borderColor: t.border, backgroundColor: t.surfaceMuted }]}
        />
        <View style={styles.modalActions}>
          <Pressable
            onPress={() => setPinModalOpen(false)}
            style={[styles.modalBtn, { backgroundColor: t.surfaceMuted }]}>
            <Text style={{ color: t.text, fontWeight: '600' }}>Cancel</Text>
          </Pressable>
          <Pressable
            disabled={savingPin}
            onPress={() => void handleSavePin()}
            style={[styles.modalBtn, { backgroundColor: t.accent, opacity: savingPin ? 0.6 : 1 }]}>
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
              {savingPin ? 'Saving…' : 'Save PIN'}
            </Text>
          </Pressable>
        </View>
      </BottomSheetModal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 14, gap: 10, paddingBottom: 36 },
  banner: { borderRadius: 10, padding: 10 },
  card: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 10 },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  prefRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  miniBtn: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  divider: { height: StyleSheet.hairlineWidth },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choiceChip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 10,
    paddingVertical: 11,
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 14 },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingVertical: 11,
  },
  reportBox: { borderRadius: 10, padding: 10, gap: 4 },
  lockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 10,
    paddingVertical: 12,
  },
  pinInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    letterSpacing: 3,
    textAlign: 'center',
  },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  modalBtn: { flex: 1, paddingVertical: 11, borderRadius: 9, alignItems: 'center' },
});
