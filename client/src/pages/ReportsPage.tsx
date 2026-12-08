import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Download, Eye, Search, Upload } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { PatientSummary, ReportRecord } from '../types';
import { DemoBadge } from '../components/ui/DemoBanner';
import { VerificationBadge } from '../components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState, Modal } from '../components/ui/States';

interface CategoryItem {
  id: number;
  name: string;
}

export function ReportsPage() {
  const { user } = useAuth();
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [patients, setPatients] = useState<PatientSummary[]>([]);

  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadPatientId, setUploadPatientId] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadDate, setUploadDate] = useState(new Date().toISOString().slice(0, 10));
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get<CategoryItem[]>('/api/tests/categories'),
      api.get<PatientSummary[]>('/api/patients'),
    ])
      .then(([cats, pts]) => {
        setCategories(cats);
        setPatients(pts);
        setUploadPatientId(user?.patientId ? String(user.patientId) : pts[0] ? String(pts[0].id) : '');
      })
      .catch(() => {});
  }, [user]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (categoryId) params.set('categoryId', categoryId);
      if (status) params.set('status', status);
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      const data = await api.get<ReportRecord[]>(`/api/reports?${params.toString()}`);
      setReports(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reports.');
    } finally {
      setLoading(false);
    }
  }, [q, categoryId, status, fromDate, toDate]);

  useEffect(() => {
    const t = setTimeout(loadReports, 150);
    return () => clearTimeout(t);
  }, [loadReports]);

  const handleUploadReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('patientId', uploadPatientId);
      fd.append('reportTitle', uploadTitle || uploadFile.name);
      fd.append('collectionDate', uploadDate);
      await api.upload('/api/reports/upload', fd);
      setUploadOpen(false);
      setUploadFile(null);
      setUploadTitle('');
      await loadReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'External report upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E2DB] pb-4">
        <div>
          <h1 className="font-serif-heading text-2xl font-semibold text-[#1F3A5F]">
            Diagnostic Report Management
          </h1>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Structured laboratory reports, server-generated clinical PDFs, and external document uploads
          </p>
        </div>

        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#236A66]"
        >
          <Upload className="h-4 w-4" strokeWidth={1.5} />
          Upload external report
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex min-w-[200px] items-center rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5">
          <Search className="mr-2 h-3.5 w-3.5 text-[#6B7280]" strokeWidth={1.5} />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Report ID, title, patient..."
            className="w-full text-xs focus:outline-none"
          />
        </div>

        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5 text-xs"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5 text-xs"
        >
          <option value="">All statuses</option>
          <option value="verified">Verified</option>
          <option value="partial">Partial</option>
          <option value="pending">Pending</option>
        </select>

        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5 text-xs"
        />
        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5 text-xs"
        />
      </div>

      {error && <ErrorState message={error} onRetry={loadReports} />}

      {loading ? (
        <LoadingState />
      ) : reports.length === 0 ? (
        <EmptyState
          title="No diagnostic reports matched"
          description="Adjust your search filters or upload an external diagnostic report."
        />
      ) : (
        <div className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Report ID</th>
                <th className="px-3 py-2.5 font-medium">Title & Category</th>
                <th className="px-3 py-2.5 font-medium">Patient</th>
                <th className="px-3 py-2.5 font-medium">Collection Date</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {reports.map((rep) => (
                <tr key={rep.id} className="hover:bg-[#FAF8F5]">
                  <td className="px-4 py-3 font-medium text-[#1F3A5F] tabular-nums">
                    <div className="flex items-center gap-1.5">
                      <span>{rep.report_code}</span>
                      {rep.is_demo === 1 && <DemoBadge />}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-medium text-[#1E2630]">{rep.report_title}</div>
                    <div className="text-[11px] text-[#6B7280]">
                      {rep.category_name ?? 'External Document'} · {rep.laboratory_name}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <Link
                      to={`/patients/${rep.patient_id}`}
                      className="font-medium text-[#1E2630] hover:text-[#2A7F7A] hover:underline"
                    >
                      {rep.patient_name}
                    </Link>
                    <div className="text-[11px] text-[#6B7280] tabular-nums">{rep.patient_code}</div>
                  </td>
                  <td className="px-3 py-3 text-[#6B7280] tabular-nums">{rep.collection_date}</td>
                  <td className="px-3 py-3">
                    <VerificationBadge status={rep.verification_status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <Link
                        to={`/reports/${rep.id}`}
                        className="inline-flex items-center gap-1 rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1 font-medium text-[#1F3A5F] hover:border-[#2A7F7A]"
                      >
                        <Eye className="h-3.5 w-3.5" strokeWidth={1.5} />
                        View
                      </Link>
                      <a
                        href={`/api/reports/${rep.id}/pdf`}
                        className="inline-flex items-center gap-1 rounded-[4px] bg-[#2A7F7A] px-2.5 py-1 font-medium text-white hover:bg-[#236A66]"
                      >
                        <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                        PDF
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Upload External Diagnostic Report"
        subtitle="PDF, JPG, or PNG files are stored privately and marked pending review"
      >
        <form onSubmit={handleUploadReport} className="space-y-3 text-xs">
          {user?.role !== 'patient' && (
            <div>
              <label className="block font-medium">Patient *</label>
              <select
                value={uploadPatientId}
                onChange={(e) => setUploadPatientId(e.target.value)}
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
            <label className="block font-medium">Report Title *</label>
            <input
              type="text"
              required
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              placeholder="e.g. Outside Complete Blood Count Report"
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium">Collection Date *</label>
            <input
              type="date"
              required
              value={uploadDate}
              onChange={(e) => setUploadDate(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium">Report File (PDF, JPG, PNG) *</label>
            <input
              type="file"
              required
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white disabled:opacity-60"
            >
              {uploading ? 'Uploading...' : 'Upload report'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
