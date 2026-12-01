/**
 * Database driver abstraction matching expo-sqlite's async API.
 * Allows running the exact same migrations and repositories in-app (expo-sqlite + SQLCipher)
 * and in Node.js automated test suites (node:sqlite).
 */

export type SqlParam = string | number | null | Uint8Array;

export interface SqlRunResult {
  changes: number;
  lastInsertRowId: number | bigint;
}

export interface SqlExecutor {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: SqlParam[]): Promise<SqlRunResult>;
  getFirstAsync<T>(source: string, ...params: SqlParam[]): Promise<T | null>;
  getAllAsync<T>(source: string, ...params: SqlParam[]): Promise<T[]>;
  withTransactionAsync<T>(task: () => Promise<T>): Promise<T>;
}

/**
 * Wraps an expo-sqlite SQLiteDatabase instance without importing expo-sqlite directly
 * in pure DB modules (enabling Node unit tests).
 * Serializes top-level transactions to prevent concurrent `BEGIN` / `ROLLBACK` collisions.
 */
export function createExecutorFromAsyncDb(db: {
  execAsync(source: string): Promise<void>;
  runAsync(
    source: string,
    ...params: unknown[]
  ): Promise<{ changes: number; lastInsertRowId: number }>;
  getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}): SqlExecutor {
  let txQueue: Promise<void> = Promise.resolve();

  const enqueueTransaction = async <T>(fn: () => Promise<T>): Promise<T> => {
    const prev = txQueue;
    let release!: () => void;
    txQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  };

  return {
    execAsync: (source) => db.execAsync(source),
    runAsync: (source, ...params) => db.runAsync(source, ...params),
    getFirstAsync: <T>(source: string, ...params: SqlParam[]) =>
      db.getFirstAsync<T>(source, ...params),
    getAllAsync: <T>(source: string, ...params: SqlParam[]) =>
      db.getAllAsync<T>(source, ...params),
    withTransactionAsync: <T>(task: () => Promise<T>): Promise<T> =>
      enqueueTransaction(async () => {
        let result!: T;
        await db.withTransactionAsync(async () => {
          result = await task();
        });
        return result;
      }),
  };
}
