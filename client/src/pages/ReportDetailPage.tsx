import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { api } from '../api/client';
import type { ResultStatus } from '../types';
import { DemoBadge } from '../components/ui/DemoBanner';
import { ResultStatusBadge, VerificationBadge } from '../components/ui/StatusBadge';
import { ErrorState, LoadingState } from '../components/ui/States';

interface ReportDetailResponse {
  report: {
    id: number;
    report_code: string;
    report_title: string;
    report_type: string;
    collection_date: string;
    generated_at: string;
    verified_at: string | null;
    verification_status: 'pending' | 'partial' | 'verified';
    authenticity_hash: string;
    is_demo: number;
    order_code: string | null;
    generated_by_name: string | null;
    verified_by_name: string | null;
  };
  laboratory: {
    name: string;
    address: string;
    contact: string;
    accreditation: string | null;
    header_note: string | null;
    footer_disclaimer: string;
  };
  patient: {
    id: number;
    patient_code: string;
    full_name: string;
    date_of_birth: string;
    age_years: number;
    sex: string;
    blood_group: string | null;
    contact: string;
    is_demo: number;
  };
  verifiedResults: Array<{
    id: number;
    test_name: string;
    test_code: string;
    category_name: string;
    measured_value: number;
    unit: string;
    reference_interval: string;
    result_status: ResultStatus;
    method: string | null;
    interpretation: string | null;
    verified_by_name: string | null;
  }>;
  unverifiedResults: Array<{
    id: number;
    test_name: string;
    test_code: string;
    measured_value: number;
    unit: string;
    source: string;
    entered_by_name: string | null;
  }>;
  attachmentId?: number | null;
}

