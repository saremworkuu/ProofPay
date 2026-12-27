'use client';

import { ArrowRight, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { StatusBadge } from '@/components/StatusBadge';
import { api, getProjectBudget } from '@/lib/api';
import { formatTokenAmount } from '@/lib/contract';
import { useRefreshKey } from '@/lib/refresh-context';
import { Link } from '@/lib/router';
import {
  Dispute,
  DisputeStatus,
  FeatureState,
  Project,
  SystemSettings,
  UserProfile,
} from '@/lib/types';
import { shortenWallet } from '@/lib/wallet';

const TERMINAL_STATES = new Set<FeatureState>([
  FeatureState.Paid,
  FeatureState.Refunded,
  FeatureState.Reclaimed,
]);

export default function AdminOverviewPage() {
  const refreshKey = useRefreshKey();
  const [reviewers, setReviewers] = useState<UserProfile[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [revList, projList, dispList, cfg] = await Promise.all([
        api.getReviewers(),
        api.getAllProjects(),
        api.getDisputes(),
        api.getSettings(),
      ]);
      setReviewers(revList);
      setProjects(projList);
      setDisputes(dispList);
      setSettings(cfg);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load admin overview.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-52 rounded bg-slate-200" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="h-24 rounded-lg bg-slate-100" />
          <div className="h-24 rounded-lg bg-slate-100" />
          <div className="h-24 rounded-lg bg-slate-100" />
          <div className="h-24 rounded-lg bg-slate-100" />
        </div>
        <div className="h-56 rounded-lg bg-slate-100" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-lg border border-red-200 bg-white p-8 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Could not load overview
        </h1>
        <p className="text-sm text-red-700">{loadError}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  const approvedCount = reviewers.filter((r) => r.reviewerApproved).length;
  const openDisputes = disputes.filter((d) => d.status === DisputeStatus.Open).length;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
          Governance overview
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Monitor platform status, approved reviewers, and read-only escrow activity.
        </p>
      </div>

      {/* KPI summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          href="/admin/controls"
          className="rounded-lg border border-slate-200 bg-white p-5 hover:border-slate-300 transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">New projects</p>
          <p
            className={`mt-2 font-display text-2xl font-bold ${
              settings?.newProjectsPaused ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {settings?.newProjectsPaused ? 'Paused' : 'Open'}
          </p>
          <p className="mt-1 text-xs text-slate-500">Manage switch →</p>
        </Link>

        <Link
          href="/admin/reviewers"
          className="rounded-lg border border-slate-200 bg-white p-5 hover:border-slate-300 transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Approved reviewers</p>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {approvedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">{reviewers.length} registered →</p>
        </Link>

        <Link
          href="/admin/projects"
          className="rounded-lg border border-slate-200 bg-white p-5 hover:border-slate-300 transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Total projects</p>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {projects.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Read-only view →</p>
        </Link>

        <Link
          href="/admin/disputes"
          className="rounded-lg border border-slate-200 bg-white p-5 hover:border-slate-300 transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Open disputes</p>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {openDisputes}
          </p>
          <p className="mt-1 text-xs text-slate-500">Monitor only →</p>
        </Link>
      </div>

      {/* Safeguard notice */}
      <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white px-5 py-4 text-sm text-slate-700">
        <ShieldCheck className="w-5 h-5 text-slate-700 mt-0.5 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-semibold text-slate-900">Escrow safeguard:</span>{' '}
          Admins cannot withdraw, redirect, approve, or refund escrowed funds, and cannot rule on disputes. Existing funded projects continue normally even when new projects are paused.
        </p>
      </div>

      {/* Two-column snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent projects */}
        <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Recent projects</h2>
            <Link
              href="/admin/projects"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              View all
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {projects.length === 0 ? (
              <p className="p-5 text-sm text-slate-500 text-center">No projects yet.</p>
            ) : (
              projects.slice(0, 4).map((project) => {
                const settled = project.features.filter((f) =>
                  TERMINAL_STATES.has(f.state)
                ).length;
                return (
                  <div key={project.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {project.title}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {formatTokenAmount(getProjectBudget(project), project.tokenSymbol)} ·{' '}
                        {settled}/{project.features.length} milestones settled
                      </p>
                    </div>
                    <StatusBadge status={project.state} />
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Approved reviewers */}
        <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Reviewer directory</h2>
            <Link
              href="/admin/reviewers"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Manage
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {reviewers.length === 0 ? (
              <p className="p-5 text-sm text-slate-500 text-center">
                No reviewers registered yet.
              </p>
            ) : (
              reviewers.slice(0, 4).map((rev) => (
                <div key={rev.wallet} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {rev.displayName}
                    </p>
                    <p className="font-mono text-xs text-slate-500 mt-0.5">
                      {shortenWallet(rev.wallet, 5)}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      rev.reviewerApproved ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {rev.reviewerApproved ? 'Approved' : 'Removed'}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
