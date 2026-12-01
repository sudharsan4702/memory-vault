import { createId } from '../../domain/ids';
import type {
  Association,
  AssociationSourceType,
  AssociationTargetType,
  Category,
  Collection,
  CollectionItem,
  CollectionPurposeType,
  DocumentFile,
  DocumentRecord,
  Sensitivity,
  TransitiveDocumentLink,
} from '../../domain/types';
import type { SqlExecutor } from '../driver';
import {
  removeSearchEntry,
  syncDocumentSearch,
  syncEventSearch,
  syncPersonSearch,
  syncSavedItemSearch,
  syncSimpleEntitySearch,
} from '../searchSync';

interface CollectionRow {
  id: string;
  name: string;
  description: string | null;
  purpose_type: CollectionPurposeType | null;
  created_at: number;
  updated_at: number;
}

interface CollectionItemRow {
  id: string;
  collection_id: string;
  document_id: string;
  pinned_document_file_id: string | null;
  sort_order: number;
  notes: string | null;
  added_at: number;
}

interface AssociationRow {
  id: string;
  source_type: AssociationSourceType;
  source_id: string;
  target_type: AssociationTargetType;
  target_id: string;
  role_label: string | null;
  notes: string | null;
  created_at: number;
}

function mapCollection(row: CollectionRow): Collection {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    purposeType: row.purpose_type,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCollectionItem(row: CollectionItemRow): CollectionItem {
  return {
    id: row.id,
    collectionId: row.collection_id,
    documentId: row.document_id,
    pinnedDocumentFileId: row.pinned_document_file_id,
    sortOrder: row.sort_order,
    notes: row.notes,
    addedAt: row.added_at,
  };
}

function mapAssociation(row: AssociationRow): Association {
  return {
    id: row.id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    targetType: row.target_type,
    targetId: row.target_id,
    roleLabel: row.role_label,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

export async function createCollection(
  db: SqlExecutor,
  input: {
    name: string;
    description?: string | null;
    purposeType?: CollectionPurposeType | null;
  }
): Promise<Collection> {
  const name = input.name.trim();
  if (!name) throw new Error('Collection name cannot be empty');
  const now = Date.now();
  const id = createId();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO collections (id, name, description, purpose_type, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      name,
      input.description ?? null,
      input.purposeType ?? 'custom',
      now,
      now
    );
    await syncSimpleEntitySearch(
      db,
      'collection',
      id,
      name,
      input.purposeType ?? 'Collection',
      input.description ?? ''
    );
  });

  const row = await db.getFirstAsync<CollectionRow>(`SELECT * FROM collections WHERE id = ?`, id);
  if (!row) throw new Error('Failed to load created collection');
  return mapCollection(row);
}

export async function listCollections(db: SqlExecutor): Promise<Collection[]> {
  const rows = await db.getAllAsync<CollectionRow>(
    `SELECT * FROM collections ORDER BY updated_at DESC`
  );
  return rows.map(mapCollection);
}

export async function updateCollection(
  db: SqlExecutor,
  collectionId: string,
  patch: { name?: string; description?: string | null }
): Promise<Collection | null> {
  const existing = await db.getFirstAsync<CollectionRow>(
    `SELECT * FROM collections WHERE id = ?`,
    collectionId
  );
  if (!existing) return null;

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) throw new Error('Collection name cannot be empty');
  const nextDesc =
    patch.description !== undefined ? patch.description?.trim() || null : existing.description;
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    const items = await db.getAllAsync<{ document_id: string }>(
      `SELECT document_id FROM collection_items WHERE collection_id = ?`,
      collectionId
    );
    await db.runAsync(
      `UPDATE collections SET name = ?, description = ?, updated_at = ? WHERE id = ?`,
      nextName,
      nextDesc,
      now,
      collectionId
    );
    await syncSimpleEntitySearch(
      db,
      'collection',
      collectionId,
      nextName,
      existing.purpose_type ?? 'Collection',
      nextDesc ?? ''
    );
    for (const it of items) {
      await syncDocumentSearch(db, it.document_id);
    }
  });

  const updated = await db.getFirstAsync<CollectionRow>(
    `SELECT * FROM collections WHERE id = ?`,
    collectionId
  );
  return updated ? mapCollection(updated) : null;
}

export async function listCollectionsForDocument(
  db: SqlExecutor,
  documentId: string
): Promise<Collection[]> {
  const rows = await db.getAllAsync<CollectionRow>(
    `SELECT c.*
     FROM collections c
     JOIN collection_items ci ON ci.collection_id = c.id
     WHERE ci.document_id = ?
     ORDER BY c.name COLLATE NOCASE ASC`,
    documentId
  );
  return rows.map(mapCollection);
}

