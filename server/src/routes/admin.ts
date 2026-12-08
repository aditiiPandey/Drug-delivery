import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles } from '../middleware/rbac.js';
import { hashPassword } from '../services/authService.js';
import { recordAudit } from '../services/auditService.js';

const router = Router();
router.use(requireAuth);

router.get('/laboratories', (_req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM laboratories ORDER BY id ASC').all();
  res.json({ data: rows });
});

router.post('/laboratories', requireRoles('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      code: z.string().trim().min(2).max(20).transform((s) => s.toUpperCase()),
      name: z.string().trim().min(2).max(160),
      address: z.string().trim().min(4).max(300),
      contact: z.string().trim().min(4).max(160),
      accreditation: z.string().trim().max(120).optional().nullable(),
      headerNote: z.string().trim().max(240).optional().nullable(),
      footerDisclaimer: z.string().trim().min(5).max(500),
    });
    const input = schema.parse(req.body);
    const db = getDb();
    const ins = db
      .prepare(
        `INSERT INTO laboratories (code, name, address, contact, accreditation, header_note, footer_disclaimer, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        input.code,
        input.name,
        input.address,
        input.contact,
        input.accreditation ?? null,
        input.headerNote ?? null,
        input.footerDisclaimer
      );
    const created = db
      .prepare('SELECT * FROM laboratories WHERE id = ?')
      .get(Number(ins.lastInsertRowid));
    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'LABORATORY_CREATED',
      entityType: 'laboratory',
      entityId: Number(ins.lastInsertRowid),
      newValue: input,
      sessionId: req.user!.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });
    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

router.patch('/laboratories/:labId', requireRoles('admin'), (req, res, next) => {
  try {
    const labId = Number(req.params.labId);
    const schema = z.object({
      name: z.string().trim().min(2).max(160).optional(),
      address: z.string().trim().min(4).max(300).optional(),
      contact: z.string().trim().min(4).max(160).optional(),
      accreditation: z.string().trim().max(120).optional().nullable(),
      headerNote: z.string().trim().max(240).optional().nullable(),
      footerDisclaimer: z.string().trim().min(5).max(500).optional(),
      isActive: z.boolean().optional(),
    });
    const input = schema.parse(req.body);
    const db = getDb();
    const before = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(labId);
    if (!before) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Laboratory not found.' } });
      return;
    }

    db.prepare(
      `UPDATE laboratories
       SET name = COALESCE(?, name),
           address = COALESCE(?, address),
           contact = COALESCE(?, contact),
           accreditation = COALESCE(?, accreditation),
           header_note = COALESCE(?, header_note),
           footer_disclaimer = COALESCE(?, footer_disclaimer),
           is_active = COALESCE(?, is_active)
       WHERE id = ?`
    ).run(
      input.name ?? null,
      input.address ?? null,
      input.contact ?? null,
      input.accreditation === undefined ? null : input.accreditation,
      input.headerNote === undefined ? null : input.headerNote,
      input.footerDisclaimer ?? null,
      input.isActive === undefined ? null : input.isActive ? 1 : 0,
      labId
    );

    const after = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(labId);
    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'LABORATORY_UPDATED',
      entityType: 'laboratory',
      entityId: labId,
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

// Admin-only routes below (strictly separated from developer accounts & developer secrets)
router.get('/users', requireRoles('admin'), (_req, res) => {
  const db = getDb();
  const users = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.phone, u.role, u.laboratory_id, u.status, u.created_at,
              l.name as laboratory_name
       FROM users u
       LEFT JOIN laboratories l ON l.id = u.laboratory_id
       WHERE u.role != 'developer'
       ORDER BY u.id ASC`
    )
    .all();
  res.json({ data: users });
});

