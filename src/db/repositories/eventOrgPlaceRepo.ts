import {
  computeNextOccurrence,
  parseMonthDayFromDateInt,
  type DateReminderSourceRow,
} from '../../domain/dateReminders';
import { parseFuzzyDate } from '../../domain/fuzzyDate';
import { createId } from '../../domain/ids';
import type {
  ConfidenceLevel,
  EventRecord,
  EventType,
  FactType,
  NoteRecord,
  Organization,
  OrganizationType,
  PersonFact,
  Place,
  SearchEntityType,
  SearchResult,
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
  syncSimpleEntitySearch,
} from '../searchSync';

interface EventRow {
  id: string;
  title: string;
  event_type: EventType | null;
  date_display: string | null;
  date_min: number | null;
  date_max: number | null;
  place_id: string | null;
  notes: string | null;
  created_at: number;
  updated_at: number;
}

function mapEvent(row: EventRow): EventRecord {
  return {
    id: row.id,
    title: row.title,
    eventType: row.event_type,
    dateDisplay: row.date_display,
    dateMin: row.date_min,
    dateMax: row.date_max,
    placeId: row.place_id,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function createEvent(
  db: SqlExecutor,
  input: {
    title: string;
    eventType?: EventType | null;
    dateDisplay?: string | null;
    placeId?: string | null;
    notes?: string | null;
  }
): Promise<EventRecord> {
  const title = input.title.trim();
  if (!title) throw new Error('Event title cannot be empty');

  const rawDateDisplay = input.dateDisplay?.trim() || null;
  const parsedDate = parseFuzzyDate(rawDateDisplay);
  const now = Date.now();
  const id = createId();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO events (
         id, title, event_type, date_display, date_min, date_max, place_id, notes, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      title,
      input.eventType ?? 'memory',
      parsedDate?.display ?? rawDateDisplay,
      parsedDate?.dateMin ?? null,
      parsedDate?.dateMax ?? null,
      input.placeId ?? null,
      input.notes ?? null,
      now,
      now
    );
    await syncEventSearch(db, id);
  });

  const row = await db.getFirstAsync<EventRow>(`SELECT * FROM events WHERE id = ?`, id);
  if (!row) throw new Error('Failed to load created event');
  return mapEvent(row);
}

export async function getEventById(db: SqlExecutor, id: string): Promise<EventRecord | null> {
  const row = await db.getFirstAsync<EventRow>(`SELECT * FROM events WHERE id = ?`, id);
  return row ? mapEvent(row) : null;
}

export async function listEvents(db: SqlExecutor): Promise<EventRecord[]> {
  const rows = await db.getAllAsync<EventRow>(
    `SELECT * FROM events ORDER BY COALESCE(date_min, 0) DESC, created_at DESC`
  );
  return rows.map(mapEvent);
}

