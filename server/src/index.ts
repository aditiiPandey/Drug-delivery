import { env } from './config/env.js';
import { getDb } from './db/connection.js';
import { seedDatabase } from './db/seed.js';
import { ensureStorageDirs } from './services/storageService.js';
import { createApp } from './app.js';

const db = getDb();
seedDatabase(db);
ensureStorageDirs();

const app = createApp();
app.listen(env.port, () => {
  console.log(`Diagnostic Health Monitoring System API listening on http://localhost:${env.port}`);
});
