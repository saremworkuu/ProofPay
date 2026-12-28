'use client';

import { ArrowRight, Coins, FolderKanban, Lock, Plus, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { StatusBadge } from '@/components/StatusBadge';
import { CountUp } from '@/components/ui/CountUp';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { api, getOpenLockedAmount, getProjectBudget, getProjectReleased } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatTokenAmount } from '@/lib/contract';
import { Link } from '@/lib/router';
import { FeatureState, Project, ProjectState, SystemSettings, UserRole } from '@/lib/types';

const SETTLED = [FeatureState.Paid, FeatureState.Refunded, FeatureState.Reclaimed, FeatureState.Cancelled];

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

  const matchesQuery = (p: Project) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return p.title.toLowerCase().includes(q) || p.summary.toLowerCase().includes(q);
  };
  const filtered = projects.filter((p) => (filter === 'All' || p.state === filter) && matchesQuery(p));
  const countFor = (item: 'All' | ProjectState) =>
    projects.filter((p) => (item === 'All' || p.state === item) && matchesQuery(p)).length;

  const canCreate = user?.role === UserRole.Client && !settings?.newProjectsPaused;
  const symbol = projects[0]?.tokenSymbol ?? 'tUSDC';
  const totalLocked = projects.reduce(
    (sum, p) => sum + (p.lockedAmount > 0 ? getOpenLockedAmount(p) : 0),
    0
  );
  const totalPaid = projects.reduce((sum, p) => sum + getProjectReleased(p), 0);
  const activeCount = projects.filter((p) => p.state === ProjectState.Active || p.state === ProjectState.Funded).length;

  const stats = [
    { label: 'Projects', value: projects.length, sub: `${activeCount} in progress`, icon: FolderKanban, money: false },
    { label: 'Locked in escrow', value: totalLocked, sub: 'Held by the contract', icon: Lock, money: true },
    { label: 'Paid out', value: totalPaid, sub: 'Released after checks passed', icon: Coins, money: true },
  ];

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
            className="group inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-slate-800 hover:shadow-md active:scale-[0.97] whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <Plus className="w-4 h-4 transition-transform duration-300 group-hover:rotate-90" aria-hidden="true" />
            New project
          </Link>
        )}
      </div>

      {settings?.newProjectsPaused && (
        <div className="animate-enter rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Creating new projects is paused by an admin
          {settings.pauseReason ? `: ${settings.pauseReason}` : '.'} Existing escrowed projects continue normally.
        </div>
      )}

      {/* Summary tiles */}
      {!loading && projects.length > 0 && (
        <dl className="stagger grid grid-cols-1 sm:grid-cols-3 gap-3">
          {stats.map(({ label, value, sub, icon: Icon, money }) => (
            <div
              key={label}
              className="card-lift rounded-xl border border-slate-200 bg-white p-4 flex items-start gap-3"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-700">
                <Icon className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-slate-500">{label}</dt>
                <dd className="mt-0.5 font-mono text-lg font-semibold text-slate-900">
                  <CountUp
                    value={value}
                    format={(n) => (money ? formatTokenAmount(Math.round(n * 100) / 100, symbol) : Math.round(n).toString())}
                  />
                </dd>
                <dd className="text-xs text-slate-500">{sub}</dd>
              </div>
            </div>
          ))}
        </dl>
      )}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/60" role="tablist" aria-label="Filter by state">
          {FILTERS.map((item) => {
            const n = countFor(item);
            const on = filter === item;
            return (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setFilter(item)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  on ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                }`}
              >
                {item}
                <span
                  className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                    on ? 'bg-slate-900 text-white' : 'bg-slate-300/70 text-slate-700'
                  }`}
                >
                  {n}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter projects…"
            aria-label="Filter projects"
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-9 py-2 text-sm text-slate-900 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear filter"
              className="animate-pop absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
              <div className="skeleton h-5 w-56" />
              <div className="skeleton h-4 w-96 max-w-full" />
              <div className="skeleton h-1.5 w-full" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="animate-enter rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center space-y-3">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-slate-100 text-slate-500 animate-float">
            <FolderKanban className="w-5 h-5" aria-hidden="true" />
          </span>
          <p className="text-base font-semibold text-slate-900">
            No matching projects
          </p>
          <p className="text-sm text-slate-600">
            Try clearing your filter or start a new escrow project as a client.
          </p>
          {canCreate && (
            <Link
              href="/projects/new"
              className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Create first project
            </Link>
          )}
        </div>
      ) : (
        <div className="stagger space-y-3" key={`${filter}-${query}`}>
          {filtered.map((project) => {
            const budget = getProjectBudget(project);
            const released = getProjectReleased(project);
            const settled = project.features.filter((f) => SETTLED.includes(f.state)).length;
            return (
              <Link
                key={project.id}
                href={`/projects/${project.id}`}
                className="card-lift group block rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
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
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-slate-500 group-hover:bg-blue-700 group-hover:text-white transition-colors">
                      <ArrowRight
                        className="w-4 h-4 group-hover:translate-x-0.5 transition-transform"
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex items-center gap-3">
                  <ProgressBar
                    value={released}
                    max={budget}
                    label={`${released} of ${budget} paid`}
                    className="flex-1"
                  />
                  <span className="text-[11px] font-medium text-slate-500 tabular-nums whitespace-nowrap">
                    {settled}/{project.features.length} settled
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
