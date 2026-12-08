import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, FileUp, History, Plus, Upload, XCircle } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { PatientSummary, TestResultRecord } from '../types';
import { ResultStatusBadge, VerificationBadge } from '../components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState, Modal } from '../components/ui/States';

interface CategoryItem {
  id: number;
  name: string;
}

interface TestItem {
  id: number;
  category_id: number;
  test_name: string;
  test_code: string;
  unit: string;
}

interface CsvPreview {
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

interface CsvValidatedRow {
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

export function TestResultsPage() {
  const { user } = useAuth();
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [tests, setTests] = useState<TestItem[]>([]);
  const [results, setResults] = useState<TestResultRecord[]>([]);

  const [filterPatientId, setFilterPatientId] = useState<string>('');
  const [filterCategoryId, setFilterCategoryId] = useState<string>('');
  const [filterVerStatus, setFilterVerStatus] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Manual Entry Modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    patientId: '',
    categoryId: '',
    testId: '',
    measuredValue: '',
    collectionDate: new Date().toISOString().slice(0, 10),
    verifyImmediately: false,
  });

  // CSV Import Modal
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvPatientId, setCsvPatientId] = useState('');
  const [csvPreview, setCsvPreview] = useState<CsvPreview | null>(null);
  const [csvMapping, setCsvMapping] = useState({
    testCodeColumn: '',
    testNameColumn: '',
    valueColumn: '',
    unitColumn: '',
    collectionDateColumn: '',
  });
  const [csvValidated, setCsvValidated] = useState<CsvValidatedRow[] | null>(null);

  // Document Upload & Review Modal
  const [docOpen, setDocOpen] = useState(false);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docPatientId, setDocPatientId] = useState('');
  const [docDate, setDocDate] = useState(new Date().toISOString().slice(0, 10));
  const [docUploadResp, setDocUploadResp] = useState<{
    attachmentId: number;
    originalFilename: string;
    extractedCandidates: Array<{
      testId: number;
      testCode: string;
      testName: string;
      unit: string;
      extractedValue: number;
    }>;
  } | null>(null);

  // Correction & History Modals
  const [correctTarget, setCorrectTarget] = useState<TestResultRecord | null>(null);
  const [correctValue, setCorrectValue] = useState('');
  const [correctReason, setCorrectReason] = useState('');
  const [historyTarget, setHistoryTarget] = useState<{
    result: TestResultRecord;
    versions: Array<Record<string, unknown>>;
    audits: Array<Record<string, unknown>>;
  } | null>(null);

  const loadMetadata = useCallback(async () => {
    const [pts, cats, tst] = await Promise.all([
      api.get<PatientSummary[]>('/api/patients'),
      api.get<CategoryItem[]>('/api/tests/categories'),
      api.get<TestItem[]>('/api/tests'),
    ]);
    setPatients(pts);
    setCategories(cats);
    setTests(tst);

    const defaultPid = user?.patientId ? String(user.patientId) : pts[0] ? String(pts[0].id) : '';
    setManualForm((prev) => ({
      ...prev,
      patientId: prev.patientId || defaultPid,
      categoryId: prev.categoryId || (cats[0] ? String(cats[0].id) : ''),
      testId: prev.testId || (tst[0] ? String(tst[0].id) : ''),
    }));
    setCsvPatientId((p) => p || defaultPid);
    setDocPatientId((p) => p || defaultPid);
  }, [user]);

  const loadResults = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterPatientId) params.set('patientId', filterPatientId);
      if (filterCategoryId) params.set('categoryId', filterCategoryId);
      if (filterVerStatus) params.set('verificationStatus', filterVerStatus);
      const data = await api.get<TestResultRecord[]>(`/api/results?${params.toString()}`);
      setResults(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load laboratory results.');
    } finally {
      setLoading(false);
    }
  }, [filterPatientId, filterCategoryId, filterVerStatus]);

  useEffect(() => {
    loadMetadata().catch(() => {});
  }, [loadMetadata]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  const filteredTestsForCategory = tests.filter(
    (t) => !manualForm.categoryId || t.category_id === Number(manualForm.categoryId)
  );
  const selectedTestObj = tests.find((t) => t.id === Number(manualForm.testId));

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTestObj) return;
    setError(null);
    try {
      await api.post('/api/results', {
        patientId: Number(manualForm.patientId),
        testId: selectedTestObj.id,
        measuredValue: Number(manualForm.measuredValue),
        unit: selectedTestObj.unit,
        collectionDate: manualForm.collectionDate,
        verifyImmediately: user?.role === 'lab_professional' ? manualForm.verifyImmediately : false,
      });
      setManualOpen(false);
      setManualForm((prev) => ({ ...prev, measuredValue: '' }));
      setActionMsg(
        user?.role === 'patient'
          ? 'Result submitted. It remains marked UNVERIFIED until approved by a Laboratory Professional.'
          : 'Laboratory result saved and recorded in the audit log.'
      );
      await loadResults();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save result.');
    }
  };

  const handleVerify = async (id: number, action: 'verify' | 'reject') => {
    setError(null);
    try {
      await api.post(`/api/results/${id}/verify`, {
        action,
        rejectionReason: action === 'reject' ? 'Rejected during laboratory validation' : undefined,
      });
      setActionMsg(action === 'verify' ? 'Result verified and included in clinical analytics.' : 'Result rejected.');
      await loadResults();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification action failed.');
    }
  };

  const handleCorrectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctTarget) return;
    try {
      await api.post(`/api/results/${correctTarget.id}/correct`, {
        measuredValue: Number(correctValue),
        reason: correctReason,
      });
      setCorrectTarget(null);
      setCorrectValue('');
      setCorrectReason('');
      setActionMsg('New corrected version created; previous measurement preserved in audit log.');
      await loadResults();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Correction failed.');
    }
  };

  const openHistory = async (id: number) => {
    try {
      const data = await api.get<{
        result: TestResultRecord;
        versions: Array<Record<string, unknown>>;
        audits: Array<Record<string, unknown>>;
      }>(`/api/results/${id}`);
      setHistoryTarget(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load result version history.');
    }
  };

  // CSV handlers
  const handleCsvPreview = async () => {
    if (!csvFile) return;
    const fd = new FormData();
    fd.append('file', csvFile);
    const prev = await api.upload<CsvPreview>('/api/results/csv/preview', fd);
    setCsvPreview(prev);
    setCsvMapping({
      testCodeColumn: prev.suggestedMapping.testCodeColumn ?? '',
      testNameColumn: prev.suggestedMapping.testNameColumn ?? '',
      valueColumn: prev.suggestedMapping.valueColumn ?? prev.headers[0] ?? '',
      unitColumn: prev.suggestedMapping.unitColumn ?? '',
      collectionDateColumn: prev.suggestedMapping.collectionDateColumn ?? prev.headers[0] ?? '',
    });
    setCsvValidated(null);
  };

  const handleCsvValidate = async () => {
    if (!csvFile) return;
    const fd = new FormData();
    fd.append('file', csvFile);
    fd.append('mapping', JSON.stringify(csvMapping));
    const rows = await api.upload<CsvValidatedRow[]>('/api/results/csv/validate', fd);
    setCsvValidated(rows);
  };

  const handleCsvConfirm = async () => {
    if (!csvValidated) return;
    const validRows = csvValidated.filter((r) => r.valid && r.testId && r.measuredValue !== null);
    const res = await api.post<{ importedCount: number; errors: Array<{ message: string }> }>(
      '/api/results/csv/confirm',
      {
        patientId: Number(csvPatientId),
        rows: validRows.map((r) => ({
          testId: r.testId!,
          measuredValue: r.measuredValue!,
          unit: r.unit,
          collectionDate: r.collectionDate,
        })),
      }
    );
    setCsvOpen(false);
    setCsvPreview(null);
    setCsvValidated(null);
    setActionMsg(`CSV import complete: ${res.importedCount} unverified rows staged for verification.`);
    await loadResults();
  };

  // Document upload handlers
  const handleDocUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) return;
    const fd = new FormData();
    fd.append('file', docFile);
    fd.append('patientId', docPatientId);
    const resp = await api.upload<NonNullable<typeof docUploadResp>>('/api/results/upload', fd);
    setDocUploadResp(resp);
  };

  const handleConfirmDocCandidates = async () => {
    if (!docUploadResp) return;
    await api.post(`/api/results/upload/${docUploadResp.attachmentId}/confirm`, {
      collectionDate: docDate,
      rows: docUploadResp.extractedCandidates.map((c) => ({
        testId: c.testId,
        measuredValue: c.extractedValue,
        unit: c.unit,
      })),
    });
    setDocOpen(false);
    setDocUploadResp(null);
    setActionMsg('Reviewed extracted values saved as unverified results.');
    await loadResults();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E2DB] pb-4">
        <div>
          <h1 className="font-serif-heading text-2xl font-semibold text-[#1F3A5F]">
            Laboratory Results & Verification Pipeline
          </h1>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Manual entry, CSV import, document review, and strict laboratory verification lifecycle
          </p>
        </div>

        {user?.role !== 'doctor' && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setDocOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs font-medium text-[#1E2630] hover:border-[#2A7F7A]"
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.5} />
              Upload PDF/Image
            </button>
            <button
              type="button"
              onClick={() => setCsvOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs font-medium text-[#1E2630] hover:border-[#2A7F7A]"
            >
              <FileUp className="h-3.5 w-3.5" strokeWidth={1.5} />
              Import CSV
            </button>
            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#236A66]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
              {user?.role === 'patient' ? 'Submit own reading' : 'Enter result'}
            </button>
          </div>
        )}
      </div>

      {actionMsg && (
        <div className="rounded-[4px] border border-[#C6DFD3] bg-[#F0F7F4] px-4 py-2.5 text-xs text-[#246347]">
          {actionMsg}
        </div>
      )}
      {error && <ErrorState message={error} onRetry={loadResults} />}

      {/* Filters */}
      <div className="flex flex-wrap gap-2.5">
        {user?.role !== 'patient' && (
          <select
            value={filterPatientId}
            onChange={(e) => setFilterPatientId(e.target.value)}
            className="rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs"
          >
            <option value="">All accessible patients</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name} ({p.patient_code})
              </option>
            ))}
          </select>
        )}
        <select
          value={filterCategoryId}
          onChange={(e) => setFilterCategoryId(e.target.value)}
          className="rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={filterVerStatus}
          onChange={(e) => setFilterVerStatus(e.target.value)}
          className="rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs"
        >
          <option value="">All verification states</option>
          <option value="verified">Verified</option>
          <option value="unverified">Unverified</option>
          <option value="corrected">Corrected (Unverified)</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      {loading ? (
        <LoadingState />
      ) : results.length === 0 ? (
        <EmptyState
          title="No laboratory results found"
          description="Adjust filters or record a new diagnostic measurement."
        />
      ) : (
        <div className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Patient</th>
                <th className="px-3 py-2.5 font-medium">Test</th>
                <th className="px-3 py-2.5 text-right font-medium">Value</th>
                <th className="px-3 py-2.5 font-medium">Unit</th>
                <th className="px-3 py-2.5 font-medium">Ref Range</th>
                <th className="px-3 py-2.5 font-medium">Classification</th>
                <th className="px-3 py-2.5 font-medium">Verification</th>
                <th className="px-3 py-2.5 font-medium">Collected</th>
                <th className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {results.map((r) => (
                <tr key={r.id} className="hover:bg-[#FAF8F5]">
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-[#1E2630]">{r.patient_name}</div>
                    <div className="text-[11px] text-[#6B7280] tabular-nums">{r.patient_code}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-[#1E2630]">{r.test_name}</div>
                    <div className="text-[11px] text-[#6B7280]">
                      {r.category_name} · v{r.version} · {r.source.replace('_', ' ')}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                    {r.measured_value}
                  </td>
                  <td className="px-3 py-2.5 text-[#6B7280]">{r.unit}</td>
                  <td className="px-3 py-2.5 text-[#6B7280] tabular-nums">
                    {r.verification_status !== 'verified'
                      ? 'Pending verification'
                      : r.lower_limit != null && r.upper_limit != null
                      ? `${r.lower_limit}–${r.upper_limit}`
                      : 'No applicable range'}
                  </td>
                  <td className="px-3 py-2.5">
                    <ResultStatusBadge status={r.result_status} />
                  </td>
                  <td className="px-3 py-2.5">
                    <VerificationBadge status={r.verification_status} />
                  </td>
                  <td className="px-3 py-2.5 text-[#6B7280] tabular-nums">{r.collection_date}</td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {user?.role === 'lab_professional' &&
                        r.verification_status !== 'verified' &&
                        r.verification_status !== 'rejected' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleVerify(r.id, 'verify')}
                              className="inline-flex items-center gap-1 rounded-[4px] bg-[#2A7F7A] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#236A66]"
                            >
                              <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} />
                              Verify
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVerify(r.id, 'reject')}
                              className="inline-flex items-center gap-1 rounded-[4px] border border-[#E6BABA] px-2 py-1 text-[11px] font-medium text-[#B83A3A]"
                            >
                              <XCircle className="h-3 w-3" strokeWidth={1.5} />
                              Reject
                            </button>
                          </>
                        )}
                      {user?.role !== 'doctor' && (
                        <button
                          type="button"
                          onClick={() => {
                            setCorrectTarget(r);
                            setCorrectValue(String(r.measured_value));
                          }}
                          className="rounded-[4px] border border-[#E6E2DB] bg-white px-2 py-1 text-[11px] text-[#1F3A5F] hover:border-[#2A7F7A]"
                        >
                          Correct
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openHistory(r.id)}
                        className="rounded-[4px] border border-[#E6E2DB] bg-white p-1 text-[#6B7280] hover:text-[#1F3A5F]"
                        title="Version & Audit History"
                      >
                        <History className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Manual Entry Modal */}
      <Modal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        title={user?.role === 'patient' ? 'Submit Personal Test Reading' : 'Manual Laboratory Result Entry'}
        subtitle="Units are locked to the standardized diagnostic test definition"
      >
        <form onSubmit={handleManualSubmit} className="space-y-3">
          {user?.role !== 'patient' && (
            <div>
              <label className="block text-xs font-medium">Patient *</label>
              <select
                required
                value={manualForm.patientId}
                onChange={(e) => setManualForm({ ...manualForm, patientId: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.patient_code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium">Diagnostic Category *</label>
            <select
              value={manualForm.categoryId}
              onChange={(e) => {
                const catId = e.target.value;
                const firstInCat = tests.find((t) => t.category_id === Number(catId));
                setManualForm({
                  ...manualForm,
                  categoryId: catId,
                  testId: firstInCat ? String(firstInCat.id) : '',
                });
              }}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium">Diagnostic Test *</label>
            <select
              required
              value={manualForm.testId}
              onChange={(e) => setManualForm({ ...manualForm, testId: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
            >
              {filteredTestsForCategory.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.test_name} ({t.test_code})
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium">Measured Value *</label>
              <input
                type="number"
                step="any"
                required
                value={manualForm.measuredValue}
                onChange={(e) => setManualForm({ ...manualForm, measuredValue: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Unit (Locked)</label>
              <input
                type="text"
                readOnly
                value={selectedTestObj?.unit ?? ''}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] px-3 py-1.5 text-sm text-[#6B7280]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium">Collection Date *</label>
            <input
              type="date"
              required
              value={manualForm.collectionDate}
              onChange={(e) => setManualForm({ ...manualForm, collectionDate: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>

          {user?.role === 'lab_professional' && (
            <label className="flex items-center gap-2 text-xs text-[#1E2630]">
              <input
                type="checkbox"
                checked={manualForm.verifyImmediately}
                onChange={(e) =>
                  setManualForm({ ...manualForm, verifyImmediately: e.target.checked })
                }
              />
              Mark as Laboratory Verified immediately upon validation
            </label>
          )}

          {user?.role === 'patient' && (
            <div className="rounded-[4px] border border-[#E6D6B8] bg-[#FDF9F1] p-2.5 text-xs text-[#8F5E0C]">
              Patient-submitted values remain marked UNVERIFIED and cannot trigger toxicity alerts until verified by an authorized Laboratory Professional.
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setManualOpen(false)}
              className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 text-xs font-medium text-white"
            >
              Save result
            </button>
          </div>
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        title="CSV Laboratory Result Import"
        subtitle="Preview columns, map fields, validate units, and confirm unverified import"
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            {user?.role !== 'patient' && (
              <div>
                <label className="block font-medium">Target Patient</label>
                <select
                  value={csvPatientId}
                  onChange={(e) => setCsvPatientId(e.target.value)}
                  className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.patient_code})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block font-medium">Select CSV File</label>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => setCsvFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full text-xs"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={!csvFile}
            onClick={handleCsvPreview}
            className="rounded-[4px] bg-[#1F3A5F] px-3 py-1.5 font-medium text-white disabled:opacity-50"
          >
            Preview CSV contents
          </button>

          {csvPreview && (
            <div className="space-y-3 border-t border-[#E6E2DB] pt-3">
              <div className="font-medium text-[#1F3A5F]">
                Map Columns ({csvPreview.totalRows} rows detected)
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {[
                  ['testCodeColumn', 'Test Code Column'],
                  ['testNameColumn', 'Test Name Column'],
                  ['valueColumn', 'Measured Value Column *'],
                  ['unitColumn', 'Unit Column'],
                  ['collectionDateColumn', 'Collection Date Column *'],
                ].map(([key, label]) => (
                  <div key={key}>
                    <label className="block text-[11px] text-[#6B7280]">{label}</label>
                    <select
                      value={csvMapping[key as keyof typeof csvMapping]}
                      onChange={(e) =>
                        setCsvMapping({ ...csvMapping, [key]: e.target.value })
                      }
                      className="mt-0.5 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-2 py-1"
                    >
                      <option value="">-- Not mapped --</option>
                      {csvPreview.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCsvValidate}
                className="rounded-[4px] border border-[#2A7F7A] bg-white px-3 py-1.5 font-medium text-[#2A7F7A]"
              >
                Validate rows & units
              </button>
            </div>
          )}

          {csvValidated && (
            <div className="space-y-3 border-t border-[#E6E2DB] pt-3">
              <div className="max-h-56 overflow-y-auto border border-[#E6E2DB]">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5]">
                    <tr>
                      <th className="px-2 py-1.5">Row</th>
                      <th className="px-2 py-1.5">Test</th>
                      <th className="px-2 py-1.5 text-right">Value</th>
                      <th className="px-2 py-1.5">Unit</th>
                      <th className="px-2 py-1.5">Date</th>
                      <th className="px-2 py-1.5">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2DB]">
                    {csvValidated.map((r) => (
                      <tr key={r.rowIndex}>
                        <td className="px-2 py-1.5">{r.rowIndex}</td>
                        <td className="px-2 py-1.5">{r.testName}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.measuredValue ?? '—'}</td>
                        <td className="px-2 py-1.5">{r.unit}</td>
                        <td className="px-2 py-1.5">{r.collectionDate}</td>
                        <td className={`px-2 py-1.5 ${r.valid ? 'text-[#2F7D5B]' : 'text-[#B83A3A]'}`}>
                          {r.valid ? 'Valid' : r.error}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={csvValidated.filter((r) => r.valid).length === 0}
                  onClick={handleCsvConfirm}
                  className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white disabled:opacity-50"
                >
                  Confirm import ({csvValidated.filter((r) => r.valid).length} valid rows)
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* PDF/Image Upload & Review Modal */}
      <Modal
        open={docOpen}
        onClose={() => setDocOpen(false)}
        title="Upload Laboratory Document (PDF / JPG / PNG)"
        subtitle="Files are stored privately. Extracted values require explicit confirmation before saving."
      >
        <form onSubmit={handleDocUpload} className="space-y-3 text-xs">
          {user?.role !== 'patient' && (
            <div>
              <label className="block font-medium">Patient</label>
              <select
                value={docPatientId}
                onChange={(e) => setDocPatientId(e.target.value)}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.patient_code})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block font-medium">Document File (PDF, JPG, PNG — max 10 MB)</label>
            <input
              type="file"
              required
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full"
            />
          </div>
          <button
            type="submit"
            className="rounded-[4px] bg-[#1F3A5F] px-3.5 py-1.5 font-medium text-white"
          >
            Upload & inspect document
          </button>
        </form>

        {docUploadResp && (
          <div className="mt-4 space-y-3 border-t border-[#E6E2DB] pt-3 text-xs">
            <div className="font-medium text-[#2F7D5B]">
              Stored privately: {docUploadResp.originalFilename}
            </div>
            {docUploadResp.extractedCandidates.length === 0 ? (
              <p className="text-[#6B7280]">
                No structured numeric values were automatically detected in this file. You may close this dialog or enter results manually.
              </p>
            ) : (
              <>
                <div className="rounded-[4px] border border-[#ECD4A6] bg-[#FDF6E9] p-2.5 text-[#8F5E0C]">
                  Review extracted candidates below. Nothing is saved until you confirm.
                </div>
                <div>
                  <label className="block font-medium">Collection Date</label>
                  <input
                    type="date"
                    value={docDate}
                    onChange={(e) => setDocDate(e.target.value)}
                    className="mt-1 rounded-[4px] border border-[#E6E2DB] px-2.5 py-1"
                  />
                </div>
                <div className="space-y-1.5">
                  {docUploadResp.extractedCandidates.map((c, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-[4px] border border-[#E6E2DB] px-3 py-1.5"
                    >
                      <span>{c.testName}</span>
                      <span className="font-medium tabular-nums">
                        {c.extractedValue} {c.unit}
                      </span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleConfirmDocCandidates}
                  className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white"
                >
                  Confirm & save as unverified results
                </button>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* Correction Modal */}
      <Modal
        open={Boolean(correctTarget)}
        onClose={() => setCorrectTarget(null)}
        title={`Correct Measurement — ${correctTarget?.test_name ?? ''}`}
        subtitle="Original value is preserved as superseded in version history and audit logs"
      >
        <form onSubmit={handleCorrectSubmit} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium">
              New Value ({correctTarget?.unit})
            </label>
            <input
              type="number"
              step="any"
              required
              value={correctValue}
              onChange={(e) => setCorrectValue(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium">Reason for Correction *</label>
            <input
              type="text"
              required
              minLength={3}
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              placeholder="e.g. Repeat analyzer calibration check"
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCorrectTarget(null)}
              className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white"
            >
              Create corrected version
            </button>
          </div>
        </form>
      </Modal>

      {/* Version & Audit History Modal */}
      <Modal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={`Result Version & Audit History — ${historyTarget?.result.test_name ?? ''}`}
        maxWidth="max-w-2xl"
      >
        {historyTarget && (
          <div className="space-y-4 text-xs">
            <div>
              <h4 className="mb-2 font-semibold text-[#1F3A5F]">Version Chain</h4>
              <div className="divide-y divide-[#E6E2DB] border border-[#E6E2DB]">
                {historyTarget.versions.map((v, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2">
                    <div>
                      <span className="font-medium">v{String(v.version)}</span> —{' '}
                      <span className="tabular-nums font-semibold">
                        {String(v.measured_value)} {String(v.unit)}
                      </span>
                    </div>
                    <div className="text-[#6B7280]">
                      {String(v.verification_status)} · {String(v.created_at).slice(0, 16)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 className="mb-2 font-semibold text-[#1F3A5F]">Audit Log Events</h4>
              <div className="divide-y divide-[#E6E2DB] border border-[#E6E2DB]">
                {historyTarget.audits.map((a, i) => (
                  <div key={i} className="px-3 py-2">
                    <div className="flex justify-between font-medium">
                      <span>{String(a.action)}</span>
                      <span className="text-[#6B7280] tabular-nums">{String(a.timestamp)}</span>
                    </div>
                    <div className="text-[11px] text-[#6B7280]">
                      Actor: {String(a.actor_name ?? 'System')} ({String(a.user_role ?? '')})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
