import React, { useEffect, useState, useCallback } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { PatientSummary } from '../types';
import { DemoBanner } from '../components/ui/DemoBanner';
import { EmptyState, ErrorState, LoadingState, Modal } from '../components/ui/States';

interface HistoryPayload {
  history: Array<{
    id: number;
    entry_type: string;
    title: string;
    condition: string | null;
    medications: string | null;
    allergies: string | null;
    notes: string | null;
    recorded_at: string;
    recorded_by_name: string | null;
    recorded_by_role: string | null;
  }>;
  investigations: Array<{
    id: number;
    order_code: string;
    order_date: string;
    status: string;
    laboratory_name: string;
    category_name: string | null;
    result_count: number;
  }>;
}

export function MedicalHistoryPage() {
  const { user } = useAuth();
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(
    user?.patientId ?? null
  );
  const [data, setData] = useState<HistoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({
    entryType: 'clinical_note' as 'condition' | 'allergy' | 'medication' | 'visit' | 'clinical_note',
    title: '',
    condition: '',
    medications: '',
    allergies: '',
    notes: '',
    recordedAt: new Date().toISOString().slice(0, 10),
  });

  useEffect(() => {
    api
      .get<PatientSummary[]>('/api/patients')
      .then((pts) => {
        setPatients(pts);
        if (!selectedPatientId && pts[0]) setSelectedPatientId(pts[0].id);
      })
      .catch(() => {});
  }, [selectedPatientId]);

  const loadHistory = useCallback(async () => {
    if (!selectedPatientId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<HistoryPayload>(`/api/history?patientId=${selectedPatientId}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load medical history.');
    } finally {
      setLoading(false);
    }
  }, [selectedPatientId]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) return;
    await api.post('/api/history', {
      patientId: selectedPatientId,
      ...form,
      condition: form.condition || null,
      medications: form.medications || null,
      allergies: form.allergies || null,
      notes: form.notes || null,
    });
    setAddOpen(false);
    setForm({
      entryType: 'clinical_note',
      title: '',
      condition: '',
      medications: '',
      allergies: '',
      notes: '',
      recordedAt: new Date().toISOString().slice(0, 10),
    });
    await loadHistory();
  };

  const currentPatient = patients.find((p) => p.id === selectedPatientId);

  return (
    <div className="space-y-6">
      <DemoBanner visible={Boolean(currentPatient?.is_demo)} />

      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E2DB] pb-4">
        <div>
          <h1 className="font-serif-heading text-2xl font-semibold text-[#1F3A5F]">
            Medical History & Investigation Timeline
          </h1>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Allergies, medications, chronic conditions, previous visits, and clinical documentation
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
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#236A66]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
            Add clinical entry
          </button>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={loadHistory} />}

      {loading || !data ? (
        <LoadingState />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="space-y-3 lg:col-span-7">
            <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
              Clinical Documentation & History
            </h2>
            {data.history.length === 0 ? (
              <EmptyState
                title="No medical history recorded"
                description="Add conditions, allergies, medications, or clinical notes."
              />
            ) : (
              data.history.map((item) => (
                <div
                  key={item.id}
                  className="rounded-[4px] border border-[#E6E2DB] bg-white p-4 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#1F3A5F]">
                        {item.entry_type.replace('_', ' ')}
                      </span>
                      <h3 className="mt-1.5 text-sm font-semibold text-[#1E2630]">{item.title}</h3>
                    </div>
                    <span className="text-[#6B7280] tabular-nums">{item.recorded_at}</span>
                  </div>
                  <div className="mt-2 space-y-1 text-[#1E2630]">
                    {item.condition && (
                      <div>
                        <span className="text-[#6B7280]">Condition: </span>
                        {item.condition}
                      </div>
                    )}
                    {item.medications && (
                      <div>
                        <span className="text-[#6B7280]">Medications: </span>
                        {item.medications}
                      </div>
                    )}
                    {item.allergies && (
                      <div>
                        <span className="text-[#6B7280]">Allergies: </span>
                        {item.allergies}
                      </div>
                    )}
                    {item.notes && <p className="mt-1 text-[#6B7280]">{item.notes}</p>}
                  </div>
                  <div className="mt-2 text-[11px] text-[#6B7280]">
                    Recorded by: {item.recorded_by_name ?? 'System'}
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="space-y-3 lg:col-span-5">
            <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
              Investigation Orders
            </h2>
            <div className="divide-y divide-[#E6E2DB] rounded-[4px] border border-[#E6E2DB] bg-white">
              {data.investigations.length === 0 ? (
                <div className="p-5 text-xs text-[#6B7280]">No laboratory orders yet.</div>
              ) : (
                data.investigations.map((inv) => (
                  <div key={inv.id} className="px-4 py-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#1F3A5F] tabular-nums">
                        {inv.order_code}
                      </span>
                      <span className="text-[#6B7280] tabular-nums">{inv.order_date}</span>
                    </div>
                    <div className="mt-0.5 text-[#1E2630]">
                      {inv.category_name ?? 'Diagnostic Panel'} ({inv.result_count} parameters)
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#6B7280]">
                      {inv.laboratory_name} · Status: {inv.status}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Medical History Entry">
        <form onSubmit={handleAdd} className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-medium">Entry Type</label>
              <select
                value={form.entryType}
                onChange={(e) =>
                  setForm({ ...form, entryType: e.target.value as typeof form.entryType })
                }
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5"
              >
                <option value="clinical_note">Clinical Note</option>
                <option value="condition">Condition</option>
                <option value="medication">Medication</option>
                <option value="allergy">Allergy</option>
                <option value="visit">Visit</option>
              </select>
            </div>
            <div>
              <label className="block font-medium">Date</label>
              <input
                type="date"
                required
                value={form.recordedAt}
                onChange={(e) => setForm({ ...form, recordedAt: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-2.5 py-1.5"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium">Title *</label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium">Condition</label>
            <input
              type="text"
              value={form.condition}
              onChange={(e) => setForm({ ...form, condition: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium">Medications</label>
            <input
              type="text"
              value={form.medications}
              onChange={(e) => setForm({ ...form, medications: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium">Allergies</label>
            <input
              type="text"
              value={form.allergies}
              onChange={(e) => setForm({ ...form, allergies: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium">Notes</label>
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] p-2.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white"
            >
              Save entry
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
