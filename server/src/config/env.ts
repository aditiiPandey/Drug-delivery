import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..', '..');

export const env = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProd: process.env.NODE_ENV === 'production',
  databasePath: process.env.DATABASE_PATH
    ? path.resolve(projectRoot, process.env.DATABASE_PATH)
    : path.join(projectRoot, 'data', 'diagnostic.db'),
  storageDir: process.env.STORAGE_DIR
    ? path.resolve(projectRoot, process.env.STORAGE_DIR)
    : path.join(projectRoot, 'storage'),
  sessionSecret: process.env.SESSION_SECRET ?? 'dev-only-diagnostic-secret-change-in-prod',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS ?? 12),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB ?? 10) * 1024 * 1024,
  projectRoot,
};
