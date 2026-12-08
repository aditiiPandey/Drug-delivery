import React, { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Archive, Download, Edit3, FileText, Paperclip, Plus, Shield } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { PatientSummary, ReportRecord, TestResultRecord } from '../types';
import { DemoBanner } from '../components/ui/DemoBanner';
import { ResultStatusBadge, VerificationBadge } from '../components/ui/StatusBadge';
import { ErrorState, LoadingState, Modal } from '../components/ui/States';

interface HistoryItem {
  id: number;
  entry_type: 'condition' | 'allergy' | 'medication' | 'visit' | 'clinical_note';
  title: string;
  condition: string | null;
  medications: string | null;
  allergies: string | null;
  notes: string | null;
  recorded_at: string;
  version?: number;
  recorded_by_name: string | null;
}

interface UploadedDocItem {
  id: number;
  original_filename: string;
  mime_type: string;
  file_size: number;
  review_status: string;
  created_at: string;
  uploaded_by_name: string | null;
}

interface AuditHistoryItem {
  id: number;
  action: string;
  user_role: string | null;
  previous_value: string | null;
  new_value: string | null;
  timestamp: string;
  actor_name: string | null;
}

interface PatientProfilePayload {
  patient: PatientSummary;
  assignedDoctors: Array<{ id: number; name: string; email: string }>;
  availableDoctors: Array<{ id: number; name: string; email: string }>;
  medicalHistory: HistoryItem[];
  recentResults: TestResultRecord[];
  uploadedDocuments: UploadedDocItem[];
  reports: ReportRecord[];
  auditHistory: AuditHistoryItem[];
}

