import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'text/csv',
  'application/vnd.ms-excel',
  'text/plain',
]);

export const ALLOWED_UPLOAD_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.csv']);

export function ensureStorageDirs(): { uploadsDir: string; reportsDir: string } {
  const uploadsDir = path.join(env.storageDir, 'uploads');
  const reportsDir = path.join(env.storageDir, 'reports');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(reportsDir, { recursive: true });
  return { uploadsDir, reportsDir };
}

export function validateUploadFile(originalName: string, mimeType: string, size: number): void {
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    const err = new Error(
      `Unsupported file extension "${ext}". Allowed formats: PDF, JPG, PNG, CSV.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(mimeType)) {
    const err = new Error(`Unsupported MIME type "${mimeType}".`) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }
  if (size <= 0 || size > env.maxUploadBytes) {
    const err = new Error(
      `File size must be between 1 byte and ${Math.round(env.maxUploadBytes / (1024 * 1024))} MB.`
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }
}

export function savePrivateBuffer(
  buffer: Buffer,
  originalName: string,
  subdir: 'uploads' | 'reports' = 'uploads'
): { storedFilename: string; fullPath: string } {
  const dirs = ensureStorageDirs();
  const targetDir = subdir === 'reports' ? dirs.reportsDir : dirs.uploadsDir;
  const ext = path.extname(originalName).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
  const storedFilename = `${Date.now()}-${crypto.randomUUID()}${ext}`;
  const fullPath = path.join(targetDir, storedFilename);
  fs.writeFileSync(fullPath, buffer);
  return { storedFilename, fullPath };
}

export function resolveSafeStoragePath(
  storedFilename: string,
  subdir: 'uploads' | 'reports' = 'uploads'
): string {
  const dirs = ensureStorageDirs();
  const baseDir = path.resolve(subdir === 'reports' ? dirs.reportsDir : dirs.uploadsDir);
  const safeName = path.basename(storedFilename);
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) {
    throw new Error('Invalid file path');
  }
  return resolved;
}
