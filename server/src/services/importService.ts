import { parse } from 'csv-parse/sync';
import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from '../db/connection.js';
import type { AuthUser } from '../types/domain.js';
import { createTestResult } from './resultService.js';
import { recordAudit } from './auditService.js';

export interface CsvPreviewResult {
  headers: string[];
  sampleRows: Array<Record<string, string>>;
  totalRows: number;
  suggestedMapping: {
    testCodeColumn: string | null;
    testNameColumn: string | null;
    valueColumn: string | null;
    unitColumn: string | null;
    collectionDateColumn: string | null;
  };
}

export function previewCsvBuffer(buffer: Buffer): CsvPreviewResult {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const records = parse(text, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  }) as Array<Record<string, string>>;

  const headers = records.length > 0 ? Object.keys(records[0]) : [];
  const lowerHeaders = headers.map((h) => ({ raw: h, lower: h.toLowerCase() }));

  const findCol = (patterns: string[]) =>
    lowerHeaders.find((h) => patterns.some((p) => h.lower.includes(p)))?.raw ?? null;

  return {
    headers,
    sampleRows: records.slice(0, 15),
    totalRows: records.length,
    suggestedMapping: {
      testCodeColumn: findCol(['test_code', 'code', 'testcode']),
      testNameColumn: findCol(['test_name', 'test', 'parameter', 'investigation']),
      valueColumn: findCol(['value', 'measured', 'result', 'observed']),
      unitColumn: findCol(['unit', 'units']),
      collectionDateColumn: findCol(['collection_date', 'date', 'collected']),
    },
  };
}

export interface CsvValidatedRow {
  rowIndex: number;
  testId: number | null;
  testCode: string;
  testName: string;
  measuredValue: number | null;
  unit: string;
  expectedUnit: string | null;
  collectionDate: string;
  valid: boolean;
  error: string | null;
}

export function validateCsvWithMapping(
  db: DatabaseSync,
  buffer: Buffer,
  mapping: {
    testCodeColumn?: string | null;
    testNameColumn?: string | null;
    valueColumn: string;
    unitColumn?: string | null;
    collectionDateColumn: string;
  }
): CsvValidatedRow[] {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const records = parse(text, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  }) as Array<Record<string, string>>;

  const tests = db
    .prepare(
      `SELECT id, test_code, test_name, unit, plausibility_min, plausibility_max
       FROM diagnostic_tests WHERE is_active = 1`
    )
    .all() as Array<{
    id: number;
    test_code: string;
    test_name: string;
    unit: string;
    plausibility_min: number | null;
    plausibility_max: number | null;
  }>;

  const byCode = new Map(tests.map((t) => [t.test_code.toLowerCase(), t]));
  const byName = new Map(tests.map((t) => [t.test_name.toLowerCase(), t]));

  return records.map((row, idx) => {
    const rawCode = mapping.testCodeColumn ? (row[mapping.testCodeColumn] ?? '').trim() : '';
    const rawName = mapping.testNameColumn ? (row[mapping.testNameColumn] ?? '').trim() : '';
    const rawVal = (row[mapping.valueColumn] ?? '').trim();
    const rawUnit = mapping.unitColumn ? (row[mapping.unitColumn] ?? '').trim() : '';
    const rawDate = (row[mapping.collectionDateColumn] ?? '').trim();

    const matchedTest =
      (rawCode ? byCode.get(rawCode.toLowerCase()) : undefined) ??
      (rawName ? byName.get(rawName.toLowerCase()) : undefined);

    if (!matchedTest) {
      return {
        rowIndex: idx + 1,
        testId: null,
        testCode: rawCode,
        testName: rawName || rawCode || 'Unknown',
        measuredValue: null,
        unit: rawUnit,
        expectedUnit: null,
        collectionDate: rawDate,
        valid: false,
        error: `No active diagnostic test matched "${rawCode || rawName}".`,
      };
    }

    const numVal = Number(rawVal);
    if (!rawVal || !Number.isFinite(numVal)) {
      return {
        rowIndex: idx + 1,
        testId: matchedTest.id,
        testCode: matchedTest.test_code,
        testName: matchedTest.test_name,
        measuredValue: null,
        unit: rawUnit || matchedTest.unit,
        expectedUnit: matchedTest.unit,
        collectionDate: rawDate,
        valid: false,
        error: `Invalid numeric value "${rawVal}".`,
      };
    }

    const unitToUse = rawUnit || matchedTest.unit;
    if (unitToUse !== matchedTest.unit) {
      return {
        rowIndex: idx + 1,
        testId: matchedTest.id,
        testCode: matchedTest.test_code,
        testName: matchedTest.test_name,
        measuredValue: numVal,
        unit: unitToUse,
        expectedUnit: matchedTest.unit,
        collectionDate: rawDate,
        valid: false,
        error: `Unit mismatch: got "${unitToUse}", expected "${matchedTest.unit}".`,
      };
    }

    if (
      (matchedTest.plausibility_min !== null && numVal < matchedTest.plausibility_min) ||
      (matchedTest.plausibility_max !== null && numVal > matchedTest.plausibility_max)
    ) {
      return {
        rowIndex: idx + 1,
        testId: matchedTest.id,
        testCode: matchedTest.test_code,
        testName: matchedTest.test_name,
        measuredValue: numVal,
        unit: matchedTest.unit,
        expectedUnit: matchedTest.unit,
        collectionDate: rawDate,
        valid: false,
        error: `Value ${numVal} outside plausibility bounds (${matchedTest.plausibility_min ?? '-'} to ${matchedTest.plausibility_max ?? '-'}).`,
      };
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      return {
        rowIndex: idx + 1,
        testId: matchedTest.id,
        testCode: matchedTest.test_code,
        testName: matchedTest.test_name,
        measuredValue: numVal,
        unit: matchedTest.unit,
        expectedUnit: matchedTest.unit,
        collectionDate: rawDate,
        valid: false,
        error: `Date "${rawDate}" must use YYYY-MM-DD format.`,
      };
    }

    return {
      rowIndex: idx + 1,
      testId: matchedTest.id,
      testCode: matchedTest.test_code,
      testName: matchedTest.test_name,
      measuredValue: numVal,
      unit: matchedTest.unit,
      expectedUnit: matchedTest.unit,
      collectionDate: rawDate,
      valid: true,
      error: null,
    };
  });
}

