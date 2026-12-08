import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { getAccessiblePatientFilterSql } from '../middleware/rbac.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q || q.length < 2) {
    res.json({ data: { patients: [], reports: [], tests: [] } });
    return;
  }

  const db = getDb();
  const like = `%${q.toLowerCase()}%`;
  const filter = getAccessiblePatientFilterSql(req.user!, 'p');

  // Strictly scoped patient search
  const patients = db
    .prepare(
      `SELECT p.id, p.patient_code, p.full_name, p.sex, p.date_of_birth, p.is_demo
       FROM patients p
       WHERE (${filter.sql})
         AND (lower(p.full_name) LIKE ? OR lower(p.patient_code) LIKE ?)
       ORDER BY p.full_name ASC
       LIMIT 8`
    )
    .all(...filter.params, like, like);

  // Strictly scoped report search
  const reports = db
    .prepare(
      `SELECT rep.id, rep.report_code, rep.report_title, rep.collection_date, rep.verification_status,
              p.id as patient_id, p.full_name as patient_name, p.patient_code
       FROM reports rep
       JOIN patients p ON p.id = rep.patient_id
       WHERE (${filter.sql})
         AND (lower(rep.report_code) LIKE ? OR lower(rep.report_title) LIKE ?)
       ORDER BY rep.collection_date DESC
       LIMIT 8`
    )
    .all(...filter.params, like, like);

  // Diagnostic tests are non-PHI catalogue definitions
  const tests = db
    .prepare(
      `SELECT t.id, t.test_code, t.test_name, t.unit, c.name as category_name
       FROM diagnostic_tests t
       JOIN diagnostic_categories c ON c.id = t.category_id
       WHERE t.is_active = 1
         AND (lower(t.test_name) LIKE ? OR lower(t.test_code) LIKE ?)
       ORDER BY t.test_name ASC
       LIMIT 8`
    )
    .all(like, like);

  res.json({ data: { patients, reports, tests } });
});

export default router;
