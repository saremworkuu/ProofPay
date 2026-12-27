'use client';

import { useEffect, useState } from 'react';
import { EditableFeatureDraft, FeatureEditor } from '@/components/FeatureEditor';
import { api, DEFAULT_REVIEW_WINDOW_DAYS, DEMO_WALLETS } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Link, useRouter } from '@/lib/router';
import { SystemSettings, UserProfile, UserRole } from '@/lib/types';

function plusDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

export default function NewProjectPage() {
  const { session, user } = useAuth();
  const { navigate } = useRouter();
  const [reviewers, setReviewers] = useState<UserProfile[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);

  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [repoUrl, setRepoUrl] = useState('https://github.com/northwind-goods/');
  const [developerWallet, setDeveloperWallet] = useState<string>(DEMO_WALLETS.developer);
  const [reviewerWallet, setReviewerWallet] = useState<string>(DEMO_WALLETS.reviewer);
  const [reviewWindowDays, setReviewWindowDays] = useState(DEFAULT_REVIEW_WINDOW_DAYS);
  const [targetBudget, setTargetBudget] = useState(450);
  const [features, setFeatures] = useState<EditableFeatureDraft[]>([
    {
      id: 'feat-new-1',
      title: 'Storefront search bar',
      description: 'Allow shoppers to search products by keyword and see live matching counts.',
      price: 450,
      deadline: plusDays(10),
      checks: [
        {
          id: 'check-search-matches',
          name: 'search-matches-keyword',
          description: 'Typing a product keyword filters the visible list accurately.',
          command: 'npm test -- search.spec.ts -t "matches keyword"',
        },
      ],
    },
  ]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    void Promise.all([api.getApprovedReviewers(), api.getSettings()])
      .then(([list, cfg]) => {
        if (!active) return;
        setReviewers(list);
        setSettings(cfg);
        if (list.length > 0) setReviewerWallet(list[0].wallet);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load project defaults.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10 space-y-6 animate-pulse">
        <div className="h-9 w-72 rounded bg-slate-200" />
        <div className="h-48 w-full rounded bg-slate-100" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Could not open project form
        </h1>
        <p className="text-sm text-red-700">{loadError}</p>
        <Link
          href="/projects"
          className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
        >
          Back to projects
        </Link>
      </div>
    );
  }

  if (settings?.newProjectsPaused) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-16 space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          New projects are paused
        </h1>
        <p className="text-sm text-slate-600">
          {settings.pauseReason ||
            'An admin temporarily paused new project creation. Existing escrowed projects continue unaffected.'}
        </p>
        <Link
          href="/projects"
          className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
        >
          Back to projects
        </Link>
      </div>
    );
  }

  if (!session.wallet || user?.role !== UserRole.Client) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-16 space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Client account required
        </h1>
        <p className="text-sm text-slate-600">
          Only clients can draft new escrow projects. Switch to the Client (Maya) preview account above or sign in with a client wallet.
        </p>
        <Link
          href="/projects"
          className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
        >
          Back to projects
        </Link>
      </div>
    );
  }

  const featureTotal = features.reduce((sum, f) => sum + (Number(f.price) || 0), 0);
  const budgetDiff = featureTotal - (Number(targetBudget) || 0);
  const budgetMatches = featureTotal > 0 && Math.abs(budgetDiff) < 0.001;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!budgetMatches) {
      setError(
        `Feature prices (${featureTotal} tUSDC) must add up to the project budget (${targetBudget} tUSDC).`
      );
      return;
    }
    setSubmitting(true);
    try {
      const created = await api.createProject(session.wallet!, {
        title,
        summary,
        repoUrl,
        developerWallet,
        reviewerWallet,
        reviewWindowDays,
        budget: Number(targetBudget),
        features: features.map((f) => ({
          title: f.title,
          description: f.description,
          price: Number(f.price),
          deadline: new Date(f.deadline).toISOString(),
          checks: f.checks,
        })),
      });
      navigate(`/projects/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10 space-y-8">
      <div>
        <Link href="/projects" className="text-sm text-slate-600 hover:text-slate-900">
          ← Projects
        </Link>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900">
          Create a new escrow project
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Define features, prices, deadlines, named automated checks, and an approved reviewer. Both sides must accept before terms lock and escrow funding opens.
        </p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-8">
        <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <h2 className="text-lg font-semibold text-slate-900">Project details</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="proj-title" className="block text-sm font-medium text-slate-800 mb-1.5">
                Project title
              </label>
              <input
                id="proj-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Checkout Upgrade Sprint"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="proj-summary" className="block text-sm font-medium text-slate-800 mb-1.5">
                Summary
              </label>
              <textarea
                id="proj-summary"
                rows={3}
                required
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Short overview of what the developer is building."
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="proj-repo" className="block text-sm font-medium text-slate-800 mb-1.5">
                Repository URL
              </label>
              <input
                id="proj-repo"
                type="url"
                required
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="proj-dev" className="block text-sm font-medium text-slate-800 mb-1.5">
                Developer wallet
              </label>
              <input
                id="proj-dev"
                type="text"
                required
                value={developerWallet}
                onChange={(e) => setDeveloperWallet(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="proj-reviewer" className="block text-sm font-medium text-slate-800 mb-1.5">
                Approved reviewer
              </label>
              <select
                id="proj-reviewer"
                value={reviewerWallet}
                onChange={(e) => setReviewerWallet(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {reviewers.map((r) => (
                  <option key={r.wallet} value={r.wallet}>
                    {r.displayName} — {r.reviewerSpecialty}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="proj-window" className="block text-sm font-medium text-slate-800 mb-1.5">
                Review window (days)
              </label>
              <input
                id="proj-window"
                type="number"
                min={1}
                max={30}
                required
                value={reviewWindowDays}
                onChange={(e) => setReviewWindowDays(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
              />
              <p className="mt-1 text-xs text-slate-500">
                Default is 5 days. Grace period after each deadline is fixed at 3 days.
              </p>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="proj-budget" className="block text-sm font-medium text-slate-800 mb-1.5">
                Total project budget (tUSDC)
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  id="proj-budget"
                  type="number"
                  min={1}
                  step="1"
                  required
                  value={targetBudget}
                  onChange={(e) => setTargetBudget(Number(e.target.value))}
                  className="w-48 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
                />
                {!budgetMatches && featureTotal > 0 && (
                  <button
                    type="button"
                    onClick={() => setTargetBudget(featureTotal)}
                    className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    Match feature sum ({featureTotal.toLocaleString('en-US')} tUSDC)
                  </button>
                )}
              </div>
              <p
                className={`mt-1.5 text-xs font-medium tabular-nums ${
                  budgetMatches ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {budgetMatches
                  ? `Budget matched: ${featureTotal.toLocaleString('en-US')} of ${targetBudget.toLocaleString('en-US')} tUSDC assigned.`
                  : budgetDiff < 0
                  ? `Unassigned budget: ${Math.abs(budgetDiff).toLocaleString('en-US')} tUSDC remaining to allocate across features.`
                  : `Over budget by ${budgetDiff.toLocaleString('en-US')} tUSDC. Lower feature prices or raise the total budget.`}
              </p>
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">
            Features and automated checks
          </h2>
          <FeatureEditor features={features} onChange={setFeatures} />
        </section>

        {error && (
          <p className="text-sm text-red-700" role="alert">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <Link
            href="/projects"
            className="rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px] inline-flex items-center"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting || !budgetMatches}
            className="rounded-md bg-slate-900 px-6 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
          >
            {submitting ? 'Saving draft…' : 'Create project draft'}
          </button>
        </div>
      </form>
    </div>
  );
}
