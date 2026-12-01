import type { SearchEntityType } from '../domain/types';
import type { SqlExecutor } from './driver';

async function upsertSearchEntry(
  db: SqlExecutor,
  entityType: SearchEntityType,
  entityId: string,
  title: string,
  subtitle: string | null,
  body: string
): Promise<void> {
  await db.runAsync(
    `DELETE FROM search_index WHERE entity_type = ? AND entity_id = ?`,
    entityType,
    entityId
  );
  await db.runAsync(
    `INSERT INTO search_index (entity_type, entity_id, title, subtitle, body) VALUES (?, ?, ?, ?, ?)`,
    entityType,
    entityId,
    title,
    subtitle ?? '',
    body
  );
}

export async function removeSearchEntry(
  db: SqlExecutor,
  entityType: SearchEntityType,
  entityId: string
): Promise<void> {
  await db.runAsync(
    `DELETE FROM search_index WHERE entity_type = ? AND entity_id = ?`,
    entityType,
    entityId
  );
}

export async function syncPersonSearch(db: SqlExecutor, personId: string): Promise<void> {
  const person = await db.getFirstAsync<{
    id: string;
    display_name: string;
    summary_note: string | null;
  }>(`SELECT id, display_name, summary_note FROM people WHERE id = ?`, personId);

  if (!person) {
    await removeSearchEntry(db, 'person', personId);
    return;
  }

  const facts = await db.getAllAsync<{
    fact_type: string;
    label: string | null;
    value_text: string;
    fuzzy_date_display: string | null;
    source_note: string | null;
  }>(
    `SELECT fact_type, label, value_text, fuzzy_date_display, source_note
     FROM person_facts WHERE person_id = ?`,
    personId
  );

  const relPartners = await db.getAllAsync<{
    relationship_type: string;
    other_name: string;
    source_role: string | null;
    target_role: string | null;
  }>(
    `SELECT r.relationship_type, r.source_role, r.target_role,
            CASE WHEN r.source_person_id = ? THEN p2.display_name ELSE p1.display_name END AS other_name
     FROM relationships r
     JOIN people p1 ON p1.id = r.source_person_id
     JOIN people p2 ON p2.id = r.target_person_id
     WHERE r.source_person_id = ? OR r.target_person_id = ?`,
    personId,
    personId,
    personId
  );

  const linkedOrgsAndPlaces = await db.getAllAsync<{ name: string }>(
    `SELECT o.name FROM organizations o
     JOIN associations a ON a.target_id = o.id
     WHERE a.source_type = 'person' AND a.source_id = ? AND a.target_type = 'organization'
     UNION ALL
     SELECT pl.name FROM places pl
     JOIN associations a ON a.target_id = pl.id
     WHERE a.source_type = 'person' AND a.source_id = ? AND a.target_type = 'place'`,
    personId,
    personId
  );

  const altNames = facts
    .filter((f) => f.fact_type === 'alt_name')
    .map((f) => f.value_text)
    .join(' · ');

  const bodyParts: string[] = [];
  if (person.summary_note) bodyParts.push(person.summary_note);
  for (const f of facts) {
    bodyParts.push(
      [f.fact_type, f.label, f.value_text, f.fuzzy_date_display, f.source_note]
        .filter(Boolean)
        .join(' ')
    );
  }
  for (const rel of relPartners) {
    bodyParts.push(
      [rel.relationship_type, rel.source_role, rel.target_role, rel.other_name]
        .filter(Boolean)
        .join(' ')
    );
  }
  for (const op of linkedOrgsAndPlaces) {
    bodyParts.push(op.name);
  }

  await upsertSearchEntry(
    db,
    'person',
    person.id,
    person.display_name,
    altNames || 'Person',
    bodyParts.join(' | ')
  );
}

