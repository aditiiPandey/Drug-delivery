import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function RegisterPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    fullName: '',
    dateOfBirth: '',
    sex: 'M' as 'M' | 'F' | 'O',
    bloodGroup: '',
    email: '',
    phone: '',
    address: '',
    password: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.post('/api/auth/register', form);
      await login(form.email, form.password);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5] px-4 py-10">
      <div className="w-full max-w-lg rounded-[6px] border border-[#E6E2DB] bg-white p-7">
        <div className="border-b border-[#E6E2DB] pb-4">
          <h1 className="font-serif-heading text-xl font-semibold text-[#1F3A5F]">
            Patient Account Registration
          </h1>
          <p className="mt-1 text-xs text-[#6B7280]">
            Date of birth and sex are required so laboratory reference intervals are selected accurately for your investigations.
          </p>
        </div>

        {error && (
          <div className="mt-4 rounded-[4px] border border-[#E6BABA] bg-[#FBEEEE] px-3 py-2 text-xs text-[#922B2B]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#1E2630]">Full Name *</label>
            <input
              type="text"
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-2 text-sm focus:border-[#2A7F7A] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#1E2630]">Date of Birth *</label>
            <input
              type="date"
              required
              value={form.dateOfBirth}
              onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-2 text-sm focus:border-[#2A7F7A] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#1E2630]">Sex *</label>
            <select
              required
              value={form.sex}
              onChange={(e) => setForm({ ...form, sex: e.target.value as 'M' | 'F' | 'O' })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-2 text-sm focus:border-[#2A7F7A] focus:outline-none"
            >
              <option value="M">Male</option>
              <option value="F">Female</option>
              <option value="O">Other</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#1E2630]">Blood Group</label>
            <select
              value={form.bloodGroup}
              onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-2 text-sm focus:border-[#2A7F7A] focus:outline-none"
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
            <label className="block text-xs font-medium text-[#1E2630]">Phone Number *</label>
            <input
              type="tel"
              required
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-2 text-sm focus:border-[#2A7F7A] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#1E2630]">Email Address *</label>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-2 text-sm focus:border-[#2A7F7A] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#1E2630]">
              Password (min 8 characters) *
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-2 text-sm focus:border-[#2A7F7A] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 flex items-center justify-between pt-2">
            <Link to="/login" className="text-xs text-[#6B7280] hover:text-[#1F3A5F]">
              Back to sign in
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="transition-clinical rounded-[4px] bg-[#2A7F7A] px-5 py-2 text-sm font-medium text-white hover:bg-[#236A66] disabled:opacity-60"
            >
              {submitting ? 'Creating account...' : 'Register account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
