# Memory Vault — Phased Implementation Plan

> **Guiding Principle:** Build the durable data & security foundation first so every screen and workflow sits on one coherent, migration-safe source of truth. Verify `npx expo lint` and `npx tsc --noEmit` after every phase.

---

## Phase 0: Expo Development Build & Native Config Baseline
**Goal:** Align the Expo SDK 58 template with a local-first mobile vault.
- Update `app.json`: remove `"web": { "output": "server" }`, configure `expo-sqlite` (`enableFTS: true`, `useSQLCipher: true`), `expo-secure-store`, `expo-local-authentication`, and `expo-document-picker` plugins.
- Install core SDK-compatible Expo modules via `npx expo install`:
  - `expo-sqlite`, `expo-file-system`, `expo-crypto`, `expo-secure-store`, `expo-local-authentication`, `expo-document-picker`, `expo-image-picker`, `expo-sharing`.
- Verify `eas.json` / local dev-build workflow (`npx expo prebuild` / `npx expo run:android|ios` or EAS development profile) since SQLCipher does not run inside Expo Go.

---

## Phase 1: Encrypted Persistence, Asset Vault & Domain Repositories
**Goal:** Rock-solid local storage, migrations, deduplicated encrypted blobs, and search indexing.
- **Security & Vault Lifecycle (`src/security/`):**
  - Vault initialization (generate VMK, wrap with device biometric/PIN + user Recovery Key).
  - Lock/unlock state machine with background timeout & temp-cache auto-scrubbing.
  - `AssetCipher`: plaintext `sha256` hashing + AES-GCM chunked file encryption/decryption into `Paths.document/vault/assets/`.
- **Database & Migrations (`src/db/`):**
  - Open SQLCipher DB with VMK, enforce `PRAGMA foreign_keys = ON`.
  - Forward-only versioned migrations creating all canonical tables + `search_index` FTS5 virtual table.
  - Repositories for `Person`, `PersonFact`, `Relationship`, `Workspace`, `WorkspaceNode`, `Organization`, `Place`, `Event`, `Document`, `DocumentFile`, `PhysicalAsset` (reference-counted GC), `Category`, `Tag`, `Collection`, `CollectionItem`, `Association`, `Note`.
  - Automated unit/integration tests for non-destructive removals, asset ref-counting, fuzzy date bounds, and FTS5 sync.

---

## Phase 2: Canonical People, Relationships & Multi-Workspaces
**Goal:** Complete people management and relationship data without needing the canvas first.
- **People Directory (`src/app/(tabs)/people.tsx`):** Fast alphabetical/recent list, quick-add with just a name, and filter by workspace/tag/missing info.
- **Person Profile (`src/app/person/[id].tsx`):**
  - Canonical header (photo, display name, sensitivity lock toggle).
  - Temporal/provenance `PersonFact` editor (current vs. historical toggle, fuzzy dates, confidence badge, source note, custom fields).
  - Relationships section (add/edit multiple concurrent or historical relationships to other people, directional role labels).
  - Documents & Memories sections (separating direct attachments from transitive *"Via Event"* items).
- **Workspaces Manager:** Create/rename workspaces (`My Life`, `Family`, `School Friends`, `Workplace`, custom) and assign/remove people without affecting canonical profiles.

---

## Phase 3: Touch-First Freeform People Canvas (Centerpiece)
**Goal:** Smooth, minimal Miro-style visual navigation built for mobile touch.
- **Canvas Viewport (`src/canvas/` & `src/app/(tabs)/canvas.tsx`):**
  - Workspace switcher header + search-to-jump (centers & highlights any person node on the active workspace).
  - **Explore Mode:** 1-finger pan, pinch-to-zoom, tap node → open `Person` profile, tap bundled relationship line → open Relationship Inspector modal.
  - **Edit Layout Mode:** Drag nodes to reposition (persisting `x`, `y` per workspace), tap-connect two nodes to create a `Relationship`, add existing or new person onto current workspace, remove from workspace (non-destructive).
  - Minimal node rendering (avatar + name only) with spatial culling for large personal networks.

---

## Phase 4: Document Vault, Collections & Application Bundles
**Goal:** Seamless file import, multi-file logical documents, classification, and retrieval/sharing.
- **Controlled Import Flow (`src/services/importService.ts`):**
  - Pick from Files (`expo-document-picker`) or Camera/Gallery (`expo-image-picker`).
  - Hash plaintext → detect existing `PhysicalAsset` (duplicate warning with option to attach to a new logical `Document` or reuse asset).
  - Assign title, sensitivity tier, `DocumentFile` role (`original` / `compact_copy` / `revision` / `supplement`), categories, tags, collections, and entity associations.
- **Document Library & Detail (`src/app/(tabs)/documents.tsx`, `src/app/document/[id].tsx`):**
  - Filter by Category, Tag, Collection, Person, or Sensitivity.
  - Manage multiple attached `DocumentFile` representations under one `Document`.
  - Secure temporary decryption viewer + OS Share Sheet export (with sensitivity re-auth + warning for restricted records).
- **Collections (`src/app/collection/[id].tsx`):**
  - Purpose-built bundles (e.g., *TNPSC Application*) with per-item `DocumentFile` representation pinning and multi-file export.

---

## Phase 5: Events, Timeline & Global Contextual Search
**Goal:** Connect life experiences chronologically and make retrieval effortless from any angle.
- **Events & Timeline (`src/app/(tabs)/timeline.tsx`, `src/app/event/[id].tsx`):**
  - Chronological timeline across `Events`, dated `Documents`, and dated `PersonFacts` (sorted via `date_min` / `date_max`).
  - Event records linking multiple People, Place, Organizations, Documents, and Notes.
- **Global Search (`src/app/(tabs)/search.tsx`):**
  - Unified FTS5 query across every entity type with category/tag/date/entity filters, recent items, and *"why it matched"* context badges + direct jump to Profile, Canvas Node, Document, Event, or Collection.

---

## Phase 6: Lifelong Safety — Integrity Audits, Backup/Restore & Plaintext Export
**Goal:** Ensure zero data loss across decades and device upgrades.
- **Vault Health & Integrity (`src/app/vault/settings.tsx`):**
  - Run `PRAGMA integrity_check` + verify `sha256` of every `PhysicalAsset` blob on disk against SQLite.
  - Orphan asset audit & safe cleanup.
- **Encrypted Portable Backup (`.mvault`):**
  - Export SQLCipher snapshot + all encrypted blobs + `manifest.json` wrapped with the user's Recovery Key/passphrase.
  - Pre-restore validation & atomic swap restore onto a new device.
- **Plaintext Portable Export:**
  - Explicit user-confirmed export of decrypted files organized cleanly alongside human-readable `vault-export.json` & Markdown person/event summaries (zero proprietary lock-in).
