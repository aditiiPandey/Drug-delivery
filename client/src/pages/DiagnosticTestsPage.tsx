import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Search } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { DemoBadge } from '../components/ui/DemoBanner';
import { ErrorState, LoadingState, Modal } from '../components/ui/States';

interface CategoryRow {
  id: number;
  code: string;
  name: string;
  description: string | null;
  test_count: number;
}

interface RangeItem {
  id: number;
  sex: string;
  age_min_years: number;
  age_max_years: number;
  lower_limit: number | null;
  upper_limit: number | null;
  critical_low: number | null;
  critical_high: number | null;
  method: string | null;
  effective_from: string;
  effective_to: string | null;
  is_demo: number;
  laboratory_name: string | null;
}

interface TestCatalogueItem {
  id: number;
  category_id: number;
  category_name: string;
  category_code: string;
  test_name: string;
  test_code: string;
  unit: string;
  method: string | null;
  toxicity_category: string | null;
  referenceRanges: RangeItem[];
}

export function DiagnosticTestsPage() {
  const { user } = useAuth();
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [tests, setTests] = useState<TestCatalogueItem[]>([]);
  const [selectedCat, setSelectedCat] = useState<number | ''>('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [rangeModalTest, setRangeModalTest] = useState<TestCatalogueItem | null>(null);
  const [rangeForm, setRangeForm] = useState({
    sex: 'ALL' as 'ALL' | 'M' | 'F',
    ageMinYears: '0',
    ageMaxYears: '150',
    lowerLimit: '',
    upperLimit: '',
    criticalLow: '',
    criticalHigh: '',
    effectiveFrom: '2026-01-01',
    notes: '',
  });
  const [newTestOpen, setNewTestOpen] = useState(false);
  const [testForm, setTestForm] = useState({
    categoryId: 1,
    testName: '',
    testCode: '',
    unit: '',
    method: '',
    toxicityCategory: '',
    plausibilityMin: '',
    plausibilityMax: '',
  });

  const loadCatalogue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cats, testList] = await Promise.all([
        api.get<CategoryRow[]>('/api/tests/categories'),
        api.get<TestCatalogueItem[]>(
          `/api/tests?${new URLSearchParams({
            ...(selectedCat ? { categoryId: String(selectedCat) } : {}),
            ...(q.trim() ? { q: q.trim() } : {}),
          }).toString()}`
        ),
      ]);
      setCategories(cats);
      setTests(testList);
      if (cats.length > 0 && !testForm.categoryId) {
        setTestForm((prev) => ({ ...prev, categoryId: cats[0].id }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load test catalogue.');
    } finally {
      setLoading(false);
    }
  }, [selectedCat, q]);

  useEffect(() => {
    const t = setTimeout(loadCatalogue, 150);
    return () => clearTimeout(t);
  }, [loadCatalogue]);

  const handleAddRange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rangeModalTest) return;
    try {
      await api.post(`/api/tests/${rangeModalTest.id}/ranges`, {
        sex: rangeForm.sex,
        ageMinYears: Number(rangeForm.ageMinYears),
        ageMaxYears: Number(rangeForm.ageMaxYears),
        lowerLimit: rangeForm.lowerLimit !== '' ? Number(rangeForm.lowerLimit) : null,
        upperLimit: rangeForm.upperLimit !== '' ? Number(rangeForm.upperLimit) : null,
        criticalLow: rangeForm.criticalLow !== '' ? Number(rangeForm.criticalLow) : null,
        criticalHigh: rangeForm.criticalHigh !== '' ? Number(rangeForm.criticalHigh) : null,
        effectiveFrom: rangeForm.effectiveFrom,
        notes: rangeForm.notes || undefined,
      });
      setRangeModalTest(null);
      await loadCatalogue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add reference range.');
    }
  };

  const handleCreateTest = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/tests', {
        categoryId: Number(testForm.categoryId),
        testName: testForm.testName,
        testCode: testForm.testCode,
        unit: testForm.unit,
        method: testForm.method || null,
        toxicityCategory: testForm.toxicityCategory || null,
        plausibilityMin: testForm.plausibilityMin !== '' ? Number(testForm.plausibilityMin) : null,
        plausibilityMax: testForm.plausibilityMax !== '' ? Number(testForm.plausibilityMax) : null,
      });
      setNewTestOpen(false);
      await loadCatalogue();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create test.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E2DB] pb-4">
        <div>
          <h1 className="font-serif-heading text-2xl font-semibold text-[#1F3A5F]">
            Diagnostic Test Catalogue & Reference Intervals
          </h1>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Standardized laboratory investigations, analytical methods, units, and age/sex-stratified reference ranges
          </p>
        </div>

        {(user?.role === 'admin' || user?.role === 'lab_professional') && (
          <button
            type="button"
            onClick={() => setNewTestOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2A7F7A] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#236A66]"
          >
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            Add diagnostic test
          </button>
        )}
      </div>

      {/* Demo reference notice */}
      <div className="flex items-center gap-2 rounded-[4px] border border-[#E6D6B8] bg-[#FDF9F1] px-3.5 py-2 text-xs text-[#7A5210]">
        <DemoBadge />
        <span>
          All seeded reference intervals are illustrative demo ranges. A real laboratory must validate all reference intervals, methods, and critical thresholds before clinical deployment.
        </span>
      </div>

      {/* Category Pills & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCat('')}
            className={`rounded-[4px] border px-2.5 py-1 text-xs font-medium ${
              selectedCat === ''
                ? 'border-[#1F3A5F] bg-[#1F3A5F] text-white'
                : 'border-[#E6E2DB] bg-white text-[#1E2630] hover:border-[#2A7F7A]'
            }`}
          >
            All categories
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCat(c.id)}
              className={`rounded-[4px] border px-2.5 py-1 text-xs font-medium ${
                selectedCat === c.id
                  ? 'border-[#1F3A5F] bg-[#1F3A5F] text-white'
                  : 'border-[#E6E2DB] bg-white text-[#1E2630] hover:border-[#2A7F7A]'
              }`}
            >
              {c.name} ({c.test_count})
            </button>
          ))}
        </div>

        <div className="flex items-center rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1.5">
          <Search className="mr-2 h-3.5 w-3.5 text-[#6B7280]" strokeWidth={1.5} />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter test name or code..."
            className="w-48 text-xs focus:outline-none"
          />
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={loadCatalogue} />}

      {loading ? (
        <LoadingState />
      ) : (
        <div className="overflow-x-auto rounded-[4px] border border-[#E6E2DB] bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E2DB] bg-[#FAF8F5] text-[#6B7280]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Test & Code</th>
                <th className="px-3 py-2.5 font-medium">Category</th>
                <th className="px-3 py-2.5 font-medium">Unit</th>
                <th className="px-3 py-2.5 font-medium">Method</th>
                <th className="px-3 py-2.5 font-medium">Configured Reference Ranges</th>
                <th className="px-3 py-2.5 font-medium">Toxicity Domain</th>
                {user?.role === 'admin' && (
                  <th className="px-4 py-2.5 text-right font-medium">Configure</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {tests.map((t) => (
                <tr key={t.id} className="hover:bg-[#FAF8F5]">
                  <td className="px-4 py-3 align-top">
                    <div className="font-medium text-[#1E2630]">{t.test_name}</div>
                    <div className="text-[11px] text-[#6B7280] tabular-nums">{t.test_code}</div>
                  </td>
                  <td className="px-3 py-3 align-top text-[#6B7280]">{t.category_name}</td>
                  <td className="px-3 py-3 align-top font-medium text-[#1F3A5F]">{t.unit}</td>
                  <td className="px-3 py-3 align-top text-[#6B7280]">{t.method ?? '—'}</td>
                  <td className="px-3 py-3 align-top">
                    {t.referenceRanges.length === 0 ? (
                      <span className="text-[#6B7280]">No range configured</span>
                    ) : (
                      <div className="space-y-1">
                        {t.referenceRanges.map((rr) => (
                          <div key={rr.id} className="text-[11px] tabular-nums">
                            <span className="font-medium text-[#1E2630]">
                              {rr.sex} ({rr.age_min_years}–{rr.age_max_years}y):
                            </span>{' '}
                            {rr.lower_limit ?? '—'} to {rr.upper_limit ?? '—'} {t.unit}
                            {(rr.critical_low != null || rr.critical_high != null) && (
                              <span className="ml-1.5 text-[#B83A3A]">
                                [Crit: {rr.critical_low ?? '—'} / {rr.critical_high ?? '—'}]
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 align-top capitalize text-[#6B7280]">
                    {t.toxicity_category ?? '—'}
                  </td>
                  {user?.role === 'admin' && (
                    <td className="px-4 py-3 text-right align-top">
                      <button
                        type="button"
                        onClick={() => setRangeModalTest(t)}
                        className="rounded-[4px] border border-[#E6E2DB] bg-white px-2.5 py-1 text-xs font-medium text-[#1F3A5F] hover:border-[#2A7F7A]"
                      >
                        Add range
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add Reference Range Modal */}
      <Modal
        open={Boolean(rangeModalTest)}
        onClose={() => setRangeModalTest(null)}
        title={`Configure Reference Interval — ${rangeModalTest?.test_name ?? ''}`}
        subtitle={`Unit locked to ${rangeModalTest?.unit ?? ''}. Saving recalculates verified analytics.`}
      >
        <form onSubmit={handleAddRange} className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium">Sex</label>
            <select
              value={rangeForm.sex}
              onChange={(e) => setRangeForm({ ...rangeForm, sex: e.target.value as 'ALL' | 'M' | 'F' })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
            >
              <option value="ALL">All sexes</option>
              <option value="M">Male</option>
              <option value="F">Female</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium">Effective From</label>
            <input
              type="date"
              required
              value={rangeForm.effectiveFrom}
              onChange={(e) => setRangeForm({ ...rangeForm, effectiveFrom: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Age Min (years)</label>
            <input
              type="number"
              step="0.1"
              required
              value={rangeForm.ageMinYears}
              onChange={(e) => setRangeForm({ ...rangeForm, ageMinYears: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Age Max (years)</label>
            <input
              type="number"
              step="0.1"
              required
              value={rangeForm.ageMaxYears}
              onChange={(e) => setRangeForm({ ...rangeForm, ageMaxYears: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Lower Limit</label>
            <input
              type="number"
              step="any"
              value={rangeForm.lowerLimit}
              onChange={(e) => setRangeForm({ ...rangeForm, lowerLimit: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Upper Limit</label>
            <input
              type="number"
              step="any"
              value={rangeForm.upperLimit}
              onChange={(e) => setRangeForm({ ...rangeForm, upperLimit: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Critical Low</label>
            <input
              type="number"
              step="any"
              value={rangeForm.criticalLow}
              onChange={(e) => setRangeForm({ ...rangeForm, criticalLow: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Critical High</label>
            <input
              type="number"
              step="any"
              value={rangeForm.criticalHigh}
              onChange={(e) => setRangeForm({ ...rangeForm, criticalHigh: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRangeModalTest(null)}
              className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 text-xs font-medium text-white"
            >
              Save reference range
            </button>
          </div>
        </form>
      </Modal>

      {/* New Diagnostic Test Modal */}
      <Modal
        open={newTestOpen}
        onClose={() => setNewTestOpen(false)}
        title="Add Configurable Diagnostic Test"
      >
        <form onSubmit={handleCreateTest} className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium">Category *</label>
            <select
              value={testForm.categoryId}
              onChange={(e) => setTestForm({ ...testForm, categoryId: Number(e.target.value) })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium">Test Code *</label>
            <input
              type="text"
              required
              value={testForm.testCode}
              onChange={(e) => setTestForm({ ...testForm, testCode: e.target.value })}
              placeholder="e.g. TOX-AMMONIA"
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Test Name *</label>
            <input
              type="text"
              required
              value={testForm.testName}
              onChange={(e) => setTestForm({ ...testForm, testName: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Unit *</label>
            <input
              type="text"
              required
              value={testForm.unit}
              onChange={(e) => setTestForm({ ...testForm, unit: e.target.value })}
              placeholder="e.g. ug/dL"
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Method</label>
            <input
              type="text"
              value={testForm.method}
              onChange={(e) => setTestForm({ ...testForm, method: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">Toxicity Category</label>
            <select
              value={testForm.toxicityCategory}
              onChange={(e) => setTestForm({ ...testForm, toxicityCategory: e.target.value })}
              className="mt-1 w-full rounded-[4px] border border-[#E6E2DB] bg-white px-3 py-1.5 text-sm"
            >
              <option value="">None</option>
              <option value="liver">Liver</option>
              <option value="kidney">Kidney</option>
              <option value="blood">Blood</option>
              <option value="cardiac">Cardiac</option>
              <option value="neurological">Neurological</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewTestOpen(false)}
              className="rounded-[4px] border border-[#E6E2DB] px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-[4px] bg-[#2A7F7A] px-4 py-1.5 text-xs font-medium text-white"
            >
              Create test
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
