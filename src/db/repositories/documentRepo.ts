import { parseFuzzyDate } from '../../domain/fuzzyDate';
import { createId } from '../../domain/ids';
import type {
  Category,
  DocumentFile,
  DocumentFileRole,
  DocumentRecord,
  PhysicalAsset,
  Sensitivity,
  Tag,
} from '../../domain/types';
import type { SqlExecutor } from '../driver';
import {
  removeSearchEntry,
  syncDocumentSearch,
  syncEventSearch,
} from '../searchSync';

interface PhysicalAssetRow {
  id: string;
  sha256: string;
  byte_size: number;
  mime_type: string;
  storage_rel_path: string;
  created_at: number;
}

interface DocumentRow {
  id: string;
  title: string;
  description: string | null;
  document_date_display: string | null;
  document_date_min: number | null;
  sensitivity: Sensitivity;
  created_at: number;
  updated_at: number;
}

interface DocumentFileRow {
  id: string;
  document_id: string;
  asset_id: string;
  role: DocumentFileRole;
  label: string | null;
  original_filename: string;
  source_note: string | null;
  is_primary: number;
  added_at: number;
}

export interface DocumentDetail {
  document: DocumentRecord;
  files: (DocumentFile & { asset: PhysicalAsset })[];
  categories: Category[];
  tags: Tag[];
}

export interface DocumentSummary {
  document: DocumentRecord;
  primaryAsset: PhysicalAsset | null;
  primaryAssetId: string | null;
  primaryMimeType: string | null;
  primaryFilename: string | null;
  primaryByteSize: number;
  fileCount: number;
  categories: Category[];
  tags: Tag[];
  people: { id: string; displayName: string }[];
  collectionCount: number;
}

export interface CategoryWithCount {
  category: Category;
  documentCount: number;
}

function mapAsset(row: PhysicalAssetRow): PhysicalAsset {
  return {
    id: row.id,
    sha256: row.sha256,
    byteSize: row.byte_size,
    mimeType: row.mime_type,
    storageRelPath: row.storage_rel_path,
    createdAt: row.created_at,
  };
}

function mapDocument(row: DocumentRow): DocumentRecord {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    documentDateDisplay: row.document_date_display,
    documentDateMin: row.document_date_min,
    sensitivity: row.sensitivity,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDocumentFile(row: DocumentFileRow): DocumentFile {
  return {
    id: row.id,
    documentId: row.document_id,
    assetId: row.asset_id,
    role: row.role,
    label: row.label,
    originalFilename: row.original_filename,
    sourceNote: row.source_note,
    isPrimary: row.is_primary === 1,
    addedAt: row.added_at,
  };
}

export async function findPhysicalAssetBySha256(
  db: SqlExecutor,
  sha256: string
): Promise<PhysicalAsset | null> {
  const row = await db.getFirstAsync<PhysicalAssetRow>(
    `SELECT * FROM physical_assets WHERE sha256 = ?`,
    sha256
  );
  return row ? mapAsset(row) : null;
}

export async function getPhysicalAssetById(
  db: SqlExecutor,
  assetId: string
): Promise<PhysicalAsset | null> {
  const row = await db.getFirstAsync<PhysicalAssetRow>(
    `SELECT * FROM physical_assets WHERE id = ?`,
    assetId
  );
  return row ? mapAsset(row) : null;
}

export async function listAllPhysicalAssets(db: SqlExecutor): Promise<PhysicalAsset[]> {
  const rows = await db.getAllAsync<PhysicalAssetRow>(
    `SELECT * FROM physical_assets ORDER BY created_at ASC`
  );
  return rows.map(mapAsset);
}

export async function createPhysicalAssetRecord(
  db: SqlExecutor,
  input: {
    id?: string;
    sha256: string;
    byteSize: number;
    mimeType: string;
    storageRelPath: string;
  }
): Promise<PhysicalAsset> {
  const id = input.id ?? createId();
  const now = Date.now();
  await db.runAsync(
    `INSERT INTO physical_assets (id, sha256, byte_size, mime_type, storage_rel_path, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(sha256) DO NOTHING`,
    id,
    input.sha256,
    input.byteSize,
    input.mimeType,
    input.storageRelPath,
    now
  );

  const row = await findPhysicalAssetBySha256(db, input.sha256);
  if (!row) throw new Error('Failed to load created physical asset');
  return row;
}

export async function getAssetReferenceCount(
  db: SqlExecutor,
  assetId: string
): Promise<number> {
  const docRef = await db.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM document_files WHERE asset_id = ?`,
    assetId
  );
  const avatarRef = await db.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM people WHERE avatar_asset_id = ?`,
    assetId
  );
  return (docRef?.cnt ?? 0) + (avatarRef?.cnt ?? 0);
}

