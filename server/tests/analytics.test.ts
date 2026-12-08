import { describe, it, expect, beforeEach } from 'vitest';
import { setupTestApp } from './testHelper.js';
import {
  getDashboardAnalytics,
  getParameterComparisonAndTrends,
  getToxicityAnalysis,
} from '../src/services/analyticsService.js';

describe('Clinical Analytics & Toxicity Engine', () => {
  let db: ReturnType<typeof setupTestApp>['db'];

  beforeEach(() => {
    db = setupTestApp().db;
  });

  it('computes mutually exclusive dashboard counts and accurate percentages', () => {
    const summary = getDashboardAnalytics(db, { patientId: 1 });
    const sumOfParts =
      summary.normalParameters +
      summary.belowRangeCount +
      summary.aboveRangeCount +
      summary.criticalCount +
      summary.unverifiedCount;

    expect(summary.totalInvestigations).toBeGreaterThanOrEqual(sumOfParts);
    expect(summary.applicableVerifiedCount).toBe(
      summary.normalParameters +
        summary.belowRangeCount +
        summary.aboveRangeCount +
        summary.criticalCount
    );
    const expectedPct =
      Math.round((summary.normalParameters / summary.applicableVerifiedCount) * 1000) / 10;
    expect(summary.normalPercentage).toBe(expectedPct);
  });

  it('detects repeated abnormalities and excludes unverified values from toxicity alerts', () => {
    const trends = getParameterComparisonAndTrends(db, { patientId: 1 });
    const alt = trends.find((t) => t.testCode === 'LFT-ALT');
    expect(alt).toBeTruthy();
    expect(alt?.isRepeatedAbnormality).toBe(true);
    expect(alt?.history.length).toBe(3);

    // Patient 3 has verified critical high Potassium (6.2)
    const p3Tox = getToxicityAnalysis(db, 3);
    const potassiumAlert = p3Tox.alerts.find((a) => a.parameterName === 'Potassium');
    expect(potassiumAlert).toBeTruthy();
    expect(potassiumAlert?.alertTier).toBe('critical_alert');

    // Insert an unverified critical-high ALT for Patient 2 and verify it does NOT create a toxicity alert
    const altTest = db.prepare(`SELECT id, unit FROM diagnostic_tests WHERE test_code = 'LFT-ALT'`).get() as {
      id: number;
      unit: string;
    };
    const ordId = Number(
      db
        .prepare(
          `INSERT INTO test_orders (order_code, patient_id, laboratory_id, order_date, status, ordered_by, is_demo)
           VALUES ('ORD-TEST-UNV', 2, 1, '2026-12-06', 'processing', 4, 1)`
        )
        .run().lastInsertRowid
    );
    db.prepare(
      `INSERT INTO test_results (order_id, patient_id, test_id, measured_value, unit, result_status, verification_status, source, entered_by, collection_date, version, is_current, is_demo)
       VALUES (?, 2, ?, 900, ?, 'unverified', 'unverified', 'patient_entered', 5, '2026-12-06', 1, 1, 1)`
    ).run(ordId, altTest.id, altTest.unit);

    const p2Tox = getToxicityAnalysis(db, 2);
    expect(p2Tox.alerts.some((a) => a.parameterName === 'ALT / SGPT')).toBe(false);
    expect(p2Tox.excludedUnverifiedCount).toBeGreaterThanOrEqual(1);
  });
});
