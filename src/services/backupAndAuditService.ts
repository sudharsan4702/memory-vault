import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';

import { CURRENT_SCHEMA_VERSION } from '../db/migrations';
import {
  listAllPhysicalAssets,
  listCategories,
  listDocuments,
  listTags,
} from '../db/repositories/documentRepo';
import { listCollections } from '../db/repositories/collectionAndAssociationRepo';
import { listEvents, listOrganizations, listPlaces } from '../db/repositories/eventOrgPlaceRepo';
import { listPeople } from '../db/repositories/peopleRepo';
import { listAllRelationships } from '../db/repositories/relationshipRepo';
import { listSavedItems } from '../db/repositories/savedItemRepo';
import { listWorkspaces } from '../db/repositories/workspaceRepo';
import { createId } from '../domain/ids';
import {
  decryptAssetToBytes,
  ensureVaultDirectories,
  getAssetBlobFile,
  getAssetsDirectory,
  getVaultRootDirectory,
} from '../security/assetStorage';
import {
  isValidAssetRelPath,
  packEncryptedBackupArchive,
  unpackEncryptedBackupArchive,
  type BackupManifest,
} from '../security/archiveFormat';
import { runWithAutoLockSuppressed } from '../security/autoLockGuard';
import { sha256Bytes, unwrapKeyWithKey } from '../security/vaultCrypto';
import {
  clearVaultPin,
  hasSqlCipherSupport,
  SECURE_STORE_RECOVERY_WRAPPED_KEY,
  SECURE_STORE_SETUP_COMPLETE,
  SECURE_STORE_VMK_KEY,
  type VaultSession,
} from '../security/vaultSession';
import { clearScheduledDateNotifications } from './notificationService';

export { packEncryptedBackupArchive, unpackEncryptedBackupArchive, type BackupManifest };

export interface VaultIntegrityReport {
  sqliteCheckPassed: boolean;
  sqliteCheckMessage: string;
  totalAssets: number;
  verifiedAssets: number;
  missingAssetIds: string[];
  corruptedAssetIds: string[];
  orphanDiskFiles: string[];
  checkedAt: number;
}

export async function runVaultIntegrityAudit(
  session: VaultSession
): Promise<VaultIntegrityReport> {
  const integrityRow = await session.db.getFirstAsync<{ integrity_check: string }>(
    `PRAGMA integrity_check`
  );
  const sqliteMsg = integrityRow?.integrity_check ?? 'unknown';
  const sqliteOk = sqliteMsg.toLowerCase() === 'ok';

  const assets = await listAllPhysicalAssets(session.db);
  const missingAssetIds: string[] = [];
  const corruptedAssetIds: string[] = [];
  let verifiedAssets = 0;

  const expectedRelPaths = new Set<string>();
  for (const asset of assets) {
    expectedRelPaths.add(asset.storageRelPath);
    const blob = getAssetBlobFile(asset.storageRelPath);
    if (!blob.exists) {
      missingAssetIds.push(asset.id);
      continue;
    }
    try {
      await decryptAssetToBytes({ asset, masterKeyHex: session.masterKeyHex });
      verifiedAssets += 1;
    } catch {
      corruptedAssetIds.push(asset.id);
    }
  }

  const orphanDiskFiles: string[] = [];
  const assetsDir = getAssetsDirectory();
  if (assetsDir.exists) {
    for (const entry of assetsDir.list()) {
      if (entry instanceof File) {
        const rel = `assets/${entry.name}`;
        if (!expectedRelPaths.has(rel)) {
          orphanDiskFiles.push(rel);
        }
      }
    }
  }

  const report: VaultIntegrityReport = {
    sqliteCheckPassed: sqliteOk,
    sqliteCheckMessage: sqliteMsg,
    totalAssets: assets.length,
    verifiedAssets,
    missingAssetIds,
    corruptedAssetIds,
    orphanDiskFiles,
    checkedAt: Date.now(),
  };

  await session.db.runAsync(
    `INSERT INTO audit_log (id, action, entity_type, details, created_at) VALUES (?, ?, ?, ?, ?)`,
    createId(),
    'integrity_audit',
    'vault',
    JSON.stringify({
      sqliteOk,
      totalAssets: report.totalAssets,
      verifiedAssets,
      missing: missingAssetIds.length,
      corrupted: corruptedAssetIds.length,
    }),
    Date.now()
  );

  return report;
}

