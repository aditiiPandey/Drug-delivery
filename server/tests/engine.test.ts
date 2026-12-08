import { describe, it, expect, beforeEach } from 'vitest';
import { setupTestApp } from './testHelper.js';
import {
  classifyMeasuredValue,
  selectApplicableReferenceRange,
} from '../src/services/referenceEngine.js';

describe('Diagnostic Reference-Range & Classification Engine', () => {
  let db: ReturnType<typeof setupTestApp>['db'];

  beforeEach(() => {
    db = setupTestApp().db;
  });

  it('selects sex-specific and age-specific reference ranges accurately', () => {
    const hgb = db.prepare(`SELECT id FROM diagnostic_tests WHERE test_code = 'CBC-HGB'`).get() as {
      id: number;
    };

    const maleRange = selectApplicableReferenceRange(db, {
      testId: hgb.id,
      laboratoryId: 1,
      patientSex: 'M',
      patientDob: '1984-05-14',
      collectionDate: '2026-12-01',
    });
    expect(maleRange?.lower_limit).toBe(13.0);
    expect(maleRange?.upper_limit).toBe(17.0);

    const femaleRange = selectApplicableReferenceRange(db, {
      testId: hgb.id,
      laboratoryId: 1,
      patientSex: 'F',
      patientDob: '1991-09-22',
      collectionDate: '2026-12-01',
    });
    expect(femaleRange?.lower_limit).toBe(12.0);
    expect(femaleRange?.upper_limit).toBe(15.0);

    const pediatricRange = selectApplicableReferenceRange(db, {
      testId: hgb.id,
      laboratoryId: 1,
      patientSex: 'M',
      patientDob: '2016-07-10',
      collectionDate: '2026-12-01',
    });
    expect(pediatricRange?.lower_limit).toBe(11.5);
    expect(pediatricRange?.upper_limit).toBe(15.5);
  });

  it('selects range matching collection effective date', () => {
    const test = db.prepare(`SELECT id FROM diagnostic_tests WHERE test_code = 'LFT-ALT'`).get() as {
      id: number;
    };
    // Insert a historical range ending 2024-12-31 and a newer one from 2025-01-01
    db.prepare(
      `INSERT INTO reference_ranges (test_id, sex, age_min_years, age_max_years, lower_limit, upper_limit, effective_from, effective_to, is_demo)
       VALUES (?, 'M', 18, 150, 5, 35, '2018-01-01', '2024-12-31', 1)`
    ).run(test.id);
    db.prepare(
      `INSERT INTO reference_ranges (test_id, sex, age_min_years, age_max_years, lower_limit, upper_limit, effective_from, effective_to, is_demo)
       VALUES (?, 'M', 18, 150, 12, 50, '2025-01-01', NULL, 1)`
    ).run(test.id);

    const oldRange = selectApplicableReferenceRange(db, {
      testId: test.id,
      laboratoryId: 1,
      patientSex: 'M',
      patientDob: '1984-05-14',
      collectionDate: '2023-06-01',
    });
    expect(oldRange?.upper_limit).toBe(35);

    const newRange = selectApplicableReferenceRange(db, {
      testId: test.id,
      laboratoryId: 1,
      patientSex: 'M',
      patientDob: '1984-05-14',
      collectionDate: '2026-06-01',
    });
    expect(newRange?.upper_limit).toBe(50);
  });

  it('classifies normal, below, above, critical low, critical high, missing range, and unverified', () => {
    const hgb = db.prepare(`SELECT id FROM diagnostic_tests WHERE test_code = 'CBC-HGB'`).get() as {
      id: number;
    };
    const range = selectApplicableReferenceRange(db, {
      testId: hgb.id,
      laboratoryId: 1,
      patientSex: 'M',
      patientDob: '1984-05-14',
      collectionDate: '2026-12-01',
    });

    expect(classifyMeasuredValue(14.5, range, 'verified')).toBe('normal');
    expect(classifyMeasuredValue(11.2, range, 'verified')).toBe('below_range');
    expect(classifyMeasuredValue(18.1, range, 'verified')).toBe('above_range');
    expect(classifyMeasuredValue(6.5, range, 'verified')).toBe('critical_low');
    expect(classifyMeasuredValue(21.0, range, 'verified')).toBe('critical_high');
    expect(classifyMeasuredValue(14.5, null, 'verified')).toBe('no_applicable_range');
    expect(classifyMeasuredValue(21.0, range, 'unverified')).toBe('unverified');
  });
});
