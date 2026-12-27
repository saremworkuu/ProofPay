'use client';

import { ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatTokenAmount } from '@/lib/contract';
import { useRefreshKey } from '@/lib/refresh-context';
import { Link } from '@/lib/router';
import { Dispute, DisputeStatus } from '@/lib/types';

export default function ReviewerPage() {
  const refreshKey = useRefreshKey();
  const { session } = useAuth();
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('all');

  useEffect(() => {
    setLoading(true);
    void api.getDisputes().then((list) => {
      setDisputes(list);
      setLoading(false);
    });
  }, [refreshKey]);

  const filtered = disputes.filter((d) => {
    if (filter === 'open') return d.status === DisputeStatus.Open;
    if (filter === 'resolved') return d.status !== DisputeStatus.Open;
    return true;
  });

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            Reviewer disputes
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Each dispute covers one named automated check. Assigned reviewers decide strictly to pay the developer or refund the client.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-md bg-slate-200/70 self-start">
          {[
            { id: 'all' as const, label: 'All' },
            { id: 'open' as const, label: 'Open' },
            { id: 'resolved' as const, label: 'Resolved' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 animate-pulse space-y-3">
          <div className="h-5 w-64 rounded bg-slate-200" />
          <div className="h-4 w-96 rounded bg-slate-100" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-base font-semibold text-slate-900">
            No disputes in this view
          </p>
          <p className="mt-1 text-sm text-slate-600">
            When a client or developer disputes a single named check, it will appear here.
          </p>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden">
          {filtered.map((dispute) => {
            const assignedToMe =
              session.wallet?.toLowerCase() === dispute.reviewerWallet.toLowerCase();
            return (
              <Link
                key={dispute.id}
                href={`/reviewer/disputes/${dispute.id}`}
                className="group block p-5 sm:p-6 hover:bg-slate-50 transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h2 className="text-lg font-semibold text-slate-900 group-hover:text-blue-700 transition-colors">
                        {dispute.featureTitle}
                      </h2>
                      <StatusBadge status={dispute.status} />
                    </div>
                    <p className="text-sm text-slate-600">
                      {dispute.projectTitle} · Disputed check:{' '}
                      <span className="font-mono text-slate-900">
                        {dispute.checkName}
                      </span>
                    </p>
                    <p className="text-sm text-slate-600 line-clamp-2 max-w-2xl">
                      {dispute.reason}
                    </p>
                    <p className="text-xs text-slate-500 pt-1">
                      Opened by {dispute.openedByName}
                      <span aria-hidden="true"> · </span>
                      {new Date(dispute.createdAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                      {assignedToMe && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="font-medium text-blue-700">Assigned to you</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:flex-col sm:items-end gap-2 shrink-0">
                    <span className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                      {formatTokenAmount(dispute.featurePrice, dispute.tokenSymbol)}
                    </span>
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
