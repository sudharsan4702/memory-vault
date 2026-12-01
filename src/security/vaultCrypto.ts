import * as Crypto from 'expo-crypto';

/**
 * Cryptographic primitives for Memory Vault built exclusively on native expo-crypto.
 * - Master key & recovery wrapping via AES-256-GCM.
 * - Chunked AEAD framing (MVBLOB1) with chunk-index AAD to prevent reordering/truncation.
 */

const BLOB_MAGIC = new Uint8Array([0x4d, 0x56, 0x42, 0x31]); // "MVB1"
const DEFAULT_CHUNK_SIZE = 512 * 1024; // 512 KiB

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[\s-]/g, '').toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    throw new Error('Invalid hex key format');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function formatRecoveryKey(hexKey: string): string {
  const upper = hexKey.toUpperCase();
  const groups: string[] = [];
  for (let i = 0; i < upper.length; i += 4) {
    groups.push(upper.slice(i, i + 4));
  }
  return groups.join('-');
}

export async function sha256Bytes(data: Uint8Array): Promise<string> {
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, buffer);
  return bytesToHex(new Uint8Array(digest));
}

export async function generateMasterKeyHex(): Promise<string> {
  const key = await Crypto.AESEncryptionKey.generate(256);
  return key.encoded('hex');
}

export async function importAesKeyFromHex(hexKey: string): Promise<Crypto.AESEncryptionKey> {
  const bytes = hexToBytes(hexKey);
  if (bytes.byteLength !== 32) {
    throw new Error('Invalid encryption key length (expected 256-bit hex key)');
  }
  return Crypto.AESEncryptionKey.import(bytesToHex(bytes), 'hex');
}

export async function wrapKeyWithKey(
  targetKeyHex: string,
  wrappingKeyHex: string
): Promise<string> {
  const wrappingKey = await importAesKeyFromHex(wrappingKeyHex);
  const targetBytes = hexToBytes(targetKeyHex);
  const sealed = await Crypto.aesEncryptAsync(targetBytes, wrappingKey);
  return sealed.combined('base64');
}

export async function unwrapKeyWithKey(
  wrappedBase64: string,
  wrappingKeyHex: string
): Promise<string> {
  const wrappingKey = await importAesKeyFromHex(wrappingKeyHex);
  const sealed = Crypto.AESSealedData.fromCombined(wrappedBase64);
  const bytes = await Crypto.aesDecryptAsync(sealed, wrappingKey, { output: 'bytes' });
  return bytesToHex(bytes);
}

/**
 * Encrypts arbitrary binary data into self-framing chunked AES-256-GCM format:
 * [4B magic "MVB1"][4B uint32 chunkCount] followed by `chunkCount` frames of:
 * [4B uint32 combinedFrameLength][combined IV(12) + ciphertext + GCM tag(16)].
 */
export async function encryptBlobBytes(
  plaintext: Uint8Array,
  assetId: string,
  masterKeyHex: string
): Promise<Uint8Array> {
  const key = await importAesKeyFromHex(masterKeyHex);
  const chunkCount = Math.max(1, Math.ceil(plaintext.byteLength / DEFAULT_CHUNK_SIZE));
  const frames: Uint8Array[] = [];

  for (let i = 0; i < chunkCount; i++) {
    const start = i * DEFAULT_CHUNK_SIZE;
    const end = Math.min(plaintext.byteLength, start + DEFAULT_CHUNK_SIZE);
    const slice = plaintext.subarray(start, end);
    const aad = encodeUtf8(`MVB1:${assetId}:${i}`);
    const sealed = await Crypto.aesEncryptAsync(slice, key, { additionalData: aad });
    const combined = await sealed.combined('bytes');
    frames.push(combined);
  }

  let totalLength = 8; // 4B magic + 4B chunkCount
  for (const frame of frames) {
    totalLength += 4 + frame.byteLength;
  }

  const out = new Uint8Array(totalLength);
  const view = new DataView(out.buffer);
  out.set(BLOB_MAGIC, 0);
  view.setUint32(4, chunkCount, false);

  let offset = 8;
  for (const frame of frames) {
    view.setUint32(offset, frame.byteLength, false);
    offset += 4;
    out.set(frame, offset);
    offset += frame.byteLength;
  }

  return out;
}

export async function decryptBlobBytes(
  encryptedBlob: Uint8Array,
  assetId: string,
  masterKeyHex: string
): Promise<Uint8Array> {
  if (encryptedBlob.byteLength < 8) {
    throw new Error('Corrupted encrypted blob: header too short');
  }
  for (let i = 0; i < 4; i++) {
    if (encryptedBlob[i] !== BLOB_MAGIC[i]) {
      throw new Error('Corrupted encrypted blob: invalid magic header');
    }
  }

  const key = await importAesKeyFromHex(masterKeyHex);
  const view = new DataView(
    encryptedBlob.buffer,
    encryptedBlob.byteOffset,
    encryptedBlob.byteLength
  );
  const chunkCount = view.getUint32(4, false);
  if (chunkCount === 0) {
    throw new Error('Corrupted encrypted blob: zero chunks');
  }

  const plainChunks: Uint8Array[] = [];
  let offset = 8;
  let totalPlainSize = 0;

  for (let i = 0; i < chunkCount; i++) {
    if (offset + 4 > encryptedBlob.byteLength) {
      throw new Error(`Corrupted encrypted blob: truncated chunk length at ${i}`);
    }
    const frameLen = view.getUint32(offset, false);
    offset += 4;
    if (offset + frameLen > encryptedBlob.byteLength) {
      throw new Error(`Corrupted encrypted blob: truncated chunk payload at ${i}`);
    }
    const frameBytes = encryptedBlob.subarray(offset, offset + frameLen);
    offset += frameLen;

    const aad = encodeUtf8(`MVB1:${assetId}:${i}`);
    const sealed = Crypto.AESSealedData.fromCombined(frameBytes);
    const decrypted = await Crypto.aesDecryptAsync(sealed, key, {
      output: 'bytes',
      additionalData: aad,
    });
    plainChunks.push(decrypted);
    totalPlainSize += decrypted.byteLength;
  }

  if (offset !== encryptedBlob.byteLength) {
    throw new Error('Corrupted encrypted blob: unexpected trailing bytes');
  }

  const result = new Uint8Array(totalPlainSize);
  let writeOffset = 0;
  for (const chunk of plainChunks) {
    result.set(chunk, writeOffset);
    writeOffset += chunk.byteLength;
  }
  return result;
}
