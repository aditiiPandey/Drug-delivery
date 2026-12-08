export type UserRole = 'admin' | 'doctor' | 'lab_professional' | 'patient' | 'developer';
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
  status: string;
  mfaVerified?: boolean;
  mfaEnabled?: boolean;
}

export interface PatientSummary {
  id: number;
  patient_code: string;
  full_name: string;
  date_of_birth: string;
  age_years?: number;
  sex: 'M' | 'F' | 'O';
  blood_group: string | null;
  contact: string;
  email: string | null;
  address?: string | null;
  emergency_contact?: string | null;
  status: string;
  is_demo: number;
  created_at?: string;
  last_visit?: string | null;
  total_investigations?: number;
  abnormal_count?: number;
}

export interface DashboardSummary {
  totalInvestigations: number;
  previousPeriodInvestigations: number;
  normalParameters: number;
  applicableVerifiedCount: number;
  normalPercentage: number;
  belowRangeCount: number;
  aboveRangeCount: number;
  criticalCount: number;
  unverifiedCount: number;
  pendingReportsCount: number;
  recentReportsCount: number;
  statusDistribution: Array<{
    key: 'normal' | 'below_range' | 'above_range' | 'critical' | 'pending' | 'unverified';
    label: string;
    count: number;
  }>;
}

export interface TestResultRecord {
  id: number;
  order_id: number;
  patient_id: number;
  patient_code?: string;
  patient_name?: string;
  test_id: number;
  test_name: string;
  test_code: string;
  category_id?: number;
  category_name: string;
  measured_value: number;
  unit: string;
  lower_limit: number | null;
  upper_limit: number | null;
  critical_low: number | null;
  critical_high: number | null;
  result_status: ResultStatus;
  verification_status: VerificationStatus;
  source: string;
  collection_date: string;
  version: number;
  entered_by_name?: string | null;
  verified_by_name?: string | null;
  verified_at?: string | null;
  report_id?: number | null;
  report_code?: string | null;
  report_status?: string | null;
  is_demo: number;
}

export interface ReportRecord {
  id: number;
  report_code: string;
  patient_id: number;
  patient_code?: string;
  patient_name?: string;
  order_id: number | null;
  laboratory_id: number;
  laboratory_name?: string;
  category_id: number | null;
  category_name?: string | null;
  report_title: string;
  report_type: string;
  collection_date: string;
  generated_at: string;
  verified_at: string | null;
  verification_status: 'pending' | 'partial' | 'verified';
  verified_by_name?: string | null;
  authenticity_hash: string;
  attachment_id?: number | null;
  is_demo: number;
}

export interface ParameterComparison {
  testId: number;
  testName: string;
  testCode: string;
  categoryName: string;
  unit: string;
  currentValue: number;
  previousValue: number | null;
  delta: number | null;
  deltaPercent: number | null;
  lowerLimit: number | null;
  upperLimit: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  resultStatus: ResultStatus;
  verificationStatus: string;
  collectionDate: string;
  previousDate: string | null;
  isRepeatedAbnormality: boolean;
  isNewlyAbnormal: boolean;
  history: Array<{
    id: number;
    collectionDate: string;
    measuredValue: number;
    resultStatus: ResultStatus;
    lowerLimit: number | null;
    upperLimit: number | null;
  }>;
}
