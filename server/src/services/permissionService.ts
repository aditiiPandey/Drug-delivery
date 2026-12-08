import type { DatabaseSync } from 'node:sqlite';
import type { UserRole } from '../types/domain.js';

export type AccessLevel =
  | 'allow'
  | 'deny'
  | 'assigned_only'
  | 'scoped'
  | 'own_only'
  | 'limited'
  | 'lab_notes_only'
  | 'unverified_only';

export interface PermissionDefinition {
  role: UserRole;
  permissionKey: string;
  accessLevel: AccessLevel;
  description: string;
}

export const DEFAULT_ROLE_PERMISSIONS: PermissionDefinition[] = [
  // Admin
  { role: 'admin', permissionKey: 'patients.view', accessLevel: 'scoped', description: 'View authorized patient records' },
  { role: 'admin', permissionKey: 'patients.create', accessLevel: 'allow', description: 'Register new patients' },
  { role: 'admin', permissionKey: 'patients.edit_personal', accessLevel: 'allow', description: 'Edit all patient personal and administrative fields' },
  { role: 'admin', permissionKey: 'patients.edit_medical', accessLevel: 'allow', description: 'Edit medical history, allergies, medications, conditions' },
  { role: 'admin', permissionKey: 'patients.add_clinical_notes', accessLevel: 'allow', description: 'Add clinical notes' },
  { role: 'admin', permissionKey: 'patients.archive', accessLevel: 'allow', description: 'Archive inactive patient records' },
  { role: 'admin', permissionKey: 'results.enter', accessLevel: 'allow', description: 'Enter laboratory results' },
  { role: 'admin', permissionKey: 'results.verify', accessLevel: 'deny', description: 'Cannot verify lab results by default' },
  { role: 'admin', permissionKey: 'reports.view', accessLevel: 'scoped', description: 'View authorized reports' },
  { role: 'admin', permissionKey: 'users.manage', accessLevel: 'allow', description: 'Manage non-developer user accounts' },
  { role: 'admin', permissionKey: 'security.manage', accessLevel: 'deny', description: 'Cannot access developer secrets or security infrastructure' },

  // Doctor
  { role: 'doctor', permissionKey: 'patients.view', accessLevel: 'assigned_only', description: 'View assigned patients only' },
  { role: 'doctor', permissionKey: 'patients.create', accessLevel: 'allow', description: 'Create patient and auto-assign' },
  { role: 'doctor', permissionKey: 'patients.edit_personal', accessLevel: 'limited', description: 'Update contact/emergency fields for assigned patients' },
  { role: 'doctor', permissionKey: 'patients.edit_medical', accessLevel: 'assigned_only', description: 'Edit medical history for assigned patients' },
  { role: 'doctor', permissionKey: 'patients.add_clinical_notes', accessLevel: 'allow', description: 'Add clinical notes for assigned patients' },
  { role: 'doctor', permissionKey: 'patients.archive', accessLevel: 'assigned_only', description: 'Archive inactive assigned patients' },
  { role: 'doctor', permissionKey: 'results.enter', accessLevel: 'deny', description: 'Doctors cannot enter raw laboratory measurements' },
  { role: 'doctor', permissionKey: 'results.verify', accessLevel: 'deny', description: 'Cannot verify laboratory results by default' },
  { role: 'doctor', permissionKey: 'reports.view', accessLevel: 'assigned_only', description: 'View reports of assigned patients' },
  { role: 'doctor', permissionKey: 'users.manage', accessLevel: 'deny', description: 'Cannot manage users' },
  { role: 'doctor', permissionKey: 'security.manage', accessLevel: 'deny', description: 'Cannot access developer security control' },

  // Lab Professional
  { role: 'lab_professional', permissionKey: 'patients.view', accessLevel: 'scoped', description: 'View laboratory-scoped patients' },
  { role: 'lab_professional', permissionKey: 'patients.create', accessLevel: 'allow', description: 'Register patients for laboratory orders' },
  { role: 'lab_professional', permissionKey: 'patients.edit_personal', accessLevel: 'limited', description: 'Update contact details for authorized patients' },
  { role: 'lab_professional', permissionKey: 'patients.edit_medical', accessLevel: 'deny', description: 'Cannot alter medical history unless authorized' },
  { role: 'lab_professional', permissionKey: 'patients.add_clinical_notes', accessLevel: 'lab_notes_only', description: 'Add specimen/laboratory notes only' },
  { role: 'lab_professional', permissionKey: 'patients.archive', accessLevel: 'deny', description: 'Cannot archive patient records' },
  { role: 'lab_professional', permissionKey: 'results.enter', accessLevel: 'allow', description: 'Enter and import laboratory results' },
  { role: 'lab_professional', permissionKey: 'results.verify', accessLevel: 'allow', description: 'Verify or reject laboratory results' },
  { role: 'lab_professional', permissionKey: 'reports.view', accessLevel: 'scoped', description: 'View laboratory-scoped reports' },
  { role: 'lab_professional', permissionKey: 'users.manage', accessLevel: 'deny', description: 'Cannot manage users' },
  { role: 'lab_professional', permissionKey: 'security.manage', accessLevel: 'deny', description: 'Cannot access developer security control' },

  // Patient
  { role: 'patient', permissionKey: 'patients.view', accessLevel: 'own_only', description: 'View own patient record only' },
  { role: 'patient', permissionKey: 'patients.create', accessLevel: 'deny', description: 'Public registration only' },
  { role: 'patient', permissionKey: 'patients.edit_personal', accessLevel: 'own_only', description: 'Update own permitted contact fields' },
  { role: 'patient', permissionKey: 'patients.edit_medical', accessLevel: 'own_only', description: 'Submit updates to own medical history' },
  { role: 'patient', permissionKey: 'patients.add_clinical_notes', accessLevel: 'deny', description: 'Cannot author clinician clinical notes' },
  { role: 'patient', permissionKey: 'patients.archive', accessLevel: 'deny', description: 'Cannot archive records' },
  { role: 'patient', permissionKey: 'results.enter', accessLevel: 'unverified_only', description: 'Submit own unverified readings' },
  { role: 'patient', permissionKey: 'results.verify', accessLevel: 'deny', description: 'Cannot verify results' },
  { role: 'patient', permissionKey: 'reports.view', accessLevel: 'own_only', description: 'View own reports only' },
  { role: 'patient', permissionKey: 'users.manage', accessLevel: 'deny', description: 'Cannot manage users' },
  { role: 'patient', permissionKey: 'security.manage', accessLevel: 'deny', description: 'Cannot access developer security control' },

  // Developer / Security Engineer (Strictly separated from patient PHI by default!)
  { role: 'developer', permissionKey: 'patients.view', accessLevel: 'deny', description: 'Denied by default; requires time-limited approved break-glass grant' },
  { role: 'developer', permissionKey: 'patients.create', accessLevel: 'deny', description: 'No operational patient creation' },
  { role: 'developer', permissionKey: 'patients.edit_personal', accessLevel: 'deny', description: 'No operational patient edits' },
  { role: 'developer', permissionKey: 'patients.edit_medical', accessLevel: 'deny', description: 'No medical record edits' },
  { role: 'developer', permissionKey: 'patients.add_clinical_notes', accessLevel: 'deny', description: 'No clinical note authoring' },
  { role: 'developer', permissionKey: 'patients.archive', accessLevel: 'deny', description: 'No patient archiving' },
  { role: 'developer', permissionKey: 'results.enter', accessLevel: 'deny', description: 'No lab result entry' },
  { role: 'developer', permissionKey: 'results.verify', accessLevel: 'deny', description: 'No lab result verification' },
  { role: 'developer', permissionKey: 'reports.view', accessLevel: 'deny', description: 'Denied unless active break-glass grant exists' },
  { role: 'developer', permissionKey: 'users.manage', accessLevel: 'deny', description: 'Admin manages app users; developer manages infrastructure' },
  { role: 'developer', permissionKey: 'security.manage', accessLevel: 'allow', description: 'Full access to Developer Security Control Center (MFA required)' },
];

