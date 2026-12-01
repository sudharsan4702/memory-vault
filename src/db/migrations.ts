import { createId } from '../domain/ids';
import type { SqlExecutor } from './driver';

export interface Migration {
  version: number;
  name: string;
  up: (db: SqlExecutor) => Promise<void>;
}

export const CURRENT_SCHEMA_VERSION = 2;

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_canonical_vault_schema',
    up: async (db) => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS vault_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS physical_assets (
          id TEXT PRIMARY KEY,
          sha256 TEXT NOT NULL UNIQUE,
          byte_size INTEGER NOT NULL,
          mime_type TEXT NOT NULL,
          storage_rel_path TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS people (
          id TEXT PRIMARY KEY,
          display_name TEXT NOT NULL,
          avatar_asset_id TEXT REFERENCES physical_assets(id) ON DELETE SET NULL,
          summary_note TEXT,
          sensitivity TEXT NOT NULL DEFAULT 'standard',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS person_facts (
          id TEXT PRIMARY KEY,
          person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
          fact_type TEXT NOT NULL,
          label TEXT,
          value_text TEXT NOT NULL,
          value_json TEXT,
          fuzzy_date_display TEXT,
          date_min INTEGER,
          date_max INTEGER,
          valid_from TEXT,
          valid_to TEXT,
          is_current INTEGER NOT NULL DEFAULT 1,
          confidence TEXT NOT NULL DEFAULT 'verified',
          source_note TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS organizations (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          org_type TEXT,
          notes TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS places (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          address_text TEXT,
          notes TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS events (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          event_type TEXT,
          date_display TEXT,
          date_min INTEGER,
          date_max INTEGER,
          place_id TEXT REFERENCES places(id) ON DELETE SET NULL,
          notes TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS relationships (
          id TEXT PRIMARY KEY,
          source_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
          target_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
          relationship_type TEXT NOT NULL,
          source_role TEXT,
          target_role TEXT,
          is_directed INTEGER NOT NULL DEFAULT 0,
          valid_from TEXT,
          valid_to TEXT,
          is_current INTEGER NOT NULL DEFAULT 1,
          confidence TEXT NOT NULL DEFAULT 'verified',
          source_note TEXT,
          notes TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS workspaces (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT,
          viewport_x REAL NOT NULL DEFAULT 0,
          viewport_y REAL NOT NULL DEFAULT 0,
          viewport_zoom REAL NOT NULL DEFAULT 1,
          relationship_filter_json TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS workspace_nodes (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
          x REAL NOT NULL DEFAULT 0,
          y REAL NOT NULL DEFAULT 0,
          group_label TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          UNIQUE(workspace_id, person_id)
        );

        CREATE TABLE IF NOT EXISTS workspace_hidden_relationships (
          workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          relationship_id TEXT NOT NULL REFERENCES relationships(id) ON DELETE CASCADE,
          PRIMARY KEY (workspace_id, relationship_id)
        );

        CREATE TABLE IF NOT EXISTS documents (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT,
          document_date_display TEXT,
          document_date_min INTEGER,
          sensitivity TEXT NOT NULL DEFAULT 'standard',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS document_files (
          id TEXT PRIMARY KEY,
          document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          asset_id TEXT NOT NULL REFERENCES physical_assets(id) ON DELETE RESTRICT,
          role TEXT NOT NULL DEFAULT 'original',
          label TEXT,
          original_filename TEXT NOT NULL,
          source_note TEXT,
          is_primary INTEGER NOT NULL DEFAULT 0,
          added_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notes (
          id TEXT PRIMARY KEY,
          title TEXT,
          body TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS categories (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
          color_token TEXT
        );

        CREATE TABLE IF NOT EXISTS tags (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE
        );

        CREATE TABLE IF NOT EXISTS document_categories (
          document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
          PRIMARY KEY (document_id, category_id)
        );

        CREATE TABLE IF NOT EXISTS document_tags (
          document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
          PRIMARY KEY (document_id, tag_id)
        );

        CREATE TABLE IF NOT EXISTS collections (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT,
          purpose_type TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS collection_items (
          id TEXT PRIMARY KEY,
          collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
          document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          pinned_document_file_id TEXT REFERENCES document_files(id) ON DELETE SET NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          added_at INTEGER NOT NULL,
          UNIQUE(collection_id, document_id)
        );

        CREATE TABLE IF NOT EXISTS associations (
          id TEXT PRIMARY KEY,
          source_type TEXT NOT NULL,
          source_id TEXT NOT NULL,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL,
          role_label TEXT,
          notes TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_log (
          id TEXT PRIMARY KEY,
          action TEXT NOT NULL,
          entity_type TEXT,
          entity_id TEXT,
          details TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_person_facts_person ON person_facts(person_id);
        CREATE INDEX IF NOT EXISTS idx_person_facts_date ON person_facts(date_min);
        CREATE INDEX IF NOT EXISTS idx_relationships_source ON relationships(source_person_id);
        CREATE INDEX IF NOT EXISTS idx_relationships_target ON relationships(target_person_id);
        CREATE INDEX IF NOT EXISTS idx_workspace_nodes_workspace ON workspace_nodes(workspace_id);
        CREATE INDEX IF NOT EXISTS idx_workspace_nodes_person ON workspace_nodes(person_id);
        CREATE INDEX IF NOT EXISTS idx_document_files_document ON document_files(document_id);
        CREATE INDEX IF NOT EXISTS idx_document_files_asset ON document_files(asset_id);
        CREATE INDEX IF NOT EXISTS idx_documents_date ON documents(document_date_min);
        CREATE INDEX IF NOT EXISTS idx_events_date ON events(date_min);
        CREATE INDEX IF NOT EXISTS idx_associations_source ON associations(source_type, source_id);
        CREATE INDEX IF NOT EXISTS idx_associations_target ON associations(target_type, target_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_associations_unique
          ON associations(source_type, source_id, target_type, target_id, COALESCE(role_label, ''));

        CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
          entity_type UNINDEXED,
          entity_id UNINDEXED,
          title,
          subtitle,
          body,
          tokenize = 'unicode61 remove_diacritics 2'
        );
      `);

      const now = Date.now();
      const defaultWorkspaces = [
        { name: 'My Life', description: 'Primary personal overview canvas', order: 0 },
        { name: 'Family', description: 'Immediate and extended family', order: 1 },
        { name: 'Friends', description: 'Close friends, schoolmates, and college circle', order: 2 },
        { name: 'Workplace', description: 'Colleagues, mentors, and professional contacts', order: 3 },
      ];
      for (const ws of defaultWorkspaces) {
        await db.runAsync(
          `INSERT INTO workspaces (id, name, description, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          createId(),
          ws.name,
          ws.description,
          ws.order,
          now,
          now
        );
      }

      const defaultCategories = [
        { name: 'Identity Document', color: 'indigo' },
        { name: 'Educational Certificate', color: 'emerald' },
        { name: 'Employment Record', color: 'amber' },
        { name: 'Photograph', color: 'sky' },
        { name: 'Medical Record', color: 'rose' },
        { name: 'Financial Document', color: 'teal' },
      ];
      for (const cat of defaultCategories) {
        await db.runAsync(
          `INSERT OR IGNORE INTO categories (id, name, color_token) VALUES (?, ?, ?)`,
          createId(),
          cat.name,
          cat.color
        );
      }

      const defaultTags = ['Original', 'Verified', 'Needs Renewal', 'Submitted', 'Important'];
      for (const tagName of defaultTags) {
        await db.runAsync(
          `INSERT OR IGNORE INTO tags (id, name) VALUES (?, ?)`,
          createId(),
          tagName
        );
      }
    },
  },
  {
    version: 2,
    name: 'saved_items_favorites_and_links',
    up: async (db) => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS saved_items (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL DEFAULT 'favorite',
          category TEXT NOT NULL DEFAULT 'General',
          title TEXT NOT NULL,
          subtitle TEXT,
          content_text TEXT,
          url TEXT,
          is_pinned INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_saved_items_kind_cat ON saved_items(kind, category);
        CREATE INDEX IF NOT EXISTS idx_saved_items_pinned ON saved_items(is_pinned, updated_at DESC);
      `);
    },
  },
];

export async function runMigrations(db: SqlExecutor): Promise<number> {
  await db.execAsync(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const rows = await db.getAllAsync<{ version: number }>(
    `SELECT version FROM schema_migrations ORDER BY version ASC`
  );
  const applied = new Set(rows.map((r) => r.version));

  let latest = 0;
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      latest = Math.max(latest, migration.version);
      continue;
    }
    await db.withTransactionAsync(async () => {
      await migration.up(db);
      await db.runAsync(
        `INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
        migration.version,
        migration.name,
        Date.now()
      );
    });
    latest = Math.max(latest, migration.version);
  }

  return latest;
}
