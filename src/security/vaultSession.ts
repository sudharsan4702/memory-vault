import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';

import { createExecutorFromAsyncDb, type SqlExecutor } from '../db/driver';
import { runMigrations } from '../db/migrations';
import { setRandomBytesProvider } from '../domain/ids';
import { purgePreviewCache } from './assetStorage';
import { runWithAutoLockSuppressed } from './autoLockGuard';
import {
  bytesToHex,
  formatRecoveryKey,
  generateMasterKeyHex,
  unwrapKeyWithKey,
  wrapKeyWithKey,
} from './vaultCrypto';

export const SECURE_STORE_VMK_KEY = 'memory_vault_vmk_v1';
export const SECURE_STORE_RECOVERY_WRAPPED_KEY = 'memory_vault_recovery_wrapped_v1';
export const SECURE_STORE_SETUP_COMPLETE = 'memory_vault_initialized_v1';
const SECURE_STORE_PIN_HASH = 'memory_vault_pin_hash_v1';
const SECURE_STORE_PIN_SALT = 'memory_vault_pin_salt_v1';
const VAULT_DB_FILENAME = 'memory_vault.db';

let pinChallengeHandler: ((promptMessage: string) => Promise<boolean>) | null = null;

export function setVaultPinChallengeHandler(
  handler: ((promptMessage: string) => Promise<boolean>) | null
): void {
  pinChallengeHandler = handler;
}

export async function hasSqlCipherSupport(): Promise<boolean> {
  let probe: SQLite.SQLiteDatabase | null = null;
  try {
    probe = await SQLite.openDatabaseAsync(':memory:');
    const row = await probe.getFirstAsync<{ cipher_version: string }>(`PRAGMA cipher_version;`);
    return Boolean(row?.cipher_version);
  } catch {
    return false;
  } finally {
    if (probe) {
      try {
        await probe.closeAsync();
      } catch {
        // Ignore probe close error
      }
    }
  }
}

export interface VaultSession {
  db: SqlExecutor;
  sqliteDb: SQLite.SQLiteDatabase;
  masterKeyHex: string;
  isSqlCipherActive: boolean;
}

export async function isVaultInitialized(): Promise<boolean> {
  const flag = await SecureStore.getItemAsync(SECURE_STORE_SETUP_COMPLETE);
  return flag === '1';
}

export async function hasVaultPin(): Promise<boolean> {
  const hash = await SecureStore.getItemAsync(SECURE_STORE_PIN_HASH);
  return Boolean(hash);
}

async function computePinHash(pin: string, saltHex: string): Promise<string> {
  let digest = `${saltHex}:${pin}`;
  for (let i = 0; i < 1000; i++) {
    digest = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `${saltHex}:${digest}`
    );
  }
  return digest;
}

export async function setVaultPin(pin: string): Promise<void> {
  const clean = pin.trim();
  if (clean.length < 4) {
    throw new Error('PIN must be at least 4 digits');
  }
  const saltBytes = Crypto.getRandomValues(new Uint8Array(16));
  const saltHex = bytesToHex(saltBytes);
  const hash = await computePinHash(clean, saltHex);
  await SecureStore.setItemAsync(SECURE_STORE_PIN_SALT, saltHex, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  await SecureStore.setItemAsync(SECURE_STORE_PIN_HASH, hash, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function clearVaultPin(): Promise<void> {
  await SecureStore.deleteItemAsync(SECURE_STORE_PIN_HASH);
  await SecureStore.deleteItemAsync(SECURE_STORE_PIN_SALT);
}

export async function verifyVaultPin(pin: string): Promise<boolean> {
  const [storedHash, saltHex] = await Promise.all([
    SecureStore.getItemAsync(SECURE_STORE_PIN_HASH),
    SecureStore.getItemAsync(SECURE_STORE_PIN_SALT),
  ]);
  if (!storedHash || !saltHex) return false;
  const candidate = await computePinHash(pin.trim(), saltHex);
  return candidate === storedHash;
}

export async function hasBiometricOrDeviceAuth(): Promise<{
  hasHardware: boolean;
  isEnrolled: boolean;
}> {
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();
    return { hasHardware, isEnrolled };
  } catch {
    return { hasHardware: false, isEnrolled: false };
  }
}

export async function authenticateUser(promptMessage: string): Promise<boolean> {
  const { hasHardware, isEnrolled } = await hasBiometricOrDeviceAuth();
  if (!hasHardware || !isEnrolled) {
    if (!(await hasVaultPin())) {
      return true;
    }
    if (pinChallengeHandler) {
      return pinChallengeHandler(promptMessage);
    }
    return false;
  }
  return runWithAutoLockSuppressed(async () => {
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel: 'Cancel',
        disableDeviceFallback: false,
      });
      if (result.success) return true;
    } catch {
      // Fall through to optional Vault PIN fallback below
    }
    if ((await hasVaultPin()) && pinChallengeHandler) {
      return pinChallengeHandler(promptMessage);
    }
    return false;
  });
}

