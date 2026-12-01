/**
 * Fuzzy & partial date parser using timezone-free YYYYMMDD integer bounds.
 * Supports pre-1970 dates, exact ISO dates, year-month, month-name+year, year-only,
 * approximate (~1962 / c. 1962), and decades (1990s).
 */

export interface ParsedFuzzyDate {
  display: string;
  dateMin: number | null;
  dateMax: number | null;
  isApproximate: boolean;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeap ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return 30;
  }
  return 31;
}

function toIntDate(year: number, month: number, day: number): number {
  return year * 10000 + month * 100 + day;
}

export function parseFuzzyDate(rawInput: string | null | undefined): ParsedFuzzyDate | null {
  if (!rawInput) return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const approxMatch = /^(?:~|≈|c\.?\s*|circa\s+|about\s+)(.+)$/i.exec(trimmed);
  const isApproximate = Boolean(approxMatch);
  const core = (approxMatch ? approxMatch[1] : trimmed).trim();

  // Exact YYYY-MM-DD or YYYY/MM/DD
  const exactMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(core);
  if (exactMatch) {
    const year = Number(exactMatch[1]);
    const month = Number(exactMatch[2]);
    const day = Number(exactMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)) {
      const bound = toIntDate(year, month, day);
      return { display: trimmed, dateMin: bound, dateMax: bound, isApproximate };
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (with MM/DD/YYYY fallback if middle token > 12)
  const dmySlashMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(core);
  if (dmySlashMatch) {
    const first = Number(dmySlashMatch[1]);
    const second = Number(dmySlashMatch[2]);
    const year = Number(dmySlashMatch[3]);
    const day = second > 12 ? second : first;
    const month = second > 12 ? first : second;
    if (month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)) {
      const bound = toIntDate(year, month, day);
      return { display: trimmed, dateMin: bound, dateMax: bound, isApproximate };
    }
  }

  // Year-Month: YYYY-MM or YYYY/MM
  const ymMatch = /^(\d{4})[-/](\d{1,2})$/.exec(core);
  if (ymMatch) {
    const year = Number(ymMatch[1]);
    const month = Number(ymMatch[2]);
    if (month >= 1 && month <= 12) {
      return {
        display: trimmed,
        dateMin: toIntDate(year, month, 1),
        dateMax: toIntDate(year, month, daysInMonth(year, month)),
        isApproximate,
      };
    }
  }

  // Day Month Year: "14 May 1994" or "14 May, 1994"
  const dmyTextMatch = /^(\d{1,2})\s+([a-z]+),?\s+(\d{4})$/i.exec(core);
  if (dmyTextMatch) {
    const day = Number(dmyTextMatch[1]);
    const month = MONTHS[dmyTextMatch[2].toLowerCase()];
    const year = Number(dmyTextMatch[3]);
    if (month && day >= 1 && day <= daysInMonth(year, month)) {
      const bound = toIntDate(year, month, day);
      return { display: trimmed, dateMin: bound, dateMax: bound, isApproximate };
    }
  }

  // Month Day Year: "May 14, 1994" or "May 14 1994"
  const mdyTextMatch = /^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i.exec(core);
  if (mdyTextMatch) {
    const month = MONTHS[mdyTextMatch[1].toLowerCase()];
    const day = Number(mdyTextMatch[2]);
    const year = Number(mdyTextMatch[3]);
    if (month && day >= 1 && day <= daysInMonth(year, month)) {
      const bound = toIntDate(year, month, day);
      return { display: trimmed, dateMin: bound, dateMax: bound, isApproximate };
    }
  }

  const myTextMatch = /^([a-z]+)\s+(\d{4})$/i.exec(core);
  if (myTextMatch) {
    const month = MONTHS[myTextMatch[1].toLowerCase()];
    const year = Number(myTextMatch[2]);
    if (month) {
      return {
        display: trimmed,
        dateMin: toIntDate(year, month, 1),
        dateMax: toIntDate(year, month, daysInMonth(year, month)),
        isApproximate,
      };
    }
  }

  // Decade: "1990s"
  const decadeMatch = /^(\d{3}0)s$/i.exec(core);
  if (decadeMatch) {
    const startYear = Number(decadeMatch[1]);
    return {
      display: trimmed,
      dateMin: toIntDate(startYear, 1, 1),
      dateMax: toIntDate(startYear + 9, 12, 31),
      isApproximate: true,
    };
  }

  // Year-only: "1962"
  const yearMatch = /^(\d{4})$/.exec(core);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    return {
      display: trimmed,
      dateMin: toIntDate(year, 1, 1),
      dateMax: toIntDate(year, 12, 31),
      isApproximate,
    };
  }

  // Unparsed freeform date string (kept safely without breaking entry)
  return { display: trimmed, dateMin: null, dateMax: null, isApproximate: true };
}

export function formatIntDate(value: number | null): string | null {
  if (value === null) return null;
  const s = String(value).padStart(8, '0');
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

export function getLocalIsoDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalYesterdayIso(base = new Date()): string {
  const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate() - 1);
  return getLocalIsoDate(copy);
}

export function describeFuzzyDate(rawInput: string | null | undefined): {
  recognized: boolean;
  label: string;
} | null {
  const parsed = parseFuzzyDate(rawInput);
  if (!parsed) return null;
  if (parsed.dateMin === null) {
    return { recognized: false, label: 'Custom text' };
  }
  if (parsed.isApproximate) {
    return { recognized: true, label: 'Approximate range' };
  }
  if (parsed.dateMin === parsed.dateMax) {
    return { recognized: true, label: 'Exact date' };
  }
  const spanDays = (parsed.dateMax ?? 0) - parsed.dateMin;
  if (spanDays <= 31) {
    return { recognized: true, label: 'Month & year' };
  }
  return { recognized: true, label: 'Year range' };
}
