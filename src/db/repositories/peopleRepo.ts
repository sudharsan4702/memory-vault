import { parseFuzzyDate } from '../../domain/fuzzyDate';
import { createId } from '../../domain/ids';
import type {
  ConfidenceLevel,
  FactType,
  Person,
  PersonFact,
  PhysicalAsset,
  Sensitivity,
} from '../../domain/types';
import type { SqlExecutor } from '../driver';
import {
  findSavedItemIdsForTarget,
  pruneOrphanedNotes,
  removeSearchEntry,
  syncDocumentSearch,
  syncEventSearch,
  syncPersonSearch,
  syncSavedItemIds,
} from '../searchSync';
import { pruneOrphanedAsset } from './documentRepo';

interface PersonRow {
  id: string;
  display_name: string;
  avatar_asset_id: string | null;
  summary_note: string | null;
  sensitivity: Sensitivity;
  created_at: number;
  updated_at: number;
}

interface PersonFactRow {
  id: string;
  person_id: string;
  fact_type: FactType;
  label: string | null;
  value_text: string;
  value_json: string | null;
  fuzzy_date_display: string | null;
  date_min: number | null;
  date_max: number | null;
  valid_from: string | null;
  valid_to: string | null;
  is_current: number;
  confidence: ConfidenceLevel;
  source_note: string | null;
  created_at: number;
  updated_at: number;
}