/**
 * Deletes the PhysicalAsset DB row ONLY if zero references remain.
 * Returns the deleted PhysicalAsset so the caller can delete its encrypted blob from disk.
 */
export async function pruneOrphanedAsset(
  db: SqlExecutor,
  assetId: string
): Promise<PhysicalAsset | null> {
  const refs = await getAssetReferenceCount(db, assetId);
  if (refs > 0) return null;

  const asset = await getPhysicalAssetById(db, assetId);
  if (!asset) return null;

  await db.runAsync(`DELETE FROM physical_assets WHERE id = ?`, assetId);
  return asset;
}

export async function createDocument(
  db: SqlExecutor,
  input: {
    title: string;
    description?: string | null;
    documentDateDisplay?: string | null;
    sensitivity?: Sensitivity;
    initialFile?: {
      assetId: string;
      role?: DocumentFileRole;
      label?: string | null;
      originalFilename: string;
      sourceNote?: string | null;
    };
    categoryIds?: string[];
    tagIds?: string[];
  }
): Promise<DocumentDetail> {
  const title = input.title.trim();
  if (!title) throw new Error('Document title cannot be empty');

  const rawDateDisplay = input.documentDateDisplay?.trim() || null;
  const parsedDate = parseFuzzyDate(rawDateDisplay);
  const now = Date.now();
  const docId = createId();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO documents (
         id, title, description, document_date_display, document_date_min,
         sensitivity, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      docId,
      title,
      input.description ?? null,
      parsedDate?.display ?? rawDateDisplay,
      parsedDate?.dateMin ?? null,
      input.sensitivity ?? 'standard',
      now,
      now
    );

    if (input.initialFile) {
      await db.runAsync(
        `INSERT INTO document_files (
           id, document_id, asset_id, role, label, original_filename,
           source_note, is_primary, added_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        createId(),
        docId,
        input.initialFile.assetId,
        input.initialFile.role ?? 'original',
        input.initialFile.label ?? null,
        input.initialFile.originalFilename,
        input.initialFile.sourceNote ?? null,
        1,
        now
      );
    }

    if (input.categoryIds?.length) {
      for (const catId of new Set(input.categoryIds)) {
        await db.runAsync(
          `INSERT INTO document_categories (document_id, category_id) VALUES (?, ?)
           ON CONFLICT DO NOTHING`,
          docId,
          catId
        );
      }
    }

    if (input.tagIds?.length) {
      for (const tagId of new Set(input.tagIds)) {
        await db.runAsync(
          `INSERT INTO document_tags (document_id, tag_id) VALUES (?, ?)
           ON CONFLICT DO NOTHING`,
          docId,
          tagId
        );
      }
    }

    await syncDocumentSearch(db, docId);
  });

  const detail = await getDocumentDetail(db, docId);
  if (!detail) throw new Error('Failed to load created document');
  return detail;
}

export async function getDocumentDetail(
  db: SqlExecutor,
  documentId: string
): Promise<DocumentDetail | null> {
  const row = await db.getFirstAsync<DocumentRow>(
    `SELECT * FROM documents WHERE id = ?`,
    documentId
  );
  if (!row) return null;

  const fileRows = await db.getAllAsync<DocumentFileRow & {
    asset_sha256: string;
    asset_byte_size: number;
    asset_mime_type: string;
    asset_storage_rel_path: string;
    asset_created_at: number;
  }>(
    `SELECT df.*, pa.sha256 AS asset_sha256, pa.byte_size AS asset_byte_size,
            pa.mime_type AS asset_mime_type, pa.storage_rel_path AS asset_storage_rel_path,
            pa.created_at AS asset_created_at
     FROM document_files df
     JOIN physical_assets pa ON pa.id = df.asset_id
     WHERE df.document_id = ?
     ORDER BY df.is_primary DESC, df.added_at DESC`,
    documentId
  );

  const categories = await db.getAllAsync<{
    id: string;
    name: string;
    parent_id: string | null;
    color_token: string | null;
  }>(
    `SELECT c.* FROM categories c
     JOIN document_categories dc ON dc.category_id = c.id
     WHERE dc.document_id = ?
     ORDER BY c.name COLLATE NOCASE ASC`,
    documentId
  );

  const tags = await db.getAllAsync<Tag>(
    `SELECT t.* FROM tags t
     JOIN document_tags dt ON dt.tag_id = t.id
     WHERE dt.document_id = ?
     ORDER BY t.name COLLATE NOCASE ASC`,
    documentId
  );

  return {
    document: mapDocument(row),
    files: fileRows.map((fr) => ({
      ...mapDocumentFile(fr),
      asset: {
        id: fr.asset_id,
        sha256: fr.asset_sha256,
        byteSize: fr.asset_byte_size,
        mimeType: fr.asset_mime_type,
        storageRelPath: fr.asset_storage_rel_path,
        createdAt: fr.asset_created_at,
      },
    })),
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      parentId: c.parent_id,
      colorToken: c.color_token,
    })),
    tags,
  };
}

export async function listDocuments(
  db: SqlExecutor,
  filter?: {
    categoryId?: string;
    tagId?: string;
    sensitivity?: Sensitivity;
  }
): Promise<DocumentRecord[]> {
  const joins: string[] = [];
  const wheres: string[] = [];
  const params: (string | number)[] = [];

  if (filter?.categoryId) {
    joins.push(`JOIN document_categories dc ON dc.document_id = d.id`);
    wheres.push(`dc.category_id = ?`);
    params.push(filter.categoryId);
  }
  if (filter?.tagId) {
    joins.push(`JOIN document_tags dt ON dt.document_id = d.id`);
    wheres.push(`dt.tag_id = ?`);
    params.push(filter.tagId);
  }
  if (filter?.sensitivity) {
    wheres.push(`d.sensitivity = ?`);
    params.push(filter.sensitivity);
  }

  const whereClause = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
  const rows = await db.getAllAsync<DocumentRow>(
    `SELECT DISTINCT d.* FROM documents d
     ${joins.join(' ')}
     ${whereClause}
     ORDER BY d.updated_at DESC`,
    ...params
  );
  return rows.map(mapDocument);
}

export type DocumentSortOrder = 'recent' | 'date_desc' | 'title_asc';

export async function listDocumentSummaries(
  db: SqlExecutor,
  filter?: {
    categoryId?: string;
    tagId?: string;
    personId?: string;
    sensitivity?: Sensitivity;
    uncategorizedOnly?: boolean;
    mimePrefix?: string;
    query?: string;
    sort?: DocumentSortOrder;
    limit?: number;
    offset?: number;
  }
): Promise<DocumentSummary[]> {
  const joins: string[] = [];
  const wheres: string[] = [];
  const params: (string | number)[] = [];

  if (filter?.categoryId) {
    joins.push(`JOIN document_categories dc ON dc.document_id = d.id`);
    wheres.push(`dc.category_id = ?`);
    params.push(filter.categoryId);
  }
  if (filter?.tagId) {
    joins.push(`JOIN document_tags dt ON dt.document_id = d.id`);
    wheres.push(`dt.tag_id = ?`);
    params.push(filter.tagId);
  }
  if (filter?.personId) {
    joins.push(
      `JOIN associations a_p ON a_p.source_type = 'document' AND a_p.source_id = d.id AND a_p.target_type = 'person'`
    );
    wheres.push(`a_p.target_id = ?`);
    params.push(filter.personId);
  }
  if (filter?.sensitivity) {
    wheres.push(`d.sensitivity = ?`);
    params.push(filter.sensitivity);
  }
  if (filter?.uncategorizedOnly) {
    wheres.push(
      `NOT EXISTS (SELECT 1 FROM document_categories dc_u WHERE dc_u.document_id = d.id)`
    );
  }
  const escapeLike = (v: string) => v.replace(/[\\%_]/g, '\\$&');

  if (filter?.mimePrefix) {
    wheres.push(
      `EXISTS (SELECT 1 FROM document_files df_m JOIN physical_assets pa_m ON pa_m.id = df_m.asset_id WHERE df_m.document_id = d.id AND LOWER(pa_m.mime_type) LIKE ? ESCAPE '\\')`
    );
    params.push(`${escapeLike(filter.mimePrefix.toLowerCase())}%`);
  }

  const q = filter?.query?.trim().toLowerCase() ?? '';
  if (q) {
    const like = `%${escapeLike(q)}%`;
    wheres.push(`(
      LOWER(d.title) LIKE ? ESCAPE '\\'
      OR LOWER(COALESCE(d.description, '')) LIKE ? ESCAPE '\\'
      OR LOWER(COALESCE(d.document_date_display, '')) LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM document_files df_q WHERE df_q.document_id = d.id AND LOWER(df_q.original_filename) LIKE ? ESCAPE '\\')
      OR EXISTS (SELECT 1 FROM document_categories dc_q JOIN categories c_q ON c_q.id = dc_q.category_id WHERE dc_q.document_id = d.id AND LOWER(c_q.name) LIKE ? ESCAPE '\\')
      OR EXISTS (SELECT 1 FROM document_tags dt_q JOIN tags t_q ON t_q.id = dt_q.tag_id WHERE dt_q.document_id = d.id AND LOWER(t_q.name) LIKE ? ESCAPE '\\')
      OR EXISTS (SELECT 1 FROM associations a_q JOIN people p_q ON p_q.id = a_q.target_id WHERE a_q.source_type = 'document' AND a_q.source_id = d.id AND a_q.target_type = 'person' AND LOWER(p_q.display_name) LIKE ? ESCAPE '\\')
    )`);
    params.push(like, like, like, like, like, like, like);
  }

  const orderBy =
    filter?.sort === 'title_asc'
      ? `d.title COLLATE NOCASE ASC, d.id ASC`
      : filter?.sort === 'date_desc'
        ? `COALESCE(d.document_date_min, 0) DESC, d.updated_at DESC, d.id ASC`
        : `d.updated_at DESC, d.id ASC`;

  const hasValidLimit = filter?.limit !== undefined && Number.isFinite(filter.limit);
  const safeLimit = hasValidLimit ? Math.max(1, Math.floor(filter!.limit!)) : null;
  const hasValidOffset =
    hasValidLimit && filter?.offset !== undefined && Number.isFinite(filter.offset);
  const safeOffset = hasValidOffset ? Math.max(0, Math.floor(filter!.offset!)) : null;

  let limitClause = '';
  if (safeLimit !== null) {
    limitClause = 'LIMIT ?';
    params.push(safeLimit);
    if (safeOffset !== null) {
      limitClause += ' OFFSET ?';
      params.push(safeOffset);
    }
  }

  const whereClause = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
  const docRows = await db.getAllAsync<DocumentRow>(
    `SELECT DISTINCT d.* FROM documents d
     ${joins.join(' ')}
     ${whereClause}
     ORDER BY ${orderBy}
     ${limitClause}`,
    ...params
  );

  const docs = docRows.map(mapDocument);
  if (docs.length === 0) return [];

  const docIds = docs.map((d) => d.id);
  const placeholders = docIds.map(() => '?').join(', ');

  const [fileRows, catRows, tagRows, personRows, colCountRows] = await Promise.all([
    db.getAllAsync<{
      document_id: string;
      asset_id: string;
      original_filename: string;
      is_primary: number;
      added_at: number;
      sha256: string;
      mime_type: string;
      byte_size: number;
      storage_rel_path: string;
      asset_created_at: number;
    }>(
      `SELECT df.document_id, df.asset_id, df.original_filename, df.is_primary, df.added_at,
              pa.sha256, pa.mime_type, pa.byte_size, pa.storage_rel_path, pa.created_at AS asset_created_at
       FROM document_files df
       JOIN physical_assets pa ON pa.id = df.asset_id
       WHERE df.document_id IN (${placeholders})
       ORDER BY df.is_primary DESC, df.added_at DESC`,
      ...docIds
    ),
    db.getAllAsync<{
      document_id: string;
      id: string;
      name: string;
      parent_id: string | null;
      color_token: string | null;
    }>(
      `SELECT dc.document_id, c.id, c.name, c.parent_id, c.color_token
       FROM document_categories dc
       JOIN categories c ON c.id = dc.category_id
       WHERE dc.document_id IN (${placeholders})
       ORDER BY c.name COLLATE NOCASE ASC`,
      ...docIds
    ),
    db.getAllAsync<{
      document_id: string;
      id: string;
      name: string;
    }>(
      `SELECT dt.document_id, t.id, t.name
       FROM document_tags dt
       JOIN tags t ON t.id = dt.tag_id
       WHERE dt.document_id IN (${placeholders})
       ORDER BY t.name COLLATE NOCASE ASC`,
      ...docIds
    ),
    db.getAllAsync<{
      document_id: string;
      id: string;
      display_name: string;
    }>(
      `SELECT DISTINCT a.source_id AS document_id, p.id, p.display_name
       FROM associations a
       JOIN people p ON p.id = a.target_id
       WHERE a.source_type = 'document' AND a.target_type = 'person'
         AND a.source_id IN (${placeholders})
       ORDER BY p.display_name COLLATE NOCASE ASC`,
      ...docIds
    ),
    db.getAllAsync<{ document_id: string; cnt: number }>(
      `SELECT document_id, COUNT(*) AS cnt
       FROM collection_items
       WHERE document_id IN (${placeholders})
       GROUP BY document_id`,
      ...docIds
    ),
  ]);

  const filesByDoc = new Map<
    string,
    {
      count: number;
      asset: PhysicalAsset;
      filename: string | null;
    }
  >();
  for (const fr of fileRows) {
    const existing = filesByDoc.get(fr.document_id);
    if (!existing) {
      filesByDoc.set(fr.document_id, {
        count: 1,
        asset: {
          id: fr.asset_id,
          sha256: fr.sha256,
          byteSize: fr.byte_size,
          mimeType: fr.mime_type,
          storageRelPath: fr.storage_rel_path,
          createdAt: fr.asset_created_at,
        },
        filename: fr.original_filename,
      });
    } else {
      existing.count += 1;
    }
  }

  const catsByDoc = new Map<string, Category[]>();
  for (const cr of catRows) {
    const list = catsByDoc.get(cr.document_id) ?? [];
    list.push({
      id: cr.id,
      name: cr.name,
      parentId: cr.parent_id,
      colorToken: cr.color_token,
    });
    catsByDoc.set(cr.document_id, list);
  }

  const tagsByDoc = new Map<string, Tag[]>();
  for (const tr of tagRows) {
    const list = tagsByDoc.get(tr.document_id) ?? [];
    list.push({ id: tr.id, name: tr.name });
    tagsByDoc.set(tr.document_id, list);
  }

  const peopleByDoc = new Map<string, { id: string; displayName: string }[]>();
  for (const pr of personRows) {
    const list = peopleByDoc.get(pr.document_id) ?? [];
    list.push({ id: pr.id, displayName: pr.display_name });
    peopleByDoc.set(pr.document_id, list);
  }

  const colCountByDoc = new Map<string, number>();
  for (const cc of colCountRows) {
    colCountByDoc.set(cc.document_id, cc.cnt);
  }

  return docs.map((doc) => {
    const fInfo = filesByDoc.get(doc.id);
    return {
      document: doc,
      primaryAsset: fInfo?.asset ?? null,
      primaryAssetId: fInfo?.asset.id ?? null,
      primaryMimeType: fInfo?.asset.mimeType ?? null,
      primaryFilename: fInfo?.filename ?? null,
      primaryByteSize: fInfo?.asset.byteSize ?? 0,
      fileCount: fInfo?.count ?? 0,
      categories: catsByDoc.get(doc.id) ?? [],
      tags: tagsByDoc.get(doc.id) ?? [],
      people: peopleByDoc.get(doc.id) ?? [],
      collectionCount: colCountByDoc.get(doc.id) ?? 0,
    };
  });
}

export async function listCategoryCounts(db: SqlExecutor): Promise<{
  categories: CategoryWithCount[];
  uncategorizedCount: number;
  totalCount: number;
}> {
  const [cats, countRows, totalRow, uncatRow] = await Promise.all([
    listCategories(db),
    db.getAllAsync<{ category_id: string; cnt: number }>(
      `SELECT category_id, COUNT(*) AS cnt FROM document_categories GROUP BY category_id`
    ),
    db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM documents`),
    db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM documents d
       WHERE NOT EXISTS (SELECT 1 FROM document_categories dc WHERE dc.document_id = d.id)`
    ),
  ]);

  const countMap = new Map(countRows.map((r) => [r.category_id, r.cnt]));
  return {
    categories: cats.map((category) => ({
      category,
      documentCount: countMap.get(category.id) ?? 0,
    })),
    uncategorizedCount: uncatRow?.cnt ?? 0,
    totalCount: totalRow?.cnt ?? 0,
  };
}

export async function updateDocument(
  db: SqlExecutor,
  documentId: string,
  patch: {
    title?: string;
    description?: string | null;
    documentDateDisplay?: string | null;
    sensitivity?: Sensitivity;
  }
): Promise<DocumentRecord | null> {
  const existingRow = await db.getFirstAsync<DocumentRow>(
    `SELECT * FROM documents WHERE id = ?`,
    documentId
  );
  if (!existingRow) return null;
  const existing = mapDocument(existingRow);

  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!nextTitle) throw new Error('Document title cannot be empty');

  const nextDateInput =
    patch.documentDateDisplay !== undefined
      ? patch.documentDateDisplay?.trim() || null
      : undefined;
  const parsedDate =
    nextDateInput !== undefined ? parseFuzzyDate(nextDateInput) : null;

  const now = Date.now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE documents
       SET title = ?, description = ?, document_date_display = ?, document_date_min = ?,
           sensitivity = ?, updated_at = ?
       WHERE id = ?`,
      nextTitle,
      patch.description !== undefined ? patch.description : existing.description,
      nextDateInput !== undefined
        ? parsedDate?.display ?? nextDateInput
        : existing.documentDateDisplay,
      nextDateInput !== undefined
        ? parsedDate?.dateMin ?? null
        : existing.documentDateMin,
      patch.sensitivity ?? existing.sensitivity,
      now,
      documentId
    );
    await syncDocumentSearch(db, documentId);
  });

  const updated = await db.getFirstAsync<DocumentRow>(
    `SELECT * FROM documents WHERE id = ?`,
    documentId
  );
  return updated ? mapDocument(updated) : null;
}