router.post('/users', requireRoles('admin'), (req, res, next) => {
  try {
    // Explicitly reject any attempt to create a developer account via Admin UI/API
    if (req.body?.role === 'developer') {
      const db = getDb();
      recordAudit(db, {
        userId: req.user!.id,
        userRole: req.user!.role,
        action: 'PRIVILEGE_ESCALATION_BLOCKED',
        entityType: 'user',
        entityId: 'new_developer_attempt',
        newValue: { email: req.body?.email },
        sessionId: req.user!.sessionId ?? null,
        ipAddress: req.ip ?? null,
      });
      res.status(403).json({
        error: {
          code: 'DEVELOPER_PROVISIONING_FORBIDDEN',
          message: 'Developer accounts can only be provisioned via secure deployment administration.',
        },
      });
      return;
    }

    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      phone: z.string().trim().max(30).optional().nullable(),
      password: z.string().min(8).max(128),
      role: z.enum(['admin', 'doctor', 'lab_professional', 'patient']),
      laboratoryId: z.number().int().positive().optional().nullable(),
    });
    const input = schema.parse(req.body);
    const db = getDb();
    const ins = db
      .prepare(
        `INSERT INTO users (name, email, phone, password_hash, role, laboratory_id, status)
         VALUES (?, ?, ?, ?, ?, ?, 'active')`
      )
      .run(
        input.name,
        input.email.toLowerCase(),
        input.phone ?? null,
        hashPassword(input.password),
        input.role,
        input.laboratoryId ?? null
      );
    const created = db
      .prepare('SELECT id, name, email, phone, role, laboratory_id, status, created_at FROM users WHERE id = ?')
      .get(Number(ins.lastInsertRowid));
    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: Number(ins.lastInsertRowid),
      newValue: { email: input.email, role: input.role },
      sessionId: req.user!.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });
    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:userId', requireRoles('admin'), (req, res, next) => {
  try {
    const userId = Number(req.params.userId);
    const db = getDb();
    const before = db
      .prepare('SELECT id, role, status, laboratory_id FROM users WHERE id = ?')
      .get(userId) as { id: number; role: string; status: string; laboratory_id: number | null } | undefined;
    if (!before) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found.' } });
      return;
    }

    if (before.role === 'developer' || req.body?.role === 'developer') {
      recordAudit(db, {
        userId: req.user!.id,
        userRole: req.user!.role,
        action: 'PRIVILEGE_ESCALATION_BLOCKED',
        entityType: 'user',
        entityId: userId,
        previousValue: before,
        newValue: { attemptedRole: req.body?.role },
        sessionId: req.user!.sessionId ?? null,
        ipAddress: req.ip ?? null,
      });
      res.status(403).json({
        error: {
          code: 'DEVELOPER_PROVISIONING_FORBIDDEN',
          message: 'Administrators cannot promote accounts to developer or alter developer accounts.',
        },
      });
      return;
    }

    const schema = z.object({
      role: z.enum(['admin', 'doctor', 'lab_professional', 'patient']).optional(),
      status: z.enum(['active', 'suspended', 'pending']).optional(),
      laboratoryId: z.number().int().positive().optional().nullable(),
    });
    const input = schema.parse(req.body);

    db.prepare(
      `UPDATE users
       SET role = COALESCE(?, role),
           status = COALESCE(?, status),
           laboratory_id = CASE WHEN ? THEN ? ELSE laboratory_id END
       WHERE id = ?`
    ).run(
      input.role ?? null,
      input.status ?? null,
      input.laboratoryId !== undefined ? 1 : 0,
      input.laboratoryId ?? null,
      userId
    );

    const after = db
      .prepare('SELECT id, name, email, phone, role, laboratory_id, status, created_at FROM users WHERE id = ?')
      .get(userId);
    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'USER_UPDATED',
      entityType: 'user',
      entityId: userId,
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