export interface CollectionSummary {
  collection: Collection;
  itemCount: number;
}

export async function listCollectionSummaries(
  db: SqlExecutor
): Promise<CollectionSummary[]> {
  const [cols, counts] = await Promise.all([
    listCollections(db),
    db.getAllAsync<{ collection_id: string; cnt: number }>(
      `SELECT collection_id, COUNT(*) AS cnt FROM collection_items GROUP BY collection_id`
    ),
  ]);
  const countMap = new Map(counts.map((c) => [c.collection_id, c.cnt]));
  return cols.map((collection) => ({
    collection,
    itemCount: countMap.get(collection.id) ?? 0,
  }));
}

export interface CollectionDetailItem {
  item: CollectionItem;
  document: DocumentRecord;
  resolvedFile:
    | (DocumentFile & {
        sha256: string;
        storageRelPath: string;
        mimeType: string;
        byteSize: number;
      })
    | null;
}

export async function getCollectionDetail(
  db: SqlExecutor,
  collectionId: string
): Promise<{ collection: Collection; items: CollectionDetailItem[] } | null> {
  const row = await db.getFirstAsync<CollectionRow>(
    `SELECT * FROM collections WHERE id = ?`,
    collectionId
  );
  if (!row) return null;

  const itemRows = await db.getAllAsync<CollectionItemRow>(
    `SELECT * FROM collection_items WHERE collection_id = ? ORDER BY sort_order ASC, added_at ASC`,
    collectionId
  );

  const items: CollectionDetailItem[] = [];
  for (const itemRow of itemRows) {
    const docRow = await db.getFirstAsync<{
      id: string;
      title: string;
      description: string | null;
      document_date_display: string | null;
      document_date_min: number | null;
      sensitivity: Sensitivity;
      created_at: number;
      updated_at: number;
    }>(`SELECT * FROM documents WHERE id = ?`, itemRow.document_id);
    if (!docRow) continue;

    const fileRow = itemRow.pinned_document_file_id
      ? await db.getFirstAsync<{
          id: string;
          document_id: string;
          asset_id: string;
          role: DocumentFile['role'];
          label: string | null;
          original_filename: string;
          source_note: string | null;
          is_primary: number;
          added_at: number;
          sha256: string;
          storage_rel_path: string;
          mime_type: string;
          byte_size: number;
        }>(
          `SELECT df.*, pa.sha256, pa.storage_rel_path, pa.mime_type, pa.byte_size
           FROM document_files df
           JOIN physical_assets pa ON pa.id = df.asset_id
           WHERE df.id = ? AND df.document_id = ?`,
          itemRow.pinned_document_file_id,
          itemRow.document_id
        )
      : await db.getFirstAsync<{
          id: string;
          document_id: string;
          asset_id: string;
          role: DocumentFile['role'];
          label: string | null;
          original_filename: string;
          source_note: string | null;
          is_primary: number;
          added_at: number;
          sha256: string;
          storage_rel_path: string;
          mime_type: string;
          byte_size: number;
        }>(
          `SELECT df.*, pa.sha256, pa.storage_rel_path, pa.mime_type, pa.byte_size
           FROM document_files df
           JOIN physical_assets pa ON pa.id = df.asset_id
           WHERE df.document_id = ?
           ORDER BY df.is_primary DESC, df.added_at DESC
           LIMIT 1`,
          itemRow.document_id
        );

    items.push({
      item: mapCollectionItem(itemRow),
      document: {
        id: docRow.id,
        title: docRow.title,
        description: docRow.description,
        documentDateDisplay: docRow.document_date_display,
        documentDateMin: docRow.document_date_min,
        sensitivity: docRow.sensitivity,
        createdAt: docRow.created_at,
        updatedAt: docRow.updated_at,
      },
      resolvedFile: fileRow
        ? {
            id: fileRow.id,
            documentId: fileRow.document_id,
            assetId: fileRow.asset_id,
            role: fileRow.role,
            label: fileRow.label,
            originalFilename: fileRow.original_filename,
            sourceNote: fileRow.source_note,
            isPrimary: fileRow.is_primary === 1,
            addedAt: fileRow.added_at,
            sha256: fileRow.sha256,
            storageRelPath: fileRow.storage_rel_path,
            mimeType: fileRow.mime_type,
            byteSize: fileRow.byte_size,
          }
        : null,
    });
  }

  return { collection: mapCollection(row), items };
}