export function confirmCsvImport(
  db: DatabaseSync,
  params: {
    patientId: number;
    laboratoryId?: number | null;
    attachmentId?: number | null;
    rows: Array<{ testId: number; measuredValue: number; unit: string; collectionDate: string }>;
    actor: AuthUser;
    ipAddress?: string | null;
  }
) {
  const batchRes = db
    .prepare(
      `INSERT INTO import_batches (patient_id, uploaded_by, source_type, file_attachment_id, row_count, imported_count, status)
       VALUES (?, ?, 'csv', ?, ?, 0, 'staged')`
    )
    .run(params.patientId, params.actor.id, params.attachmentId ?? null, params.rows.length);

  const batchId = Number(batchRes.lastInsertRowid);
  const created: unknown[] = [];
  const errors: Array<{ index: number; testId: number; message: string }> = [];

  for (let i = 0; i < params.rows.length; i++) {
    const r = params.rows[i];
    try {
      const saved = createTestResult(db, {
        patientId: params.patientId,
        testId: r.testId,
        laboratoryId: params.laboratoryId ?? params.actor.laboratoryId ?? 1,
        measuredValue: r.measuredValue,
        unit: r.unit,
        collectionDate: r.collectionDate,
        source: 'imported',
        verifyImmediately: false,
        importBatchId: batchId,
        actor: params.actor,
        ipAddress: params.ipAddress,
      });
      created.push(saved);
    } catch (err) {
      errors.push({
        index: i,
        testId: r.testId,
        message: err instanceof Error ? err.message : 'Import row failed',
      });
    }
  }

  db.prepare(`UPDATE import_batches SET imported_count = ?, status = 'confirmed' WHERE id = ?`).run(
    created.length,
    batchId
  );

  recordAudit(db, {
    userId: params.actor.id,
    userRole: params.actor.role,
    action: 'CSV_IMPORT_CONFIRMED',
    entityType: 'import_batch',
    entityId: batchId,
    newValue: { patientId: params.patientId, importedCount: created.length, errorCount: errors.length },
    ipAddress: params.ipAddress ?? null,
  });

  return { batchId, importedCount: created.length, errors, created };
}

/**
 * Lightweight text-pattern extractor for PDF text streams (when text is embedded).
 * Never auto-saves: extracted candidates are returned to a mandatory user review UI.
 */
export function extractTextCandidatesFromDocument(
  db: DatabaseSync,
  buffer: Buffer,
  mimeType: string
): Array<{
  testId: number;
  testCode: string;
  testName: string;
  unit: string;
  extractedValue: number;
  confidenceNote: string;
}> {
  if (mimeType !== 'application/pdf') {
    return [];
  }
  const rawText = buffer.toString('latin1');
  const tests = db
    .prepare('SELECT id, test_code, test_name, unit, plausibility_min, plausibility_max FROM diagnostic_tests WHERE is_active = 1')
    .all() as Array<{
    id: number;
    test_code: string;
    test_name: string;
    unit: string;
    plausibility_min: number | null;
    plausibility_max: number | null;
  }>;

  const matches: Array<{
    testId: number;
    testCode: string;
    testName: string;
    unit: string;
    extractedValue: number;
    confidenceNote: string;
  }> = [];

  for (const t of tests) {
    const escaped = t.test_name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`${escaped}\\s*[:\\-]?\\s*(\\d+(?:\\.\\d+)?)`, 'i');
    const m = rawText.match(regex);
    if (m) {
      const val = Number(m[1]);
      if (
        Number.isFinite(val) &&
        (t.plausibility_min === null || val >= t.plausibility_min) &&
        (t.plausibility_max === null || val <= t.plausibility_max)
      ) {
        matches.push({
          testId: t.id,
          testCode: t.test_code,
          testName: t.test_name,
          unit: t.unit,
          extractedValue: val,
          confidenceNote: 'Parsed from document text — requires explicit review before saving',
        });
      }
    }
  }
  return matches;
}

export function confirmExtractedUploadResults(
  db: DatabaseSync,
  params: {
    attachmentId: number;
    patientId: number;
    collectionDate: string;
    rows: Array<{ testId: number; measuredValue: number; unit: string }>;
    actor: AuthUser;
    ipAddress?: string | null;
  }
) {
  return withTransaction(db, () => {
    const saved: unknown[] = [];
    for (const r of params.rows) {
      const res = createTestResult(db, {
        patientId: params.patientId,
        testId: r.testId,
        measuredValue: r.measuredValue,
        unit: r.unit,
        collectionDate: params.collectionDate,
        source: 'uploaded',
        verifyImmediately: false,
        actor: params.actor,
        ipAddress: params.ipAddress,
      });
      saved.push(res);
    }
    db.prepare(`UPDATE file_attachments SET review_status = 'confirmed' WHERE id = ?`).run(
      params.attachmentId
    );
    return saved;
  });
}
