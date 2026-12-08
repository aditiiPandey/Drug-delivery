import type { DatabaseSync } from 'node:sqlite';
import type { ResultStatus, ToxicityCategory } from '../types/domain.js';

export interface DashboardSummary {
  totalInvestigations: number;
  previousPeriodInvestigations: number;
  normalParameters: number;
  applicableVerifiedCount: number;
  normalPercentage: number;
  belowRangeCount: number;
  aboveRangeCount: number;
  criticalCount: number;
  unverifiedCount: number;
  pendingReportsCount: number;
  recentReportsCount: number;
  statusDistribution: Array<{
    key: 'normal' | 'below_range' | 'above_range' | 'critical' | 'pending' | 'unverified';
    label: string;
    count: number;
  }>;
}

export function getDashboardAnalytics(
  db: DatabaseSync,
  params: {
    patientId: number;
    fromDate?: string;
    toDate?: string;
  }
): DashboardSummary {
  const dateClauses: string[] = [];
  const baseParams: Array<string | number> = [params.patientId];
  if (params.fromDate) {
    dateClauses.push('r.collection_date >= ?');
    baseParams.push(params.fromDate);
  }
  if (params.toDate) {
    dateClauses.push('r.collection_date <= ?');
    baseParams.push(params.toDate);
  }
  const dateSql = dateClauses.length ? `AND ${dateClauses.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT r.id, r.result_status, r.verification_status, r.collection_date
       FROM test_results r
       WHERE r.patient_id = ?
         AND r.is_current = 1
         AND r.verification_status NOT IN ('rejected', 'superseded')
         ${dateSql}`
    )
    .all(...baseParams) as Array<{
    id: number;
    result_status: ResultStatus;
    verification_status: string;
    collection_date: string;
  }>;

  let normalParameters = 0;
  let belowRangeCount = 0;
  let aboveRangeCount = 0;
  let criticalCount = 0;
  let unverifiedCount = 0;
  let applicableVerifiedCount = 0;

  // Each current result has exactly ONE primary classification — zero double counting
  for (const r of rows) {
    if (r.verification_status !== 'verified' || r.result_status === 'unverified') {
      unverifiedCount++;
      continue;
    }
    if (r.result_status === 'no_applicable_range') {
      continue;
    }
    applicableVerifiedCount++;
    if (r.result_status === 'normal') normalParameters++;
    else if (r.result_status === 'below_range') belowRangeCount++;
    else if (r.result_status === 'above_range') aboveRangeCount++;
    else if (r.result_status === 'critical_low' || r.result_status === 'critical_high') {
      criticalCount++;
    }
  }

  const normalPercentage =
    applicableVerifiedCount > 0
      ? Math.round((normalParameters / applicableVerifiedCount) * 1000) / 10
      : 0;

  // Previous period count comparison (if date range provided, look back same duration; else previous 90 days vs prior 90 days)
  let previousPeriodInvestigations = 0;
  if (params.fromDate && params.toDate) {
    const startMs = new Date(`${params.fromDate}T00:00:00Z`).getTime();
    const endMs = new Date(`${params.toDate}T00:00:00Z`).getTime();
    const spanMs = Math.max(24 * 60 * 60 * 1000, endMs - startMs);
    const prevTo = new Date(startMs - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const prevFrom = new Date(startMs - spanMs - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const prevRow = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM test_results
         WHERE patient_id = ? AND is_current = 1
           AND verification_status NOT IN ('rejected', 'superseded')
           AND collection_date >= ? AND collection_date <= ?`
      )
      .get(params.patientId, prevFrom, prevTo) as { cnt: number };
    previousPeriodInvestigations = prevRow?.cnt ?? 0;
  } else {
    const latestRow = db
      .prepare(
        `SELECT MAX(collection_date) as max_date FROM test_results
         WHERE patient_id = ? AND is_current = 1`
      )
      .get(params.patientId) as { max_date: string | null };
    if (latestRow?.max_date) {
      const latestMs = new Date(`${latestRow.max_date}T00:00:00Z`).getTime();
      const cutoff = new Date(latestMs - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const prevRow = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM test_results
           WHERE patient_id = ? AND is_current = 1
             AND verification_status NOT IN ('rejected', 'superseded')
             AND collection_date < ?`
        )
        .get(params.patientId, cutoff) as { cnt: number };
      previousPeriodInvestigations = prevRow?.cnt ?? 0;
    }
  }

  const pendingReportRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM reports
       WHERE patient_id = ? AND verification_status != 'verified'`
    )
    .get(params.patientId) as { cnt: number };
  const recentReportRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM reports WHERE patient_id = ?`)
    .get(params.patientId) as { cnt: number };
  const pendingOrdersRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM test_orders
       WHERE patient_id = ? AND status IN ('ordered', 'collected', 'processing')`
    )
    .get(params.patientId) as { cnt: number };

  const pendingReportsCount = pendingReportRow?.cnt ?? 0;
  const recentReportsCount = recentReportRow?.cnt ?? 0;
  const pendingCount = pendingOrdersRow?.cnt ?? 0;

  return {
    totalInvestigations: rows.length,
    previousPeriodInvestigations,
    normalParameters,
    applicableVerifiedCount,
    normalPercentage,
    belowRangeCount,
    aboveRangeCount,
    criticalCount,
    unverifiedCount,
    pendingReportsCount,
    recentReportsCount,
    statusDistribution: [
      { key: 'normal', label: 'Normal', count: normalParameters },
      { key: 'below_range', label: 'Below range', count: belowRangeCount },
      { key: 'above_range', label: 'Above range', count: aboveRangeCount },
      { key: 'critical', label: 'Critical', count: criticalCount },
      { key: 'pending', label: 'Pending orders', count: pendingCount },
      { key: 'unverified', label: 'Unverified', count: unverifiedCount },
    ],
  };
}

export function getParameterComparisonAndTrends(
  db: DatabaseSync,
  params: {
    patientId: number;
    categoryId?: number;
    testId?: number;
    fromDate?: string;
    toDate?: string;
    includeUnverified?: boolean;
  }
) {
  const filters: string[] = [
    'r.patient_id = ?',
    'r.is_current = 1',
    "r.verification_status NOT IN ('rejected', 'superseded')",
  ];
  const args: Array<string | number> = [params.patientId];

  if (!params.includeUnverified) {
    filters.push("r.verification_status = 'verified'");
  }
  if (params.categoryId) {
    filters.push('t.category_id = ?');
    args.push(params.categoryId);
  }
  if (params.testId) {
    filters.push('r.test_id = ?');
    args.push(params.testId);
  }
  if (params.fromDate) {
    filters.push('r.collection_date >= ?');
    args.push(params.fromDate);
  }
  if (params.toDate) {
    filters.push('r.collection_date <= ?');
    args.push(params.toDate);
  }

  const rows = db
    .prepare(
      `SELECT r.id, r.test_id, r.measured_value, r.unit, r.result_status,
              r.verification_status, r.source, r.collection_date, r.version,
              t.test_name, t.test_code, t.decimal_places, t.category_id, t.toxicity_category,
              c.name as category_name,
              rr.lower_limit, rr.upper_limit, rr.critical_low, rr.critical_high, rr.notes as range_notes
       FROM test_results r
       JOIN diagnostic_tests t ON t.id = r.test_id
       JOIN diagnostic_categories c ON c.id = t.category_id
       LEFT JOIN reference_ranges rr ON rr.id = r.reference_range_id
       WHERE ${filters.join(' AND ')}
       ORDER BY r.collection_date ASC, r.id ASC`
    )
    .all(...args) as Array<{
    id: number;
    test_id: number;
    measured_value: number;
    unit: string;
    result_status: ResultStatus;
    verification_status: string;
    source: string;
    collection_date: string;
    version: number;
    test_name: string;
    test_code: string;
    decimal_places: number;
    category_id: number;
    toxicity_category: ToxicityCategory | null;
    category_name: string;
    lower_limit: number | null;
    upper_limit: number | null;
    critical_low: number | null;
    critical_high: number | null;
    range_notes: string | null;
  }>;

  // Group by test_id to compute latest, previous, delta, repeated abnormalities, newly abnormal
  const byTest = new Map<number, typeof rows>();
  for (const row of rows) {
    const list = byTest.get(row.test_id) ?? [];
    list.push(row);
    byTest.set(row.test_id, list);
  }

  const comparisons: Array<{
    testId: number;
    testName: string;
    testCode: string;
    categoryName: string;
    unit: string;
    currentValue: number;
    previousValue: number | null;
    delta: number | null;
    deltaPercent: number | null;
    lowerLimit: number | null;
    upperLimit: number | null;
    criticalLow: number | null;
    criticalHigh: number | null;
    resultStatus: ResultStatus;
    verificationStatus: string;
    collectionDate: string;
    previousDate: string | null;
    isRepeatedAbnormality: boolean;
    isNewlyAbnormal: boolean;
    history: Array<{
      id: number;
      collectionDate: string;
      measuredValue: number;
      resultStatus: ResultStatus;
      lowerLimit: number | null;
      upperLimit: number | null;
    }>;
  }> = [];

  for (const [testId, series] of byTest.entries()) {
    const latest = series[series.length - 1];
    const previous = series.length >= 2 ? series[series.length - 2] : null;
    const delta = previous ? Number((latest.measured_value - previous.measured_value).toFixed(3)) : null;
    const deltaPercent =
      previous && previous.measured_value !== 0
        ? Number((((latest.measured_value - previous.measured_value) / previous.measured_value) * 100).toFixed(1))
        : null;

    const isAbnormal = (s: ResultStatus) =>
      s === 'below_range' || s === 'above_range' || s === 'critical_low' || s === 'critical_high';

    const abnormalCount = series.filter((s) => isAbnormal(s.result_status)).length;
    const isRepeatedAbnormality = abnormalCount >= 2 && isAbnormal(latest.result_status);
    const isNewlyAbnormal =
      isAbnormal(latest.result_status) && (!previous || previous.result_status === 'normal');

    comparisons.push({
      testId,
      testName: latest.test_name,
      testCode: latest.test_code,
      categoryName: latest.category_name,
      unit: latest.unit,
      currentValue: latest.measured_value,
      previousValue: previous ? previous.measured_value : null,
      delta,
      deltaPercent,
      lowerLimit: latest.lower_limit,
      upperLimit: latest.upper_limit,
      criticalLow: latest.critical_low,
      criticalHigh: latest.critical_high,
      resultStatus: latest.result_status,
      verificationStatus: latest.verification_status,
      collectionDate: latest.collection_date,
      previousDate: previous ? previous.collection_date : null,
      isRepeatedAbnormality,
      isNewlyAbnormal,
      history: series.map((s) => ({
        id: s.id,
        collectionDate: s.collection_date,
        measuredValue: s.measured_value,
        resultStatus: s.result_status,
        lowerLimit: s.lower_limit,
        upperLimit: s.upper_limit,
      })),
    });
  }

  return comparisons;
}

const TOXICITY_CATEGORY_META: Record<
  ToxicityCategory,
  { label: string; description: string }
> = {
  liver: {
    label: 'Liver Toxicity Indicators',
    description: 'Hepatic enzymes, bilirubin, and synthetic function parameters.',
  },
  kidney: {
    label: 'Kidney Toxicity Indicators',
    description: 'Renal filtration, nitrogenous waste, and electrolyte balance markers.',
  },
  blood: {
    label: 'Blood Toxicity Indicators',
    description: 'Hematologic cell lineages and oxygen-carrying parameters.',
  },
  cardiac: {
    label: 'Cardiac Toxicity Indicators',
    description: 'Myocardial injury and hemodynamic stress biomarkers.',
  },
  neurological: {
    label: 'Neurological Toxicity Indicators',
    description: 'Configurable clinically validated laboratory and metabolic neuro-risk parameters.',
  },
  other: {
    label: 'Other Toxicity Indicators',
    description: 'Exposure-related investigations and supplementary monitoring parameters.',
  },
};

export function getToxicityAnalysis(db: DatabaseSync, patientId: number) {
  // ONLY verified results may ever participate in toxicity flags/alerts
  const comparisons = getParameterComparisonAndTrends(db, {
    patientId,
    includeUnverified: false,
  });

  const configuredTests = db
    .prepare(
      `SELECT id, test_name, test_code, unit, toxicity_category
       FROM diagnostic_tests
       WHERE is_active = 1 AND toxicity_category IS NOT NULL`
    )
    .all() as Array<{
    id: number;
    test_name: string;
    test_code: string;
    unit: string;
    toxicity_category: ToxicityCategory;
  }>;

  const unverifiedToxicityCountRow = db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM test_results r
       JOIN diagnostic_tests t ON t.id = r.test_id
       WHERE r.patient_id = ?
         AND r.is_current = 1
         AND r.verification_status != 'verified'
         AND r.verification_status NOT IN ('rejected', 'superseded')
         AND t.toxicity_category IS NOT NULL`
    )
    .get(patientId) as { cnt: number };

  const assessments = db
    .prepare(
      `SELECT ta.*, u.name as reviewer_name
       FROM toxicity_assessments ta
       LEFT JOIN users u ON u.id = ta.reviewed_by
       WHERE ta.patient_id = ?
       ORDER BY ta.assessment_date DESC, ta.id DESC`
    )
    .all(patientId) as Array<{
    id: number;
    patient_id: number;
    category: ToxicityCategory;
    assessment_date: string;
    related_result_ids: string;
    review_status: string;
    clinical_notes: string | null;
    reviewed_by: number | null;
    reviewer_name: string | null;
    reviewed_at: string | null;
  }>;

  const testCategoryMap = new Map<number, ToxicityCategory>();
  for (const ct of configuredTests) {
    testCategoryMap.set(ct.id, ct.toxicity_category);
  }

  const categories: ToxicityCategory[] = [
    'liver',
    'kidney',
    'blood',
    'cardiac',
    'neurological',
    'other',
  ];

  const categorySummaries = categories.map((cat) => {
    const catTests = configuredTests.filter((t) => t.toxicity_category === cat);
    const catResults = comparisons.filter((c) => testCategoryMap.get(c.testId) === cat);
    const abnormalResults = catResults.filter(
      (c) =>
        c.resultStatus === 'below_range' ||
        c.resultStatus === 'above_range' ||
        c.resultStatus === 'critical_low' ||
        c.resultStatus === 'critical_high'
    );
    const latestDate =
      catResults.length > 0
        ? catResults.map((r) => r.collectionDate).sort().slice(-1)[0]
        : null;
    const latestAssessment = assessments.find((a) => a.category === cat) ?? null;

    return {
      category: cat,
      label: TOXICITY_CATEGORY_META[cat].label,
      description: TOXICITY_CATEGORY_META[cat].description,
      configuredBiomarkerCount: catTests.length,
      evaluatedBiomarkerCount: catResults.length,
      abnormalVerifiedCount: abnormalResults.length,
      latestResultDate: latestDate,
      reviewStatus: latestAssessment?.review_status ?? (abnormalResults.length > 0 ? 'pending_review' : 'reviewed'),
      latestAssessment,
      biomarkers: catResults,
    };
  });

  // Build Clinical Review Alerts strictly from VERIFIED results
  const alerts: Array<{
    resultId: number;
    testId: number;
    parameterName: string;
    category: ToxicityCategory;
    measuredValue: number;
    unit: string;
    lowerLimit: number | null;
    upperLimit: number | null;
    criticalLow: number | null;
    criticalHigh: number | null;
    alertTier: 'critical_alert' | 'clinically_significant' | 'outside_range';
    reasons: string[];
    collectionDate: string;
    verificationStatus: 'verified';
  }> = [];

  for (const item of comparisons) {
    const cat = testCategoryMap.get(item.testId);
    if (!cat) continue;
    const isOutOfRange =
      item.resultStatus === 'below_range' ||
      item.resultStatus === 'above_range' ||
      item.resultStatus === 'critical_low' ||
      item.resultStatus === 'critical_high';
    if (!isOutOfRange) continue;

    const reasons: string[] = [];
    let alertTier: 'critical_alert' | 'clinically_significant' | 'outside_range' = 'outside_range';

    if (item.resultStatus === 'critical_low' || item.resultStatus === 'critical_high') {
      alertTier = 'critical_alert';
      reasons.push(
        item.resultStatus === 'critical_high'
          ? 'Exceeds configured critical high threshold'
          : 'Below configured critical low threshold'
      );
    } else {
      reasons.push(
        item.resultStatus === 'above_range'
          ? 'Above configured laboratory reference interval'
          : 'Below configured laboratory reference interval'
      );
    }

    if (item.isRepeatedAbnormality) {
      if (alertTier === 'outside_range') alertTier = 'clinically_significant';
      reasons.push('Repeated abnormality across consecutive verified investigations');
    }

    if (item.deltaPercent !== null && Math.abs(item.deltaPercent) >= 25) {
      if (alertTier === 'outside_range') alertTier = 'clinically_significant';
      reasons.push(`Rapid interval change (${item.deltaPercent > 0 ? '+' : ''}${item.deltaPercent}% vs prior measurement)`);
    }

    const latestHist = item.history[item.history.length - 1];
    alerts.push({
      resultId: latestHist.id,
      testId: item.testId,
      parameterName: item.testName,
      category: cat,
      measuredValue: item.currentValue,
      unit: item.unit,
      lowerLimit: item.lowerLimit,
      upperLimit: item.upperLimit,
      criticalLow: item.criticalLow,
      criticalHigh: item.criticalHigh,
      alertTier,
      reasons,
      collectionDate: item.collectionDate,
      verificationStatus: 'verified',
    });
  }

  alerts.sort((a, b) => {
    const rank = { critical_alert: 0, clinically_significant: 1, outside_range: 2 };
    return rank[a.alertTier] - rank[b.alertTier];
  });

  return {
    categories: categorySummaries,
    alerts,
    assessments,
    excludedUnverifiedCount: unverifiedToxicityCountRow?.cnt ?? 0,
    disclaimer:
      'Laboratory indicators flag abnormal patterns for clinical review only. This system does not diagnose toxicity or establish causality.',
  };
}
