import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import type { SqlExecutor, SqlParam } from '../src/db/driver';
import { runMigrations } from '../src/db/migrations';
import {
  addDocumentToCollection,
  createAssociation,
  createCollection,
  getCollectionDetail,
  listCollectionsForDocument,
  listDocumentsForPersonWithProvenance,
  updateCollection,
} from '../src/db/repositories/collectionAndAssociationRepo';
import {
  addDocumentFile,
  createCategory,
  createDocument,
  createPhysicalAssetRecord,
  createTag,
  deleteCategory,
  deleteDocumentPermanently,
  listCategories,
  listDocumentSummaries,
  listTags,
  renameCategory,
  setDocumentCategories,
  setPrimaryDocumentFile,
} from '../src/db/repositories/documentRepo';
import {
  createEvent,
  createNote,
  createOrganization,
  createPlace,
  deleteEvent,
  deleteOrganization,
  deletePlace,
  getChronologicalTimeline,
  getEventById,
  listAnniversaryReminderSources,
  listEventsForOrganization,
  listEventsForPerson,
  listEventsForPlace,
  listNotesForTarget,
  listUpcomingDateReminders,
  searchQuickFacts,
  searchVault,
  updateEvent,
  updateNote,
  updateOrganization,
  updatePlace,
} from '../src/db/repositories/eventOrgPlaceRepo';
import {
  addPersonFact,
  createPerson,
  deletePerson,
  listPersonFacts,
  updatePersonFact,
} from '../src/db/repositories/peopleRepo';
import {
  createRelationship,
  listRelationshipsForPerson,
  updateRelationship,
} from '../src/db/repositories/relationshipRepo';
import {
  createSavedItem,
  deleteSavedItem,
  listSavedCategorySummaries,
  listSavedItems,
  listSavedItemsForTarget,
  updateSavedItem,
} from '../src/db/repositories/savedItemRepo';
import {
  extractUrlDomain,
  normalizeExternalUrl,
  summarizeSavedShelves,
} from '../src/domain/links';
import { buildDateNotificationPlans } from '../src/domain/dateReminders';
import { buildPersonRecordFolders } from '../src/domain/recordFolders';
import {
  getAutoLockMs,
  getClipboardAutoClearSec,
  getDateNotificationPrefs,
  getSelfPersonId,
  setAutoLockMs,
  setClipboardAutoClearSec,
  setDateNotificationHour,
  setDateNotificationLead,
  setDateNotificationsDiscreet,
  setDateNotificationsEnabled,
  setSelfPersonId,
} from '../src/db/repositories/vaultMetaRepo';
import {
  listWorkspaceNodes,
  placePersonOnWorkspace,
  updateWorkspaceNodeGroup,
} from '../src/db/repositories/workspaceRepo';
import {
  packEncryptedBackupArchive,
  unpackEncryptedBackupArchive,
  type BackupManifest,
} from '../src/security/archiveFormat';
import { maskSensitiveValue } from '../src/utils/masking';

function createNodeSqliteExecutor(): SqlExecutor {
  const raw = new DatabaseSync(':memory:');
  let inTx = false;

  const exec: SqlExecutor = {
    async execAsync(source: string) {
      raw.exec(source);
    },
    async runAsync(source: string, ...params: SqlParam[]) {
      const stmt = raw.prepare(source);
      const info = stmt.run(...params);
      return {
        changes: Number(info.changes),
        lastInsertRowId: info.lastInsertRowid,
      };
    },
    async getFirstAsync<T>(source: string, ...params: SqlParam[]) {
      const stmt = raw.prepare(source);
      const row = stmt.get(...params) as T | undefined;
      return row ?? null;
    },
    async getAllAsync<T>(source: string, ...params: SqlParam[]) {
      const stmt = raw.prepare(source);
      return stmt.all(...params) as T[];
    },
    async withTransactionAsync<T>(task: () => Promise<T>) {
      if (inTx) return task();
      inTx = true;
      raw.exec('BEGIN');
      try {
        const result = await task();
        raw.exec('COMMIT');
        return result;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      } finally {
        inTx = false;
      }
    },
  };
  return exec;
}

test('vaultMetaRepo stores self person id, auto-lock timeout, and clipboard clear window', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  assert.equal(await getSelfPersonId(db), null);
  assert.equal(await getAutoLockMs(db), 120_000);
  assert.equal(await getClipboardAutoClearSec(db), 30);

  const me = await createPerson(db, { displayName: 'Me' });
  await setSelfPersonId(db, me.id);
  await setAutoLockMs(db, 300_000);
  await setClipboardAutoClearSec(db, 15);

  assert.equal(await getSelfPersonId(db), me.id);
  assert.equal(await getAutoLockMs(db), 300_000);
  assert.equal(await getClipboardAutoClearSec(db), 15);

  await setSelfPersonId(db, null);
  assert.equal(await getSelfPersonId(db), null);
});