export async function addDocumentFile(
  db: SqlExecutor,
  input: {
    documentId: string;
    assetId: string;
    role: DocumentFileRole;
    label?: string | null;
    originalFilename: string;
    sourceNote?: string | null;
    makePrimary?: boolean;
  }
): Promise<DocumentFile> {
  const now = Date.now();
  const id = createId();

  await db.withTransactionAsync(async () => {
    const existingCount = await db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM document_files WHERE document_id = ?`,
      input.documentId
    );
    const shouldBePrimary = input.makePrimary || (existingCount?.cnt ?? 0) === 0;

    if (shouldBePrimary) {
      await db.runAsync(
        `UPDATE document_files SET is_primary = 0 WHERE document_id = ?`,
        input.documentId
      );
    }

    await db.runAsync(
      `INSERT INTO document_files (
         id, document_id, asset_id, role, label, original_filename, source_note, is_primary, added_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.documentId,
      input.assetId,
      input.role,
      input.label ?? null,
      input.originalFilename,
      input.sourceNote ?? null,
      shouldBePrimary ? 1 : 0,
      now
    );

    await db.runAsync(`UPDATE documents SET updated_at = ? WHERE id = ?`, now, input.documentId);
    await syncDocumentSearch(db, input.documentId);
  });

  const row = await db.getFirstAsync<DocumentFileRow>(
    `SELECT * FROM document_files WHERE id = ?`,
    id
  );
  if (!row) throw new Error('Failed to load created document file');
  return mapDocumentFile(row);
}

