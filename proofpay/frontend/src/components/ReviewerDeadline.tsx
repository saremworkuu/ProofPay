'use client';

import { Clock } from 'lucide-react';
import { useState } from 'react';
import { api, getReviewerDeadline } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Dispute, DisputeStatus, Feature } from '@/lib/types';

/**
 * SRS FR-7.7: the reviewer has 7 days. After that the fallback rule applies:
 * a feature that passed all its checks is paid to the developer; one disputed
 * after failing goes back to "tests failed". The backend applies it on its own
 * schedule; the client or developer can also apply it here once time is up.
 */
export function ReviewerDeadline({
  dispute,
  feature,
  canApply,
  onApplied,
}: {
  dispute: Dispute;
  feature: Feature | null;
  canApply: boolean;
  onApplied: () => void;
}) {
  const { session } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (dispute.status !== DisputeStatus.Open) return null;

  const deadline = getReviewerDeadline(dispute);
  const passed = Date.now() >= deadline.getTime();
  const checksPassed = Boolean(feature?.reviewWindowEndsAt);
  const when = deadline.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const rule = checksPassed
    ? 'all checks had passed, so the developer is paid'
    : 'the checks had not passed, so the feature goes back to "tests failed" (the developer can resubmit before the deadline; the client can reclaim after the deadline and grace period)';

  const apply = async () => {
    if (!session.wallet) return;
    setBusy(true);
    setError(null);
    try {
      await api.applyDisputeTimeout(session.wallet, dispute.id);
      onApplied();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The fallback could not be applied.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-3" aria-labelledby="reviewer-deadline">
      <h2 id="reviewer-deadline" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Clock className="w-4 h-4 text-slate-500" aria-hidden="true" />
        {passed ? 'The reviewer did not decide in time' : `Reviewer decides by ${when}`}
      </h2>
      <p className="text-sm text-slate-600">
        {passed
          ? `The 7 days ended on ${when}. The fallback rule applies: ${rule}.`
          : `If there is no decision by then, the fallback rule applies: ${rule}.`}
      </p>
      {passed && canApply && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void apply()}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
        >
          {busy ? 'Applying…' : 'Apply the fallback now'}
        </button>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