test('SQL document filtering, primaryAssetId resolution, and limit/offset pagination', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  const alice = await createPerson(db, { displayName: 'Alice' });
  const assetImg = await createPhysicalAssetRecord(db, {
    sha256: 'hash_img',
    byteSize: 2048,
    mimeType: 'image/jpeg',
    storageRelPath: 'assets/img.mvb',
  });
  const assetPdf = await createPhysicalAssetRecord(db, {
    sha256: 'hash_pdf',
    byteSize: 4096,
    mimeType: 'application/pdf',
    storageRelPath: 'assets/doc.mvb',
  });

  const docA = await createDocument(db, {
    title: 'Alpha Photo',
    initialFile: {
      assetId: assetImg.id,
      role: 'original',
      originalFilename: 'alpha.jpg',
    },
  });
  await createAssociation(db, {
    sourceType: 'document',
    sourceId: docA.document.id,
    targetType: 'person',
    targetId: alice.id,
  });

  const docB = await createDocument(db, { title: 'Beta PDF' });
  await addDocumentFile(db, {
    documentId: docB.document.id,
    assetId: assetPdf.id,
    role: 'original',
    originalFilename: 'beta.pdf',
    makePrimary: true,
  });

  const docC = await createDocument(db, {
    title: 'Gamma PDF',
    initialFile: {
      assetId: assetPdf.id,
      role: 'original',
      originalFilename: 'gamma.pdf',
    },
  });

  const page1 = await listDocumentSummaries(db, { sort: 'title_asc', limit: 2, offset: 0 });
  const page2 = await listDocumentSummaries(db, { sort: 'title_asc', limit: 2, offset: 2 });
  assert.equal(page1.length, 2);
  assert.equal(page1[0].document.title, 'Alpha Photo');
  assert.equal(page1[0].primaryAssetId, assetImg.id);
  assert.equal(page1[1].document.title, 'Beta PDF');
  assert.equal(page2.length, 1);
  assert.equal(page2[0].document.title, 'Gamma PDF');

  const imgs = await listDocumentSummaries(db, { mimePrefix: 'image/' });
  assert.equal(imgs.length, 1);
  assert.equal(imgs[0].document.id, docA.document.id);

  const aliceDocs = await listDocumentSummaries(db, { personId: alice.id });
  assert.equal(aliceDocs.length, 1);
  assert.equal(aliceDocs[0].document.id, docA.document.id);
});

test('upcoming date reminders, event place editing, notes, and workspace node clusters', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  const ravi = await createPerson(db, { displayName: 'Ravi' });
  await addPersonFact(db, {
    personId: ravi.id,
    factType: 'dob',
    valueText: '1995-05-10',
    fuzzyDateDisplay: '1995-05-10',
  });
  // Exact date within 5 days of refDate (2026-05-05) -> should appear
  const reminders = await listUpcomingDateReminders(db, 10, new Date(2026, 4, 5));
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].personName, 'Ravi');
  assert.equal(reminders[0].daysUntil, 5);

  // Place + Event update + Event Note
  const campus = await createPlace(db, { name: 'Chennai Campus', addressText: 'Guindy' });
  const ev = await createEvent(db, { title: 'Convocation', dateDisplay: '2020-07-12' });
  const updated = await updateEvent(db, ev.id, { placeId: campus.id, notes: 'Main Auditorium' });
  assert.equal(updated?.placeId, campus.id);

  const atCampus = await listEventsForPlace(db, campus.id);
  assert.equal(atCampus.length, 1);

  const note = await createNote(db, { title: 'Speech', body: 'Dean keynote' });
  await createAssociation(db, {
    sourceType: 'note',
    sourceId: note.id,
    targetType: 'event',
    targetId: ev.id,
  });
  const evNotes = await listNotesForTarget(db, 'event', ev.id);
  assert.equal(evNotes.length, 1);
  assert.equal(evNotes[0].body, 'Dean keynote');

  // Workspace node cluster group
  const wsRow = await db.getFirstAsync<{ id: string }>(`SELECT id FROM workspaces LIMIT 1`);
  assert.ok(wsRow);
  const node = await placePersonOnWorkspace(db, {
    workspaceId: wsRow.id,
    personId: ravi.id,
    x: 120,
    y: 220,
  });
  await updateWorkspaceNodeGroup(db, node.id, 'College');
  const nodes = await listWorkspaceNodes(db, wsRow.id);
  assert.equal(nodes[0].groupLabel, 'College');
});

