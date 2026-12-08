import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/connection.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import {
  assertPatientAccess,
  getAccessiblePatientFilterSql,
  requireRoles,
} from '../middleware/rbac.js';
import {
  correctTestResult,
  createTestResult,
  verifyOrRejectResult,
} from '../services/resultService.js';
import {
  confirmCsvImport,
  confirmExtractedUploadResults,
  extractTextCandidatesFromDocument,
  previewCsvBuffer,
  validateCsvWithMapping,
} from '../services/importService.js';
import { savePrivateBuffer, validateUploadFile } from '../services/storageService.js';
import { recordAudit } from '../services/auditService.js';

const router = Router();
router.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadBytes },
});

router.get('/', (req, res) => {
  const db = getDb();
  const user = req.user!;
  const filter = getAccessiblePatientFilterSql(user, 'p');

  const clauses = [filter.sql];
  const params: Array<string | number> = [...filter.params];

  if (!req.query.includeHistory) {
    clauses.push('r.is_current = 1');
  }
  if (req.query.patientId) {
    const pid = Number(req.query.patientId);
    if (!assertPatientAccess(req, res, pid)) return;
    clauses.push('r.patient_id = ?');
    params.push(pid);
  }
  if (req.query.categoryId) {
    clauses.push('t.category_id = ?');
    params.push(Number(req.query.categoryId));
  }
  if (req.query.verificationStatus) {
    clauses.push('r.verification_status = ?');
    params.push(String(req.query.verificationStatus));
  }
  if (req.query.resultStatus) {
    clauses.push('r.result_status = ?');
    params.push(String(req.query.resultStatus));
  }
  if (req.query.fromDate) {
    clauses.push('r.collection_date >= ?');
    params.push(String(req.query.fromDate));
  }
  if (req.query.toDate) {
    clauses.push('r.collection_date <= ?');
    params.push(String(req.query.toDate));
  }
  if (user.role === 'lab_professional' && user.laboratoryId) {
    clauses.push('o.laboratory_id = ?');
    params.push(user.laboratoryId);
  }

  const rows = db
    .prepare(
      `SELECT r.*, p.patient_code, p.full_name as patient_name, p.sex as patient_sex,
              t.test_name, t.test_code, t.category_id, c.name as category_name,
              o.order_code, o.laboratory_id, l.name as laboratory_name,
              rr.lower_limit, rr.upper_limit, rr.critical_low, rr.critical_high,
              ue.name as entered_by_name, uv.name as verified_by_name
       FROM test_results r
       JOIN patients p ON p.id = r.patient_id
       JOIN test_orders o ON o.id = r.order_id
       JOIN laboratories l ON l.id = o.laboratory_id
       JOIN diagnostic_tests t ON t.id = r.test_id
       JOIN diagnostic_categories c ON c.id = t.category_id
       LEFT JOIN reference_ranges rr ON rr.id = r.reference_range_id
       LEFT JOIN users ue ON ue.id = r.entered_by
       LEFT JOIN users uv ON uv.id = r.verified_by
       WHERE ${clauses.join(' AND ')}
       ORDER BY r.collection_date DESC, r.id DESC
       LIMIT 250`
    )
    .all(...params);

  res.json({ data: rows });
});

router.get('/:resultId', (req, res) => {
  const resultId = Number(req.params.resultId);
  const db = getDb();
  const row = db
    .prepare(
      `SELECT r.*, t.test_name, t.test_code, c.name as category_name,
              p.patient_code, p.full_name as patient_name,
              rr.lower_limit, rr.upper_limit, rr.critical_low, rr.critical_high,
              ue.name as entered_by_name, uv.name as verified_by_name
       FROM test_results r
       JOIN patients p ON p.id = r.patient_id
       JOIN diagnostic_tests t ON t.id = r.test_id
       JOIN diagnostic_categories c ON c.id = t.category_id
       LEFT JOIN reference_ranges rr ON rr.id = r.reference_range_id
       LEFT JOIN users ue ON ue.id = r.entered_by
       LEFT JOIN users uv ON uv.id = r.verified_by
       WHERE r.id = ?`
    )
    .get(resultId) as { patient_id: number; test_id: number; collection_date: string } | undefined;

  if (!row) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Result not found.' } });
    return;
  }
  if (!assertPatientAccess(req, res, row.patient_id)) return;

  const versions = db
    .prepare(
      `SELECT r.*, ue.name as entered_by_name, uv.name as verified_by_name
       FROM test_results r
       LEFT JOIN users ue ON ue.id = r.entered_by
       LEFT JOIN users uv ON uv.id = r.verified_by
       WHERE r.patient_id = ? AND r.test_id = ? AND r.collection_date = ?
       ORDER BY r.version DESC`
    )
    .all(row.patient_id, row.test_id, row.collection_date);

  const audits = db
    .prepare(
      `SELECT a.*, u.name as actor_name
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.entity_type = 'test_result' AND a.entity_id = ?
       ORDER BY a.id DESC`
    )
    .all(String(resultId));

  res.json({ data: { result: row, versions, audits } });
});