function mapPerson(row: PersonRow): Person {
  return {
    id: row.id,
    displayName: row.display_name,
    avatarAssetId: row.avatar_asset_id,
    summaryNote: row.summary_note,
    sensitivity: row.sensitivity,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPersonFact(row: PersonFactRow): PersonFact {
  let parsedJson: Record<string, unknown> | null = null;
  if (row.value_json) {
    try {
      parsedJson = JSON.parse(row.value_json) as Record<string, unknown>;
    } catch {
      parsedJson = null;
    }
  }
  return {
    id: row.id,
    personId: row.person_id,
    factType: row.fact_type,
    label: row.label,
    valueText: row.value_text,
    valueJson: parsedJson,
    fuzzyDateDisplay: row.fuzzy_date_display,
    dateMin: row.date_min,
    dateMax: row.date_max,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    isCurrent: row.is_current === 1,
    confidence: row.confidence,
    sourceNote: row.source_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function createPerson(
  db: SqlExecutor,
  input: {
    displayName: string;
    avatarAssetId?: string | null;
    summaryNote?: string | null;
    sensitivity?: Sensitivity;
  }
): Promise<Person> {
  const trimmedName = input.displayName.trim();
  if (!trimmedName) {
    throw new Error('Person displayName cannot be empty');
  }
  const now = Date.now();
  const id = createId();
  const sensitivity = input.sensitivity ?? 'standard';

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO people (id, display_name, avatar_asset_id, summary_note, sensitivity, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      trimmedName,
      input.avatarAssetId ?? null,
      input.summaryNote ?? null,
      sensitivity,
      now,
      now
    );
    await syncPersonSearch(db, id);
  });

  const created = await getPersonById(db, id);
  if (!created) throw new Error('Failed to load created person');
  return created;
}

export async function getPersonById(db: SqlExecutor, id: string): Promise<Person | null> {
  const row = await db.getFirstAsync<PersonRow>(
    `SELECT * FROM people WHERE id = ?`,
    id
  );
  return row ? mapPerson(row) : null;
}

export async function listPeople(db: SqlExecutor): Promise<Person[]> {
  const rows = await db.getAllAsync<PersonRow>(
    `SELECT * FROM people ORDER BY display_name COLLATE NOCASE ASC`
  );
  return rows.map(mapPerson);
}

export async function updatePerson(
  db: SqlExecutor,
  id: string,
  patch: {
    displayName?: string;
    avatarAssetId?: string | null;
    summaryNote?: string | null;
    sensitivity?: Sensitivity;
  }
): Promise<Person | null> {
  const existing = await getPersonById(db, id);
  if (!existing) return null;

  const nextName =
    patch.displayName !== undefined ? patch.displayName.trim() : existing.displayName;
  if (!nextName) {
    throw new Error('Person displayName cannot be empty');
  }
  const nextAvatarAssetId =
    patch.avatarAssetId !== undefined ? patch.avatarAssetId : existing.avatarAssetId;

  const now = Date.now();
  await db.withTransactionAsync(async () => {
    const partnerRows =
      nextName !== existing.displayName
        ? await db.getAllAsync<{ pid: string }>(
            `SELECT CASE WHEN source_person_id = ? THEN target_person_id ELSE source_person_id END AS pid
             FROM relationships
             WHERE source_person_id = ? OR target_person_id = ?`,
            id,
            id,
            id
          )
        : [];
    const docRows =
      nextName !== existing.displayName
        ? await db.getAllAsync<{ source_id: string }>(
            `SELECT DISTINCT source_id FROM associations
             WHERE source_type = 'document' AND target_type = 'person' AND target_id = ?`,
            id
          )
        : [];
    const eventRows =
      nextName !== existing.displayName
        ? await db.getAllAsync<{ source_id: string }>(
            `SELECT DISTINCT source_id FROM associations
             WHERE source_type = 'event' AND target_type = 'person' AND target_id = ?`,
            id
          )
        : [];
    const savedItemIds =
      nextName !== existing.displayName ? await findSavedItemIdsForTarget(db, 'person', id) : [];

    await db.runAsync(
      `UPDATE people
       SET display_name = ?, avatar_asset_id = ?, summary_note = ?, sensitivity = ?, updated_at = ?
       WHERE id = ?`,
      nextName,
      nextAvatarAssetId,
      patch.summaryNote !== undefined ? patch.summaryNote : existing.summaryNote,
      patch.sensitivity ?? existing.sensitivity,
      now,
      id
    );

    if (existing.avatarAssetId && existing.avatarAssetId !== nextAvatarAssetId) {
      await pruneOrphanedAsset(db, existing.avatarAssetId);
    }

    await syncPersonSearch(db, id);
    for (const p of partnerRows) {
      await syncPersonSearch(db, p.pid);
    }
    for (const d of docRows) {
      await syncDocumentSearch(db, d.source_id);
    }
    for (const e of eventRows) {
      await syncEventSearch(db, e.source_id);
    }
    await syncSavedItemIds(db, savedItemIds);
  });

  return getPersonById(db, id);
}

export async function deletePerson(
  db: SqlExecutor,
  id: string
): Promise<PhysicalAsset | null> {
  let prunedAvatar: PhysicalAsset | null = null;
  await db.withTransactionAsync(async () => {
    const personRow = await db.getFirstAsync<{ avatar_asset_id: string | null }>(
      `SELECT avatar_asset_id FROM people WHERE id = ?`,
      id
    );
    const partnerRows = await db.getAllAsync<{ pid: string }>(
      `SELECT CASE WHEN source_person_id = ? THEN target_person_id ELSE source_person_id END AS pid
       FROM relationships
       WHERE source_person_id = ? OR target_person_id = ?`,
      id,
      id,
      id
    );
    const docRows = await db.getAllAsync<{ source_id: string }>(
      `SELECT DISTINCT source_id FROM associations
       WHERE source_type = 'document' AND target_type = 'person' AND target_id = ?`,
      id
    );
    const eventRows = await db.getAllAsync<{ source_id: string }>(
      `SELECT DISTINCT source_id FROM associations
       WHERE source_type = 'event' AND target_type = 'person' AND target_id = ?`,
      id
    );
    const savedItemIds = await findSavedItemIdsForTarget(db, 'person', id);

    await db.runAsync(
      `DELETE FROM vault_meta WHERE key = 'self_person_id' AND value = ?`,
      id
    );
    await db.runAsync(
      `DELETE FROM associations
       WHERE (source_type = 'person' AND source_id = ?)
          OR (target_type = 'person' AND target_id = ?)`,
      id,
      id
    );
    await db.runAsync(`DELETE FROM people WHERE id = ?`, id);
    await removeSearchEntry(db, 'person', id);
    await pruneOrphanedNotes(db);

    if (personRow?.avatar_asset_id) {
      prunedAvatar = await pruneOrphanedAsset(db, personRow.avatar_asset_id);
    }
    for (const p of partnerRows) {
      await syncPersonSearch(db, p.pid);
    }
    for (const d of docRows) {
      await syncDocumentSearch(db, d.source_id);
    }
    for (const e of eventRows) {
      await syncEventSearch(db, e.source_id);
    }
    await syncSavedItemIds(db, savedItemIds);
  });
  return prunedAvatar;
}

export async function addPersonFact(
  db: SqlExecutor,
  input: {
    personId: string;
    factType: FactType;
    label?: string | null;
    valueText: string;
    valueJson?: Record<string, unknown> | null;
    fuzzyDateDisplay?: string | null;
    validFrom?: string | null;
    validTo?: string | null;
    isCurrent?: boolean;
    confidence?: ConfidenceLevel;
    sourceNote?: string | null;
  }
): Promise<PersonFact> {
  const valueText = input.valueText.trim();
  if (!valueText) {
    throw new Error('PersonFact valueText cannot be empty');
  }

  const rawFuzzy = input.fuzzyDateDisplay?.trim() || null;
  const parsedDate = parseFuzzyDate(
    rawFuzzy ?? (input.factType === 'dob' || input.factType === 'important_date' ? valueText : null)
  );
  const now = Date.now();
  const id = createId();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO person_facts (
         id, person_id, fact_type, label, value_text, value_json,
         fuzzy_date_display, date_min, date_max, valid_from, valid_to,
         is_current, confidence, source_note, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.personId,
      input.factType,
      input.label ?? null,
      valueText,
      input.valueJson ? JSON.stringify(input.valueJson) : null,
      parsedDate?.display ?? rawFuzzy,
      parsedDate?.dateMin ?? null,
      parsedDate?.dateMax ?? null,
      input.validFrom ?? null,
      input.validTo ?? null,
      input.isCurrent === false ? 0 : 1,
      input.confidence ?? 'verified',
      input.sourceNote ?? null,
      now,
      now
    );
    await db.runAsync(`UPDATE people SET updated_at = ? WHERE id = ?`, now, input.personId);
    await syncPersonSearch(db, input.personId);
  });

  const row = await db.getFirstAsync<PersonFactRow>(`SELECT * FROM person_facts WHERE id = ?`, id);
  if (!row) throw new Error('Failed to load created person fact');
  return mapPersonFact(row);
}

