'use client';

import { Handshake } from 'lucide-react';
import { useState } from 'react';
import { api, getOpenLockedAmount } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatTokenAmount } from '@/lib/contract';
import { Project, ProjectState } from '@/lib/types';

/**
 * Mutual early cancel (SRS FR-6.3). Either side offers a split of the money that
 * is still locked; the other side accepts it (or counters with a new offer).
 * On acceptance the contract pays both amounts and the project ends. Features
 * that were already paid are not affected.
 */
export function MutualCancelPanel({ project, onChanged }: { project: Project; onChanged: () => void }) {
  const { session } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const wallet = session.wallet?.toLowerCase() ?? '';
  const side: 'client' | 'developer' | null =
    wallet === project.clientWallet.toLowerCase()
      ? 'client'
      : wallet === project.developerWallet.toLowerCase()
        ? 'developer'
        : null;
  const other = side === 'client' ? 'developer' : 'client';
  const symbol = project.tokenSymbol;
  const fmt = (n: number) => formatTokenAmount(n, symbol);
  const offer = project.cancelProposal ?? null;
  const funded = project.state === ProjectState.Funded || project.state === ProjectState.Active;

  // Ended by agreement: show the outcome to everyone who can see the project.
  if (project.state === ProjectState.Cancelled && offer?.acceptedAt) {
    return (
      <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-1">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Handshake className="w-4 h-4 text-slate-500" aria-hidden="true" />
          Ended early by agreement
        </h2>
        <p className="text-sm text-slate-600">
          The developer received {fmt(offer.developerAmount)} and the client got back{' '}
          {fmt(offer.lockedAmount - offer.developerAmount)} of the {fmt(offer.lockedAmount)} that was still locked.
          Features paid before that are unchanged.
        </p>
        {notice && <p className="text-sm text-emerald-800">{notice}</p>}
      </section>
    );
  }
  if (!funded || !side) return null;

  const locked = getOpenLockedAmount(project);
  if (locked <= 0) return null;

  const stale = Boolean(offer && offer.lockedAmount !== locked);
  const mine = offer?.proposedBy === side;
  const parsed = Number(amount);
  const amountValid = amount.trim() !== '' && Number.isFinite(parsed) && parsed >= 0 && parsed <= locked;

  const run = async (label: string, fn: () => Promise<unknown>) => {
    if (!session.wallet) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(label);
      setFormOpen(false);
      setConfirming(false);
      setAmount('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not go through.');
    } finally {
      setBusy(false);
    }
  };

  const splitText = (developerAmount: number, total: number) =>
    `the developer gets ${fmt(developerAmount)} and the client gets back ${fmt(total - developerAmount)}`;

  const form = (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!amountValid) return;
        void run('Offer sent. The other side can now accept it.', () =>
          api.proposeMutualCancel(session.wallet!, project.id, parsed)
        );
      }}
    >
      <div className="max-w-xs">
        <label htmlFor="cancel-dev-amount" className="block text-sm font-medium text-slate-900">
          Developer receives
        </label>
        <div className="mt-1 flex items-center gap-2">
          <input
            id="cancel-dev-amount"
            type="number"
            inputMode="decimal"
            min={0}
            max={locked}
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
            aria-describedby="cancel-split-help"
          />
          <span className="text-sm text-slate-500">{symbol}</span>
        </div>
        <p id="cancel-split-help" className="mt-1 text-xs text-slate-500">
          {amountValid
            ? `The client gets back ${fmt(locked - parsed)}.`
            : `Enter an amount from 0 to ${fmt(locked)}.`}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy || !amountValid}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
        >
          {busy ? 'Sending…' : 'Offer this split'}
        </button>
        <button
          type="button"
          onClick={() => setFormOpen(false)}
          className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Cancel
        </button>
      </div>
    </form>
  );

  return (
    <section aria-labelledby="mutual-cancel" className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
      <div className="space-y-1">
        <h2 id="mutual-cancel" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Handshake className="w-4 h-4 text-slate-500" aria-hidden="true" />
          End the project early by agreement
        </h2>
        <p className="text-sm text-slate-600">
          {fmt(locked)} is still locked for unfinished features. Both sides can agree to split it and end the project
          now. Features already paid are not affected. Once the other side accepts, the contract pays both amounts at
          once, closes every unfinished feature (including open disputes), and this cannot be undone.
        </p>
      </div>

      {offer && mine && !stale && (
        <div className="rounded-md bg-slate-50 px-4 py-3 text-sm text-slate-700 space-y-2">
          <p>
            You offered: {splitText(offer.developerAmount, offer.lockedAmount)}. Waiting for the {other} to accept.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run('Offer withdrawn.', () => api.withdrawMutualCancel(session.wallet!, project.id))
            }
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            Withdraw offer
          </button>
        </div>
      )}

      {offer && !mine && !stale && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 space-y-2">
          <p>
            The {offer.proposedBy} offers to end the project now: {splitText(offer.developerAmount, offer.lockedAmount)}.
          </p>
          {confirming ? (
            <div className="space-y-2">
              <p className="font-medium">This ends the project for good. Accept?</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run('Project ended. Both amounts were paid out.', () =>
                      api.acceptMutualCancel(session.wallet!, project.id)
                    )
                  }
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Ending…' : 'Yes, accept and end the project'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Not yet
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
              >
                Accept this split
              </button>
              {!formOpen && (
                <button
                  type="button"
                  onClick={() => setFormOpen(true)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Make a different offer
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {offer && stale && (
        <p className="rounded-md bg-slate-50 px-4 py-3 text-sm text-slate-700">
          An earlier offer no longer applies, because a feature was settled after it was made. Either side can make a
          new offer.
        </p>
      )}

      {formOpen
        ? form
        : (!offer || stale || mine) && (
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {offer && mine && !stale ? 'Change my offer' : 'Offer a split'}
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