export async function syncDocumentSearch(db: SqlExecutor, documentId: string): Promise<void> {
  const doc = await db.getFirstAsync<{
    id: string;
    title: string;
    description: string | null;
    document_date_display: string | null;
  }>(
    `SELECT id, title, description, document_date_display FROM documents WHERE id = ?`,
    documentId
  );

  if (!doc) {
    await removeSearchEntry(db, 'document', documentId);
    return;
  }

  const files = await db.getAllAsync<{
    original_filename: string;
    label: string | null;
    role: string;
    source_note: string | null;
  }>(
    `SELECT original_filename, label, role, source_note FROM document_files WHERE document_id = ?`,
    documentId
  );

  const categories = await db.getAllAsync<{ name: string }>(
    `SELECT c.name FROM categories c
     JOIN document_categories dc ON dc.category_id = c.id
     WHERE dc.document_id = ?`,
    documentId
  );

  const tags = await db.getAllAsync<{ name: string }>(
    `SELECT t.name FROM tags t
     JOIN document_tags dt ON dt.tag_id = t.id
     WHERE dt.document_id = ?`,
    documentId
  );

  const collections = await db.getAllAsync<{ name: string }>(
    `SELECT col.name FROM collections col
     JOIN collection_items ci ON ci.collection_id = col.id
     WHERE ci.document_id = ?`,
    documentId
  );

  const linkedPeople = await db.getAllAsync<{ display_name: string }>(
    `SELECT DISTINCT p.display_name FROM people p
     JOIN associations a ON a.target_id = p.id
     WHERE a.source_type = 'document' AND a.source_id = ? AND a.target_type = 'person'`,
    documentId
  );

  const linkedEvents = await db.getAllAsync<{ title: string }>(
    `SELECT e.title FROM events e
     JOIN associations a ON a.target_id = e.id
     WHERE a.source_type = 'document' AND a.source_id = ? AND a.target_type = 'event'`,
    documentId
  );

  const linkedOrgsAndPlaces = await db.getAllAsync<{ name: string }>(
    `SELECT o.name FROM organizations o
     JOIN associations a ON a.target_id = o.id
     WHERE a.source_type = 'document' AND a.source_id = ? AND a.target_type = 'organization'
     UNION ALL
     SELECT pl.name FROM places pl
     JOIN associations a ON a.target_id = pl.id
     WHERE a.source_type = 'document' AND a.source_id = ? AND a.target_type = 'place'`,
    documentId,
    documentId
  );

  const subtitleParts = [
    ...categories.map((c) => c.name),
    ...linkedPeople.map((p) => p.display_name),
  ];

  const bodyParts: string[] = [];
  if (doc.description) bodyParts.push(doc.description);
  if (doc.document_date_display) bodyParts.push(doc.document_date_display);
  for (const f of files) {
    bodyParts.push([f.original_filename, f.label, f.role, f.source_note].filter(Boolean).join(' '));
  }
  for (const t of tags) bodyParts.push(t.name);
  for (const col of collections) bodyParts.push(col.name);
  for (const ev of linkedEvents) bodyParts.push(ev.title);
  for (const op of linkedOrgsAndPlaces) bodyParts.push(op.name);

  await upsertSearchEntry(
    db,
    'document',
    doc.id,
    doc.title,
    subtitleParts.join(' · ') || 'Document',
    bodyParts.join(' | ')
  );
}

export async function syncEventSearch(db: SqlExecutor, eventId: string): Promise<void> {
  const ev = await db.getFirstAsync<{
    id: string;
    title: string;
    event_type: string | null;
    date_display: string | null;
    notes: string | null;
    place_name: string | null;
  }>(
    `SELECT e.id, e.title, e.event_type, e.date_display, e.notes, p.name AS place_name
     FROM events e LEFT JOIN places p ON p.id = e.place_id
     WHERE e.id = ?`,
    eventId
  );

  if (!ev) {
    await removeSearchEntry(db, 'event', eventId);
    return;
  }

  const people = await db.getAllAsync<{ display_name: string }>(
    `SELECT DISTINCT p.display_name FROM people p
     JOIN associations a ON a.target_id = p.id
     WHERE a.source_type = 'event' AND a.source_id = ? AND a.target_type = 'person'`,
    eventId
  );

  const organizations = await db.getAllAsync<{ name: string }>(
    `SELECT DISTINCT o.name FROM organizations o
     JOIN associations a ON a.target_id = o.id
     WHERE a.source_type = 'event' AND a.source_id = ? AND a.target_type = 'organization'`,
    eventId
  );

  await upsertSearchEntry(
    db,
    'event',
    ev.id,
    ev.title,
    [ev.date_display, ev.place_name].filter(Boolean).join(' · ') || 'Event',
    [
      ev.event_type,
      ev.notes,
      ...people.map((p) => p.display_name),
      ...organizations.map((o) => o.name),
    ]
      .filter(Boolean)
      .join(' | ')
  );
}

