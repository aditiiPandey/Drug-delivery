import type { DatabaseSync } from 'node:sqlite';

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS laboratories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  contact TEXT NOT NULL,
  accreditation TEXT,
  header_note TEXT,
  footer_disclaimer TEXT NOT NULL DEFAULT 'For clinical correlation only. Reference intervals must be interpreted alongside patient clinical history.',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'doctor', 'lab_professional', 'patient', 'developer')),
  laboratory_id INTEGER REFERENCES laboratories(id) ON DELETE SET NULL,
  mfa_secret TEXT,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'pending')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  ip_address TEXT,
  user_agent TEXT,
  mfa_verified INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  patient_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  date_of_birth TEXT NOT NULL,
  sex TEXT NOT NULL CHECK (sex IN ('M', 'F', 'O')),
  blood_group TEXT,
  contact TEXT NOT NULL,
  email TEXT,
  address TEXT,
  emergency_contact TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS doctor_patient_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  access_status TEXT NOT NULL DEFAULT 'active' CHECK (access_status IN ('active', 'revoked')),
  notes TEXT,
  UNIQUE(doctor_id, patient_id)
);

CREATE TABLE IF NOT EXISTS medical_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  entry_type TEXT NOT NULL DEFAULT 'condition' CHECK (entry_type IN ('condition', 'allergy', 'medication', 'visit', 'clinical_note')),
  title TEXT NOT NULL,
  condition TEXT,
  medications TEXT,
  allergies TEXT,
  notes TEXT,
  recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  version INTEGER NOT NULL DEFAULT 1,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS diagnostic_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS diagnostic_tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES diagnostic_categories(id) ON DELETE RESTRICT,
  test_name TEXT NOT NULL,
  test_code TEXT NOT NULL UNIQUE,
  unit TEXT NOT NULL,
  method TEXT,
  description TEXT,
  plausibility_min REAL,
  plausibility_max REAL,
  decimal_places INTEGER NOT NULL DEFAULT 2,
  toxicity_category TEXT CHECK (toxicity_category IN ('liver', 'kidney', 'blood', 'cardiac', 'neurological', 'other') OR toxicity_category IS NULL),
  interpretation_low TEXT,
  interpretation_high TEXT,
  interpretation_normal TEXT,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS reference_ranges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  test_id INTEGER NOT NULL REFERENCES diagnostic_tests(id) ON DELETE CASCADE,
  laboratory_id INTEGER REFERENCES laboratories(id) ON DELETE CASCADE,
  age_min_years REAL NOT NULL DEFAULT 0,
  age_max_years REAL NOT NULL DEFAULT 150,
  sex TEXT NOT NULL DEFAULT 'ALL' CHECK (sex IN ('ALL', 'M', 'F')),
  lower_limit REAL,
  upper_limit REAL,
  critical_low REAL,
  critical_high REAL,
  method TEXT,
  effective_from TEXT NOT NULL DEFAULT '2020-01-01',
  effective_to TEXT,
  is_demo INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS test_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_code TEXT NOT NULL UNIQUE,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  laboratory_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE RESTRICT,
  category_id INTEGER REFERENCES diagnostic_categories(id) ON DELETE SET NULL,
  order_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'collected', 'processing', 'completed', 'cancelled')),
  ordered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS file_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  order_id INTEGER REFERENCES test_orders(id) ON DELETE SET NULL,
  uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  original_filename TEXT NOT NULL,
  stored_filename TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  extracted_payload TEXT,
  review_status TEXT NOT NULL DEFAULT 'stored' CHECK (review_status IN ('stored', 'pending_review', 'confirmed', 'discarded')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS import_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  source_type TEXT NOT NULL CHECK (source_type IN ('csv', 'pdf', 'image')),
  file_attachment_id INTEGER REFERENCES file_attachments(id) ON DELETE SET NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  imported_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'confirmed', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS test_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES test_orders(id) ON DELETE CASCADE,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  test_id INTEGER NOT NULL REFERENCES diagnostic_tests(id) ON DELETE RESTRICT,
  measured_value REAL NOT NULL,
  unit TEXT NOT NULL,
  reference_range_id INTEGER REFERENCES reference_ranges(id) ON DELETE SET NULL,
  result_status TEXT NOT NULL CHECK (result_status IN ('normal', 'below_range', 'above_range', 'critical_low', 'critical_high', 'unverified', 'no_applicable_range')),
  verification_status TEXT NOT NULL CHECK (verification_status IN ('entered', 'validated', 'unverified', 'verified', 'rejected', 'superseded', 'corrected')),
  source TEXT NOT NULL CHECK (source IN ('laboratory_entered', 'patient_entered', 'uploaded', 'imported')),
  entered_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  collection_date TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  supersedes_result_id INTEGER REFERENCES test_results(id) ON DELETE SET NULL,
  is_current INTEGER NOT NULL DEFAULT 1,
  rejection_reason TEXT,
  import_batch_id INTEGER REFERENCES import_batches(id) ON DELETE SET NULL,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  verified_at TEXT
);

