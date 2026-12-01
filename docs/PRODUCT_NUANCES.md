# Memory Vault — Product Vision & Architectural Nuances

> **Purpose of this document:** Preserve every core principle, edge case, and scope boundary of Memory Vault inside the repository so architectural context is never lost across sessions, contributors, or implementation phases.

---

## 1. Core Philosophy

**Memory Vault** is a private, local-first personal digital memory system built to **store and access information about people, relationships, experiences, and important documents flawlessly throughout life**.

It is **not** merely a contact list, cloud drive, family tree, note app, personal CRM, or document scanner. It unifies personal knowledge management, relationship mapping, digital archiving, and visual spatial exploration around **one canonical source of truth** with **many non-destructive views**.

---

## 2. Explicit Scope Clarifications

### Included in Core Focus (Lifelong Store & Access)
- **Canonical People & Progressive Profiles:** Support anyone in life (family, friends, childhood/school/college mates, teachers, colleagues, employers, neighbours, acquaintances, mentors, historical figures) even with minimal data (e.g., just a nickname). Incomplete data is normal, never an error.
- **Temporal, Uncertain & Conflicting Personal Facts:** Preserve history (old phone numbers, past addresses, job changes), partial/fuzzy dates (`"1994"`, `"May 1994"`, `"~1962"`), uncertain/disputed facts, and source provenance (*where* info came from and *when* added/updated).
- **Freeform Visual People Canvas (Miro-style, Touch-First):** Primary way to explore one's personal world. Minimal nodes (profile photo + name) and relationship lines. Complete manual spatial freedom—no forced auto-tree layout.
- **Multi-Workspace Projections:** Workspaces (`My Life`, `Family`, `School Friends`, `Workplace`, custom) provide independent spatial layouts/visibility over the **same canonical Person records**. Moving or removing a node in one workspace never mutates another workspace or deletes the person.
- **Relationships as First-Class Data:** Independent records supporting multiple concurrent and historical relationships between the same two people (e.g., *Classmate → Colleague + Friend*), directionality/asymmetry, dates, notes, and provenance.
- **Document & File Archiving (Any File Type):** Photos, scanned PDFs, Word docs, spreadsheets, text, audio, video, certificates, identity/education/employment records—stored once as encrypted deduplicated physical blobs, associated cleanly across people, events, organizations, places, categories, tags, and collections.
- **Effortless Offline Retrieval:** Instant FTS5 search across people, aliases, facts, notes, relationships, events, organizations, places, document titles, filenames, categories, tags, and collections—with context explaining *why* a result matched.
- **Lifelong Durability, Privacy & Portability:** Encrypted local storage (SQLCipher + encrypted file blobs), biometric/PIN vault lock, sensitivity tiers for other people's IDs/records, checksum integrity verification, self-contained encrypted backups, and plaintext portable export (zero lock-in).

### Explicitly Out of Scope (Do Not Build)
- **No in-app file manipulation pipelines:** No PDF compression, image cropping/resizing, format conversion, PDF merging, signature drawing/prep, or automated OCR engines. Users may still attach multiple already-existing file copies (e.g., an 8 MB original and a 700 KB compact copy) under one logical `Document`.
- **No cloud accounts, servers, social/public profiles, collaboration, facial recognition, or complex genealogy engines.**
- **No SSR/Web server mode:** Memory Vault is strictly local-first on mobile (iOS & Android via Expo Development Build).

---

## 3. Non-Negotiable Architectural Nuances & Invariants

### Nuance 1: One Source of Truth, Non-Destructive Removal
Every deletion action in the UI must clearly distinguish between **removing a reference/projection** and **permanently deleting canonical data**:
- Remove person from a `Workspace` → deletes `WorkspaceNode` only; `Person` and other workspaces are untouched.
- Remove document from a `Collection` → deletes `CollectionItem` only; `Document` and its other links remain intact.
- Unlink document from an `Event` or `Person` → deletes that `Association` only.
- Delete a `Document` permanently → removes `Document` and its `DocumentFile` rows, then deletes the underlying `PhysicalAsset` **only if zero remaining references exist** across all `DocumentFile` and `Person.avatar_asset_id` records.

