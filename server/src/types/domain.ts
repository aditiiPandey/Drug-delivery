export type UserRole = 'admin' | 'doctor' | 'lab_professional' | 'patient' | 'developer';
export type UserStatus = 'active' | 'suspended' | 'pending';
export type Sex = 'M' | 'F' | 'O';
export type PatientStatus = 'active' | 'inactive' | 'archived';

export type ResultStatus =
  | 'normal'
  | 'below_range'
  | 'above_range'
  | 'critical_low'
  | 'critical_high'
  | 'unverified'
  | 'no_applicable_range';

export type VerificationStatus =
  | 'entered'
  | 'validated'
  | 'unverified'
  | 'verified'
  | 'rejected'
  | 'superseded'
  | 'corrected';

export type ResultSource =
  | 'laboratory_entered'
  | 'patient_entered'
  | 'uploaded'
  | 'imported';

export type ToxicityCategory =
  | 'liver'
  | 'kidney'
  | 'blood'
  | 'cardiac'
  | 'neurological'
  | 'other';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  laboratoryId: number | null;
  patientId: number | null;
  status: UserStatus;
  sessionId?: number;
  mfaVerified?: boolean;
  mfaEnabled?: boolean;
}

export interface ReferenceRangeRow {
  id: number;
  test_id: number;
  laboratory_id: number | null;
  age_min_years: number;
  age_max_years: number;
  sex: 'ALL' | 'M' | 'F';
  lower_limit: number | null;
  upper_limit: number | null;
  critical_low: number | null;
  critical_high: number | null;
  method: string | null;
  effective_from: string;
  effective_to: string | null;
  is_demo: number;
  notes: string | null;
}