export function ReportDetailPage() {
  const { reportId } = useParams();
  const [data, setData] = useState<ReportDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .get<ReportDetailResponse>(`/api/reports/${reportId}`)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load report.'))
      .finally(() => setLoading(false));
  }, [reportId]);

  if (loading) return <LoadingState message="Formatting diagnostic laboratory report..." />;
  if (error || !data) return <ErrorState message={error ?? 'Report not found.'} />;

  const { report, laboratory, patient, verifiedResults, unverifiedResults, attachmentId } = data;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          to="/reports"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1F3A5F] hover:text-[#2A7F7A]"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
          Back to reports
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {attachmentId && (
            <a
              href={`/api/reports/attachments/${attachmentId}/download`}
              className="rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs font-medium text-[#1E2630] hover:border-[#2A7F7A]"
            >
              Download uploaded attachment
            </a>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs font-medium text-[#1E2630] hover:border-[#2A7F7A]"
          >
            <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
            Print
          </button>
          <a
            href={`/api/reports/${report.id}/pdf`}
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#236A66]"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
            Download PDF Report
          </a>
        </div>
      </div>

      {/* Document Sheet */}
      <article className="mx-auto max-w-4xl rounded-[4px] border border-[#E6E2DB] bg-white p-6 md:p-9">
        {/* Letterhead */}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#1F3A5F] pb-4">
          <div>
            <h1 className="font-serif-heading text-xl font-bold text-[#1F3A5F]">
              {laboratory.name}
            </h1>
            <p className="mt-0.5 text-xs text-[#6B7280]">{laboratory.address}</p>
            <p className="text-xs text-[#6B7280]">
              {laboratory.contact}
              {laboratory.accreditation ? `  |  ${laboratory.accreditation}` : ''}
            </p>
            {laboratory.header_note && (
              <p className="mt-1 text-[11px] text-[#2A7F7A]">{laboratory.header_note}</p>
            )}
          </div>
          <div className="flex flex-col items-end gap-1.5">
            {(report.is_demo === 1 || patient.is_demo === 1) && <DemoBadge />}
            <VerificationBadge status={report.verification_status} />
          </div>
        </header>

        {/* Patient & Report Metadata Box */}
        <section className="mt-5 grid gap-4 rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] p-4 text-xs sm:grid-cols-2">
          <div className="space-y-1.5">
            <div>
              <span className="text-[#6B7280]">Patient Name: </span>
              <Link
                to={`/patients/${patient.id}`}
                className="font-semibold text-[#1E2630] hover:underline"
              >
                {patient.full_name}
              </Link>
            </div>
            <div>
              <span className="text-[#6B7280]">Patient ID: </span>
              <span className="font-medium text-[#1E2630] tabular-nums">{patient.patient_code}</span>
            </div>
            <div>
              <span className="text-[#6B7280]">Age / Sex: </span>
              <span className="font-medium text-[#1E2630] tabular-nums">
                {patient.age_years} Years /{' '}
                {patient.sex === 'M' ? 'Male' : patient.sex === 'F' ? 'Female' : 'Other'}
                {patient.blood_group ? `  |  Blood Group: ${patient.blood_group}` : ''}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 sm:text-right">
            <div>
              <span className="text-[#6B7280]">Report ID: </span>
              <span className="font-semibold text-[#1F3A5F] tabular-nums">
                {report.report_code}
              </span>
            </div>
            <div>
              <span className="text-[#6B7280]">Sample Collection Date: </span>
              <span className="font-medium text-[#1E2630] tabular-nums">
                {report.collection_date}
              </span>
            </div>
            <div>
              <span className="text-[#6B7280]">Report Generated: </span>
              <span className="font-medium text-[#1E2630] tabular-nums">
                {report.generated_at.slice(0, 16).replace('T', ' ')}
              </span>
            </div>
          </div>
        </section>

        {/* Report Title */}
        <h2 className="font-serif-heading mt-6 text-lg font-semibold text-[#1F3A5F]">
          {report.report_title}
        </h2>

        {/* Verified Results Table */}
        <div className="mt-3">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#2A7F7A]">
            Laboratory-Verified Investigations
          </div>
          {verifiedResults.length === 0 ? (
            <div className="rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] px-4 py-4 text-xs text-[#6B7280]">
              No laboratory-verified findings are recorded on this report yet.
            </div>
          ) : (
            <div className="overflow-x-auto border border-[#E6E2DB]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E2DB] bg-[#F3F1EC] text-[#1F3A5F]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Investigation</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Observed Value</th>
                    <th className="px-3 py-2.5 font-semibold">Unit</th>
                    <th className="px-3 py-2.5 font-semibold">Reference Interval</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Flag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2DB]">
                  {verifiedResults.map((r) => {
                    const isAbnormal = r.result_status !== 'normal';
                    return (
                      <tr key={r.id}>
                        <td className="px-4 py-3 align-top">
                          <div className="font-medium text-[#1E2630]">{r.test_name}</div>
                          {r.method && (
                            <div className="mt-0.5 text-[11px] text-[#6B7280]">
                              Method: {r.method}
                            </div>
                          )}
                          {r.interpretation && isAbnormal && (
                            <div className="mt-1 text-[11px] italic text-[#4B5563]">
                              {r.interpretation}
                            </div>
                          )}
                        </td>
                        <td
                          className={`px-3 py-3 text-right align-top tabular-nums ${
                            r.result_status === 'critical_low' || r.result_status === 'critical_high'
                              ? 'font-bold text-[#B83A3A]'
                              : isAbnormal
                              ? 'font-semibold text-[#C98A1B]'
                              : 'font-medium text-[#1E2630]'
                          }`}
                        >
                          {r.measured_value}
                        </td>
                        <td className="px-3 py-3 align-top text-[#6B7280]">{r.unit}</td>
                        <td className="px-3 py-3 align-top text-[#1E2630] tabular-nums">
                          {r.reference_interval}
                        </td>
                        <td className="px-4 py-3 text-right align-top">
                          <ResultStatusBadge status={r.result_status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Unverified Section */}
        {unverifiedResults.length > 0 && (
          <div className="mt-7">
            <div className="rounded-t-[4px] border border-b-0 border-[#ECD4A6] bg-[#FDF6E9] px-4 py-2 text-xs font-semibold text-[#8F5E0C]">
              UNVERIFIED / PATIENT-SUBMITTED RESULTS (NOT LABORATORY VERIFIED)
            </div>
            <div className="overflow-x-auto border border-[#ECD4A6]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#ECD4A6] bg-[#FAF6EE] text-[#8F5E0C]">
                  <tr>
                    <th className="px-4 py-2 font-medium">Investigation</th>
                    <th className="px-3 py-2 text-right font-medium">Submitted Value</th>
                    <th className="px-3 py-2 font-medium">Unit</th>
                    <th className="px-3 py-2 font-medium">Source</th>
                    <th className="px-4 py-2 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E4CC]">
                  {unverifiedResults.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-2.5 font-medium text-[#1E2630]">{u.test_name}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#1E2630]">
                        {u.measured_value}
                      </td>
                      <td className="px-3 py-2.5 text-[#6B7280]">{u.unit}</td>
                      <td className="px-3 py-2.5 text-[#6B7280]">{u.source.replace('_', ' ')}</td>
                      <td className="px-4 py-2.5 text-right">
                        <VerificationBadge status="unverified" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Footer & Authenticity */}
        <footer className="mt-8 border-t border-[#E6E2DB] pt-4 text-xs text-[#6B7280]">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div>
                <span className="font-medium text-[#1E2630]">Verification Status: </span>
                <span className="uppercase">{report.verification_status}</span>
              </div>
              <div className="mt-1">
                <span className="font-medium text-[#1E2630]">Authorized Laboratory Professional: </span>
                {report.verified_by_name ?? 'Pending Laboratory Sign-Off'}
              </div>
            </div>
            <div className="sm:text-right">
              <div>
                <span className="font-medium text-[#1E2630]">Authenticity Code: </span>
                <span className="font-mono text-[#1F3A5F]">{report.authenticity_hash}</span>
              </div>
              <div className="mt-1 tabular-nums">
                Generated: {report.generated_at}
              </div>
            </div>
          </div>
          <p className="mt-4 rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] p-3 text-[11px] leading-relaxed text-[#6B7280]">
            Medical Disclaimer: {laboratory.footer_disclaimer}
          </p>
        </footer>
      </article>
    </div>
  );
}
