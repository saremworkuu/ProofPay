'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { RecordSummary } from '@/components/RecordSummary';
import { api, DEMO_WALLETS } from '@/lib/api';
import { useRefreshKey } from '@/lib/refresh-context';
import { Link } from '@/lib/router';
import { WalletRecordSummary } from '@/lib/types';

export default function WalletRecordPage() {
  const params = useParams<{ wallet: string }>();
  const wallet = decodeURIComponent(String(params?.wallet ?? ''));
  const refreshKey = useRefreshKey();
  const [record, setRecord] = useState<WalletRecordSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    void api.getPublicRecord(wallet).then((res) => {
      setRecord(res);
      setLoading(false);
    });
  }, [wallet, refreshKey]);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-slate-500">Public delivery and payment record</span>
        <div className="flex items-center gap-4">
          <Link
            href={`/records/${DEMO_WALLETS.developer}`}
            className={`hover:text-slate-900 ${
              wallet.toLowerCase() === DEMO_WALLETS.developer.toLowerCase()
                ? 'font-semibold text-blue-700'
                : 'text-slate-600'
            }`}
          >
            Daniel Ortiz (Dev)
          </Link>
          <Link
            href={`/records/${DEMO_WALLETS.client}`}
            className={`hover:text-slate-900 ${
              wallet.toLowerCase() === DEMO_WALLETS.client.toLowerCase()
                ? 'font-semibold text-blue-700'
                : 'text-slate-600'
            }`}
          >
            Maya Lin (Client)
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4 animate-pulse">
          <div className="h-12 w-64 rounded bg-slate-200" />
          <div className="h-28 w-full rounded bg-slate-100" />
        </div>
      ) : !record ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center space-y-3">
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Wallet record not found
          </h1>
          <p className="text-sm text-slate-600">
            Pass a valid testnet Ethereum wallet address in the URL to inspect its public settlement history.
          </p>
        </div>
      ) : (
        <RecordSummary record={record} />
      )}
    </div>
  );
}
