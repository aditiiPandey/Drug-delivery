import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { assertPatientAccess } from '../middleware/rbac.js';
import { getParameterComparisonAndTrends } from '../services/analyticsService.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const db = getDb();
  const patientId =
    req.user!.role === 'patient' ? req.user!.patientId! : Number(req.query.patientId);

  if (!patientId || !assertPatientAccess(req, res, patientId)) return;

  const categoryId = req.query.categoryId ? Number(req.query.categoryId) : undefined;
  const testId = req.query.testId ? Number(req.query.testId) : undefined;
  const fromDate = typeof req.query.fromDate === 'string' && req.query.fromDate ? req.query.fromDate : undefined;
  const toDate = typeof req.query.toDate === 'string' && req.query.toDate ? req.query.toDate : undefined;

  const comparisons = getParameterComparisonAndTrends(db, {
    patientId,
    categoryId,
    testId,
    fromDate,
    toDate,
    includeUnverified: false, // Analytics strictly derived from verified results
  });

  const highParameters = comparisons.filter(
    (c) => c.resultStatus === 'above_range' || c.resultStatus === 'critical_high'
  );
  const lowParameters = comparisons.filter(
    (c) => c.resultStatus === 'below_range' || c.resultStatus === 'critical_low'
  );
  const normalParameters = comparisons.filter((c) => c.resultStatus === 'normal');
  const repeatedAbnormalities = comparisons.filter((c) => c.isRepeatedAbnormality);
  const newlyAbnormal = comparisons.filter((c) => c.isNewlyAbnormal);

  res.json({
    data: {
      comparisons,
      breakdown: {
        highParameters,
        lowParameters,
        normalParameters,
        repeatedAbnormalities,
        newlyAbnormal,
      },
    },
  });
});

export default router;
