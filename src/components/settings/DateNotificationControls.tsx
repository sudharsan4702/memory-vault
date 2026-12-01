import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Palette, TabularNums } from '@/constants/theme';
import {
  getDateNotificationPrefs,
  setDateNotificationHour,
  setDateNotificationLead,
  setDateNotificationsDiscreet,
  setDateNotificationsEnabled,
  type DateNotificationPrefs,
} from '@/db/repositories/vaultMetaRepo';
import type { DateNotificationLead } from '@/domain/dateReminders';
import {
  getScheduledDateNotificationCount,
  requestDateNotificationPermissions,
  scheduleTestDateNotification,
  syncDateReminderNotifications,
} from '@/services/notificationService';
import { useToast } from '@/state/ToastContext';
import { useActiveSession, useVault } from '@/state/VaultContext';
import { triggerLightHaptic, triggerSuccessHaptic } from '@/utils/haptics';

const NOTIFICATION_HOUR_OPTIONS: { label: string; value: number }[] = [
  { label: '8:00 AM', value: 8 },
  { label: '9:00 AM', value: 9 },
  { label: '10:00 AM', value: 10 },
  { label: '6:00 PM', value: 18 },
];

const NOTIFICATION_LEAD_OPTIONS: { label: string; value: DateNotificationLead }[] = [
  { label: 'On day', value: 'on_day' },
  { label: '1 day before', value: 'day_before' },
  { label: 'Both', value: 'both' },
];

