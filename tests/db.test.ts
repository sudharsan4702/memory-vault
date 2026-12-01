import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import type { SqlExecutor, SqlParam } from '../src/db/driver';
import { CURRENT_SCHEMA_VERSION, runMigrations } from '../src/db/migrations';
import {
  addDocumentToCollection,
  createAssociation,
  createCollection,
  getCollectionDetail,
  listCollectionSummaries,
  listDocumentsForPersonWithProvenance,
  removeDocumentFromCollection,
} from '../src/db/repositories/collectionAndAssociationRepo';
import {
  addDocumentFile,
  createDocument,
  createPhysicalAssetRecord,
  deleteDocumentPermanently,
  getAssetReferenceCount,
  getDocumentDetail,
  listCategories,
  listCategoryCounts,
  listDocumentSummaries,
  listTags,
  setDocumentCategories,
  setDocumentTags,
} from '../src/db/repositories/documentRepo';
import {
  createEvent,
  getChronologicalTimeline,
  searchQuickFacts,
  searchVault,
} from '../src/db/repositories/eventOrgPlaceRepo';
import {
  addPersonFact,
  createPerson,
  getPersonById,
  listPersonFacts,
} from '../src/db/repositories/peopleRepo';
import {
  createRelationship,
  listRelationshipsForPerson,
} from '../src/db/repositories/relationshipRepo';
import {
  createWorkspace,
  listWorkspaceNodes,
  listWorkspaces,
  moveWorkspaceNode,
  placePersonOnWorkspace,
  removePersonFromWorkspace,
} from '../src/db/repositories/workspaceRepo';
import { buildWorkspaceCanvasEdges, describeOtherPersonsRole } from '../src/domain/canvasGraph';
import {
  describeFuzzyDate,
  getLocalIsoDate,
  parseFuzzyDate,
} from '../src/domain/fuzzyDate';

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
      if (inTx) {
        return task();
      }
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

test('migrations create defaults and run idempotently', async () => {
  const db = createNodeSqliteExecutor();
  const v1 = await runMigrations(db);
  const v2 = await runMigrations(db);
  assert.equal(v1, CURRENT_SCHEMA_VERSION);
  assert.equal(v2, CURRENT_SCHEMA_VERSION);

  const workspaces = await listWorkspaces(db);
  const categories = await listCategories(db);
  const tags = await listTags(db);
  assert.ok(workspaces.some((w) => w.name === 'My Life'));
  assert.ok(categories.some((c) => c.name === 'Educational Certificate'));
  assert.ok(tags.some((t) => t.name === 'Verified'));
});

test('fuzzy dates parse pre-1970, partial, and approximate dates deterministically', () => {
  const approx = parseFuzzyDate('~1962');
  assert.equal(approx?.dateMin, 19620101);
  assert.equal(approx?.dateMax, 19621231);
  assert.equal(approx?.isApproximate, true);

  const monthYear = parseFuzzyDate('May 1994');
  assert.equal(monthYear?.dateMin, 19940501);
  assert.equal(monthYear?.dateMax, 19940531);

  const exact = parseFuzzyDate('1948-08-15');
  assert.equal(exact?.dateMin, 19480815);
  assert.equal(exact?.dateMax, 19480815);
  assert.equal(exact?.isApproximate, false);

  const dmySlash = parseFuzzyDate('14/05/1994');
  assert.equal(dmySlash?.dateMin, 19940514);
  assert.equal(dmySlash?.dateMax, 19940514);

  const dmyDash = parseFuzzyDate('14-05-1994');
  assert.equal(dmyDash?.dateMin, 19940514);

  const mdyText = parseFuzzyDate('May 14, 1994');
  assert.equal(mdyText?.dateMin, 19940514);

  assert.equal(describeFuzzyDate('1994-05-14')?.label, 'Exact date');
  assert.equal(describeFuzzyDate('May 1994')?.label, 'Month & year');
  assert.equal(describeFuzzyDate('~1962')?.label, 'Approximate range');
  assert.equal(getLocalIsoDate(new Date(2025, 0, 5)), '2025-01-05');
});

