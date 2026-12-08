import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/app.js';
import { setDbForTesting } from '../src/db/connection.js';
import { seedDatabase } from '../src/db/seed.js';

export function setupTestApp() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  seedDatabase(db, { force: true });
  setDbForTesting(db);

  const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'dhms-test-'));
  process.env.STORAGE_DIR = tmpStorage;

  const app = createApp();
  return { app, db };
}