test('encrypted backup archive binary pack/unpack round-trip and sensitive masking', async () => {
  const dbBytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const blob1 = new Uint8Array([10, 20, 30]);
  const blob2 = new Uint8Array([99, 100]);

  const manifest: BackupManifest = {
    format: 'MVARC1',
    createdAt: 1700000000000,
    recoveryWrappedMasterKey: 'wrapped_key_stub',
    dbSize: dbBytes.byteLength,
    dbSha256: 'abc',
    assets: [
      { id: 'a1', storageRelPath: 'assets/a1.mvb', encryptedSize: 3, encryptedSha256: 'h1' },
      { id: 'a2', storageRelPath: 'assets/a2.mvb', encryptedSize: 2, encryptedSha256: 'h2' },
    ],
  };

  const packed = await packEncryptedBackupArchive({
    manifest,
    dbBytes,
    assetBlobs: [blob1, blob2],
  });
  const unpacked = unpackEncryptedBackupArchive(packed);

  assert.equal(unpacked.manifest.format, 'MVARC1');
  assert.deepEqual(Array.from(unpacked.dbBytes), Array.from(dbBytes));
  assert.equal(unpacked.assetBlobs.length, 2);
  assert.deepEqual(Array.from(unpacked.assetBlobs[0]), Array.from(blob1));
  assert.deepEqual(Array.from(unpacked.assetBlobs[1]), Array.from(blob2));

  assert.throws(() => unpackEncryptedBackupArchive(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])));

  // Reject path traversal inside archive manifest
  const maliciousManifest: BackupManifest = {
    ...manifest,
    assets: [
      { id: 'bad', storageRelPath: '../../evil.db', encryptedSize: 3, encryptedSha256: 'h1' },
      { id: 'a2', storageRelPath: 'assets/a2.mvb', encryptedSize: 2, encryptedSha256: 'h2' },
    ],
  };
  const evilPacked = await packEncryptedBackupArchive({
    manifest: maliciousManifest,
    dbBytes,
    assetBlobs: [blob1, blob2],
  });
  assert.throws(() => unpackEncryptedBackupArchive(evilPacked));

  assert.equal(maskSensitiveValue('123456789012'), '••••••••9012');
  assert.equal(maskSensitiveValue('1234'), '••••');
});