const createResultSchema = z.object({
  patientId: z.number().int().positive(),
  testId: z.number().int().positive(),
  orderId: z.number().int().positive().optional().nullable(),
  laboratoryId: z.number().int().positive().optional().nullable(),
  measuredValue: z.number().finite(),
  unit: z.string().trim().min(1),
  collectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  verifyImmediately: z.boolean().optional(),
});

router.post('/', (req, res, next) => {
  try {
    const input = createResultSchema.parse(req.body);
    if (!assertPatientAccess(req, res, input.patientId)) return;

    const actor = req.user!;
    if (actor.role === 'doctor') {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Clinical reviewers cannot directly enter laboratory measurements.',
        },
      });
      return;
    }

    const db = getDb();
    const created = createTestResult(db, {
      ...input,
      actor,
      ipAddress: req.ip ?? null,
    });
    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

const batchSchema = z.object({
  patientId: z.number().int().positive(),
  categoryId: z.number().int().positive().optional(),
  laboratoryId: z.number().int().positive().optional().nullable(),
  collectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  verifyImmediately: z.boolean().optional(),
  items: z
    .array(
      z.object({
        testId: z.number().int().positive(),
        measuredValue: z.number().finite(),
        unit: z.string().trim().min(1),
      })
    )
    .min(1)
    .max(30),
});

