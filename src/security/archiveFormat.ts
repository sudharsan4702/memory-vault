const ARCHIVE_MAGIC = new Uint8Array([0x4d, 0x56, 0x41, 0x52, 0x43, 0x31]); // "MVARC1"

export interface BackupManifest {
  format: 'MVARC1';
  createdAt: number;
  recoveryWrappedMasterKey: string;
  dbSize: number;
  dbSha256: string;
  isSqlCipherEncrypted?: boolean;
  schemaVersion?: number;
  assets: {
    id: string;
    storageRelPath: string;
    encryptedSize: number;
    encryptedSha256: string;
  }[];
}

/**
 * Packs a single-file encrypted `.mvault` archive containing:
 * - Manifest (recovery-wrapped VMK + SHA-256 checksums)
 * - Encrypted SQLCipher database bytes
 * - All encrypted `.mvb` asset blobs
 */
export async function packEncryptedBackupArchive(params: {
  manifest: BackupManifest;
  dbBytes: Uint8Array;
  assetBlobs: Uint8Array[];
}): Promise<Uint8Array> {
  const manifestBytes = new TextEncoder().encode(JSON.stringify(params.manifest));
  let totalSize = 6 + 4 + manifestBytes.byteLength + params.dbBytes.byteLength;
  for (const blob of params.assetBlobs) {
    totalSize += blob.byteLength;
  }

  const out = new Uint8Array(totalSize);
  out.set(ARCHIVE_MAGIC, 0);
  const view = new DataView(out.buffer);
  view.setUint32(6, manifestBytes.byteLength, false);

  let offset = 10;
  out.set(manifestBytes, offset);
  offset += manifestBytes.byteLength;

  out.set(params.dbBytes, offset);
  offset += params.dbBytes.byteLength;

  for (const blob of params.assetBlobs) {
    out.set(blob, offset);
    offset += blob.byteLength;
  }

  return out;
}

const ASSET_REL_PATH_REGEX = /^assets\/[a-zA-Z0-9_-]+\.mvb$/;

export function isValidAssetRelPath(relPath: string): boolean {
  return ASSET_REL_PATH_REGEX.test(relPath);
}

export function unpackEncryptedBackupArchive(archiveBytes: Uint8Array): {
  manifest: BackupManifest;
  dbBytes: Uint8Array;
  assetBlobs: Uint8Array[];
} {
  if (archiveBytes.byteLength < 10) {
    throw new Error('Invalid backup archive: file too small');
  }
  for (let i = 0; i < ARCHIVE_MAGIC.length; i++) {
    if (archiveBytes[i] !== ARCHIVE_MAGIC[i]) {
      throw new Error('Invalid backup archive: unrecognized format header');
    }
  }
  const view = new DataView(
    archiveBytes.buffer,
    archiveBytes.byteOffset,
    archiveBytes.byteLength
  );
  const manifestLen = view.getUint32(6, false);
  let offset = 10;
  if (!Number.isInteger(manifestLen) || manifestLen <= 0 || offset + manifestLen > archiveBytes.byteLength) {
    throw new Error('Invalid backup archive: invalid manifest length');
  }
  const manifestJson = new TextDecoder().decode(
    archiveBytes.subarray(offset, offset + manifestLen)
  );
  const manifest = JSON.parse(manifestJson) as BackupManifest;
  if (
    !manifest ||
    manifest.format !== 'MVARC1' ||
    typeof manifest.recoveryWrappedMasterKey !== 'string' ||
    typeof manifest.dbSha256 !== 'string' ||
    !Number.isInteger(manifest.dbSize) ||
    manifest.dbSize < 0 ||
    !Array.isArray(manifest.assets)
  ) {
    throw new Error('Invalid backup archive: malformed manifest');
  }
  offset += manifestLen;

  if (offset + manifest.dbSize > archiveBytes.byteLength) {
    throw new Error('Invalid backup archive: truncated database payload');
  }
  const dbBytes = archiveBytes.subarray(offset, offset + manifest.dbSize);
  offset += manifest.dbSize;

  const assetBlobs: Uint8Array[] = [];
  for (const assetMeta of manifest.assets) {
    if (
      !assetMeta ||
      typeof assetMeta.storageRelPath !== 'string' ||
      !isValidAssetRelPath(assetMeta.storageRelPath) ||
      typeof assetMeta.encryptedSha256 !== 'string' ||
      !Number.isInteger(assetMeta.encryptedSize) ||
      assetMeta.encryptedSize < 0
    ) {
      throw new Error('Invalid backup archive: malformed asset metadata');
    }
    if (offset + assetMeta.encryptedSize > archiveBytes.byteLength) {
      throw new Error(`Invalid backup archive: truncated asset ${assetMeta.id}`);
    }
    assetBlobs.push(archiveBytes.subarray(offset, offset + assetMeta.encryptedSize));
    offset += assetMeta.encryptedSize;
  }

  if (offset !== archiveBytes.byteLength) {
    throw new Error('Invalid backup archive: unexpected trailing payload');
  }

  return { manifest, dbBytes, assetBlobs };
}
