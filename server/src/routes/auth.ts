import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import {
  authenticateCredentials,
  completePasswordReset,
  registerPatientAccount,
  requestPasswordReset,
  revokeSession,
  verifySessionMfa,
} from '../services/authService.js';
import {
  requireAuth,
  requireAuthAllowPendingMfa,
  SESSION_COOKIE_NAME,
} from '../middleware/auth.js';
import { env } from '../config/env.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.nodeEnv === 'test' ? 100 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Please wait before retrying.',
    },
  },
});

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be YYYY-MM-DD'),
  sex: z.enum(['M', 'F', 'O']),
  bloodGroup: z.string().trim().max(10).optional().nullable(),
  email: z.string().trim().email().max(180),
  phone: z.string().trim().min(6).max(30),
  password: z.string().min(8).max(128),
  address: z.string().trim().max(300).optional().nullable(),
});

router.post('/register', authLimiter, (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const db = getDb();
    const result = registerPatientAccount(db, {
      ...input,
      ipAddress: req.ip ?? null,
    });
    res.status(201).json({
      data: {
        user: result.user,
        patientCode: result.patientCode,
      },
    });
  } catch (err) {
    next(err);
  }
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3),
  password: z.string().min(1),
});

router.post('/login', authLimiter, (req, res, next) => {
  try {
    const { identifier, password } = loginSchema.parse(req.body);
    const db = getDb();
    const session = authenticateCredentials(
      db,
      identifier,
      password,
      req.ip ?? null,
      req.headers['user-agent'] ?? null
    );

    res.cookie(SESSION_COOKIE_NAME, session.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.isProd,
      expires: new Date(session.expiresAt),
      path: '/',
    });

    res.json({
      data: {
        user: session.user,
        expiresAt: session.expiresAt,
        mfaRequired: session.mfaRequired,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/mfa/verify', authLimiter, requireAuthAllowPendingMfa, (req, res, next) => {
  try {
    const { code } = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit code') }).parse(req.body);
    const db = getDb();
    const user = verifySessionMfa(db, req.sessionToken!, code, req.ip ?? null);
    res.json({ data: { user, mfaVerified: true } });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuthAllowPendingMfa, (req, res) => {
  const db = getDb();
  if (req.sessionToken) {
    revokeSession(db, req.sessionToken, req.user ?? null, req.ip ?? null);
  }
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ data: { loggedOut: true } });
});

router.get('/me', requireAuthAllowPendingMfa, (req, res) => {
  res.json({ data: { user: req.user } });
});

router.post('/password-reset/request', authLimiter, (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const db = getDb();
    const resetInfo = requestPasswordReset(db, email, req.ip ?? null);
    res.json({
      data: {
        message: 'If an account matches that email, password reset instructions have been issued.',
        ...resetInfo,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/password-reset/confirm', authLimiter, (req, res, next) => {
  try {
    const { token, newPassword } = z
      .object({
        token: z.string().min(10),
        newPassword: z.string().min(8).max(128),
      })
      .parse(req.body);
    const db = getDb();
    completePasswordReset(db, token, newPassword, req.ip ?? null);
    res.json({ data: { reset: true } });
  } catch (err) {
    next(err);
  }
});

router.get('/notifications', requireAuth, (req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM notifications
       WHERE user_id = ?
       ORDER BY is_read ASC, created_at DESC, id DESC
       LIMIT 25`
    )
    .all(req.user!.id);
  res.json({ data: rows });
});

router.patch('/notifications/:id/read', requireAuth, (req, res) => {
  const db = getDb();
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(
    Number(req.params.id),
    req.user!.id
  );
  res.json({ data: { updated: true } });
});

export default router;
