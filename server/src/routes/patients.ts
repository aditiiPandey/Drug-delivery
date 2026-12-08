import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import {
  assertPatientAccess,
  getAccessiblePatientFilterSql,
  requirePermission,
} from '../middleware/rbac.js';
import { recordAudit } from '../services/auditService.js';
import { getPermissionLevel } from '../services/permissionService.js';
import { calculateAgeAtDate } from '../services/referenceEngine.js';
import { recalculatePatientReferenceRanges } from '../services/resultService.js';

const router = Router();
router.use(requireAuth);

router.get('/', requirePermission('patients.view'), (req, res) => {
  const db = getDb();
  const user = req.user!;
  const filter = getAccessiblePatientFilterSql(user, 'p');
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

  const clauses = [filter.sql];
  const params: Array<string | number> = [...filter.params];

  if (q) {
    clauses.push('(lower(p.full_name) LIKE ? OR lower(p.patient_code) LIKE ? OR lower(p.contact) LIKE ?)');
    const like = `%${q.toLowerCase()}%`;
    params.push(like, like, like);
  }
  if (status === 'active' || status === 'inactive' || status === 'archived') {
    clauses.push('p.status = ?');
    params.push(status);
  } else if (status === '') {
    // By default show active & inactive, or include archived if explicitly filtered
  }

  const rows = db
    .prepare(
      `SELECT p.*,
              (SELECT MAX(r.collection_date) FROM test_results r WHERE r.patient_id = p.id AND r.is_current = 1) as last_visit,
              (SELECT COUNT(*) FROM test_results r WHERE r.patient_id = p.id AND r.is_current = 1 AND r.verification_status NOT IN ('rejected', 'superseded')) as total_investigations,
              (SELECT COUNT(*) FROM test_results r WHERE r.patient_id = p.id AND r.is_current = 1 AND r.verification_status = 'verified' AND r.result_status IN ('below_range', 'above_range', 'critical_low', 'critical_high')) as abnormal_count
       FROM patients p
       WHERE ${clauses.join(' AND ')}
       ORDER BY p.is_demo ASC, p.id DESC`
    )
    .all(...params) as Array<Record<string, unknown> & { date_of_birth: string }>;

  const today = new Date().toISOString().slice(0, 10);
  const enriched = rows.map((r) => ({
    ...r,
    age_years: Math.floor(calculateAgeAtDate(r.date_of_birth, today)),
  }));

  res.json({ data: enriched });
});

const patientCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sex: z.enum(['M', 'F', 'O']),
  bloodGroup: z.string().trim().max(10).optional().nullable(),
  contact: z.string().trim().min(5).max(40),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  address: z.string().trim().max(300).optional().nullable(),
  emergencyContact: z.string().trim().max(150).optional().nullable(),
});