export function DateNotificationControls() {
  const session = useActiveSession();
  const { notifyDataChanged, revisions } = useVault();
  const { showToast } = useToast();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const t = Palette[scheme];

  const [prefs, setPrefs] = useState<DateNotificationPrefs>({
    enabled: false,
    hour: 9,
    lead: 'on_day',
    discreet: false,
  });
  const [scheduledCount, setScheduledCount] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const [loadedPrefs, count] = await Promise.all([
        getDateNotificationPrefs(session.db),
        getScheduledDateNotificationCount(),
      ]);
      if (!active) return;
      setPrefs(loadedPrefs);
      setScheduledCount(count);
    })();
    return () => {
      active = false;
    };
  }, [session.db, revisions.timeline, revisions.people]);

  const resync = async () => {
    const res = await syncDateReminderNotifications(session.db);
    setScheduledCount(res.scheduledCount);
    return res.scheduledCount;
  };

  const handleToggleEnabled = async () => {
    triggerLightHaptic();
    if (!prefs.enabled) {
      const granted = await requestDateNotificationPermissions();
      if (!granted) {
        Alert.alert(
          'Notifications Disabled',
          'Allow notifications for Memory Vault in your device settings to receive birthday and milestone reminders.'
        );
        return;
      }
      await setDateNotificationsEnabled(session.db, true);
      setPrefs((prev) => ({ ...prev, enabled: true }));
      notifyDataChanged('timeline');
      const count = await resync();
      triggerSuccessHaptic();
      showToast(
        count > 0
          ? `Birthday alerts enabled (${count} scheduled)`
          : 'Birthday alerts enabled — add exact dates to schedule',
        'success'
      );
    } else {
      await setDateNotificationsEnabled(session.db, false);
      setPrefs((prev) => ({ ...prev, enabled: false }));
      notifyDataChanged('timeline');
      await resync();
      showToast('Birthday alerts turned off');
    }
  };

  const handleSelectHour = async (hour: number) => {
    triggerLightHaptic();
    await setDateNotificationHour(session.db, hour);
    setPrefs((prev) => ({ ...prev, hour }));
    notifyDataChanged('timeline');
    await resync();
    showToast('Updated notification time');
  };

  const handleSelectLead = async (lead: DateNotificationLead) => {
    triggerLightHaptic();
    await setDateNotificationLead(session.db, lead);
    setPrefs((prev) => ({ ...prev, lead }));
    notifyDataChanged('timeline');
    await resync();
    showToast('Updated reminder schedule');
  };

  const handleToggleDiscreet = async () => {
    triggerLightHaptic();
    const next = !prefs.discreet;
    await setDateNotificationsDiscreet(session.db, next);
    setPrefs((prev) => ({ ...prev, discreet: next }));
    notifyDataChanged('timeline');
    await resync();
    showToast(next ? 'Lock-screen names hidden' : 'Names shown in reminders');
  };

  const handleTestNotification = async () => {
    triggerLightHaptic();
    const ok = await scheduleTestDateNotification(prefs.discreet);
    if (!ok) {
      Alert.alert(
        'Notifications Disabled',
        'Allow notifications for Memory Vault in your device settings to test reminders.'
      );
      return;
    }
    triggerSuccessHaptic();
    showToast('Test reminder will arrive in ~3 seconds', 'success');
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.prefRow}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.sectionTitle, { color: t.text }]}>
            Birthday & Date Notifications
          </Text>
          <Text style={{ color: t.textSecondary, fontSize: 12 }}>
            {prefs.enabled
              ? `Active · ${scheduledCount} reminder${scheduledCount === 1 ? '' : 's'} scheduled on this device`
              : 'Local alerts on this device for saved birthdays & special dates'}
          </Text>
        </View>
        <Pressable
          onPress={() => void handleToggleEnabled()}
          style={[styles.miniBtn, { backgroundColor: prefs.enabled ? t.accent : t.accentSoft }]}>
          <Text
            style={{
              color: prefs.enabled ? '#FFFFFF' : t.accentText,
              fontSize: 12,
              fontWeight: '700',
            }}>
            {prefs.enabled ? 'Enabled' : 'Turn On'}
          </Text>
        </Pressable>
      </View>

      {prefs.enabled ? (
        <>
          <View style={[styles.divider, { backgroundColor: t.border }]} />
          <View style={{ gap: 6 }}>
            <Text style={{ color: t.text, fontWeight: '600', fontSize: 14 }}>Notify Time</Text>
            <View style={styles.chipRow}>
              {NOTIFICATION_HOUR_OPTIONS.map((opt) => {
                const active = prefs.hour === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => void handleSelectHour(opt.value)}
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
            <Text style={{ color: t.text, fontWeight: '600', fontSize: 14 }}>When to Remind</Text>
            <View style={styles.chipRow}>
              {NOTIFICATION_LEAD_OPTIONS.map((opt) => {
                const active = prefs.lead === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => void handleSelectLead(opt.value)}
                    style={[
                      styles.choiceChip,
                      { backgroundColor: active ? t.accent : t.surfaceMuted },
                    ]}>
                    <Text
                      style={{
                        color: active ? '#FFFFFF' : t.text,
                        fontSize: 12,
                        fontWeight: '600',
                      }}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: t.border }]} />
          <View style={styles.prefRow}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontWeight: '600', fontSize: 14 }}>
                Hide Names on Lock Screen
              </Text>
              <Text style={{ color: t.textSecondary, fontSize: 12 }}>
                Show generic reminder text until you unlock Memory Vault
              </Text>
            </View>
            <Pressable
              onPress={() => void handleToggleDiscreet()}
              style={[
                styles.miniBtn,
                { backgroundColor: prefs.discreet ? t.accent : t.surfaceMuted },
              ]}>
              <Text
                style={{
                  color: prefs.discreet ? '#FFFFFF' : t.text,
                  fontSize: 12,
                  fontWeight: '700',
                }}>
                {prefs.discreet ? 'Private' : 'Off'}
              </Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => void handleTestNotification()}
            style={[styles.testBtn, { borderColor: t.border, backgroundColor: t.surfaceMuted }]}>
            <Ionicons name="notifications-outline" size={15} color={t.accentText} />
            <Text style={{ color: t.accentText, fontSize: 12.5, fontWeight: '600' }}>
              Send Test Notification (3s)
            </Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  prefRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  miniBtn: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  divider: { height: StyleSheet.hairlineWidth },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choiceChip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 9,
  },
});
