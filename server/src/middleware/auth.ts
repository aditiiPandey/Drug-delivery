import type { Request, Response, NextFunction } from 'express';
import { getDb } from '../db/connection.js';
import { getUserBySessionToken } from '../services/authService.js';
import type { AuthUser } from '../types/domain.js';

export const SESSION_COOKIE_NAME = 'dhms_session';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionToken?: string;
    }
  }
}

export function extractTokenFromRequest(req: Request): string | null {
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export function requireAuthAllowPendingMfa(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const token = extractTokenFromRequest(req);
  if (!token) {
    res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' },
    });
    return;
  }

  const db = getDb();
  const user = getUserBySessionToken(db, token);
  if (!user) {
    res.status(401).json({
      error: { code: 'SESSION_EXPIRED', message: 'Session is invalid or has expired.' },
    });
    return;
  }

  req.user = user;
  req.sessionToken = token;
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  requireAuthAllowPendingMfa(req, res, () => {
    if (req.user?.role === 'developer' && !req.user.mfaVerified) {
      res.status(403).json({
        error: {
          code: 'MFA_REQUIRED',
          message: 'Complete multi-factor authentication before accessing this resource.',
        },
      });
      return;
    }
    next();
  });
}