router.post('/', requirePermission('patients.create'), (req, res, next) => {
  try {
    const input = patientCreateSchema.parse(req.body);
    const db = getDb();
    const actor = req.user!;

    const created = withTransaction(db, () => {
      const year = new Date().getUTCFullYear();
      const countRow = db.prepare('SELECT COUNT(*) as cnt FROM patients').get() as { cnt: number };
      const seq = String((countRow?.cnt ?? 0) + 1).padStart(4, '0');
      const patientCode = `PAT-${year}-${seq}-${crypto.randomInt(10, 99)}`;

      const resInsert = db
        .prepare(
          `INSERT INTO patients (
            patient_code, full_name, date_of_birth, sex, blood_group,
            contact, email, address, emergency_contact, status, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0)`
        )
        .run(
          patientCode,
          input.fullName,
          input.dateOfBirth,
          input.sex,
          input.bloodGroup || null,
          input.contact,
          input.email || null,
          input.address || null,
          input.emergencyContact || null
        );
      const patientId = Number(resInsert.lastInsertRowid);

      if (actor.role === 'doctor') {
        db.prepare(
          `INSERT INTO doctor_patient_assignments (doctor_id, patient_id, access_status, notes)
           VALUES (?, ?, 'active', 'Assigned on patient creation')`
        ).run(actor.id, patientId);
      }

      recordAudit(db, {
        userId: actor.id,
        userRole: actor.role,
        action: 'PATIENT_CREATED',
        entityType: 'patient',
        entityId: patientId,
        newValue: { patientCode, fullName: input.fullName, sex: input.sex },
        sessionId: actor.sessionId ?? null,
        ipAddress: req.ip ?? null,
      });

      return db.prepare('SELECT * FROM patients WHERE id = ?').get(patientId);
    });

    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

router.get('/:patientId', requirePermission('patients.view'), (req, res) => {
  const patientId = Number(req.params.patientId);
  if (!assertPatientAccess(req, res, patientId)) return;

  const db = getDb();
  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(patientId) as Record<
    string,
    unknown
  > & { date_of_birth: string };

  const today = new Date().toISOString().slice(0, 10);
  const ageYears = Math.floor(calculateAgeAtDate(patient.date_of_birth, today));

  const medicalHistory = db
    .prepare(
      `SELECT mh.*, u.name as recorded_by_name
       FROM medical_history mh
       LEFT JOIN users u ON u.id = mh.recorded_by
       WHERE mh.patient_id = ?
       ORDER BY mh.recorded_at DESC, mh.id DESC`
    )
    .all(patientId);

  const recentResults = db
    .prepare(
      `SELECT r.*, t.test_name, t.test_code, t.method, c.name as category_name,
              rr.lower_limit, rr.upper_limit, rr.critical_low, rr.critical_high,
              ue.name as entered_by_name, uv.name as verified_by_name
       FROM test_results r
       JOIN diagnostic_tests t ON t.id = r.test_id
       JOIN diagnostic_categories c ON c.id = t.category_id
       LEFT JOIN reference_ranges rr ON rr.id = r.reference_range_id
       LEFT JOIN users ue ON ue.id = r.entered_by
       LEFT JOIN users uv ON uv.id = r.verified_by
       WHERE r.patient_id = ? AND r.is_current = 1 AND r.verification_status NOT IN ('rejected', 'superseded')
       ORDER BY r.collection_date DESC, r.id DESC`
    )
    .all(patientId);

  const reports = db
    .prepare(
      `SELECT rep.*, c.name as category_name, l.name as laboratory_name
       FROM reports rep
       LEFT JOIN diagnostic_categories c ON c.id = rep.category_id
       JOIN laboratories l ON l.id = rep.laboratory_id
       WHERE rep.patient_id = ?
       ORDER BY rep.collection_date DESC, rep.id DESC`
    )
    .all(patientId);

  const uploadedDocuments = db
    .prepare(
      `SELECT fa.id, fa.original_filename, fa.mime_type, fa.file_size, fa.review_status, fa.created_at,
              u.name as uploaded_by_name
       FROM file_attachments fa
       LEFT JOIN users u ON u.id = fa.uploaded_by
       WHERE fa.patient_id = ?
       ORDER BY fa.created_at DESC`
    )
    .all(patientId);

  const orders = db
    .prepare(
      `SELECT o.*, l.name as laboratory_name, c.name as category_name
       FROM test_orders o
       JOIN laboratories l ON l.id = o.laboratory_id
       LEFT JOIN diagnostic_categories c ON c.id = o.category_id
       WHERE o.patient_id = ?
       ORDER BY o.order_date DESC, o.id DESC`
    )
    .all(patientId);

  const lastVisitRow = db
    .prepare(
      `SELECT MAX(collection_date) as last_visit, COUNT(*) as total_investigations
       FROM test_results
       WHERE patient_id = ? AND is_current = 1 AND verification_status NOT IN ('rejected', 'superseded')`
    )
    .get(patientId) as { last_visit: string | null; total_investigations: number };

  const assignedDoctors = db
    .prepare(
      `SELECT u.id, u.name, u.email, dpa.assigned_at
       FROM doctor_patient_assignments dpa
       JOIN users u ON u.id = dpa.doctor_id
       WHERE dpa.patient_id = ? AND dpa.access_status = 'active'`
    )
    .all(patientId);

  const availableDoctors =
    req.user!.role === 'admin'
      ? db.prepare(`SELECT id, name, email FROM users WHERE role = 'doctor' AND status = 'active'`).all()
      : [];

  const auditHistory = db
    .prepare(
      `SELECT a.id, a.action, a.user_role, a.previous_value, a.new_value, a.timestamp, u.name as actor_name
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.entity_type = 'patient' AND a.entity_id = ?
       ORDER BY a.id DESC
       LIMIT 30`
    )
    .all(String(patientId));

  res.json({
    data: {
      patient: {
        ...patient,
        age_years: ageYears,
        last_visit: lastVisitRow?.last_visit ?? null,
        total_investigations: lastVisitRow?.total_investigations ?? 0,
      },
      assignedDoctors,
      availableDoctors,
      medicalHistory,
      recentResults,
      orders,
      uploadedDocuments,
      reports,
      auditHistory,
    },
  });
});

const patientUpdateSchema = z.object({
  patientCode: z.string().optional(), // Checked & rejected if attempted to alter
  fullName: z.string().trim().min(2).max(120).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sex: z.enum(['M', 'F', 'O']).optional(),
  bloodGroup: z.string().trim().max(10).optional().nullable(),
  contact: z.string().trim().min(5).max(40).optional(),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  address: z.string().trim().max(300).optional().nullable(),
  emergencyContact: z.string().trim().max(150).optional().nullable(),
  status: z.enum(['active', 'inactive', 'archived']).optional(),
  assignedDoctorId: z.number().int().positive().optional().nullable(),
});

router.patch('/:patientId', requirePermission('patients.edit_personal'), (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    if (!assertPatientAccess(req, res, patientId)) return;

    const actor = req.user!;
    const input = patientUpdateSchema.parse(req.body);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM patients WHERE id = ?').get(patientId) as Record<
      string,
      unknown
    > & {
      patient_code: string;
      date_of_birth: string;
      sex: string;
    };

    // Rule 1: Patient ID must remain unique and cannot be casually altered
    if (input.patientCode !== undefined && input.patientCode !== existing.patient_code) {
      res.status(400).json({
        error: {
          code: 'IMMUTABLE_PATIENT_ID',
          message: 'Patient ID (patient_code) is immutable and cannot be modified.',
        },
      });
      return;
    }

    const editLevel = getPermissionLevel(db, actor.role, 'patients.edit_personal');

    // Enforce granular role editing boundaries
    if (editLevel === 'own_only') {
      if (
        input.fullName !== undefined ||
        input.dateOfBirth !== undefined ||
        input.sex !== undefined ||
        input.bloodGroup !== undefined ||
        input.status !== undefined ||
        input.assignedDoctorId !== undefined
      ) {
        res.status(403).json({
          error: {
            code: 'FORBIDDEN',
            message: 'Patients may only update permitted contact details (phone, email, address, emergency contact).',
          },
        });
        return;
      }
    } else if (editLevel === 'limited') {
      if (
        input.dateOfBirth !== undefined && input.dateOfBirth !== existing.date_of_birth ||
        input.sex !== undefined && input.sex !== existing.sex ||
        input.assignedDoctorId !== undefined
      ) {
        res.status(403).json({
          error: {
            code: 'FORBIDDEN',
            message: 'Core demographic identity (DOB, Sex) and doctor assignment updates require Administrator authorization.',
          },
        });
        return;
      }
    }

    const updated = withTransaction(db, () => {
      db.prepare(
        `UPDATE patients
         SET full_name = COALESCE(?, full_name),
             date_of_birth = COALESCE(?, date_of_birth),
             sex = COALESCE(?, sex),
             blood_group = COALESCE(?, blood_group),
             contact = COALESCE(?, contact),
             email = COALESCE(?, email),
             address = COALESCE(?, address),
             emergency_contact = COALESCE(?, emergency_contact),
             status = COALESCE(?, status),
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        input.fullName ?? null,
        input.dateOfBirth ?? null,
        input.sex ?? null,
        input.bloodGroup === undefined ? null : input.bloodGroup,
        input.contact ?? null,
        input.email === undefined ? null : input.email || null,
        input.address === undefined ? null : input.address,
        input.emergencyContact === undefined ? null : input.emergencyContact,
        input.status ?? null,
        patientId
      );

      if (actor.role === 'admin' && input.assignedDoctorId !== undefined && input.assignedDoctorId !== null) {
        db.prepare(
          `INSERT INTO doctor_patient_assignments (doctor_id, patient_id, access_status, notes)
           VALUES (?, ?, 'active', 'Assigned via Patient Edit')
           ON CONFLICT(doctor_id, patient_id) DO UPDATE SET access_status = 'active'`
        ).run(input.assignedDoctorId, patientId);
      }

      // Rule 2: Changes to DOB or Sex trigger reference-range recalculation without altering measured values
      let recalculatedCount = 0;
      const dobChanged = input.dateOfBirth !== undefined && input.dateOfBirth !== existing.date_of_birth;
      const sexChanged = input.sex !== undefined && input.sex !== existing.sex;
      if (dobChanged || sexChanged) {
        recalculatedCount = recalculatePatientReferenceRanges(db, {
          patientId,
          actor,
          reason: `Demographic update (${dobChanged ? 'DOB' : ''}${dobChanged && sexChanged ? ' & ' : ''}${sexChanged ? 'Sex' : ''})`,
          ipAddress: req.ip ?? null,
        });
      }

      const after = db.prepare('SELECT * FROM patients WHERE id = ?').get(patientId);
      recordAudit(db, {
        userId: actor.id,
        userRole: actor.role,
        action: 'PATIENT_UPDATED',
        entityType: 'patient',
        entityId: patientId,
        previousValue: existing,
        newValue: { patient: after, recalculatedResults: recalculatedCount },
        sessionId: actor.sessionId ?? null,
        ipAddress: req.ip ?? null,
      });
      return after;
    });

    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/:patientId/archive', requirePermission('patients.archive'), (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    if (!assertPatientAccess(req, res, patientId)) return;

    const { confirmed, reason } = z
      .object({
        confirmed: z.literal(true),
        reason: z.string().trim().min(3).max(240).optional(),
      })
      .parse(req.body);

    if (!confirmed) {
      res.status(400).json({ error: { code: 'CONFIRMATION_REQUIRED', message: 'Explicit confirmation required to archive.' } });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT id, status, patient_code FROM patients WHERE id = ?').get(patientId);

    withTransaction(db, () => {
      db.prepare(`UPDATE patients SET status = 'archived', updated_at = datetime('now') WHERE id = ?`).run(
        patientId
      );
      recordAudit(db, {
        userId: req.user!.id,
        userRole: req.user!.role,
        action: 'PATIENT_ARCHIVED',
        entityType: 'patient',
        entityId: patientId,
        previousValue: existing,
        newValue: { status: 'archived', reason: reason ?? 'Archived inactive record' },
        sessionId: req.user!.sessionId ?? null,
        ipAddress: req.ip ?? null,
      });
    });

    res.json({ data: db.prepare('SELECT * FROM patients WHERE id = ?').get(patientId) });
  } catch (err) {
    next(err);
  }
});

export default router;
