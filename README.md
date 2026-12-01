# Memory Vault

> **A private, 100% offline, people-centric personal & inner-circle organizer.**  
> Keep everything that matters about your people — their IDs, documents, birthdays, relationships, favorites, and life memories — encrypted strictly on your device with zero cloud accounts.

---

## Overview

**Memory Vault** is built with Expo (React Native) around a **people-first** knowledge graph. Instead of scattering family IDs across photo galleries, notes apps, cloud drives, and basic phone contacts, Memory Vault anchors structured records, encrypted files, life events, reminders, and relationships directly to each person.

### Core Capabilities

- **People Directory & My Wallet**
  - **My Wallet ("This is Me"):** Pin your own profile at the top of the **People** tab for 1-tap copying of IDs, bank details, and phone numbers, with automatic sensitive-value masking and configurable clipboard auto-clear.
  - **Quick Actions:** Call, SMS/WhatsApp, email, or copy details directly from a person's profile.
  - **Start Here Onboarding:** Guided setup to create your wallet profile or add family and friends, with quick shortcuts to all vault areas.
- **Structured Person Profiles**
  - **About:** Categorized facts (IDs, bank accounts, phone numbers, emails, work/education, birthdays, important dates) with **1-tap quick copy** and historical timelines.
  - **Records:** Categorized document folders tied to each person (`document_categories`), supporting multi-file documents, custom tags, and event provenance.
  - **Connections:** Bidirectional relationships (`Parent`, `Child`, `Spouse`, `Friend`, `Colleague`, etc.) synced across profiles and the Relationship Map.
  - **Favorites & Links:** Save personal preferences, gift notes, and validated hyperlinks connected to people, organizations, or places.
- **Encrypted File Vault & In-App Viewer**
  - **Multi-File Documents & Batch Import:** Import PDFs, files, multiple gallery photos, or camera captures directly into encrypted storage.
  - **Deduplicated Storage:** SHA-256 content-addressed file storage with reference-counted garbage collection (`deleteEncryptedBlobFromDisk`).
  - **Pinch-to-Zoom Image Preview & Collections:** View decrypted thumbnails and full images inside the app (preview cache purged on lock) and group files into pinned **Collections**.
- **Relationship Map (`Canvas`)**
  - Spatial 2D relationship board (`View` / `Move` / `Link` modes) built with Reanimated, Gesture Handler, and SVG.
  - Supports multiple **Map Groups** (workspaces), custom node clusters, tap-to-place editing, fit-all camera framing, and zoom controls.
- **Timeline & Local Date Reminders**
  - Upcoming birthdays and life events with **fuzzy/partial dates** (exact, year-month, year-only, approximate, pre-1970).
  - **Local Notifications (`expo-notifications`):** Configurable on-device reminders (same day, 1/3/7 days ahead, custom hour, and discreet lock-screen mode) — zero push servers.
- **Instant Full-Text Search & Explorers**
  - SQLite **FTS5** search across people, facts, documents, events, organizations, places, and saved links.
  - Dedicated **Organizations & Places** and **Favorites & Links** explorers.

---

## Security & Privacy Architecture

Memory Vault operates **100% locally on-device** with no backend servers, no analytics, and no cloud sync:

| Layer | Implementation |
| --- | --- |
| **Database Encryption** | **SQLCipher** (`expo-sqlite` with `useSQLCipher: true` and `enableFTS: true`) |
| **File & Blob Encryption** | Native **AES-256-GCM** via `expo-crypto` with chunked AEAD framing (`MVBLOB1`) and per-chunk AAD |
| **Key Storage** | Master key stored in native Keychain / Android Keystore via `expo-secure-store` (`configureAndroidBackup: false`) |
| **Recovery & Portable Backups** | 256-bit formatted Recovery Key + AES-256-GCM encrypted `.mvault` archive export & restore |
| **Access Controls** | Biometric unlock (`expo-local-authentication`), optional salted Vault PIN, configurable auto-lock timer, and native `BlurView` background privacy curtain |
| **Android Hardening** | `android:allowBackup="false"`, unused `RECORD_AUDIO` blocked, and configurable clipboard auto-clear for masked records |

> **Important:** Because there are no cloud accounts or password-reset servers, losing both device access and your **Recovery Key** permanently locks vault recovery. Back up your Recovery Key and `.mvault` archives safely offline.

---

## Tech Stack

