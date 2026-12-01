# Memory Vault — Production Quality & Polish Master Plan

> **Goal:** Elevate Memory Vault from a functional prototype into a flagship, pay-worthy personal memory & identity vault—combining tactile mobile craft, zero-friction daily utility, real media previews, a pro-grade visual canvas, and production security.

---

## 1. Design System & Tactile Foundations (Upgrade Pack A)

### Visual Identity ("Warm Paper & Archival Ink")
- **Refined Palette (`src/constants/theme.ts`):**
  - *Light Mode:* Warm linen background (`#F7F6F2`), crisp elevated paper cards (`#FFFFFF`), hairline warm borders (`#E6E2D8`), deep charcoal ink (`#181A1F`), archival cobalt primary (`#2452B8`), and warm amber seal (`#B45309`) for restricted/vault locks.
  - *Dark Mode:* Deep obsidian slate (`#0C0F16`), layered charcoal surfaces (`#151A24`), crisp borders (`#242C3B`), luminous sky-blue accent (`#6EA8FE`), and amber gold (`#F59E0B`).
- **Typographic Scale & Tabular Numerals:**
  - Consistent screen titles, uppercase tracked section kickers, and `fontVariant: ['tabular-nums']` on all ID numbers, account digits, dates, and file sizes.
- **Zero Loading Flashes:**
  - Replace `if (!entity) return "Not found"` during async fetches with explicit `loading` state + clean skeleton/spinner placeholders on `person/[id]`, `document/[id]`, `collection/[id]`, and `event/[id]`.
- **Tactile Feedback & Non-Blocking Toasts (`expo-haptics` + `ToastContext`):**
  - Replace jarring `Alert.alert('Added', ...)` confirmation popups with an animated floating **Toast Pill** (`ToastProvider`) paired with `Haptics.impactAsync` / `Haptics.notificationAsync`.
- **Bottom-Sheet Drawers (`BottomSheetModal`):**
  - Replace raw centered box modals with slide-up bottom sheets featuring drag handles, `KeyboardAvoidingView`, and safe-area bottom padding.

---

## 2. Daily Hero Utility & Media Experience (Upgrade Pack B)

### "My Quick Wallet" & Actionable Contacts
- **Self-Profile Pin (`vault_meta.self_person_id`):**
  - Pin the user's own profile (or let them mark any person as *"This is Me"*) as a compact **My Quick Wallet** card at the top of `People` and `Search`—surfacing Aadhaar, PAN, Bank Accounts, and emergency info in 1 tap.
- **1-Tap Contact Actions:**
  - On Phone & Email rows, provide quick actions via `Linking`: **Call**, **WhatsApp / SMS**, **Email**, and **Copy**.
- **Upcoming Reminders Strip:**
  - Surface upcoming birthdays/anniversaries (`dob` / `important_date` facts) and documents tagged `#Needs Renewal` cleanly on `Timeline` / `People`.

### Real Media Thumbnails & In-App Photo Viewer
- **Decrypted Session Thumbnails:**
  - Render real decrypted image previews inside `DocumentListRow`, `PersonRecordsSection`, and `DocumentDetailScreen` (cached in `Paths.cache/vault-preview/thumbs/` and purged on vault lock).
- **In-App Pinch-to-Zoom Image Viewer (`ImagePreviewModal`):**
  - Opening any photo/scan opens smoothly inside Memory Vault with pinch/double-tap zoom, swipe between multi-page images, and a Share button—instead of kicking out to the OS viewer for images.

---

## 3. Batch Capture & Complete Knowledge Graph (Upgrade Pack C)

### Faster Ingestion
- **Batch Multi-File / Multi-Photo Import:**
  - Enable `allowsMultipleSelection: true` in `expo-image-picker` and `multiple: true` in `expo-document-picker` so users can import 10–30 event photos or multiple documents in one pass, linking them to a Person, Event, Category, or Collection in one step.
- **OS Share-Sheet Ingestion (Dev Build Target):**
  - Add share-intent handling so PDFs/photos shared from WhatsApp, Gmail, or Files open directly into Memory Vault's import sheet.

### Full Event, Place, Organization & Note Workflows
- Upgrade `src/app/event/[id].tsx` so users can:
  - Edit Event title, type, fuzzy/exact date, and notes.
  - Pick or create a **Place** (`places` table) directly from the event.
  - Attach/read **Notes** (`notes` table) and batch-import photos directly to the event.
- Add **Organizations & Places Explorer** (accessible from Search & Person Work/Education links) to browse *"Everyone at Acme Corp"* or *"Everything in Goa"*.

---

## 4. Pro-Grade Freeform People Canvas (Upgrade Pack D)

- **Spatial Grounding:** Subtle viewport dot grid inside `PeopleCanvas.tsx` + floating **Zoom % pill** (tap to reset `100%`) + **"Fit All"** camera framing button.
- **Better Node Layout Tools:**
  - **"Spread / Tidy Overlapping Nodes"** helper for newly placed nodes without altering manually arranged clusters.
  - **Tap-on-canvas placement** in Edit Mode.
- **Named Visual Clusters (`workspace_nodes.group_label`):**
  - Allow assigning nodes in a workspace to a visual cluster badge/zone (e.g., *"Maternal Family"*, *"College 2018"*).
- **Edge Direction & Clarity:**
  - Subtle directional indicator on directed relationships (`Parent → Child`, `Mentor → Mentee`) and highlighted active edge when selected.

---

## 5. Production Security, Scale & Verification (Upgrade Pack E)

- **Background Privacy Curtain (`expo-blur`):**
  - Cover the app immediately with a native `BlurView` + Vault Shield whenever `AppState` is `inactive` or `background` so sensitive IDs/documents never appear in OS task-switcher screenshots.
- **Vault PIN, Auto-Lock & Clipboard Auto-Clear:**
  - Optional user-chosen **Vault PIN** (salted hash stored in `SecureStore`, works even if biometrics aren't enrolled).
  - Configurable **Auto-Lock Timer** (`Immediate`, `1 min`, `2 min`, `5 min`) and **30s Clipboard Auto-Clear** option after copying sensitive/masked IDs.
- **SQL-Level Document Querying & Pagination:**
  - Push search/filter/sort/pagination (`LIMIT`/`OFFSET`) into SQL inside `listDocumentSummaries` so 2,000+ documents stay instant with flat memory.
- **Expanded Automated Test Suite:**
  - Unit tests for `.mvault` archive pack/unpack round-trip (`MVARC1`), `maskSensitiveValue`, SQL-level document pagination/filtering, and `self_person_id` wallet retrieval.
