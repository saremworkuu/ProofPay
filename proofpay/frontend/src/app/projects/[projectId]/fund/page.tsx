'use client';

import { Lock, ShieldCheck } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ChainSetupPanel } from '@/components/ChainSetupPanel';
import { StatusBadge } from '@/components/StatusBadge';
import { api, getProjectBudget } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { CHAIN_ENABLED, IS_BACKEND } from '@/lib/config';
import {
  encodeEscrowCall,
  formatTokenAmount,
  shortenTxHash,
} from '@/lib/contract';
import { useRefreshKey } from '@/lib/refresh-context';
import { Link, useRouter } from '@/lib/router';
import { Project, ProjectState } from '@/lib/types';
import { shortenWallet } from '@/lib/wallet';

export default function FundProjectPage() {
  const params = useParams<{ projectId: string }>();
  const projectId = decodeURIComponent(String(params?.projectId ?? ''));
  const refreshKey = useRefreshKey();
  const { session } = useAuth();
  const { navigate } = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  // Real testnet: deposit only after the agreement is registered and confirmed on-chain.
  const [chainReady, setChainReady] = useState(!CHAIN_ENABLED);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setLoading((wasLoading) => wasLoading || reloadKey === 0);
    void api.getProjectById(projectId).then((p) => {
      setProject(p);
      setLoading(false);
    });
  }, [projectId, refreshKey, reloadKey]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-12 animate-pulse space-y-4">
        <div className="h-8 w-64 rounded bg-slate-200" />
        <div className="h-40 w-full rounded bg-slate-100" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Project not found
        </h1>
        <Link href="/projects" className="text-sm font-medium text-blue-700 hover:underline">
          Back to projects
        </Link>
      </div>
    );
  }

  const isClient =
    session.wallet?.toLowerCase() === project.clientWallet.toLowerCase();
  const totalBudget = getProjectBudget(project);
  const calldataPreview = encodeEscrowCall('fundProject', [1]);

  const handleDeposit = async () => {
    if (!session.wallet) return;
    setError(null);
    setSubmitting(true);
    try {
      const updated = await api.fundProject(session.wallet, project.id);
      setProject(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to deposit budget.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-10 space-y-8">
      <div>
        <Link
          href={`/projects/${project.id}`}
          className="text-sm text-slate-600 hover:text-slate-900"
        >
          ← {project.title}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            Deposit full project budget
          </h1>
          <StatusBadge status={project.state} />
        </div>
        <p className="mt-2 text-sm text-slate-600">
          Testnet only — deposits {formatTokenAmount(totalBudget, project.tokenSymbol)} into the ProofPay escrow contract so features release one at a time.
        </p>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <h2 className="text-sm font-semibold text-slate-900">
            Budget breakdown ({project.features.length} locked features)
          </h2>
        </div>
        <ul className="divide-y divide-slate-200 text-sm">
          {project.features.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-4 px-5 py-3">
              <div>
                <p className="font-medium text-slate-900">
                  {f.order}. {f.title}
                </p>
                <p className="text-xs text-slate-500">
                  Due {new Date(f.deadline).toLocaleDateString('en-US')}
                </p>
              </div>
              <span className="font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                {formatTokenAmount(f.price, project.tokenSymbol)}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between px-5 py-4 border-t border-slate-200 bg-slate-50">
          <span className="text-sm font-semibold text-slate-900">
            Total deposit required
          </span>
          <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
            {formatTokenAmount(totalBudget, project.tokenSymbol)}
          </span>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-3 text-sm">
        <div className="flex items-start gap-2.5 text-slate-700">
          <Lock className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            Escrow contract:{' '}
            <span className="font-mono text-xs text-slate-900">
              {shortenWallet(project.contractAddress, 8)}
            </span>{' '}
            ({project.networkName})
          </p>
        </div>
        <div className="flex items-start gap-2.5 text-slate-700">
          <ShieldCheck className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            Admins cannot withdraw or redirect deposited funds. Payment leaves the contract only by passing feature approval, review-window expiry, reviewer dispute ruling, or client reclaim after the 3-day grace period.
          </p>
        </div>
        <p className="text-xs text-slate-500 font-mono truncate">
          Encoded calldata preview: {calldataPreview.slice(0, 42)}…
        </p>
      </section>

      {project.state === ProjectState.Funded || project.state === ProjectState.Active ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-5 space-y-3">
          <p className="text-sm font-semibold text-emerald-900">
            Escrow funded successfully
          </p>
          <p className="text-sm text-emerald-800">
            {formatTokenAmount(project.lockedAmount, project.tokenSymbol)} is locked in the testnet contract.
            {project.fundingTxHash && (
              <>
                {' '}
                Transaction: <span className="font-mono">{shortenTxHash(project.fundingTxHash)}</span>
              </>
            )}
          </p>
          <button
            type="button"
            onClick={() => navigate(`/projects/${project.id}`)}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
          >
            Back to project dashboard
          </button>
        </div>
      ) : project.state !== ProjectState.Agreed ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          Both the client and developer must accept the project agreement before funding can proceed.
        </div>
      ) : !isClient ? (
        <div className="rounded-lg border border-slate-200 bg-slate-100 p-5 text-sm text-slate-700">
          {CHAIN_ENABLED ? (
            <ChainSetupPanel project={project} onChanged={() => setReloadKey((k) => k + 1)} />
          ) : null}
          <p className={CHAIN_ENABLED ? 'mt-4' : ''}>
            Only the client wallet ({shortenWallet(project.clientWallet, 4)}) can deposit the project budget.
            {IS_BACKEND ? '' : ' Switch to Client (Maya) in the toolbar above to test funding.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <ChainSetupPanel
            project={project}
            onChanged={() => setReloadKey((k) => k + 1)}
            onReadyToFund={setChainReady}
          />
          <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-1 h-4 w-4 accent-blue-700"
            />
            <span>
              I understand this locks {formatTokenAmount(totalBudget, project.tokenSymbol)} in testnet escrow against the locked features and named automated checks.
            </span>
          </label>

          {error && (
            <p className="text-sm text-red-700" role="alert">
              {error}
            </p>
          )}

          <button
            type="button"
            disabled={!confirmed || submitting || !chainReady}
            onClick={() => void handleDeposit()}
            className="w-full sm:w-auto rounded-md bg-blue-700 px-6 py-3 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
          >
            {submitting
              ? CHAIN_ENABLED
                ? 'Confirm the approval and deposit in your wallet…'
                : 'Depositing to testnet escrow…'
              : `Deposit ${formatTokenAmount(totalBudget, project.tokenSymbol)}`}
          </button>
        </div>
      )}
    </div>
  );
}
