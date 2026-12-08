import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { assertPatientAccess } from '../middleware/rbac.js';
import { recordAudit } from '../services/auditService.js';
import { getPermissionLevel } from '../services/permissionService.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const db = getDb();
  const patientId =
    req.user!.role === 'patient' ? req.user!.patientId! : Number(req.query.patientId);
  if (!patientId || !assertPatientAccess(req, res, patientId)) return;

  const history = db
    .prepare(
      `SELECT mh.*, u.name as recorded_by_name, u.role as recorded_by_role
       FROM medical_history mh
       LEFT JOIN users u ON u.id = mh.recorded_by
       WHERE mh.patient_id = ?
       ORDER BY mh.recorded_at DESC, mh.id DESC`
    )
    .all(patientId);

  const investigations = db
    .prepare(
      `SELECT o.*, l.name as laboratory_name, c.name as category_name,
              COUNT(r.id) as result_count
       FROM test_orders o
       JOIN laboratories l ON l.id = o.laboratory_id
       LEFT JOIN diagnostic_categories c ON c.id = o.category_id
       LEFT JOIN test_results r ON r.order_id = o.id AND r.is_current = 1
       WHERE o.patient_id = ?
       GROUP BY o.id
       ORDER BY o.order_date DESC, o.id DESC`
    )
    .all(patientId);

  res.json({ data: { history, investigations } });
});

router.post('/', (req, res, next) => {
  try {
    const schema = z.object({
      patientId: z.number().int().positive(),
      entryType: z.enum(['condition', 'allergy', 'medication', 'visit', 'clinical_note']),
      title: z.string().trim().min(2).max(160),
      condition: z.string().trim().max(300).optional().nullable(),
      medications: z.string().trim().max(500).optional().nullable(),
      allergies: z.string().trim().max(300).optional().nullable(),
      notes: z.string().trim().max(2000).optional().nullable(),
      recordedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const input = schema.parse(req.body);
    const targetPatientId =
      req.user!.role === 'patient' ? req.user!.patientId! : input.patientId;
    if (!assertPatientAccess(req, res, targetPatientId)) return;

    const db = getDb();
    const medLevel = getPermissionLevel(db, req.user!.role, 'patients.edit_medical');
    const noteLevel = getPermissionLevel(db, req.user!.role, 'patients.add_clinical_notes');

    if (req.user!.role === 'lab_professional' && input.entryType !== 'clinical_note' && medLevel === 'deny') {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Laboratory professionals may add specimen/laboratory notes only unless authorized.',
        },
      });
      return;
    }

    if (req.user!.role === 'patient' && input.entryType === 'clinical_note' && noteLevel === 'deny') {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Patients can submit condition/allergy/medication updates, not clinician notes.',
        },
      });
      return;
    }

    if (medLevel === 'deny' && noteLevel === 'deny') {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not permitted to modify medical history.' } });
      return;
    }

    const patient = db.prepare('SELECT is_demo FROM patients WHERE id = ?').get(targetPatientId) as {
      is_demo: number;
    };
    const recordedAt = input.recordedAt ?? new Date().toISOString().slice(0, 10);

    const ins = db
      .prepare(
        `INSERT INTO medical_history (
          patient_id, entry_type, title, condition, medications, allergies, notes, recorded_by, recorded_at, version, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        targetPatientId,
        input.entryType,
        input.title,
        input.condition ?? null,
        input.medications ?? null,
        input.allergies ?? null,
        input.notes ?? null,
        req.user!.id,
        recordedAt,
        patient.is_demo
      );

    const created = db
      .prepare(
        `SELECT mh.*, u.name as recorded_by_name
         FROM medical_history mh
         LEFT JOIN users u ON u.id = mh.recorded_by
         WHERE mh.id = ?`
      )
      .get(Number(ins.lastInsertRowid));

    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'MEDICAL_HISTORY_ADDED',
      entityType: 'medical_history',
      entityId: Number(ins.lastInsertRowid),
      newValue: { patientId: targetPatientId, entryType: input.entryType, title: input.title },
      sessionId: req.user!.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });

    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

router.patch('/:entryId', (req, res, next) => {
  try {
    const entryId = Number(req.params.entryId);
    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM medical_history WHERE id = ?')
      .get(entryId) as (Record<string, unknown> & { patient_id: number; version: number }) | undefined;

    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Medical history entry not found.' } });
      return;
    }
    if (!assertPatientAccess(req, res, existing.patient_id)) return;

    const medLevel = getPermissionLevel(db, req.user!.role, 'patients.edit_medical');
    if (medLevel === 'deny') {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'You are not permitted to edit medical history entries.' },
      });
      return;
    }

    const input = z
      .object({
        title: z.string().trim().min(2).max(160).optional(),
        condition: z.string().trim().max(300).optional().nullable(),
        medications: z.string().trim().max(500).optional().nullable(),
        allergies: z.string().trim().max(300).optional().nullable(),
        notes: z.string().trim().max(2000).optional().nullable(),
      })
      .parse(req.body);

    const updated = withTransaction(db, () => {
      db.prepare(
        `UPDATE medical_history
         SET title = COALESCE(?, title),
             condition = CASE WHEN ? THEN ? ELSE condition END,
             medications = CASE WHEN ? THEN ? ELSE medications END,
             allergies = CASE WHEN ? THEN ? ELSE allergies END,
             notes = CASE WHEN ? THEN ? ELSE notes END,
             version = version + 1,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        input.title ?? null,
        input.condition !== undefined ? 1 : 0,
        input.condition ?? null,
        input.medications !== undefined ? 1 : 0,
        input.medications ?? null,
        input.allergies !== undefined ? 1 : 0,
        input.allergies ?? null,
        input.notes !== undefined ? 1 : 0,
        input.notes ?? null,
        entryId
      );

      const after = db.prepare('SELECT * FROM medical_history WHERE id = ?').get(entryId);
      recordAudit(db, {
        userId: req.user!.id,
        userRole: req.user!.role,
        action: 'MEDICAL_HISTORY_UPDATED',
        entityType: 'medical_history',
        entityId: entryId,
        previousValue: existing,
        newValue: after,
        sessionId: req.user!.sessionId ?? null,
        ipAddress: req.ip ?? null,
      });
      return after;
    });

    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