test('progressive person profiles, multi-relationships, and workspace independence', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  // Incomplete profile with only a name is valid
  const aarav = await createPerson(db, { displayName: 'Aarav' });
  const priya = await createPerson(db, { displayName: 'Priya', summaryNote: 'College & work friend' });

  await addPersonFact(db, {
    personId: aarav.id,
    factType: 'dob',
    valueText: '~1962',
    confidence: 'uncertain',
    sourceNote: 'Mentioned by uncle',
  });
  await addPersonFact(db, {
    personId: aarav.id,
    factType: 'phone',
    label: 'Old Number',
    valueText: '+91 90000 11111',
    isCurrent: false,
    validTo: '2021',
  });

  const facts = await listPersonFacts(db, aarav.id);
  assert.equal(facts.length, 2);

  // Multiple concurrent & historical relationships between same two people
  await createRelationship(db, {
    sourcePersonId: aarav.id,
    targetPersonId: priya.id,
    relationshipType: 'classmate',
    validFrom: '2014',
    validTo: '2018',
    isCurrent: false,
  });
  await createRelationship(db, {
    sourcePersonId: aarav.id,
    targetPersonId: priya.id,
    relationshipType: 'colleague',
    validFrom: '2021',
    isCurrent: true,
  });
  await createRelationship(db, {
    sourcePersonId: aarav.id,
    targetPersonId: priya.id,
    relationshipType: 'friend',
    isCurrent: true,
  });

  const rels = await listRelationshipsForPerson(db, aarav.id);
  assert.equal(rels.length, 3);

  const workspaces = await listWorkspaces(db);
  const familyWs = workspaces.find((w) => w.name === 'Family')!;
  const workWs = workspaces.find((w) => w.name === 'Workplace')!;

  const nodeInFamily = await placePersonOnWorkspace(db, {
    workspaceId: familyWs.id,
    personId: aarav.id,
    x: 100,
    y: 200,
  });
  await placePersonOnWorkspace(db, {
    workspaceId: workWs.id,
    personId: aarav.id,
    x: 400,
    y: 500,
  });
  await placePersonOnWorkspace(db, {
    workspaceId: workWs.id,
    personId: priya.id,
    x: 650,
    y: 500,
  });

  // Moving in one workspace does not mutate another workspace
  await moveWorkspaceNode(db, nodeInFamily.id, 999, 888);
  const workNodes = await listWorkspaceNodes(db, workWs.id);
  const aaravInWork = workNodes.find((n) => n.personId === aarav.id)!;
  assert.equal(aaravInWork.x, 400);
  assert.equal(aaravInWork.y, 500);

  // Bundled edges combine all 3 relationships into 1 visual edge
  const bundled = buildWorkspaceCanvasEdges({ nodes: workNodes, relationships: rels });
  assert.equal(bundled.length, 1);
  assert.equal(bundled[0].relationships.length, 3);
  assert.equal(bundled[0].hasActive, true);

  // Removing from workspace never deletes canonical Person or other workspace placements
  await removePersonFromWorkspace(db, workWs.id, aarav.id);
  assert.ok(await getPersonById(db, aarav.id));
  assert.equal((await listWorkspaceNodes(db, familyWs.id)).length, 1);
  assert.equal((await listWorkspaceNodes(db, workWs.id)).length, 1);

  const customWs = await createWorkspace(db, { name: 'School Reunion' });
  assert.equal(customWs.name, 'School Reunion');

  // Directed asymmetric relationship displays the other person's role accurately on both profiles
  const parentRel = await createRelationship(db, {
    sourcePersonId: aarav.id,
    targetPersonId: priya.id,
    relationshipType: 'parent_child',
    sourceRole: 'Child',
    targetRole: 'Parent',
    isDirected: true,
  });
  assert.equal(describeOtherPersonsRole(parentRel, aarav.id), 'Parent');
  assert.equal(describeOtherPersonsRole(parentRel, priya.id), 'Child');
});