export async function updateEvent(
  db: SqlExecutor,
  id: string,
  patch: {
    title?: string;
    eventType?: EventType | null;
    dateDisplay?: string | null;
    placeId?: string | null;
    notes?: string | null;
  }
): Promise<EventRecord | null> {
  const existingRow = await db.getFirstAsync<EventRow>(`SELECT * FROM events WHERE id = ?`, id);
  if (!existingRow) return null;
  const existing = mapEvent(existingRow);

  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!nextTitle) throw new Error('Event title cannot be empty');

  const nextDateInput =
    patch.dateDisplay !== undefined ? patch.dateDisplay?.trim() || null : undefined;
  const parsedDate =
    nextDateInput !== undefined ? parseFuzzyDate(nextDateInput) : null;
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    const linkedDocs = await db.getAllAsync<{ source_id: string }>(
      `SELECT DISTINCT source_id FROM associations
       WHERE source_type = 'document' AND target_type = 'event' AND target_id = ?`,
      id
    );
    await db.runAsync(
      `UPDATE events
       SET title = ?, event_type = ?, date_display = ?, date_min = ?, date_max = ?,
           place_id = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      nextTitle,
      patch.eventType !== undefined ? patch.eventType : existing.eventType,
      nextDateInput !== undefined
        ? parsedDate?.display ?? nextDateInput
        : existing.dateDisplay,
      nextDateInput !== undefined ? parsedDate?.dateMin ?? null : existing.dateMin,
      nextDateInput !== undefined ? parsedDate?.dateMax ?? null : existing.dateMax,
      patch.placeId !== undefined ? patch.placeId : existing.placeId,
      patch.notes !== undefined ? patch.notes : existing.notes,
      now,
      id
    );
    await syncEventSearch(db, id);
    if (nextTitle !== existing.title) {
      for (const d of linkedDocs) {
        await syncDocumentSearch(db, d.source_id);
      }
      await syncSavedItemIds(db, await findSavedItemIdsForTarget(db, 'event', id));
    }
  });

  return getEventById(db, id);
}

export async function deleteEvent(db: SqlExecutor, id: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    const linkedDocs = await db.getAllAsync<{ source_id: string }>(
      `SELECT DISTINCT source_id FROM associations
       WHERE source_type = 'document' AND target_type = 'event' AND target_id = ?`,
      id
    );
    const savedItemIds = await findSavedItemIdsForTarget(db, 'event', id);
    await db.runAsync(
      `DELETE FROM associations
       WHERE (source_type = 'event' AND source_id = ?)
          OR (target_type = 'event' AND target_id = ?)`,
      id,
      id
    );
    await db.runAsync(`DELETE FROM events WHERE id = ?`, id);
    await removeSearchEntry(db, 'event', id);
    await pruneOrphanedNotes(db);
    for (const d of linkedDocs) {
      await syncDocumentSearch(db, d.source_id);
    }
    await syncSavedItemIds(db, savedItemIds);
  });
}

export async function createOrganization(
  db: SqlExecutor,
  input: { name: string; orgType?: OrganizationType | null; notes?: string | null }
): Promise<Organization> {
  const name = input.name.trim();
  if (!name) throw new Error('Organization name cannot be empty');
  const now = Date.now();
  const id = createId();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO organizations (id, name, org_type, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      name,
      input.orgType ?? 'other',
      input.notes ?? null,
      now,
      now
    );
    await syncSimpleEntitySearch(
      db,
      'organization',
      id,
      name,
      input.orgType ?? 'Organization',
      input.notes ?? ''
    );
  });

  return {
    id,
    name,
    orgType: input.orgType ?? 'other',
    notes: input.notes ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function listOrganizations(db: SqlExecutor): Promise<Organization[]> {
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    org_type: OrganizationType | null;
    notes: string | null;
    created_at: number;
    updated_at: number;
  }>(`SELECT * FROM organizations ORDER BY name COLLATE NOCASE ASC`);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    orgType: r.org_type,
    notes: r.notes,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function updateOrganization(
  db: SqlExecutor,
  id: string,
  patch: { name?: string; orgType?: OrganizationType | null; notes?: string | null }
): Promise<Organization | null> {
  const existing = await db.getFirstAsync<{
    id: string;
    name: string;
    org_type: OrganizationType | null;
    notes: string | null;
    created_at: number;
    updated_at: number;
  }>(`SELECT * FROM organizations WHERE id = ?`, id);
  if (!existing) return null;

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) throw new Error('Organization name cannot be empty');
  const nextType = patch.orgType !== undefined ? patch.orgType : existing.org_type;
  const nextNotes = patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes;
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    const affected = await db.getAllAsync<{ source_type: string; source_id: string }>(
      `SELECT DISTINCT source_type, source_id FROM associations
       WHERE target_type = 'organization' AND target_id = ?`,
      id
    );
    await db.runAsync(
      `UPDATE organizations SET name = ?, org_type = ?, notes = ?, updated_at = ? WHERE id = ?`,
      nextName,
      nextType,
      nextNotes,
      now,
      id
    );
    await syncSimpleEntitySearch(
      db,
      'organization',
      id,
      nextName,
      nextType ?? 'Organization',
      nextNotes ?? ''
    );
    for (const a of affected) {
      if (a.source_type === 'person') await syncPersonSearch(db, a.source_id);
      else if (a.source_type === 'document') await syncDocumentSearch(db, a.source_id);
      else if (a.source_type === 'event') await syncEventSearch(db, a.source_id);
      else if (a.source_type === 'saved_item') await syncSavedItemIds(db, [a.source_id]);
    }
  });

  return {
    id,
    name: nextName,
    orgType: nextType,
    notes: nextNotes,
    createdAt: existing.created_at,
    updatedAt: now,
  };
}

export async function deleteOrganization(db: SqlExecutor, id: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    const affected = await db.getAllAsync<{ source_type: string; source_id: string }>(
      `SELECT DISTINCT source_type, source_id FROM associations
       WHERE target_type = 'organization' AND target_id = ?`,
      id
    );
    await db.runAsync(
      `DELETE FROM associations WHERE target_type = 'organization' AND target_id = ?`,
      id
    );
    await db.runAsync(`DELETE FROM organizations WHERE id = ?`, id);
    await removeSearchEntry(db, 'organization', id);
    await pruneOrphanedNotes(db);
    for (const a of affected) {
      if (a.source_type === 'person') await syncPersonSearch(db, a.source_id);
      else if (a.source_type === 'document') await syncDocumentSearch(db, a.source_id);
      else if (a.source_type === 'event') await syncEventSearch(db, a.source_id);
      else if (a.source_type === 'saved_item') await syncSavedItemIds(db, [a.source_id]);
    }
  });
}

export async function createPlace(
  db: SqlExecutor,
  input: { name: string; addressText?: string | null; notes?: string | null }
): Promise<Place> {
  const name = input.name.trim();
  if (!name) throw new Error('Place name cannot be empty');
  const now = Date.now();
  const id = createId();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO places (id, name, address_text, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      name,
      input.addressText ?? null,
      input.notes ?? null,
      now,
      now
    );
    await syncSimpleEntitySearch(
      db,
      'place',
      id,
      name,
      input.addressText ?? 'Place',
      input.notes ?? ''
    );
  });

  return {
    id,
    name,
    addressText: input.addressText ?? null,
    notes: input.notes ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function listPlaces(db: SqlExecutor): Promise<Place[]> {
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    address_text: string | null;
    notes: string | null;
    created_at: number;
    updated_at: number;
  }>(`SELECT * FROM places ORDER BY name COLLATE NOCASE ASC`);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    addressText: r.address_text,
    notes: r.notes,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function updatePlace(
  db: SqlExecutor,
  id: string,
  patch: { name?: string; addressText?: string | null; notes?: string | null }
): Promise<Place | null> {
  const existing = await db.getFirstAsync<{
    id: string;
    name: string;
    address_text: string | null;
    notes: string | null;
    created_at: number;
    updated_at: number;
  }>(`SELECT * FROM places WHERE id = ?`, id);
  if (!existing) return null;

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) throw new Error('Place name cannot be empty');
  const nextAddress =
    patch.addressText !== undefined ? patch.addressText?.trim() || null : existing.address_text;
  const nextNotes = patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes;
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    const affectedAssocs = await db.getAllAsync<{ source_type: string; source_id: string }>(
      `SELECT DISTINCT source_type, source_id FROM associations
       WHERE target_type = 'place' AND target_id = ?`,
      id
    );
    const affectedEvents = await db.getAllAsync<{ id: string }>(
      `SELECT id FROM events WHERE place_id = ?`,
      id
    );
    await db.runAsync(
      `UPDATE places SET name = ?, address_text = ?, notes = ?, updated_at = ? WHERE id = ?`,
      nextName,
      nextAddress,
      nextNotes,
      now,
      id
    );
    await syncSimpleEntitySearch(
      db,
      'place',
      id,
      nextName,
      nextAddress ?? 'Place',
      nextNotes ?? ''
    );
    for (const ev of affectedEvents) {
      await syncEventSearch(db, ev.id);
    }
    for (const a of affectedAssocs) {
      if (a.source_type === 'person') await syncPersonSearch(db, a.source_id);
      else if (a.source_type === 'document') await syncDocumentSearch(db, a.source_id);
      else if (a.source_type === 'event') await syncEventSearch(db, a.source_id);
      else if (a.source_type === 'saved_item') await syncSavedItemIds(db, [a.source_id]);
    }
  });

  return {
    id,
    name: nextName,
    addressText: nextAddress,
    notes: nextNotes,
    createdAt: existing.created_at,
    updatedAt: now,
  };
}

export async function deletePlace(db: SqlExecutor, id: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    const affectedAssocs = await db.getAllAsync<{ source_type: string; source_id: string }>(
      `SELECT DISTINCT source_type, source_id FROM associations
       WHERE target_type = 'place' AND target_id = ?`,
      id
    );
    const affectedEvents = await db.getAllAsync<{ id: string }>(
      `SELECT id FROM events WHERE place_id = ?`,
      id
    );
    await db.runAsync(`UPDATE events SET place_id = NULL WHERE place_id = ?`, id);
    await db.runAsync(
      `DELETE FROM associations WHERE target_type = 'place' AND target_id = ?`,
      id
    );
    await db.runAsync(`DELETE FROM places WHERE id = ?`, id);
    await removeSearchEntry(db, 'place', id);
    await pruneOrphanedNotes(db);
    for (const ev of affectedEvents) {
      await syncEventSearch(db, ev.id);
    }
    for (const a of affectedAssocs) {
      if (a.source_type === 'person') await syncPersonSearch(db, a.source_id);
      else if (a.source_type === 'document') await syncDocumentSearch(db, a.source_id);
      else if (a.source_type === 'event') await syncEventSearch(db, a.source_id);
      else if (a.source_type === 'saved_item') await syncSavedItemIds(db, [a.source_id]);
    }
  });
}

export async function createNote(
  db: SqlExecutor,
  input: { title?: string | null; body: string }
): Promise<NoteRecord> {
  const body = input.body.trim();
  if (!body) throw new Error('Note body cannot be empty');
  const now = Date.now();
  const id = createId();
  const title = input.title?.trim() || null;

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO notes (id, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      id,
      title,
      body,
      now,
      now
    );
    await syncSimpleEntitySearch(db, 'note', id, title ?? 'Note', 'Note', body);
  });

  return { id, title, body, createdAt: now, updatedAt: now };
}

export async function updateNote(
  db: SqlExecutor,
  noteId: string,
  patch: { title?: string | null; body: string }
): Promise<NoteRecord | null> {
  const existing = await db.getFirstAsync<{
    id: string;
    title: string | null;
    body: string;
    created_at: number;
  }>(`SELECT id, title, body, created_at FROM notes WHERE id = ?`, noteId);
  if (!existing) return null;

  const body = patch.body.trim();
  if (!body) throw new Error('Note body cannot be empty');
  const title = patch.title !== undefined ? patch.title?.trim() || null : existing.title;
  const now = Date.now();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE notes SET title = ?, body = ?, updated_at = ? WHERE id = ?`,
      title,
      body,
      now,
      noteId
    );
    await syncSimpleEntitySearch(db, 'note', noteId, title ?? 'Note', 'Note', body);
  });

  return { id: noteId, title, body, createdAt: existing.created_at, updatedAt: now };
}

