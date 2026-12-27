'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useRefreshKey } from '@/lib/refresh-context';
import { UserProfile } from '@/lib/types';
import { isValidWalletAddress, shortenWallet } from '@/lib/wallet';

export default function AdminReviewersPage() {
  const refreshKey = useRefreshKey();
  const { session } = useAuth();
  const [reviewers, setReviewers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [newWallet, setNewWallet] = useState('');
  const [newName, setNewName] = useState('');
  const [newSpecialty, setNewSpecialty] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await api.getReviewers();
      setReviewers(list);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load reviewers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const handleApprovalToggle = async (rev: UserProfile) => {
    if (!session.wallet) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      await api.setReviewerApproval(
        session.wallet,
        rev.wallet,
        !rev.reviewerApproved
      );
      await load();
      setFeedback(
        !rev.reviewerApproved
          ? `${rev.displayName} is now approved for new projects.`
          : `${rev.displayName} was removed from the approved reviewer list.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update reviewer.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddReviewer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session.wallet) return;
    setError(null);
    setFeedback(null);
    if (!isValidWalletAddress(newWallet)) {
      setError('Enter a valid Ethereum wallet address (0x…).');
      return;
    }
    setBusy(true);
    try {
      await api.addReviewer(session.wallet, {
        wallet: newWallet,
        displayName: newName,
        specialty: newSpecialty,
      });
      setNewWallet('');
      setNewName('');
      setNewSpecialty('');
      await load();
      setFeedback('New reviewer added to the approved list.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add reviewer.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-52 rounded bg-slate-200" />
        <div className="h-48 rounded-lg bg-slate-100" />
        <div className="h-36 rounded-lg bg-slate-100" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-lg border border-red-200 bg-white p-8 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Could not load reviewers
        </h1>
        <p className="text-sm text-red-700">{loadError}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
          Approved reviewers
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Only approved reviewers can be assigned to new escrow agreements. Revoking approval does not affect ongoing projects.
        </p>
      </div>

      {feedback && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {feedback}
        </div>
      )}
      {error && (
        <div
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          role="alert"
        >
          {error}
        </div>
      )}

      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white overflow-hidden">
        {reviewers.length === 0 && (
          <p className="p-6 text-sm text-slate-600 text-center">
            No reviewers registered yet. Add a reviewer wallet below so clients can assign one to new projects.
          </p>
        )}
        {reviewers.map((rev) => (
          <div
            key={rev.wallet}
            className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
          >
            <div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <p className="text-sm font-semibold text-slate-900">
                  {rev.displayName}
                </p>
                <span
                  className={`text-xs font-medium ${
                    rev.reviewerApproved ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {rev.reviewerApproved ? 'Approved' : 'Removed'}
                </span>
              </div>
              <p className="font-mono text-xs text-slate-500 mt-0.5">
                {shortenWallet(rev.wallet, 6)}
              </p>
              {rev.reviewerSpecialty && (
                <p className="text-xs text-slate-600 mt-1">{rev.reviewerSpecialty}</p>
              )}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleApprovalToggle(rev)}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
            >
              {rev.reviewerApproved ? 'Revoke approval' : 'Approve reviewer'}
            </button>
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => void handleAddReviewer(e)}
        className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Add reviewer wallet
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Reviewer name"
            aria-label="Reviewer name"
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <input
            type="text"
            required
            value={newWallet}
            onChange={(e) => setNewWallet(e.target.value)}
            placeholder="0x… wallet address"
            aria-label="Reviewer wallet address"
            className="rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
          />
          <input
            type="text"
            required
            value={newSpecialty}
            onChange={(e) => setNewSpecialty(e.target.value)}
            placeholder="Specialty (e.g. API testing)"
            aria-label="Reviewer specialty"
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer min-h-[40px]"
        >
          Add approved reviewer
        </button>
      </form>
    </div>
  );
}
