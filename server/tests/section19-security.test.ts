import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { setupTestApp } from './testHelper.js';
import { DEMO_DEV_TOTP_SECRET } from '../src/db/seed.js';
import { generateTotpCode } from '../src/services/mfaService.js';
import { verifyAuditChain } from '../src/services/auditService.js';

describe('Section 19 Acceptance Tests — Patient Editing, RBAC & Developer Security Control', () => {
  let app: ReturnType<typeof setupTestApp>['app'];
  let db: ReturnType<typeof setupTestApp>['db'];

  beforeEach(() => {
    const ctx = setupTestApp();
    app = ctx.app;
    db = ctx.db;
  });

  it('1-5. Creates, edits, persists across logout/login, enforces Patient ID immutability, recalculates ranges on sex/DOB change, and preserves audit history', async () => {
    const adminAgent = request.agent(app);
    await adminAgent
      .post('/api/auth/login')
      .send({ identifier: 'admin@dhms.demo', password: 'DemoAdmin!2026' });

    // 1. Authorized user creates patient
    const createRes = await adminAgent.post('/api/patients').send({
      fullName: 'Karan Malhotra',
      dateOfBirth: '1988-03-20',
      sex: 'M',
      bloodGroup: 'A+',
      contact: '+91-98111-22334',
      email: 'karan@test.demo',
      address: '10 Park Lane, Pune',
    });
    expect(createRes.status).toBe(201);
    const pid = createRes.body.data.id as number;
    const originalCode = createRes.body.data.patient_code as string;

    // 4. Attempt to mutate Patient ID must be rejected
    const badCodeEdit = await adminAgent.patch(`/api/patients/${pid}`).send({
      patientCode: 'PAT-HACKED-999',
    });
    expect(badCodeEdit.status).toBe(400);
    expect(badCodeEdit.body.error.code).toBe('IMMUTABLE_PATIENT_ID');

    // 2. Edit patient details
    const editRes = await adminAgent.patch(`/api/patients/${pid}`).send({
      contact: '+91-99999-88888',
      address: '22 Residency Road, Bengaluru',
    });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.contact).toBe('+91-99999-88888');

    // 3. Logout and log back in — changes persist
    await adminAgent.post('/api/auth/logout');
    const adminAgent2 = request.agent(app);
    await adminAgent2
      .post('/api/auth/login')
      .send({ identifier: 'admin@dhms.demo', password: 'DemoAdmin!2026' });

    const fetched = await adminAgent2.get(`/api/patients/${pid}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.patient.patient_code).toBe(originalCode);
    expect(fetched.body.data.patient.contact).toBe('+91-99999-88888');

    // 5. Previous values remain available in audit history
    const auditRow = db
      .prepare(
        `SELECT previous_value, new_value FROM audit_logs WHERE entity_type = 'patient' AND entity_id = ? AND action = 'PATIENT_UPDATED' ORDER BY id DESC LIMIT 1`
      )
      .get(String(pid)) as { previous_value: string; new_value: string };
    expect(auditRow.previous_value).toContain('+91-98111-22334');
    expect(auditRow.new_value).toContain('+91-99999-88888');

    // Verify audit logs are immutable at DB level (triggers reject UPDATE/DELETE)
    expect(() => {
      db.prepare('DELETE FROM audit_logs WHERE id = 1').run();
    }).toThrow();
    expect(() => {
      db.prepare("UPDATE audit_logs SET action = 'TAMPERED' WHERE id = 1").run();
    }).toThrow();

    // Also verify archiving works with confirmation without deleting records
    const archRes = await adminAgent2.post(`/api/patients/${pid}/archive`).send({
      confirmed: true,
      reason: 'Inactive test archive',
    });
    expect(archRes.status).toBe(200);
    expect(archRes.body.data.status).toBe('archived');
  });

  it('triggers reference-range recalculation when patient sex/DOB changes without altering measured values', async () => {
    const adminAgent = request.agent(app);
    await adminAgent
      .post('/api/auth/login')
      .send({ identifier: 'admin@dhms.demo', password: 'DemoAdmin!2026' });

    // Patient 1 (Aarav) has verified Hemoglobin = 14.6 g/dL (normal for Male 13-17, normal for Female 12-15)
    // Patient 2 (Priya, F) has verified Hemoglobin = 10.6 g/dL. Let's test sex change on Patient 1 with a 15.8 g/dL value:
    const hgbTest = db.prepare(`SELECT id, unit FROM diagnostic_tests WHERE test_code = 'CBC-HGB'`).get() as { id: number; unit: string };
    const labAgent = request.agent(app);
    await labAgent.post('/api/auth/login').send({ identifier: 'lab@dhms.demo', password: 'DemoLab!2026' });

    const resCreate = await labAgent.post('/api/results').send({
      patientId: 1,
      testId: hgbTest.id,
      measuredValue: 15.8,
      unit: hgbTest.unit,
      collectionDate: '2026-12-02',
      verifyImmediately: true,
    });
    expect(resCreate.status).toBe(201);
    expect(resCreate.body.data.result_status).toBe('normal'); // Normal for Male (13-17)

    // Admin updates sex to 'F' (Female HGB upper limit is 15.0)
    const upd = await adminAgent.patch('/api/patients/1').send({ sex: 'F' });
    expect(upd.status).toBe(200);

    const recalculated = db
      .prepare('SELECT measured_value, result_status FROM test_results WHERE id = ?')
      .get(resCreate.body.data.id) as { measured_value: number; result_status: string };
    expect(recalculated.measured_value).toBe(15.8); // Measured value untouched!
    expect(recalculated.result_status).toBe('above_range'); // Reclassified against female range!
  });

  it('6-12. Enforces cross-patient, unassigned-doctor, lab, admin, and anti-escalation boundaries', async () => {
    // 6 & 10. Patient cannot modify another patient or access admin/developer routes
    const patAgent = request.agent(app);
    await patAgent
      .post('/api/auth/login')
      .send({ identifier: 'patient@dhms.demo', password: 'DemoPatient!2026' });

    expect((await patAgent.patch('/api/patients/2').send({ contact: '00000' })).status).toBe(403);
    expect((await patAgent.get('/api/admin/users')).status).toBe(403);
    expect((await patAgent.get('/api/developer/overview')).status).toBe(403);

    // 7. Doctor cannot modify unassigned patient (Patient 6)
    const docAgent = request.agent(app);
    await docAgent
      .post('/api/auth/login')
      .send({ identifier: 'doctor@dhms.demo', password: 'DemoDoctor!2026' });
    expect((await docAgent.patch('/api/patients/6').send({ contact: '00000' })).status).toBe(403);

    // 8. Lab professional cannot access developer settings
    const labAgent = request.agent(app);
    await labAgent
      .post('/api/auth/login')
      .send({ identifier: 'lab@dhms.demo', password: 'DemoLab!2026' });
    expect((await labAgent.get('/api/developer/overview')).status).toBe(403);

    // 9 & 11. Admin cannot access developer secrets/control center or promote anyone to developer
    const adminAgent = request.agent(app);
    await adminAgent
      .post('/api/auth/login')
      .send({ identifier: 'admin@dhms.demo', password: 'DemoAdmin!2026' });

    expect((await adminAgent.get('/api/developer/secrets')).status).toBe(403);
    expect((await adminAgent.get('/api/developer/overview')).status).toBe(403);

    const createDevAttempt = await adminAgent.post('/api/admin/users').send({
      name: 'Rogue Dev',
      email: 'rogue@dhms.demo',
      password: 'Password!1234',
      role: 'developer',
    });
    expect(createDevAttempt.status).toBe(403);

    const promoteAttempt = await adminAgent.patch('/api/admin/users/2').send({
      role: 'developer',
    });
    expect(promoteAttempt.status).toBe(403);

    // 12. Unauthenticated / bypassed request rejected
    expect((await request(app).get('/api/developer/overview')).status).toBe(401);
  });

  it('13-15. Enforces developer MFA, blocks default developer PHI access, supports audited break-glass access, and audits security changes', async () => {
    const devAgent = request.agent(app);

    // Step 1: Developer password login issues MFA challenge — cannot access /api/developer/* yet!
    const loginRes = await devAgent.post('/api/auth/login').send({
      identifier: 'dev@dhms.demo',
      password: 'DevSecOps!2026#Secure',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.mfaRequired).toBe(true);

    // 14. Before MFA verification, developer endpoints reject with 403 MFA_REQUIRED
    const preMfa = await devAgent.get('/api/developer/overview');
    expect(preMfa.status).toBe(403);
    expect(preMfa.body.error.code).toBe('MFA_REQUIRED');

    // Submit invalid TOTP code
    const badMfa = await devAgent.post('/api/auth/mfa/verify').send({ code: '000000' });
    // Note: in the 1-in-1,000,000 chance 000000 is valid, check against generated code
    if (generateTotpCode(DEMO_DEV_TOTP_SECRET) !== '000000') {
      expect(badMfa.status).toBe(401);
    }

    // Submit valid RFC 6238 TOTP code
    const validTotp = generateTotpCode(DEMO_DEV_TOTP_SECRET);
    const mfaRes = await devAgent.post('/api/auth/mfa/verify').send({ code: validTotp });
    expect(mfaRes.status).toBe(200);
    expect(mfaRes.body.data.mfaVerified).toBe(true);

    // 13. Developer can now access Developer Security Control Center
    const ov = await devAgent.get('/api/developer/overview');
    expect(ov.status).toBe(200);
    expect(ov.body.data.auditIntegrity.intact).toBe(true);

    // Secrets endpoint NEVER returns plaintext secrets
    const secRes = await devAgent.get('/api/developer/secrets');
    expect(secRes.status).toBe(200);
    expect(JSON.stringify(secRes.body)).not.toContain('dhms_prod_signing_key_9f83a2');
    expect(secRes.body.data[0].masked_preview).toMatch(/^••••••••/);

    // Developer does NOT have unrestricted access to patient medical records
    const devPhiDenied = await devAgent.get('/api/patients/1');
    expect(devPhiDenied.status).toBe(403);

    // Admin grants time-limited break-glass access for Patient 1 -> now Developer can inspect Patient 1 and it is audited
    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({ identifier: 'admin@dhms.demo', password: 'DemoAdmin!2026' });
    const grantRes = await adminAgent.post('/api/admin/break-glass-grants').send({
      developerEmail: 'dev@dhms.demo',
      patientId: 1,
      reason: 'Investigating reference range calculation incident #104',
      durationHours: 1,
    });
    expect(grantRes.status).toBe(201);

    const devPhiGranted = await devAgent.get('/api/patients/1');
    expect(devPhiGranted.status).toBe(200);

    // 15. Security configuration changes are recorded in audit log & tamper-evident chain stays intact
    const polUpdate = await devAgent
      .patch('/api/developer/policies/session_ttl_hours')
      .send({ policyValue: '8' });
    expect(polUpdate.status).toBe(200);

    const incidents = await devAgent.get('/api/developer/incidents');
    expect(incidents.status).toBe(200);
    expect(
      incidents.body.data.some((i: { action: string }) => i.action === 'SECURITY_POLICY_UPDATED')
    ).toBe(true);
    expect(
      incidents.body.data.some((i: { action: string }) => i.action === 'BREAK_GLASS_PATIENT_VIEWED')
    ).toBe(true);

    const chain = verifyAuditChain(db);
    expect(chain.intact).toBe(true);
  });
});
