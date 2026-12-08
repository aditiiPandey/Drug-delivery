import { useEffect, useState, useCallback } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { ParameterComparison, PatientSummary } from '../types';
import { DemoBanner } from '../components/ui/DemoBanner';
import { RangeBar } from '../components/ui/RangeBar';
import { ResultStatusBadge } from '../components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { TrendChart } from '../components/charts/TrendChart';

interface AnalyticsPayload {
  comparisons: ParameterComparison[];
  breakdown: {
    highParameters: ParameterComparison[];
    lowParameters: ParameterComparison[];
    normalParameters: ParameterComparison[];
    repeatedAbnormalities: ParameterComparison[];
    newlyAbnormal: ParameterComparison[];
  };
}

export function HealthAnalyticsPage() {
  const { user } = useAuth();
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(
    user?.patientId ?? null
  );
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'high' | 'low' | 'normal' | 'repeated' | 'newly'>('all');
  const [selectedTestId, setSelectedTestId] = useState<number | null>(null);
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<PatientSummary[]>('/api/patients')
      .then((pts) => {
        setPatients(pts);
        if (!selectedPatientId && pts[0]) setSelectedPatientId(pts[0].id);
      })
      .catch(() => {});
  }, [selectedPatientId]);

  const loadAnalytics = useCallback(async () => {
    if (!selectedPatientId) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ patientId: String(selectedPatientId) });
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      const res = await api.get<AnalyticsPayload>(`/api/analytics?${params.toString()}`);
      setData(res);
      if (res.comparisons.length > 0 && !res.comparisons.some((c) => c.testId === selectedTestId)) {
        setSelectedTestId(res.comparisons[0].testId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load health analytics.');
    } finally {
      setLoading(false);
    }
  }, [selectedPatientId, fromDate, toDate, selectedTestId]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const currentPatient = patients.find((p) => p.id === selectedPatientId);

  const visibleRows = (() => {
    if (!data) return [];
    switch (activeTab) {
      case 'high':
        return data.breakdown.highParameters;
      case 'low':
        return data.breakdown.lowParameters;
      case 'normal':
        return data.breakdown.normalParameters;
      case 'repeated':
        return data.breakdown.repeatedAbnormalities;
      case 'newly':
        return data.breakdown.newlyAbnormal;
      default:
        return data.comparisons;
    }
  })();

  const focusedChart = data?.comparisons.find((c) => c.testId === selectedTestId) ?? null;

  return (
    <div className="space-y-6">
      <DemoBanner visible={Boolean(currentPatient?.is_demo)} />

      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E2DB] pb-4">
        <div>
          <h1 className="font-serif-heading text-2xl font-semibold text-[#1F3A5F]">
            Health Analytics & Historical Trends
          </h1>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Verified parameter comparisons against configured reference intervals and longitudinal biomarker trajectories
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user?.role !== 'patient' && patients.length > 0 && (
            <select
              value={selectedPatientId ?? ''}
              onChange={(e) => setSelectedPatientId(Number(e.target.value))}
              className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5 text-xs"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.patient_code})
                </option>
              ))}
            </select>
          )}
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From date"
            className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5 text-xs"
          />
          <span className="text-xs text-[#6B7280]">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To date"
            className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5 text-xs"
          />
        </div>
      </div>

      <div className="rounded-[4px] border border-[#E6E2DB] bg-white px-4 py-2.5 text-xs text-[#6B7280]">
        Clinical Interpretation Note: Only verified laboratory results are included in longitudinal analytics. Numerical trend direction requires clinical correlation before inferring improvement or deterioration.
      </div>

      {error && <ErrorState message={error} onRetry={loadAnalytics} />}

      {loading || !data ? (
        <LoadingState message="Calculating historical parameter analytics..." />
      ) : data.comparisons.length === 0 ? (
        <EmptyState
          title="No verified analytical data"
          description="Verify laboratory results in the Test Results module to inspect historical trends and reference interval comparisons."
        />
      ) : (
        <>
          {/* Interactive Focused Trend Chart + Key Biomarker Grid */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                Historical Trend Analysis
              </h2>
              <select
                value={selectedTestId ?? ''}
                onChange={(e) => setSelectedTestId(Number(e.target.value))}
                className="rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs"
              >
                {data.comparisons.map((c) => (
                  <option key={c.testId} value={c.testId}>
                    {c.testName} ({c.unit})
                  </option>
                ))}
              </select>
            </div>

            {focusedChart && (
              <TrendChart
                title={`${focusedChart.testName} (${focusedChart.categoryName})`}
                unit={focusedChart.unit}
                data={focusedChart.history}
                lowerLimit={focusedChart.lowerLimit}
                upperLimit={focusedChart.upperLimit}
                height={260}
              />
            )}
          </section>

          {/* Abnormality Breakdown Filter Tabs */}
          <section className="rounded-[4px] border border-[#E6E2DB] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E2DB] px-4 py-3">
              <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                Reference Range Comparison & Abnormality Analysis
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {[
                  ['all', `All (${data.comparisons.length})`],
                  ['high', `High (${data.breakdown.highParameters.length})`],
                  ['low', `Low (${data.breakdown.lowParameters.length})`],
                  ['normal', `Normal (${data.breakdown.normalParameters.length})`],
                  ['repeated', `Repeated (${data.breakdown.repeatedAbnormalities.length})`],
                  ['newly', `Newly abnormal (${data.breakdown.newlyAbnormal.length})`],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveTab(key as typeof activeTab)}
                    className={`rounded-[4px] border px-2.5 py-1 text-xs font-medium ${
                      activeTab === key
                        ? 'border-[#1F3A5F] bg-[#1F3A5F] text-white'
                        : 'border-[#E6E2DB] bg-white text-[#1E2630] hover:border-[#2A7F7A]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Parameter</th>
                    <th className="px-3 py-2.5 text-right font-medium">Current</th>
                    <th className="px-3 py-2.5 text-right font-medium">Previous</th>
                    <th className="px-3 py-2.5 text-right font-medium">Change</th>
                    <th className="px-3 py-2.5 font-medium">Reference Interval</th>
                    <th className="px-3 py-2.5 font-medium">Visual Position</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2DB]">
                  {visibleRows.map((row) => (
                    <tr
                      key={row.testId}
                      onClick={() => setSelectedTestId(row.testId)}
                      className="cursor-pointer hover:bg-[#FAF8F5]"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#1E2630]">{row.testName}</div>
                        <div className="flex flex-wrap gap-1.5 text-[10px] text-[#6B7280]">
                          <span>{row.categoryName}</span>
                          {row.isRepeatedAbnormality && (
                            <span className="font-medium text-[#8F5E0C]">· Repeated abnormal</span>
                          )}
                          {row.isNewlyAbnormal && (
                            <span className="font-medium text-[#B83A3A]">· Newly abnormal</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums">
                        {row.currentValue}{' '}
                        <span className="font-normal text-[#6B7280]">{row.unit}</span>
                      </td>
                      <td className="px-3 py-3 text-right text-[#6B7280] tabular-nums">
                        {row.previousValue !== null ? `${row.previousValue} ${row.unit}` : '—'}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {row.delta !== null
                          ? `${row.delta > 0 ? '+' : ''}${row.delta} (${row.deltaPercent !== null && row.deltaPercent > 0 ? '+' : ''}${row.deltaPercent ?? 0}%)`
                          : '—'}
                      </td>
                      <td className="px-3 py-3 text-[#6B7280] tabular-nums">
                        {row.lowerLimit != null && row.upperLimit != null
                          ? `${row.lowerLimit} – ${row.upperLimit}`
                          : 'No range'}
                      </td>
                      <td className="px-3 py-3">
                        <RangeBar
                          value={row.currentValue}
                          lower={row.lowerLimit}
                          upper={row.upperLimit}
                          status={row.resultStatus}
                          unit={row.unit}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <ResultStatusBadge status={row.resultStatus} />
                      </td>
                      <td className="px-4 py-3 text-right text-[#6B7280] tabular-nums">
                        {row.collectionDate}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
