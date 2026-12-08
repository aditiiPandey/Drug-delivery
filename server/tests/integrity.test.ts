import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { setupTestApp } from './testHelper.js';

describe('Data Integrity, Validation, Versioning & Audit Logs', () => {
  let app: ReturnType<typeof setupTestApp>['app'];
  let db: ReturnType<typeof setupTestApp>['db'];

  beforeEach(() => {
    const ctx = setupTestApp();
    app = ctx.app;
    db = ctx.db;
  });

  it('rejects unit mismatches, implausible values, and duplicate entries for same date', async () => {
    const labAgent = request.agent(app);
    await labAgent
      .post('/api/auth/login')
      .send({ identifier: 'lab@dhms.demo', password: 'DemoLab!2026' });

    const hgb = db.prepare(`SELECT id FROM diagnostic_tests WHERE test_code = 'CBC-HGB'`).get() as {
      id: number;
    };

    // Unit mismatch
    const badUnit = await labAgent.post('/api/results').send({
      patientId: 1,
      testId: hgb.id,
      measuredValue: 14.0,
      unit: 'mg/L',
      collectionDate: '2026-12-04',
    });
    expect(badUnit.status).toBe(400);
    expect(badUnit.body.error.code).toBe('UNIT_MISMATCH');

    // Implausible value
    const implausible = await labAgent.post('/api/results').send({
      patientId: 1,
      testId: hgb.id,
      measuredValue: 95,
      unit: 'g/dL',
      collectionDate: '2026-12-04',
    });
    expect(implausible.status).toBe(400);
    expect(implausible.body.error.code).toBe('IMPLAUSIBLE_VALUE');

    // Valid creation
    const valid = await labAgent.post('/api/results').send({
      patientId: 1,
      testId: hgb.id,
      measuredValue: 14.2,
      unit: 'g/dL',
      collectionDate: '2026-12-04',
    });
    expect(valid.status).toBe(201);

    // Duplicate for same patient + test + collection date
    const dup = await labAgent.post('/api/results').send({
      patientId: 1,
      testId: hgb.id,
      measuredValue: 14.3,
      unit: 'g/dL',
      collectionDate: '2026-12-04',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_RESULT');
  });

  it('preserves historical result versions and writes immutable audit logs on correction', async () => {
    const labAgent = request.agent(app);
    await labAgent
      .post('/api/auth/login')
      .send({ identifier: 'lab@dhms.demo', password: 'DemoLab!2026' });

    const existing = db
      .prepare(`SELECT id, measured_value FROM test_results WHERE patient_id = 1 AND is_current = 1 LIMIT 1`)
      .get() as { id: number; measured_value: number };

    const corr = await labAgent.post(`/api/results/${existing.id}/correct`).send({
      measuredValue: existing.measured_value + 0.4,
      reason: 'Analyzer rerun verification',
    });
    expect(corr.status).toBe(201);
    expect(corr.body.data.version).toBe(2);
    expect(corr.body.data.supersedes_result_id).toBe(existing.id);

    const oldRow = db
      .prepare('SELECT is_current, verification_status, measured_value FROM test_results WHERE id = ?')
      .get(existing.id) as { is_current: number; verification_status: string; measured_value: number };
    expect(oldRow.is_current).toBe(0);
    expect(oldRow.verification_status).toBe('superseded');
    expect(oldRow.measured_value).toBe(existing.measured_value);

    const audit = db
      .prepare(`SELECT * FROM audit_logs WHERE action = 'RESULT_CORRECTED' AND entity_id = ?`)
      .get(String(corr.body.data.id));
    expect(audit).toBeTruthy();
  });

  it('rolls back entire batch transaction if a later test item fails validation', async () => {
    const labAgent = request.agent(app);
    await labAgent
      .post('/api/auth/login')
      .send({ identifier: 'lab@dhms.demo', password: 'DemoLab!2026' });

    const hgb = db.prepare(`SELECT id, unit FROM diagnostic_tests WHERE test_code = 'CBC-HGB'`).get() as { id: number; unit: string };
    const wbc = db.prepare(`SELECT id, unit FROM diagnostic_tests WHERE test_code = 'CBC-WBC'`).get() as { id: number; unit: string };

    const countBefore = (db.prepare('SELECT COUNT(*) as cnt FROM test_results WHERE patient_id = 5').get() as { cnt: number }).cnt;

    const failedBatch = await labAgent.post('/api/results/batch').send({
      patientId: 5,
      collectionDate: '2026-12-07',
      items: [
        { testId: hgb.id, measuredValue: 13.0, unit: hgb.unit },
        { testId: wbc.id, measuredValue: 7000, unit: 'invalid-unit' }, // Fails unit validation
      ],
    });
    expect(failedBatch.status).toBe(400);

    const countAfter = (db.prepare('SELECT COUNT(*) as cnt FROM test_results WHERE patient_id = 5').get() as { cnt: number }).cnt;
    expect(countAfter).toBe(countBefore);
  });
});
