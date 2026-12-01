/**
 * Pure URL normalization, shelf aggregation, and safety helpers shared across repositories, search, and UI.
 */

import type { SavedItem, SavedItemKind } from './types';

export interface SavedShelfSummary {
  category: string;
  count: number;
  favoriteCount: number;
  linkCount: number;
  dominantKind: SavedItemKind;
}

export function summarizeSavedShelves(items: SavedItem[]): SavedShelfSummary[] {
  const map = new Map<string, { count: number; favoriteCount: number; linkCount: number }>();
  for (const item of items) {
    const cat = item.category?.trim() || 'General';
    const cur = map.get(cat) ?? { count: 0, favoriteCount: 0, linkCount: 0 };
    cur.count += 1;
    if (item.kind === 'link') cur.linkCount += 1;
    else cur.favoriteCount += 1;
    map.set(cat, cur);
  }
  return Array.from(map.entries())
    .map(([category, counts]) => ({
      category,
      ...counts,
      dominantKind: (counts.linkCount > counts.favoriteCount ? 'link' : 'favorite') as SavedItemKind,
    }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
}

const BLOCKED_SCHEMES = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'content:']);
const EXPLICIT_SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*:)/;

/**
 * Validates and normalizes user-entered URLs or mail/phone links.
 * Returns null for empty strings or dangerous schemes (`javascript:`, `data:`, `file:`, etc.).
 */
export function normalizeExternalUrl(rawInput: string | null | undefined): string | null {
  if (!rawInput) return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const schemeMatch = EXPLICIT_SCHEME_RE.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (BLOCKED_SCHEMES.has(scheme)) {
      return null;
    }
    return trimmed;
  }

  // Bare email address -> mailto:
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return `mailto:${trimmed}`;
  }

  // Reject spaces in bare host/path URLs
  if (/\s/.test(trimmed)) {
    return null;
  }

  return `https://${trimmed}`;
}

export function extractUrlDomain(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase().startsWith('mailto:')) {
    return trimmed.slice(7);
  }
  if (trimmed.toLowerCase().startsWith('tel:')) {
    return trimmed.slice(4);
  }
  try {
    const parsed = new URL(normalizeExternalUrl(trimmed) ?? trimmed);
    return parsed.hostname.replace(/^www\./i, '') || null;
  } catch {
    return null;
  }
}
