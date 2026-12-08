import React, { useEffect, useState, useCallback } from 'react';
import { api } from '../api/client';
import { ErrorState, LoadingState, Modal } from '../components/ui/States';

interface UserRow {
  id: number;
  name: string;
  email: string;
  role: string;
  laboratory_id: number | null;
  laboratory_name: string | null;
  status: string;
}

interface LabRow {
  id: number;
  code: string;
  name: string;
  address: string;
  contact: string;
  accreditation: string | null;
  header_note: string | null;
  footer_disclaimer: string;
}

interface AssignmentRow {
  id: number;
  doctor_name: string;
  patient_name: string;
  patient_code: string;
  access_status: string;
  assigned_at: string;
}

interface AuditRow {
  id: number;
  user_name: string | null;
  user_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  timestamp: string;
}

interface BreakGlassRow {
  id: number;
  developer_email: string;
  developer_name: string;
  patient_name: string;
  patient_code: string;
  reason: string;
  status: string;
  expires_at: string;
  approved_by_name: string;
}

export function SettingsPage() {
  const [tab, setTab] = useState<'users' | 'labs' | 'assignments' | 'breakglass' | 'audit'>('users');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [labs, setLabs] = useState<LabRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [breakGlassGrants, setBreakGlassGrants] = useState<BreakGlassRow[]>([]);
  const [audits, setAudits] = useState<AuditRow[]>([]);
  const [patients, setPatients] = useState<Array<{ id: number; full_name: string; patient_code: string }>>([]);
  const [grantForm, setGrantForm] = useState({
    developerEmail: '',
    patientId: '',
    reason: '',
    durationHours: '2',
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [userOpen, setUserOpen] = useState(false);
  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'lab_professional',
    laboratoryId: '1',
  });

  const [assignForm, setAssignForm] = useState({ doctorId: '', patientId: '' });
  const [editingLab, setEditingLab] = useState<LabRow | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [u, l, a, bg, aud, pts] = await Promise.all([
        api.get<UserRow[]>('/api/admin/users'),
        api.get<LabRow[]>('/api/admin/laboratories'),
        api.get<AssignmentRow[]>('/api/admin/assignments'),
        api.get<BreakGlassRow[]>('/api/admin/break-glass-grants'),
        api.get<AuditRow[]>('/api/admin/audit-logs'),
        api.get<Array<{ id: number; full_name: string; patient_code: string }>>('/api/patients'),
      ]);
      setUsers(u);
      setLabs(l);
      setAssignments(a);
      setBreakGlassGrants(bg);
      setAudits(aud);
      setPatients(pts);
      if (pts[0] && !grantForm.patientId) {
        setGrantForm((prev) => ({ ...prev, patientId: String(pts[0].id) }));
      }

      const firstDoc = u.find((usr) => usr.role === 'doctor');
      if (firstDoc && !assignForm.doctorId) {
        setAssignForm({
          doctorId: String(firstDoc.id),
          patientId: pts[0] ? String(pts[0].id) : '',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load configuration.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/admin/users', {
      ...userForm,
      laboratoryId: userForm.role === 'lab_professional' ? Number(userForm.laboratoryId) : null,
    });
    setUserOpen(false);
    setNotice('User account created.');
    await loadAll();
  };

  const toggleUserStatus = async (u: UserRow) => {
    const nextStatus = u.status === 'active' ? 'suspended' : 'active';
    await api.patch(`/api/admin/users/${u.id}`, { status: nextStatus });
    setNotice(`Updated ${u.email} status to ${nextStatus}.`);
    await loadAll();
  };

  const handleSaveLab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLab) return;
    await api.patch(`/api/admin/laboratories/${editingLab.id}`, {
      name: editingLab.name,
      address: editingLab.address,
      contact: editingLab.contact,
      accreditation: editingLab.accreditation,
      footerDisclaimer: editingLab.footer_disclaimer,
    });
    setEditingLab(null);
    setNotice('Laboratory configuration updated.');
    await loadAll();
  };

  const handleAssignDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/admin/assignments', {
      doctorId: Number(assignForm.doctorId),
      patientId: Number(assignForm.patientId),
    });
    setNotice('Doctor-patient assignment saved.');
    await loadAll();
  };

  const handleRevokeAssignment = async (id: number) => {
    await api.del(`/api/admin/assignments/${id}`);
    setNotice('Assignment revoked.');
    await loadAll();
  };

  const handleGrantBreakGlass = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/api/admin/break-glass-grants', {
        developerEmail: grantForm.developerEmail,
        patientId: Number(grantForm.patientId),
        reason: grantForm.reason,
        durationHours: Number(grantForm.durationHours),
      });
      setNotice('Time-limited developer troubleshooting grant approved and audited.');
      setGrantForm((prev) => ({ ...prev, reason: '' }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to issue grant.');
    }
  };

  const handleRevokeBreakGlass = async (grantId: number) => {
    await api.del(`/api/admin/break-glass-grants/${grantId}`);
    setNotice('Developer access grant revoked.');
    await loadAll();
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-[#E6E2DB] pb-4">
        <h1 className="font-serif-heading text-2xl font-semibold text-[#1F3A5F]">
          Settings & Laboratory Configuration
        </h1>
        <p className="mt-0.5 text-xs text-[#6B7280]">
          Role-based user administration, laboratory report branding, clinician assignments, and immutable audit logs
        </p>
      </div>

      {notice && (
        <div className="rounded-[4px] border border-[#C6DFD3] bg-[#F0F7F4] px-3.5 py-2 text-xs text-[#246347]">
          {notice}
        </div>
      )}
      {error && <ErrorState message={error} onRetry={loadAll} />}

      <div className="flex flex-wrap gap-1.5">
        {[
          ['users', 'User & Role Management'],
          ['labs', 'Laboratories & PDF Branding'],
          ['assignments', 'Doctor Assignments'],
          ['breakglass', 'Developer Access Approvals'],
          ['audit', 'System Audit Log'],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key as typeof tab)}
            className={`rounded-[4px] border px-3 py-1.5 text-xs font-medium ${
              tab === key
                ? 'border-[#1F3A5F] bg-[#1F3A5F] text-white'
                : 'border-[#E6E2DB] bg-white text-[#1E2630] hover:border-[#2A7F7A]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingState />
      ) : (
        <>
          {tab === 'users' && (
            <section className="rounded-[4px] border border-[#E6E2DB] bg-white">
              <div className="flex items-center justify-between border-b border-[#E6E2DB] px-4 py-3">
                <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                  Registered System Users
                </h2>
                <button
                  type="button"
                  onClick={() => setUserOpen(true)}
                  className="rounded-[4px] bg-[#2A7F7A] px-3 py-1.5 text-xs font-medium text-white"
                >
                  Create user
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-2.5">Name</th>
                      <th className="px-3 py-2.5">Email</th>
                      <th className="px-3 py-2.5">Role</th>
                      <th className="px-3 py-2.5">Laboratory</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2DB]">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-2.5 font-medium">{u.name}</td>
                        <td className="px-3 py-2.5 text-[#6B7280]">{u.email}</td>
                        <td className="px-3 py-2.5 capitalize">{u.role.replace('_', ' ')}</td>
                        <td className="px-3 py-2.5 text-[#6B7280]">{u.laboratory_name ?? '—'}</td>
                        <td className="px-3 py-2.5 capitalize">{u.status}</td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => toggleUserStatus(u)}
                            className="rounded-[4px] border border-[#E6E2DB] px-2.5 py-1 text-[11px] hover:border-[#2A7F7A]"
                          >
                            {u.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {tab === 'labs' && (
            <div className="grid gap-4 md:grid-cols-2">
              {labs.map((l) => (
                <div
                  key={l.id}
                  className="rounded-[4px] border border-[#E6E2DB] bg-white p-4 text-xs"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="text-[11px] font-semibold text-[#2A7F7A]">{l.code}</span>
                      <h3 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
                        {l.name}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingLab({ ...l })}
                      className="rounded-[4px] border border-[#E6E2DB] px-2.5 py-1 font-medium text-[#1F3A5F]"
                    >
                      Configure
                    </button>
                  </div>
                  <p className="mt-2 text-[#6B7280]">{l.address}</p>
                  <p className="mt-1 text-[#6B7280]">{l.contact}</p>
                  <p className="mt-1 text-[#6B7280]">Accreditation: {l.accreditation ?? '—'}</p>
                  <p className="mt-2 rounded-[4px] bg-[#FAF8F5] p-2 text-[11px] text-[#6B7280]">
                    Disclaimer: {l.footer_disclaimer}
                  </p>
                </div>
              ))}
            </div>
          )}

          {tab === 'assignments' && (
            <section className="space-y-4">
              <form
                onSubmit={handleAssignDoctor}
                className="flex flex-wrap items-end gap-3 rounded-[4px] border border-[#E6E2DB] bg-white p-4 text-xs"
              >
                <div>
                  <label className="block font-medium">Doctor / Clinical Reviewer</label>
                  <select
                    value={assignForm.doctorId}
                    onChange={(e) => setAssignForm({ ...assignForm, doctorId: e.target.value })}
                    className="mt-1 rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5"
                  >
                    {users
                      .filter((u) => u.role === 'doctor')
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium">Patient</label>
                  <select
                    value={assignForm.patientId}
                    onChange={(e) => setAssignForm({ ...assignForm, patientId: e.target.value })}
                    className="mt-1 rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} ({p.patient_code})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="rounded-[4px] bg-[#2A7F7A] px-3.5 py-1.5 font-medium text-white"
                >
                  Assign access
                </button>
              </form>

              <div className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-2.5">Doctor</th>
                      <th className="px-3 py-2.5">Patient</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Assigned</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2DB]">
                    {assignments.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2.5 font-medium">{a.doctor_name}</td>
                        <td className="px-3 py-2.5">
                          {a.patient_name} ({a.patient_code})
                        </td>
                        <td className="px-3 py-2.5 capitalize">{a.access_status}</td>
                        <td className="px-3 py-2.5 text-[#6B7280] tabular-nums">{a.assigned_at}</td>
                        <td className="px-4 py-2.5 text-right">
                          {a.access_status === 'active' && (
                            <button
                              type="button"
                              onClick={() => handleRevokeAssignment(a.id)}
                              className="rounded-[4px] border border-[#E6BABA] px-2.5 py-1 text-[11px] text-[#B83A3A]"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {tab === 'breakglass' && (
            <section className="space-y-4">
              <div className="rounded-[4px] border border-[#E6D6B8] bg-[#FDF9F1] p-3 text-xs text-[#8F5E0C]">
                Developers have zero access to patient medical records by default. Use this panel only to approve time-limited troubleshooting access for a specific patient.
              </div>
              <form
                onSubmit={handleGrantBreakGlass}
                className="grid gap-3 rounded-[4px] border border-[#E6E2DB] bg-white p-4 text-xs sm:grid-cols-4"
              >
                <div>
                  <label className="block font-medium">Developer Email *</label>
                  <input
                    type="email"
                    required
                    value={grantForm.developerEmail}
                    onChange={(e) =>
                      setGrantForm({ ...grantForm, developerEmail: e.target.value })
                    }
                    placeholder="dev@organization.org"
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-medium">Patient *</label>
                  <select
                    value={grantForm.patientId}
                    onChange={(e) => setGrantForm({ ...grantForm, patientId: e.target.value })}
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} ({p.patient_code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium">Duration (Hours)</label>
                  <input
                    type="number"
                    min="0.5"
                    max="24"
                    step="0.5"
                    value={grantForm.durationHours}
                    onChange={(e) =>
                      setGrantForm({ ...grantForm, durationHours: e.target.value })
                    }
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-medium">Ticket / Justification *</label>
                  <input
                    type="text"
                    required
                    minLength={5}
                    value={grantForm.reason}
                    onChange={(e) => setGrantForm({ ...grantForm, reason: e.target.value })}
                    placeholder="e.g. Incident #402 diagnostic trace"
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-2.5 py-1.5"
                  />
                </div>
                <div className="sm:col-span-4 flex justify-end">
                  <button
                    type="submit"
                    className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white"
                  >
                    Approve time-limited access
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-2.5">Developer</th>
                      <th className="px-3 py-2.5">Patient</th>
                      <th className="px-3 py-2.5">Reason</th>
                      <th className="px-3 py-2.5">Expires</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2DB]">
                    {breakGlassGrants.map((g) => (
                      <tr key={g.id}>
                        <td className="px-4 py-2.5 font-medium">{g.developer_email}</td>
                        <td className="px-3 py-2.5">
                          {g.patient_name} ({g.patient_code})
                        </td>
                        <td className="px-3 py-2.5 text-[#6B7280]">{g.reason}</td>
                        <td className="px-3 py-2.5 tabular-nums">{g.expires_at}</td>
                        <td className="px-3 py-2.5 capitalize">{g.status}</td>
                        <td className="px-4 py-2.5 text-right">
                          {g.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => handleRevokeBreakGlass(g.id)}
                              className="rounded-[4px] border border-[#E6BABA] px-2.5 py-1 text-[11px] text-[#B83A3A]"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {tab === 'audit' && (
            <section className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
                  <tr>
                    <th className="px-4 py-2.5">Timestamp</th>
                    <th className="px-3 py-2.5">Actor</th>
                    <th className="px-3 py-2.5">Role</th>
                    <th className="px-3 py-2.5">Action</th>
                    <th className="px-4 py-2.5">Entity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2DB]">
                  {audits.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2 text-[#6B7280] tabular-nums">{a.timestamp}</td>
                      <td className="px-3 py-2 font-medium">{a.user_name ?? 'System'}</td>
                      <td className="px-3 py-2 capitalize">{a.user_role?.replace('_', ' ') ?? '—'}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-[#1F3A5F]">{a.action}</td>
                      <td className="px-4 py-2 text-[#6B7280] tabular-nums">
                        {a.entity_type} #{a.entity_id}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}

      <Modal open={userOpen} onClose={() => setUserOpen(false)} title="Create User Account">
        <form onSubmit={handleCreateUser} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium">Name *</label>
            <input
              type="text"
              required
              value={userForm.name}
              onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium">Email *</label>
            <input
              type="email"
              required
              value={userForm.email}
              onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium">Password *</label>
            <input
              type="password"
              required
              minLength={8}
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block font-medium">Role *</label>
            <select
              value={userForm.role}
              onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
            >
              <option value="lab_professional">Laboratory Professional</option>
              <option value="doctor">Doctor / Clinical Reviewer</option>
              <option value="admin">Administrator</option>
              <option value="patient">Patient</option>
            </select>
          </div>
          {userForm.role === 'lab_professional' && (
            <div>
              <label className="block font-medium">Assigned Laboratory</label>
              <select
                value={userForm.laboratoryId}
                onChange={(e) => setUserForm({ ...userForm, laboratoryId: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
              >
                {labs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUserOpen(false)}
              className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white"
            >
              Create user
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingLab)}
        onClose={() => setEditingLab(null)}
        title={`Configure ${editingLab?.name ?? ''}`}
      >
        {editingLab && (
          <form onSubmit={handleSaveLab} className="space-y-3 text-xs">
            <div>
              <label className="block font-medium">Laboratory Name</label>
              <input
                type="text"
                required
                value={editingLab.name}
                onChange={(e) => setEditingLab({ ...editingLab, name: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block font-medium">Address</label>
              <input
                type="text"
                required
                value={editingLab.address}
                onChange={(e) => setEditingLab({ ...editingLab, address: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block font-medium">Contact</label>
              <input
                type="text"
                required
                value={editingLab.contact}
                onChange={(e) => setEditingLab({ ...editingLab, contact: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block font-medium">PDF Footer Disclaimer</label>
              <textarea
                rows={2}
                required
                value={editingLab.footer_disclaimer}
                onChange={(e) =>
                  setEditingLab({ ...editingLab, footer_disclaimer: e.target.value })
                }
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] p-2.5 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingLab(null)}
                className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 font-medium text-white"
              >
                Save configuration
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
