'use client';

import { ArrowRight, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { StatusBadge } from '@/components/StatusBadge';
import { api, getProjectBudget, getProjectReleased } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatTokenAmount } from '@/lib/contract';
import { Link } from '@/lib/router';
import { Project, ProjectState, SystemSettings, UserRole } from '@/lib/types';

const FILTERS: Array<'All' | ProjectState> = [
  'All',
  ProjectState.Draft,
  ProjectState.Agreed,
  ProjectState.Active,
  ProjectState.Completed,
];

export default function ProjectsPage() {
  const { session, user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'All' | ProjectState>('All');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      api.getProjectsForUser(session.wallet),
      api.getSettings(),
    ]).then(([list, cfg]) => {
      if (!active) return;
      setProjects(list);
      setSettings(cfg);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [session.wallet]);

  const filtered = projects.filter((p) => {
    if (filter !== 'All' && p.state !== filter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      p.summary.toLowerCase().includes(q)
    );
  });

  const canCreate = user?.role === UserRole.Client && !settings?.newProjectsPaused;

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            Projects
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {user
              ? `Showing escrow projects linked to ${user.displayName}.`
              : 'Browse testnet escrow projects.'}
          </p>
        </div>

        {canCreate && (
          <Link
            href="/projects/new"
            className="inline-flex items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            New project
          </Link>
        )}
      </div>

      {settings?.newProjectsPaused && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Creating new projects is paused by an admin
          {settings.pauseReason ? `: ${settings.pauseReason}` : '.'} Existing escrowed projects continue normally.
        </div>
      )}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-slate-200/70">
          {FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                filter === item
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter projects…"
            aria-label="Filter projects"
            className="w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900"
          />
        </div>
      </div>

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
          {[1, 2, 3].map((n) => (
            <div key={n} className="p-6 animate-pulse space-y-2">
              <div className="h-5 w-56 rounded bg-slate-200" />
              <div className="h-4 w-96 max-w-full rounded bg-slate-100" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center space-y-3">
          <p className="text-base font-semibold text-slate-900">
            No matching projects
          </p>
          <p className="text-sm text-slate-600">
            Try clearing your filter or start a new escrow project as a client.
          </p>
          {canCreate && (
            <Link
              href="/projects/new"
              className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Create first project
            </Link>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden">
          {filtered.map((project) => {
            const budget = getProjectBudget(project);
            const released = getProjectReleased(project);
            return (
              <Link
                key={project.id}
                href={`/projects/${project.id}`}
                className="group block p-5 sm:p-6 hover:bg-slate-50 transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h2 className="text-lg font-semibold text-slate-900 group-hover:text-blue-700 transition-colors">
                        {project.title}
                      </h2>
                      <StatusBadge status={project.state} />
                    </div>
                    <p className="mt-1.5 text-sm text-slate-600 max-w-2xl line-clamp-2">
                      {project.summary}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="tabular-nums">
                        {project.features.length} features
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {project.reviewWindowDays}-day review window
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {project.gracePeriodDays}-day grace period
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{project.networkName}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:flex-col sm:items-end gap-2 shrink-0">
                    <div className="sm:text-right">
                      <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                        {formatTokenAmount(budget, project.tokenSymbol)}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {released > 0
                          ? `${formatTokenAmount(released, project.tokenSymbol)} paid`
                          : project.lockedAmount > 0
                          ? 'Locked in escrow'
                          : 'Not yet funded'}
                      </p>
                    </div>
                    <ArrowRight
                      className="w-4 h-4 text-slate-400 group-hover:text-blue-700 group-hover:translate-x-0.5 transition-all"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