test('edge cases: FTS5 punctuation/NUL, leap-day reminders, delete cascades, LIKE escaping, and file pin safety', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  // Hyphenated / apostrophe / NUL search queries
  const obrien = await createPerson(db, { displayName: "Liam O'Brien" });
  await addPersonFact(db, {
    personId: obrien.id,
    factType: 'dob',
    valueText: '2000-02-29',
  });
  assert.ok((await searchVault(db, "O'Brien")).some((r) => r.entityId === obrien.id));
  assert.ok((await searchVault(db, '2000-02-29')).some((r) => r.entityId === obrien.id));
  assert.ok((await searchVault(db, 'O\0Brien')).some((r) => r.entityId === obrien.id));
  assert.deepEqual(await searchVault(db, 'a\0b', undefined, NaN), []);

  // Leap-day Feb 29 reminder clamps to Feb 28 in non-leap years (2026) and does NOT fire on Mar 1
  const onFeb28 = await listUpcomingDateReminders(db, 0, new Date(2026, 1, 28));
  assert.equal(onFeb28.length, 1);
  assert.equal(onFeb28[0].daysUntil, 0);
  const onMar1 = await listUpcomingDateReminders(db, 0, new Date(2026, 2, 1));
  assert.equal(onMar1.length, 0);

  // updatePersonFact re-parses DOB date_min when valueText changes
  const dobFacts = await listPersonFacts(db, obrien.id);
  const updatedDob = await updatePersonFact(db, dobFacts[0].id, { valueText: '1999-07-15' });
  assert.equal(updatedDob?.dateMin, 19990715);

  // Cross-document pin validation and primary-file protection
  const asset1 = await createPhysicalAssetRecord(db, {
    sha256: 'edge_a1',
    byteSize: 100,
    mimeType: 'text/plain',
    storageRelPath: 'assets/edge_a1.mvb',
  });
  const doc1 = await createDocument(db, {
    title: 'Special_100% Report',
    initialFile: { assetId: asset1.id, originalFilename: 'r.txt' },
  });
  const doc2 = await createDocument(db, {
    title: 'Plain Document',
    initialFile: { assetId: asset1.id, originalFilename: 'p.txt' },
  });

  // LIKE wildcard escaping: '_' and '%' match literally
  assert.equal((await listDocumentSummaries(db, { query: '100%' })).length, 1);
  assert.equal((await listDocumentSummaries(db, { query: '_' })).length, 1);

  // Invalid setPrimaryDocumentFile should fail without clearing existing primary
  await assert.rejects(() =>
    setPrimaryDocumentFile(db, doc1.document.id, doc2.files[0].id)
  );
  const doc1Files = (await listDocumentSummaries(db, { query: 'Special_100%' }))[0];
  assert.equal(doc1Files.primaryAssetId, asset1.id);

  // Pinning a file copy from another document into a collection must be rejected
  const col = await createCollection(db, { name: 'Check' });
  await assert.rejects(() =>
    addDocumentToCollection(db, {
      collectionId: col.id,
      documentId: doc1.document.id,
      pinnedDocumentFileId: doc2.files[0].id,
    })
  );
  await addDocumentToCollection(db, {
    collectionId: col.id,
    documentId: doc1.document.id,
    pinnedDocumentFileId: doc1.files[0].id,
  });
  const colDetail = await getCollectionDetail(db, col.id);
  assert.equal(colDetail?.items[0].resolvedFile?.sha256, 'edge_a1');

  // deletePerson clears self_person_id, prunes unreferenced avatar, and syncs doc search
  const avatar = await createPhysicalAssetRecord(db, {
    sha256: 'orphan_av',
    byteSize: 50,
    mimeType: 'image/png',
    storageRelPath: 'assets/orphan_av.mvb',
  });
  const delPerson = await createPerson(db, {
    displayName: 'Temporary Person',
    avatarAssetId: avatar.id,
  });
  await setSelfPersonId(db, delPerson.id);
  await createAssociation(db, {
    sourceType: 'document',
    sourceId: doc2.document.id,
    targetType: 'person',
    targetId: delPerson.id,
  });
  assert.ok((await searchVault(db, 'Temporary')).some((r) => r.entityId === doc2.document.id));

  const prunedAvatar = await deletePerson(db, delPerson.id);
  assert.equal(prunedAvatar?.id, avatar.id);
  assert.equal(await getSelfPersonId(db), null);
  assert.equal(
    (await searchVault(db, 'Temporary')).some((r) => r.entityId === doc2.document.id),
    false
  );

  // Quick fact search SQL filtering still returns facts cleanly beyond naive caps
  await addPersonFact(db, {
    personId: obrien.id,
    factType: 'id_record',
    label: 'Special_ID',
    valueText: 'XYZ-999',
  });
  const qHits = await searchQuickFacts(db, 'xyz-999');
  assert.equal(qHits.length, 1);
});

