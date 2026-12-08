-- Reference PostgreSQL DDL for Diagnostic Health Monitoring System (Production Deployment)
-- Local development defaults to built-in SQLite; set DATABASE_URL when migrating to PostgreSQL.

CREATE TABLE laboratories (
  id SERIAL PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  address TEXT NOT NULL,
  contact VARCHAR(180) NOT NULL,
  accreditation VARCHAR(140),
  header_note TEXT,
  footer_disclaimer TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(140) NOT NULL,
  email VARCHAR(200) NOT NULL UNIQUE,
  phone VARCHAR(40),
  password_hash TEXT NOT NULL,
  role VARCHAR(32) NOT NULL CHECK (role IN ('admin', 'doctor', 'lab_professional', 'patient')),
  laboratory_id INTEGER REFERENCES laboratories(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'pending')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  ip_address VARCHAR(64),
  user_agent TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE patients (
  id SERIAL PRIMARY KEY,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  patient_code VARCHAR(40) NOT NULL UNIQUE,
  full_name VARCHAR(160) NOT NULL,
  date_of_birth DATE NOT NULL,
  sex CHAR(1) NOT NULL CHECK (sex IN ('M', 'F', 'O')),
  blood_group VARCHAR(12),
  contact VARCHAR(60) NOT NULL,
  email VARCHAR(200),
  address TEXT,
  emergency_contact VARCHAR(160),
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE doctor_patient_assignments (
  id SERIAL PRIMARY KEY,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  access_status VARCHAR(24) NOT NULL DEFAULT 'active',
  notes TEXT,
  UNIQUE(doctor_id, patient_id)
);

CREATE TABLE diagnostic_categories (
  id SERIAL PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE diagnostic_tests (
  id SERIAL PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES diagnostic_categories(id),
  test_name VARCHAR(160) NOT NULL,
  test_code VARCHAR(40) NOT NULL UNIQUE,
  unit VARCHAR(40) NOT NULL,
  method VARCHAR(140),
  description TEXT,
  plausibility_min DOUBLE PRECISION,
  plausibility_max DOUBLE PRECISION,
  toxicity_category VARCHAR(32),
  interpretation_low TEXT,
  interpretation_high TEXT,
  interpretation_normal TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE reference_ranges (
  id SERIAL PRIMARY KEY,
  test_id INTEGER NOT NULL REFERENCES diagnostic_tests(id) ON DELETE CASCADE,
  laboratory_id INTEGER REFERENCES laboratories(id) ON DELETE CASCADE,
  age_min_years DOUBLE PRECISION NOT NULL DEFAULT 0,
  age_max_years DOUBLE PRECISION NOT NULL DEFAULT 150,
  sex VARCHAR(8) NOT NULL DEFAULT 'ALL',
  lower_limit DOUBLE PRECISION,
  upper_limit DOUBLE PRECISION,
  critical_low DOUBLE PRECISION,
  critical_high DOUBLE PRECISION,
  method VARCHAR(140),
  effective_from DATE NOT NULL DEFAULT '2020-01-01',
  effective_to DATE,
  is_demo BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE test_orders (
  id SERIAL PRIMARY KEY,
  order_code VARCHAR(48) NOT NULL UNIQUE,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  laboratory_id INTEGER NOT NULL REFERENCES laboratories(id),
  category_id INTEGER REFERENCES diagnostic_categories(id),
  order_date DATE NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'ordered',
  ordered_by INTEGER REFERENCES users(id),
  notes TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE test_results (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES test_orders(id) ON DELETE CASCADE,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  test_id INTEGER NOT NULL REFERENCES diagnostic_tests(id),
  measured_value DOUBLE PRECISION NOT NULL,
  unit VARCHAR(40) NOT NULL,
  reference_range_id INTEGER REFERENCES reference_ranges(id),
  result_status VARCHAR(32) NOT NULL,
  verification_status VARCHAR(32) NOT NULL,
  source VARCHAR(32) NOT NULL,
  entered_by INTEGER NOT NULL REFERENCES users(id),
  verified_by INTEGER REFERENCES users(id),
  collection_date DATE NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  supersedes_result_id INTEGER REFERENCES test_results(id),
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  rejection_reason TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);

CREATE TABLE toxicity_assessments (
  id SERIAL PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  category VARCHAR(32) NOT NULL,
  assessment_date DATE NOT NULL,
  related_result_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  review_status VARCHAR(32) NOT NULL DEFAULT 'pending_review',
  clinical_notes TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE reports (
  id SERIAL PRIMARY KEY,
  report_code VARCHAR(48) NOT NULL UNIQUE,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  order_id INTEGER REFERENCES test_orders(id) ON DELETE SET NULL,
  laboratory_id INTEGER NOT NULL REFERENCES laboratories(id),
  category_id INTEGER REFERENCES diagnostic_categories(id),
  report_title VARCHAR(200) NOT NULL,
  report_type VARCHAR(32) NOT NULL DEFAULT 'panel',
  collection_date DATE NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  generated_by INTEGER REFERENCES users(id),
  verified_by INTEGER REFERENCES users(id),
  verified_at TIMESTAMPTZ,
  verification_status VARCHAR(24) NOT NULL DEFAULT 'pending',
  file_path TEXT,
  authenticity_hash VARCHAR(64) NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_role VARCHAR(32),
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(80) NOT NULL,
  previous_value JSONB,
  new_value JSONB,
  ip_address VARCHAR(64),
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
