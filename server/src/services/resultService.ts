import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from '../db/connection.js';
import type {
  AuthUser,
  ResultSource,
  ResultStatus,
  Sex,
  VerificationStatus,
} from '../types/domain.js';
import { recordAudit } from './auditService.js';
import { classifyMeasuredValue, selectApplicableReferenceRange } from './referenceEngine.js';

export interface CreateResultInput {
  patientId: number;
  testId: number;
  orderId?: number | null;
  laboratoryId?: number | null;
  measuredValue: number;
  unit: string;
  collectionDate: string;
  source?: ResultSource;
  verifyImmediately?: boolean;
  importBatchId?: number | null;
  actor: AuthUser;
  ipAddress?: string | null;
}

export interface DiagnosticTestRow {
  id: number;
  category_id: number;
  test_name: string;
  test_code: string;
  unit: string;
  method: string | null;
  plausibility_min: number | null;
  plausibility_max: number | null;
  toxicity_category: string | null;
  is_active: number;
}

export interface PatientRow {
  id: number;
  patient_code: string;
  full_name: string;
  date_of_birth: string;
  sex: Sex;
  is_demo: number;
}

function makeValidationError(message: string, statusCode = 400, code = 'VALIDATION_ERROR'): Error {
  const err = new Error(message) as Error & { statusCode?: number; code?: string };
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

export function validateCollectionDate(collectionDate: string, patientDob: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(collectionDate)) {
    throw makeValidationError('Collection date must be in YYYY-MM-DD format.');
  }
  const col = new Date(`${collectionDate}T00:00:00Z`);
  if (Number.isNaN(col.getTime())) {
    throw makeValidationError('Collection date is invalid.');
  }
  const dob = new Date(`${patientDob.slice(0, 10)}T00:00:00Z`);
  if (col.getTime() < dob.getTime()) {
    throw makeValidationError('Collection date cannot precede the patient date of birth.');
  }
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  if (col.getTime() > tomorrow.getTime()) {
    throw makeValidationError('Collection date cannot be in the future.');
  }
}

