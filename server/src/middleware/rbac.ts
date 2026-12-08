import type { Request, Response, NextFunction } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { getDb } from '../db/connection.js';
import { recordAudit } from '../services/auditService.js';
import { isPermissionAllowed } from '../services/permissionService.js';
import type { AuthUser, UserRole } from '../types/domain.js';

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      const db = getDb();
      recordAudit(db, {
        userId: req.user.id,
        userRole: req.user.role,
        action: 'PRIVILEGED_ACCESS_DENIED',
        entityType: 'route',
        entityId: req.originalUrl,
        newValue: { requiredRoles: allowedRoles },
        sessionId: req.user.sessionId ?? null,
        ipAddress: req.ip ?? null,
      });
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: `Role "${req.user.role}" is not permitted to perform this action.`,
        },
      });
      return;
    }
    next();
  };
}

/**
 * Strictly guards Developer Security Control Center endpoints.
 * Requires role === 'developer' AND active MFA-verified session.
 */
export function requireDeveloperMfa(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
    return;
  }
  const db = getDb();
  if (req.user.role !== 'developer') {
    recordAudit(db, {
      userId: req.user.id,
      userRole: req.user.role,
      action: 'DEVELOPER_ACCESS_DENIED',
      entityType: 'developer_control_center',
      entityId: req.originalUrl,
      sessionId: req.user.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });
    res.status(403).json({
      error: {
        code: 'DEVELOPER_ONLY',
        message: 'Access restricted exclusively to explicitly provisioned developers.',
      },
    });
    return;
  }
  if (!req.user.mfaVerified) {
    recordAudit(db, {
      userId: req.user.id,
      userRole: req.user.role,
      action: 'DEVELOPER_MFA_REQUIRED',
      entityType: 'developer_control_center',
      entityId: req.originalUrl,
      sessionId: req.user.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });
    res.status(403).json({
      error: {
        code: 'MFA_REQUIRED',
        message: 'Multi-factor authentication verification is required for developer access.',
      },
    });
    return;
  }
  next();
}

export function requirePermission(permissionKey: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      return;
    }
    const db = getDb();
    if (!isPermissionAllowed(db, req.user.role, permissionKey)) {
      // Allow time-limited, Admin-approved break-glass read on a specific patientId for MFA-verified developer
      if (
        permissionKey === 'patients.view' &&
        req.user.role === 'developer' &&
        req.user.mfaVerified &&
        req.params.patientId
      ) {
        const pid = Number(req.params.patientId);
        if (canAccessPatient(db, req.user, pid)) {
          next();
          return;
        }
      }
      recordAudit(db, {
        userId: req.user.id,
        userRole: req.user.role,
        action: 'PERMISSION_DENIED',
        entityType: 'permission',
        entityId: permissionKey,
        sessionId: req.user.sessionId ?? null,
        ipAddress: req.ip ?? null,
      });
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: `Permission "${permissionKey}" is denied for role "${req.user.role}".`,
        },
      });
      return;
    }
    next();
  };
}

/**
 * Enforces strict server-side patient data isolation:
 * - Patient: ONLY their own patient record.
 * - Doctor: ONLY patients actively assigned to them in doctor_patient_assignments.
 * - Lab Professional: Lab-scoped patients.
 * - Admin: Full operational scope.
 * - Developer: DENIED by default! Only permitted when an active, unexpired, explicitly approved
 *   break-glass grant exists in developer_patient_access_grants.
 */