function initializeCryptoProvider(): void {
  setRandomBytesProvider((length) => Crypto.getRandomValues(new Uint8Array(length)));
}

async function openEncryptedSqlite(masterKeyHex: string): Promise<VaultSession> {
  initializeCryptoProvider();
  const sqliteDb = await SQLite.openDatabaseAsync(VAULT_DB_FILENAME, {
    useNewConnection: true,
  });

  try {
    let hasSqlCipher = false;
    try {
      const cipherRow = await sqliteDb.getFirstAsync<{ cipher_version: string }>(
        `PRAGMA cipher_version;`
      );
      hasSqlCipher = Boolean(cipherRow?.cipher_version);
    } catch {
      hasSqlCipher = false;
    }

    if (hasSqlCipher) {
      const escapedKey = masterKeyHex.replace(/'/g, '');
      await sqliteDb.execAsync(`PRAGMA key = '${escapedKey}';`);
    }

    const executor = createExecutorFromAsyncDb(sqliteDb);
    await runMigrations(executor);
    return { db: executor, sqliteDb, masterKeyHex, isSqlCipherActive: hasSqlCipher };
  } catch (err) {
    try {
      await sqliteDb.closeAsync();
    } catch {
      // Ignore secondary cleanup error
    }
    throw err;
  }
}

export async function createNewVault(): Promise<{
  session: VaultSession;
  formattedRecoveryKey: string;
}> {
  initializeCryptoProvider();
  const masterKeyHex = await generateMasterKeyHex();
  const recoveryKeyHex = await generateMasterKeyHex();
  const wrappedForRecovery = await wrapKeyWithKey(masterKeyHex, recoveryKeyHex);

  const session = await openEncryptedSqlite(masterKeyHex);

  await SecureStore.setItemAsync(SECURE_STORE_VMK_KEY, masterKeyHex, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  await SecureStore.setItemAsync(SECURE_STORE_RECOVERY_WRAPPED_KEY, wrappedForRecovery, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  await SecureStore.setItemAsync(SECURE_STORE_SETUP_COMPLETE, '1', {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });

  return {
    session,
    formattedRecoveryKey: formatRecoveryKey(recoveryKeyHex),
  };
}

export async function unlockExistingVault(pinOverride?: string): Promise<VaultSession> {
  const pinEnabled = await hasVaultPin();
  if (pinEnabled && pinOverride !== undefined) {
    const pinOk = await verifyVaultPin(pinOverride);
    if (!pinOk) {
      throw new Error('Incorrect Vault PIN');
    }
  } else {
    const ok = await authenticateUser('Unlock Memory Vault');
    if (!ok) {
      throw new Error(
        pinEnabled
          ? 'Device authentication unavailable or cancelled. Enter your Vault PIN.'
          : 'Authentication cancelled or failed'
      );
    }
  }

  const masterKeyHex = await SecureStore.getItemAsync(SECURE_STORE_VMK_KEY);
  if (!masterKeyHex) {
    throw new Error('Vault master key not found on this device. Use Recovery Key to restore.');
  }
  purgePreviewCache();
  return openEncryptedSqlite(masterKeyHex);
}

export async function unlockVaultWithRecoveryKey(recoveryKeyInput: string): Promise<VaultSession> {
  const wrapped = await SecureStore.getItemAsync(SECURE_STORE_RECOVERY_WRAPPED_KEY);
  if (!wrapped) {
    throw new Error('No recovery key metadata found on this device');
  }
  const masterKeyHex = await unwrapKeyWithKey(wrapped, recoveryKeyInput);
  const session = await openEncryptedSqlite(masterKeyHex);
  await SecureStore.setItemAsync(SECURE_STORE_VMK_KEY, masterKeyHex, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  purgePreviewCache();
  return session;
}

export async function lockVaultSession(session: VaultSession | null): Promise<void> {
  purgePreviewCache();
  try {
    await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]);
  } catch {
    // Ignore image cache clear failures in unsupported contexts
  }
  if (session) {
    try {
      await session.sqliteDb.closeAsync();
    } catch {
      // Ignore already-closed connection
    }
  }
}
