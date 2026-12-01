import { createId } from '../../domain/ids';
import { extractUrlDomain, normalizeExternalUrl } from '../../domain/links';
import type { AssociationTargetType, SavedItem, SavedItemKind } from '../../domain/types';
import type { SqlExecutor } from '../driver';
import { removeSearchEntry, syncSavedItemSearch } from '../searchSync';

interface SavedItemRow {
  id: string;
  kind: SavedItemKind;
  category: string;
  title: string;
  subtitle: string | null;
  content_text: string | null;
  url: string | null;
  is_pinned: number;
  created_at: number;
  updated_at: number;
}

function mapSavedItem(row: SavedItemRow): SavedItem {
  return {
    id: row.id,
    kind: row.kind,
    category: row.category,
    title: row.title,
    subtitle: row.subtitle,
    contentText: row.content_text,
    url: row.url,
    isPinned: row.is_pinned === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function resolveValidatedUrl(rawUrl: string | null | undefined, requireUrl: boolean): string | null {
  const trimmed = rawUrl?.trim() ?? '';
  if (!trimmed) {
    if (requireUrl) throw new Error('Enter a valid URL or link');
    return null;
  }
  const normalized = normalizeExternalUrl(trimmed);
  if (!normalized) {
    throw new Error('Unsupported or invalid URL');
  }
  return normalized;
}

export async function createSavedItem(
  db: SqlExecutor,
  input: {
    kind: SavedItemKind;
    category?: string | null;
    title: string;
    subtitle?: string | null;
    contentText?: string | null;
    url?: string | null;
    isPinned?: boolean;
  }
): Promise<SavedItem> {
  const title = input.title.trim();
  if (!title) {
    throw new Error('Title cannot be empty');
  }
  const normalizedUrl = resolveValidatedUrl(input.url, input.kind === 'link');
  const category = input.category?.trim() || (input.kind === 'link' ? 'Websites' : 'General');
  const subtitle =
    input.subtitle?.trim() || (input.kind === 'link' ? extractUrlDomain(normalizedUrl) : null);
  const now = Date.now();
  const id = createId();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO saved_items (
         id, kind, category, title, subtitle, content_text, url, is_pinned, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.kind,
      category,
      title,
      subtitle,
      input.contentText?.trim() || null,
      normalizedUrl,
      input.isPinned ? 1 : 0,
      now,
      now
    );
    await syncSavedItemSearch(db, id);
  });

  const row = await db.getFirstAsync<SavedItemRow>(`SELECT * FROM saved_items WHERE id = ?`, id);
  if (!row) throw new Error('Failed to load created item');
  return mapSavedItem(row);
}

export async function getSavedItemById(db: SqlExecutor, id: string): Promise<SavedItem | null> {
  const row = await db.getFirstAsync<SavedItemRow>(`SELECT * FROM saved_items WHERE id = ?`, id);
  return row ? mapSavedItem(row) : null;
}

export interface SavedCategorySummary {
  category: string;
  count: number;
  linkCount: number;
  favoriteCount: number;
}

