import { createId } from '../../domain/ids';
import type { ConfidenceLevel, Relationship, RelationshipType } from '../../domain/types';
import type { SqlExecutor } from '../driver';
import { syncPersonSearch } from '../searchSync';

interface RelationshipRow {
  id: string;
  source_person_id: string;
  target_person_id: string;
  relationship_type: RelationshipType;
  source_role: string | null;
  target_role: string | null;
  is_directed: number;
  valid_from: string | null;
  valid_to: string | null;
  is_current: number;
  confidence: ConfidenceLevel;
  source_note: string | null;
  notes: string | null;
  created_at: number;
  updated_at: number;
}

function mapRelationship(row: RelationshipRow): Relationship {
  return {
    id: row.id,
    sourcePersonId: row.source_person_id,
    targetPersonId: row.target_person_id,
    relationshipType: row.relationship_type,
    sourceRole: row.source_role,
    targetRole: row.target_role,
    isDirected: row.is_directed === 1,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    isCurrent: row.is_current === 1,
    confidence: row.confidence,
    sourceNote: row.source_note,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function createRelationship(
  db: SqlExecutor,
  input: {
    sourcePersonId: string;
    targetPersonId: string;
    relationshipType: RelationshipType;
    sourceRole?: string | null;
    targetRole?: string | null;
    isDirected?: boolean;
    validFrom?: string | null;
    validTo?: string | null;
    isCurrent?: boolean;
    confidence?: ConfidenceLevel;
    sourceNote?: string | null;
    notes?: string | null;
  }
): Promise<Relationship> {
  if (input.sourcePersonId === input.targetPersonId) {
    throw new Error('Cannot create a relationship from a person to themselves');
  }
  const sourceRole = input.sourceRole ?? null;
  const targetRole = input.targetRole ?? null;
  const isDirected = Boolean(input.isDirected);
  const isCurrent = input.isCurrent !== false;

  if (isCurrent) {
    const existingDup = await db.getFirstAsync<RelationshipRow>(
      `SELECT * FROM relationships
       WHERE is_current = 1
         AND relationship_type = ?
         AND (
           (
             source_person_id = ? AND target_person_id = ?
             AND COALESCE(source_role, '') = COALESCE(?, '')
             AND COALESCE(target_role, '') = COALESCE(?, '')
           )
           OR (
             ? = 0 AND is_directed = 0
             AND source_person_id = ? AND target_person_id = ?
             AND COALESCE(source_role, '') = COALESCE(?, '')
             AND COALESCE(target_role, '') = COALESCE(?, '')
           )
         )
       LIMIT 1`,
      input.relationshipType,
      input.sourcePersonId,
      input.targetPersonId,
      sourceRole,
      targetRole,
      isDirected ? 1 : 0,
      input.targetPersonId,
      input.sourcePersonId,
      targetRole,
      sourceRole
    );
    if (existingDup) {
      return mapRelationship(existingDup);
    }
  }

  const now = Date.now();
  const id = createId();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO relationships (
         id, source_person_id, target_person_id, relationship_type,
         source_role, target_role, is_directed, valid_from, valid_to,
         is_current, confidence, source_note, notes, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.sourcePersonId,
      input.targetPersonId,
      input.relationshipType,
      sourceRole,
      targetRole,
      isDirected ? 1 : 0,
      input.validFrom ?? null,
      input.validTo ?? null,
      isCurrent ? 1 : 0,
      input.confidence ?? 'verified',
      input.sourceNote ?? null,
      input.notes ?? null,
      now,
      now
    );
    await syncPersonSearch(db, input.sourcePersonId);
    await syncPersonSearch(db, input.targetPersonId);
  });

  const row = await db.getFirstAsync<RelationshipRow>(
    `SELECT * FROM relationships WHERE id = ?`,
    id
  );
  if (!row) throw new Error('Failed to load created relationship');
  return mapRelationship(row);
}

export async function listRelationshipsForPerson(
  db: SqlExecutor,
  personId: string
): Promise<Relationship[]> {
  const rows = await db.getAllAsync<RelationshipRow>(
    `SELECT * FROM relationships
     WHERE source_person_id = ? OR target_person_id = ?
     ORDER BY is_current DESC, created_at DESC`,
    personId,
    personId
  );
  return rows.map(mapRelationship);
}

export async function listAllRelationships(db: SqlExecutor): Promise<Relationship[]> {
  const rows = await db.getAllAsync<RelationshipRow>(
    `SELECT * FROM relationships ORDER BY is_current DESC, created_at DESC`
  );
  return rows.map(mapRelationship);
}

export async function updateRelationship(
  db: SqlExecutor,
  id: string,
  patch: {
    relationshipType?: RelationshipType;
    sourceRole?: string | null;
    targetRole?: string | null;
    isDirected?: boolean;
    validFrom?: string | null;
    validTo?: string | null;
    isCurrent?: boolean;
    confidence?: ConfidenceLevel;
    sourceNote?: string | null;
    notes?: string | null;
  }
): Promise<Relationship | null> {
  const existingRow = await db.getFirstAsync<RelationshipRow>(
    `SELECT * FROM relationships WHERE id = ?`,
    id
  );
  if (!existingRow) return null;
  const existing = mapRelationship(existingRow);
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE relationships
       SET relationship_type = ?, source_role = ?, target_role = ?, is_directed = ?,
           valid_from = ?, valid_to = ?, is_current = ?, confidence = ?,
           source_note = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      patch.relationshipType ?? existing.relationshipType,
      patch.sourceRole !== undefined ? patch.sourceRole : existing.sourceRole,
      patch.targetRole !== undefined ? patch.targetRole : existing.targetRole,
      (patch.isDirected ?? existing.isDirected) ? 1 : 0,
      patch.validFrom !== undefined ? patch.validFrom : existing.validFrom,
      patch.validTo !== undefined ? patch.validTo : existing.validTo,
      (patch.isCurrent ?? existing.isCurrent) ? 1 : 0,
      patch.confidence ?? existing.confidence,
      patch.sourceNote !== undefined ? patch.sourceNote : existing.sourceNote,
      patch.notes !== undefined ? patch.notes : existing.notes,
      now,
      id
    );
    await syncPersonSearch(db, existing.sourcePersonId);
    await syncPersonSearch(db, existing.targetPersonId);
  });

  const updated = await db.getFirstAsync<RelationshipRow>(
    `SELECT * FROM relationships WHERE id = ?`,
    id
  );
  return updated ? mapRelationship(updated) : null;
}

export async function deleteRelationship(db: SqlExecutor, id: string): Promise<void> {
  const row = await db.getFirstAsync<{ source_person_id: string; target_person_id: string }>(
    `SELECT source_person_id, target_person_id FROM relationships WHERE id = ?`,
    id
  );
  if (!row) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM relationships WHERE id = ?`, id);
    await syncPersonSearch(db, row.source_person_id);
    await syncPersonSearch(db, row.target_person_id);
  });
}
