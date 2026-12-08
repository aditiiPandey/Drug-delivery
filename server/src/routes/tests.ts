import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles } from '../middleware/rbac.js';
import { recordAudit } from '../services/auditService.js';
import { recalculateAnalyticsForRangeChange } from '../services/resultService.js';

const router = Router();
router.use(requireAuth);

router.get('/categories', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM diagnostic_tests t WHERE t.category_id = c.id AND t.is_active = 1) as test_count
       FROM diagnostic_categories c
       ORDER BY c.display_order ASC, c.id ASC`
    )
    .all();
  res.json({ data: rows });
});

router.post('/categories', requireRoles('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      code: z.string().trim().min(2).max(20).transform((s) => s.toUpperCase()),
      name: z.string().trim().min(2).max(100),
      description: z.string().trim().max(300).optional(),
      displayOrder: z.number().int().min(0).default(10),
    });
    const input = schema.parse(req.body);
    const db = getDb();
    const resInsert = db
      .prepare(
        `INSERT INTO diagnostic_categories (code, name, description, display_order, is_active)
         VALUES (?, ?, ?, ?, 1)`
      )
      .run(input.code, input.name, input.description ?? null, input.displayOrder);
    const cat = db
      .prepare('SELECT * FROM diagnostic_categories WHERE id = ?')
      .get(Number(resInsert.lastInsertRowid));
    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'CATEGORY_CREATED',
      entityType: 'diagnostic_category',
      entityId: Number(resInsert.lastInsertRowid),
      newValue: input,
      ipAddress: req.ip ?? null,
    });
    res.status(201).json({ data: cat });
  } catch (err) {
    next(err);
  }
});

router.get('/', (req, res) => {
  const db = getDb();
  const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
  const toxicityCategory = typeof req.query.toxicityCategory === 'string' ? req.query.toxicityCategory : null;
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  const clauses = ['t.is_active = 1'];
  const params: Array<string | number> = [];

  if (categoryId) {
    clauses.push('t.category_id = ?');
    params.push(categoryId);
  }
  if (toxicityCategory) {
    clauses.push('t.toxicity_category = ?');
    params.push(toxicityCategory);
  }
  if (q) {
    clauses.push('(lower(t.test_name) LIKE ? OR lower(t.test_code) LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }

  const tests = db
    .prepare(
      `SELECT t.*, c.name as category_name, c.code as category_code
       FROM diagnostic_tests t
       JOIN diagnostic_categories c ON c.id = t.category_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY c.display_order ASC, t.id ASC`
    )
    .all(...params) as Array<Record<string, unknown> & { id: number }>;

  const ranges = db
    .prepare(
      `SELECT rr.*, l.name as laboratory_name
       FROM reference_ranges rr
       LEFT JOIN laboratories l ON l.id = rr.laboratory_id
       ORDER BY rr.test_id ASC, rr.sex ASC, rr.age_min_years ASC`
    )
    .all() as Array<Record<string, unknown> & { test_id: number }>;

  const rangesByTest = new Map<number, typeof ranges>();
  for (const r of ranges) {
    const arr = rangesByTest.get(r.test_id) ?? [];
    arr.push(r);
    rangesByTest.set(r.test_id, arr);
  }

  res.json({
    data: tests.map((t) => ({
      ...t,
      referenceRanges: rangesByTest.get(t.id) ?? [],
    })),
  });
});

router.post('/', requireRoles('admin', 'lab_professional'), (req, res, next) => {
  try {
    const schema = z.object({
      categoryId: z.number().int().positive(),
      testName: z.string().trim().min(2).max(120),
      testCode: z.string().trim().min(2).max(40).transform((s) => s.toUpperCase()),
      unit: z.string().trim().min(1).max(40),
      method: z.string().trim().max(120).optional().nullable(),
      description: z.string().trim().max(400).optional().nullable(),
      plausibilityMin: z.number().optional().nullable(),
      plausibilityMax: z.number().optional().nullable(),
      toxicityCategory: z
        .enum(['liver', 'kidney', 'blood', 'cardiac', 'neurological', 'other'])
        .optional()
        .nullable(),
    });
    const input = schema.parse(req.body);
    const db = getDb();
    const resIns = db
      .prepare(
        `INSERT INTO diagnostic_tests (
          category_id, test_name, test_code, unit, method, description,
          plausibility_min, plausibility_max, toxicity_category, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        input.categoryId,
        input.testName,
        input.testCode,
        input.unit,
        input.method ?? null,
        input.description ?? null,
        input.plausibilityMin ?? null,
        input.plausibilityMax ?? null,
        input.toxicityCategory ?? null
      );
    const created = db
      .prepare('SELECT * FROM diagnostic_tests WHERE id = ?')
      .get(Number(resIns.lastInsertRowid));
    recordAudit(db, {
      userId: req.user!.id,
      userRole: req.user!.role,
      action: 'TEST_CREATED',
      entityType: 'diagnostic_test',
      entityId: Number(resIns.lastInsertRowid),
      newValue: input,
      ipAddress: req.ip ?? null,
    });
    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