### Nuance 2: Physical Storage vs. Logical Organisation
- Folder/category names **never** dictate where a physical file lives on disk.
- Physical bytes live once in an internal content-addressed/UUID encrypted store (`PhysicalAsset`), tracked by plaintext `sha256` checksum.
- **Deduplication rule:** Identical file bytes may share one `PhysicalAsset` on disk to avoid waste, **but identical bytes must never auto-merge two logical `Document` records** (two people or events can independently reference identical file bytes for different reasons).
- **Multi-file logical documents:** One logical `Document` can hold multiple `DocumentFile` entries (e.g., `role`: `original` | `compact_copy` | `revision` | `supplement`) so users can store both an original scan and a smaller upload-ready copy under one identity, and optionally pin a specific `DocumentFile` inside a `CollectionItem` (e.g., exact file submitted to an exam/job application).

### Nuance 3: Categories vs. Tags vs. Collections vs. Associations
Each classification primitive has a distinct job:
- **Category** (*What it is*): Reusable structural kind (e.g., `Identity Document`, `Educational Certificate`, `Employment Record`, `Photograph`, `Medical Record`). Does **not** magically force items into unrelated views.
- **Tag** (*State / Workflow / Attribute*): Flexible flat labels (e.g., `Verified`, `Original`, `Needs Renewal`, `Submitted`).
- **Collection** (*Purpose / Goal Bundle*): Deliberate grouping for a task or archive (e.g., `TNPSC Application`, `College Admission`, `Family Archive`), optionally pinning specific `DocumentFile` representations.
- **Association** (*Why it connects*): Explicit typed link connecting a `Document` or `Note` to `Person`, `Event`, `Organization`, or `Place`, with optional context/role notes.

### Nuance 4: Transitive Discovery Must Show Provenance
If a photo/document is associated with an `Event` (e.g., *"Sister's Wedding 2022"*) and `Person P` is a participant in that `Event`, `Person P`'s profile surfaces that item under a clearly labeled **"Via Event: Sister's Wedding 2022"** provenance badge—never disguised as a direct person attachment—so users always know *why* it appeared and where to manage it.

### Nuance 5: Minimal Canvas vs. Rich Relationship Data
- Canvas nodes show **only** the person's photo (or monogram placeholder) and display name—no badge clutter, counts, dates, or document indicators.
- Multiple concurrent/historical `Relationship` records between two people are rendered on the canvas as **one clean connecting line** (optionally styled by primary/active state). Tapping the line opens the Relationship Inspector listing all historical/active relationships, directions, roles, dates, and provenance.
- Touch interaction uses explicit **Explore Mode** (1-finger pan, pinch zoom, tap node to open profile, tap line to inspect relationships) vs. **Edit Layout Mode** (drag nodes freely, connect nodes, multi-select/group) so casual browsing never scrambles carefully arranged spatial maps.
- Search-to-jump lets the user locate any person and smoothly center/zoom the canvas onto their node.

### Nuance 6: Sensitivity, Consent & Lifelong Portability
- Possessing another person's sensitive record (e.g., passport, ID, medical file) does not imply unrestricted casual visibility. Documents (and sensitive facts) support a `sensitivity` tier (`standard` | `restricted`), where `restricted` items require explicit biometric/PIN confirmation to open or share, and trigger a clear confirmation warning before external OS export.
- **Temporary plaintext hygiene:** Viewing or sharing an encrypted file decrypts to an app-private temp cache excluded from OS cloud backups and scrubbed automatically after preview/share completion and on app lock/backgrounding.
- **Zero lock-in:** The vault must always support:
  1. **Encrypted Verifiable Backup (`.mvault`):** Full SQLCipher DB + all encrypted assets + JSON manifest with `sha256` checksums for lossless phone-to-phone restore.
  2. **User-Initiated Plaintext Export:** Readable folder structure of original files + `vault-export.json` / Markdown summaries so memories outlive the app itself.