router.post('/batch', (req, res, next) => {
  try {
    const input = batchSchema.parse(req.body);
    if (!assertPatientAccess(req, res, input.patientId)) return;

    const actor = req.user!;
    if (actor.role === 'doctor') {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Clinical reviewers cannot directly enter laboratory measurements.',
        },
      });
      return;
    }

    const db = getDb();
    const patient = db.prepare('SELECT is_demo FROM patients WHERE id = ?').get(input.patientId) as {
      is_demo: number;
    };

    const createdOrderAndResults = withTransaction(db, () => {
      const labId = input.laboratoryId ?? actor.laboratoryId ?? 1;
      const orderCode = `ORD-${input.collectionDate.slice(0, 4)}-${crypto
        .randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;
      const ordIns = db
        .prepare(
          `INSERT INTO test_orders (order_code, patient_id, laboratory_id, category_id, order_date, status, ordered_by, is_demo)
           VALUES (?, ?, ?, ?, ?, 'processing', ?, ?)`
        )
        .run(
          orderCode,
          input.patientId,
          labId,
          input.categoryId ?? null,
          input.collectionDate,
          actor.id,
          patient.is_demo
        );
      const orderId = Number(ordIns.lastInsertRowid);

      const savedResults = input.items.map((item) =>
        createTestResult(db, {
          patientId: input.patientId,
          testId: item.testId,
          orderId,
          laboratoryId: labId,
          measuredValue: item.measuredValue,
          unit: item.unit,
          collectionDate: input.collectionDate,
          verifyImmediately: input.verifyImmediately,
          actor,
          ipAddress: req.ip ?? null,
        })
      );

      const report = db.prepare('SELECT * FROM reports WHERE order_id = ? LIMIT 1').get(orderId);
      return { orderId, orderCode, results: savedResults, report };
    });

    res.status(201).json({ data: createdOrderAndResults });
  } catch (err) {
    next(err);
  }
});

router.post('/:resultId/verify', requireRoles('lab_professional'), (req, res, next) => {
  try {
    const schema = z.object({
      action: z.enum(['verify', 'reject']).default('verify'),
      rejectionReason: z.string().trim().max(300).optional(),
    });
    const input = schema.parse(req.body ?? {});
    const db = getDb();
    const updated = verifyOrRejectResult(db, {
      resultId: Number(req.params.resultId),
      action: input.action,
      rejectionReason: input.rejectionReason,
      actor: req.user!,
      ipAddress: req.ip ?? null,
    });
    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/:resultId/correct', (req, res, next) => {
  try {
    const resultId = Number(req.params.resultId);
    const db = getDb();
    const existing = db
      .prepare('SELECT patient_id FROM test_results WHERE id = ?')
      .get(resultId) as { patient_id: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Result not found.' } });
      return;
    }
    if (!assertPatientAccess(req, res, existing.patient_id)) return;
    if (req.user!.role === 'doctor') {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Doctors cannot alter measured laboratory values.' },
      });
      return;
    }

    const input = z
      .object({
        measuredValue: z.number().finite(),
        reason: z.string().trim().min(3).max(300),
        verifyImmediately: z.boolean().optional(),
      })
      .parse(req.body);

    const corrected = correctTestResult(db, {
      resultId,
      measuredValue: input.measuredValue,
      reason: input.reason,
      verifyImmediately: input.verifyImmediately,
      actor: req.user!,
      ipAddress: req.ip ?? null,
    });
    res.status(201).json({ data: corrected });
  } catch (err) {
    next(err);
  }
});

// CSV Import Workflow: preview -> validate -> confirm
router.post('/csv/preview', upload.single('file'), (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: { code: 'NO_FILE', message: 'Please attach a CSV file.' } });
      return;
    }
    validateUploadFile(req.file.originalname, req.file.mimetype, req.file.size);
    const preview = previewCsvBuffer(req.file.buffer);
    res.json({ data: preview });
  } catch (err) {
    next(err);
  }
});

router.post('/csv/validate', upload.single('file'), (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: { code: 'NO_FILE', message: 'Please attach a CSV file.' } });
      return;
    }
    const mapping = z
      .object({
        testCodeColumn: z.string().optional().nullable(),
        testNameColumn: z.string().optional().nullable(),
        valueColumn: z.string().min(1),
        unitColumn: z.string().optional().nullable(),
        collectionDateColumn: z.string().min(1),
      })
      .parse(JSON.parse(String(req.body.mapping ?? '{}')));

    const db = getDb();
    const rows = validateCsvWithMapping(db, req.file.buffer, mapping);
    res.json({ data: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/csv/confirm', (req, res, next) => {
  try {
    const schema = z.object({
      patientId: z.number().int().positive(),
      laboratoryId: z.number().int().positive().optional().nullable(),
      rows: z
        .array(
          z.object({
            testId: z.number().int().positive(),
            measuredValue: z.number().finite(),
            unit: z.string().min(1),
            collectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          })
        )
        .min(1)
        .max(200),
    });
    const input = schema.parse(req.body);
    if (!assertPatientAccess(req, res, input.patientId)) return;

    const db = getDb();
    const result = confirmCsvImport(db, {
      ...input,
      actor: req.user!,
      ipAddress: req.ip ?? null,
    });
    res.status(201).json({ data: result });
  } catch (err) {
    next(err);
  }
});

// PDF / Image Upload & Optional Extraction Review Workflow (never auto-saves)
router.post('/upload', upload.single('file'), (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: { code: 'NO_FILE', message: 'No file provided.' } });
      return;
    }
    const patientId = Number(req.body.patientId);
    if (!assertPatientAccess(req, res, patientId)) return;

    validateUploadFile(req.file.originalname, req.file.mimetype, req.file.size);
    const saved = savePrivateBuffer(req.file.buffer, req.file.originalname, 'uploads');

    const db = getDb();
    const candidates = extractTextCandidatesFromDocument(db, req.file.buffer, req.file.mimetype);

    const ins = db
      .prepare(
        `INSERT INTO file_attachments (
          patient_id, uploaded_by, original_filename, stored_filename, mime_type, file_size,
          extracted_payload, review_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        patientId,
        req.user!.id,
        req.file.originalname,
        saved.storedFilename,
        req.file.mimetype,
        req.file.size,
        JSON.stringify(candidates),
        candidates.length > 0 ? 'pending_review' : 'stored'
      );

    const attachmentId = Number(ins.lastInsertRowid);
    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'FILE_UPLOADED',
      entityType: 'file_attachment',
      entityId: attachmentId,
      newValue: {
        patientId,
        originalFilename: req.file.originalname,
        mimeType: req.file.mimetype,
        extractedCandidateCount: candidates.length,
      },
      ipAddress: req.ip ?? null,
    });

    res.status(201).json({
      data: {
        attachmentId,
        originalFilename: req.file.originalname,
        mimeType: req.file.mimetype,
        fileSize: req.file.size,
        extractedCandidates: candidates,
        reviewRequired: candidates.length > 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/upload/:attachmentId/confirm', (req, res, next) => {
  try {
    const attachmentId = Number(req.params.attachmentId);
    const db = getDb();
    const attachment = db
      .prepare('SELECT * FROM file_attachments WHERE id = ?')
      .get(attachmentId) as { id: number; patient_id: number } | undefined;
    if (!attachment) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Upload attachment not found.' } });
      return;
    }
    if (!assertPatientAccess(req, res, attachment.patient_id)) return;

    const input = z
      .object({
        collectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        rows: z
          .array(
            z.object({
              testId: z.number().int().positive(),
              measuredValue: z.number().finite(),
              unit: z.string().min(1),
            })
          )
          .min(1),
      })
      .parse(req.body);

    const saved = confirmExtractedUploadResults(db, {
      attachmentId,
      patientId: attachment.patient_id,
      collectionDate: input.collectionDate,
      rows: input.rows,
      actor: req.user!,
      ipAddress: req.ip ?? null,
    });

    res.status(201).json({ data: saved });
  } catch (err) {
    next(err);
  }
});

export default router;