export async function exportEncryptedVaultBackup(session: VaultSession): Promise<File> {
  const recoveryWrapped = await SecureStore.getItemAsync(SECURE_STORE_RECOVERY_WRAPPED_KEY);
  if (!recoveryWrapped) {
    throw new Error('Recovery-wrapped key is missing; cannot create portable backup');
  }

  // Serialize behind any active write transaction before checkpointing WAL
  await session.db.withTransactionAsync(async () => {});
  await session.db.execAsync(`PRAGMA wal_checkpoint(TRUNCATE);`);
  const rawDbPath = session.sqliteDb.databasePath;
  const dbUri = rawDbPath.startsWith('file://') ? rawDbPath : `file://${rawDbPath}`;
  const dbFile = new File(dbUri);
  const dbBytes = await dbFile.bytes();
  const dbSha256 = await sha256Bytes(dbBytes);

  const assets = await listAllPhysicalAssets(session.db);
  const manifestAssets: BackupManifest['assets'] = [];
  const assetBlobs: Uint8Array[] = [];

  for (const asset of assets) {
    const blobFile = getAssetBlobFile(asset.storageRelPath);
    if (!blobFile.exists) {
      throw new Error(`Cannot backup: missing asset blob ${asset.id}`);
    }
    const blobBytes = await blobFile.bytes();
    const blobHash = await sha256Bytes(blobBytes);
    manifestAssets.push({
      id: asset.id,
      storageRelPath: asset.storageRelPath,
      encryptedSize: blobBytes.byteLength,
      encryptedSha256: blobHash,
    });
    assetBlobs.push(blobBytes);
  }

  const manifest: BackupManifest = {
    format: 'MVARC1',
    createdAt: Date.now(),
    recoveryWrappedMasterKey: recoveryWrapped,
    dbSize: dbBytes.byteLength,
    dbSha256,
    isSqlCipherEncrypted: session.isSqlCipherActive,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    assets: manifestAssets,
  };

  const archiveBytes = await packEncryptedBackupArchive({
    manifest,
    dbBytes,
    assetBlobs,
  });

  const exportDir = new Directory(Paths.cache, 'vault-backup');
  if (!exportDir.exists) {
    exportDir.create({ intermediates: true, idempotent: true });
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outFile = new File(exportDir, `memory-vault-backup-${stamp}.mvault`);
  outFile.create({ intermediates: true, overwrite: true });
  await outFile.write(archiveBytes);

  if (await Sharing.isAvailableAsync()) {
    await runWithAutoLockSuppressed(() =>
      Sharing.shareAsync(outFile.uri, {
        dialogTitle: 'Save Encrypted Memory Vault Backup (.mvault)',
      })
    );
  }

  return outFile;
}

export async function restoreFromEncryptedBackup(params: {
  archiveUri: string;
  recoveryKeyInput: string;
}): Promise<void> {
  const rawBytes = await new File(params.archiveUri).bytes();
  const { manifest, dbBytes, assetBlobs } = unpackEncryptedBackupArchive(rawBytes);

  const actualDbHash = await sha256Bytes(dbBytes);
  if (actualDbHash !== manifest.dbSha256) {
    throw new Error('Backup database checksum verification failed');
  }

  for (let i = 0; i < manifest.assets.length; i++) {
    const meta = manifest.assets[i];
    if (!isValidAssetRelPath(meta.storageRelPath)) {
      throw new Error(`Invalid asset path in backup manifest: ${meta.id}`);
    }
    const hash = await sha256Bytes(assetBlobs[i]);
    if (hash !== meta.encryptedSha256) {
      throw new Error(`Backup asset checksum failed for ${meta.id}`);
    }
  }

  // Unwrap VMK using user's offline Recovery Key
  const masterKeyHex = await unwrapKeyWithKey(
    manifest.recoveryWrappedMasterKey,
    params.recoveryKeyInput
  );

  if (manifest.isSqlCipherEncrypted && !(await hasSqlCipherSupport())) {
    throw new Error(
      'This backup was created with SQLCipher encryption and requires an Expo Development Build (cannot restore inside Expo Go Preview).'
    );
  }

  ensureVaultDirectories();
  const assetsDir = getAssetsDirectory();
  if (assetsDir.exists) {
    for (const entry of assetsDir.list()) {
      try {
        entry.delete();
      } catch {
        // Best-effort cleanup of prior vault blobs
      }
    }
  }
  const vaultRoot = getVaultRootDirectory();
  for (let i = 0; i < manifest.assets.length; i++) {
    const meta = manifest.assets[i];
    const dest = new File(vaultRoot, meta.storageRelPath);
    dest.create({ intermediates: true, overwrite: true });
    await dest.write(assetBlobs[i]);
  }

  // Remove stale SQLite WAL/SHM sidecars before overwriting primary DB file
  const sqliteDir = new Directory(Paths.document, 'SQLite');
  for (const sidecarName of ['memory_vault.db-wal', 'memory_vault.db-shm']) {
    const sidecar = new File(sqliteDir, sidecarName);
    if (sidecar.exists) {
      try {
        sidecar.delete();
      } catch {
        // Best-effort cleanup
      }
    }
  }

  // Write restored SQLite file to Expo SQLite default directory
  const dbDest = new File(sqliteDir, 'memory_vault.db');
  dbDest.create({ intermediates: true, overwrite: true });
  await dbDest.write(dbBytes);

  await clearVaultPin();
  await SecureStore.setItemAsync(SECURE_STORE_VMK_KEY, masterKeyHex, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  await SecureStore.setItemAsync(
    SECURE_STORE_RECOVERY_WRAPPED_KEY,
    manifest.recoveryWrappedMasterKey,
    { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
  );
  await SecureStore.setItemAsync(SECURE_STORE_SETUP_COMPLETE, '1', {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  await clearScheduledDateNotifications();
}

/**
 * Generates a human-readable JSON export of the entire canonical vault metadata
 * (zero proprietary lock-in) and opens the OS share sheet.
 */
export async function exportReadableJsonSnapshot(session: VaultSession): Promise<File> {
  const [
    people,
    relationships,
    workspaces,
    documents,
    categories,
    tags,
    collections,
    events,
    organizations,
    places,
    savedItems,
  ] = await Promise.all([
    listPeople(session.db),
    listAllRelationships(session.db),
    listWorkspaces(session.db),
    listDocuments(session.db),
    listCategories(session.db),
    listTags(session.db),
    listCollections(session.db),
    listEvents(session.db),
    listOrganizations(session.db),
    listPlaces(session.db),
    listSavedItems(session.db),
  ]);

  const facts = await session.db.getAllAsync(`SELECT * FROM person_facts`);
  const documentFiles = await session.db.getAllAsync(`SELECT * FROM document_files`);
  const associations = await session.db.getAllAsync(`SELECT * FROM associations`);
  const workspaceNodes = await session.db.getAllAsync(`SELECT * FROM workspace_nodes`);

  const payload = {
    exportedAt: new Date().toISOString(),
    format: 'memory-vault-portable-json-v1',
    people,
    personFacts: facts,
    relationships,
    workspaces,
    workspaceNodes,
    documents,
    documentFiles,
    categories,
    tags,
    collections,
    events,
    organizations,
    places,
    savedItems,
    associations,
  };

  const dir = new Directory(Paths.cache, 'vault-preview', 'portable-export');
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = new File(dir, `memory-vault-readable-${stamp}.json`);
  file.create({ intermediates: true, overwrite: true });
  await file.write(JSON.stringify(payload, null, 2));

  if (await Sharing.isAvailableAsync()) {
    try {
      await runWithAutoLockSuppressed(() =>
        Sharing.shareAsync(file.uri, {
          mimeType: 'application/json',
          dialogTitle: 'Export Readable Memory Vault Index (JSON)',
        })
      );
    } finally {
      try {
        if (file.exists) file.delete();
      } catch {
        // Ignore temp JSON cleanup failure
      }
    }
  }

  return file;
}
