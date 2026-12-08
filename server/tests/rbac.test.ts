import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { setupTestApp } from './testHelper.js';

describe('Role-Based Access Control & Patient Isolation', () => {
  let app: ReturnType<typeof setupTestApp>['app'];
  let db: ReturnType<typeof setupTestApp>['db'];

  beforeEach(() => {
    const ctx = setupTestApp();
    app = ctx.app;
    db = ctx.db;
  });

  it('isolates patient from other patients records, search, and admin settings', async () => {
    const agent = request.agent(app);
    await agent
      .post('/api/auth/login')
      .send({ identifier: 'patient@dhms.demo', password: 'DemoPatient!2026' });

    // Patient 1 (Aarav) can view own profile (id 1)
    const own = await agent.get('/api/patients/1');
    expect(own.status).toBe(200);

    // Patient 1 cannot view Patient 2 (Priya)
    const other = await agent.get('/api/patients/2');
    expect(other.status).toBe(403);

    // Patient 1 global search for Priya returns zero patient records
    const search = await agent.get('/api/search?q=Priya');
    expect(search.status).toBe(200);
    expect(search.body.data.patients.length).toBe(0);

    // Patient cannot access admin users or audit logs
    const adminUsers = await agent.get('/api/admin/users');
    expect(adminUsers.status).toBe(403);
  });

  it('enforces doctor assignment restrictions', async () => {
    const agent = request.agent(app);
    await agent
      .post('/api/auth/login')
      .send({ identifier: 'doctor@dhms.demo', password: 'DemoDoctor!2026' });

    // Patient 1 is assigned to doctor@dhms.demo
    const assigned = await agent.get('/api/patients/1');
    expect(assigned.status).toBe(200);

    // Patient 6 (Sunita Kulkarni) is assigned ONLY to doctor2@dhms.demo
    const unassigned = await agent.get('/api/patients/6');
    expect(unassigned.status).toBe(403);
  });

  it('prevents doctors and patients from verifying laboratory results', async () => {
    const unverifiedRow = db
      .prepare(`SELECT id FROM test_results WHERE verification_status = 'unverified' LIMIT 1`)
      .get() as { id: number };

    const docAgent = request.agent(app);
    await docAgent
      .post('/api/auth/login')
      .send({ identifier: 'doctor@dhms.demo', password: 'DemoDoctor!2026' });
    const docVerify = await docAgent.post(`/api/results/${unverifiedRow.id}/verify`).send({});
    expect(docVerify.status).toBe(403);

    const patAgent = request.agent(app);
    await patAgent
      .post('/api/auth/login')
      .send({ identifier: 'patient@dhms.demo', password: 'DemoPatient!2026' });
    const patVerify = await patAgent.post(`/api/results/${unverifiedRow.id}/verify`).send({});
    expect(patVerify.status).toBe(403);
  });

  it('blocks unauthorized file attachment downloads', async () => {
    const labAgent = request.agent(app);
    await labAgent
      .post('/api/auth/login')
      .send({ identifier: 'lab@dhms.demo', password: 'DemoLab!2026' });

    // Upload report for Patient 2
    const uploadRes = await labAgent
      .post('/api/reports/upload')
      .field('patientId', '2')
      .field('reportTitle', 'Priya External Report')
      .field('collectionDate', '2026-12-01')
      .attach('file', Buffer.from('%PDF-1.4\nHemoglobin: 11.2'), 'priya.pdf');
    expect(uploadRes.status).toBe(201);
    const attachmentId = uploadRes.body.data.attachment_id;

    // Patient 1 attempts to download Patient 2 attachment
    const pat1 = request.agent(app);
    await pat1
      .post('/api/auth/login')
      .send({ identifier: 'patient@dhms.demo', password: 'DemoPatient!2026' });
    const dlRes = await pat1.get(`/api/reports/attachments/${attachmentId}/download`);
    expect(dlRes.status).toBe(403);
  });
});
