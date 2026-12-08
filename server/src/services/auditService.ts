import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';

export interface AuditEntry {
  userId: number | null;
  userRole: string | null;
  action: string;
  entityType: string;
  entityId: string | number;
  previousValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
  sessionId?: number | null;
  requestId?: string | null;
  approvalInfo?: unknown;
}

function computeIntegrityHash(
  prevHash: string,
  payload: {
    userId: number | null;
    userRole: string | null;
    action: string;
    entityType: string;
    entityId: string;
    previousValue: string | null;
    newValue: string | null;
    sessionId: number | null;
    requestId: string | null;
    approvalInfo: string | null;
  }
): string {
  return crypto
    .createHmac('sha256', env.sessionSecret)
    .update(`${prevHash}|${JSON.stringify(payload)}`)
    .digest('hex');
}

export function recordAudit(db: DatabaseSync, entry: AuditEntry): void {
  const lastRow = db
    .prepare('SELECT integrity_hash FROM audit_logs ORDER BY id DESC LIMIT 1')
    .get() as { integrity_hash: string | null } | undefined;

  const prevHash = lastRow?.integrity_hash ?? 'GENESIS';
  const prevStr = entry.previousValue !== undefined ? JSON.stringify(entry.previousValue) : null;
  const newStr = entry.newValue !== undefined ? JSON.stringify(entry.newValue) : null;
  const approvalStr = entry.approvalInfo !== undefined ? JSON.stringify(entry.approvalInfo) : null;
  const entityIdStr = String(entry.entityId);

  const integrityHash = computeIntegrityHash(prevHash, {
    userId: entry.userId,
    userRole: entry.userRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entityIdStr,
    previousValue: prevStr,
    newValue: newStr,
    sessionId: entry.sessionId ?? null,
    requestId: entry.requestId ?? null,
    approvalInfo: approvalStr,
  });

  const stmt = db.prepare(`
    INSERT INTO audit_logs (
      user_id, user_role, action, entity_type, entity_id,
      previous_value, new_value, ip_address, session_id, request_id, approval_info, integrity_hash
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    entry.userId,
    entry.userRole,
    entry.action,
    entry.entityType,
    entityIdStr,
    prevStr,
    newStr,
    entry.ipAddress ?? null,
    entry.sessionId ?? null,
    entry.requestId ?? null,
    approvalStr,
    integrityHash
  );
}

export function verifyAuditChain(db: DatabaseSync): {
  totalChecked: number;
  intact: boolean;
  brokenAtId: number | null;
} {
  const rows = db
    .prepare(
      `SELECT id, user_id, user_role, action, entity_type, entity_id,
              previous_value, new_value, session_id, request_id, approval_info, integrity_hash
       FROM audit_logs ORDER BY id ASC`
    )
    .all() as Array<{
    id: number;
    user_id: number | null;
    user_role: string | null;
    action: string;
    entity_type: string;
    entity_id: string;
    previous_value: string | null;
    new_value: string | null;
    session_id: number | null;
    request_id: string | null;
    approval_info: string | null;
    integrity_hash: string | null;
  }>;

  let prevHash = 'GENESIS';
  for (const r of rows) {
    const expected = computeIntegrityHash(prevHash, {
      userId: r.user_id,
      userRole: r.user_role,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      previousValue: r.previous_value,
      newValue: r.new_value,
      sessionId: r.session_id,
      requestId: r.request_id,
      approvalInfo: r.approval_info,
    });
    if (r.integrity_hash !== expected) {
      return { totalChecked: rows.length, intact: false, brokenAtId: r.id };
    }
    prevHash = r.integrity_hash;
  }

  return { totalChecked: rows.length, intact: true, brokenAtId: null };
}