test('integrity: orgs & places edits/deletes, folder rename/delete, bundle updates, and person/doc links sync search', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  const person = await createPerson(db, { displayName: 'Meera Nair' });
  const org = await createOrganization(db, { name: 'Anna University', orgType: 'college' });
  const place = await createPlace(db, { name: 'Guindy Campus', addressText: 'Chennai' });

  const asset = await createPhysicalAssetRecord(db, {
    sha256: 'int_a1',
    byteSize: 2048,
    mimeType: 'application/pdf',
    storageRelPath: 'assets/int_a1.mvb',
  });
  const doc = await createDocument(db, {
    title: 'Convocation Letter',
    initialFile: { assetId: asset.id, originalFilename: 'convocation.pdf' },
  });

  // Link Person <-> Org, Document <-> Org, Event -> Place
  await createAssociation(db, {
    sourceType: 'person',
    sourceId: person.id,
    targetType: 'organization',
    targetId: org.id,
    roleLabel: 'Alumni',
  });
  await createAssociation(db, {
    sourceType: 'document',
    sourceId: doc.document.id,
    targetType: 'organization',
    targetId: org.id,
  });
  const ev = await createEvent(db, {
    title: 'Convocation',
    placeId: place.id,
    dateDisplay: '2024-06-01',
  });

  // Search reflects linked org name on person & document, and place name on event
  assert.ok((await searchVault(db, 'Anna University')).some((r) => r.entityId === person.id));
  assert.ok((await searchVault(db, 'Anna University')).some((r) => r.entityId === doc.document.id));
  assert.ok((await searchVault(db, 'Guindy')).some((r) => r.entityId === ev.id));

  // Renaming org updates search across linked person & doc
  await updateOrganization(db, org.id, { name: 'CEG Guindy', orgType: 'college' });
  assert.ok((await searchVault(db, 'CEG')).some((r) => r.entityId === person.id));
  assert.ok((await searchVault(db, 'CEG')).some((r) => r.entityId === doc.document.id));

  // Updating place & deleting place clears event.placeId cleanly
  await updatePlace(db, place.id, { name: 'Main Auditorium' });
  assert.ok((await searchVault(db, 'Auditorium')).some((r) => r.entityId === ev.id));
  await deletePlace(db, place.id);
  const evAfterPlaceDelete = await getEventById(db, ev.id);
  assert.equal(evAfterPlaceDelete?.placeId, null);

  // Deleting org removes search & associations cleanly
  await deleteOrganization(db, org.id);
  assert.equal((await searchVault(db, 'CEG')).some((r) => r.entityId === org.id), false);
  assert.equal((await searchVault(db, 'CEG')).some((r) => r.entityId === person.id), false);

  // Category rename & delete syncs document search cleanly
  const cat = await createCategory(db, 'Temp Folder');
  await setDocumentCategories(db, doc.document.id, [cat.id]);
  await renameCategory(db, cat.id, 'Academic Honors');
  assert.ok((await searchVault(db, 'Honors')).some((r) => r.entityId === doc.document.id));
  await deleteCategory(db, cat.id);
  assert.equal((await listCategories(db)).some((c) => c.id === cat.id), false);

  // Collection update and listCollectionsForDocument
  const col = await createCollection(db, { name: 'Initial Bundle' });
  await addDocumentToCollection(db, { collectionId: col.id, documentId: doc.document.id });
  await updateCollection(db, col.id, { name: 'Grad Pack', description: 'All degree records' });
  const docCols = await listCollectionsForDocument(db, doc.document.id);
  assert.equal(docCols.length, 1);
  assert.equal(docCols[0].name, 'Grad Pack');

  // Undated memories remain visible on Timeline after dated items, with place/people context, and notes edit cleanly
  const beach = await createPlace(db, { name: 'Pondicherry' });
  const datedEv = await createEvent(db, {
    title: 'Coast Road Trip',
    eventType: 'trip',
    dateDisplay: '2025-02-10',
    placeId: beach.id,
  });
  await createAssociation(db, {
    sourceType: 'event',
    sourceId: datedEv.id,
    targetType: 'person',
    targetId: person.id,
  });
  const undatedEv = await createEvent(db, {
    title: 'Childhood Hostel Story',
    eventType: 'memory',
  });
  const tl = await getChronologicalTimeline(db);
  const datedEntry = tl.find((x) => x.targetRouteId === datedEv.id);
  const undatedEntry = tl.find((x) => x.targetRouteId === undatedEv.id);
  assert.ok(datedEntry?.hasDate);
  assert.equal(datedEntry?.placeName, 'Pondicherry');
  assert.equal(datedEntry?.peopleCount, 1);
  assert.ok(undatedEntry && !undatedEntry.hasDate);
  assert.ok(tl.indexOf(datedEntry!) < tl.indexOf(undatedEntry!));

  const nt = await createNote(db, { title: 'Bus Ride', body: 'Original memory body' });
  await updateNote(db, nt.id, { title: 'Ferry Ride', body: 'Updated sunrise memory' });
  assert.ok((await searchVault(db, 'Ferry')).some((r) => r.entityId === nt.id));

  // Dated event-linked files roll up into Event.filesCount instead of repeating on Timeline; standalone dated files stay visible
  const standaloneDoc = await createDocument(db, {
    title: 'Passport Scan',
    documentDateDisplay: '2024-06-01',
  });
  const tripPhoto = await createDocument(db, {
    title: 'Beach Sunset Photo',
    documentDateDisplay: '2025-02-10',
  });
  await createAssociation(db, {
    sourceType: 'document',
    sourceId: tripPhoto.document.id,
    targetType: 'event',
    targetId: datedEv.id,
  });
  const tlWithDocs = await getChronologicalTimeline(db);
  assert.ok(tlWithDocs.some((x) => x.kind === 'document' && x.targetRouteId === standaloneDoc.document.id));
  assert.equal(
    tlWithDocs.some((x) => x.kind === 'document' && x.targetRouteId === tripPhoto.document.id),
    false
  );
  const datedWithFiles = tlWithDocs.find((x) => x.targetRouteId === datedEv.id);
  assert.equal(datedWithFiles?.filesCount, 1);

  // Person profile Events & Memories query & Event -> Organization search sync
  const personEvents = await listEventsForPerson(db, person.id);
  assert.ok(personEvents.some((e) => e.id === datedEv.id));
  const tripOrg = await createOrganization(db, { name: 'PondyClub', orgType: 'club' });
  await createAssociation(db, {
    sourceType: 'event',
    sourceId: datedEv.id,
    targetType: 'organization',
    targetId: tripOrg.id,
  });
  assert.ok((await searchVault(db, 'PondyClub')).some((r) => r.entityId === datedEv.id));
  const orgEvents = await listEventsForOrganization(db, tripOrg.id);
  assert.ok(orgEvents.some((e) => e.id === datedEv.id));

  // Birthday Timeline row does not duplicate the date string into both dateDisplay and subtitle
  await addPersonFact(db, {
    personId: person.id,
    factType: 'dob',
    valueText: '1994-05-14',
  });
  const tlWithDob = await getChronologicalTimeline(db);
  const dobTimelineEntry = tlWithDob.find(
    (x) => x.kind === 'person_fact' && x.targetRouteId === person.id && x.title.includes('Birthday')
  );
  assert.equal(dobTimelineEntry?.dateDisplay, '1994-05-14');
  assert.equal(dobTimelineEntry?.subtitle, null);

  // Active relationship duplicate guard & updateRelationship
  const p2 = await createPerson(db, { displayName: 'Meera' });
  const r1 = await createRelationship(db, {
    sourcePersonId: person.id,
    targetPersonId: p2.id,
    relationshipType: 'friend',
    sourceRole: 'Friend',
    targetRole: 'Friend',
    isDirected: false,
  });
  const rDup = await createRelationship(db, {
    sourcePersonId: p2.id,
    targetPersonId: person.id,
    relationshipType: 'friend',
    sourceRole: 'Friend',
    targetRole: 'Friend',
    isDirected: false,
  });
  assert.equal(rDup.id, r1.id);
  const rDiff = await createRelationship(db, {
    sourcePersonId: person.id,
    targetPersonId: p2.id,
    relationshipType: 'colleague',
    sourceRole: 'Colleague',
    targetRole: 'Colleague',
    isDirected: false,
  });
  assert.notEqual(rDiff.id, r1.id);
  const rEdited = await updateRelationship(db, rDiff.id, {
    isCurrent: false,
    validFrom: '2021',
    notes: 'Former team',
  });
  assert.equal(rEdited?.isCurrent, false);
  assert.equal(rEdited?.validFrom, '2021');
  assert.equal((await listRelationshipsForPerson(db, person.id)).length, 2);
});

