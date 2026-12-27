'use client';

import { Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { StatusBadge } from '@/components/StatusBadge';
import { api, getProjectBudget } from '@/lib/api';
import { formatTokenAmount } from '@/lib/contract';
import { useRefreshKey } from '@/lib/refresh-context';
import { FeatureState, Project, ProjectState } from '@/lib/types';
import { shortenWallet } from '@/lib/wallet';

const STATE_FILTERS: Array<'All' | ProjectState> = [
  'All',
  ProjectState.Draft,
  ProjectState.Agreed,
  ProjectState.Funded,
  ProjectState.Active,
  ProjectState.Completed,
  ProjectState.Cancelled,
];

const TERMINAL_STATES = new Set<FeatureState>([
  FeatureState.Paid,
  FeatureState.Refunded,
  FeatureState.Reclaimed,
]);

export default function AdminProjectsPage() {
  const refreshKey = useRefreshKey();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'All' | ProjectState>('All');

  const load = useCallback(async () => {
    setLoading(true);
    const list = await api.getAllProjects();
    setProjects(list);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const filtered = projects.filter((project) => {
    if (stateFilter !== 'All' && project.state !== stateFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      project.title.toLowerCase().includes(q) ||
      project.id.toLowerCase().includes(q) ||
      project.reviewerWallet.toLowerCase().includes(q)
    );
  });

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-52 rounded bg-slate-200" />
        <div className="h-64 rounded-lg bg-slate-100" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
          Projects oversight
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Read-only view of all escrow agreements. Admins cannot edit terms, cancel agreements, or move locked funds.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by project title, ID, or reviewer wallet…"
            aria-label="Search projects"
            className="w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900"
          />
        </div>
        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value as 'All' | ProjectState)}
          aria-label="Filter projects by state"
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 sm:w-44"
        >
          {STATE_FILTERS.map((state) => (
            <option key={state} value={state}>
              {state === 'All' ? 'All states' : state}
            </option>
          ))}
        </select>
      </div>

      {/* Read-only table */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
        {filtered.length === 0 ? (
          <p className="p-8 text-sm text-slate-600 text-center">
            No projects match your current filter.
          </p>
        ) : (
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Project</th>
                <th className="py-3 px-4">State</th>
                <th className="py-3 px-4">Budget</th>
                <th className="py-3 px-4">Milestones</th>
                <th className="py-3 px-4">Reviewer</th>
                <th className="py-3 px-4">Network</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((project) => {
                const settled = project.features.filter((f) =>
                  TERMINAL_STATES.has(f.state)
                ).length;
                return (
                  <tr key={project.id} className="hover:bg-slate-50/60">
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-900">{project.title}</p>
                      <p className="font-mono text-xs text-slate-500 mt-0.5">
                        {project.id}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={project.state} />
                    </td>
                    <td className="py-3.5 px-4 tabular-nums text-slate-900">
                      {formatTokenAmount(getProjectBudget(project), project.tokenSymbol)}
                    </td>
                    <td className="py-3.5 px-4 tabular-nums text-slate-600">
                      {settled} / {project.features.length} settled
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-600">
                      {shortenWallet(project.reviewerWallet, 4)}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {project.networkName}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
