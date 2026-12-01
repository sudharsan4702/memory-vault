# Memory Vault — System Architecture & Information Model

> **Target Platform:** iOS & Android (Expo SDK 58 Development Build — Continuous Native Generation via `app.json` config plugins).  
> **Persistence:** Local-first encrypted SQLite (`expo-sqlite` with `useSQLCipher: true`, `enableFTS: true`) + AES-GCM encrypted `PhysicalAsset` blob storage via `expo-file-system` & `expo-crypto`.

---

## 1. Security & Storage Architecture

### Key Hierarchy
1. **Vault Master Passphrase / Device Biometric Gate (`expo-local-authentication` + `expo-secure-store`):**
   - A 256-bit **Vault Master Key (VMK)** is generated randomly on vault creation.
   - VMK is wrapped with:
     - A device-keystore-backed biometric/PIN slot (`expo-secure-store` with `requireAuthentication`), and
     - A user **Recovery Key / Passphrase** (PBKDF2/Argon2-derived KEK) displayed once at setup for backup restoration across devices.
2. **Database Encryption:**
   - SQLCipher (`PRAGMA key`) encrypts the entire relational database and FTS5 indexes at rest.
3. **Asset Blob Encryption:**
   - Each `PhysicalAsset` is stored under `Paths.document/vault/assets/<asset_uuid>.enc`.
   - Plaintext `sha256` is computed **before** encryption and stored inside the encrypted SQLite `physical_assets` table (never in plaintext filenames or OS metadata).
   - Files are encrypted with AES-256-GCM (`expo-crypto`, or chunked AEAD framing for large media files so RAM stays bounded).
4. **Preview / Share Cache Hygiene:**
   - Decrypted temporary files for native PDF/image/video viewing or `expo-sharing` are written to `Paths.cache/vault-preview/`, marked non-backed-up, and purged when the viewer closes, when the vault locks, and on startup.

---

## 2. Canonical Relational Schema (SQLite + FTS5)

### A. People, Facts, Organizations, Places & Events

```sql
-- Canonical Person (valid with only display_name)
CREATE TABLE people (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  avatar_asset_id TEXT REFERENCES physical_assets(id) ON DELETE SET NULL,
  summary_note TEXT,
  sensitivity TEXT NOT NULL DEFAULT 'standard', -- 'standard' | 'restricted'
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Progressive, historical, uncertain & provenance-aware personal attributes
-- fact_type: 'alt_name' | 'phone' | 'email' | 'address' | 'dob' | 'birthplace'
--          | 'gender' | 'language' | 'occupation' | 'education' | 'employment'
--          | 'important_date' | 'custom'
CREATE TABLE person_facts (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  fact_type TEXT NOT NULL,
  label TEXT,                       -- e.g. 'Home', 'College Email', 'Passport DOB'
  value_text TEXT NOT NULL,         -- primary searchable string representation
  value_json TEXT,                  -- structured payload (org_id, place_id, role, etc.)
  fuzzy_date_display TEXT,          -- e.g. 'May 1994', '~1962', '2018-06-14'
  date_min INTEGER,                 -- epoch/YYYYMMDD sort bound
  date_max INTEGER,
  valid_from TEXT,                  -- fuzzy ISO or partial date
  valid_to TEXT,
  is_current INTEGER NOT NULL DEFAULT 1,
  confidence TEXT NOT NULL DEFAULT 'verified', -- 'verified'|'likely'|'uncertain'|'disputed'
  source_note TEXT,                 -- where info came from
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  org_type TEXT,                    -- 'school'|'college'|'company'|'government'|'other'
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE places (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  address_text TEXT,
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  event_type TEXT,                  -- 'birthday'|'wedding'|'graduation'|'trip'|'gathering'|'career'|'memory'
  date_display TEXT,
  date_min INTEGER,
  date_max INTEGER,
  place_id TEXT REFERENCES places(id) ON DELETE SET NULL,
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

### B. Relationships & Multi-Workspaces

```sql
-- Independent canonical relationships (multiple concurrent & historical allowed)
CREATE TABLE relationships (
  id TEXT PRIMARY KEY,
  source_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  target_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL,  -- 'parent_child'|'sibling'|'spouse'|'friend'|'classmate'|'colleague'|'mentor'|'manager'|'neighbour'|'acquaintance'|custom
  source_role TEXT,                 -- e.g. 'Mentor', 'Parent', 'Classmate'
  target_role TEXT,                 -- e.g. 'Mentee', 'Child', 'Classmate'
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

-- Visual projection canvases (do not own Person records)
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,               -- e.g. 'My Life', 'Family', 'Workplace'
  description TEXT,
  viewport_x REAL NOT NULL DEFAULT 0,
  viewport_y REAL NOT NULL DEFAULT 0,
  viewport_zoom REAL NOT NULL DEFAULT 1,
  relationship_filter_json TEXT,    -- optional array of relationship_types to show
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE workspace_nodes (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  group_label TEXT,                 -- optional visual cluster tag inside this workspace
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(workspace_id, person_id)
);

-- Per-workspace optional edge visibility overrides (never deletes canonical Relationship)
CREATE TABLE workspace_hidden_relationships (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  relationship_id TEXT NOT NULL REFERENCES relationships(id) ON DELETE CASCADE,
  PRIMARY KEY (workspace_id, relationship_id)
);
```

### C. Physical Assets, Logical Documents, Classifications & Associations

```sql
-- Deduplicated physical encrypted files on disk
CREATE TABLE physical_assets (
  id TEXT PRIMARY KEY,
  sha256 TEXT NOT NULL UNIQUE,
  byte_size INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  storage_rel_path TEXT NOT NULL,   -- relative encrypted blob path
  created_at INTEGER NOT NULL
);

-- Logical document identity
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  document_date_display TEXT,
  document_date_min INTEGER,
  sensitivity TEXT NOT NULL DEFAULT 'standard', -- 'standard' | 'restricted'
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Multiple files/representations belonging to one logical Document
-- role: 'original' | 'compact_copy' | 'revision' | 'supplement'
CREATE TABLE document_files (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES physical_assets(id) ON DELETE RESTRICT,
  role TEXT NOT NULL DEFAULT 'original',
  label TEXT,                       -- e.g. 'Original 8 MB Scan', '700 KB Upload Copy'
  original_filename TEXT NOT NULL,
  source_note TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL
);

-- Notes (standalone or attached via associations)
CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  title TEXT,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Categories (what it is) & Tags (flexible labels)
CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  color_token TEXT
);

CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE document_categories (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (document_id, category_id)
);

CREATE TABLE document_tags (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (document_id, tag_id)
);

-- Collections (purpose-driven bundles, with optional file representation pinning)
CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  purpose_type TEXT,                -- 'application'|'archive'|'admission'|'custom'
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE collection_items (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  pinned_document_file_id TEXT REFERENCES document_files(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  added_at INTEGER NOT NULL,
  UNIQUE(collection_id, document_id)
);

-- Polymorphic Associations connecting items across the vault
-- source_type: 'document' | 'note' | 'event'
-- target_type: 'person' | 'event' | 'organization' | 'place'
CREATE TABLE associations (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  role_label TEXT,                  -- e.g. 'Participant', 'Issuer', 'Location'
  notes TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(source_type, source_id, target_type, target_id, role_label)
);
```

### D. Unified Search Index (SQLite FTS5)

```sql
-- Denormalized search index updated transactionally by repository layer
CREATE VIRTUAL TABLE search_index USING fts5(
  entity_type UNINDEXED,            -- 'person'|'document'|'event'|'organization'|'place'|'collection'|'note'
  entity_id UNINDEXED,
  title,
  subtitle,
  body,
  tokenize = 'unicode61 remove_diacritics 2'
);
```

---

## 3. Application Layering (`src/`)

Keep all route screens inside `src/app/` and all domain, crypto, persistence, and UI modules cleanly separated:

```text
src/
├── app/                            # Expo Router screens only
│   ├── _layout.tsx                 # Vault lock gate + SQLite/Theme providers
│   ├── (tabs)/
│   │   ├── canvas.tsx              # Freeform People Canvas + Workspace switcher
│   │   ├── people.tsx              # People Directory & Quick Capture
│   │   ├── documents.tsx           # Document Library, Categories, Tags, Collections
│   │   ├── timeline.tsx            # Events, Memories & Chronological Timeline
│   │   └── search.tsx              # Global Instant Search (with context badges)
│   ├── person/[id].tsx             # Canonical Person Profile (facts, history, docs, rels)
│   ├── document/[id].tsx           # Logical Document Detail (files/versions, associations)
│   ├── collection/[id].tsx         # Collection Builder & Export Bundle
│   ├── event/[id].tsx              # Event Detail (participants, place, docs, notes)
│   └── vault/settings.tsx          # Security, Biometrics, Integrity Check, Backup/Export
├── domain/                         # Pure TypeScript types, invariants, fuzzy date utils
├── security/                       # VMK lifecycle, SQLCipher key bridge, AES-GCM blob crypto, cache scrubber
├── db/                             # Migrations, FTS5 sync, repository queries, ref-counted asset GC
├── services/                       # Import pipeline, Backup (.mvault), Plaintext export, Share helper
├── canvas/                         # Touch canvas engine (pan/zoom, spatial culling, bundled edges, edit mode)
└── components/                     # Shared mobile-first UI components
```

---

## 4. Key Engineering Trade-offs

1. **Canvas Engine Choice:** Evaluate `@shopify/react-native-skia` vs. Reanimated + SVG/Views on a 500-node stress benchmark before committing to final canvas polish; keeping `src/canvas/` behind a clean props/repository interface makes the renderer swappable.
2. **Large File Crypto Memory Bound:** `expo-crypto`'s `aesEncryptAsync` works on base64/buffers; for large videos or multi-dozen-MB PDFs, benchmark memory usage and implement chunked AES-GCM framing (e.g., 1 MB chunks with monotonic chunk index in AAD) so mobile devices never OOM.
3. **Zero Silent Failures on Backup/Restore:** Every `.mvault` backup writes a signed/checksummed `manifest.json` listing DB schema version + every asset `sha256`, verified both during export and prior to destructive restore.
