import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';
import type { AuthUser, Sex, UserRole, UserStatus } from '../types/domain.js';
import { recordAudit } from './auditService.js';
import { withTransaction } from '../db/connection.js';
import { verifyTotpCode } from './mfaService.js';
import { getSecurityPolicyValue } from './permissionService.js';

const BCRYPT_ROUNDS = 12;

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export function hashToken(token: string): string {
  return crypto.createHmac('sha256', env.sessionSecret).update(token).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export interface RegisterPatientInput {
  fullName: string;
  dateOfBirth: string;
  sex: Sex;
  bloodGroup?: string | null;
  email: string;
  phone: string;
  password: string;
  address?: string | null;
  ipAddress?: string | null;
}

export function registerPatientAccount(
  db: DatabaseSync,
  input: RegisterPatientInput
): { user: AuthUser; patientCode: string } {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = db
    .prepare('SELECT id FROM users WHERE lower(email) = ?')
    .get(normalizedEmail) as { id: number } | undefined;

  if (existing) {
    const err = new Error('An account with this email already exists.') as Error & {
      statusCode?: number;
      code?: string;
    };
    err.statusCode = 409;
    err.code = 'EMAIL_EXISTS';
    throw err;
  }

  return withTransaction(db, () => {
    const passwordHash = hashPassword(input.password);
    const userInsert = db.prepare(`
      INSERT INTO users (name, email, phone, password_hash, role, laboratory_id, status)
      VALUES (?, ?, ?, ?, 'patient', NULL, 'active')
    `);
    const userRes = userInsert.run(
      input.fullName.trim(),
      normalizedEmail,
      input.phone.trim(),
      passwordHash
    );
    const userId = Number(userRes.lastInsertRowid);

    const year = new Date().getUTCFullYear();
    const countRow = db
      .prepare('SELECT COUNT(*) as cnt FROM patients')
      .get() as { cnt: number };
    const seq = String((countRow?.cnt ?? 0) + 1).padStart(4, '0');
    const patientCode = `PAT-${year}-${seq}-${crypto.randomInt(10, 99)}`;

    const patientInsert = db.prepare(`
      INSERT INTO patients (user_id, patient_code, full_name, date_of_birth, sex, blood_group, contact, email, address, status, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0)
    `);
    const patRes = patientInsert.run(
      userId,
      patientCode,
      input.fullName.trim(),
      input.dateOfBirth,
      input.sex,
      input.bloodGroup?.trim() || null,
      input.phone.trim(),
      normalizedEmail,
      input.address?.trim() || null
    );
    const patientId = Number(patRes.lastInsertRowid);

    recordAudit(db, {
      userId,
      userRole: 'patient',
      action: 'PATIENT_REGISTERED',
      entityType: 'patient',
      entityId: patientId,
      newValue: { patientCode, email: normalizedEmail, sex: input.sex },
      ipAddress: input.ipAddress ?? null,
    });

    return {
      user: {
        id: userId,
        name: input.fullName.trim(),
        email: normalizedEmail,
        phone: input.phone.trim(),
        role: 'patient',
        laboratoryId: null,
        patientId,
        status: 'active',
      },
      patientCode,
    };
  });
}

export function createSession(
  db: DatabaseSync,
  userId: number,
  ipAddress: string | null,
  userAgent: string | null,
  ttlHours = env.sessionTtlHours,
  mfaVerified = true
): { sessionId: number; token: string; expiresAt: string } {
  const token = generateOpaqueToken(32);
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();

  const res = db
    .prepare(`
      INSERT INTO sessions (user_id, token_hash, ip_address, user_agent, mfa_verified, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(userId, tokenHash, ipAddress, userAgent, mfaVerified ? 1 : 0, expiresAt);

  return { sessionId: Number(res.lastInsertRowid), token, expiresAt };
}

export function authenticateCredentials(
  db: DatabaseSync,
  identifier: string,
  password: string,
  ipAddress: string | null,
  userAgent: string | null
): { user: AuthUser; token: string; expiresAt: string; mfaRequired: boolean } {
  const cleaned = identifier.trim().toLowerCase();
  const userRow = db
    .prepare(`
      SELECT u.id, u.name, u.email, u.phone, u.password_hash, u.role, u.laboratory_id, u.status,
             u.mfa_enabled, p.id as patient_id
      FROM users u
      LEFT JOIN patients p ON p.user_id = u.id
      WHERE lower(u.email) = ? OR u.phone = ?
      LIMIT 1
    `)
    .get(cleaned, identifier.trim()) as
    | {
        id: number;
        name: string;
        email: string;
        phone: string | null;
        password_hash: string;
        role: UserRole;
        laboratory_id: number | null;
        status: UserStatus;
        mfa_enabled: number;
        patient_id: number | null;
      }
    | undefined;

  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    recordAudit(db, {
      userId: userRow?.id ?? null,
      userRole: userRow?.role ?? null,
      action: 'LOGIN_FAILED',
      entityType: 'auth',
      entityId: cleaned,
      ipAddress,
    });
    const err = new Error('Invalid email/phone or password.') as Error & {
      statusCode?: number;
      code?: string;
    };
    err.statusCode = 401;
    err.code = 'INVALID_CREDENTIALS';
    throw err;
  }

  if (userRow.status !== 'active') {
    const err = new Error('Account is not active. Contact an administrator.') as Error & {
      statusCode?: number;
      code?: string;
    };
    err.statusCode = 403;
    err.code = 'ACCOUNT_INACTIVE';
    throw err;
  }

  const mfaRequiredForDev =
    userRow.role === 'developer' &&
    getSecurityPolicyValue(db, 'developer_mfa_required', 'true') === 'true';
  const mfaRequired = mfaRequiredForDev || userRow.mfa_enabled === 1;

  const ttlHours =
    userRow.role === 'developer'
      ? Number(getSecurityPolicyValue(db, 'developer_session_ttl_hours', '2'))
      : Number(getSecurityPolicyValue(db, 'session_ttl_hours', String(env.sessionTtlHours)));

  const session = createSession(
    db,
    userRow.id,
    ipAddress,
    userAgent,
    ttlHours,
    !mfaRequired
  );

  recordAudit(db, {
    userId: userRow.id,
    userRole: userRow.role,
    action: mfaRequired ? 'LOGIN_MFA_CHALLENGE_ISSUED' : 'LOGIN_SUCCESS',
    entityType: 'session',
    entityId: session.sessionId,
    sessionId: session.sessionId,
    ipAddress,
  });

  return {
    user: {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      phone: userRow.phone,
      role: userRow.role,
      laboratoryId: userRow.laboratory_id,
      patientId: userRow.patient_id,
      status: userRow.status,
      sessionId: session.sessionId,
      mfaVerified: !mfaRequired,
      mfaEnabled: userRow.mfa_enabled === 1,
    },
    token: session.token,
    expiresAt: session.expiresAt,
    mfaRequired,
  };
}

export function verifySessionMfa(
  db: DatabaseSync,
  sessionToken: string,
  totpCode: string,
  ipAddress: string | null
): AuthUser {
  const tokenHash = hashToken(sessionToken);
  const row = db
    .prepare(`
      SELECT s.id as session_id, s.expires_at, s.revoked_at,
             u.id, u.name, u.email, u.phone, u.role, u.laboratory_id, u.status, u.mfa_secret,
             p.id as patient_id
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      LEFT JOIN patients p ON p.user_id = u.id
      WHERE s.token_hash = ?
      LIMIT 1
    `)
    .get(tokenHash) as
    | {
        session_id: number;
        expires_at: string;
        revoked_at: string | null;
        id: number;
        name: string;
        email: string;
        phone: string | null;
        role: UserRole;
        laboratory_id: number | null;
        status: UserStatus;
        mfa_secret: string | null;
        patient_id: number | null;
      }
    | undefined;

  if (!row || row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
    const err = new Error('MFA session expired or invalid.') as Error & { statusCode?: number; code?: string };
    err.statusCode = 401;
    err.code = 'SESSION_EXPIRED';
    throw err;
  }

  if (!row.mfa_secret || !verifyTotpCode(row.mfa_secret, totpCode)) {
    recordAudit(db, {
      userId: row.id,
      userRole: row.role,
      action: 'MFA_VERIFICATION_FAILED',
      entityType: 'session',
      entityId: row.session_id,
      sessionId: row.session_id,
      ipAddress,
    });
    const err = new Error('Invalid multi-factor authentication code.') as Error & {
      statusCode?: number;
      code?: string;
    };
    err.statusCode = 401;
    err.code = 'INVALID_MFA_CODE';
    throw err;
  }

  db.prepare('UPDATE sessions SET mfa_verified = 1 WHERE id = ?').run(row.session_id);
  recordAudit(db, {
    userId: row.id,
    userRole: row.role,
    action: 'MFA_VERIFIED',
    entityType: 'session',
    entityId: row.session_id,
    sessionId: row.session_id,
    ipAddress,
  });

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    laboratoryId: row.laboratory_id,
    patientId: row.patient_id,
    status: row.status,
    sessionId: row.session_id,
    mfaVerified: true,
    mfaEnabled: true,
  };
}

export function getUserBySessionToken(db: DatabaseSync, token: string): AuthUser | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db
    .prepare(`
      SELECT s.id as session_id, s.expires_at, s.revoked_at, s.mfa_verified,
             u.id, u.name, u.email, u.phone, u.role, u.laboratory_id, u.status, u.mfa_enabled,
             p.id as patient_id
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      LEFT JOIN patients p ON p.user_id = u.id
      WHERE s.token_hash = ?
      LIMIT 1
    `)
    .get(tokenHash) as
    | {
        session_id: number;
        expires_at: string;
        revoked_at: string | null;
        mfa_verified: number;
        id: number;
        name: string;
        email: string;
        phone: string | null;
        role: UserRole;
        laboratory_id: number | null;
        status: UserStatus;
        mfa_enabled: number;
        patient_id: number | null;
      }
    | undefined;

  if (!row || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return null;
  }
  if (row.status !== 'active') return null;

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    laboratoryId: row.laboratory_id,
    patientId: row.patient_id,
    status: row.status,
    sessionId: row.session_id,
    mfaVerified: row.mfa_verified === 1,
    mfaEnabled: row.mfa_enabled === 1,
  };
}

export function revokeSession(
  db: DatabaseSync,
  token: string,
  user: AuthUser | null,
  ipAddress: string | null
): void {
  const tokenHash = hashToken(token);
  db.prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE token_hash = ?`).run(tokenHash);
  if (user) {
    recordAudit(db, {
      userId: user.id,
      userRole: user.role,
      action: 'LOGOUT',
      entityType: 'session',
      entityId: user.id,
      ipAddress,
    });
  }
}

export function requestPasswordReset(
  db: DatabaseSync,
  email: string,
  ipAddress: string | null
): { resetToken?: string; expiresAt?: string } {
  const normalized = email.trim().toLowerCase();
  const user = db
    .prepare('SELECT id, role FROM users WHERE lower(email) = ?')
    .get(normalized) as { id: number; role: string } | undefined;

  if (!user) {
    return {};
  }

  const rawToken = generateOpaqueToken(24);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO password_resets (user_id, token_hash, expires_at)
    VALUES (?, ?, ?)
  `).run(user.id, tokenHash, expiresAt);

  recordAudit(db, {
    userId: user.id,
    userRole: user.role,
    action: 'PASSWORD_RESET_REQUESTED',
    entityType: 'user',
    entityId: user.id,
    ipAddress,
  });

  // In production, email rawToken via SMTP; in dev/demo return token clearly for documentation & testing
  return env.isProd ? {} : { resetToken: rawToken, expiresAt };
}

export function completePasswordReset(
  db: DatabaseSync,
  rawToken: string,
  newPassword: string,
  ipAddress: string | null
): void {
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(`
      SELECT pr.id, pr.user_id, pr.expires_at, pr.used_at, u.role
      FROM password_resets pr
      JOIN users u ON u.id = pr.user_id
      WHERE pr.token_hash = ?
      LIMIT 1
    `)
    .get(tokenHash) as
    | { id: number; user_id: number; expires_at: string; used_at: string | null; role: string }
    | undefined;

  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    const err = new Error('Reset token is invalid or has expired.') as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  withTransaction(db, () => {
    const newHash = hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, row.user_id);
    db.prepare(`UPDATE password_resets SET used_at = datetime('now') WHERE id = ?`).run(row.id);
    db.prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ?`).run(row.user_id);
    recordAudit(db, {
      userId: row.user_id,
      userRole: row.role,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'user',
      entityId: row.user_id,
      ipAddress,
    });
  });
}
