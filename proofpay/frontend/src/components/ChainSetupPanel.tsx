'use client';

import { Check, Coins, Link2, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { CHAIN_ENABLED } from '@/lib/config';
import { Project, ProjectState } from '@/lib/types';

/**
 * On-chain steps between "both sides agreed" and "funded" (real testnet only):
 *   1. client registers the locked agreement on-chain (createProject)
 *   2. developer confirms it on-chain (acceptProject)
 *   3. client funds (handled by the fund page)
 * Renders nothing in mock mode or once the project is past Agreed.
 */
export function ChainSetupPanel({
  project,
  onChanged,
  onReadyToFund,
}: {
  project: Project;
  onChanged: () => void;
  onReadyToFund?: (ready: boolean) => void;
}) {
  const { session } = useAuth();
  const [chainState, setChainState] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const wallet = session.wallet?.toLowerCase() ?? '';
  const isClient = wallet === project.clientWallet.toLowerCase();
  const isDeveloper = wallet === project.developerWallet.toLowerCase();
  const active = CHAIN_ENABLED && project.state === ProjectState.Agreed;

  const refresh = useCallback(async () => {
    if (!active) return;
    setChecking(true);
    try {
      const status = await api.getChainStatus(project);
      setChainState(status.onChainState);
      onReadyToFund?.(status.onChainState === 'Agreed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the contract.');
    } finally {
      setChecking(false);
    }
  }, [active, project, onReadyToFund]);

  useEffect(() => {
    if (!CHAIN_ENABLED) onReadyToFund?.(true);
    void refresh();
  }, [refresh, onReadyToFund]);

  if (!active) return null;

  const run = async (label: string, fn: () => Promise<unknown>) => {
    if (!session.wallet) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(label);
      onChanged();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The transaction did not go through.');
    } finally {
      setBusy(false);
    }
  };

  const registered = Boolean(project.onChainProjectId);
  const confirmed = chainState === 'Agreed';

  const step = (done: boolean, text: string) => (
    <li className="flex items-center gap-2">
      {done ? (
        <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
      ) : (
        <span className="w-4 h-4 rounded-full border border-slate-300 inline-block" aria-hidden="true" />
      )}
      <span className={done ? 'text-slate-500' : 'text-slate-900'}>{text}</span>
    </li>
  );

  return (
    <section className="rounded-lg border border-blue-200 bg-blue-50/50 p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Link2 className="w-4 h-4 text-blue-700" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-slate-900">Put the agreement on the testnet</h2>
        {checking && <Loader2 className="w-4 h-4 animate-spin text-slate-400" aria-label="Checking" />}
      </div>
      <ol className="space-y-1.5 text-sm">
        {step(registered, 'Client registers the locked agreement on-chain')}
        {step(confirmed, 'Developer confirms it on-chain')}
        {step(false, 'Client deposits the full budget')}
      </ol>

      {!registered && isClient && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run('Agreement registered on-chain. The developer can now confirm it.', () =>
              api.registerOnChain(session.wallet!, project.id)
            )
          }
          className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer min-h-[40px]"
        >
          {busy ? 'Confirm in your wallet…' : 'Register agreement on-chain'}
        </button>
      )}
      {!registered && !isClient && (
        <p className="text-sm text-slate-700">Waiting for the client to register the agreement on-chain.</p>
      )}

      {registered && !confirmed && !checking && isDeveloper && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run('Agreement confirmed on-chain. The client can now fund the escrow.', () =>
              api.confirmOnChain(session.wallet!, project.id)
            )
          }
          className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer min-h-[40px]"
        >
          {busy ? 'Confirm in your wallet…' : 'Confirm agreement on-chain'}
        </button>
      )}
      {registered && !confirmed && !checking && !isDeveloper && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-slate-700">
          <span>Waiting for the developer to confirm on-chain.</span>
          <button
            type="button"
            onClick={() => void refresh()}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Check again
          </button>
        </div>
      )}

      {isClient && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run('1,000 test tokens added to your wallet.', () => api.mintTestTokens(session.wallet!))}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          <Coins className="w-3.5 h-3.5" aria-hidden="true" />
          Get test tokens (no real value)
        </button>
      )}

      {notice && <p className="text-sm text-emerald-800">{notice}</p>}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