- **Framework:** React Native `0.88.1` · React `19.3.0` · Expo SDK `58` (`~58.1.0`)
- **Navigation:** `expo-router` (`~58.0.33`) with typed routes & `Stack.Protected` auth guards
- **Language & Compiler:** TypeScript (`~6.0.3`) · React Compiler enabled
- **Database:** `expo-sqlite` (SQLCipher + FTS5) with repository layer and versioned migrations
- **Graphics & Gestures:** `react-native-reanimated`, `react-native-gesture-handler`, `react-native-svg`, `expo-image`, `expo-blur`
- **Native Capabilities:** `expo-crypto`, `expo-secure-store`, `expo-local-authentication`, `expo-notifications`, `expo-document-picker`, `expo-image-picker`, `expo-file-system`, `expo-sharing`, `expo-clipboard`, `expo-haptics`
- **Testing & Quality:** Node built-in test runner (`node:test` + `node:sqlite`) · ESLint (`eslint-config-expo`) · TypeScript (`tsc --noEmit`)

---

## Project Structure

```text
memory-vault/
├── app.json                    # Expo config, permissions, SQLCipher, splash & notification plugins
├── eas.json                    # EAS Build profiles (development, preview APK, production AAB)
├── assets/                     # App icons, adaptive icon layers, splash & notification icons
├── docs/                       # Architecture, implementation, product & polish documentation
├── tests/                      # Domain, migration, security & repository test suites
│   ├── db.test.ts
│   └── upgrade.test.ts
└── src/
    ├── app/                    # Expo Router screens & layouts
    │   ├── _layout.tsx         # Root navigator, privacy curtain & notification deep-linking
    │   ├── (tabs)/             # People (default), Files, Canvas, Timeline, Search
    │   ├── person/[id].tsx     # Person profile (About, Records, Connections, Events)
    │   ├── document/[id].tsx   # Document detail, decryption preview & sharing
    │   ├── collection/[id].tsx # Document collections
    │   ├── event/[id].tsx      # Life event & memory details
    │   ├── explore/            # Orgs & Places, Favorites & Links explorers
    │   └── vault/settings.tsx  # PIN, auto-lock, clipboard, reminders & .mvault backups
    ├── canvas/                 # Freeform 2D Relationship Map (PeopleCanvas)
    ├── components/             # VaultGate, person editors, document rows, modals & UI primitives
    ├── constants/              # Light/Dark ("Warm Paper & Archival Ink") theme tokens
    ├── db/                     # SQL driver abstraction, migrations, FTS sync & repositories
    ├── domain/                 # Fuzzy dates, date reminders, canvas graph & folder grouping logic
    ├── security/               # AES-256-GCM crypto, chunked blobs, .mvault archives, session lock
    ├── services/               # Encrypted file import/preview, backups & notification scheduling
    ├── state/                  # VaultContext & ToastContext providers
    └── utils/                  # Clipboard, masking, haptics, navigation & link safety helpers
```

---

## Getting Started

### Prerequisites

- **Node.js** `22+`
- **npm** (or Bun)
- An **Expo Development Build** or **EAS Build** for native testing

> **Note:** Memory Vault uses native modules (`useSQLCipher`, custom local notification config, native biometrics) that require a **development build** (`npx expo run:android` / `npx expo run:ios` or `eas build`) rather than Expo Go.

### Installation

```bash
npm install
```

### Running Locally

Start the Metro bundler:

```bash
npx expo start
```

Or build and run natively:

```bash
npx expo run:android
# or
npx expo run:ios
```

---

## Verification & Quality Checks

Run the full verification suite before committing or building releases:

```bash
# Unit & repository test suite (14 tests)
npm test

# TypeScript strict typecheck
npx tsc --noEmit

# ESLint check
npx expo lint

# Expo dependency & config diagnostics
npx expo-doctor
```

---

## Building for Android (EAS)

Memory Vault uses Continuous Native Generation (no committed `android/` or `ios/` directories). Configure native behavior in [app.json](app.json) and build with EAS CLI:

```bash
# Preview internal APK (for direct device testing)
npx eas-cli@latest build -p android --profile preview

# Production Android App Bundle (.aab for Google Play Store)
npx eas-cli@latest build -p android --profile production
```

---

## Additional Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [Product Nuances](docs/PRODUCT_NUANCES.md)
- [Quality & Polish Plan](docs/QUALITY_UPGRADE_PLAN.md)

---

## License

Private project (`"private": true` in `package.json`). All rights reserved.
