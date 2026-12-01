/**
 * Cryptographically random UUID v4 generator compatible with React Native (Expo)
 * and Node.js test environments.
 */

export type RandomBytesProvider = (length: number) => Uint8Array;

let customRandomBytes: RandomBytesProvider | null = null;

export function setRandomBytesProvider(provider: RandomBytesProvider): void {
  customRandomBytes = provider;
}

function getRandomBytes16(): Uint8Array {
  if (customRandomBytes) {
    return customRandomBytes(16);
  }
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint8Array(16);
    cryptoObj.getRandomValues(buf);
    return buf;
  }
  throw new Error(
    'No CSPRNG available. Initialize random bytes provider (e.g. expo-crypto) before generating IDs.'
  );
}

export function createId(): string {
  const cryptoObj = globalThis.crypto;
  if (!customRandomBytes && cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  const bytes = getRandomBytes16();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