export const DEFAULT_SECURITY_POLICIES: Array<{ key: string; value: string; description: string }> = [
  { key: 'password_min_length', value: '8', description: 'Minimum password length for operational user accounts' },
  { key: 'developer_password_min_length', value: '12', description: 'Minimum password length for developer/security accounts' },
  { key: 'session_ttl_hours', value: '12', description: 'Session expiration hours for operational roles' },
  { key: 'developer_session_ttl_hours', value: '2', description: 'Shorter privileged session expiration hours for developer accounts' },
  { key: 'developer_mfa_required', value: 'true', description: 'Enforce TOTP multi-factor authentication for all developer sessions' },
  { key: 'login_rate_limit_max', value: '25', description: 'Maximum login attempts per 15-minute window' },
  { key: 'audit_retention_days', value: '2555', description: 'Immutable clinical & security audit log retention period (days)' },
  { key: 'backup_schedule_cron', value: '0 2 * * *', description: 'Automated encrypted SQLite/PostgreSQL snapshot schedule' },
];

export function seedDefaultPermissionsAndPolicies(db: DatabaseSync): void {
  const insPerm = db.prepare(`
    INSERT OR IGNORE INTO role_permissions (role, permission_key, access_level, description)
    VALUES (?, ?, ?, ?)
  `);
  for (const p of DEFAULT_ROLE_PERMISSIONS) {
    insPerm.run(p.role, p.permissionKey, p.accessLevel, p.description);
  }

  const insPolicy = db.prepare(`
    INSERT OR IGNORE INTO security_policies (policy_key, policy_value, description)
    VALUES (?, ?, ?)
  `);
  for (const pol of DEFAULT_SECURITY_POLICIES) {
    insPolicy.run(pol.key, pol.value, pol.description);
  }
}

export function getPermissionLevel(
  db: DatabaseSync,
  role: UserRole,
  permissionKey: string
): AccessLevel {
  const row = db
    .prepare(
      `SELECT access_level FROM role_permissions WHERE role = ? AND permission_key = ? LIMIT 1`
    )
    .get(role, permissionKey) as { access_level: AccessLevel } | undefined;

  if (!row) return 'deny'; // Deny-by-default!
  return row.access_level;
}

export function isPermissionAllowed(
  db: DatabaseSync,
  role: UserRole,
  permissionKey: string
): boolean {
  return getPermissionLevel(db, role, permissionKey) !== 'deny';
}

export function getSecurityPolicyValue(db: DatabaseSync, key: string, fallback: string): string {
  const row = db
    .prepare('SELECT policy_value FROM security_policies WHERE policy_key = ? LIMIT 1')
    .get(key) as { policy_value: string } | undefined;
  return row?.policy_value ?? fallback;
}
