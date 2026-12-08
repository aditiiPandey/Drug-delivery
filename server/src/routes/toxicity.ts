import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { assertPatientAccess, requireRoles } from '../middleware/rbac.js';
import { getToxicityAnalysis } from '../services/analyticsService.js';
import { recordAudit } from '../services/auditService.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const db = getDb();
  const patientId =
    req.user!.role === 'patient' ? req.user!.patientId! : Number(req.query.patientId);

  if (!patientId || !assertPatientAccess(req, res, patientId)) return;

  const analysis = getToxicityAnalysis(db, patientId);
  res.json({ data: analysis });
});

router.post('/assessments', requireRoles('doctor', 'admin'), (req, res, next) => {
  try {
    const schema = z.object({
      patientId: z.number().int().positive(),
      category: z.enum(['liver', 'kidney', 'blood', 'cardiac', 'neurological', 'other']),
      assessmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      reviewStatus: z.enum(['pending_review', 'reviewed', 'monitoring', 'escalated']),
      clinicalNotes: z.string().trim().min(3).max(1500),
      relatedResultIds: z.array(z.number().int().positive()).optional(),
    });
    const input = schema.parse(req.body);
    if (!assertPatientAccess(req, res, input.patientId)) return;

    const db = getDb();
    const dateStr = input.assessmentDate ?? new Date().toISOString().slice(0, 10);
    const patient = db.prepare('SELECT is_demo FROM patients WHERE id = ?').get(input.patientId) as {
      is_demo: number;
    };

    const ins = db
      .prepare(
        `INSERT INTO toxicity_assessments (
          patient_id, category, assessment_date, related_result_ids,
          review_status, clinical_notes, reviewed_by, reviewed_at, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)`
      )
      .run(
        input.patientId,
        input.category,
        dateStr,
        JSON.stringify(input.relatedResultIds ?? []),
        input.reviewStatus,
        input.clinicalNotes,
        req.user!.id,
        patient.is_demo
      );

    const created = db
      .prepare(
        `SELECT ta.*, u.name as reviewer_name
         FROM toxicity_assessments ta
         LEFT JOIN users u ON u.id = ta.reviewed_by
         WHERE ta.id = ?`
      )
      .get(Number(ins.lastInsertRowid));

    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'TOXICITY_REVIEW_RECORDED',
      entityType: 'toxicity_assessment',
      entityId: Number(ins.lastInsertRowid),
      newValue: input,
      ipAddress: req.ip ?? null,
    });

    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

export default router;