export function createTestResult(db: DatabaseSync, input: CreateResultInput) {
  if (!Number.isFinite(input.measuredValue)) {
    throw makeValidationError('Measured value must be a finite numeric value.');
  }

  const patient = db
    .prepare('SELECT id, patient_code, full_name, date_of_birth, sex, is_demo FROM patients WHERE id = ?')
    .get(input.patientId) as PatientRow | undefined;
  if (!patient) {
    throw makeValidationError('Patient not found.', 404, 'PATIENT_NOT_FOUND');
  }

  const test = db
    .prepare(
      `SELECT id, category_id, test_name, test_code, unit, method, plausibility_min, plausibility_max, toxicity_category, is_active
       FROM diagnostic_tests WHERE id = ?`
    )
    .get(input.testId) as DiagnosticTestRow | undefined;
  if (!test || test.is_active !== 1) {
    throw makeValidationError('Diagnostic test not found or inactive.', 404, 'TEST_NOT_FOUND');
  }

  // Unit must strictly match the configured test unit
  if (input.unit.trim() !== test.unit) {
    throw makeValidationError(
      `Invalid unit "${input.unit}" for ${test.test_name}. Expected "${test.unit}".`,
      400,
      'UNIT_MISMATCH'
    );
  }

  // Plausibility checks
  if (test.plausibility_min !== null && input.measuredValue < test.plausibility_min) {
    throw makeValidationError(
      `Value ${input.measuredValue} ${test.unit} is below physiological plausibility minimum (${test.plausibility_min} ${test.unit}) for ${test.test_name}.`,
      400,
      'IMPLAUSIBLE_VALUE'
    );
  }
  if (test.plausibility_max !== null && input.measuredValue > test.plausibility_max) {
    throw makeValidationError(
      `Value ${input.measuredValue} ${test.unit} exceeds physiological plausibility maximum (${test.plausibility_max} ${test.unit}) for ${test.test_name}.`,
      400,
      'IMPLAUSIBLE_VALUE'
    );
  }

  validateCollectionDate(input.collectionDate, patient.date_of_birth);

  // Check duplicate entry for the same patient, test, and collection date
  const duplicate = db
    .prepare(
      `SELECT id FROM test_results
       WHERE patient_id = ? AND test_id = ? AND collection_date = ?
         AND is_current = 1 AND verification_status NOT IN ('rejected', 'superseded')
       LIMIT 1`
    )
    .get(input.patientId, input.testId, input.collectionDate) as { id: number } | undefined;

  if (duplicate) {
    throw makeValidationError(
      `A result for ${test.test_name} on ${input.collectionDate} already exists (Result #${duplicate.id}). Use the correction workflow to update an existing measurement.`,
      409,
      'DUPLICATE_RESULT'
    );
  }

  // Determine source and verification status strictly by role & origin
  const source: ResultSource =
    input.actor.role === 'patient'
      ? 'patient_entered'
      : input.source ?? 'laboratory_entered';

  const canVerifyNow =
    input.actor.role === 'lab_professional' &&
    source === 'laboratory_entered' &&
    Boolean(input.verifyImmediately);

  const verificationStatus: VerificationStatus = canVerifyNow ? 'verified' : 'unverified';

  return withTransaction(db, () => {
    let orderId = input.orderId ?? null;
    let laboratoryId = input.laboratoryId ?? input.actor.laboratoryId ?? 1;

    if (orderId) {
      const orderRow = db
        .prepare('SELECT id, patient_id, laboratory_id FROM test_orders WHERE id = ?')
        .get(orderId) as { id: number; patient_id: number; laboratory_id: number } | undefined;
      if (!orderRow || orderRow.patient_id !== input.patientId) {
        throw makeValidationError('Test order does not belong to the specified patient.', 400);
      }
      laboratoryId = orderRow.laboratory_id;
    } else {
      // Reuse open order for same patient + category + collection date or create a new order
      const existingOrder = db
        .prepare(
          `SELECT id, laboratory_id FROM test_orders
           WHERE patient_id = ? AND category_id = ? AND order_date = ?
           ORDER BY id DESC LIMIT 1`
        )
        .get(input.patientId, test.category_id, input.collectionDate) as
        | { id: number; laboratory_id: number }
        | undefined;

      if (existingOrder) {
        orderId = existingOrder.id;
        laboratoryId = existingOrder.laboratory_id;
      } else {
        const orderCode = `ORD-${input.collectionDate.slice(0, 4)}-${crypto
          .randomBytes(3)
          .toString('hex')
          .toUpperCase()}`;
        const orderRes = db
          .prepare(
            `INSERT INTO test_orders (order_code, patient_id, laboratory_id, category_id, order_date, status, ordered_by, is_demo)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            orderCode,
            input.patientId,
            laboratoryId,
            test.category_id,
            input.collectionDate,
            canVerifyNow ? 'completed' : 'processing',
            input.actor.id,
            patient.is_demo
          );
        orderId = Number(orderRes.lastInsertRowid);
      }
    }

    const applicableRange = selectApplicableReferenceRange(db, {
      testId: test.id,
      laboratoryId,
      method: test.method,
      patientSex: patient.sex,
      patientDob: patient.date_of_birth,
      collectionDate: input.collectionDate,
    });

    const resultStatus: ResultStatus = classifyMeasuredValue(
      input.measuredValue,
      applicableRange,
      verificationStatus
    );

    const insertRes = db
      .prepare(
        `INSERT INTO test_results (
          order_id, patient_id, test_id, measured_value, unit, reference_range_id,
          result_status, verification_status, source, entered_by, verified_by,
          collection_date, version, is_current, import_batch_id, is_demo, verified_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`
      )
      .run(
        orderId,
        input.patientId,
        test.id,
        input.measuredValue,
        test.unit,
        applicableRange?.id ?? null,
        resultStatus,
        verificationStatus,
        source,
        input.actor.id,
        canVerifyNow ? input.actor.id : null,
        input.collectionDate,
        input.importBatchId ?? null,
        patient.is_demo,
        canVerifyNow ? new Date().toISOString() : null
      );

    const newResultId = Number(insertRes.lastInsertRowid);

    // Sync report record for this order
    syncReportForOrder(db, orderId, input.actor.id);

    recordAudit(db, {
      userId: input.actor.id,
      userRole: input.actor.role,
      action: canVerifyNow ? 'RESULT_CREATED_AND_VERIFIED' : 'RESULT_CREATED',
      entityType: 'test_result',
      entityId: newResultId,
      newValue: {
        patientId: input.patientId,
        testId: test.id,
        testCode: test.test_code,
        measuredValue: input.measuredValue,
        unit: test.unit,
        verificationStatus,
        resultStatus,
        source,
        referenceRangeId: applicableRange?.id ?? null,
      },
      ipAddress: input.ipAddress ?? null,
    });

    if (verificationStatus === 'unverified') {
      // Notify lab professionals at the order's lab
      const labPros = db
        .prepare(
          `SELECT id FROM users WHERE role = 'lab_professional' AND status = 'active' AND (laboratory_id IS NULL OR laboratory_id = ?)`
        )
        .all(laboratoryId) as Array<{ id: number }>;
      for (const lp of labPros) {
        db.prepare(
          `INSERT INTO notifications (user_id, title, message, severity, entity_type, entity_id)
           VALUES (?, ?, ?, 'info', 'test_result', ?)`
        ).run(
          lp.id,
          'Pending Verification',
          `${test.test_name} (${input.measuredValue} ${test.unit}) for ${patient.full_name} awaits laboratory verification.`,
          newResultId
        );
      }
    } else if (resultStatus === 'critical_low' || resultStatus === 'critical_high') {
      notifyAssignedDoctorsCritical(db, input.patientId, patient.full_name, test.test_name, input.measuredValue, test.unit, newResultId);
    }

    return db.prepare('SELECT * FROM test_results WHERE id = ?').get(newResultId);
  });
}

export function verifyOrRejectResult(
  db: DatabaseSync,
  params: {
    resultId: number;
    action: 'verify' | 'reject';
    rejectionReason?: string;
    actor: AuthUser;
    ipAddress?: string | null;
  }
) {
  if (params.actor.role !== 'lab_professional') {
    throw makeValidationError(
      'Only an authorized Laboratory Professional can verify or reject laboratory results.',
      403,
      'LAB_VERIFICATION_REQUIRED'
    );
  }

  const row = db
    .prepare(
      `SELECT r.*, o.laboratory_id, p.date_of_birth, p.sex, p.full_name, t.method, t.test_name
       FROM test_results r
       JOIN test_orders o ON o.id = r.order_id
       JOIN patients p ON p.id = r.patient_id
       JOIN diagnostic_tests t ON t.id = r.test_id
       WHERE r.id = ?`
    )
    .get(params.resultId) as
    | {
        id: number;
        order_id: number;
        patient_id: number;
        test_id: number;
        measured_value: number;
        unit: string;
        reference_range_id: number | null;
        result_status: ResultStatus;
        verification_status: VerificationStatus;
        collection_date: string;
        is_current: number;
        laboratory_id: number;
        date_of_birth: string;
        sex: Sex;
        full_name: string;
        method: string | null;
        test_name: string;
      }
    | undefined;

  if (!row) {
    throw makeValidationError('Test result not found.', 404, 'RESULT_NOT_FOUND');
  }
  if (row.is_current !== 1) {
    throw makeValidationError('Only current result versions can be verified or rejected.', 400);
  }
  if (params.actor.laboratoryId && row.laboratory_id !== params.actor.laboratoryId) {
    throw makeValidationError(
      'You can only verify results belonging to your assigned laboratory.',
      403,
      'LAB_SCOPE_FORBIDDEN'
    );
  }

  return withTransaction(db, () => {
    if (params.action === 'reject') {
      const reason = params.rejectionReason?.trim() || 'Rejected during laboratory review';
      db.prepare(
        `UPDATE test_results
         SET verification_status = 'rejected',
             result_status = 'unverified',
             rejection_reason = ?,
             verified_by = ?,
             verified_at = datetime('now')
         WHERE id = ?`
      ).run(reason, params.actor.id, row.id);

      syncReportForOrder(db, row.order_id, params.actor.id);

      recordAudit(db, {
        userId: params.actor.id,
        userRole: params.actor.role,
        action: 'RESULT_REJECTED',
        entityType: 'test_result',
        entityId: row.id,
        previousValue: { verificationStatus: row.verification_status, resultStatus: row.result_status },
        newValue: { verificationStatus: 'rejected', reason },
        ipAddress: params.ipAddress ?? null,
      });
      return db.prepare('SELECT * FROM test_results WHERE id = ?').get(row.id);
    }

    const applicableRange = selectApplicableReferenceRange(db, {
      testId: row.test_id,
      laboratoryId: row.laboratory_id,
      method: row.method,
      patientSex: row.sex,
      patientDob: row.date_of_birth,
      collectionDate: row.collection_date,
    });

    const newStatus = classifyMeasuredValue(row.measured_value, applicableRange, 'verified');

    db.prepare(
      `UPDATE test_results
       SET verification_status = 'verified',
           reference_range_id = ?,
           result_status = ?,
           verified_by = ?,
           verified_at = datetime('now'),
           rejection_reason = NULL
       WHERE id = ?`
    ).run(applicableRange?.id ?? null, newStatus, params.actor.id, row.id);

    syncReportForOrder(db, row.order_id, params.actor.id);

    recordAudit(db, {
      userId: params.actor.id,
      userRole: params.actor.role,
      action: 'RESULT_VERIFIED',
      entityType: 'test_result',
      entityId: row.id,
      previousValue: { verificationStatus: row.verification_status, resultStatus: row.result_status },
      newValue: {
        verificationStatus: 'verified',
        resultStatus: newStatus,
        referenceRangeId: applicableRange?.id ?? null,
      },
      ipAddress: params.ipAddress ?? null,
    });

    if (newStatus === 'critical_low' || newStatus === 'critical_high') {
      notifyAssignedDoctorsCritical(
        db,
        row.patient_id,
        row.full_name,
        row.test_name,
        row.measured_value,
        row.unit,
        row.id
      );
    }

    return db.prepare('SELECT * FROM test_results WHERE id = ?').get(row.id);
  });
}

export function correctTestResult(
  db: DatabaseSync,
  params: {
    resultId: number;
    measuredValue: number;
    reason: string;
    verifyImmediately?: boolean;
    actor: AuthUser;
    ipAddress?: string | null;
  }
) {
  if (!Number.isFinite(params.measuredValue)) {
    throw makeValidationError('Corrected measured value must be a valid number.');
  }

  const oldRow = db
    .prepare(
      `SELECT r.*, o.laboratory_id, p.date_of_birth, p.sex, t.method, t.test_name, t.plausibility_min, t.plausibility_max
       FROM test_results r
       JOIN test_orders o ON o.id = r.order_id
       JOIN patients p ON p.id = r.patient_id
       JOIN diagnostic_tests t ON t.id = r.test_id
       WHERE r.id = ?`
    )
    .get(params.resultId) as
    | {
        id: number;
        order_id: number;
        patient_id: number;
        test_id: number;
        measured_value: number;
        unit: string;
        result_status: ResultStatus;
        verification_status: VerificationStatus;
        source: ResultSource;
        collection_date: string;
        version: number;
        is_current: number;
        is_demo: number;
        laboratory_id: number;
        date_of_birth: string;
        sex: Sex;
        method: string | null;
        test_name: string;
        plausibility_min: number | null;
        plausibility_max: number | null;
      }
    | undefined;

  if (!oldRow) {
    throw makeValidationError('Result not found.', 404, 'RESULT_NOT_FOUND');
  }
  if (oldRow.is_current !== 1) {
    throw makeValidationError('Cannot correct an already superseded result version.', 400);
  }
  if (oldRow.plausibility_min !== null && params.measuredValue < oldRow.plausibility_min) {
    throw makeValidationError(
      `Value ${params.measuredValue} ${oldRow.unit} is below plausibility minimum (${oldRow.plausibility_min}).`
    );
  }
  if (oldRow.plausibility_max !== null && params.measuredValue > oldRow.plausibility_max) {
    throw makeValidationError(
      `Value ${params.measuredValue} ${oldRow.unit} exceeds plausibility maximum (${oldRow.plausibility_max}).`
    );
  }

  const canVerify = params.actor.role === 'lab_professional' && Boolean(params.verifyImmediately);
  const newVerificationStatus: VerificationStatus = canVerify ? 'verified' : 'corrected';

  return withTransaction(db, () => {
    db.prepare(
      `UPDATE test_results
       SET is_current = 0, verification_status = 'superseded'
       WHERE id = ?`
    ).run(oldRow.id);

    const applicableRange = selectApplicableReferenceRange(db, {
      testId: oldRow.test_id,
      laboratoryId: oldRow.laboratory_id,
      method: oldRow.method,
      patientSex: oldRow.sex,
      patientDob: oldRow.date_of_birth,
      collectionDate: oldRow.collection_date,
    });

    const newResultStatus = classifyMeasuredValue(
      params.measuredValue,
      applicableRange,
      newVerificationStatus
    );

    const ins = db
      .prepare(
        `INSERT INTO test_results (
          order_id, patient_id, test_id, measured_value, unit, reference_range_id,
          result_status, verification_status, source, entered_by, verified_by,
          collection_date, version, supersedes_result_id, is_current, is_demo, verified_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        oldRow.order_id,
        oldRow.patient_id,
        oldRow.test_id,
        params.measuredValue,
        oldRow.unit,
        applicableRange?.id ?? null,
        newResultStatus,
        newVerificationStatus,
        params.actor.role === 'patient' ? 'patient_entered' : oldRow.source,
        params.actor.id,
        canVerify ? params.actor.id : null,
        oldRow.collection_date,
        oldRow.version + 1,
        oldRow.id,
        oldRow.is_demo,
        canVerify ? new Date().toISOString() : null
      );

    const newId = Number(ins.lastInsertRowid);
    syncReportForOrder(db, oldRow.order_id, params.actor.id);

    recordAudit(db, {
      userId: params.actor.id,
      userRole: params.actor.role,
      action: 'RESULT_CORRECTED',
      entityType: 'test_result',
      entityId: newId,
      previousValue: {
        id: oldRow.id,
        version: oldRow.version,
        measuredValue: oldRow.measured_value,
        verificationStatus: oldRow.verification_status,
      },
      newValue: {
        id: newId,
        version: oldRow.version + 1,
        measuredValue: params.measuredValue,
        verificationStatus: newVerificationStatus,
        reason: params.reason,
      },
      ipAddress: params.ipAddress ?? null,
    });

    return db.prepare('SELECT * FROM test_results WHERE id = ?').get(newId);
  });
}

export function syncReportForOrder(db: DatabaseSync, orderId: number, actorUserId: number): number | null {
  const order = db
    .prepare(
      `SELECT o.*, c.name as category_name, p.is_demo
       FROM test_orders o
       LEFT JOIN diagnostic_categories c ON c.id = o.category_id
       JOIN patients p ON p.id = o.patient_id
       WHERE o.id = ?`
    )
    .get(orderId) as
    | {
        id: number;
        patient_id: number;
        laboratory_id: number;
        category_id: number | null;
        order_date: string;
        category_name: string | null;
        is_demo: number;
      }
    | undefined;

  if (!order) return null;

  const stats = db
    .prepare(
      `SELECT COUNT(*) as total,
              SUM(CASE WHEN verification_status = 'verified' THEN 1 ELSE 0 END) as verified_count
       FROM test_results
       WHERE order_id = ? AND is_current = 1 AND verification_status != 'rejected'`
    )
    .get(orderId) as { total: number; verified_count: number };

  let reportStatus: 'pending' | 'partial' | 'verified' = 'pending';
  if (stats.total > 0 && stats.verified_count === stats.total) {
    reportStatus = 'verified';
    db.prepare(`UPDATE test_orders SET status = 'completed' WHERE id = ?`).run(orderId);
  } else if (stats.verified_count > 0) {
    reportStatus = 'partial';
    db.prepare(`UPDATE test_orders SET status = 'processing' WHERE id = ?`).run(orderId);
  } else {
    db.prepare(`UPDATE test_orders SET status = 'processing' WHERE id = ?`).run(orderId);
  }

  const existingReport = db
    .prepare(`SELECT id FROM reports WHERE order_id = ? LIMIT 1`)
    .get(orderId) as { id: number } | undefined;

  if (existingReport) {
    db.prepare(
      `UPDATE reports
       SET verification_status = ?,
           verified_by = CASE WHEN ? = 'verified' THEN ? ELSE verified_by END,
           verified_at = CASE WHEN ? = 'verified' THEN datetime('now') ELSE verified_at END
       WHERE id = ?`
    ).run(reportStatus, reportStatus, actorUserId, reportStatus, existingReport.id);
    return existingReport.id;
  }

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM reports').get() as { cnt: number };
  const seq = String((countRow?.cnt ?? 0) + 1).padStart(4, '0');
  const reportCode = `RPT-${order.order_date.slice(0, 4)}-${seq}-${crypto.randomInt(10, 99)}`;
  const authHash = crypto
    .createHash('sha256')
    .update(`${reportCode}:${order.patient_id}:${order.order_date}:${Date.now()}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();

  const title = order.category_name
    ? `${order.category_name} Investigation Report`
    : 'Laboratory Diagnostic Report';

  const ins = db
    .prepare(
      `INSERT INTO reports (
        report_code, patient_id, order_id, laboratory_id, category_id,
        report_title, report_type, collection_date, generated_by,
        verified_by, verified_at, verification_status, authenticity_hash, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, 'panel', ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      reportCode,
      order.patient_id,
      order.id,
      order.laboratory_id,
      order.category_id,
      title,
      order.order_date,
      actorUserId,
      reportStatus === 'verified' ? actorUserId : null,
      reportStatus === 'verified' ? new Date().toISOString() : null,
      reportStatus,
      authHash,
      order.is_demo
    );
  return Number(ins.lastInsertRowid);
}

function notifyAssignedDoctorsCritical(
  db: DatabaseSync,
  patientId: number,
  patientName: string,
  testName: string,
  value: number,
  unit: string,
  resultId: number
): void {
  const doctors = db
    .prepare(
      `SELECT doctor_id FROM doctor_patient_assignments
       WHERE patient_id = ? AND access_status = 'active'`
    )
    .all(patientId) as Array<{ doctor_id: number }>;

  for (const doc of doctors) {
    db.prepare(
      `INSERT INTO notifications (user_id, title, message, severity, entity_type, entity_id)
       VALUES (?, ?, ?, 'critical', 'test_result', ?)`
    ).run(
      doc.doctor_id,
      'Critical Laboratory Value',
      `Verified critical result for ${patientName}: ${testName} = ${value} ${unit}. Clinical review advised.`,
      resultId
    );
  }
}

export function recalculateAnalyticsForRangeChange(db: DatabaseSync, testId: number): number {
  const rows = db
    .prepare(
      `SELECT r.id, r.measured_value, r.collection_date, r.verification_status,
              o.laboratory_id, p.date_of_birth, p.sex, t.method
       FROM test_results r
       JOIN test_orders o ON o.id = r.order_id
       JOIN patients p ON p.id = r.patient_id
       JOIN diagnostic_tests t ON t.id = r.test_id
       WHERE r.test_id = ? AND r.is_current = 1 AND r.verification_status = 'verified'`
    )
    .all(testId) as Array<{
    id: number;
    measured_value: number;
    collection_date: string;
    verification_status: VerificationStatus;
    laboratory_id: number;
    date_of_birth: string;
    sex: Sex;
    method: string | null;
  }>;

  let updated = 0;
  for (const r of rows) {
    const range = selectApplicableReferenceRange(db, {
      testId,
      laboratoryId: r.laboratory_id,
      method: r.method,
      patientSex: r.sex,
      patientDob: r.date_of_birth,
      collectionDate: r.collection_date,
    });
    const newStatus = classifyMeasuredValue(r.measured_value, range, 'verified');
    db.prepare(`UPDATE test_results SET reference_range_id = ?, result_status = ? WHERE id = ?`).run(
      range?.id ?? null,
      newStatus,
      r.id
    );
    updated++;
  }
  return updated;
}

/**
 * Recalculates reference ranges and result statuses for all verified results of a patient
 * when their date_of_birth or sex changes. Measured values are NEVER altered.
 */
export function recalculatePatientReferenceRanges(
  db: DatabaseSync,
  params: {
    patientId: number;
    actor: AuthUser;
    reason: string;
    ipAddress?: string | null;
  }
): number {
  const patient = db
    .prepare('SELECT id, date_of_birth, sex FROM patients WHERE id = ?')
    .get(params.patientId) as { id: number; date_of_birth: string; sex: Sex } | undefined;
  if (!patient) return 0;

  const rows = db
    .prepare(
      `SELECT r.id, r.test_id, r.measured_value, r.collection_date, r.reference_range_id, r.result_status,
              o.laboratory_id, t.method
       FROM test_results r
       JOIN test_orders o ON o.id = r.order_id
       JOIN diagnostic_tests t ON t.id = r.test_id
       WHERE r.patient_id = ? AND r.is_current = 1 AND r.verification_status = 'verified'`
    )
    .all(params.patientId) as Array<{
    id: number;
    test_id: number;
    measured_value: number;
    collection_date: string;
    reference_range_id: number | null;
    result_status: ResultStatus;
    laboratory_id: number;
    method: string | null;
  }>;

  let updatedCount = 0;
  for (const r of rows) {
    const newRange = selectApplicableReferenceRange(db, {
      testId: r.test_id,
      laboratoryId: r.laboratory_id,
      method: r.method,
      patientSex: patient.sex,
      patientDob: patient.date_of_birth,
      collectionDate: r.collection_date,
    });
    const newStatus = classifyMeasuredValue(r.measured_value, newRange, 'verified');
    const newRangeId = newRange?.id ?? null;

    if (newRangeId !== r.reference_range_id || newStatus !== r.result_status) {
      db.prepare(
        `UPDATE test_results SET reference_range_id = ?, result_status = ? WHERE id = ?`
      ).run(newRangeId, newStatus, r.id);
      updatedCount++;
    }
  }

  recordAudit(db, {
    userId: params.actor.id,
    userRole: params.actor.role,
    action: 'PATIENT_DEMOGRAPHICS_RANGE_RECALCULATED',
    entityType: 'patient',
    entityId: params.patientId,
    newValue: { reason: params.reason, evaluatedResults: rows.length, updatedCount },
    sessionId: params.actor.sessionId ?? null,
    ipAddress: params.ipAddress ?? null,
  });

  return updatedCount;
}