router.get('/assignments', requireRoles('admin'), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT dpa.*, u.name as doctor_name, u.email as doctor_email,
              p.full_name as patient_name, p.patient_code
       FROM doctor_patient_assignments dpa
       JOIN users u ON u.id = dpa.doctor_id
       JOIN patients p ON p.id = dpa.patient_id
       ORDER BY dpa.assigned_at DESC`
    )
    .all();
  res.json({ data: rows });
});

router.post('/assignments', requireRoles('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      doctorId: z.number().int().positive(),
      patientId: z.number().int().positive(),
      notes: z.string().trim().max(240).optional(),
    });
    const input = schema.parse(req.body);
    const db = getDb();
    db.prepare(
      `INSERT INTO doctor_patient_assignments (doctor_id, patient_id, access_status, notes)
       VALUES (?, ?, 'active', ?)
       ON CONFLICT(doctor_id, patient_id) DO UPDATE SET access_status = 'active', notes = excluded.notes`
    ).run(input.doctorId, input.patientId, input.notes ?? null);

    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'DOCTOR_ASSIGNMENT_UPDATED',
      entityType: 'doctor_patient_assignment',
      entityId: `${input.doctorId}:${input.patientId}`,
      newValue: input,
      sessionId: req.user!.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });
    res.status(201).json({ data: { assigned: true } });
  } catch (err) {
    next(err);
  }
});

router.delete('/assignments/:id', requireRoles('admin'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  db.prepare(`UPDATE doctor_patient_assignments SET access_status = 'revoked' WHERE id = ?`).run(id);
  recordAudit(db, {
    userId: req.user!.id,
    userRole: req.user!.role,
    action: 'DOCTOR_ASSIGNMENT_REVOKED',
    entityType: 'doctor_patient_assignment',
    entityId: id,
    sessionId: req.user!.sessionId ?? null,
    ipAddress: req.ip ?? null,
  });
  res.json({ data: { revoked: true } });
});

// Break-glass temporary developer patient access approval (Admin approves, time-limited, audited)
router.get('/break-glass-grants', requireRoles('admin'), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT g.*, ud.name as developer_name, ud.email as developer_email,
              p.full_name as patient_name, p.patient_code, ua.name as approved_by_name
       FROM developer_patient_access_grants g
       JOIN users ud ON ud.id = g.developer_id
       JOIN patients p ON p.id = g.patient_id
       JOIN users ua ON ua.id = g.approved_by
       ORDER BY g.id DESC`
    )
    .all();
  res.json({ data: rows });
});

router.post('/break-glass-grants', requireRoles('admin'), (req, res, next) => {
  try {
    const input = z
      .object({
        developerEmail: z.string().trim().email(),
        patientId: z.number().int().positive(),
        reason: z.string().trim().min(5).max(300),
        durationHours: z.number().min(0.5).max(24).default(2),
      })
      .parse(req.body);

    const db = getDb();
    const dev = db
      .prepare(`SELECT id, email FROM users WHERE lower(email) = ? AND role = 'developer'`)
      .get(input.developerEmail.toLowerCase()) as { id: number; email: string } | undefined;
    if (!dev) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Provisioned developer account not found.' } });
      return;
    }

    const expiresAt = new Date(Date.now() + input.durationHours * 3600 * 1000)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19);

    const ins = db
      .prepare(
        `INSERT INTO developer_patient_access_grants (developer_id, patient_id, reason, approved_by, status, expires_at)
         VALUES (?, ?, ?, ?, 'active', ?)`
      )
      .run(dev.id, input.patientId, input.reason, req.user!.id, expiresAt);

    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'BREAK_GLASS_ACCESS_GRANTED',
      entityType: 'developer_patient_access_grant',
      entityId: Number(ins.lastInsertRowid),
      newValue: { developerId: dev.id, patientId: input.patientId, expiresAt, reason: input.reason },
      approvalInfo: { approvedBy: req.user!.id, approvedByEmail: req.user!.email },
      sessionId: req.user!.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });

    res.status(201).json({
      data: db.prepare('SELECT * FROM developer_patient_access_grants WHERE id = ?').get(Number(ins.lastInsertRowid)),
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/break-glass-grants/:grantId', requireRoles('admin'), (req, res) => {
  const db = getDb();
  const grantId = Number(req.params.grantId);
  db.prepare(`UPDATE developer_patient_access_grants SET status = 'revoked' WHERE id = ?`).run(grantId);
  recordAudit(db, {
    userId: req.user!.id,
    userRole: req.user!.role,
    action: 'BREAK_GLASS_ACCESS_REVOKED',
    entityType: 'developer_patient_access_grant',
    entityId: grantId,
    sessionId: req.user!.sessionId ?? null,
    ipAddress: req.ip ?? null,
  });
  res.json({ data: { revoked: true } });
});

router.get('/audit-logs', requireRoles('admin'), (req, res) => {
  const db = getDb();
  const limit = Math.min(200, Number(req.query.limit ?? 80));
  const rows = db
    .prepare(
      `SELECT a.*, u.name as user_name, u.email as user_email
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       ORDER BY a.id DESC
       LIMIT ?`
    )
    .all(limit);
  res.json({ data: rows });
});

export default router;
