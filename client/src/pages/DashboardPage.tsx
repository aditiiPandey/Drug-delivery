import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Download, Eye, Plus, CheckCircle2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type {
  DashboardSummary,
  PatientSummary,
  ReportRecord,
  TestResultRecord,
} from '../types';
import { DemoBanner, DemoBadge } from '../components/ui/DemoBanner';
import { ResultStatusBadge, VerificationBadge } from '../components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';

interface DashboardPayload {
  accessiblePatients: PatientSummary[];
  selectedPatient: PatientSummary | null;
  summary: DashboardSummary | null;
  recentActivity: TestResultRecord[];
  recentReports: ReportRecord[];
  pendingVerificationQueue: Array<{
    id: number;
    patient_id: number;
    measured_value: number;
    unit: string;
    collection_date: string;
    source: string;
    verification_status: string;
    patient_code: string;
    full_name?: string;
    patient_name: string;
    test_name: string;
    test_code: string;
  }>;
  lastUpdated: string;
}

const DIST_COLORS: Record<string, string> = {
  normal: '#2F7D5B',
  below_range: '#C98A1B',
  above_range: '#D69E36',
  critical: '#B83A3A',
  pending: '#6B7280',
  unverified: '#A68A56',
};

export function DashboardPage() {
  const { user } = useAuth();
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null);
  const [period, setPeriod] = useState<'all' | '90d' | '180d' | '365d' | 'custom'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);

  const computeDates = useCallback(() => {
    if (period === 'custom') {
      return { from: fromDate, to: toDate };
    }
    if (period === 'all') return { from: '', to: '' };
    const days = period === '90d' ? 90 : period === '180d' ? 180 : 365;
    const end = new Date();
    const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
    return {
      from: start.toISOString().slice(0, 10),
      to: end.toISOString().slice(0, 10),
    };
  }, [period, fromDate, toDate]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { from, to } = computeDates();
      const params = new URLSearchParams();
      if (selectedPatientId) params.set('patientId', String(selectedPatientId));
      if (from) params.set('fromDate', from);
      if (to) params.set('toDate', to);
      const res = await api.get<DashboardPayload>(`/api/dashboard?${params.toString()}`);
      setData(res);
      if (!selectedPatientId && res.selectedPatient) {
        setSelectedPatientId(res.selectedPatient.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load diagnostic overview.');
    } finally {
      setLoading(false);
    }
  }, [selectedPatientId, computeDates]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleQuickVerify = async (resultId: number) => {
    setVerifyingId(resultId);
    try {
      await api.post(`/api/results/${resultId}/verify`, { action: 'verify' });
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifyingId(null);
    }
  };

  if (loading && !data) return <LoadingState message="Loading Diagnostic Health Overview..." />;
  if (error && !data) return <ErrorState message={error} onRetry={loadDashboard} />;

  const patient = data?.selectedPatient;
  const summary = data?.summary;
  const distTotal = summary
    ? summary.statusDistribution.reduce((acc, item) => acc + item.count, 0)
    : 0;
  const latestReport = data?.recentReports?.[0] ?? null;

  return (
    <div className="space-y-6">
      <DemoBanner visible={Boolean(patient?.is_demo)} />

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E6E2DB] pb-4">
        <div>
          <h1 className="font-serif-heading text-2xl font-semibold text-[#1F3A5F]">
            Diagnostic Health Overview
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B7280]">
            {patient ? (
              <>
                <span>
                  Patient:{' '}
                  <Link
                    to={`/patients/${patient.id}`}
                    className="font-medium text-[#1E2630] hover:text-[#2A7F7A] hover:underline"
                  >
                    {patient.full_name}
                  </Link>
                </span>
                <span className="tabular-nums">ID: {patient.patient_code}</span>
              </>
            ) : (
              <span>No patient record selected</span>
            )}
            <span>
              Last updated:{' '}
              {data?.lastUpdated ? data.lastUpdated.slice(0, 16).replace('T', ' ') : '—'}
            </span>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {user?.role !== 'patient' && (data?.accessiblePatients?.length ?? 0) > 0 && (
            <select
              aria-label="Selected patient"
              value={selectedPatientId ?? ''}
              onChange={(e) => setSelectedPatientId(Number(e.target.value))}
              className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5 text-xs text-[#1E2630] focus:border-[#2A7F7A] focus:outline-none"
            >
              {data?.accessiblePatients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.patient_code})
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Report period"
            value={period}
            onChange={(e) => setPeriod(e.target.value as typeof period)}
            className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5 text-xs text-[#1E2630] focus:border-[#2A7F7A] focus:outline-none"
          >
            <option value="all">All dates</option>
            <option value="90d">Last 90 days</option>
            <option value="180d">Last 6 months</option>
            <option value="365d">Last 12 months</option>
            <option value="custom">Custom range</option>
          </select>

          {period === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-[4px] border border-[#E6E2DB] bg-white px-2 py-1 text-xs"
              />
              <span className="text-xs text-[#6B7280]">to</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-[4px] border border-[#E6E2DB] bg-white px-2 py-1 text-xs"
              />
            </div>
          )}

          {latestReport && (
            <a
              href={`/api/reports/${latestReport.id}/pdf`}
              className="transition-clinical inline-flex items-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#236A66]"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
              Export report
            </a>
          )}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={loadDashboard} />}

      {!patient || !summary ? (
        <EmptyState
          title="No diagnostic records yet"
          description="Enter or upload laboratory investigations to populate your diagnostic overview."
          action={
            <Link
              to="/results"
              className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3.5 py-2 text-xs font-medium text-white"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
              Enter or upload results
            </Link>
          }
        />
      ) : (
        <>
          {/* Summary Figures Strip (No icon-in-circle SaaS tiles) */}
          <div className="grid grid-cols-2 border border-[#E6E2DB] bg-white sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#E6E2DB]">
            <div className="p-4">
              <div className="text-xs text-[#6B7280]">Total Investigations</div>
              <div className="mt-1 text-2xl font-semibold text-[#1F3A5F] tabular-nums">
                {summary.totalInvestigations}
              </div>
              <div className="mt-1 text-[11px] text-[#6B7280] tabular-nums">
                Prior period: {summary.previousPeriodInvestigations}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-[#6B7280]">Normal Parameters</div>
              <div className="mt-1 text-2xl font-semibold text-[#2F7D5B] tabular-nums">
                {summary.normalParameters}
                <span className="ml-1.5 text-sm font-normal text-[#6B7280]">
                  ({summary.normalPercentage}%)
                </span>
              </div>
              <div className="mt-1 text-[11px] text-[#6B7280] tabular-nums">
                Denominator: {summary.applicableVerifiedCount} verified w/ range
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-[#6B7280]">Abnormal Parameters</div>
              <div className="mt-1 text-2xl font-semibold text-[#C98A1B] tabular-nums">
                {summary.belowRangeCount + summary.aboveRangeCount + summary.criticalCount}
              </div>
              <div className="mt-1 text-[11px] text-[#6B7280] tabular-nums">
                {summary.belowRangeCount} low · {summary.aboveRangeCount} high ·{' '}
                <span className={summary.criticalCount > 0 ? 'font-medium text-[#B83A3A]' : ''}>
                  {summary.criticalCount} critical
                </span>
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-[#6B7280]">Pending Reports</div>
              <div className="mt-1 text-2xl font-semibold text-[#1E2630] tabular-nums">
                {summary.pendingReportsCount}
              </div>
              <div className="mt-1 text-[11px] text-[#6B7280] tabular-nums">
                {summary.unverifiedCount} unverified measurements
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-[#6B7280]">Recent Reports</div>
              <div className="mt-1 text-2xl font-semibold text-[#1F3A5F] tabular-nums">
                {summary.recentReportsCount}
              </div>
              <div className="mt-1 text-[11px]">
                <Link to="/reports" className="text-[#2A7F7A] hover:underline">
                  View report archive
                </Link>
              </div>
            </div>
          </div>

          {/* Health Status Distribution Bar */}
          <section className="rounded-[4px] border border-[#E6E2DB] bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                  Parameter Status Distribution
                </h2>
                <p className="text-xs text-[#6B7280]">
                  Mutually exclusive primary classification across current parameters (no overall composite score).
                </p>
              </div>
              <span className="text-xs text-[#6B7280] tabular-nums">
                Total classified + pending: {distTotal}
              </span>
            </div>

            <div className="flex h-3 w-full overflow-hidden rounded-[3px] border border-[#E6E2DB] bg-[#FAF8F5]">
              {distTotal > 0 &&
                summary.statusDistribution
                  .filter((d) => d.count > 0)
                  .map((d) => (
                    <div
                      key={d.key}
                      style={{
                        width: `${(d.count / distTotal) * 100}%`,
                        backgroundColor: DIST_COLORS[d.key],
                      }}
                      title={`${d.label}: ${d.count}`}
                    />
                  ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
              {summary.statusDistribution.map((d) => (
                <div key={d.key} className="flex items-center gap-1.5 text-xs">
                  <span
                    className="h-2.5 w-2.5 rounded-[2px]"
                    style={{ backgroundColor: DIST_COLORS[d.key] }}
                  />
                  <span className="text-[#6B7280]">{d.label}:</span>
                  <span className="font-medium text-[#1E2630] tabular-nums">{d.count}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Main Asymmetric Grid: Diagnostic Activity (left 7 cols) & Reports + Verification Queue (right 5 cols) */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Recent Diagnostic Activity */}
            <section className="rounded-[4px] border border-[#E6E2DB] bg-white lg:col-span-7">
              <div className="flex items-center justify-between border-b border-[#E6E2DB] px-4 py-3">
                <div>
                  <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                    Recent Diagnostic Activity
                  </h2>
                  <p className="text-xs text-[#6B7280]">
                    Latest laboratory parameters and verification status
                  </p>
                </div>
                <Link
                  to="/results"
                  className="text-xs font-medium text-[#2A7F7A] hover:underline"
                >
                  Manage results
                </Link>
              </div>

              {data.recentActivity.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#6B7280]">
                  No diagnostic measurements match the selected period.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Test Name</th>
                        <th className="px-3 py-2.5 font-medium">Date</th>
                        <th className="px-3 py-2.5 text-right font-medium">Observed</th>
                        <th className="px-3 py-2.5 font-medium">Result Status</th>
                        <th className="px-3 py-2.5 font-medium">Report Status</th>
                        <th className="px-4 py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E2DB]">
                      {data.recentActivity.map((row) => (
                        <tr key={row.id} className="hover:bg-[#FAF8F5]">
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-[#1E2630]">{row.test_name}</span>
                              {row.is_demo === 1 && <DemoBadge />}
                            </div>
                            <div className="text-[11px] text-[#6B7280]">{row.category_name}</div>
                          </td>
                          <td className="px-3 py-2.5 text-[#6B7280] tabular-nums">
                            {row.collection_date}
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium text-[#1E2630] tabular-nums">
                            {row.measured_value}{' '}
                            <span className="font-normal text-[#6B7280]">{row.unit}</span>
                          </td>
                          <td className="px-3 py-2.5">
                            <ResultStatusBadge status={row.result_status} />
                          </td>
                          <td className="px-3 py-2.5">
                            <VerificationBadge status={row.verification_status} />
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {row.report_id ? (
                              <Link
                                to={`/reports/${row.report_id}`}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#2A7F7A] hover:underline"
                              >
                                <Eye className="h-3.5 w-3.5" strokeWidth={1.5} />
                                View
                              </Link>
                            ) : (
                              <Link
                                to="/results"
                                className="text-xs font-medium text-[#2A7F7A] hover:underline"
                              >
                                Details
                              </Link>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Right Column: Recent Reports + Lab Pending Queue */}
            <div className="space-y-6 lg:col-span-5">
              <section className="rounded-[4px] border border-[#E6E2DB] bg-white">
                <div className="flex items-center justify-between border-b border-[#E6E2DB] px-4 py-3">
                  <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                    Recent Reports
                  </h2>
                  <Link to="/reports" className="text-xs font-medium text-[#2A7F7A] hover:underline">
                    All reports
                  </Link>
                </div>

                {data.recentReports.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#6B7280]">
                    No reports generated for this patient yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E6E2DB]">
                    {data.recentReports.slice(0, 6).map((rep) => (
                      <div
                        key={rep.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[#FAF8F5]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-medium text-[#1E2630]">
                              {rep.report_title}
                            </span>
                            <VerificationBadge status={rep.verification_status} />
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#6B7280] tabular-nums">
                            {rep.report_code} · Collected {rep.collection_date}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Link
                            to={`/reports/${rep.id}`}
                            className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1 text-xs font-medium text-[#1F3A5F] hover:border-[#2A7F7A]"
                          >
                            View
                          </Link>
                          <a
                            href={`/api/reports/${rep.id}/pdf`}
                            className="rounded-[4px] border border-[#E6E2DB] bg-white px-2 py-1 text-xs text-[#2A7F7A] hover:border-[#2A7F7A]"
                            title="Download PDF"
                          >
                            PDF
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {(user?.role === 'lab_professional' || user?.role === 'admin') && (
                <section className="rounded-[4px] border border-[#E6E2DB] bg-white">
                  <div className="flex items-center justify-between border-b border-[#E6E2DB] px-4 py-3">
                    <div>
                      <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                        Pending Verification Queue
                      </h2>
                      <p className="text-xs text-[#6B7280]">
                        Patient-submitted and unverified entries
                      </p>
                    </div>
                  </div>
                  {data.pendingVerificationQueue.length === 0 ? (
                    <div className="p-5 text-center text-xs text-[#6B7280]">
                      All laboratory results are currently verified.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E6E2DB]">
                      {data.pendingVerificationQueue.slice(0, 6).map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-[#1E2630]">
                              {item.test_name}:{' '}
                              <span className="tabular-nums">
                                {item.measured_value} {item.unit}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#6B7280]">
                              {item.patient_name} ({item.patient_code}) · {item.collection_date}
                            </div>
                          </div>
                          {user.role === 'lab_professional' ? (
                            <button
                              type="button"
                              disabled={verifyingId === item.id}
                              onClick={() => handleQuickVerify(item.id)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-[4px] bg-[#2A7F7A] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#236A66] disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                              Verify
                            </button>
                          ) : (
                            <VerificationBadge status={item.verification_status} />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