function escapeLike(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

export async function listSavedCategorySummaries(
  db: SqlExecutor,
  filter?: {
    kind?: SavedItemKind;
    targetType?: AssociationTargetType;
    targetId?: string;
  }
): Promise<SavedCategorySummary[]> {
  const conds: string[] = [];
  const params: (string | number)[] = [];
  let joinClause = '';

  if (filter?.targetType && filter?.targetId) {
    joinClause = `JOIN associations a ON a.source_type = 'saved_item' AND a.source_id = s.id`;
    conds.push(`a.target_type = ? AND a.target_id = ?`);
    params.push(filter.targetType, filter.targetId);
  }
  if (filter?.kind) {
    conds.push(`s.kind = ?`);
    params.push(filter.kind);
  }

  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = await db.getAllAsync<{
    category: string;
    cnt: number;
    link_cnt: number;
    fav_cnt: number;
  }>(
    `SELECT s.category,
            COUNT(DISTINCT s.id) AS cnt,
            COUNT(DISTINCT CASE WHEN s.kind = 'link' THEN s.id END) AS link_cnt,
            COUNT(DISTINCT CASE WHEN s.kind = 'favorite' THEN s.id END) AS fav_cnt
     FROM saved_items s
     ${joinClause}
     ${where}
     GROUP BY s.category
     ORDER BY cnt DESC, MAX(s.updated_at) DESC`,
    ...params
  );

  return rows.map((r) => ({
    category: r.category,
    count: r.cnt,
    linkCount: r.link_cnt,
    favoriteCount: r.fav_cnt,
  }));
}

export async function listSavedItems(
  db: SqlExecutor,
  filter?: {
    kind?: SavedItemKind;
    category?: string;
    searchQuery?: string;
    pinnedOnly?: boolean;
    targetType?: AssociationTargetType;
    targetId?: string;
    limit?: number;
    offset?: number;
  }
): Promise<SavedItem[]> {
  const conds: string[] = [];
  const params: (string | number)[] = [];
  let joinClause = '';

  if (filter?.targetType && filter?.targetId) {
    joinClause = `JOIN associations a ON a.source_type = 'saved_item' AND a.source_id = s.id`;
    conds.push(`a.target_type = ? AND a.target_id = ?`);
    params.push(filter.targetType, filter.targetId);
  }
  if (filter?.kind) {
    conds.push('s.kind = ?');
    params.push(filter.kind);
  }
  if (filter?.category) {
    conds.push('LOWER(s.category) = LOWER(?)');
    params.push(filter.category);
  }
  if (filter?.pinnedOnly) {
    conds.push('s.is_pinned = 1');
  }
  const q = filter?.searchQuery?.trim();
  if (q) {
    const pattern = `%${escapeLike(q.toLowerCase())}%`;
    conds.push(
      `(LOWER(s.title) LIKE ? ESCAPE '\\' OR LOWER(s.category) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(s.subtitle, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(s.content_text, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(s.url, '')) LIKE ? ESCAPE '\\')`
    );
    params.push(pattern, pattern, pattern, pattern, pattern);
  }

  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  let limitClause = '';
  if (filter?.limit !== undefined) {
    const safeLimit = Math.max(1, Math.floor(filter.limit));
    const safeOffset = Math.max(0, Math.floor(filter.offset ?? 0));
    limitClause = `LIMIT ? OFFSET ?`;
    params.push(safeLimit, safeOffset);
  }

  const rows = await db.getAllAsync<SavedItemRow>(
    `SELECT DISTINCT s.*
     FROM saved_items s
     ${joinClause}
     ${where}
     ORDER BY s.is_pinned DESC, s.updated_at DESC
     ${limitClause}`,
    ...params
  );
  return rows.map(mapSavedItem);
}

export async function listSavedItemsForTarget(
  db: SqlExecutor,
  targetType: AssociationTargetType,
  targetId: string
): Promise<SavedItem[]> {
  const rows = await db.getAllAsync<SavedItemRow>(
    `SELECT DISTINCT s.*
     FROM saved_items s
     JOIN associations a ON a.source_type = 'saved_item' AND a.source_id = s.id
     WHERE a.target_type = ? AND a.target_id = ?
     ORDER BY s.is_pinned DESC, s.updated_at DESC`,
    targetType,
    targetId
  );
  return rows.map(mapSavedItem);
}

export async function updateSavedItem(
  db: SqlExecutor,
  id: string,
  patch: {
    kind?: SavedItemKind;
    category?: string;
    title?: string;
    subtitle?: string | null;
    contentText?: string | null;
    url?: string | null;
    isPinned?: boolean;
  }
): Promise<SavedItem | null> {
  const existingRow = await db.getFirstAsync<SavedItemRow>(
    `SELECT * FROM saved_items WHERE id = ?`,
    id
  );
  if (!existingRow) return null;
  const existing = mapSavedItem(existingRow);

  const nextKind = patch.kind ?? existing.kind;
  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!nextTitle) throw new Error('Title cannot be empty');

  const nextUrl =
    patch.url !== undefined
      ? resolveValidatedUrl(patch.url, nextKind === 'link')
      : existing.url;
  const nextCategory =
    patch.category !== undefined
      ? patch.category.trim() || (nextKind === 'link' ? 'Websites' : 'General')
      : existing.category;
  const nextSubtitle =
    patch.subtitle !== undefined
      ? patch.subtitle?.trim() || (nextKind === 'link' ? extractUrlDomain(nextUrl) : null)
      : existing.subtitle;
  const nextContent =
    patch.contentText !== undefined ? patch.contentText?.trim() || null : existing.contentText;
  const nextPinned = patch.isPinned ?? existing.isPinned;
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE saved_items
       SET kind = ?, category = ?, title = ?, subtitle = ?, content_text = ?,
           url = ?, is_pinned = ?, updated_at = ?
       WHERE id = ?`,
      nextKind,
      nextCategory,
      nextTitle,
      nextSubtitle,
      nextContent,
      nextUrl,
      nextPinned ? 1 : 0,
      now,
      id
    );
    await syncSavedItemSearch(db, id);
  });

  const updated = await db.getFirstAsync<SavedItemRow>(`SELECT * FROM saved_items WHERE id = ?`, id);
  return updated ? mapSavedItem(updated) : null;
}

export async function deleteSavedItem(db: SqlExecutor, id: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `DELETE FROM associations WHERE source_type = 'saved_item' AND source_id = ?`,
      id
    );
    await db.runAsync(`DELETE FROM saved_items WHERE id = ?`, id);
    await removeSearchEntry(db, 'saved_item', id);
  });
}