export function PatientProfilePage() {
  const { patientId } = useParams();
  const { user } = useAuth();
  const targetId = Number(patientId ?? user?.patientId ?? 0);

  const [data, setData] = useState<PatientProfilePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editTab, setEditTab] = useState<'personal' | 'medical' | 'admin'>('personal');
  const [editForm, setEditForm] = useState({
    fullName: '',
    dateOfBirth: '',
    sex: 'M' as 'M' | 'F' | 'O',
    contact: '',
    email: '',
    bloodGroup: '',
    address: '',
    emergencyContact: '',
    status: 'active' as 'active' | 'inactive' | 'archived',
    assignedDoctorId: '',
  });
  const [medQuickAdd, setMedQuickAdd] = useState({
    entryType: 'condition' as HistoryItem['entry_type'],
    title: '',
    condition: '',
    medications: '',
    allergies: '',
    notes: '',
  });
  const [editingHistory, setEditingHistory] = useState<HistoryItem | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveReason, setArchiveReason] = useState('');
  const [saving, setSaving] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!targetId) {
      setError('No patient selected.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<PatientProfilePayload>(`/api/patients/${targetId}`);
      setData(res);
      setEditForm({
        fullName: res.patient.full_name,
        dateOfBirth: res.patient.date_of_birth,
        sex: res.patient.sex,
        contact: res.patient.contact,
        email: res.patient.email ?? '',
        bloodGroup: res.patient.blood_group ?? '',
        address: res.patient.address ?? '',
        emergencyContact: res.patient.emergency_contact ?? '',
        status: (res.patient.status as 'active' | 'inactive' | 'archived') ?? 'active',
        assignedDoctorId: res.assignedDoctors[0] ? String(res.assignedDoctors[0].id) : '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load patient profile.');
    } finally {
      setLoading(false);
    }
  }, [targetId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        contact: editForm.contact,
        email: editForm.email,
        address: editForm.address,
        emergencyContact: editForm.emergencyContact,
      };
      if (user?.role !== 'patient') {
        payload.fullName = editForm.fullName;
        payload.bloodGroup = editForm.bloodGroup;
        payload.status = editForm.status;
      }
      if (user?.role === 'admin') {
        payload.dateOfBirth = editForm.dateOfBirth;
        payload.sex = editForm.sex;
        if (editForm.assignedDoctorId) {
          payload.assignedDoctorId = Number(editForm.assignedDoctorId);
        }
      }

      await api.patch(`/api/patients/${targetId}`, payload);
      setEditOpen(false);
      setNotice('Patient profile updated and recorded in audit trail.');
      await loadProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update patient.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddMedicalFromEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.post('/api/history', {
        patientId: targetId,
        entryType: medQuickAdd.entryType,
        title: medQuickAdd.title,
        condition: medQuickAdd.condition || null,
        medications: medQuickAdd.medications || null,
        allergies: medQuickAdd.allergies || null,
        notes: medQuickAdd.notes || null,
      });
      setMedQuickAdd({
        entryType: 'condition',
        title: '',
        condition: '',
        medications: '',
        allergies: '',
        notes: '',
      });
      setNotice('Medical history updated and audited.');
      await loadProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update medical history.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateHistoryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingHistory) return;
    setSaving(true);
    try {
      await api.patch(`/api/history/${editingHistory.id}`, {
        title: editingHistory.title,
        condition: editingHistory.condition,
        medications: editingHistory.medications,
        allergies: editingHistory.allergies,
        notes: editingHistory.notes,
      });
      setEditingHistory(null);
      setNotice('Medical history entry updated (previous version preserved in audit log).');
      await loadProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to edit medical history entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmArchive = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.post(`/api/patients/${targetId}/archive`, {
        confirmed: true,
        reason: archiveReason || 'Archived inactive record',
      });
      setArchiveOpen(false);
      setArchiveReason('');
      setNotice('Patient record archived. All clinical history and laboratory results remain preserved.');
      await loadProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Archive failed.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState message="Loading patient clinical profile..." />;
  if (error && !data) {
    return <ErrorState message={error} onRetry={loadProfile} />;
  }
  if (!data) return null;

  const p = data.patient;
  const allergies = data.medicalHistory.filter((h) => h.allergies || h.entry_type === 'allergy');
  const medications = data.medicalHistory.filter((h) => h.medications || h.entry_type === 'medication');
  const conditions = data.medicalHistory.filter(
    (h) => h.entry_type === 'condition' || h.entry_type === 'visit' || h.entry_type === 'clinical_note'
  );

  return (
    <div className="space-y-6">
      <DemoBanner visible={Boolean(p.is_demo)} />
      {error && <ErrorState message={error} onRetry={loadProfile} />}
      {notice && (
        <div className="rounded-[4px] border border-[#C6DFD3] bg-[#F0F7F4] px-4 py-2 text-xs text-[#246347]">
          {notice}
        </div>
      )}

      {/* Identity Strip */}
      <section className="rounded-[4px] border border-[#E6E2DB] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-serif-heading text-2xl font-semibold text-[#1F3A5F]">
                {p.full_name}
              </h1>
              <span className="rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] px-2 py-0.5 text-xs font-medium text-[#1E2630] tabular-nums">
                {p.patient_code}
              </span>
              <span
                className={`rounded-[4px] border px-2 py-0.5 text-xs font-medium capitalize ${
                  p.status === 'archived'
                    ? 'border-[#E6D6B8] bg-[#FAF6EE] text-[#8F5E0C]'
                    : 'border-[#C6DFD3] bg-[#F0F7F4] text-[#246347]'
                }`}
              >
                {p.status}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-[#6B7280]">
              <span>
                Age / Sex:{' '}
                <strong className="font-medium text-[#1E2630] tabular-nums">
                  {p.age_years ?? '—'} yrs / {p.sex === 'M' ? 'Male' : p.sex === 'F' ? 'Female' : 'Other'}
                </strong>
              </span>
              <span>
                Blood Group:{' '}
                <strong className="font-medium text-[#1E2630]">{p.blood_group ?? 'Not recorded'}</strong>
              </span>
              <span>
                Last Visit:{' '}
                <strong className="font-medium text-[#1E2630] tabular-nums">
                  {p.last_visit ?? 'No visits'}
                </strong>
              </span>
              <span>
                Total Investigations:{' '}
                <strong className="font-medium text-[#1E2630] tabular-nums">
                  {p.total_investigations ?? 0}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs font-medium text-[#1E2630] hover:border-[#2A7F7A]"
            >
              <Edit3 className="h-3.5 w-3.5" strokeWidth={1.5} />
              Edit patient
            </button>
            {(user?.role === 'admin' || user?.role === 'doctor') && p.status !== 'archived' && (
              <button
                type="button"
                onClick={() => setArchiveOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs font-medium text-[#6B7280] hover:border-[#C98A1B] hover:text-[#8F5E0C]"
              >
                <Archive className="h-3.5 w-3.5" strokeWidth={1.5} />
                Archive
              </button>
            )}
            <Link
              to="/history"
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs font-medium text-[#1E2630] hover:border-[#2A7F7A]"
            >
              View history
            </Link>
            {user?.role !== 'doctor' && (
              <Link
                to="/results"
                className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#236A66]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                Add investigation
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Personal Details + Medical History */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-[4px] border border-[#E6E2DB] bg-white p-5 lg:col-span-5">
          <h2 className="font-serif-heading border-b border-[#E6E2DB] pb-2.5 text-base font-semibold text-[#1F3A5F]">
            Personal & Administrative Details
          </h2>
          <dl className="mt-3 space-y-2.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Patient ID (Immutable)</dt>
              <dd className="font-medium text-[#1F3A5F] tabular-nums">{p.patient_code}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Registration Date</dt>
              <dd className="font-medium text-[#1E2630] tabular-nums">
                {p.created_at ? p.created_at.slice(0, 10) : '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Date of Birth</dt>
              <dd className="font-medium text-[#1E2630] tabular-nums">{p.date_of_birth}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Contact Phone</dt>
              <dd className="font-medium text-[#1E2630]">{p.contact}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Email</dt>
              <dd className="font-medium text-[#1E2630]">{p.email ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Address</dt>
              <dd className="text-right font-medium text-[#1E2630]">{p.address ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Emergency Contact</dt>
              <dd className="text-right font-medium text-[#1E2630]">{p.emergency_contact ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Assigned Clinicians</dt>
              <dd className="text-right font-medium text-[#1E2630]">
                {data.assignedDoctors.length > 0
                  ? data.assignedDoctors.map((d) => d.name).join(', ')
                  : 'Unassigned'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-[4px] border border-[#E6E2DB] bg-white p-5 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#E6E2DB] pb-2.5">
            <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
              Medical History Summary
            </h2>
            <Link to="/history" className="text-xs font-medium text-[#2A7F7A] hover:underline">
              Full clinical notes
            </Link>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div className="rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                Known Allergies
              </div>
              <ul className="mt-1.5 space-y-1.5 text-xs text-[#1E2630]">
                {allergies.length === 0 ? (
                  <li className="text-[#6B7280]">None documented</li>
                ) : (
                  allergies.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-1">
                      <span>{a.allergies ?? a.title}</span>
                      {user?.role !== 'lab_professional' && (
                        <button
                          type="button"
                          onClick={() => setEditingHistory({ ...a })}
                          className="text-[10px] text-[#2A7F7A] hover:underline"
                        >
                          Edit
                        </button>
                      )}
                    </li>
                  ))
                )}
              </ul>
            </div>

            <div className="rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                Current Medications
              </div>
              <ul className="mt-1.5 space-y-1.5 text-xs text-[#1E2630]">
                {medications.length === 0 ? (
                  <li className="text-[#6B7280]">None documented</li>
                ) : (
                  medications.map((m) => (
                    <li key={m.id} className="flex items-start justify-between gap-1">
                      <span>{m.medications ?? m.title}</span>
                      {user?.role !== 'lab_professional' && (
                        <button
                          type="button"
                          onClick={() => setEditingHistory({ ...m })}
                          className="text-[10px] text-[#2A7F7A] hover:underline"
                        >
                          Edit
                        </button>
                      )}
                    </li>
                  ))
                )}
              </ul>
            </div>

            <div className="rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                Conditions & Notes
              </div>
              <ul className="mt-1.5 space-y-1.5 text-xs text-[#1E2630]">
                {conditions.length === 0 ? (
                  <li className="text-[#6B7280]">None documented</li>
                ) : (
                  conditions.map((c) => (
                    <li key={c.id} className="flex items-start justify-between gap-1">
                      <span>{c.condition ?? c.title}</span>
                      {user?.role !== 'lab_professional' && (
                        <button
                          type="button"
                          onClick={() => setEditingHistory({ ...c })}
                          className="text-[10px] text-[#2A7F7A] hover:underline"
                        >
                          Edit
                        </button>
                      )}
                    </li>
                  ))
                )}
              </ul>
            </div>
          </div>
        </section>
      </div>

      {/* Recent Laboratory Results */}
      <section className="rounded-[4px] border border-[#E6E2DB] bg-white">
        <div className="flex items-center justify-between border-b border-[#E6E2DB] px-5 py-3">
          <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
            Recent Laboratory Results
          </h2>
          <Link to="/analytics" className="text-xs font-medium text-[#2A7F7A] hover:underline">
            Compare trends
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Test Name</th>
                <th className="px-3 py-2.5 text-right font-medium">Result</th>
                <th className="px-3 py-2.5 font-medium">Unit</th>
                <th className="px-3 py-2.5 font-medium">Reference Range</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Collection Date</th>
                <th className="px-4 py-2.5 font-medium">Verification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {data.recentResults.map((r) => (
                <tr key={r.id} className="hover:bg-[#FAF8F5]">
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-[#1E2630]">{r.test_name}</div>
                    <div className="text-[11px] text-[#6B7280]">{r.category_name}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-[#1E2630] tabular-nums">
                    {r.measured_value}
                  </td>
                  <td className="px-3 py-2.5 text-[#6B7280]">{r.unit}</td>
                  <td className="px-3 py-2.5 text-[#6B7280] tabular-nums">
                    {r.verification_status !== 'verified'
                      ? 'Pending verification'
                      : r.lower_limit != null && r.upper_limit != null
                      ? `${r.lower_limit} – ${r.upper_limit}`
                      : 'No applicable range'}
                  </td>
                  <td className="px-3 py-2.5">
                    <ResultStatusBadge status={r.result_status} />
                  </td>
                  <td className="px-3 py-2.5 text-[#6B7280] tabular-nums">{r.collection_date}</td>
                  <td className="px-4 py-2.5">
                    <VerificationBadge status={r.verification_status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Diagnostic Reports & Uploaded Documents */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-[4px] border border-[#E6E2DB] bg-white">
          <div className="border-b border-[#E6E2DB] px-5 py-3">
            <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
              Diagnostic Reports
            </h2>
          </div>
          <div className="divide-y divide-[#E6E2DB]">
            {data.reports.length === 0 ? (
              <div className="p-5 text-xs text-[#6B7280]">No reports generated yet.</div>
            ) : (
              data.reports.map((rep) => (
                <div
                  key={rep.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <FileText className="h-4 w-4 text-[#1F3A5F]" strokeWidth={1.5} />
                    <div>
                      <div className="font-medium text-[#1E2630]">{rep.report_title}</div>
                      <div className="text-[11px] text-[#6B7280] tabular-nums">
                        {rep.report_code} · Collected {rep.collection_date}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <VerificationBadge status={rep.verification_status} />
                    <Link
                      to={`/reports/${rep.id}`}
                      className="rounded-[4px] border border-[#E6E2DB] px-2.5 py-1 font-medium text-[#1F3A5F] hover:border-[#2A7F7A]"
                    >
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
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-[4px] border border-[#E6E2DB] bg-white">
          <div className="border-b border-[#E6E2DB] px-5 py-3">
            <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
              Uploaded Documents & Audit History
            </h2>
          </div>
          <div className="divide-y divide-[#E6E2DB]">
            {data.uploadedDocuments.length === 0 ? (
              <div className="p-4 text-xs text-[#6B7280]">No uploaded external files.</div>
            ) : (
              data.uploadedDocuments.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between gap-2 px-5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <Paperclip className="h-3.5 w-3.5 text-[#6B7280]" strokeWidth={1.5} />
                    <div>
                      <div className="font-medium text-[#1E2630]">{doc.original_filename}</div>
                      <div className="text-[11px] text-[#6B7280]">
                        {doc.review_status} · {doc.created_at.slice(0, 10)}
                      </div>
                    </div>
                  </div>
                  <a
                    href={`/api/reports/attachments/${doc.id}/download`}
                    className="rounded-[4px] border border-[#E6E2DB] px-2.5 py-1 text-[11px] text-[#1F3A5F] hover:border-[#2A7F7A]"
                  >
                    Download
                  </a>
                </div>
              ))
            )}
          </div>
          {data.auditHistory.length > 0 && (
            <div className="border-t border-[#E6E2DB] bg-[#FAF8F5] px-5 py-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#1F3A5F]">
                <Shield className="h-3.5 w-3.5" strokeWidth={1.5} />
                Recent Record Modification Audit
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto text-[11px] text-[#6B7280]">
                {data.auditHistory.slice(0, 8).map((a) => (
                  <div key={a.id} className="flex justify-between gap-2">
                    <span>
                      <strong className="text-[#1E2630]">{a.action}</strong> by{' '}
                      {a.actor_name ?? 'System'}
                    </span>
                    <span className="tabular-nums">{a.timestamp}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Comprehensive 3-Section Edit Patient Modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Patient Record"
        subtitle={`${p.patient_code} — Every modification is audited with previous values preserved`}
        maxWidth="max-w-2xl"
      >
        <div className="mb-4 flex gap-1.5 border-b border-[#E6E2DB] pb-3">
          {[
            ['personal', 'Personal Information'],
            ['medical', 'Medical Information'],
            ['admin', 'Administrative'],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setEditTab(k as typeof editTab)}
              className={`rounded-[4px] border px-3 py-1 text-xs font-medium ${
                editTab === k
                  ? 'border-[#1F3A5F] bg-[#1F3A5F] text-white'
                  : 'border-[#E6E2DB] bg-white text-[#1E2630]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {editTab !== 'medical' ? (
          <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
            {editTab === 'personal' && (
              <>
                <div>
                  <label className="block font-medium">Full Name</label>
                  <input
                    type="text"
                    required
                    disabled={user?.role === 'patient'}
                    value={editForm.fullName}
                    onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm disabled:bg-[#FAF8F5]"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block font-medium">Date of Birth</label>
                    <input
                      type="date"
                      disabled={user?.role !== 'admin'}
                      value={editForm.dateOfBirth}
                      onChange={(e) => setEditForm({ ...editForm, dateOfBirth: e.target.value })}
                      className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm disabled:bg-[#FAF8F5]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium">Sex</label>
                    <select
                      disabled={user?.role !== 'admin'}
                      value={editForm.sex}
                      onChange={(e) =>
                        setEditForm({ ...editForm, sex: e.target.value as 'M' | 'F' | 'O' })
                      }
                      className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm disabled:bg-[#FAF8F5]"
                    >
                      <option value="M">Male</option>
                      <option value="F">Female</option>
                      <option value="O">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium">Blood Group</label>
                    <input
                      type="text"
                      disabled={user?.role === 'patient'}
                      value={editForm.bloodGroup}
                      onChange={(e) => setEditForm({ ...editForm, bloodGroup: e.target.value })}
                      className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm disabled:bg-[#FAF8F5]"
                    />
                  </div>
                </div>
                {user?.role === 'admin' && (
                  <div className="rounded-[4px] border border-[#E6D6B8] bg-[#FDF9F1] p-2 text-[11px] text-[#8F5E0C]">
                    Changing Date of Birth or Sex automatically recalculates reference ranges on verified investigations while keeping historical measured values intact.
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-medium">Phone Number</label>
                    <input
                      type="text"
                      required
                      value={editForm.contact}
                      onChange={(e) => setEditForm({ ...editForm, contact: e.target.value })}
                      className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-medium">Email</label>
                    <input
                      type="email"
                      value={editForm.email}
                      onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                      className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium">Address</label>
                  <input
                    type="text"
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium">Emergency Contact</label>
                  <input
                    type="text"
                    value={editForm.emergencyContact}
                    onChange={(e) => setEditForm({ ...editForm, emergencyContact: e.target.value })}
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
                  />
                </div>
              </>
            )}

            {editTab === 'admin' && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-medium">Patient ID (Read-Only)</label>
                    <input
                      type="text"
                      readOnly
                      value={p.patient_code}
                      className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] px-3 py-1.5 text-sm text-[#6B7280]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium">Registration Date</label>
                    <input
                      type="text"
                      readOnly
                      value={p.created_at ? p.created_at.slice(0, 10) : '—'}
                      className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] px-3 py-1.5 text-sm text-[#6B7280]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium">Patient Status</label>
                  <select
                    disabled={user?.role === 'patient'}
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        status: e.target.value as 'active' | 'inactive' | 'archived',
                      })
                    }
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm disabled:bg-[#FAF8F5]"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                {user?.role === 'admin' && (
                  <div>
                    <label className="block font-medium">Assigned Doctor</label>
                    <select
                      value={editForm.assignedDoctorId}
                      onChange={(e) =>
                        setEditForm({ ...editForm, assignedDoctorId: e.target.value })
                      }
                      className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
                    >
                      <option value="">-- Keep current --</option>
                      {data.availableDoctors.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.name} ({doc.email})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleAddMedicalFromEdit} className="space-y-3 text-xs">
            <div>
              <label className="block font-medium">Record Type</label>
              <select
                value={medQuickAdd.entryType}
                onChange={(e) =>
                  setMedQuickAdd({
                    ...medQuickAdd,
                    entryType: e.target.value as HistoryItem['entry_type'],
                  })
                }
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
              >
                <option value="condition">Existing Condition</option>
                <option value="allergy">Allergy</option>
                <option value="medication">Current Medication</option>
                <option value="clinical_note">Clinical Note</option>
              </select>
            </div>
            <div>
              <label className="block font-medium">Title / Summary *</label>
              <input
                type="text"
                required
                value={medQuickAdd.title}
                onChange={(e) => setMedQuickAdd({ ...medQuickAdd, title: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block font-medium">Condition</label>
                <input
                  type="text"
                  value={medQuickAdd.condition}
                  onChange={(e) => setMedQuickAdd({ ...medQuickAdd, condition: e.target.value })}
                  className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium">Medications</label>
                <input
                  type="text"
                  value={medQuickAdd.medications}
                  onChange={(e) => setMedQuickAdd({ ...medQuickAdd, medications: e.target.value })}
                  className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium">Allergies</label>
                <input
                  type="text"
                  value={medQuickAdd.allergies}
                  onChange={(e) => setMedQuickAdd({ ...medQuickAdd, allergies: e.target.value })}
                  className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-2.5 py-1.5"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium">Clinical Notes</label>
              <textarea
                rows={2}
                value={medQuickAdd.notes}
                onChange={(e) => setMedQuickAdd({ ...medQuickAdd, notes: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] p-2.5 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white disabled:opacity-60"
              >
                {saving ? 'Adding...' : 'Add medical record'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Existing Medical History Entry Modal */}
      <Modal
        open={Boolean(editingHistory)}
        onClose={() => setEditingHistory(null)}
        title="Update Medical History Entry"
        subtitle="Previous version is retained in the audit log"
      >
        {editingHistory && (
          <form onSubmit={handleUpdateHistoryItem} className="space-y-3 text-xs">
            <div>
              <label className="block font-medium">Title</label>
              <input
                type="text"
                required
                value={editingHistory.title}
                onChange={(e) => setEditingHistory({ ...editingHistory, title: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block font-medium">Condition</label>
              <input
                type="text"
                value={editingHistory.condition ?? ''}
                onChange={(e) =>
                  setEditingHistory({ ...editingHistory, condition: e.target.value })
                }
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block font-medium">Medications</label>
              <input
                type="text"
                value={editingHistory.medications ?? ''}
                onChange={(e) =>
                  setEditingHistory({ ...editingHistory, medications: e.target.value })
                }
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block font-medium">Allergies</label>
              <input
                type="text"
                value={editingHistory.allergies ?? ''}
                onChange={(e) =>
                  setEditingHistory({ ...editingHistory, allergies: e.target.value })
                }
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block font-medium">Notes</label>
              <textarea
                rows={2}
                value={editingHistory.notes ?? ''}
                onChange={(e) => setEditingHistory({ ...editingHistory, notes: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] p-2.5 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingHistory(null)}
                className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white"
              >
                Save update
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Archive Confirmation Modal */}
      <Modal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="Confirm Patient Record Archival"
        subtitle="Clinical records are never permanently deleted; archiving marks the patient inactive."
      >
        <div className="space-y-3 text-xs">
          <p className="text-[#1E2630]">
            Confirm archival of <strong>{p.full_name}</strong> ({p.patient_code}). Historical laboratory results, reports, and audit logs remain preserved.
          </p>
          <div>
            <label className="block font-medium">Archival Reason</label>
            <input
              type="text"
              value={archiveReason}
              onChange={(e) => setArchiveReason(e.target.value)}
              placeholder="e.g. Patient transferred / inactive record"
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setArchiveOpen(false)}
              className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleConfirmArchive}
              className="rounded-[4px] bg-[#C98A1B] px-4 py-1.5 font-medium text-white"
            >
              Confirm archive
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
