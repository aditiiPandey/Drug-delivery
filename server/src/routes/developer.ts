import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { requireDeveloperMfa } from '../middleware/rbac.js';
import { recordAudit, verifyAuditChain } from '../services/auditService.js';
import { encryptSecretValue } from '../services/mfaService.js';

const router = Router();
router.use(requireAuth, requireDeveloperMfa);

router.get('/overview', (_req, res) => {
  const db = getDb();
  const chainStatus = verifyAuditChain(db);

  const counts = {
    users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
    patients: (db.prepare('SELECT COUNT(*) as c FROM patients').get() as { c: number }).c,
    testResults: (db.prepare('SELECT COUNT(*) as c FROM test_results').get() as { c: number }).c,
    reports: (db.prepare('SELECT COUNT(*) as c FROM reports').get() as { c: number }).c,
    activeSessions: (
      db
        .prepare(`SELECT COUNT(*) as c FROM sessions WHERE revoked_at IS NULL AND expires_at > datetime('now')`)
        .get() as { c: number }
    ).c,
    auditEvents: chainStatus.totalChecked,
  };

  let dependencies: Record<string, string> = {};
  try {
    const pkgRaw = fs.readFileSync(path.join(env.projectRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as { dependencies?: Record<string, string> };
    dependencies = pkg.dependencies ?? {};
  } catch {
    dependencies = {};
  }

  const activeGrants = db
    .prepare(
      `SELECT g.id, g.patient_id, g.reason, g.expires_at, g.status, p.patient_code, ua.name as approved_by_name
       FROM developer_patient_access_grants g
       JOIN patients p ON p.id = g.patient_id
       JOIN users ua ON ua.id = g.approved_by
       ORDER BY g.id DESC LIMIT 20`
    )
    .all();

  res.json({
    data: {
      systemHealth: {
        status: 'healthy',
        nodeVersion: process.version,
        environment: env.nodeEnv,
        databaseEngine: 'SQLite (WAL + Foreign Keys)',
        uptimeSeconds: Math.floor(process.uptime()),
      },
      auditIntegrity: chainStatus,
      counts,
      dependencies,
      activeGrants,
      environmentSummary: {
        port: env.port,
        sessionTtlHours: env.sessionTtlHours,
        maxUploadMb: Math.round(env.maxUploadBytes / (1024 * 1024)),
        corsOrigin: env.corsOrigin,
        // Secrets and DB paths intentionally omitted or masked
        sessionSecretConfigured: env.sessionSecret !== 'dev-only-diagnostic-secret-change-in-prod',
      },
    },
  });
});

router.get('/policies', (_req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM security_policies ORDER BY policy_key ASC').all();
  res.json({ data: rows });
});

router.patch('/policies/:policyKey', (req, res, next) => {
  try {
    const policyKey = req.params.policyKey;
    const { policyValue } = z.object({ policyValue: z.string().trim().min(1).max(120) }).parse(req.body);
    const db = getDb();
    const before = db
      .prepare('SELECT * FROM security_policies WHERE policy_key = ?')
      .get(policyKey);
    if (!before) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Security policy not found.' } });
      return;
    }

    db.prepare(
      `UPDATE security_policies
       SET policy_value = ?, updated_by = ?, updated_at = datetime('now')
       WHERE policy_key = ?`
    ).run(policyValue, req.user!.id, policyKey);

    const after = db
      .prepare('SELECT * FROM security_policies WHERE policy_key = ?')
      .get(policyKey);
    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'SECURITY_POLICY_UPDATED',
      entityType: 'security_policy',
      entityId: policyKey,
      previousValue: before,
      newValue: after,
      sessionId: req.user!.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });
    res.json({ data: after });
  } catch (err) {
    next(err);
  }
});

router.get('/permissions', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM role_permissions ORDER BY role ASC, permission_key ASC')
    .all();
  res.json({ data: rows });
});

router.patch('/permissions', (req, res, next) => {
  try {
    const input = z
      .object({
        role: z.enum(['admin', 'doctor', 'lab_professional', 'patient', 'developer']),
        permissionKey: z.string().trim().min(3).max(80),
        accessLevel: z.enum([
          'allow',
          'deny',
          'assigned_only',
          'scoped',
          'own_only',
          'limited',
          'lab_notes_only',
          'unverified_only',
        ]),
      })
      .parse(req.body);

    const db = getDb();
    const before = db
      .prepare('SELECT * FROM role_permissions WHERE role = ? AND permission_key = ?')
      .get(input.role, input.permissionKey);

    db.prepare(
      `UPDATE role_permissions
       SET access_level = ?, updated_by = ?, updated_at = datetime('now')
       WHERE role = ? AND permission_key = ?`
    ).run(input.accessLevel, req.user!.id, input.role, input.permissionKey);

    const after = db
      .prepare('SELECT * FROM role_permissions WHERE role = ? AND permission_key = ?')
      .get(input.role, input.permissionKey);

    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'ROLE_PERMISSION_UPDATED',
      entityType: 'role_permission',
      entityId: `${input.role}:${input.permissionKey}`,
      previousValue: before,
      newValue: after,
      sessionId: req.user!.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });

    res.json({ data: after });
  } catch (err) {
    next(err);
  }
});

