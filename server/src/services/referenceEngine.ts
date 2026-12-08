import type { DatabaseSync } from 'node:sqlite';
import type { ReferenceRangeRow, ResultStatus, Sex, VerificationStatus } from '../types/domain.js';

export function calculateAgeAtDate(dateOfBirth: string, targetDate: string): number {
  const dob = new Date(`${dateOfBirth.slice(0, 10)}T00:00:00Z`);
  const target = new Date(`${targetDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dob.getTime()) || Number.isNaN(target.getTime())) {
    return 0;
  }
  const diffMs = target.getTime() - dob.getTime();
  if (diffMs < 0) return 0;
  // Accurate age in years accounting for leap years
  const years = diffMs / (365.2425 * 24 * 60 * 60 * 1000);
  return Math.floor(years * 100) / 100;
}

export interface RangeLookupParams {
  testId: number;
  laboratoryId: number | null;
  method?: string | null;
  patientSex: Sex;
  patientDob: string;
  collectionDate: string;
}

export function selectApplicableReferenceRange(
  db: DatabaseSync,
  params: RangeLookupParams
): ReferenceRangeRow | null {
  const ageYears = calculateAgeAtDate(params.patientDob, params.collectionDate);
  const collectionDay = params.collectionDate.slice(0, 10);
  const targetSex = params.patientSex === 'M' || params.patientSex === 'F' ? params.patientSex : 'ALL';
  const targetMethod = params.method?.trim() || null;

  const candidates = db
    .prepare(`
      SELECT *
      FROM reference_ranges
      WHERE test_id = ?
        AND age_min_years <= ?
        AND age_max_years >= ?
        AND (sex = ? OR sex = 'ALL')
        AND (laboratory_id = ? OR laboratory_id IS NULL)
        AND effective_from <= ?
        AND (effective_to IS NULL OR effective_to >= ?)
        AND (method IS NULL OR ? IS NULL OR lower(method) = lower(?))
    `)
    .all(
      params.testId,
      ageYears,
      ageYears,
      targetSex,
      params.laboratoryId ?? -1,
      collectionDay,
      collectionDay,
      targetMethod,
      targetMethod
    ) as unknown as ReferenceRangeRow[];

  if (!candidates || candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => {
    // 1. Exact laboratory match
    const aLab = a.laboratory_id === params.laboratoryId && params.laboratoryId !== null ? 0 : 1;
    const bLab = b.laboratory_id === params.laboratoryId && params.laboratoryId !== null ? 0 : 1;
    if (aLab !== bLab) return aLab - bLab;

    // 2. Exact method match
    const aMethod =
      targetMethod && a.method && a.method.toLowerCase() === targetMethod.toLowerCase() ? 0 : 1;
    const bMethod =
      targetMethod && b.method && b.method.toLowerCase() === targetMethod.toLowerCase() ? 0 : 1;
    if (aMethod !== bMethod) return aMethod - bMethod;

    // 3. Exact sex match over ALL
    const aSex = a.sex === targetSex ? 0 : 1;
    const bSex = b.sex === targetSex ? 0 : 1;
    if (aSex !== bSex) return aSex - bSex;

    // 4. Narrower age band specificity
    const aSpan = a.age_max_years - a.age_min_years;
    const bSpan = b.age_max_years - b.age_min_years;
    if (aSpan !== bSpan) return aSpan - bSpan;

    // 5. Most recent effective_from
    return b.effective_from.localeCompare(a.effective_from);
  });

  return candidates[0] ?? null;
}

export function classifyWithRange(
  measuredValue: number,
  range: ReferenceRangeRow | null
): ResultStatus {
  if (!range) {
    return 'no_applicable_range';
  }
  if (range.critical_low !== null && measuredValue <= range.critical_low) {
    return 'critical_low';
  }
  if (range.critical_high !== null && measuredValue >= range.critical_high) {
    return 'critical_high';
  }
  if (range.lower_limit !== null && measuredValue < range.lower_limit) {
    return 'below_range';
  }
  if (range.upper_limit !== null && measuredValue > range.upper_limit) {
    return 'above_range';
  }
  if (range.lower_limit === null && range.upper_limit === null) {
    return 'no_applicable_range';
  }
  return 'normal';
}

export function classifyMeasuredValue(
  measuredValue: number,
  range: ReferenceRangeRow | null,
  verificationStatus: VerificationStatus
): ResultStatus {
  if (verificationStatus !== 'verified') {
    return 'unverified';
  }
  return classifyWithRange(measuredValue, range);
}

export function formatReferenceInterval(range: ReferenceRangeRow | null, unit: string): string {
  if (!range) return 'No applicable range';
  if (range.lower_limit !== null && range.upper_limit !== null) {
    return `${range.lower_limit} – ${range.upper_limit} ${unit}`;
  }
  if (range.upper_limit !== null) {
    return `< ${range.upper_limit} ${unit}`;
  }
  if (range.lower_limit !== null) {
    return `> ${range.lower_limit} ${unit}`;
  }
  return 'No applicable range';
}
