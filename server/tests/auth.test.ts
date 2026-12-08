import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { setupTestApp } from './testHelper.js';

describe('Authentication & Session Security', () => {
  let app: ReturnType<typeof setupTestApp>['app'];
  let db: ReturnType<typeof setupTestApp>['db'];

  beforeEach(() => {
    const ctx = setupTestApp();
    app = ctx.app;
    db = ctx.db;
  });

  it('registers a new patient with mandatory DOB and sex and hashes password', async () => {
    const res = await request(app).post('/api/auth/register').send({
      fullName: 'Riya Sen',
      dateOfBirth: '1993-04-12',
      sex: 'F',
      bloodGroup: 'A+',
      email: 'riya.sen@test.demo',
      phone: '+91-9900011122',
      password: 'StrongPassword!99',
    });

    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('patient');
    expect(res.body.data.patientCode).toMatch(/^PAT-/);

    const row = db
      .prepare('SELECT password_hash FROM users WHERE email = ?')
      .get('riya.sen@test.demo') as { password_hash: string };
    expect(row.password_hash).not.toBe('StrongPassword!99');
    expect(row.password_hash.startsWith('$2')).toBe(true);
  });

  it('rejects invalid credentials and sets HTTP-only session cookie on valid login', async () => {
    const bad = await request(app).post('/api/auth/login').send({
      identifier: 'lab@dhms.demo',
      password: 'WrongPassword!',
    });
    expect(bad.status).toBe(401);

    const good = await request(app).post('/api/auth/login').send({
      identifier: 'lab@dhms.demo',
      password: 'DemoLab!2026',
    });
    expect(good.status).toBe(200);
    expect(good.body.data.user.role).toBe('lab_professional');
    expect(good.headers['set-cookie']?.[0]).toContain('HttpOnly');
  });

  it('rejects expired sessions', async () => {
    const agent = request.agent(app);
    await agent
      .post('/api/auth/login')
      .send({ identifier: 'doctor@dhms.demo', password: 'DemoDoctor!2026' });

    // Force session expiration in DB
    db.prepare(`UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z'`).run();

    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(401);
    expect(meRes.body.error.code).toBe('SESSION_EXPIRED');
  });
});