export async function syncSimpleEntitySearch(
  db: SqlExecutor,
  entityType: 'organization' | 'place' | 'collection' | 'note',
  entityId: string,
  title: string,
  subtitle: string | null,
  body: string
): Promise<void> {
  await upsertSearchEntry(db, entityType, entityId, title, subtitle, body);
}

export async function syncSavedItemSearch(db: SqlExecutor, savedItemId: string): Promise<void> {
  const row = await db.getFirstAsync<{
    id: string;
    kind: string;
    category: string;
    title: string;
    subtitle: string | null;
    content_text: string | null;
    url: string | null;
  }>(`SELECT id, kind, category, title, subtitle, content_text, url FROM saved_items WHERE id = ?`, savedItemId);

  if (!row) {
    await removeSearchEntry(db, 'saved_item', savedItemId);
    return;
  }

  const linkedTargets = await db.getAllAsync<{ name: string }>(
    `SELECT p.display_name AS name FROM people p
     JOIN associations a ON a.target_id = p.id
     WHERE a.source_type = 'saved_item' AND a.source_id = ? AND a.target_type = 'person'
     UNION ALL
     SELECT o.name FROM organizations o
     JOIN associations a ON a.target_id = o.id
     WHERE a.source_type = 'saved_item' AND a.source_id = ? AND a.target_type = 'organization'
     UNION ALL
     SELECT pl.name FROM places pl
     JOIN associations a ON a.target_id = pl.id
     WHERE a.source_type = 'saved_item' AND a.source_id = ? AND a.target_type = 'place'
     UNION ALL
     SELECT e.title AS name FROM events e
     JOIN associations a ON a.target_id = e.id
     WHERE a.source_type = 'saved_item' AND a.source_id = ? AND a.target_type = 'event'`,
    savedItemId,
    savedItemId,
    savedItemId,
    savedItemId
  );

  const kindLabel = row.kind === 'link' ? 'Link' : 'Favorite';
  await upsertSearchEntry(
    db,
    'saved_item',
    row.id,
    row.title,
    [kindLabel, row.category, row.subtitle].filter(Boolean).join(' · '),
    [row.category, row.subtitle, row.content_text, row.url, ...linkedTargets.map((t) => t.name)]
      .filter(Boolean)
      .join(' | ')
  );
}

export async function findSavedItemIdsForTarget(
  db: SqlExecutor,
  targetType: 'person' | 'organization' | 'place' | 'event',
  targetId: string
): Promise<string[]> {
  const rows = await db.getAllAsync<{ source_id: string }>(
    `SELECT DISTINCT source_id FROM associations
     WHERE source_type = 'saved_item' AND target_type = ? AND target_id = ?`,
    targetType,
    targetId
  );
  return rows.map((r) => r.source_id);
}

export async function syncSavedItemIds(db: SqlExecutor, savedItemIds: string[]): Promise<void> {
  for (const sid of savedItemIds) {
    await syncSavedItemSearch(db, sid);
  }
}

export async function pruneOrphanedNotes(db: SqlExecutor): Promise<void> {
  const orphans = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM notes
     WHERE NOT EXISTS (
       SELECT 1 FROM associations a WHERE a.source_type = 'note' AND a.source_id = notes.id
     )`
  );
  for (const row of orphans) {
    await db.runAsync(`DELETE FROM notes WHERE id = ?`, row.id);
    await removeSearchEntry(db, 'note', row.id);
  }
}