export async function listNotesForTarget(
  db: SqlExecutor,
  targetType: 'person' | 'event' | 'organization' | 'place',
  targetId: string
): Promise<NoteRecord[]> {
  return db.getAllAsync<NoteRecord>(
    `SELECT DISTINCT n.id, n.title, n.body, n.created_at AS createdAt, n.updated_at AS updatedAt
     FROM notes n
     JOIN associations a ON a.source_type = 'note' AND a.source_id = n.id
     WHERE a.target_type = ? AND a.target_id = ?
     ORDER BY n.created_at DESC`,
    targetType,
    targetId
  );
}

export async function listEventsForPlace(
  db: SqlExecutor,
  placeId: string
): Promise<EventRecord[]> {
  const rows = await db.getAllAsync<EventRow>(
    `SELECT * FROM events WHERE place_id = ? ORDER BY COALESCE(date_min, 0) DESC`,
    placeId
  );
  return rows.map(mapEvent);
}

export async function listEventsForPerson(
  db: SqlExecutor,
  personId: string
): Promise<EventRecord[]> {
  const rows = await db.getAllAsync<EventRow>(
    `SELECT DISTINCT e.*
     FROM events e
     JOIN associations a ON a.source_type = 'event' AND a.source_id = e.id
     WHERE a.target_type = 'person' AND a.target_id = ?
     ORDER BY CASE WHEN e.date_min IS NULL THEN 1 ELSE 0 END, e.date_min DESC, e.updated_at DESC`,
    personId
  );
  return rows.map(mapEvent);
}

