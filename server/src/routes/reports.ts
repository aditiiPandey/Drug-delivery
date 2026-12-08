import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env.js';
import { getDb, withTransaction } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import {
  assertPatientAccess,
  getAccessiblePatientFilterSql,
  requireRoles,
} from '../middleware/rbac.js';
import { recordAudit } from '../services/auditService.js';
import {
  generateDiagnosticReportPdf,
  getReportDetailData,
} from '../services/pdfService.js';
import { syncReportForOrder } from '../services/resultService.js';
import {
  resolveSafeStoragePath,
  savePrivateBuffer,
  validateUploadFile,
} from '../services/storageService.js';

const router = Router();
router.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadBytes },
});

router.get('/', (req, res) => {
  const db = getDb();
  const filter = getAccessiblePatientFilterSql(req.user!, 'p');
  const clauses = [filter.sql];
  const params: Array<string | number> = [...filter.params];

  if (req.query.patientId) {
    const pid = Number(req.query.patientId);
    if (!assertPatientAccess(req, res, pid)) return;
    clauses.push('rep.patient_id = ?');
    params.push(pid);
  }
  if (req.query.q) {
    const q = `%${String(req.query.q).trim().toLowerCase()}%`;
    clauses.push('(lower(rep.report_code) LIKE ? OR lower(rep.report_title) LIKE ? OR lower(p.full_name) LIKE ?)');
    params.push(q, q, q);
  }
  if (req.query.categoryId) {
    clauses.push('rep.category_id = ?');
    params.push(Number(req.query.categoryId));
  }
  if (req.query.status) {
    clauses.push('rep.verification_status = ?');
    params.push(String(req.query.status));
  }
  if (req.query.fromDate) {
    clauses.push('rep.collection_date >= ?');
    params.push(String(req.query.fromDate));
  }
  if (req.query.toDate) {
    clauses.push('rep.collection_date <= ?');
    params.push(String(req.query.toDate));
  }

  const rows = db
    .prepare(
      `SELECT rep.*, p.patient_code, p.full_name as patient_name,
              c.name as category_name, c.code as category_code,
              l.name as laboratory_name,
              uv.name as verified_by_name
       FROM reports rep
       JOIN patients p ON p.id = rep.patient_id
       JOIN laboratories l ON l.id = rep.laboratory_id
       LEFT JOIN diagnostic_categories c ON c.id = rep.category_id
       LEFT JOIN users uv ON uv.id = rep.verified_by
       WHERE ${clauses.join(' AND ')}
       ORDER BY rep.collection_date DESC, rep.id DESC`
    )
    .all(...params);

  res.json({ data: rows });
});

router.post('/generate', requireRoles('lab_professional', 'admin', 'doctor'), (req, res, next) => {
  try {
    const schema = z.object({
      orderId: z.number().int().positive(),
    });
    const { orderId } = schema.parse(req.body);
    const db = getDb();
    const order = db
      .prepare('SELECT id, patient_id FROM test_orders WHERE id = ?')
      .get(orderId) as { id: number; patient_id: number } | undefined;
    if (!order) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Order not found.' } });
      return;
    }
    if (!assertPatientAccess(req, res, order.patient_id)) return;

    const reportId = syncReportForOrder(db, orderId, req.user!.id);
    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(reportId);
    res.status(201).json({ data: report });
  } catch (err) {
    next(err);
  }
});

