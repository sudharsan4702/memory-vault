import type { Category, DocumentRecord, TransitiveDocumentLink } from './types';

export type RecordFolderKind = 'category' | 'uncategorized' | 'events';

export interface RecordFolder {
  key: string;
  name: string;
  kind: RecordFolderKind;
  count: number;
  directDocs: DocumentRecord[];
  viaEventDocs: TransitiveDocumentLink[];
}

/**
 * Groups a person's direct documents into category folders (+ Uncategorized fallback)
 * and places event-linked transitive documents into a dedicated `From Events` folder.
 */
export function buildPersonRecordFolders(
  directDocs: DocumentRecord[],
  viaEventDocs: TransitiveDocumentLink[],
  categoriesByDocId: Record<string, Category[]>
): RecordFolder[] {
  const categoryBuckets = new Map<string, { name: string; docs: DocumentRecord[] }>();
  const uncategorizedDocs: DocumentRecord[] = [];

  for (const doc of directDocs) {
    const cats = categoriesByDocId[doc.id] ?? [];
    if (cats.length === 0) {
      uncategorizedDocs.push(doc);
      continue;
    }
    for (const cat of cats) {
      const existing = categoryBuckets.get(cat.id);
      if (existing) {
        existing.docs.push(doc);
      } else {
        categoryBuckets.set(cat.id, { name: cat.name, docs: [doc] });
      }
    }
  }

  const categoryFolders: RecordFolder[] = Array.from(categoryBuckets.entries())
    .map(([catId, bucket]) => ({
      key: `cat:${catId}`,
      name: bucket.name,
      kind: 'category' as const,
      count: bucket.docs.length,
      directDocs: bucket.docs,
      viaEventDocs: [],
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const folders: RecordFolder[] = [...categoryFolders];

  if (uncategorizedDocs.length > 0) {
    folders.push({
      key: 'uncategorized',
      name: 'Uncategorized',
      kind: 'uncategorized',
      count: uncategorizedDocs.length,
      directDocs: uncategorizedDocs,
      viaEventDocs: [],
    });
  }

  if (viaEventDocs.length > 0) {
    folders.push({
      key: 'events',
      name: 'From Events',
      kind: 'events',
      count: viaEventDocs.length,
      directDocs: [],
      viaEventDocs,
    });
  }

  return folders;
}