export async function listEventsForOrganization(
  db: SqlExecutor,
  organizationId: string
): Promise<EventRecord[]> {
  const rows = await db.getAllAsync<EventRow>(
    `SELECT DISTINCT e.*
     FROM events e
     JOIN associations a ON a.source_type = 'event' AND a.source_id = e.id
     WHERE a.target_type = 'organization' AND a.target_id = ?
     ORDER BY CASE WHEN e.date_min IS NULL THEN 1 ELSE 0 END, e.date_min DESC, e.updated_at DESC`,
    organizationId
  );
  return rows.map(mapEvent);
}

export interface UpcomingDateReminder {
  personId: string;
  personName: string;
  factType: FactType;
  label: string | null;
  dateDisplay: string;
  daysUntil: number;
}

export async function listAnniversaryReminderSources(
  db: SqlExecutor
): Promise<DateReminderSourceRow[]> {
  const rows = await db.getAllAsync<{
    fact_id: string;
    person_id: string;
    display_name: string;
    fact_type: FactType;
    label: string | null;
    fuzzy_date_display: string | null;
    date_min: number | null;
    date_max: number | null;
  }>(
    `SELECT pf.id AS fact_id, pf.person_id, p.display_name, pf.fact_type, pf.label,
            pf.fuzzy_date_display, pf.date_min, pf.date_max
     FROM person_facts pf
     JOIN people p ON p.id = pf.person_id
     WHERE pf.fact_type IN ('dob', 'important_date')
       AND pf.date_min IS NOT NULL
       AND pf.date_min = pf.date_max`
  );

  return rows
    .filter((r) => r.date_min !== null)
    .map((r) => ({
      factId: r.fact_id,
      personId: r.person_id,
      personName: r.display_name,
      factType: r.fact_type,
      label: r.label,
      dateDisplay: r.fuzzy_date_display,
      dateMin: r.date_min as number,
      dateMax: r.date_max,
    }));
}