test('saved items: favorites, clickable hyperlinks, safety validation, associations, and search sync', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  assert.equal(normalizeExternalUrl('imdb.com/title/tt0816692'), 'https://imdb.com/title/tt0816692');
  assert.equal(normalizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(normalizeExternalUrl('data:text/html,<script>'), null);
  assert.equal(extractUrlDomain('https://www.imdb.com/title/tt0816692'), 'imdb.com');

  const priya = await createPerson(db, { displayName: 'Priya' });
  const org = await createOrganization(db, { name: 'MIT Portal', orgType: 'college' });

  const movie = await createSavedItem(db, {
    kind: 'favorite',
    category: 'Movies',
    title: 'Interstellar',
    subtitle: 'Christopher Nolan',
    contentText: 'Do not go gentle into that good night',
    url: 'imdb.com/title/tt0816692',
    isPinned: true,
  });
  assert.equal(movie.url, 'https://imdb.com/title/tt0816692');
  assert.equal(movie.isPinned, true);

  const portal = await createSavedItem(db, {
    kind: 'link',
    category: 'Portals',
    title: 'Student Portal',
    url: 'https://student.mit.edu/login',
  });
  assert.equal(portal.subtitle, 'student.mit.edu');

  await createAssociation(db, {
    sourceType: 'saved_item',
    sourceId: movie.id,
    targetType: 'person',
    targetId: priya.id,
  });
  await createAssociation(db, {
    sourceType: 'saved_item',
    sourceId: portal.id,
    targetType: 'organization',
    targetId: org.id,
  });

  const all = await listSavedItems(db);
  assert.equal(all.length, 2);
  assert.equal(all[0].id, movie.id);

  // Shelf summaries and pagination/search
  const shelves = await listSavedCategorySummaries(db);
  assert.equal(shelves.length, 2);
  const clientShelves = summarizeSavedShelves(all);
  assert.equal(clientShelves.length, 2);
  assert.equal(clientShelves[0].category, 'Movies');
  assert.equal(clientShelves[0].dominantKind, 'favorite');
  assert.equal((await listSavedItems(db, { searchQuery: 'Nolan' })).length, 1);
  assert.equal((await listSavedItems(db, { pinnedOnly: true })).length, 1);
  assert.equal((await listSavedItems(db, { limit: 1, offset: 1 })).length, 1);

  assert.equal((await listSavedItemsForTarget(db, 'person', priya.id)).length, 1);
  assert.equal((await listSavedItemsForTarget(db, 'organization', org.id)).length, 1);

  assert.ok((await searchVault(db, 'Nolan', ['saved_item'])).some((r) => r.entityId === movie.id));
  assert.ok((await searchVault(db, 'Priya', ['saved_item'])).some((r) => r.entityId === movie.id));

  const updated = await updateSavedItem(db, portal.id, {
    title: 'Updated Exam Portal',
    isPinned: true,
  });
  assert.equal(updated?.title, 'Updated Exam Portal');
  assert.equal(updated?.isPinned, true);

  await deleteSavedItem(db, movie.id);
  assert.equal((await listSavedItemsForTarget(db, 'person', priya.id)).length, 0);
  assert.equal((await searchVault(db, 'Interstellar')).some((r) => r.entityId === movie.id), false);
});