CREATE TABLE IF NOT EXISTS toxicity_assessments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('liver', 'kidney', 'blood', 'cardiac', 'neurological', 'other')),
  assessment_date TEXT NOT NULL,
  related_result_ids TEXT NOT NULL DEFAULT '[]',
  review_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (review_status IN ('pending_review', 'reviewed', 'monitoring', 'escalated')),
  clinical_notes TEXT,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_code TEXT NOT NULL UNIQUE,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  order_id INTEGER REFERENCES test_orders(id) ON DELETE SET NULL,
  laboratory_id INTEGER NOT NULL REFERENCES laboratories(id) ON DELETE RESTRICT,
  category_id INTEGER REFERENCES diagnostic_categories(id) ON DELETE SET NULL,
  report_title TEXT NOT NULL,
  report_type TEXT NOT NULL DEFAULT 'panel' CHECK (report_type IN ('panel', 'comprehensive', 'uploaded_external')),
  collection_date TEXT NOT NULL,
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  generated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  verified_at TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'partial', 'verified')),
  file_path TEXT,
  attachment_id INTEGER REFERENCES file_attachments(id) ON DELETE SET NULL,
  authenticity_hash TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'attention', 'critical')),
  entity_type TEXT,
  entity_id INTEGER,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK (role IN ('admin', 'doctor', 'lab_professional', 'patient', 'developer')),
  permission_key TEXT NOT NULL,
  access_level TEXT NOT NULL,
  description TEXT,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(role, permission_key)
);

CREATE TABLE IF NOT EXISTS security_policies (
  policy_key TEXT PRIMARY KEY,
  policy_value TEXT NOT NULL,
  description TEXT,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS developer_secrets (
  secret_key TEXT PRIMARY KEY,
  encrypted_value TEXT NOT NULL,
  masked_preview TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'integration',
  description TEXT,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS developer_patient_access_grants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  developer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  approved_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  previous_value TEXT,
  new_value TEXT,
  ip_address TEXT,
  session_id INTEGER,
  request_id TEXT,
  approval_info TEXT,
  integrity_hash TEXT,
  timestamp TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Enforce append-only immutability on audit_logs
CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'Audit logs are immutable and cannot be modified');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'Audit logs are immutable and cannot be deleted');
END;

CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_patients_code ON patients(patient_code);
CREATE INDEX IF NOT EXISTS idx_patients_user ON patients(user_id);
CREATE INDEX IF NOT EXISTS idx_assignments_doctor ON doctor_patient_assignments(doctor_id, access_status);
CREATE INDEX IF NOT EXISTS idx_assignments_patient ON doctor_patient_assignments(patient_id, access_status);
CREATE INDEX IF NOT EXISTS idx_history_patient ON medical_history(patient_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_tests_category ON diagnostic_tests(category_id);
CREATE INDEX IF NOT EXISTS idx_ranges_lookup ON reference_ranges(test_id, sex, effective_from);
CREATE INDEX IF NOT EXISTS idx_orders_patient ON test_orders(patient_id, order_date DESC);
CREATE INDEX IF NOT EXISTS idx_results_patient_current ON test_results(patient_id, is_current, collection_date DESC);
CREATE INDEX IF NOT EXISTS idx_results_order ON test_results(order_id);
CREATE INDEX IF NOT EXISTS idx_results_test ON test_results(test_id, patient_id, collection_date);
CREATE INDEX IF NOT EXISTS idx_toxicity_patient ON toxicity_assessments(patient_id, category);
CREATE INDEX IF NOT EXISTS idx_reports_patient ON reports(patient_id, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_dev_grants ON developer_patient_access_grants(developer_id, patient_id, status);
`;

export function initializeSchema(db: DatabaseSync): void {
  db.exec(SCHEMA_SQL);
}
