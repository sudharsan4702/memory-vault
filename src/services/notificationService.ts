import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getAllScheduledNotificationsAsync,
  getPermissionsAsync,
  IosAuthorizationStatus,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type NotificationPermissionsStatus,
} from 'expo-notifications';
import { Platform } from 'react-native';

import type { SqlExecutor } from '@/db/driver';
import { listAnniversaryReminderSources } from '@/db/repositories/eventOrgPlaceRepo';
import { getDateNotificationPrefs } from '@/db/repositories/vaultMetaRepo';
import {
  buildDateNotificationPlans,
  DATE_REMINDER_ID_PREFIX,
} from '@/domain/dateReminders';

export const DATE_REMINDER_CHANNEL_ID = 'date-reminders';

let handlerConfigured = false;
let syncQueue: Promise<unknown> = Promise.resolve();

function isPermissionAllowed(status: NotificationPermissionsStatus): boolean {
  return status.granted || status.ios?.status === IosAuthorizationStatus.PROVISIONAL;
}

export function configureNotificationForegroundBehavior(): void {
  if (Platform.OS === 'web' || handlerConfigured) return;
  handlerConfigured = true;
  try {
    setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    handlerConfigured = false;
  }
}

async function ensureReminderChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await setNotificationChannelAsync(DATE_REMINDER_CHANNEL_ID, {
    name: 'Birthdays & Important Dates',
    importance: AndroidImportance.DEFAULT,
    vibrationPattern: [0, 200, 120, 200],
    lightColor: '#2452B8',
  });
}

export async function hasDateNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return isPermissionAllowed(await getPermissionsAsync());
  } catch {
    return false;
  }
}

export async function requestDateNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    configureNotificationForegroundBehavior();
    await ensureReminderChannel();
    const current = await getPermissionsAsync();
    if (isPermissionAllowed(current)) {
      return true;
    }
    const requested = await requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: false,
        allowSound: true,
      },
    });
    return isPermissionAllowed(requested);
  } catch {
    return false;
  }
}

export async function clearScheduledDateNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const existing = await getAllScheduledNotificationsAsync();
    for (const item of existing) {
      if (item.identifier.startsWith(DATE_REMINDER_ID_PREFIX)) {
        await cancelScheduledNotificationAsync(item.identifier);
      }
    }
  } catch {
    // Ignore on unsupported runtimes
  }
}

export async function getScheduledDateNotificationCount(): Promise<number> {
  if (Platform.OS === 'web') return 0;
  try {
    const existing = await getAllScheduledNotificationsAsync();
    return existing.filter((item) => item.identifier.startsWith(DATE_REMINDER_ID_PREFIX)).length;
  } catch {
    return 0;
  }
}

export async function scheduleTestDateNotification(discreet = false): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const allowed = await requestDateNotificationPermissions();
    if (!allowed) return false;
    await scheduleNotificationAsync({
      content: {
        title: discreet ? 'Date Reminder Test' : 'Birthday Reminder Test',
        body: discreet
          ? 'Discreet birthday & milestone alerts are ready on this device.'
          : 'Birthday & important date alerts are ready on this device!',
        sound: true,
        data: { kind: 'date_reminder_test' },
      },
      trigger: {
        type: SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 3,
        ...(Platform.OS === 'android' ? { channelId: DATE_REMINDER_CHANNEL_ID } : {}),
      },
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Synchronizes all OS scheduled notifications for saved birthdays and important dates.
 * Safe to call repeatedly; serialized so rapid profile edits never race.
 */
export function syncDateReminderNotifications(db: SqlExecutor): Promise<{ scheduledCount: number }> {
  const task = syncQueue.then(async () => {
    if (Platform.OS === 'web') return { scheduledCount: 0 };

    try {
      const prefs = await getDateNotificationPrefs(db);
      if (!prefs.enabled) {
        await clearScheduledDateNotifications();
        return { scheduledCount: 0 };
      }

      const allowed = await hasDateNotificationPermission();
      if (!allowed) {
        await clearScheduledDateNotifications();
        return { scheduledCount: 0 };
      }

      configureNotificationForegroundBehavior();
      await ensureReminderChannel();
      await clearScheduledDateNotifications();

      const sources = await listAnniversaryReminderSources(db);
      const plans = buildDateNotificationPlans(sources, {
        hour: prefs.hour,
        lead: prefs.lead,
        discreet: prefs.discreet,
      });

      let scheduledCount = 0;
      for (const plan of plans) {
        await scheduleNotificationAsync({
          identifier: plan.identifier,
          content: {
            title: plan.title,
            body: plan.body,
            sound: true,
            data: {
              kind: 'date_reminder',
              personId: plan.personId,
              factId: plan.factId,
            },
          },
          trigger:
            plan.triggerKind === 'date'
              ? {
                  type: SchedulableTriggerInputTypes.DATE,
                  date: new Date(plan.dateTimestampMs),
                  ...(Platform.OS === 'android' ? { channelId: DATE_REMINDER_CHANNEL_ID } : {}),
                }
              : {
                  type: SchedulableTriggerInputTypes.YEARLY,
                  month: plan.monthZero,
                  day: plan.day,
                  hour: plan.hour,
                  minute: plan.minute,
                  ...(Platform.OS === 'android' ? { channelId: DATE_REMINDER_CHANNEL_ID } : {}),
                },
        });
        scheduledCount += 1;
      }

      return { scheduledCount };
    } catch {
      return { scheduledCount: 0 };
    }
  });

  syncQueue = task.catch(() => ({ scheduledCount: 0 }));
  return task;
}