/**
 * Computes upcoming annual birthdays / important dates within the next `withinDays` days.
 */
export async function listUpcomingDateReminders(
  db: SqlExecutor,
  withinDays = 45,
  nowDate = new Date()
): Promise<UpcomingDateReminder[]> {
  const rows = await listAnniversaryReminderSources(db);
  const out: UpcomingDateReminder[] = [];

  for (const r of rows) {
    const parsed = parseMonthDayFromDateInt(r.dateMin);
    if (!parsed) continue;
    const { daysUntil } = computeNextOccurrence(parsed.monthZero, parsed.day, nowDate);
    if (daysUntil >= 0 && daysUntil <= withinDays) {
      out.push({
        personId: r.personId,
        personName: r.personName,
        factType: r.factType,
        label: r.label,
        dateDisplay: r.dateDisplay ?? parsed.paddedStr,
        daysUntil,
      });
    }
  }

  out.sort((a, b) => a.daysUntil - b.daysUntil);
  return out;
}

export async function deleteNote(db: SqlExecutor, noteId: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `DELETE FROM associations WHERE source_type = 'note' AND source_id = ?`,
      noteId
    );
    await db.runAsync(`DELETE FROM notes WHERE id = ?`, noteId);
    await removeSearchEntry(db, 'note', noteId);
  });
}

export interface TimelineEntry {
  kind: 'event' | 'document' | 'person_fact';
  id: string;
  title: string;
  subtitle: string | null;
  dateDisplay: string | null;
  dateMin: number;
  hasDate: boolean;
  eventType?: EventType | null;
  placeName?: string | null;
  peopleCount?: number;
  filesCount?: number;
  targetRouteId: string;
}

