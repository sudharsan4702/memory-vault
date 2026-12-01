import type { DateNotificationLead } from '../../domain/dateReminders';
import type { SqlExecutor } from '../driver';

const KEY_SELF_PERSON_ID = 'self_person_id';
const KEY_AUTO_LOCK_MS = 'auto_lock_ms';
const KEY_CLIPBOARD_CLEAR_SEC = 'clipboard_clear_sec';
const KEY_DATE_NOTIF_ENABLED = 'date_notifications_enabled';
const KEY_DATE_NOTIF_HOUR = 'date_notification_hour';
const KEY_DATE_NOTIF_LEAD = 'date_notification_lead';
const KEY_DATE_NOTIF_DISCREET = 'date_notifications_discreet';

export interface DateNotificationPrefs {
  enabled: boolean;
  hour: number;
  lead: DateNotificationLead;
  discreet: boolean;
}

export async function getVaultMetaValue(
  db: SqlExecutor,
  key: string
): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM vault_meta WHERE key = ?`,
    key
  );
  return row?.value ?? null;
}

export async function setVaultMetaValue(
  db: SqlExecutor,
  key: string,
  value: string | null
): Promise<void> {
  if (value === null) {
    await db.runAsync(`DELETE FROM vault_meta WHERE key = ?`, key);
    return;
  }
  await db.runAsync(
    `INSERT INTO vault_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value
  );
}

export async function getSelfPersonId(db: SqlExecutor): Promise<string | null> {
  return getVaultMetaValue(db, KEY_SELF_PERSON_ID);
}

export async function setSelfPersonId(
  db: SqlExecutor,
  personId: string | null
): Promise<void> {
  await setVaultMetaValue(db, KEY_SELF_PERSON_ID, personId);
}

export async function getAutoLockMs(db: SqlExecutor): Promise<number> {
  const raw = await getVaultMetaValue(db, KEY_AUTO_LOCK_MS);
  if (!raw) return 120_000;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 120_000;
}

export async function setAutoLockMs(db: SqlExecutor, ms: number): Promise<void> {
  await setVaultMetaValue(db, KEY_AUTO_LOCK_MS, String(ms));
}

export async function getClipboardAutoClearSec(db: SqlExecutor): Promise<number> {
  const raw = await getVaultMetaValue(db, KEY_CLIPBOARD_CLEAR_SEC);
  if (!raw) return 30;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 30;
}

export async function setClipboardAutoClearSec(
  db: SqlExecutor,
  sec: number
): Promise<void> {
  await setVaultMetaValue(db, KEY_CLIPBOARD_CLEAR_SEC, String(sec));
}

export async function getDateNotificationPrefs(
  db: SqlExecutor
): Promise<DateNotificationPrefs> {
  const [enabledRaw, hourRaw, leadRaw, discreetRaw] = await Promise.all([
    getVaultMetaValue(db, KEY_DATE_NOTIF_ENABLED),
    getVaultMetaValue(db, KEY_DATE_NOTIF_HOUR),
    getVaultMetaValue(db, KEY_DATE_NOTIF_LEAD),
    getVaultMetaValue(db, KEY_DATE_NOTIF_DISCREET),
  ]);

  const parsedHour = Number(hourRaw);
  const hour =
    hourRaw !== null && Number.isFinite(parsedHour)
      ? Math.max(0, Math.min(23, Math.trunc(parsedHour)))
      : 9;

  const lead: DateNotificationLead =
    leadRaw === 'day_before' || leadRaw === 'both' || leadRaw === 'on_day'
      ? leadRaw
      : 'on_day';

  return {
    enabled: enabledRaw === '1',
    hour,
    lead,
    discreet: discreetRaw === '1',
  };
}

export async function setDateNotificationsEnabled(
  db: SqlExecutor,
  enabled: boolean
): Promise<void> {
  await setVaultMetaValue(db, KEY_DATE_NOTIF_ENABLED, enabled ? '1' : '0');
}

export async function setDateNotificationHour(
  db: SqlExecutor,
  hour: number
): Promise<void> {
  const normalized = Math.max(0, Math.min(23, Math.trunc(hour)));
  await setVaultMetaValue(db, KEY_DATE_NOTIF_HOUR, String(normalized));
}

export async function setDateNotificationLead(
  db: SqlExecutor,
  lead: DateNotificationLead
): Promise<void> {
  await setVaultMetaValue(db, KEY_DATE_NOTIF_LEAD, lead);
}

export async function setDateNotificationsDiscreet(
  db: SqlExecutor,
  discreet: boolean
): Promise<void> {
  await setVaultMetaValue(db, KEY_DATE_NOTIF_DISCREET, discreet ? '1' : '0');
}
