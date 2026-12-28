'use client';

import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';

/**
 * SRS 6.3: users can delete their off-chain profile data on request. What the
 * blockchain holds, and agreements the other side also relies on, stay.
 */
export function DeleteProfileData({ wallet, onDeleted }: { wallet: string; onDeleted: () => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.deleteProfileData(wallet);
      setDone(true);
      setConfirming(false);
      await onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete your profile data.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="delete-profile-heading" className="rounded-lg border border-red-200 bg-white p-6 space-y-3">
      <div className="flex items-start gap-3">
        <Trash2 className="w-5 h-5 text-red-700 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <h2 id="delete-profile-heading" className="text-base font-semibold text-slate-900">
            Delete my profile data
          </h2>
          <p className="text-sm text-slate-600">
            Removes your name, bio, skills, GitHub link, email address, notification settings and notifications.
          </p>
          <p className="text-sm text-slate-600">
            Kept: your wallet sign-in, the project agreements the other side also holds, and your on-chain record,
            which cannot be deleted from a blockchain.
          </p>
        </div>
      </div>
      {done && <p className="text-sm font-medium text-emerald-700">Your profile data was deleted.</p>}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {!confirming ? (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 cursor-pointer min-h-[40px]"
        >
          Delete my profile data
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-slate-800">This cannot be undone.</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void remove()}
            className="rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer min-h-[40px]"
          >
            {busy ? 'Deleting…' : 'Yes, delete it'}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="rounded-md px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 cursor-pointer min-h-[40px]"
          >
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
