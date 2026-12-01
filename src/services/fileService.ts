import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';

import { createAssociation } from '../db/repositories/collectionAndAssociationRepo';
import {
  addDocumentFile,
  createDocument,
  findPhysicalAssetBySha256,
  getAssetReferenceCount,
  type DocumentDetail,
} from '../db/repositories/documentRepo';
import type {
  AssociationTargetType,
  DocumentFileRole,
  PhysicalAsset,
  Sensitivity,
} from '../domain/types';
import {
  decryptAssetToBytes,
  deleteEncryptedBlobFromDisk,
  importAndEncryptAsset,
  materializeAssetForPreview,
} from '../security/assetStorage';
import { runWithAutoLockSuppressed } from '../security/autoLockGuard';
import { sha256Bytes } from '../security/vaultCrypto';
import { authenticateUser, type VaultSession } from '../security/vaultSession';

export interface PickedLocalFile {
  uri: string;
  name: string;
  mimeType: string;
  size: number | null;
}

export async function pickDocumentFromDevice(): Promise<PickedLocalFile | null> {
  const result = await runWithAutoLockSuppressed(() =>
    DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
    })
  );
  if (result.canceled || !result.assets.length) return null;
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    name: asset.name,
    mimeType: asset.mimeType ?? 'application/octet-stream',
    size: asset.size ?? null,
  };
}

export async function pickMultipleDocumentsFromDevice(): Promise<PickedLocalFile[]> {
  const result = await runWithAutoLockSuppressed(() =>
    DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: true,
    })
  );
  if (result.canceled || !result.assets.length) return [];
  return result.assets.map((asset) => ({
    uri: asset.uri,
    name: asset.name,
    mimeType: asset.mimeType ?? 'application/octet-stream',
    size: asset.size ?? null,
  }));
}

export async function pickImageFromGallery(): Promise<PickedLocalFile | null> {
  const result = await runWithAutoLockSuppressed(async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Photo library permission is required to import images');
    }
    return ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
    });
  });
  if (result.canceled || !result.assets.length) return null;
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    name: asset.fileName ?? `photo_${Date.now()}.jpg`,
    mimeType: asset.mimeType ?? 'image/jpeg',
    size: asset.fileSize ?? null,
  };
}

export async function pickMultipleImagesFromGallery(): Promise<PickedLocalFile[]> {
  const result = await runWithAutoLockSuppressed(async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Photo library permission is required to import images');
    }
    return ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 1,
    });
  });
  if (result.canceled || !result.assets.length) return [];
  return result.assets.map((asset, idx) => ({
    uri: asset.uri,
    name: asset.fileName ?? `photo_${Date.now()}_${idx + 1}.jpg`,
    mimeType: asset.mimeType ?? 'image/jpeg',
    size: asset.fileSize ?? null,
  }));
}

export async function capturePhotoWithCamera(): Promise<PickedLocalFile | null> {
  const result = await runWithAutoLockSuppressed(async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Camera permission is required to capture documents or photos');
    }
    return ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 1,
    });
  });
  if (result.canceled || !result.assets.length) return null;
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    name: asset.fileName ?? `capture_${Date.now()}.jpg`,
    mimeType: asset.mimeType ?? 'image/jpeg',
    size: asset.fileSize ?? null,
  };
}

export async function checkDuplicateByUri(
  session: VaultSession,
  sourceUri: string
): Promise<PhysicalAsset | null> {
  const bytes = await new File(sourceUri).bytes();
  const hash = await sha256Bytes(bytes);
  return findPhysicalAssetBySha256(session.db, hash);
}

async function cleanupOrphanedNewAsset(session: VaultSession, asset: PhysicalAsset): Promise<void> {
  try {
    const refs = await getAssetReferenceCount(session.db, asset.id);
    if (refs === 0) {
      await session.db.runAsync(`DELETE FROM physical_assets WHERE id = ?`, asset.id);
      deleteEncryptedBlobFromDisk(asset);
    }
  } catch {
    // Best-effort rollback cleanup
  }
}

