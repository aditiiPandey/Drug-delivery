import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { PatientSummary } from '../types';
import { DemoBadge } from '../components/ui/DemoBanner';
import { EmptyState, ErrorState, LoadingState, Modal } from '../components/ui/States';

export function PatientsPage() {
  const { user } = useAuth();
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    dateOfBirth: '',
    sex: 'M' as 'M' | 'F' | 'O',
    bloodGroup: '',
    contact: '',
    email: '',
    address: '',
    emergencyContact: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadPatients = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (statusFilter) params.set('status', statusFilter);
      const data = await api.get<PatientSummary[]>(`/api/patients?${params.toString()}`);
      setPatients(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load patients.');
    } finally {
      setLoading(false);
    }
  }, [q, statusFilter]);

  useEffect(() => {
    const t = setTimeout(loadPatients, 150);
    return () => clearTimeout(t);
  }, [loadPatients]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      await api.post('/api/patients', form);
      setCreateOpen(false);
      setForm({
        fullName: '',
        dateOfBirth: '',
        sex: 'M',
        bloodGroup: '',
        contact: '',
        email: '',
        address: '',
        emergencyContact: '',
      });
      await loadPatients();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to register patient.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E2DB] pb-4">
        <div>
          <h1 className="font-serif-heading text-2xl font-semibold text-[#1F3A5F]">
            Patient Management
          </h1>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Authorized patient directory, demographic profiles, and diagnostic records
          </p>
        </div>

        {user?.role !== 'patient' && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#236A66]"
          >
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            Register patient
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-1 min-w-[220px] max-w-md items-center rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5">
          <Search className="mr-2 h-4 w-4 text-[#6B7280]" strokeWidth={1.5} />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, patient ID, or phone..."
            className="w-full text-xs text-[#1E2630] placeholder-[#6B7280] focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-xs text-[#1E2630]"
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      {error && <ErrorState message={error} onRetry={loadPatients} />}

      {loading ? (
        <LoadingState />
      ) : patients.length === 0 ? (
        <EmptyState
          title="No matching patients"
          description="No patient records matched your current search or role assignment."
        />
      ) : (
        <div className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Patient</th>
                <th className="px-3 py-2.5 font-medium">Patient ID</th>
                <th className="px-3 py-2.5 font-medium">Age / Sex</th>
                <th className="px-3 py-2.5 font-medium">Blood Group</th>
                <th className="px-3 py-2.5 font-medium">Contact</th>
                <th className="px-3 py-2.5 text-right font-medium">Investigations</th>
                <th className="px-3 py-2.5 text-right font-medium">Abnormal Verified</th>
                <th className="px-3 py-2.5 font-medium">Last Visit</th>
                <th className="px-4 py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {patients.map((p) => (
                <tr key={p.id} className="hover:bg-[#FAF8F5]">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/patients/${p.id}`}
                        className="font-medium text-[#1F3A5F] hover:text-[#2A7F7A] hover:underline"
                      >
                        {p.full_name}
                      </Link>
                      {p.is_demo === 1 && <DemoBadge />}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-[#6B7280] tabular-nums">{p.patient_code}</td>
                  <td className="px-3 py-3 tabular-nums">
                    {p.age_years ?? '—'} yrs / {p.sex}
                  </td>
                  <td className="px-3 py-3">{p.blood_group ?? '—'}</td>
                  <td className="px-3 py-3 text-[#6B7280]">{p.contact}</td>
                  <td className="px-3 py-3 text-right font-medium tabular-nums">
                    {p.total_investigations ?? 0}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <span
                      className={
                        (p.abnormal_count ?? 0) > 0
                          ? 'font-semibold text-[#C98A1B]'
                          : 'text-[#6B7280]'
                      }
                    >
                      {p.abnormal_count ?? 0}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-[#6B7280] tabular-nums">
                    {p.last_visit ?? '—'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to={`/patients/${p.id}`}
                      className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1 font-medium text-[#1F3A5F] hover:border-[#2A7F7A]"
                    >
                      Open profile
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Register New Patient"
        subtitle="Date of birth and sex are mandatory for reference-interval selection"
      >
        {formError && (
          <div className="mb-3 rounded-[4px] border border-[#E6BABA] bg-[#FBEEEE] px-3 py-2 text-xs text-[#922B2B]">
            {formError}
          </div>
        )}
        <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium">Full Name *</label>
            <input
              type="text"
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Date of Birth *</label>
            <input
              type="date"
              required
              value={form.dateOfBirth}
              onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Sex *</label>
            <select
              value={form.sex}
              onChange={(e) => setForm({ ...form, sex: e.target.value as 'M' | 'F' | 'O' })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
            >
              <option value="M">Male</option>
              <option value="F">Female</option>
              <option value="O">Other</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium">Blood Group</label>
            <select
              value={form.bloodGroup}
              onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
            >
              <option value="">Not specified</option>
              {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                <option key={bg} value={bg}>
                  {bg}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium">Contact Phone *</label>
            <input
              type="text"
              required
              value={form.contact}
              onChange={(e) => setForm({ ...form, contact: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium">Email</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium">Address</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 text-xs font-medium text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Create patient'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