test('date reminder notifications: preferences, leap day, Jan 1 rollover, discreet text, and capping', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  const defaults = await getDateNotificationPrefs(db);
  assert.deepEqual(defaults, {
    enabled: false,
    hour: 9,
    lead: 'on_day',
    discreet: false,
  });

  await setDateNotificationsEnabled(db, true);
  await setDateNotificationHour(db, 29); // clamped to 23
  await setDateNotificationLead(db, 'both');
  await setDateNotificationsDiscreet(db, true);

  const updatedPrefs = await getDateNotificationPrefs(db);
  assert.deepEqual(updatedPrefs, {
    enabled: true,
    hour: 23,
    lead: 'both',
    discreet: true,
  });

  const janPerson = await createPerson(db, { displayName: 'Aarav' });
  await addPersonFact(db, {
    personId: janPerson.id,
    factType: 'dob',
    valueText: '1995-01-01',
    fuzzyDateDisplay: '1995-01-01',
  });

  const leapPerson = await createPerson(db, { displayName: 'Maya' });
  await addPersonFact(db, {
    personId: leapPerson.id,
    factType: 'dob',
    valueText: '2000-02-29',
    fuzzyDateDisplay: '2000-02-29',
  });

  const annivPerson = await createPerson(db, { displayName: 'Rohan' });
  await addPersonFact(db, {
    personId: annivPerson.id,
    factType: 'important_date',
    label: 'Anniversary',
    valueText: '2020-06-15',
    fuzzyDateDisplay: '2020-06-15',
  });

  const approxPerson = await createPerson(db, { displayName: 'Approximate Only' });
  await addPersonFact(db, {
    personId: approxPerson.id,
    factType: 'dob',
    valueText: 'May 1990',
    fuzzyDateDisplay: 'May 1990',
  });

  const sources = await listAnniversaryReminderSources(db);
  assert.equal(sources.length, 3); // excludes fuzzy month-only DOB

  const now = new Date(2025, 11, 20, 8, 0, 0, 0); // Dec 20, 2025
  const plansBoth = buildDateNotificationPlans(sources, {
    hour: 9,
    lead: 'both',
    discreet: false,
    nowDate: now,
  });
  assert.equal(plansBoth.length, 6);

  // Earliest is Aarav's Jan 1 day-before -> Dec 31 (monthZero 11, day 31)
  const firstPlan = plansBoth[0];
  assert.equal(firstPlan.personId, janPerson.id);
  assert.equal(firstPlan.offsetDays, 1);
  assert.equal(firstPlan.triggerKind, 'yearly');
  assert.equal(firstPlan.monthZero, 11);
  assert.equal(firstPlan.day, 31);
  assert.ok(firstPlan.title.includes('Aarav'));

  // Feb 29 on non-leap year 2026 uses exact 'date' trigger clamped to Feb 28
  const leapOnDay = plansBoth.find((p) => p.personId === leapPerson.id && p.offsetDays === 0);
  assert.ok(leapOnDay);
  assert.equal(leapOnDay.triggerKind, 'date');
  const leapFire = new Date(leapOnDay.dateTimestampMs);
  assert.equal(leapFire.getFullYear(), 2026);
  assert.equal(leapFire.getMonth(), 1);
  assert.equal(leapFire.getDate(), 28);

  // Discreet mode hides names & custom labels
  const discreetPlans = buildDateNotificationPlans(sources, {
    hour: 9,
    lead: 'on_day',
    discreet: true,
    nowDate: now,
    limit: 2,
  });
  assert.equal(discreetPlans.length, 2);
  assert.equal(discreetPlans.some((p) => p.title.includes('Aarav') || p.body.includes('Aarav')), false);
});

