import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';

let dbInstance: DatabaseSync | null = null;
const txDepthMap = new WeakMap<DatabaseSync, number>();

export function getDb(customPath?: string): DatabaseSync {
  if (dbInstance && !customPath) {
    return dbInstance;
  }

  const targetPath = customPath ?? env.databasePath;
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function setDbForTesting(db: DatabaseSync): void {
  dbInstance = db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  const depth = txDepthMap.get(db) ?? 0;
  if (depth === 0) {
    db.exec('BEGIN IMMEDIATE;');
    txDepthMap.set(db, 1);
    try {
      const result = fn();
      db.exec('COMMIT;');
      return result;
    } catch (error) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback error if connection aborted
      }
      throw error;
    } finally {
      txDepthMap.set(db, 0);
    }
  } else {
    const spName = `sp_${depth}`;
    db.exec(`SAVEPOINT ${spName};`);
    txDepthMap.set(db, depth + 1);
    try {
      const result = fn();
      db.exec(`RELEASE SAVEPOINT ${spName};`);
      return result;
    } catch (error) {
      try {
        db.exec(`ROLLBACK TO SAVEPOINT ${spName};`);
        db.exec(`RELEASE SAVEPOINT ${spName};`);
      } catch {
        // Ignore savepoint rollback errors
      }
      throw error;
    } finally {
      txDepthMap.set(db, depth);
    }
  }
}
