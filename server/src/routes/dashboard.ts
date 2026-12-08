import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { assertPatientAccess, getAccessiblePatientFilterSql } from '../middleware/rbac.js';
import { getDashboardAnalytics } from '../services/analyticsService.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const db = getDb();
  const user = req.user!;
  const filter = getAccessiblePatientFilterSql(user, 'p');

  const accessiblePatients = db
    .prepare(
      `SELECT p.id, p.patient_code, p.full_name, p.date_of_birth, p.sex, p.blood_group, p.is_demo,
              (SELECT MAX(r.collection_date) FROM test_results r WHERE r.patient_id = p.id AND r.is_current = 1) as last_visit
       FROM patients p
       WHERE ${filter.sql}
       ORDER BY p.id ASC`
    )
    .all(...filter.params) as Array<{
    id: number;
    patient_code: string;
    full_name: string;
    date_of_birth: string;
    sex: string;
    blood_group: string | null;
    is_demo: number;
    last_visit: string | null;
  }>;

  let selectedPatientId = req.query.patientId ? Number(req.query.patientId) : null;
  if (user.role === 'patient') {
    selectedPatientId = user.patientId;
  } else if (selectedPatientId) {
    if (!assertPatientAccess(req, res, selectedPatientId)) return;
  } else if (accessiblePatients.length > 0) {
    selectedPatientId = accessiblePatients[0].id;
  }

  const fromDate = typeof req.query.fromDate === 'string' && req.query.fromDate ? req.query.fromDate : undefined;
  const toDate = typeof req.query.toDate === 'string' && req.query.toDate ? req.query.toDate : undefined;

  if (!selectedPatientId) {
    res.json({
      data: {
        accessiblePatients,
        selectedPatient: null,
        summary: null,
        recentActivity: [],
        recentReports: [],
        pendingVerificationQueue: [],
        lastUpdated: new Date().toISOString(),
      },
    });
    return;
  }

  const selectedPatient = db
    .prepare('SELECT * FROM patients WHERE id = ?')
    .get(selectedPatientId);

  const summary = getDashboardAnalytics(db, {
    patientId: selectedPatientId,
    fromDate,
    toDate,
  });

  const dateClauses: string[] = [];
  const activityParams: Array<string | number> = [selectedPatientId];
  if (fromDate) {
    dateClauses.push('r.collection_date >= ?');
    activityParams.push(fromDate);
  }
  if (toDate) {
    dateClauses.push('r.collection_date <= ?');
    activityParams.push(toDate);
  }
  const dateSql = dateClauses.length ? `AND ${dateClauses.join(' AND ')}` : '';

  const recentActivity = db
    .prepare(
      `SELECT r.id, r.order_id, r.measured_value, r.unit, r.result_status,
              r.verification_status, r.source, r.collection_date, r.is_demo,
              t.test_name, t.test_code, c.name as category_name, c.code as category_code,
              rr.lower_limit, rr.upper_limit,
              rep.id as report_id, rep.report_code, rep.verification_status as report_status
       FROM test_results r
       JOIN diagnostic_tests t ON t.id = r.test_id
       JOIN diagnostic_categories c ON c.id = t.category_id
       LEFT JOIN reference_ranges rr ON rr.id = r.reference_range_id
       LEFT JOIN reports rep ON rep.order_id = r.order_id
       WHERE r.patient_id = ?
         AND r.is_current = 1
         AND r.verification_status NOT IN ('rejected', 'superseded')
         ${dateSql}
       ORDER BY r.collection_date DESC, r.id DESC
       LIMIT 20`
    )
    .all(...activityParams);

  const recentReports = db
    .prepare(
      `SELECT rep.*, p.patient_code, p.full_name as patient_name, c.name as category_name, l.name as laboratory_name
       FROM reports rep
       JOIN patients p ON p.id = rep.patient_id
       LEFT JOIN diagnostic_categories c ON c.id = rep.category_id
       JOIN laboratories l ON l.id = rep.laboratory_id
       WHERE rep.patient_id = ?
       ORDER BY rep.collection_date DESC, rep.id DESC
       LIMIT 10`
    )
    .all(selectedPatientId);

  let pendingVerificationQueue: unknown[] = [];
  if (user.role === 'lab_professional' || user.role === 'admin') {
    const labClause =
      user.role === 'lab_professional' && user.laboratoryId ? 'AND o.laboratory_id = ?' : '';
    const labParams =
      user.role === 'lab_professional' && user.laboratoryId ? [user.laboratoryId] : [];
    pendingVerificationQueue = db
      .prepare(
        `SELECT r.id, r.patient_id, r.measured_value, r.unit, r.collection_date, r.source, r.verification_status,
                p.patient_code, p.full_name as patient_name, t.test_name, t.test_code
         FROM test_results r
         JOIN test_orders o ON o.id = r.order_id
         JOIN patients p ON p.id = r.patient_id
         JOIN diagnostic_tests t ON t.id = r.test_id
         WHERE r.is_current = 1
           AND r.verification_status IN ('unverified', 'entered', 'validated', 'corrected')
           ${labClause}
         ORDER BY r.created_at DESC
         LIMIT 15`
      )
      .all(...labParams);
  }

  const lastUpdatedRow = db
    .prepare(
      `SELECT MAX(created_at) as ts FROM test_results WHERE patient_id = ?`
    )
    .get(selectedPatientId) as { ts: string | null };

  res.json({
    data: {
      accessiblePatients,
      selectedPatient,
      summary,
      recentActivity,
      recentReports,
      pendingVerificationQueue,
      lastUpdated: lastUpdatedRow?.ts ?? new Date().toISOString(),
    },
  });
});

export default router;
