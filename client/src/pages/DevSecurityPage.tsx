import React, { useEffect, useState, useCallback } from 'react';
import { Database, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { api } from '../api/client';
import { ErrorState, LoadingState } from '../components/ui/States';

interface OverviewData {
  systemHealth: {
    status: string;
    nodeVersion: string;
    environment: string;
    databaseEngine: string;
    uptimeSeconds: number;
  };
  auditIntegrity: {
    totalChecked: number;
    intact: boolean;
    brokenAtId: number | null;
  };
  counts: Record<string, number>;
  dependencies: Record<string, string>;
  activeGrants: Array<{
    id: number;
    patient_code: string;
    reason: string;
    expires_at: string;
    status: string;
    approved_by_name: string;
  }>;
  environmentSummary: {
    port: number;
    sessionTtlHours: number;
    maxUploadMb: number;
    corsOrigin: string;
    sessionSecretConfigured: boolean;
  };
}

export function DevSecurityPage() {
  const [tab, setTab] = useState<'overview' | 'policies' | 'permissions' | 'secrets' | 'sessions' | 'incidents'>('overview');
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [policies, setPolicies] = useState<Array<{ policy_key: string; policy_value: string; description: string }>>([]);
  const [permissions, setPermissions] = useState<Array<{ role: string; permission_key: string; access_level: string; description: string }>>([]);
  const [secrets, setSecrets] = useState<Array<{ secret_key: string; masked_preview: string; category: string; description: string; updated_at: string }>>([]);
  const [sessions, setSessions] = useState<Array<{ id: number; name: string; email: string; role: string; mfa_verified: number; expires_at: string; revoked_at: string | null }>>([]);
  const [incidents, setIncidents] = useState<Array<{ id: number; action: string; user_email: string | null; user_role: string | null; entity_type: string; entity_id: string; timestamp: string }>>([]);

  const [newSecret, setNewSecret] = useState({ secretKey: '', secretValue: '', category: 'integration', description: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, pol, perm, sec, sess, inc] = await Promise.all([
        api.get<OverviewData>('/api/developer/overview'),
        api.get<typeof policies>('/api/developer/policies'),
        api.get<typeof permissions>('/api/developer/permissions'),
        api.get<typeof secrets>('/api/developer/secrets'),
        api.get<typeof sessions>('/api/developer/sessions'),
        api.get<typeof incidents>('/api/developer/incidents'),
      ]);
      setOverview(ov);
      setPolicies(pol);
      setPermissions(perm);
      setSecrets(sec);
      setSessions(sess);
      setIncidents(inc);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Developer Security Control Center.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleUpdatePolicy = async (key: string, value: string) => {
    await api.patch(`/api/developer/policies/${key}`, { policyValue: value });
    setNotice(`Security policy "${key}" updated and audited.`);
    await loadAll();
  };

  const handleUpdatePermission = async (role: string, permissionKey: string, accessLevel: string) => {
    await api.patch('/api/developer/permissions', { role, permissionKey, accessLevel });
    setNotice(`Permission ${role}:${permissionKey} updated to "${accessLevel}".`);
    await loadAll();
  };

  const handleRotateSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/developer/secrets', newSecret);
    setNewSecret({ secretKey: '', secretValue: '', category: 'integration', description: '' });
    setNotice('Encrypted secret rotated (plaintext is never exposed to browser).');
    await loadAll();
  };

  const handleRevokeSession = async (id: number) => {
    await api.post(`/api/developer/sessions/${id}/revoke`);
    setNotice(`Session #${id} revoked.`);
    await loadAll();
  };

  const handleBackup = async () => {
    const res = await api.post<{ backupName: string }>('/api/developer/backup');
    setNotice(`Verified database backup snapshot created: ${res.backupName}`);
    await loadAll();
  };

  if (loading && !overview) return <LoadingState message="Authenticating Developer Security Console..." />;
  if (error && !overview) return <ErrorState message={error} onRetry={loadAll} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E2DB] pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2A7F7A]">
            <Lock className="h-3.5 w-3.5" strokeWidth={1.5} />
            Developer-Only Infrastructure & Security Control Center
          </div>
          <h1 className="font-serif-heading mt-1 text-2xl font-semibold text-[#1F3A5F]">
            Security Architecture, Policies & Diagnostics
          </h1>
        </div>
        <button
          type="button"
          onClick={handleBackup}
          className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#1F3A5F] px-3.5 py-2 text-xs font-medium text-white"
        >
          <Database className="h-3.5 w-3.5" strokeWidth={1.5} />
          Create DB snapshot
        </button>
      </div>

      {notice && (
        <div className="rounded-[4px] border border-[#C6DFD3] bg-[#F0F7F4] px-3.5 py-2 text-xs text-[#246347]">
          {notice}
        </div>
      )}
      {error && <ErrorState message={error} onRetry={loadAll} />}

      <div className="flex flex-wrap gap-1.5">
        {[
          ['overview', 'System Health & Integrity'],
          ['policies', 'Security Policies'],
          ['permissions', 'Authorization Matrix'],
          ['secrets', 'Encrypted Secrets'],
          ['sessions', 'Active Sessions'],
          ['incidents', 'Security Incidents'],
        ].map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k as typeof tab)}
            className={`rounded-[4px] border px-3 py-1.5 text-xs font-medium ${
              tab === k
                ? 'border-[#1F3A5F] bg-[#1F3A5F] text-white'
                : 'border-[#E6E2DB] bg-white text-[#1E2630]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && overview && (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-[4px] border border-[#E6E2DB] bg-white p-4 text-xs space-y-2">
            <h2 className="font-serif-heading text-base font-semibold text-[#1F3A5F]">
              Runtime & Database Health
            </h2>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Database Engine</span>
              <span className="font-medium">{overview.systemHealth.databaseEngine}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Node Runtime</span>
              <span className="font-medium">{overview.systemHealth.nodeVersion}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Audit Chain Integrity</span>
              <span className={overview.auditIntegrity.intact ? 'font-semibold text-[#2F7D5B]' : 'font-semibold text-[#B83A3A]'}>
                {overview.auditIntegrity.intact
                  ? `VERIFIED (${overview.auditIntegrity.totalChecked} chained events)`
                  : `TAMPER DETECTED at #${overview.auditIntegrity.brokenAtId}`}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Active Sessions</span>
              <span className="font-medium tabular-nums">{overview.counts.activeSessions}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Dedicated Production Secret Set</span>
              <span className="font-medium">
                {overview.environmentSummary.sessionSecretConfigured ? 'Yes' : 'Default Dev Key'}
              </span>
            </div>
          </section>

          <section className="rounded-[4px] border border-[#E6E2DB] bg-white p-4 text-xs">
            <h2 className="font-serif-heading mb-2 text-base font-semibold text-[#1F3A5F]">
              Backend Dependency Inventory
            </h2>
            <div className="grid grid-cols-2 gap-1.5">
              {Object.entries(overview.dependencies).map(([pkg, ver]) => (
                <div key={pkg} className="flex justify-between border-b border-[#F3F1EC] py-1">
                  <span className="font-medium">{pkg}</span>
                  <span className="text-[#6B7280] tabular-nums">{ver}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'policies' && (
        <section className="rounded-[4px] border border-[#E6E2DB] bg-white">
          <div className="border-b border-[#E6E2DB] px-4 py-3 text-xs text-[#6B7280]">
            Changes apply immediately on backend enforcement and are written to the immutable security audit log.
          </div>
          <div className="divide-y divide-[#E6E2DB]">
            {policies.map((p) => (
              <div key={p.policy_key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                <div>
                  <div className="font-mono font-semibold text-[#1F3A5F]">{p.policy_key}</div>
                  <div className="text-[#6B7280]">{p.description}</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    defaultValue={p.policy_value}
                    onBlur={(e) => {
                      if (e.target.value !== p.policy_value) {
                        handleUpdatePolicy(p.policy_key, e.target.value);
                      }
                    }}
                    className="w-32 rounded-[4px] border border-[#E6E2DB] px-2.5 py-1 text-right font-mono"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'permissions' && (
        <section className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
              <tr>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-3 py-2.5">Permission Key</th>
                <th className="px-3 py-2.5">Description</th>
                <th className="px-4 py-2.5 text-right">Access Level</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {permissions.map((perm) => (
                <tr key={`${perm.role}:${perm.permission_key}`}>
                  <td className="px-4 py-2 font-medium capitalize">{perm.role.replace('_', ' ')}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-[#1F3A5F]">
                    {perm.permission_key}
                  </td>
                  <td className="px-3 py-2 text-[#6B7280]">{perm.description}</td>
                  <td className="px-4 py-2 text-right">
                    <select
                      value={perm.access_level}
                      onChange={(e) =>
                        handleUpdatePermission(perm.role, perm.permission_key, e.target.value)
                      }
                      className="rounded-[4px] border border-[#E6E2DB] bg-white px-2 py-1 text-xs"
                    >
                      {[
                        'allow',
                        'deny',
                        'assigned_only',
                        'scoped',
                        'own_only',
                        'limited',
                        'lab_notes_only',
                        'unverified_only',
                      ].map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'secrets' && (
        <div className="space-y-4">
          <form
            onSubmit={handleRotateSecret}
            className="grid gap-3 rounded-[4px] border border-[#E6E2DB] bg-white p-4 text-xs sm:grid-cols-4"
          >
            <div>
              <label className="block font-medium">Secret Key (UPPER_SNAKE)</label>
              <input
                type="text"
                required
                pattern="[A-Z0-9_]+"
                value={newSecret.secretKey}
                onChange={(e) => setNewSecret({ ...newSecret, secretKey: e.target.value.toUpperCase() })}
                placeholder="OCR_API_KEY"
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium">Secret Value (Write-Only)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newSecret.secretValue}
                onChange={(e) => setNewSecret({ ...newSecret, secretValue: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-medium">Category</label>
              <input
                type="text"
                value={newSecret.category}
                onChange={(e) => setNewSecret({ ...newSecret, category: e.target.value })}
                className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-2.5 py-1.5"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3 py-1.5 font-medium text-white"
              >
                <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
                Store / Rotate Secret
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
                <tr>
                  <th className="px-4 py-2.5">Secret Key</th>
                  <th className="px-3 py-2.5">Masked Preview</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Last Rotated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E2DB]">
                {secrets.map((s) => (
                  <tr key={s.secret_key}>
                    <td className="px-4 py-2.5 font-mono font-medium text-[#1F3A5F]">
                      {s.secret_key}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[#6B7280]">{s.masked_preview}</td>
                    <td className="px-3 py-2.5">{s.category}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#6B7280]">
                      {s.updated_at}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'sessions' && (
        <section className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
              <tr>
                <th className="px-4 py-2.5">User</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">MFA</th>
                <th className="px-3 py-2.5">Expires</th>
                <th className="px-3 py-2.5">State</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-2.5 font-medium">{s.email}</td>
                  <td className="px-3 py-2.5 capitalize">{s.role.replace('_', ' ')}</td>
                  <td className="px-3 py-2.5">{s.mfa_verified ? 'Verified' : 'Standard'}</td>
                  <td className="px-3 py-2.5 tabular-nums">{s.expires_at.slice(0, 16)}</td>
                  <td className="px-3 py-2.5">{s.revoked_at ? 'Revoked' : 'Active'}</td>
                  <td className="px-4 py-2.5 text-right">
                    {!s.revoked_at && (
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(s.id)}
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
        </section>
      )}

      {tab === 'incidents' && (
        <section className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
          <div className="flex items-center gap-2 border-b border-[#E6E2DB] px-4 py-2.5 text-xs text-[#2F7D5B]">
            <ShieldCheck className="h-4 w-4" strokeWidth={1.5} />
            <span>Tamper-evident append-only security log</span>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-3 py-2.5">Event</th>
                <th className="px-3 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {incidents.map((inc) => (
                <tr key={inc.id}>
                  <td className="px-4 py-2 tabular-nums text-[#6B7280]">{inc.timestamp}</td>
                  <td className="px-3 py-2 font-mono text-[11px] font-semibold text-[#1F3A5F]">
                    {inc.action}
                  </td>
                  <td className="px-3 py-2">
                    {inc.user_email ?? 'Anonymous'} ({inc.user_role ?? 'none'})
                  </td>
                  <td className="px-4 py-2 text-[#6B7280]">
                    {inc.entity_type}: {inc.entity_id}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