export async function importNewDocumentFromLocalFile(params: {
  session: VaultSession;
  file: PickedLocalFile;
  title: string;
  description?: string | null;
  documentDateDisplay?: string | null;
  sensitivity?: Sensitivity;
  role?: DocumentFileRole;
  fileLabel?: string | null;
  sourceNote?: string | null;
  categoryIds?: string[];
  tagIds?: string[];
  linkTo?: { targetType: AssociationTargetType; targetId: string; roleLabel?: string }[];
}): Promise<{ detail: DocumentDetail; wasDeduplicated: boolean }> {
  const { session, file } = params;

  const stored = await importAndEncryptAsset({
    db: session.db,
    sourceUri: file.uri,
    mimeType: file.mimeType,
    masterKeyHex: session.masterKeyHex,
  });

  try {
    const detail = await createDocument(session.db, {
      title: params.title,
      description: params.description,
      documentDateDisplay: params.documentDateDisplay,
      sensitivity: params.sensitivity ?? 'standard',
      initialFile: {
        assetId: stored.asset.id,
        role: params.role ?? 'original',
        label: params.fileLabel ?? null,
        originalFilename: file.name,
        sourceNote: params.sourceNote ?? null,
      },
      categoryIds: params.categoryIds,
      tagIds: params.tagIds,
    });

    if (params.linkTo?.length) {
      for (const target of params.linkTo) {
        await createAssociation(session.db, {
          sourceType: 'document',
          sourceId: detail.document.id,
          targetType: target.targetType,
          targetId: target.targetId,
          roleLabel: target.roleLabel,
        });
      }
    }

    return { detail, wasDeduplicated: stored.wasDeduplicated };
  } catch (err) {
    if (!stored.wasDeduplicated) {
      await cleanupOrphanedNewAsset(session, stored.asset);
    }
    throw err;
  }
}

export async function attachAdditionalFileToDocument(params: {
  session: VaultSession;
  documentId: string;
  file: PickedLocalFile;
  role: DocumentFileRole;
  label?: string | null;
  sourceNote?: string | null;
  makePrimary?: boolean;
}): Promise<{ wasDeduplicated: boolean }> {
  const stored = await importAndEncryptAsset({
    db: params.session.db,
    sourceUri: params.file.uri,
    mimeType: params.file.mimeType,
    masterKeyHex: params.session.masterKeyHex,
  });

  try {
    await addDocumentFile(params.session.db, {
      documentId: params.documentId,
      assetId: stored.asset.id,
      role: params.role,
      label: params.label ?? null,
      originalFilename: params.file.name,
      sourceNote: params.sourceNote ?? null,
      makePrimary: params.makePrimary,
    });
    return { wasDeduplicated: stored.wasDeduplicated };
  } catch (err) {
    if (!stored.wasDeduplicated) {
      await cleanupOrphanedNewAsset(params.session, stored.asset);
    }
    throw err;
  }
}

async function ensureSensitivityCleared(
  sensitivity: Sensitivity,
  promptMessage: string
): Promise<void> {
  if (sensitivity !== 'restricted') return;
  const ok = await authenticateUser(promptMessage);
  if (!ok) {
    throw new Error('Authentication required for restricted record');
  }
}

export function deletePreviewFileUri(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort cleanup
  }
}

export async function materializeImageForInAppPreview(params: {
  session: VaultSession;
  asset: PhysicalAsset;
  filename: string;
  title: string;
  sensitivity: Sensitivity;
}): Promise<string> {
  await ensureSensitivityCleared(
    params.sensitivity,
    `Authenticate to view "${params.title}"`
  );
  const tempFile = await materializeAssetForPreview({
    asset: params.asset,
    masterKeyHex: params.session.masterKeyHex,
    filename: params.filename,
  });
  return tempFile.uri;
}

export async function previewDocumentFile(params: {
  session: VaultSession;
  asset: PhysicalAsset;
  filename: string;
  title: string;
  sensitivity: Sensitivity;
}): Promise<void> {
  await ensureSensitivityCleared(
    params.sensitivity,
    `Authenticate to view "${params.title}"`
  );
  const tempFile = await materializeAssetForPreview({
    asset: params.asset,
    masterKeyHex: params.session.masterKeyHex,
    filename: params.filename,
  });

  await runWithAutoLockSuppressed(async () => {
    const canPreview = await tempFile.canPreview({ mimeType: params.asset.mimeType });
    if (canPreview) {
      await tempFile.preview({
        title: params.title,
        mimeType: params.asset.mimeType,
      });
    } else if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(tempFile.uri, {
        mimeType: params.asset.mimeType,
        dialogTitle: params.title,
      });
    } else {
      throw new Error('No native viewer available on this device for this file type');
    }
  });
}