export async function getChronologicalTimeline(db: SqlExecutor): Promise<TimelineEntry[]> {
  const entries: (TimelineEntry & { sortUpdatedAt: number })[] = [];

  const [events, eventPeopleCounts, eventFileCounts, docs, facts] = await Promise.all([
    db.getAllAsync<{
      id: string;
      title: string;
      event_type: EventType | null;
      date_display: string | null;
      date_min: number | null;
      updated_at: number;
      place_name: string | null;
    }>(
      `SELECT e.id, e.title, e.event_type, e.date_display, e.date_min, e.updated_at,
              pl.name AS place_name
       FROM events e
       LEFT JOIN places pl ON pl.id = e.place_id`
    ),
    db.getAllAsync<{ source_id: string; cnt: number }>(
      `SELECT source_id, COUNT(DISTINCT target_id) AS cnt
       FROM associations
       WHERE source_type = 'event' AND target_type = 'person'
       GROUP BY source_id`
    ),
    db.getAllAsync<{ target_id: string; cnt: number }>(
      `SELECT target_id, COUNT(DISTINCT source_id) AS cnt
       FROM associations
       WHERE source_type = 'document' AND target_type = 'event'
       GROUP BY target_id`
    ),
    db.getAllAsync<{
      id: string;
      title: string;
      document_date_display: string | null;
      document_date_min: number;
      updated_at: number;
    }>(
      `SELECT d.id, d.title, d.document_date_display, d.document_date_min, d.updated_at
       FROM documents d
       WHERE d.document_date_min IS NOT NULL
         AND NOT EXISTS (
           SELECT 1
           FROM associations a
           JOIN events ev ON ev.id = a.target_id
           WHERE a.source_type = 'document'
             AND a.source_id = d.id
             AND a.target_type = 'event'
             AND ev.date_min IS NOT NULL
         )`
    ),
    db.getAllAsync<{
      id: string;
      person_id: string;
      display_name: string;
      fact_type: string;
      label: string | null;
      value_text: string;
      fuzzy_date_display: string | null;
      date_min: number;
      updated_at: number;
    }>(
      `SELECT pf.id, pf.person_id, p.display_name, pf.fact_type, pf.label,
              pf.value_text, pf.fuzzy_date_display, pf.date_min, pf.updated_at
       FROM person_facts pf
       JOIN people p ON p.id = pf.person_id
       WHERE pf.date_min IS NOT NULL`
    ),
  ]);

  const countByEvent = new Map(eventPeopleCounts.map((r) => [r.source_id, r.cnt]));
  const filesByEvent = new Map(eventFileCounts.map((r) => [r.target_id, r.cnt]));

  for (const e of events) {
    const pCount = countByEvent.get(e.id) ?? 0;
    const fCount = filesByEvent.get(e.id) ?? 0;
    const typeLabel = e.event_type
      ? `${e.event_type.charAt(0).toUpperCase()}${e.event_type.slice(1)}`
      : 'Event';
    const subParts = [
      typeLabel,
      e.place_name,
      pCount > 0 ? `${pCount} ${pCount === 1 ? 'person' : 'people'}` : null,
      fCount > 0 ? `${fCount} ${fCount === 1 ? 'file' : 'files'}` : null,
    ].filter(Boolean);

    entries.push({
      kind: 'event',
      id: `event:${e.id}`,
      title: e.title,
      subtitle: subParts.join(' · '),
      dateDisplay: e.date_display,
      dateMin: e.date_min ?? 0,
      hasDate: e.date_min !== null,
      eventType: e.event_type,
      placeName: e.place_name,
      peopleCount: pCount,
      filesCount: fCount,
      targetRouteId: e.id,
      sortUpdatedAt: e.updated_at,
    });
  }

  for (const d of docs) {
    entries.push({
      kind: 'document',
      id: `doc:${d.id}`,
      title: d.title,
      subtitle: 'File',
      dateDisplay: d.document_date_display,
      dateMin: d.document_date_min,
      hasDate: true,
      targetRouteId: d.id,
      sortUpdatedAt: d.updated_at,
    });
  }

  for (const f of facts) {
    const labelText =
      f.label ??
      (f.fact_type === 'dob'
        ? 'Birthday'
        : f.fact_type === 'important_date'
          ? 'Milestone'
          : f.fact_type.replace(/_/g, ' '));
    const duplicatesDate =
      f.fact_type === 'dob' ||
      f.fact_type === 'important_date' ||
      Boolean(
        f.fuzzy_date_display &&
          f.value_text.trim().toLowerCase() === f.fuzzy_date_display.trim().toLowerCase()
      );
    entries.push({
      kind: 'person_fact',
      id: `fact:${f.id}`,
      title: `${f.display_name} · ${labelText}`,
      subtitle: duplicatesDate ? null : f.value_text,
      dateDisplay: f.fuzzy_date_display,
      dateMin: f.date_min,
      hasDate: true,
      targetRouteId: f.person_id,
      sortUpdatedAt: f.updated_at,
    });
  }

  entries.sort((a, b) => {
    if (a.hasDate !== b.hasDate) return a.hasDate ? -1 : 1;
    if (b.dateMin !== a.dateMin) return b.dateMin - a.dateMin;
    return b.sortUpdatedAt - a.sortUpdatedAt;
  });

  return entries.map(({ sortUpdatedAt: _ignored, ...rest }) => rest);
}