test('person record folders group documents by category, uncategorized, and event provenance', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  const person = await createPerson(db, { displayName: 'Meera' });
  const idCat = await createCategory(db, 'Identity');
  const medCat = await createCategory(db, 'Medical');

  const passportDoc = await createDocument(db, { title: 'Passport Scan' });
  const dlDoc = await createDocument(db, { title: 'Driver License' });
  const bloodDoc = await createDocument(db, { title: 'Blood Test' });
  const miscDoc = await createDocument(db, { title: 'Random Receipt' });
  const eventPhotoDoc = await createDocument(db, { title: 'Convocation Photo' });

  await setDocumentCategories(db, passportDoc.document.id, [idCat.id]);
  await setDocumentCategories(db, dlDoc.document.id, [idCat.id]);
  await setDocumentCategories(db, bloodDoc.document.id, [medCat.id]);

  for (const detail of [passportDoc, dlDoc, bloodDoc, miscDoc]) {
    await createAssociation(db, {
      sourceType: 'document',
      sourceId: detail.document.id,
      targetType: 'person',
      targetId: person.id,
    });
  }

  const ev = await createEvent(db, { title: 'Graduation 2024', eventType: 'graduation' });
  await createAssociation(db, {
    sourceType: 'event',
    sourceId: ev.id,
    targetType: 'person',
    targetId: person.id,
  });
  await createAssociation(db, {
    sourceType: 'document',
    sourceId: eventPhotoDoc.document.id,
    targetType: 'event',
    targetId: ev.id,
  });

  const prov = await listDocumentsForPersonWithProvenance(db, person.id);
  assert.equal(prov.direct.length, 4);
  assert.equal(prov.viaEvents.length, 1);
  assert.equal(prov.categoriesByDocId[passportDoc.document.id]?.[0]?.name, 'Identity');
  assert.equal(prov.categoriesByDocId[miscDoc.document.id], undefined);

  const folders = buildPersonRecordFolders(prov.direct, prov.viaEvents, prov.categoriesByDocId);
  assert.deepEqual(
    folders.map((f) => [f.name, f.kind, f.count]),
    [
      ['Identity', 'category', 2],
      ['Medical', 'category', 1],
      ['Uncategorized', 'uncategorized', 1],
      ['From Events', 'events', 1],
    ]
  );
  assert.equal(folders[0].directDocs.length, 2);
  assert.equal(folders[3].viaEventDocs[0]?.viaEventTitle, 'Graduation 2024');
});

test('cascade cleanup: orphaned notes, stale saved_item search, linkedDocumentId, and category case-safety', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  // Case-insensitive categories & tags do not create duplicates
  const c1 = await createCategory(db, 'Passport');
  const c2 = await createCategory(db, 'passport');
  assert.equal(c1.id, c2.id);
  const t1 = await createTag(db, 'Important');
  const t2 = await createTag(db, 'important');
  assert.equal(t1.id, t2.id);
  assert.equal((await listCategories(db)).some((c) => c.name === 'passport'), false);
  assert.equal((await listTags(db)).some((t) => t.name === 'important'), false);

  // Deleting an event prunes orphaned notes & refreshes linked saved_items search
  const ev = await createEvent(db, { title: 'Goa Trip 2025', eventType: 'trip' });
  const note = await createNote(db, { title: 'Hotel Note', body: 'Beachfront check-in at 2pm' });
  await createAssociation(db, {
    sourceType: 'note',
    sourceId: note.id,
    targetType: 'event',
    targetId: ev.id,
  });
  const booking = await createSavedItem(db, {
    kind: 'link',
    category: 'Websites',
    title: 'Resort Booking',
    url: 'https://resort.example.com',
  });
  await createAssociation(db, {
    sourceType: 'saved_item',
    sourceId: booking.id,
    targetType: 'event',
    targetId: ev.id,
  });
  assert.ok((await searchVault(db, 'Beachfront', ['note'])).some((r) => r.entityId === note.id));
  assert.ok((await searchVault(db, 'Goa', ['saved_item'])).some((r) => r.entityId === booking.id));

  await deleteEvent(db, ev.id);
  assert.equal((await searchVault(db, 'Beachfront', ['note'])).length, 0);
  assert.equal((await searchVault(db, 'Goa', ['saved_item'])).length, 0);

  // Deleting a document clears dangling linkedDocumentId on person_facts.value_json
  const person = await createPerson(db, { displayName: 'Kiran' });
  const scanDoc = await createDocument(db, { title: 'PAN Scan' });
  const fact = await addPersonFact(db, {
    personId: person.id,
    factType: 'id_record',
    label: 'PAN',
    valueText: 'ABCDE1234F',
    valueJson: {
      group: 'Banking',
      fields: [{ key: 'PAN Number', value: 'ABCDE1234F' }],
      linkedDocumentId: scanDoc.document.id,
    },
  });
  await deleteDocumentPermanently(db, scanDoc.document.id);
  const updatedFacts = await listPersonFacts(db, person.id);
  const reloadedFact = updatedFacts.find((f) => f.id === fact.id);
  assert.ok(reloadedFact);
  assert.equal(reloadedFact.valueJson?.linkedDocumentId, undefined);
});
