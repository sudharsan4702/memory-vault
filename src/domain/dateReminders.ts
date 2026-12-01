import type { FactType } from './types';

export type DateNotificationLead = 'on_day' | 'day_before' | 'both';

export interface DateReminderSourceRow {
  factId: string;
  personId: string;
  personName: string;
  factType: FactType;
  label: string | null;
  dateDisplay: string | null;
  dateMin: number;
  dateMax: number | null;
}

export interface PlannedDateNotification {
  identifier: string;
  personId: string;
  factId: string;
  offsetDays: 0 | 1;
  title: string;
  body: string;
  triggerKind: 'yearly' | 'date';
  /** 0-indexed month (0 = January .. 11 = December) for YearlyTriggerInput */
  monthZero: number;
  day: number;
  hour: number;
  minute: number;
  /** Exact Date timestamp in local time (used for Feb 29 leap-day occurrences) */
  dateTimestampMs: number;
  daysUntil: number;
}

export const DATE_REMINDER_ID_PREFIX = 'mv_date:';
export const MAX_SCHEDULED_DATE_NOTIFICATIONS = 50;

export function daysInMonthUtc(year: number, monthZeroIdx: number): number {
  return new Date(Date.UTC(year, monthZeroIdx + 1, 0)).getUTCDate();
}

export function parseMonthDayFromDateInt(
  dateInt: number | null | undefined
): { monthZero: number; day: number; paddedStr: string } | null {
  if (!dateInt || dateInt <= 0) return null;
  const intStr = String(dateInt).padStart(8, '0');
  const monthNum = Number(intStr.slice(4, 6));
  const rawDay = Number(intStr.slice(6, 8));
  if (monthNum < 1 || monthNum > 12 || rawDay < 1 || rawDay > 31) return null;
  const monthZero = monthNum - 1;
  if (rawDay > daysInMonthUtc(2000, monthZero)) return null;
  return { monthZero, day: rawDay, paddedStr: intStr };
}