export function canAccessPatient(
  db: DatabaseSync,
  user: AuthUser,
  patientId: number
): boolean {
  if (!Number.isInteger(patientId) || patientId <= 0) return false;
  if (user.role === 'admin') return true;

  if (user.role === 'developer') {
    if (!user.mfaVerified) return false;
    const grant = db
      .prepare(
        `SELECT id FROM developer_patient_access_grants
         WHERE developer_id = ? AND patient_id = ?
           AND status = 'active'
           AND expires_at > datetime('now')
         LIMIT 1`
      )
      .get(user.id, patientId) as { id: number } | undefined;
    return Boolean(grant);
  }

  if (user.role === 'patient') {
    return user.patientId === patientId;
  }

  if (user.role === 'doctor') {
    const row = db
      .prepare(
        `SELECT 1 FROM doctor_patient_assignments
         WHERE doctor_id = ? AND patient_id = ? AND access_status = 'active'
         LIMIT 1`
      )
      .get(user.id, patientId);
    return Boolean(row);
  }

  if (user.role === 'lab_professional') {
    if (!user.laboratoryId) return true;
    const hasOrderAtLab = db
      .prepare(
        `SELECT 1 FROM test_orders
         WHERE patient_id = ? AND laboratory_id = ?
         LIMIT 1`
      )
      .get(patientId, user.laboratoryId);
    if (hasOrderAtLab) return true;

    const hasAnyOrder = db
      .prepare(`SELECT 1 FROM test_orders WHERE patient_id = ? LIMIT 1`)
      .get(patientId);
    return !hasAnyOrder;
  }

  return false;
}

export function assertPatientAccess(req: Request, res: Response, patientId: number): boolean {
  if (!req.user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
    return false;
  }
  const db = getDb();
  const exists = db.prepare('SELECT id FROM patients WHERE id = ?').get(patientId);
  if (!exists) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Patient record not found.' } });
    return false;
  }
  if (!canAccessPatient(db, req.user, patientId)) {
    recordAudit(db, {
      userId: req.user.id,
      userRole: req.user.role,
      action: 'PATIENT_ACCESS_DENIED',
      entityType: 'patient',
      entityId: patientId,
      sessionId: req.user.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });
    res.status(403).json({
      error: {
        code: 'FORBIDDEN',
        message: 'You are not authorized to access this patient record.',
      },
    });
    return false;
  }
  if (req.user.role === 'developer') {
    recordAudit(db, {
      userId: req.user.id,
      userRole: req.user.role,
      action: 'BREAK_GLASS_PATIENT_VIEWED',
      entityType: 'patient',
      entityId: patientId,
      sessionId: req.user.sessionId ?? null,
      ipAddress: req.ip ?? null,
    });
  }
  return true;
}

export function getAccessiblePatientFilterSql(
  user: AuthUser,
  patientAlias = 'p'
): { sql: string; params: Array<string | number> } {
  if (user.role === 'admin') {
    return { sql: '1=1', params: [] };
  }
  if (user.role === 'developer') {
    if (!user.mfaVerified) return { sql: '1=0', params: [] };
    return {
      sql: `EXISTS (
        SELECT 1 FROM developer_patient_access_grants dg
        WHERE dg.patient_id = ${patientAlias}.id
          AND dg.developer_id = ?
          AND dg.status = 'active'
          AND dg.expires_at > datetime('now')
      )`,
      params: [user.id],
    };
  }
  if (user.role === 'patient') {
    return { sql: `${patientAlias}.user_id = ?`, params: [user.id] };
  }
  if (user.role === 'doctor') {
    return {
      sql: `EXISTS (
        SELECT 1 FROM doctor_patient_assignments dpa
        WHERE dpa.patient_id = ${patientAlias}.id
          AND dpa.doctor_id = ?
          AND dpa.access_status = 'active'
      )`,
      params: [user.id],
    };
  }
  if (user.role === 'lab_professional' && user.laboratoryId) {
    return {
      sql: `(
        EXISTS (
          SELECT 1 FROM test_orders tord
          WHERE tord.patient_id = ${patientAlias}.id AND tord.laboratory_id = ?
        )
        OR NOT EXISTS (
          SELECT 1 FROM test_orders tord2 WHERE tord2.patient_id = ${patientAlias}.id
        )
      )`,
      params: [user.laboratoryId],
    };
  }
  return { sql: '1=1', params: [] };
}

export function requirePatientParamAccess(paramName = 'patientId') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const rawId = Number(req.params[paramName] ?? req.query[paramName] ?? req.body?.[paramName]);
    if (!assertPatientAccess(req, res, rawId)) return;
    next();
  };
}