export async function listPersonFacts(db: SqlExecutor, personId: string): Promise<PersonFact[]> {
  const rows = await db.getAllAsync<PersonFactRow>(
    `SELECT * FROM person_facts
     WHERE person_id = ?
     ORDER BY is_current DESC, fact_type ASC, created_at DESC`,
    personId
  );
  return rows.map(mapPersonFact);
}

export async function updatePersonFact(
  db: SqlExecutor,
  factId: string,
  patch: {
    factType?: FactType;
    label?: string | null;
    valueText?: string;
    valueJson?: Record<string, unknown> | null;
    fuzzyDateDisplay?: string | null;
    validFrom?: string | null;
    validTo?: string | null;
    isCurrent?: boolean;
    confidence?: ConfidenceLevel;
    sourceNote?: string | null;
  }
): Promise<PersonFact | null> {
  const existingRow = await db.getFirstAsync<PersonFactRow>(
    `SELECT * FROM person_facts WHERE id = ?`,
    factId
  );
  if (!existingRow) return null;
  const existing = mapPersonFact(existingRow);

  const nextValue = patch.valueText !== undefined ? patch.valueText.trim() : existing.valueText;
  if (!nextValue) {
    throw new Error('PersonFact valueText cannot be empty');
  }
  const nextFactType = patch.factType ?? existing.factType;
  const isDateType = nextFactType === 'dob' || nextFactType === 'important_date';
  const explicitFuzzy =
    patch.fuzzyDateDisplay !== undefined ? patch.fuzzyDateDisplay?.trim() || null : undefined;
  const nextFuzzyInput =
    explicitFuzzy !== undefined
      ? explicitFuzzy
      : isDateType &&
          patch.valueText !== undefined &&
          (existing.fuzzyDateDisplay === null || existing.fuzzyDateDisplay === existing.valueText)
        ? nextValue
        : existing.fuzzyDateDisplay ?? (isDateType ? nextValue : null);
  const parsedDate = parseFuzzyDate(nextFuzzyInput);
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE person_facts
       SET fact_type = ?, label = ?, value_text = ?, value_json = ?,
           fuzzy_date_display = ?, date_min = ?, date_max = ?,
           valid_from = ?, valid_to = ?, is_current = ?,
           confidence = ?, source_note = ?, updated_at = ?
       WHERE id = ?`,
      nextFactType,
      patch.label !== undefined ? patch.label : existing.label,
      nextValue,
      patch.valueJson !== undefined
        ? patch.valueJson
          ? JSON.stringify(patch.valueJson)
          : null
        : existingRow.value_json,
      parsedDate?.display ?? nextFuzzyInput,
      parsedDate?.dateMin ?? null,
      parsedDate?.dateMax ?? null,
      patch.validFrom !== undefined ? patch.validFrom : existing.validFrom,
      patch.validTo !== undefined ? patch.validTo : existing.validTo,
      (patch.isCurrent ?? existing.isCurrent) ? 1 : 0,
      patch.confidence ?? existing.confidence,
      patch.sourceNote !== undefined ? patch.sourceNote : existing.sourceNote,
      now,
      factId
    );
    await db.runAsync(`UPDATE people SET updated_at = ? WHERE id = ?`, now, existing.personId);
    await syncPersonSearch(db, existing.personId);
  });

  const updated = await db.getFirstAsync<PersonFactRow>(
    `SELECT * FROM person_facts WHERE id = ?`,
    factId
  );
  return updated ? mapPersonFact(updated) : null;
}

export async function deletePersonFact(db: SqlExecutor, factId: string): Promise<void> {
  const row = await db.getFirstAsync<{ person_id: string }>(
    `SELECT person_id FROM person_facts WHERE id = ?`,
    factId
  );
  if (!row) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM person_facts WHERE id = ?`, factId);
    await db.runAsync(`UPDATE people SET updated_at = ? WHERE id = ?`, Date.now(), row.person_id);
    await syncPersonSearch(db, row.person_id);
  });
}