router.get('/:testId/ranges', (req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT rr.*, l.name as laboratory_name
       FROM reference_ranges rr
       LEFT JOIN laboratories l ON l.id = rr.laboratory_id
       WHERE rr.test_id = ?
       ORDER BY rr.sex ASC, rr.age_min_years ASC`
    )
    .all(Number(req.params.testId));
  res.json({ data: rows });
});

const rangeSchema = z.object({
  laboratoryId: z.number().int().positive().optional().nullable(),
  ageMinYears: z.number().min(0).max(150).default(0),
  ageMaxYears: z.number().min(0).max(150).default(150),
  sex: z.enum(['ALL', 'M', 'F']).default('ALL'),
  lowerLimit: z.number().optional().nullable(),
  upperLimit: z.number().optional().nullable(),
  criticalLow: z.number().optional().nullable(),
  criticalHigh: z.number().optional().nullable(),
  method: z.string().trim().max(120).optional().nullable(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default('2020-01-01'),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
  isDemo: z.boolean().optional(),
});

router.post('/:testId/ranges', requireRoles('admin'), (req, res, next) => {
  try {
    const testId = Number(req.params.testId);
    const input = rangeSchema.parse(req.body);
    const db = getDb();

    const created = withTransaction(db, () => {
      const ins = db
        .prepare(
          `INSERT INTO reference_ranges (
            test_id, laboratory_id, age_min_years, age_max_years, sex,
            lower_limit, upper_limit, critical_low, critical_high, method,
            effective_from, effective_to, is_demo, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          testId,
          input.laboratoryId ?? null,
          input.ageMinYears,
          input.ageMaxYears,
          input.sex,
          input.lowerLimit ?? null,
          input.upperLimit ?? null,
          input.criticalLow ?? null,
          input.criticalHigh ?? null,
          input.method ?? null,
          input.effectiveFrom,
          input.effectiveTo ?? null,
          input.isDemo === false ? 0 : 1,
          input.notes ?? null
        );

      const recalculated = recalculateAnalyticsForRangeChange(db, testId);
      recordAudit(db, {
        userId: req.user!.id,
        userRole: req.user!.role,
        action: 'REFERENCE_RANGE_CREATED',
        entityType: 'reference_range',
        entityId: Number(ins.lastInsertRowid),
        newValue: { ...input, testId, recalculatedResults: recalculated },
        ipAddress: req.ip ?? null,
      });
      return db.prepare('SELECT * FROM reference_ranges WHERE id = ?').get(Number(ins.lastInsertRowid));
    });

    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

router.patch('/ranges/:rangeId', requireRoles('admin'), (req, res, next) => {
  try {
    const rangeId = Number(req.params.rangeId);
    const input = rangeSchema.partial().parse(req.body);
    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM reference_ranges WHERE id = ?')
      .get(rangeId) as { id: number; test_id: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reference range not found.' } });
      return;
    }

    const updated = withTransaction(db, () => {
      db.prepare(
        `UPDATE reference_ranges
         SET laboratory_id = COALESCE(?, laboratory_id),
             age_min_years = COALESCE(?, age_min_years),
             age_max_years = COALESCE(?, age_max_years),
             sex = COALESCE(?, sex),
             lower_limit = COALESCE(?, lower_limit),
             upper_limit = COALESCE(?, upper_limit),
             critical_low = COALESCE(?, critical_low),
             critical_high = COALESCE(?, critical_high),
             method = COALESCE(?, method),
             effective_from = COALESCE(?, effective_from),
             effective_to = COALESCE(?, effective_to),
             notes = COALESCE(?, notes)
         WHERE id = ?`
      ).run(
        input.laboratoryId === undefined ? null : input.laboratoryId,
        input.ageMinYears ?? null,
        input.ageMaxYears ?? null,
        input.sex ?? null,
        input.lowerLimit === undefined ? null : input.lowerLimit,
        input.upperLimit === undefined ? null : input.upperLimit,
        input.criticalLow === undefined ? null : input.criticalLow,
        input.criticalHigh === undefined ? null : input.criticalHigh,
        input.method === undefined ? null : input.method,
        input.effectiveFrom ?? null,
        input.effectiveTo === undefined ? null : input.effectiveTo,
        input.notes === undefined ? null : input.notes,
        rangeId
      );

      const recalculated = recalculateAnalyticsForRangeChange(db, existing.test_id);
      const after = db.prepare('SELECT * FROM reference_ranges WHERE id = ?').get(rangeId);
      recordAudit(db, {
        userId: req.user!.id,
        userRole: req.user!.role,
        action: 'REFERENCE_RANGE_UPDATED',
        entityType: 'reference_range',
        entityId: rangeId,
        previousValue: existing,
        newValue: { after, recalculatedResults: recalculated },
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