export async function shareDocumentFile(params: {
  session: VaultSession;
  asset: PhysicalAsset;
  filename: string;
  title: string;
  sensitivity: Sensitivity;
}): Promise<void> {
  await ensureSensitivityCleared(
    params.sensitivity,
    `Authenticate to export/share "${params.title}"`
  );
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this platform');
  }
  const tempFile = await materializeAssetForPreview({
    asset: params.asset,
    masterKeyHex: params.session.masterKeyHex,
    filename: params.filename,
  });
  await runWithAutoLockSuppressed(() =>
    Sharing.shareAsync(tempFile.uri, {
      mimeType: params.asset.mimeType,
      dialogTitle: params.title,
    })
  );
}

const MAX_AVATAR_CACHE_ENTRIES = 120;
let avatarCacheEpoch = 0;
const avatarUriCache = new Map<string, string>();
const avatarInFlight = new Map<string, Promise<string>>();
const assetMetaCache = new Map<string, PhysicalAsset>();

export function clearSessionAvatarCache(): void {
  avatarCacheEpoch += 1;
  avatarUriCache.clear();
  avatarInFlight.clear();
  assetMetaCache.clear();
}

export function evictSessionAvatarCache(assetId: string): void {
  const uri = avatarUriCache.get(assetId);
  avatarUriCache.delete(assetId);
  avatarInFlight.delete(assetId);
  assetMetaCache.delete(assetId);
  if (uri) {
    deletePreviewFileUri(uri);
  }
}

export function getCachedAvatarUri(assetId: string): string | null {
  const cached = avatarUriCache.get(assetId);
  if (!cached) return null;
  if (!new File(cached).exists) {
    avatarUriCache.delete(assetId);
    return null;
  }
  // Refresh LRU order
  avatarUriCache.delete(assetId);
  avatarUriCache.set(assetId, cached);
  return cached;
}

export function getCachedAssetMeta(assetId: string): PhysicalAsset | null {
  return assetMetaCache.get(assetId) ?? null;
}

export function setCachedAssetMeta(asset: PhysicalAsset): void {
  if (assetMetaCache.size >= MAX_AVATAR_CACHE_ENTRIES && !assetMetaCache.has(asset.id)) {
    const oldestKey = assetMetaCache.keys().next().value;
    if (oldestKey) assetMetaCache.delete(oldestKey);
  }
  assetMetaCache.set(asset.id, asset);
}

export async function getDecryptedAvatarUri(params: {
  session: VaultSession;
  asset: PhysicalAsset;
}): Promise<string> {
  setCachedAssetMeta(params.asset);
  const cached = getCachedAvatarUri(params.asset.id);
  if (cached) {
    return cached;
  }
  const pending = avatarInFlight.get(params.asset.id);
  if (pending) {
    return pending;
  }

  const startEpoch = avatarCacheEpoch;
  const job = (async () => {
    const avatarDir = new Directory(Paths.cache, 'vault-preview', 'avatars');
    if (!avatarDir.exists) {
      avatarDir.create({ intermediates: true, idempotent: true });
    }
    const ext = params.asset.mimeType.includes('png') ? 'png' : 'jpg';
    const target = new File(avatarDir, `${params.asset.id}.${ext}`);
    const bytes = await decryptAssetToBytes({
      asset: params.asset,
      masterKeyHex: params.session.masterKeyHex,
    });
    if (startEpoch !== avatarCacheEpoch) {
      return '';
    }
    target.create({ intermediates: true, overwrite: true });
    await target.write(bytes);
    if (startEpoch !== avatarCacheEpoch) {
      deletePreviewFileUri(target.uri);
      return '';
    }

    if (avatarUriCache.size >= MAX_AVATAR_CACHE_ENTRIES && !avatarUriCache.has(params.asset.id)) {
      const oldestKey = avatarUriCache.keys().next().value;
      if (oldestKey) {
        const oldestUri = avatarUriCache.get(oldestKey);
        avatarUriCache.delete(oldestKey);
        if (oldestUri) deletePreviewFileUri(oldestUri);
      }
    }
    avatarUriCache.set(params.asset.id, target.uri);
    return target.uri;
  })();

  avatarInFlight.set(params.asset.id, job);
  try {
    return await job;
  } finally {
    if (avatarInFlight.get(params.asset.id) === job) {
      avatarInFlight.delete(params.asset.id);
    }
  }
}
