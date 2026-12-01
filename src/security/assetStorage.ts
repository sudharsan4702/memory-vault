import { Directory, File, Paths } from 'expo-file-system';

import type { SqlExecutor } from '../db/driver';
import {
  createPhysicalAssetRecord,
  findPhysicalAssetBySha256,
} from '../db/repositories/documentRepo';
import { createId } from '../domain/ids';
import type { PhysicalAsset } from '../domain/types';
import { decryptBlobBytes, encryptBlobBytes, sha256Bytes } from './vaultCrypto';

const VAULT_DIR_NAME = 'vault';
const ASSETS_DIR_NAME = 'assets';
const PREVIEW_CACHE_DIR_NAME = 'vault-preview';

export function getVaultRootDirectory(): Directory {
  return new Directory(Paths.document, VAULT_DIR_NAME);
}

export function getAssetsDirectory(): Directory {
  return new Directory(getVaultRootDirectory(), ASSETS_DIR_NAME);
}

export function getPreviewCacheDirectory(): Directory {
  return new Directory(Paths.cache, PREVIEW_CACHE_DIR_NAME);
}

export function ensureVaultDirectories(): void {
  const vaultDir = getVaultRootDirectory();
  if (!vaultDir.exists) {
    vaultDir.create({ intermediates: true, idempotent: true });
  }
  const assetsDir = getAssetsDirectory();
  if (!assetsDir.exists) {
    assetsDir.create({ intermediates: true, idempotent: true });
  }
}

export function getAssetBlobFile(storageRelPath: string): File {
  return new File(getVaultRootDirectory(), storageRelPath);
}

/**
 * Removes all temporary decrypted preview/share and cached backup files from cache.
 */
export function purgePreviewCache(): void {
  for (const dirName of [PREVIEW_CACHE_DIR_NAME, 'vault-backup']) {
    const dir = new Directory(Paths.cache, dirName);
    if (dir.exists) {
      try {
        dir.delete();
      } catch {
        // Best-effort cleanup if OS already reclaimed cache files
      }
    }
  }
}

export interface StoreAssetResult {
  asset: PhysicalAsset;
  wasDeduplicated: boolean;
}

/**
 * Reads source file bytes, computes plaintext SHA-256, deduplicates physical blob if identical
 * bytes are already stored, or encrypts & writes a new blob into the vault.
 */
export async function importAndEncryptAsset(params: {
  db: SqlExecutor;
  sourceUri: string;
  mimeType: string;
  masterKeyHex: string;
}): Promise<StoreAssetResult> {
  const { db, sourceUri, mimeType, masterKeyHex } = params;
  ensureVaultDirectories();

  const sourceFile = new File(sourceUri);
  const plaintext = await sourceFile.bytes();
  const sha256 = await sha256Bytes(plaintext);

  const existing = await findPhysicalAssetBySha256(db, sha256);
  if (existing) {
    const existingBlob = getAssetBlobFile(existing.storageRelPath);
    if (existingBlob.exists) {
      return { asset: existing, wasDeduplicated: true };
    }
  }

  const assetId = existing?.id ?? createId();
  const relPath = `${ASSETS_DIR_NAME}/${assetId}.mvb`;
  const encrypted = await encryptBlobBytes(plaintext, assetId, masterKeyHex);

  const destFile = getAssetBlobFile(relPath);
  if (!destFile.exists) {
    destFile.create({ intermediates: true, overwrite: true });
  }
  await destFile.write(encrypted);

  const asset = existing
    ? existing
    : await createPhysicalAssetRecord(db, {
        id: assetId,
        sha256,
        byteSize: plaintext.byteLength,
        mimeType,
        storageRelPath: relPath,
      });

  return { asset, wasDeduplicated: false };
}

/**
 * Decrypts a physical asset into bytes and verifies its SHA-256 integrity.
 */
export async function decryptAssetToBytes(params: {
  asset: PhysicalAsset;
  masterKeyHex: string;
}): Promise<Uint8Array> {
  const blobFile = getAssetBlobFile(params.asset.storageRelPath);
  if (!blobFile.exists) {
    throw new Error(`Missing encrypted blob on disk for asset ${params.asset.id}`);
  }
  const encrypted = await blobFile.bytes();
  const plaintext = await decryptBlobBytes(encrypted, params.asset.id, params.masterKeyHex);
  const actualHash = await sha256Bytes(plaintext);
  if (actualHash !== params.asset.sha256) {
    throw new Error(`Integrity mismatch for asset ${params.asset.id}`);
  }
  return plaintext;
}

/**
 * Decrypts an asset into an ephemeral preview cache file for native Quick Look / Share Sheet.
 */
export async function materializeAssetForPreview(params: {
  asset: PhysicalAsset;
  masterKeyHex: string;
  filename: string;
}): Promise<File> {
  const previewDir = getPreviewCacheDirectory();
  if (!previewDir.exists) {
    previewDir.create({ intermediates: true, idempotent: true });
  }
  const safeName = params.filename.replace(/[^a-zA-Z0-9._-]/g, '_') || `${params.asset.id}.bin`;
  const tempDir = new Directory(previewDir, createId());
  tempDir.create({ intermediates: true, idempotent: true });

  const outFile = new File(tempDir, safeName);
  outFile.create({ intermediates: true, overwrite: true });

  const plaintext = await decryptAssetToBytes({
    asset: params.asset,
    masterKeyHex: params.masterKeyHex,
  });
  await outFile.write(plaintext);
  return outFile;
}

export function deleteEncryptedBlobFromDisk(asset: PhysicalAsset): void {
  const file = getAssetBlobFile(asset.storageRelPath);
  if (file.exists) {
    try {
      file.delete();
    } catch {
      // Ignore if already removed
    }
  }
}