export async function setPrimaryDocumentFile(
  db: SqlExecutor,
  documentId: string,
  documentFileId: string
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const target = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM document_files WHERE id = ? AND document_id = ?`,
      documentFileId,
      documentId
    );
    if (!target) {
      throw new Error('Target document file does not belong to this document');
    }
    await db.runAsync(
      `UPDATE document_files SET is_primary = 0 WHERE document_id = ?`,
      documentId
    );
    await db.runAsync(
      `UPDATE document_files SET is_primary = 1 WHERE id = ? AND document_id = ?`,
      documentFileId,
      documentId
    );
    await db.runAsync(`UPDATE documents SET updated_at = ? WHERE id = ?`, Date.now(), documentId);
  });
}

/**
 * Removes one DocumentFile representation from a logical Document and prunes
 * its PhysicalAsset if no remaining references exist.
 */
export async function removeDocumentFile(
  db: SqlExecutor,
  documentFileId: string
): Promise<PhysicalAsset | null> {
  const fileRow = await db.getFirstAsync<DocumentFileRow>(
    `SELECT * FROM document_files WHERE id = ?`,
    documentFileId
  );
  if (!fileRow) return null;

  let pruned: PhysicalAsset | null = null;
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM document_files WHERE id = ?`, documentFileId);
    if (fileRow.is_primary === 1) {
      const replacement = await db.getFirstAsync<{ id: string }>(
        `SELECT id FROM document_files WHERE document_id = ? ORDER BY added_at DESC LIMIT 1`,
        fileRow.document_id
      );
      if (replacement) {
        await db.runAsync(
          `UPDATE document_files SET is_primary = 1 WHERE id = ?`,
          replacement.id
        );
      }
    }
    pruned = await pruneOrphanedAsset(db, fileRow.asset_id);
    await syncDocumentSearch(db, fileRow.document_id);
  });

  return pruned;
}