export async function addDocumentToCollection(
  db: SqlExecutor,
  input: {
    collectionId: string;
    documentId: string;
    pinnedDocumentFileId?: string | null;
    notes?: string | null;
  }
): Promise<CollectionItem> {
  const now = Date.now();
  const id = createId();

  const saved = await db.withTransactionAsync(async () => {
    if (input.pinnedDocumentFileId) {
      const validFile = await db.getFirstAsync<{ id: string }>(
        `SELECT id FROM document_files WHERE id = ? AND document_id = ?`,
        input.pinnedDocumentFileId,
        input.documentId
      );
      if (!validFile) {
        throw new Error('Pinned file copy does not belong to this document');
      }
    }

    const existing = await db.getFirstAsync<CollectionItemRow>(
      `SELECT * FROM collection_items WHERE collection_id = ? AND document_id = ?`,
      input.collectionId,
      input.documentId
    );
    if (existing) {
      if (input.pinnedDocumentFileId !== undefined) {
        await db.runAsync(
          `UPDATE collection_items SET pinned_document_file_id = ? WHERE id = ?`,
          input.pinnedDocumentFileId,
          existing.id
        );
      }
      const refreshed = await db.getFirstAsync<CollectionItemRow>(
        `SELECT * FROM collection_items WHERE id = ?`,
        existing.id
      );
      return mapCollectionItem(refreshed ?? existing);
    }

    const maxRow = await db.getFirstAsync<{ max_order: number | null }>(
      `SELECT MAX(sort_order) AS max_order FROM collection_items WHERE collection_id = ?`,
      input.collectionId
    );
    const sortOrder = (maxRow?.max_order ?? -1) + 1;

    await db.runAsync(
      `INSERT INTO collection_items (
         id, collection_id, document_id, pinned_document_file_id, sort_order, notes, added_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.collectionId,
      input.documentId,
      input.pinnedDocumentFileId ?? null,
      sortOrder,
      input.notes ?? null,
      now
    );
    await db.runAsync(`UPDATE collections SET updated_at = ? WHERE id = ?`, now, input.collectionId);
    await syncDocumentSearch(db, input.documentId);

    const created = await db.getFirstAsync<CollectionItemRow>(
      `SELECT * FROM collection_items WHERE id = ?`,
      id
    );
    if (!created) throw new Error('Failed to load created collection item');
    return mapCollectionItem(created);
  });

  return saved;
}

/**
 * Non-destructive removal: removes document from this collection only.
 */
export async function removeDocumentFromCollection(
  db: SqlExecutor,
  collectionId: string,
  documentId: string
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `DELETE FROM collection_items WHERE collection_id = ? AND document_id = ?`,
      collectionId,
      documentId
    );
    await syncDocumentSearch(db, documentId);
  });
}

export async function deleteCollection(db: SqlExecutor, collectionId: string): Promise<void> {
  const items = await db.getAllAsync<{ document_id: string }>(
    `SELECT document_id FROM collection_items WHERE collection_id = ?`,
    collectionId
  );
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM collections WHERE id = ?`, collectionId);
    await removeSearchEntry(db, 'collection', collectionId);
    for (const item of items) {
      await syncDocumentSearch(db, item.document_id);
    }
  });
}

export async function createAssociation(
  db: SqlExecutor,
  input: {
    sourceType: AssociationSourceType;
    sourceId: string;
    targetType: AssociationTargetType;
    targetId: string;
    roleLabel?: string | null;
    notes?: string | null;
  }
): Promise<Association> {
  const id = createId();
  const now = Date.now();

  return db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync<AssociationRow>(
      `SELECT * FROM associations
       WHERE source_type = ? AND source_id = ? AND target_type = ? AND target_id = ?
         AND COALESCE(role_label, '') = ?`,
      input.sourceType,
      input.sourceId,
      input.targetType,
      input.targetId,
      input.roleLabel ?? ''
    );
    if (existing) return mapAssociation(existing);

    await db.runAsync(
      `INSERT INTO associations (
         id, source_type, source_id, target_type, target_id, role_label, notes, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.sourceType,
      input.sourceId,
      input.targetType,
      input.targetId,
      input.roleLabel ?? null,
      input.notes ?? null,
      now
    );

    if (input.sourceType === 'document') {
      await syncDocumentSearch(db, input.sourceId);
    } else if (input.sourceType === 'event') {
      await syncEventSearch(db, input.sourceId);
    } else if (input.sourceType === 'person') {
      await syncPersonSearch(db, input.sourceId);
    } else if (input.sourceType === 'saved_item') {
      await syncSavedItemSearch(db, input.sourceId);
    }

    const created = await db.getFirstAsync<AssociationRow>(
      `SELECT * FROM associations WHERE id = ?`,
      id
    );
    if (!created) throw new Error('Failed to load created association');
    return mapAssociation(created);
  });
}

export async function removeAssociation(db: SqlExecutor, associationId: string): Promise<void> {
  const existing = await db.getFirstAsync<AssociationRow>(
    `SELECT * FROM associations WHERE id = ?`,
    associationId
  );
  if (!existing) return;

  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM associations WHERE id = ?`, associationId);
    if (existing.source_type === 'document') {
      await syncDocumentSearch(db, existing.source_id);
    } else if (existing.source_type === 'event') {
      await syncEventSearch(db, existing.source_id);
    } else if (existing.source_type === 'person') {
      await syncPersonSearch(db, existing.source_id);
    } else if (existing.source_type === 'saved_item') {
      await syncSavedItemSearch(db, existing.source_id);
    }
  });
}