export function computeNextOccurrence(
  monthZero: number,
  rawDay: number,
  nowDate = new Date()
): { daysUntil: number; year: number; monthZero: number; day: number } {
  const todayUtc = Date.UTC(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  const currentYear = nowDate.getFullYear();

  const clampedThisYear = Math.min(rawDay, daysInMonthUtc(currentYear, monthZero));
  let targetYear = currentYear;
  let targetDay = clampedThisYear;
  let nextOcc = Date.UTC(currentYear, monthZero, clampedThisYear);

  if (nextOcc < todayUtc) {
    targetYear = currentYear + 1;
    targetDay = Math.min(rawDay, daysInMonthUtc(targetYear, monthZero));
    nextOcc = Date.UTC(targetYear, monthZero, targetDay);
  }

  const daysUntil = Math.round((nextOcc - todayUtc) / 86_400_000);
  return { daysUntil, year: targetYear, monthZero, day: targetDay };
}

function resolveNotificationCopy(
  row: DateReminderSourceRow,
  offsetDays: 0 | 1,
  discreet: boolean
): { title: string; body: string } {
  const kindLabel =
    row.label?.trim() || (row.factType === 'dob' ? 'Birthday' : 'Special Date');

  if (discreet) {
    return {
      title: offsetDays === 1 ? 'Upcoming Date Reminder' : 'Date Reminder Today',
      body:
        offsetDays === 1
          ? 'A saved birthday or milestone is tomorrow. Open Memory Vault to view.'
          : 'A saved birthday or milestone is today. Open Memory Vault to view.',
    };
  }

  if (row.factType === 'dob' && !row.label?.trim()) {
    return offsetDays === 1
      ? {
          title: `Birthday Tomorrow: ${row.personName}`,
          body: `${row.personName}'s birthday is tomorrow.`,
        }
      : {
          title: `Birthday Today: ${row.personName}`,
          body: `Wish ${row.personName} a happy birthday today!`,
        };
  }

  return offsetDays === 1
    ? {
        title: `Tomorrow: ${row.personName} (${kindLabel})`,
        body: `${row.personName}'s ${kindLabel.toLowerCase()} is tomorrow.`,
      }
    : {
        title: `Today: ${row.personName} (${kindLabel})`,
        body: `${row.personName}'s ${kindLabel.toLowerCase()} is today.`,
      };
}

function getPreviousCalendarDay(
  monthZero: number,
  day: number,
  referenceYear = 2001
): { monthZero: number; day: number } {
  const prev = new Date(Date.UTC(referenceYear, monthZero, day - 1));
  return { monthZero: prev.getUTCMonth(), day: prev.getUTCDate() };
}

/**
 * Builds deterministic OS notification plans sorted by soonest upcoming occurrence
 * and capped safely under OS pending notification limits (iOS 64 limit).
 */
export function buildDateNotificationPlans(
  rows: DateReminderSourceRow[],
  options: {
    hour: number;
    lead: DateNotificationLead;
    discreet: boolean;
    nowDate?: Date;
    limit?: number;
  }
): PlannedDateNotification[] {
  const nowDate = options.nowDate ?? new Date();
  const limit = options.limit ?? MAX_SCHEDULED_DATE_NOTIFICATIONS;
  const hour = Math.max(0, Math.min(23, Math.trunc(options.hour)));
  const offsets: (0 | 1)[] =
    options.lead === 'both' ? [1, 0] : options.lead === 'day_before' ? [1] : [0];

  const candidates: PlannedDateNotification[] = [];

  for (const row of rows) {
    if (!row.dateMin || row.dateMax !== row.dateMin) continue;
    const parsed = parseMonthDayFromDateInt(row.dateMin);
    if (!parsed) continue;

    const isLeapBirthday = parsed.monthZero === 1 && parsed.day === 29;
    const occ = computeNextOccurrence(parsed.monthZero, parsed.day, nowDate);

    for (const offsetDays of offsets) {
      let trigMonthZero = parsed.monthZero;
      let trigDay = parsed.day;
      let fireDate = new Date(occ.year, occ.monthZero, occ.day, hour, 0, 0, 0);

      if (offsetDays === 1) {
        fireDate = new Date(occ.year, occ.monthZero, occ.day - 1, hour, 0, 0, 0);
        const prev = getPreviousCalendarDay(parsed.monthZero, parsed.day);
        trigMonthZero = prev.monthZero;
        trigDay = prev.day;
      }

      // If today's reminder window has already passed, bump exact Date trigger to next year
      if (fireDate.getTime() <= nowDate.getTime() + 60_000) {
        const nextYr = occ.year + 1;
        const clampedNextYrDay = Math.min(parsed.day, daysInMonthUtc(nextYr, parsed.monthZero));
        fireDate = new Date(
          nextYr,
          parsed.monthZero,
          clampedNextYrDay - offsetDays,
          hour,
          0,
          0,
          0
        );
      }

      const daysUntil = Math.max(
        0,
        Math.round((fireDate.getTime() - nowDate.getTime()) / 86_400_000)
      );
      const copy = resolveNotificationCopy(row, offsetDays, options.discreet);

      candidates.push({
        identifier: `${DATE_REMINDER_ID_PREFIX}${row.factId}:${offsetDays}`,
        personId: row.personId,
        factId: row.factId,
        offsetDays,
        title: copy.title,
        body: copy.body,
        triggerKind: isLeapBirthday ? 'date' : 'yearly',
        monthZero: trigMonthZero,
        day: trigDay,
        hour,
        minute: 0,
        dateTimestampMs: fireDate.getTime(),
        daysUntil,
      });
    }
  }

  candidates.sort((a, b) => a.daysUntil - b.daysUntil || a.dateTimestampMs - b.dateTimestampMs);
  return candidates.slice(0, limit);
}
