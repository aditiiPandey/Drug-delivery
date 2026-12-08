import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { ParameterComparison, PatientSummary, ToxicityCategory } from '../types';
import { DemoBanner } from '../components/ui/DemoBanner';
import { ResultStatusBadge } from '../components/ui/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { TrendChart } from '../components/charts/TrendChart';

interface ToxicityCategorySummary {
  category: ToxicityCategory;
  label: string;
  description: string;
  configuredBiomarkerCount: number;
  evaluatedBiomarkerCount: number;
  abnormalVerifiedCount: number;
  latestResultDate: string | null;
  reviewStatus: string;
  latestAssessment: {
    id: number;
    clinical_notes: string | null;
    review_status: string;
    reviewer_name: string | null;
    reviewed_at: string | null;
  } | null;
  biomarkers: ParameterComparison[];
}

interface ToxicityAlert {
  resultId: number;
  testId: number;
  parameterName: string;
  category: ToxicityCategory;
  measuredValue: number;
  unit: string;
  lowerLimit: number | null;
  upperLimit: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  alertTier: 'critical_alert' | 'clinically_significant' | 'outside_range';
  reasons: string[];
  collectionDate: string;
  verificationStatus: 'verified';
}

interface ToxicityPayload {
  categories: ToxicityCategorySummary[];
  alerts: ToxicityAlert[];
  assessments: Array<{
    id: number;
    category: ToxicityCategory;
    assessment_date: string;
    review_status: string;
    clinical_notes: string | null;
    reviewer_name: string | null;
  }>;
  excludedUnverifiedCount: number;
  disclaimer: string;
}

const ALERT_TIER_LABEL: Record<ToxicityAlert['alertTier'], { text: string; cls: string }> = {
  critical_alert: {
    text: 'Critical Laboratory Alert',
    cls: 'border-[#E6BABA] bg-[#FBEEEE] text-[#922B2B]',
  },
  clinically_significant: {
    text: 'Clinically Significant Abnormality',
    cls: 'border-[#ECD4A6] bg-[#FDF6E9] text-[#8F5E0C]',
  },
  outside_range: {
    text: 'Outside Reference Range',
    cls: 'border-[#E6D6B8] bg-[#FAF8F5] text-[#7A5210]',
  },
};