// Masked secret metadata ONLY — plaintext secrets are NEVER returned to the client
router.get('/secrets', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT secret_key, masked_preview, category, description, updated_at
       FROM developer_secrets ORDER BY secret_key ASC`
    )
    .all();
  res.json({ data: rows });
});

router.post('/secrets', (req, res, next) => {
  try {
    const input = z
      .object({
        secretKey: z
          .string()
          .trim()
          .min(3)
          .max(64)
          .regex(/^[A-Z0-9_]+$/),
        secretValue: z.string().min(8).max(512),
        category: z.string().trim().min(2).max(40).default('integration'),
        description: z.string().trim().max(240).optional(),
      })
      .parse(req.body);

    const { encrypted, maskedPreview } = encryptSecretValue(input.secretValue);
    const db = getDb();
    db.prepare(
      `INSERT INTO developer_secrets (secret_key, encrypted_value, masked_preview, category, description, updated_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(secret_key) DO UPDATE SET
         encrypted_value = excluded.encrypted_value,
         masked_preview = excluded.masked_preview,
         category = excluded.category,
         description = COALESCE(excluded.description, developer_secrets.description),
         updated_by = excluded.updated_by,
         updated_at = datetime('now')`
    ).run(
      input.secretKey,
      encrypted,
      maskedPreview,
      input.category,
      input.description ?? null,
      req.user!.id
    );

    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'DEVELOPER_SECRET_ROTATED',
      entityType: 'developer_secret',
      entityId: input.secretKey,
      newValue: { maskedPreview, category: input.category },
      sessionId: req.user!.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });

    res.status(201).json({
      data: { secret_key: input.secretKey, masked_preview: maskedPreview, category: input.category },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/sessions', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT s.id, s.user_id, s.ip_address, s.user_agent, s.mfa_verified, s.expires_at, s.revoked_at, s.created_at,
              u.name, u.email, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       ORDER BY s.id DESC
       LIMIT 50`
    )
    .all();
  res.json({ data: rows });
});

router.post('/sessions/:sessionId/revoke', (req, res) => {
  const sessionId = Number(req.params.sessionId);
  const db = getDb();
  db.prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE id = ?`).run(sessionId);
  recordAudit(db, {
    userId: req.user!.id,
    userRole: req.user!.role,
    action: 'SESSION_REVOKED_BY_DEVELOPER',
    entityType: 'session',
    entityId: sessionId,
    sessionId: req.user!.sessionId ?? null,
    ipAddress: req.ip ?? null,
  });
  res.json({ data: { revoked: true } });
});

router.get('/incidents', (req, res) => {
  const db = getDb();
  const limit = Math.min(200, Number(req.query.limit ?? 80));
  const rows = db
    .prepare(
      `SELECT a.*, u.name as user_name, u.email as user_email
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.action IN (
         'LOGIN_FAILED', 'MFA_VERIFICATION_FAILED', 'PRIVILEGED_ACCESS_DENIED',
         'DEVELOPER_ACCESS_DENIED', 'DEVELOPER_MFA_REQUIRED', 'PERMISSION_DENIED',
         'PATIENT_ACCESS_DENIED', 'PRIVILEGE_ESCALATION_BLOCKED',
         'SECURITY_POLICY_UPDATED', 'ROLE_PERMISSION_UPDATED', 'DEVELOPER_SECRET_ROTATED',
         'SESSION_REVOKED_BY_DEVELOPER', 'BREAK_GLASS_ACCESS_GRANTED',
         'BREAK_GLASS_ACCESS_REVOKED', 'BREAK_GLASS_PATIENT_VIEWED', 'DATABASE_BACKUP_CREATED'
       )
       ORDER BY a.id DESC
       LIMIT ?`
    )
    .all(limit);
  res.json({ data: rows });
});

router.post('/backup', (req, res) => {
  const db = getDb();
  const backupsDir = path.join(env.storageDir, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupName = `dhms-backup-${stamp}.db`;
  const targetPath = path.join(backupsDir, backupName);

  if (env.databasePath !== ':memory:' && fs.existsSync(env.databasePath)) {
    db.exec(`VACUUM INTO '${targetPath.replace(/'/g, "''")}'`);
  } else {
    fs.writeFileSync(targetPath, 'IN_MEMORY_TEST_SNAPSHOT');
  }

  recordAudit(db, {
    userId: req.user!.id,
    userRole: req.user!.role,
    action: 'DATABASE_BACKUP_CREATED',
    entityType: 'database',
    entityId: backupName,
    sessionId: req.user!.sessionId ?? null,
    ipAddress: req.ip ?? null,
  });

  res.status(201).json({ data: { backupName, createdAt: new Date().toISOString() } });
});

export default router;
