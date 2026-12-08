import { getDb, closeDb } from './connection.js';
import { seedDatabase } from './seed.js';

const db = getDb();
seedDatabase(db);
console.log('Database schema initialized and demonstration data seeded.');
closeDb();