router.post('/upload', upload.single('file'), (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: { code: 'NO_FILE', message: 'Please attach a PDF or image report.' } });
      return;
    }
    const patientId =
      req.user!.role === 'patient' ? req.user!.patientId! : Number(req.body.patientId);
    if (!patientId || !assertPatientAccess(req, res, patientId)) return;

    validateUploadFile(req.file.originalname, req.file.mimetype, req.file.size);
    const saved = savePrivateBuffer(req.file.buffer, req.file.originalname, 'uploads');

    const title = String(req.body.reportTitle ?? req.file.originalname).trim().slice(0, 120);
    const collectionDate = String(
      req.body.collectionDate ?? new Date().toISOString().slice(0, 10)
    );
    if (!/^\d{4}-\d{2}-\d{2}$/.test(collectionDate)) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid collectionDate.' } });
      return;
    }

    const db = getDb();
    const patient = db.prepare('SELECT is_demo FROM patients WHERE id = ?').get(patientId) as {
      is_demo: number;
    };

    const created = withTransaction(db, () => {
      const attIns = db
        .prepare(
          `INSERT INTO file_attachments (
            patient_id, uploaded_by, original_filename, stored_filename, mime_type, file_size, review_status
          ) VALUES (?, ?, ?, ?, ?, ?, 'stored')`
        )
        .run(
          patientId,
          req.user!.id,
          req.file!.originalname,
          saved.storedFilename,
          req.file!.mimetype,
          req.file!.size
        );
      const attachmentId = Number(attIns.lastInsertRowid);

      const countRow = db.prepare('SELECT COUNT(*) as cnt FROM reports').get() as { cnt: number };
      const seq = String((countRow?.cnt ?? 0) + 1).padStart(4, '0');
      const reportCode = `RPT-EXT-${collectionDate.slice(0, 4)}-${seq}-${crypto.randomInt(10, 99)}`;
      const authHash = crypto
        .createHash('sha256')
        .update(`${reportCode}:${patientId}:${saved.storedFilename}`)
        .digest('hex')
        .slice(0, 16)
        .toUpperCase();

      const rptIns = db
        .prepare(
          `INSERT INTO reports (
            report_code, patient_id, laboratory_id, report_title, report_type,
            collection_date, generated_by, verification_status, file_path, attachment_id, authenticity_hash, is_demo
          ) VALUES (?, ?, ?, ?, 'uploaded_external', ?, ?, 'pending', ?, ?, ?, ?)`
        )
        .run(
          reportCode,
          patientId,
          req.user!.laboratoryId ?? 1,
          title,
          collectionDate,
          req.user!.id,
          saved.storedFilename,
          attachmentId,
          authHash,
          patient.is_demo
        );

      const reportId = Number(rptIns.lastInsertRowid);
      recordAudit(db, {
        userId: req.user!.id,
        userRole: req.user!.role,
        action: 'EXTERNAL_REPORT_UPLOADED',
        entityType: 'report',
        entityId: reportId,
        newValue: { reportCode, patientId, originalFilename: req.file!.originalname },
        ipAddress: req.ip ?? null,
      });

      return db.prepare('SELECT * FROM reports WHERE id = ?').get(reportId);
    });

    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

router.get('/:reportId', (req, res) => {
  const reportId = Number(req.params.reportId);
  const db = getDb();
  const base = db
    .prepare('SELECT patient_id, attachment_id FROM reports WHERE id = ?')
    .get(reportId) as { patient_id: number; attachment_id: number | null } | undefined;

  if (!base) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Report not found.' } });
    return;
  }
  if (!assertPatientAccess(req, res, base.patient_id)) return;

  const detail = getReportDetailData(db, reportId);
  res.json({ data: { ...detail, attachmentId: base.attachment_id } });
});

router.get('/:reportId/pdf', async (req, res, next) => {
  try {
    const reportId = Number(req.params.reportId);
    const db = getDb();
    const base = db
      .prepare('SELECT patient_id, report_code FROM reports WHERE id = ?')
      .get(reportId) as { patient_id: number; report_code: string } | undefined;

    if (!base) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Report not found.' } });
      return;
    }
    if (!assertPatientAccess(req, res, base.patient_id)) return;

    const detail = getReportDetailData(db, reportId);
    if (!detail) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Report data unavailable.' } });
      return;
    }

    const pdfBuffer = await generateDiagnosticReportPdf(detail);
    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'REPORT_PDF_DOWNLOADED',
      entityType: 'report',
      entityId: reportId,
      ipAddress: req.ip ?? null,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${base.report_code.replace(/[^a-zA-Z0-9_-]/g, '')}.pdf"`
    );
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
});

router.get('/attachments/:attachmentId/download', (req, res) => {
  const attachmentId = Number(req.params.attachmentId);
  const db = getDb();
  const att = db
    .prepare('SELECT * FROM file_attachments WHERE id = ?')
    .get(attachmentId) as
    | {
        id: number;
        patient_id: number;
        original_filename: string;
        stored_filename: string;
        mime_type: string;
      }
    | undefined;

  if (!att) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Attachment not found.' } });
    return;
  }
  if (!assertPatientAccess(req, res, att.patient_id)) return;

  const fullPath = resolveSafeStoragePath(att.stored_filename, 'uploads');
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ error: { code: 'FILE_MISSING', message: 'Stored file not found.' } });
    return;
  }

  res.setHeader('Content-Type', att.mime_type);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${att.original_filename.replace(/"/g, '')}"`
  );
  res.sendFile(fullPath);
});

export default router;
