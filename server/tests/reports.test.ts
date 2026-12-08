import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { setupTestApp } from './testHelper.js';

describe('Diagnostic Report View & Server-Side PDF Generation', () => {
  let app: ReturnType<typeof setupTestApp>['app'];
  let db: ReturnType<typeof setupTestApp>['db'];

  beforeEach(() => {
    const ctx = setupTestApp();
    app = ctx.app;
    db = ctx.db;
  });

  it('generates downloadable PDF and separates unverified patient-submitted results in report detail', async () => {
    const agent = request.agent(app);
    await agent
      .post('/api/auth/login')
      .send({ identifier: 'patient@dhms.demo', password: 'DemoPatient!2026' });

    const verifiedReport = db
      .prepare(`SELECT id FROM reports WHERE patient_id = 1 AND verification_status = 'verified' LIMIT 1`)
      .get() as { id: number };

    const detailRes = await agent.get(`/api/reports/${verifiedReport.id}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.patient.full_name).toBe('Aarav Sharma');
    expect(detailRes.body.data.verifiedResults.length).toBeGreaterThan(0);

    const pdfRes = await agent.get(`/api/reports/${verifiedReport.id}/pdf`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.subarray(0, 4).toString()).toBe('%PDF');

    const unverifiedReport = db
      .prepare(`SELECT id FROM reports WHERE patient_id = 1 AND verification_status = 'pending' LIMIT 1`)
      .get() as { id: number };
    const unvDetail = await agent.get(`/api/reports/${unverifiedReport.id}`);
    expect(unvDetail.status).toBe(200);
    expect(unvDetail.body.data.verifiedResults.length).toBe(0);
    expect(unvDetail.body.data.unverifiedResults.length).toBeGreaterThan(0);
  });
});