function buildSafeFtsQuery(rawQuery: string): string | null {
  const cleaned = rawQuery
    .replace(/[\u0000-\u001F"'*():^~-]+/g, ' ')
    .trim();
  if (!cleaned) return null;
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' AND ');
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export async function searchVault(
  db: SqlExecutor,
  rawQuery: string,
  entityTypes?: SearchEntityType[],
  limit = 40
): Promise<SearchResult[]> {
  const ftsQuery = buildSafeFtsQuery(rawQuery);
  if (!ftsQuery) return [];

  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 40;
  const params: (string | number)[] = [ftsQuery];
  let typeClause = '';
  if (entityTypes && entityTypes.length > 0) {
    typeClause = `AND entity_type IN (${entityTypes.map(() => '?').join(', ')})`;
    params.push(...entityTypes);
  }
  params.push(safeLimit);

  const rows = await db.getAllAsync<{
    entity_type: SearchEntityType;
    entity_id: string;
    title: string;
    subtitle: string;
    snippet: string | null;
    rank: number;
  }>(
    `SELECT entity_type, entity_id, title, subtitle,
            snippet(search_index, 4, '[', ']', '...', 14) AS snippet,
            bm25(search_index, 4.0, 2.0, 1.0) AS rank
     FROM search_index
     WHERE search_index MATCH ?
     ${typeClause}
     ORDER BY rank ASC
     LIMIT ?`,
    ...params
  );

  return rows.map((r) => ({
    entityType: r.entity_type,
    entityId: r.entity_id,
    title: r.title,
    subtitle: r.subtitle || null,
    snippet: r.snippet,
    rank: r.rank,
  }));
}

export interface QuickFactHit {
  personId: string;
  personName: string;
  fact: PersonFact;
  primaryCopyValue: string;
}

/**
 * Searches personal facts & IDs across person name, fact label, and fact values
 * (e.g. "aarav pan", "sbi ifsc", "98765") for instant 1-tap copy from Search.
 */
export async function searchQuickFacts(
  db: SqlExecutor,
  rawQuery: string,
  limit = 10
): Promise<QuickFactHit[]> {
  const tokens = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return [];

  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 10;
  const sqlConds: string[] = [];
  const sqlParams: (string | number)[] = [];
  for (const tok of tokens) {
    const pattern = `%${escapeLike(tok)}%`;
    sqlConds.push(
      `(LOWER(p.display_name) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(pf.label, '')) LIKE ? ESCAPE '\\' OR LOWER(pf.value_text) LIKE ? ESCAPE '\\')`
    );
    sqlParams.push(pattern, pattern, pattern);
  }
  sqlParams.push(safeLimit * 3);

  const rows = await db.getAllAsync<{
    id: string;
    person_id: string;
    display_name: string;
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
  }>(
    `SELECT pf.*, p.display_name
     FROM person_facts pf
     JOIN people p ON p.id = pf.person_id
     WHERE pf.is_current = 1 AND ${sqlConds.join(' AND ')}
     ORDER BY CASE WHEN pf.fact_type IN ('id_record', 'bank_account', 'phone', 'email') THEN 0 ELSE 1 END,
              pf.updated_at DESC
     LIMIT ?`,
    ...sqlParams
  );

  const hits: QuickFactHit[] = [];
  for (const row of rows) {
    let parsedJson: Record<string, unknown> | null = null;
    if (row.value_json) {
      try {
        parsedJson = JSON.parse(row.value_json) as Record<string, unknown>;
      } catch {
        parsedJson = null;
      }
    }

    const haystack = [
      row.display_name,
      row.fact_type.replace(/_/g, ' '),
      row.label ?? '',
      row.value_text,
      typeof parsedJson?.group === 'string' ? parsedJson.group : '',
    ]
      .join(' ')
      .toLowerCase();

    if (!tokens.every((tok) => haystack.includes(tok))) continue;

    let primaryCopyValue = row.value_text;
    const fields = parsedJson?.fields;
    if (Array.isArray(fields) && fields.length > 0) {
      const firstVal = fields[0]?.value;
      if (typeof firstVal === 'string' && firstVal.trim()) {
        primaryCopyValue = firstVal.trim();
      }
    }

    hits.push({
      personId: row.person_id,
      personName: row.display_name,
      fact: {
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
      },
      primaryCopyValue,
    });

    if (hits.length >= limit) break;
  }

  return hits;
}