test('deduplicated assets, multi-file documents, pinned collections, and ref-counted GC', async () => {
  const db = createNodeSqliteExecutor();
  await runMigrations(db);

  const aarav = await createPerson(db, { displayName: 'Aarav' });
  const priya = await createPerson(db, { displayName: 'Priya' });

  // Identical bytes hash -> single PhysicalAsset, two independent logical Documents
  const sharedAsset = await createPhysicalAssetRecord(db, {
    sha256: 'deadbeef01',
    byteSize: 8_000_000,
    mimeType: 'application/pdf',
    storageRelPath: 'assets/shared.mvb',
  });
  const compactAsset = await createPhysicalAssetRecord(db, {
    sha256: 'deadbeef02',
    byteSize: 700_000,
    mimeType: 'application/pdf',
    storageRelPath: 'assets/compact.mvb',
  });

  const marksheetDoc = await createDocument(db, {
    title: '10th Marksheet',
    documentDateDisplay: 'May 2012',
    sensitivity: 'restricted',
    initialFile: {
      assetId: sharedAsset.id,
      role: 'original',
      label: '8 MB Original Scan',
      originalFilename: '10th_marksheet_orig.pdf',
    },
  });

  const compactFile = await addDocumentFile(db, {
    documentId: marksheetDoc.document.id,
    assetId: compactAsset.id,
    role: 'compact_copy',
    label: '700 KB Portal Upload',
    originalFilename: '10th_marksheet_700kb.pdf',
  });

  // Second logical document sharing identical bytes of sharedAsset
  const secondDoc = await createDocument(db, {
    title: 'Backup Copy Certificate',
    initialFile: {
      assetId: sharedAsset.id,
      role: 'original',
      originalFilename: 'cert.pdf',
    },
  });

  assert.equal(await getAssetReferenceCount(db, sharedAsset.id), 2);

  const tnpsc = await createCollection(db, {
    name: 'TNPSC Application',
    purposeType: 'application',
  });
  await addDocumentToCollection(db, {
    collectionId: tnpsc.id,
    documentId: marksheetDoc.document.id,
    pinnedDocumentFileId: compactFile.id,
  });

  const detail = await getCollectionDetail(db, tnpsc.id);
  assert.equal(detail?.items.length, 1);
  assert.equal(detail?.items[0].resolvedFile?.id, compactFile.id);

  // Removing from collection never deletes document
  await removeDocumentFromCollection(db, tnpsc.id, marksheetDoc.document.id);
  assert.ok(await getDocumentDetail(db, marksheetDoc.document.id));

  // Deleting marksheetDoc prunes compactAsset (ref=0) but preserves sharedAsset (ref=1)
  const orphaned1 = await deleteDocumentPermanently(db, marksheetDoc.document.id);
  assert.deepEqual(
    orphaned1.map((a) => a.id),
    [compactAsset.id]
  );
  assert.equal(await getAssetReferenceCount(db, sharedAsset.id), 1);

  // Deleting secondDoc now prunes sharedAsset (ref=0)
  const orphaned2 = await deleteDocumentPermanently(db, secondDoc.document.id);
  assert.deepEqual(
    orphaned2.map((a) => a.id),
    [sharedAsset.id]
  );

  // Check transitive event provenance
  const photoAsset = await createPhysicalAssetRecord(db, {
    sha256: 'photo01',
    byteSize: 2048,
    mimeType: 'image/jpeg',
    storageRelPath: 'assets/photo01.mvb',
  });
  const weddingPhoto = await createDocument(db, {
    title: 'Reception Group Photo',
    documentDateDisplay: '2022-11-18',
    initialFile: {
      assetId: photoAsset.id,
      originalFilename: 'reception.jpg',
    },
  });
  const cats = await listCategories(db);
  const tags = await listTags(db);
  await setDocumentCategories(db, weddingPhoto.document.id, [cats[0].id]);
  await setDocumentTags(db, weddingPhoto.document.id, [tags[0].id]);

  const weddingEvent = await createEvent(db, {
    title: 'Priya Wedding',
    eventType: 'wedding',
    dateDisplay: '2022-11-18',
  });
  await createAssociation(db, {
    sourceType: 'event',
    sourceId: weddingEvent.id,
    targetType: 'person',
    targetId: aarav.id,
  });
  await createAssociation(db, {
    sourceType: 'event',
    sourceId: weddingEvent.id,
    targetType: 'person',
    targetId: priya.id,
  });
  await createAssociation(db, {
    sourceType: 'document',
    sourceId: weddingPhoto.document.id,
    targetType: 'event',
    targetId: weddingEvent.id,
  });

  const aaravDocs = await listDocumentsForPersonWithProvenance(db, aarav.id);
  assert.equal(aaravDocs.direct.length, 0);
  assert.equal(aaravDocs.viaEvents.length, 1);
  assert.equal(aaravDocs.viaEvents[0].viaEventTitle, 'Priya Wedding');

  // FTS5 search finds document by filename, event, or person fact
  await addPersonFact(db, {
    personId: aarav.id,
    factType: 'phone',
    valueText: '+91 90000 11111',
  });
  const docHits = await searchVault(db, 'reception.jpg');
  assert.ok(docHits.some((r) => r.entityType === 'document' && r.entityId === weddingPhoto.document.id));

  const personHits = await searchVault(db, '90000');
  assert.ok(personHits.some((r) => r.entityType === 'person' && r.entityId === aarav.id));

  // Timeline orders exact and fuzzy pre-1970 dates cleanly, without duplicating event-linked files
  await addPersonFact(db, {
    personId: aarav.id,
    factType: 'dob',
    valueText: 'c. 1965',
    fuzzyDateDisplay: 'c. 1965',
  });
  const timeline = await getChronologicalTimeline(db);
  assert.ok(timeline.length >= 2);
  assert.equal(timeline[0].targetRouteId, weddingEvent.id);
  assert.equal(timeline[0].filesCount, 1);
  assert.ok(timeline[0].dateMin >= timeline[timeline.length - 1].dateMin);

  // Enriched document summaries, category counts, uncategorized filter, and collection counts
  const uncategorizedDoc = await createDocument(db, {
    title: 'Loose Receipt',
    initialFile: {
      assetId: photoAsset.id,
      originalFilename: 'receipt.jpg',
    },
  });
  await createAssociation(db, {
    sourceType: 'document',
    sourceId: uncategorizedDoc.document.id,
    targetType: 'person',
    targetId: aarav.id,
  });

  const catCounts = await listCategoryCounts(db);
  assert.equal(catCounts.totalCount, 2);
  assert.equal(catCounts.uncategorizedCount, 1);

  const aaravSummaries = await listDocumentSummaries(db, { personId: aarav.id, uncategorizedOnly: true });
  assert.equal(aaravSummaries.length, 1);
  assert.equal(aaravSummaries[0].document.id, uncategorizedDoc.document.id);
  assert.equal(aaravSummaries[0].people[0].displayName, 'Aarav');

  const colSummaries = await listCollectionSummaries(db);
  assert.equal(colSummaries.length, 1);
  assert.equal(colSummaries[0].itemCount, 0);

  // Structured IDs / Bank Accounts & Quick Copy search
  await addPersonFact(db, {
    personId: aarav.id,
    factType: 'bank_account',
    label: 'SBI Savings Account',
    valueText: 'Account Number: 12345678901 · IFSC Code: SBIN0001234',
    valueJson: {
      group: 'Banking',
      masked: true,
      fields: [
        { key: 'Account Number', value: '12345678901' },
        { key: 'IFSC Code', value: 'SBIN0001234' },
      ],
    },
  });

  const quickHits = await searchQuickFacts(db, 'aarav sbi');
  assert.equal(quickHits.length, 1);
  assert.equal(quickHits[0].primaryCopyValue, '12345678901');
  const ftsBankHits = await searchVault(db, 'SBIN0001234');
  assert.ok(ftsBankHits.some((r) => r.entityType === 'person' && r.entityId === aarav.id));
});