/**
 * Permanently deletes a logical Document and all its DocumentFile entries,
 * returning any PhysicalAssets that became unreferenced so blobs can be scrubbed from disk.
 */
export async function deleteDocumentPermanently(
  db: SqlExecutor,
  documentId: string
): Promise<PhysicalAsset[]> {
  const files = await db.getAllAsync<{ asset_id: string }>(
    `SELECT DISTINCT asset_id FROM document_files WHERE document_id = ?`,
    documentId
  );

  const orphanedAssets: PhysicalAsset[] = [];

  await db.withTransactionAsync(async () => {
    const linkedEvents = await db.getAllAsync<{ target_id: string }>(
      `SELECT DISTINCT target_id FROM associations
       WHERE source_type = 'document' AND source_id = ? AND target_type = 'event'`,
      documentId
    );
    const factRows = await db.getAllAsync<{ id: string; value_json: string | null }>(
      `SELECT id, value_json FROM person_facts WHERE value_json LIKE ?`,
      `%${documentId}%`
    );
    const now = Date.now();
    for (const fact of factRows) {
      if (!fact.value_json) continue;
      try {
        const parsed = JSON.parse(fact.value_json) as Record<string, unknown>;
        if (parsed && parsed.linkedDocumentId === documentId) {
          delete parsed.linkedDocumentId;
          await db.runAsync(
            `UPDATE person_facts SET value_json = ?, updated_at = ? WHERE id = ?`,
            JSON.stringify(parsed),
            now,
            fact.id
          );
        }
      } catch {
        // Ignore malformed JSON
      }
    }

    await db.runAsync(
      `DELETE FROM associations WHERE source_type = 'document' AND source_id = ?`,
      documentId
    );
    await db.runAsync(`DELETE FROM documents WHERE id = ?`, documentId);
    await removeSearchEntry(db, 'document', documentId);

    for (const ev of linkedEvents) {
      await syncEventSearch(db, ev.target_id);
    }

    for (const f of files) {
      const pruned = await pruneOrphanedAsset(db, f.asset_id);
      if (pruned) orphanedAssets.push(pruned);
    }
  });

  return orphanedAssets;
}

