'use client';

import { Check, ExternalLink, Scale } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ReviewerDeadline } from '@/components/ReviewerDeadline';
import { StatusBadge } from '@/components/StatusBadge';
import { TestReport } from '@/components/TestReport';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatTokenAmount, shortenTxHash } from '@/lib/contract';
import { useRefreshKey } from '@/lib/refresh-context';
import { Link } from '@/lib/router';
import { Dispute, DisputeStatus, Feature } from '@/lib/types';
import { shortenWallet } from '@/lib/wallet';

export default function DisputeDetailPage() {
  const params = useParams<{ disputeId: string }>();
  const disputeId = decodeURIComponent(String(params?.disputeId ?? ''));
  const refreshKey = useRefreshKey();
  const { session } = useAuth();
  const [dispute, setDispute] = useState<Dispute | null>(null);
  const [feature, setFeature] = useState<Feature | null>(null);
  const [parties, setParties] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const d = await api.getDisputeById(disputeId);
    setDispute(d);
    if (d) {
      const proj = await api.getProjectById(d.projectId);
      setFeature(proj?.features.find((f) => f.id === d.featureId) ?? null);
      setParties(proj ? [proj.clientWallet.toLowerCase(), proj.developerWallet.toLowerCase()] : []);
    }
    setLoading(false);
  }, [disputeId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10 animate-pulse space-y-4">
        <div className="h-8 w-72 rounded bg-slate-200" />
        <div className="h-44 w-full rounded bg-slate-100" />
      </div>
    );
  }

  if (!dispute) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Dispute not found
        </h1>
        <Link href="/reviewer" className="text-sm font-medium text-blue-700 hover:underline">
          Back to reviewer queue
        </Link>
      </div>
    );
  }

  const isAssignedReviewer =
    session.wallet?.toLowerCase() === dispute.reviewerWallet.toLowerCase();
  const canResolve = isAssignedReviewer && dispute.status === DisputeStatus.Open;

  const handleResolve = async (decision: 'pay_developer' | 'refund_client') => {
    if (!session.wallet) return;
    setError(null);
    if (note.trim().length < 15) {
      setError('Write a brief ruling note (at least 15 characters) explaining the decision.');
      return;
    }
    setBusy(true);
    try {
      await api.resolveDispute(session.wallet, dispute.id, decision, note);
      await load();
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resolve dispute.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10 space-y-8">
      <div className="space-y-3">
        <Link href="/reviewer" className="text-sm text-slate-600 hover:text-slate-900">
          ← Reviewer disputes
        </Link>
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
                {dispute.featureTitle}
              </h1>
              <StatusBadge status={dispute.status} />
            </div>
            <p className="text-sm text-slate-600">
              <Link
                href={`/projects/${dispute.projectId}/features/${dispute.featureId}`}
                className="text-blue-700 hover:underline"
              >
                {dispute.projectTitle}
              </Link>
              <span aria-hidden="true"> · </span>
              Disputed check:{' '}
              <span className="font-mono font-medium text-slate-900">
                {dispute.checkName}
              </span>
            </p>
          </div>
          <div className="sm:text-right shrink-0">
            <p className="text-xs font-medium text-slate-500">Escrowed amount</p>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatTokenAmount(dispute.featurePrice, dispute.tokenSymbol)}
            </p>
          </div>
        </div>
      </div>

      {/* Statements */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Claim opened by {dispute.openedByName}
          </h2>
          <p className="text-sm leading-relaxed text-slate-700">{dispute.reason}</p>
          {dispute.evidenceUrl && (
            <a
              href={dispute.evidenceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline pt-1"
            >
              View linked evidence
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Counterparty response
          </h2>
          <p className="text-sm leading-relaxed text-slate-700">
            {dispute.developerResponse ??
              'No written response submitted yet. Review the automated check logs below.'}
          </p>
          <p className="text-xs text-slate-500 pt-1">
            Assigned reviewer:{' '}
            <span className="font-mono">{shortenWallet(dispute.reviewerWallet, 6)}</span>
          </p>
        </div>
      </section>

      {/* FR-7.7: the reviewer's 7-day deadline and the fallback rule */}
      <ReviewerDeadline
        dispute={dispute}
        feature={feature}
        canApply={parties.includes(session.wallet?.toLowerCase() ?? '')}
        onApplied={() => void load()}
      />

      {/* Resolution summary or reviewer ruling form */}
      {dispute.status !== DisputeStatus.Open ? (
        <section className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-5 space-y-2">
          <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>{dispute.status}</span>
          </div>
          {dispute.resolutionNote && (
            <p className="text-sm text-emerald-900">{dispute.resolutionNote}</p>
          )}
          <p className="text-xs text-emerald-800">
            {dispute.resolvedAt && new Date(dispute.resolvedAt).toLocaleString('en-US')}
            {dispute.resolutionTxHash && (
              <>
                {' · '}
                <span className="font-mono">
                  Tx {shortenTxHash(dispute.resolutionTxHash)}
                </span>
              </>
            )}
          </p>
        </section>
      ) : canResolve ? (
        <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <Scale className="w-5 h-5 text-slate-700 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Record your ruling
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                This ruling settles {formatTokenAmount(dispute.featurePrice, dispute.tokenSymbol)} immediately on testnet and cannot be reversed.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="ruling-note" className="block text-sm font-medium text-slate-800 mb-1.5">
              Ruling explanation (public on both records)
            </label>
            <textarea
              id="ruling-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Explain why the disputed check was satisfied or failed."
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>

          {error && (
            <p className="text-sm text-red-700" role="alert">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResolve('pay_developer')}
              className="rounded-md bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
            >
              Pay developer ({formatTokenAmount(dispute.featurePrice, dispute.tokenSymbol)})
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResolve('refund_client')}
              className="rounded-md bg-amber-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
            >
              Refund client ({formatTokenAmount(dispute.featurePrice, dispute.tokenSymbol)})
            </button>
          </div>
        </section>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-slate-100 px-5 py-4 text-sm text-slate-700">
          Only the assigned reviewer ({shortenWallet(dispute.reviewerWallet, 6)}) can resolve this dispute. Switch to Reviewer (Elena) in the toolbar above to record a ruling.
        </div>
      )}

      {/* Linked Automated Test Report */}
      {feature?.latestReport && <TestReport report={feature.latestReport} />}
    </div>
  );
}
