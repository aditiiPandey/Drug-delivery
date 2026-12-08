import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { setupTestApp } from './testHelper.js';

describe('Mandatory 19-Step End-to-End Diagnostic Workflow', () => {
  let app: ReturnType<typeof setupTestApp>['app'];
  let db: ReturnType<typeof setupTestApp>['db'];

  beforeEach(() => {
    const ctx = setupTestApp();
    app = ctx.app;
    db = ctx.db;
  });

  it('executes steps 1 through 19 end-to-end without gaps', async () => {
    // 1. Register a new patient (Female, 1990-06-15 -> Age 36 in 2026)
    const regRes = await request(app).post('/api/auth/register').send({
      fullName: 'Neha Chawla',
      dateOfBirth: '1990-06-15',
      sex: 'F',
      bloodGroup: 'B+',
      email: 'neha.chawla@e2e.test',
      phone: '+91-9876500001',
      password: 'NehaPassword!2026',
    });
    expect(regRes.status).toBe(201);
    const patientId = regRes.body.data.user.patientId as number;

    // 2. Log in as a Laboratory Professional
    const labAgent = request.agent(app);
    const labLogin = await labAgent.post('/api/auth/login').send({
      identifier: 'lab@dhms.demo',
      password: 'DemoLab!2026',
    });
    expect(labLogin.status).toBe(200);

    // 3. Select that patient
    const patProfile = await labAgent.get(`/api/patients/${patientId}`);
    expect(patProfile.status).toBe(200);
    expect(patProfile.body.data.patient.full_name).toBe('Neha Chawla');

    // 4-6. Create a CBC investigation with multiple CBC results including 1 intentionally abnormal value
    const hgb = db.prepare(`SELECT id, unit FROM diagnostic_tests WHERE test_code = 'CBC-HGB'`).get() as { id: number; unit: string };
    const wbc = db.prepare(`SELECT id, unit FROM diagnostic_tests WHERE test_code = 'CBC-WBC'`).get() as { id: number; unit: string };
    const plt = db.prepare(`SELECT id, unit FROM diagnostic_tests WHERE test_code = 'CBC-PLT'`).get() as { id: number; unit: string };
    const cbcCat = db.prepare(`SELECT id FROM diagnostic_categories WHERE code = 'CBC'`).get() as { id: number };

    const batchRes = await labAgent.post('/api/results/batch').send({
      patientId,
      categoryId: cbcCat.id,
      collectionDate: '2026-12-01',
      verifyImmediately: true,
      items: [
        { testId: hgb.id, measuredValue: 9.4, unit: hgb.unit }, // Intentionally below female range (12.0 - 15.0)
        { testId: wbc.id, measuredValue: 7200, unit: wbc.unit }, // Normal
        { testId: plt.id, measuredValue: 260, unit: plt.unit }, // Normal
      ],
    });
    expect(batchRes.status).toBe(201);

    // 7-8. Verify correct female adult reference interval (12.0 - 15.0) applied & stored
    const storedHgb = batchRes.body.data.results.find((r: { test_id: number }) => r.test_id === hgb.id);
    expect(storedHgb.result_status).toBe('below_range');
    const appliedRange = db
      .prepare('SELECT sex, lower_limit, upper_limit FROM reference_ranges WHERE id = ?')
      .get(storedHgb.reference_range_id) as { sex: string; lower_limit: number; upper_limit: number };
    expect(appliedRange.sex).toBe('F');
    expect(appliedRange.lower_limit).toBe(12.0);
    expect(appliedRange.upper_limit).toBe(15.0);

    // 9-10. Verify dashboard counters update & abnormality appears in diagnostic activity table
    const dashRes = await labAgent.get(`/api/dashboard?patientId=${patientId}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.summary.totalInvestigations).toBe(3);
    expect(dashRes.body.data.summary.normalParameters).toBe(2);
    expect(dashRes.body.data.summary.belowRangeCount).toBe(1);
    const hgbActivity = dashRes.body.data.recentActivity.find((a: { test_code: string }) => a.test_code === 'CBC-HGB');
    expect(hgbActivity.result_status).toBe('below_range');

    // 11. Verify historical trend chart displays the new point
    const analyticsRes = await labAgent.get(`/api/analytics?patientId=${patientId}`);
    expect(analyticsRes.status).toBe(200);
    const hgbTrend = analyticsRes.body.data.comparisons.find((c: { testCode: string }) => c.testCode === 'CBC-HGB');
    expect(hgbTrend.history.length).toBe(1);
    expect(hgbTrend.history[0].measuredValue).toBe(9.4);

    // 12-14. Verify report generated & PDF downloads cleanly with patient, reference interval, and flag
    const reportId = batchRes.body.data.report.id as number;
    const rptDetail = await labAgent.get(`/api/reports/${reportId}`);
    expect(rptDetail.status).toBe(200);
    expect(rptDetail.body.data.verifiedResults[0].reference_interval).toContain('12');
    expect(rptDetail.body.data.verifiedResults[0].result_status).toBe('below_range');

    const pdfRes = await labAgent.get(`/api/reports/${reportId}/pdf`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.body.subarray(0, 4).toString()).toBe('%PDF');

    // 15. Submit another result (ALT = 185 U/L, liver toxicity marker) as the Patient
    const patientAgent = request.agent(app);
    await patientAgent.post('/api/auth/login').send({
      identifier: 'neha.chawla@e2e.test',
      password: 'NehaPassword!2026',
    });

    const alt = db.prepare(`SELECT id, unit FROM diagnostic_tests WHERE test_code = 'LFT-ALT'`).get() as { id: number; unit: string };
    const patSubmit = await patientAgent.post('/api/results').send({
      patientId,
      testId: alt.id,
      measuredValue: 185,
      unit: alt.unit,
      collectionDate: '2026-12-03',
    });
    expect(patSubmit.status).toBe(201);

    // 16. Confirm it remains unverified
    expect(patSubmit.body.data.verification_status).toBe('unverified');
    expect(patSubmit.body.data.result_status).toBe('unverified');

    // 17. Confirm unverified result does NOT trigger toxicity flags
    const toxBefore = await patientAgent.get(`/api/toxicity?patientId=${patientId}`);
    expect(toxBefore.status).toBe(200);
    expect(toxBefore.body.data.alerts.some((a: { parameterName: string }) => a.parameterName === 'ALT / SGPT')).toBe(false);
    expect(toxBefore.body.data.excludedUnverifiedCount).toBe(1);

    // 18. Verify it as Laboratory Professional
    const verifyRes = await labAgent
      .post(`/api/results/${patSubmit.body.data.id}/verify`)
      .send({ action: 'verify' });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.verification_status).toBe('verified');
    expect(verifyRes.body.data.result_status).toBe('above_range');

    // 19. Confirm eligible analytics & toxicity alerts update only after verification
    const toxAfter = await labAgent.get(`/api/toxicity?patientId=${patientId}`);
    expect(toxAfter.status).toBe(200);
    expect(toxAfter.body.data.alerts.some((a: { parameterName: string }) => a.parameterName === 'ALT / SGPT')).toBe(true);
    expect(toxAfter.body.data.excludedUnverifiedCount).toBe(0);
  });
});
