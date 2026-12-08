import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { DemoBadge } from '../components/ui/DemoBanner';
import { Modal } from '../components/ui/States';

const DEMO_ACCOUNTS = [
  { role: 'Laboratory Professional', email: 'lab@dhms.demo', pass: 'DemoLab!2026' },
  { role: 'Doctor / Clinical Reviewer', email: 'doctor@dhms.demo', pass: 'DemoDoctor!2026' },
  { role: 'Patient (Aarav Sharma)', email: 'patient@dhms.demo', pass: 'DemoPatient!2026' },
  { role: 'Administrator', email: 'admin@dhms.demo', pass: 'DemoAdmin!2026' },
];

export function LoginPage() {
  const { login, verifyMfa } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [mfaStep, setMfaStep] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [issuedDevToken, setIssuedDevToken] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await login(identifier, password);
      if (res.mfaRequired) {
        setMfaStep(true);
      } else {
        navigate('/');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const verifiedUser = await verifyMfa(mfaCode);
      navigate(verifiedUser.role === 'developer' ? '/dev-security' : '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetMessage(null);
    try {
      const res = await api.post<{ message: string; resetToken?: string }>(
        '/api/auth/password-reset/request',
        { email: resetEmail }
      );
      setResetMessage(res.message);
      if (res.resetToken) {
        setIssuedDevToken(res.resetToken);
        setResetToken(res.resetToken);
      }
    } catch (err) {
      setResetMessage(err instanceof Error ? err.message : 'Unable to request reset.');
    }
  };

  const handleResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetMessage(null);
    try {
      await api.post('/api/auth/password-reset/confirm', {
        token: resetToken,
        newPassword,
      });
      setResetMessage('Password updated. You may now sign in with your new password.');
      setIssuedDevToken(null);
    } catch (err) {
      setResetMessage(err instanceof Error ? err.message : 'Reset failed.');
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#FAF8F5] px-4 py-10">
      <div className="mx-auto w-full max-w-4xl">
        <div className="grid overflow-hidden rounded-[6px] border border-[#E6E2DB] bg-white md:grid-cols-5">
          {/* Left Institutional Summary */}
          <div className="flex flex-col justify-between border-b border-[#E6E2DB] bg-[#1F3A5F] p-7 text-white md:col-span-2 md:border-b-0 md:border-r">
            <div>
              <div className="flex items-center gap-2.5">
                <Activity className="h-5 w-5 text-[#8CD1CC]" strokeWidth={1.75} />
                <span className="text-xs font-medium uppercase tracking-wider text-white/80">
                  Clinical LIMS Portal
                </span>
              </div>
              <h1 className="font-serif-heading mt-4 text-2xl font-semibold leading-snug text-white">
                Diagnostic Health Monitoring System
              </h1>
              <p className="mt-3 text-xs leading-relaxed text-white/80">
                Centralized laboratory investigations, age- and sex-calibrated reference-range evaluation, verified reporting, and clinical toxicity surveillance.
              </p>
            </div>

            <div className="mt-8 border-t border-white/15 pt-4 text-[11px] text-white/75">
              <div className="flex items-center gap-1.5 font-medium text-white">
                <Lock className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>Role-Enforced Clinical Access</span>
              </div>
              <p className="mt-1">
                Patient records, laboratory verification, and administrative configuration are strictly isolated on the server.
              </p>
            </div>
          </div>

          {/* Right Form & Demo Access */}
          <div className="p-7 md:col-span-3">
            <h2 className="font-serif-heading text-xl font-semibold text-[#1F3A5F]">
              Sign in to workspace
            </h2>
            <p className="mt-1 text-xs text-[#6B7280]">
              Enter your registered email address or phone number.
            </p>

            {error && (
              <div className="mt-4 rounded-[4px] border border-[#E6BABA] bg-[#FBEEEE] px-3 py-2 text-xs text-[#922B2B]">
                {error}
              </div>
            )}

            {!mfaStep ? (
              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#1E2630]">
                    Email or Phone
                  </label>
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="name@hospital.org"
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-2 text-sm text-[#1E2630] focus:border-[#2A7F7A] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-[#1E2630]">Password</label>
                    <button
                      type="button"
                      onClick={() => setResetOpen(true)}
                      className="text-xs text-[#2A7F7A] hover:underline"
                    >
                      Reset password
                    </button>
                  </div>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-2 text-sm text-[#1E2630] focus:border-[#2A7F7A] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="transition-clinical w-full rounded-[4px] bg-[#2A7F7A] px-4 py-2 text-sm font-medium text-white hover:bg-[#236A66] disabled:opacity-60"
                >
                  {submitting ? 'Signing in...' : 'Sign in'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleMfaSubmit} className="mt-5 space-y-4">
                <div className="rounded-[4px] border border-[#E6D6B8] bg-[#FDF9F1] p-3 text-xs text-[#8F5E0C]">
                  Multi-factor authentication is required for privileged access. Enter the 6-digit TOTP authenticator code.
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1E2630]">
                    6-Digit Authenticator Code
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    pattern="\d{6}"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="000000"
                    className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-2 text-center font-mono text-base tracking-widest text-[#1E2630] focus:border-[#2A7F7A] focus:outline-none"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMfaStep(false);
                      setMfaCode('');
                    }}
                    className="rounded-[4px] border border-[#E6E2DB] px-3 py-2 text-xs text-[#6B7280]"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="transition-clinical flex-1 rounded-[4px] bg-[#2A7F7A] px-4 py-2 text-sm font-medium text-white hover:bg-[#236A66] disabled:opacity-60"
                  >
                    {submitting ? 'Verifying...' : 'Verify MFA'}
                  </button>
                </div>
              </form>
            )}

            <div className="mt-4 text-center text-xs text-[#6B7280]">
              New patient?{' '}
              <Link to="/register" className="font-medium text-[#2A7F7A] hover:underline">
                Register patient account
              </Link>
            </div>

            {/* Demo Credentials Panel */}
            <div className="mt-6 rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-[#1F3A5F]">
                  Demonstration Role Accounts
                </span>
                <DemoBadge />
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setIdentifier(acc.email);
                      setPassword(acc.pass);
                    }}
                    className="transition-clinical rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5 text-left hover:border-[#2A7F7A]"
                  >
                    <div className="text-[11px] font-medium text-[#1E2630]">{acc.role}</div>
                    <div className="truncate text-[10px] text-[#6B7280]">{acc.email}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Password Reset"
        subtitle="Request a time-limited reset token for your account"
      >
        {resetMessage && (
          <div className="mb-3 rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] p-2.5 text-xs text-[#1E2630]">
            {resetMessage}
            {issuedDevToken && (
              <div className="mt-1 font-mono text-[11px] text-[#2A7F7A]">
                Development Token: {issuedDevToken}
              </div>
            )}
          </div>
        )}
        <form onSubmit={handleResetRequest} className="space-y-3 border-b border-[#E6E2DB] pb-4">
          <div>
            <label className="block text-xs font-medium text-[#1E2630]">Registered Email</label>
            <input
              type="email"
              required
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <button
            type="submit"
            className="rounded-[4px] bg-[#1F3A5F] px-3 py-1.5 text-xs font-medium text-white"
          >
            Issue reset token
          </button>
        </form>

        <form onSubmit={handleResetConfirm} className="mt-4 space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#1E2630]">Reset Token</label>
            <input
              type="text"
              required
              value={resetToken}
              onChange={(e) => setResetToken(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#1E2630]">
              New Password (min 8 characters)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <button
            type="submit"
            className="rounded-[4px] bg-[#2A7F7A] px-3 py-1.5 text-xs font-medium text-white"
          >
            Update password
          </button>
        </form>
      </Modal>
    </div>
  );
}