export async function setDocumentCategories(
  db: SqlExecutor,
  documentId: string,
  categoryIds: string[]
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM document_categories WHERE document_id = ?`, documentId);
    for (const catId of new Set(categoryIds)) {
      await db.runAsync(
        `INSERT INTO document_categories (document_id, category_id) VALUES (?, ?)
         ON CONFLICT DO NOTHING`,
        documentId,
        catId
      );
    }
    await syncDocumentSearch(db, documentId);
  });
}

export async function setDocumentTags(
  db: SqlExecutor,
  documentId: string,
  tagIds: string[]
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM document_tags WHERE document_id = ?`, documentId);
    for (const tagId of new Set(tagIds)) {
      await db.runAsync(
        `INSERT INTO document_tags (document_id, tag_id) VALUES (?, ?)
         ON CONFLICT DO NOTHING`,
        documentId,
        tagId
      );
    }
    await syncDocumentSearch(db, documentId);
  });
}

export async function listCategories(db: SqlExecutor): Promise<Category[]> {
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    parent_id: string | null;
    color_token: string | null;
  }>(`SELECT * FROM categories ORDER BY name COLLATE NOCASE ASC`);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    parentId: r.parent_id,
    colorToken: r.color_token,
  }));
}

export async function createCategory(
  db: SqlExecutor,
  name: string,
  colorToken?: string | null
): Promise<Category> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Category name cannot be empty');
  const existing = await db.getFirstAsync<{
    id: string;
    name: string;
    parent_id: string | null;
    color_token: string | null;
  }>(`SELECT * FROM categories WHERE name = ? COLLATE NOCASE`, trimmed);
  if (existing) {
    return {
      id: existing.id,
      name: existing.name,
      parentId: existing.parent_id,
      colorToken: existing.color_token,
    };
  }
  const id = createId();
  await db.runAsync(
    `INSERT INTO categories (id, name, color_token) VALUES (?, ?, ?)
     ON CONFLICT(name) DO NOTHING`,
    id,
    trimmed,
    colorToken ?? null
  );
  const row = await db.getFirstAsync<{
    id: string;
    name: string;
    parent_id: string | null;
    color_token: string | null;
  }>(`SELECT * FROM categories WHERE name = ? COLLATE NOCASE`, trimmed);
  if (!row) throw new Error('Failed to load category');
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    colorToken: row.color_token,
  };
}