export function ToxicityAnalysisPage() {
  const { user } = useAuth();
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(
    user?.patientId ?? null
  );
  const [activeCategory, setActiveCategory] = useState<ToxicityCategory>('liver');
  const [data, setData] = useState<ToxicityPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [reviewStatus, setReviewStatus] = useState<'reviewed' | 'monitoring' | 'escalated'>(
    'monitoring'
  );
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    api
      .get<PatientSummary[]>('/api/patients')
      .then((pts) => {
        setPatients(pts);
        if (!selectedPatientId && pts[0]) setSelectedPatientId(pts[0].id);
      })
      .catch(() => {});
  }, [selectedPatientId]);

  const loadToxicity = useCallback(async () => {
    if (!selectedPatientId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<ToxicityPayload>(
        `/api/toxicity?patientId=${selectedPatientId}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load toxicity analysis.');
    } finally {
      setLoading(false);
    }
  }, [selectedPatientId]);

  useEffect(() => {
    loadToxicity();
  }, [loadToxicity]);

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) return;
    setSavingNote(true);
    try {
      await api.post('/api/toxicity/assessments', {
        patientId: selectedPatientId,
        category: activeCategory,
        reviewStatus,
        clinicalNotes,
      });
      setClinicalNotes('');
      await loadToxicity();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save clinical review note.');
    } finally {
      setSavingNote(false);
    }
  };

  const currentPatient = patients.find((p) => p.id === selectedPatientId);
  const currentCatObj = data?.categories.find((c) => c.category === activeCategory);

  return (
    <div className="space-y-6">
      <DemoBanner visible={Boolean(currentPatient?.is_demo)} />

      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E2DB] pb-4">
        <div>
          <h1 className="font-serif-heading text-2xl font-semibold text-[#1F3A5F]">
            Organ Toxicity Surveillance & Clinical Review
          </h1>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Evaluates verified laboratory biomarker patterns across hepatic, renal, hematologic, cardiac, and neurological domains
          </p>
        </div>

        {user?.role !== 'patient' && patients.length > 0 && (
          <select
            value={selectedPatientId ?? ''}
            onChange={(e) => setSelectedPatientId(Number(e.target.value))}
            className="rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs"
          >
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name} ({p.patient_code})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Mandatory safety notice */}
      {data && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#E6E2DB] bg-white px-4 py-2.5 text-xs text-[#6B7280]">
          <span>{data.disclaimer}</span>
          {data.excludedUnverifiedCount > 0 && (
            <span className="font-medium text-[#8F5E0C]">
              {data.excludedUnverifiedCount} unverified measurement(s) excluded from toxicity alerts until verified.
            </span>
          )}
        </div>
      )}

      {error && <ErrorState message={error} onRetry={loadToxicity} />}

      {loading || !data ? (
        <LoadingState message="Analyzing verified toxicity biomarkers..." />
      ) : (
        <>
          {/* 6 Toxicity Categories Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.categories.map((cat) => {
              const isSelected = cat.category === activeCategory;
              return (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() => setActiveCategory(cat.category)}
                  className={`transition-clinical rounded-[4px] border p-4 text-left ${
                    isSelected
                      ? 'border-[#2A7F7A] bg-[#F7FAF9]'
                      : 'border-[#E6E2DB] bg-white hover:border-[#1F3A5F]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-[#1F3A5F]">{cat.label}</span>
                    <span
                      className={`rounded-[4px] px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                        cat.abnormalVerifiedCount > 0
                          ? 'bg-[#FDF6E9] text-[#8F5E0C]'
                          : 'bg-[#F0F7F4] text-[#246347]'
                      }`}
                    >
                      {cat.abnormalVerifiedCount} abnormal
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#6B7280]">{cat.description}</p>
                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#6B7280] tabular-nums">
                    <span>{cat.configuredBiomarkerCount} biomarkers configured</span>
                    <span>
                      {cat.latestResultDate ? `Latest: ${cat.latestResultDate}` : 'No verified data'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Clinical Review Alerts (Verified Only) */}
          <section className="rounded-[4px] border border-[#E6E2DB] bg-white">
            <div className="flex items-center justify-between border-b border-[#E6E2DB] px-4 py-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#1F3A5F]" strokeWidth={1.5} />
                <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                  Clinical Review Alerts (Verified Laboratory Findings Only)
                </h2>
              </div>
              <span className="text-xs text-[#6B7280] tabular-nums">
                {data.alerts.length} active alert(s)
              </span>
            </div>
            {data.alerts.length === 0 ? (
              <div className="p-5 text-xs text-[#6B7280]">
                No verified toxicity-domain biomarkers currently exceed configured reference or critical thresholds.
              </div>
            ) : (
              <div className="divide-y divide-[#E6E2DB]">
                {data.alerts.map((al) => {
                  const tier = ALERT_TIER_LABEL[al.alertTier];
                  return (
                    <div
                      key={al.resultId}
                      className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#1E2630]">{al.parameterName}</span>
                          <span className={`rounded-[4px] border px-2 py-0.5 text-[11px] font-medium ${tier.cls}`}>
                            {tier.text}
                          </span>
                          <span className="text-[#6B7280] capitalize">({al.category})</span>
                        </div>
                        <ul className="mt-1 list-disc pl-4 text-[#6B7280]">
                          {al.reasons.map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="text-right tabular-nums">
                        <div
                          className={`text-sm font-semibold ${
                            al.alertTier === 'critical_alert' ? 'text-[#B83A3A]' : 'text-[#C98A1B]'
                          }`}
                        >
                          {al.measuredValue} {al.unit}
                        </div>
                        <div className="text-[11px] text-[#6B7280]">
                          Ref: {al.lowerLimit ?? '—'}–{al.upperLimit ?? '—'} · {al.collectionDate}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Active Category Biomarker Table + Individual Charts (Single Unit Per Chart) */}
          {currentCatObj && (
            <section className="space-y-4">
              <div className="rounded-[4px] border border-[#E6E2DB] bg-white">
                <div className="border-b border-[#E6E2DB] px-4 py-3">
                  <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                    {currentCatObj.label} — Biomarker Analysis
                  </h2>
                </div>
                {currentCatObj.biomarkers.length === 0 ? (
                  <EmptyState
                    title="No verified measurements in this domain"
                    description="Verified laboratory results mapped to this toxicity domain will appear here."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Biomarker</th>
                          <th className="px-3 py-2.5 text-right font-medium">Current Result</th>
                          <th className="px-3 py-2.5 text-right font-medium">Prior Value</th>
                          <th className="px-3 py-2.5 font-medium">Reference Range</th>
                          <th className="px-3 py-2.5 font-medium">Status</th>
                          <th className="px-4 py-2.5 text-right font-medium">Collection Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E6E2DB]">
                        {currentCatObj.biomarkers.map((b) => (
                          <tr key={b.testId} className="hover:bg-[#FAF8F5]">
                            <td className="px-4 py-2.5 font-medium text-[#1E2630]">{b.testName}</td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                              {b.currentValue} <span className="font-normal text-[#6B7280]">{b.unit}</span>
                            </td>
                            <td className="px-3 py-2.5 text-right text-[#6B7280] tabular-nums">
                              {b.previousValue !== null ? `${b.previousValue} ${b.unit}` : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-[#6B7280] tabular-nums">
                              {b.lowerLimit != null && b.upperLimit != null
                                ? `${b.lowerLimit} – ${b.upperLimit} ${b.unit}`
                                : 'No applicable range'}
                            </td>
                            <td className="px-3 py-2.5">
                              <ResultStatusBadge status={b.resultStatus} />
                            </td>
                            <td className="px-4 py-2.5 text-right text-[#6B7280] tabular-nums">
                              {b.collectionDate}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Historical charts — strictly one biomarker/unit per chart */}
              {currentCatObj.biomarkers.filter((b) => b.history.length > 0).length > 0 && (
                <div className="grid gap-4 md:grid-cols-2">
                  {currentCatObj.biomarkers.map((b) => (
                    <TrendChart
                      key={b.testId}
                      title={b.testName}
                      unit={b.unit}
                      data={b.history}
                      lowerLimit={b.lowerLimit}
                      upperLimit={b.upperLimit}
                      height={200}
                    />
                  ))}
                </div>
              )}

              {/* Doctor / Clinical Reviewer Assessment Notes */}
              <div className="rounded-[4px] border border-[#E6E2DB] bg-white p-5">
                <h3 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                  Clinical Review Log — {currentCatObj.label}
                </h3>
                <div className="mt-3 space-y-2">
                  {data.assessments
                    .filter((a) => a.category === activeCategory)
                    .map((a) => (
                      <div
                        key={a.id}
                        className="rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] p-3 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold capitalize text-[#1F3A5F]">
                            Status: {a.review_status.replace('_', ' ')}
                          </span>
                          <span className="text-[#6B7280] tabular-nums">
                            {a.assessment_date} · {a.reviewer_name ?? 'Pending'}
                          </span>
                        </div>
                        {a.clinical_notes && (
                          <p className="mt-1 text-[#1E2630]">{a.clinical_notes}</p>
                        )}
                      </div>
                    ))}
                </div>

                {(user?.role === 'doctor' || user?.role === 'admin') && (
                  <form onSubmit={handleSaveReview} className="mt-4 space-y-3 border-t border-[#E6E2DB] pt-4 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="font-medium">Update Review Status:</label>
                      <select
                        value={reviewStatus}
                        onChange={(e) =>
                          setReviewStatus(e.target.value as 'reviewed' | 'monitoring' | 'escalated')
                        }
                        className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1"
                      >
                        <option value="reviewed">Reviewed</option>
                        <option value="monitoring">Monitoring</option>
                        <option value="escalated">Escalated</option>
                      </select>
                    </div>
                    <textarea
                      required
                      minLength={3}
                      rows={2}
                      value={clinicalNotes}
                      onChange={(e) => setClinicalNotes(e.target.value)}
                      placeholder="Add clinical review notes and recommended follow-up..."
                      className="w-full rounded-[4px] border border-[#E6E2DB] p-2.5 text-xs focus:border-[#2A7F7A] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={savingNote}
                      className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3.5 py-1.5 font-medium text-white disabled:opacity-60"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.5} />
                      {savingNote ? 'Recording...' : 'Save clinical review'}
                    </button>
                  </form>
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
