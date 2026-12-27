'use client';

import { useCallback, useEffect, useState } from 'react';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api';
import { formatTokenAmount } from '@/lib/contract';
import { useRefreshKey } from '@/lib/refresh-context';
import { Dispute, DisputeStatus } from '@/lib/types';
import { shortenWallet } from '@/lib/wallet';

export default function AdminDisputesPage() {
  const refreshKey = useRefreshKey();
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('all');

  const load = useCallback(async () => {
    setLoading(true);
    const list = await api.getDisputes();
    setDisputes(list);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const filtered = disputes.filter((d) => {
    if (filter === 'open') return d.status === DisputeStatus.Open;
    if (filter === 'resolved') return d.status !== DisputeStatus.Open;
    return true;
  });

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-52 rounded bg-slate-200" />
        <div className="h-56 rounded-lg bg-slate-100" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            Disputes oversight
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Read-only monitoring. Only the assigned approved reviewer can issue a ruling to pay the developer or refund the client.
          </p>
        </div>

        <div className="inline-flex rounded-md border border-slate-200 bg-white p-1 self-start">
          {(['all', 'open', 'resolved'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                filter === tab
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white overflow-hidden">
        {filtered.length === 0 ? (
          <p className="p-8 text-sm text-slate-600 text-center">
            No disputes match this view.
          </p>
        ) : (
          filtered.map((dispute) => (
            <div key={dispute.id} className="p-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {dispute.projectTitle} · {dispute.featureTitle}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Disputed check:{' '}
                    <span className="font-mono text-slate-800">{dispute.checkName}</span>
                  </p>
                </div>
                <StatusBadge status={dispute.status} />
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-500">
                <span className="tabular-nums font-medium text-slate-700">
                  {formatTokenAmount(dispute.featurePrice, dispute.tokenSymbol)}
                </span>
                <span>
                  Assigned reviewer:{' '}
                  <span className="font-mono text-slate-700">
                    {shortenWallet(dispute.reviewerWallet, 5)}
                  </span>
                </span>
                <span suppressHydrationWarning>
                  Opened {new Date(dispute.createdAt).toLocaleDateString('en-US')}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