export async function listAssociationsForSource(
  db: SqlExecutor,
  sourceType: AssociationSourceType,
  sourceId: string
): Promise<Association[]> {
  const rows = await db.getAllAsync<AssociationRow>(
    `SELECT * FROM associations WHERE source_type = ? AND source_id = ? ORDER BY created_at DESC`,
    sourceType,
    sourceId
  );
  return rows.map(mapAssociation);
}

export async function listAssociationsForTarget(
  db: SqlExecutor,
  targetType: AssociationTargetType,
  targetId: string
): Promise<Association[]> {
  const rows = await db.getAllAsync<AssociationRow>(
    `SELECT * FROM associations WHERE target_type = ? AND target_id = ? ORDER BY created_at DESC`,
    targetType,
    targetId
  );
  return rows.map(mapAssociation);
}

/**
 * Returns direct Document associations for a Person AND transitive Documents
 * surfaced via Events the Person participated in, preserving provenance.
 */
export async function listDocumentsForPersonWithProvenance(
  db: SqlExecutor,
  personId: string
): Promise<{
  direct: DocumentRecord[];
  viaEvents: TransitiveDocumentLink[];
  categoriesByDocId: Record<string, Category[]>;
}> {
  const directRows = await db.getAllAsync<{
    id: string;
    title: string;
    description: string | null;
    document_date_display: string | null;
    document_date_min: number | null;
    sensitivity: Sensitivity;
    created_at: number;
    updated_at: number;
  }>(
    `SELECT DISTINCT d.*
     FROM documents d
     JOIN associations a ON a.source_type = 'document' AND a.source_id = d.id
     WHERE a.target_type = 'person' AND a.target_id = ?
     ORDER BY d.updated_at DESC`,
    personId
  );

  const directIds = new Set(directRows.map((d) => d.id));

  const viaEventRows = await db.getAllAsync<{
    id: string;
    title: string;
    description: string | null;
    document_date_display: string | null;
    document_date_min: number | null;
    sensitivity: Sensitivity;
    created_at: number;
    updated_at: number;
    event_id: string;
    event_title: string;
    event_date_display: string | null;
  }>(
    `SELECT DISTINCT d.*, e.id AS event_id, e.title AS event_title, e.date_display AS event_date_display
     FROM documents d
     JOIN associations a_doc ON a_doc.source_type = 'document' AND a_doc.source_id = d.id
     JOIN events e ON a_doc.target_type = 'event' AND a_doc.target_id = e.id
     JOIN associations a_person ON a_person.source_type = 'event' AND a_person.source_id = e.id
     WHERE a_person.target_type = 'person' AND a_person.target_id = ?
     ORDER BY COALESCE(e.date_min, 0) DESC, d.updated_at DESC`,
    personId
  );

  const direct: DocumentRecord[] = directRows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    documentDateDisplay: row.document_date_display,
    documentDateMin: row.document_date_min,
    sensitivity: row.sensitivity,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  const viaEvents: TransitiveDocumentLink[] = [];
  for (const row of viaEventRows) {
    if (directIds.has(row.id)) continue;
    viaEvents.push({
      document: {
        id: row.id,
        title: row.title,
        description: row.description,
        documentDateDisplay: row.document_date_display,
        documentDateMin: row.document_date_min,
        sensitivity: row.sensitivity,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
      viaEventId: row.event_id,
      viaEventTitle: row.event_title,
      viaEventDateDisplay: row.event_date_display,
    });
  }

  const categoriesByDocId: Record<string, Category[]> = {};
  if (direct.length > 0) {
    const placeholders = direct.map(() => '?').join(', ');
    const catRows = await db.getAllAsync<{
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
       ORDER BY c.name ASC`,
      ...direct.map((d) => d.id)
    );
    for (const r of catRows) {
      const list = (categoriesByDocId[r.document_id] ??= []);
      list.push({
        id: r.id,
        name: r.name,
        parentId: r.parent_id,
        colorToken: r.color_token,
      });
    }
  }

  return { direct, viaEvents, categoriesByDocId };
}