export async function renameCategory(
  db: SqlExecutor,
  categoryId: string,
  name: string
): Promise<Category | null> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Category name cannot be empty');

  await db.withTransactionAsync(async () => {
    const affectedDocs = await db.getAllAsync<{ document_id: string }>(
      `SELECT document_id FROM document_categories WHERE category_id = ?`,
      categoryId
    );
    await db.runAsync(`UPDATE categories SET name = ? WHERE id = ?`, trimmed, categoryId);
    for (const d of affectedDocs) {
      await syncDocumentSearch(db, d.document_id);
    }
  });

  const row = await db.getFirstAsync<{
    id: string;
    name: string;
    parent_id: string | null;
    color_token: string | null;
  }>(`SELECT * FROM categories WHERE id = ?`, categoryId);
  return row
    ? {
        id: row.id,
        name: row.name,
        parentId: row.parent_id,
        colorToken: row.color_token,
      }
    : null;
}

export async function deleteCategory(db: SqlExecutor, categoryId: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    const affectedDocs = await db.getAllAsync<{ document_id: string }>(
      `SELECT document_id FROM document_categories WHERE category_id = ?`,
      categoryId
    );
    await db.runAsync(`DELETE FROM document_categories WHERE category_id = ?`, categoryId);
    await db.runAsync(`DELETE FROM categories WHERE id = ?`, categoryId);
    for (const d of affectedDocs) {
      await syncDocumentSearch(db, d.document_id);
    }
  });
}

export async function listTags(db: SqlExecutor): Promise<Tag[]> {
  return db.getAllAsync<Tag>(`SELECT * FROM tags ORDER BY name COLLATE NOCASE ASC`);
}

export async function createTag(db: SqlExecutor, name: string): Promise<Tag> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Tag name cannot be empty');
  const existing = await db.getFirstAsync<Tag>(
    `SELECT * FROM tags WHERE name = ? COLLATE NOCASE`,
    trimmed
  );
  if (existing) return existing;
  const id = createId();
  await db.runAsync(
    `INSERT INTO tags (id, name) VALUES (?, ?)
     ON CONFLICT(name) DO NOTHING`,
    id,
    trimmed
  );
  const row = await db.getFirstAsync<Tag>(
    `SELECT * FROM tags WHERE name = ? COLLATE NOCASE`,
    trimmed
  );
  if (!row) throw new Error('Failed to load tag');
  return row;
}
