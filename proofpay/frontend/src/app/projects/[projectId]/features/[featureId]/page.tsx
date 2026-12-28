'use client';

import { AlertTriangle, Check, Scale } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { DeadlineExtension } from '@/components/DeadlineExtension';
import { ReviewCountdown } from '@/components/ReviewCountdown';
import { StatusBadge } from '@/components/StatusBadge';
import { TestReport } from '@/components/TestReport';
import {
  api,
  isFeaturePastGracePeriod,
  isReviewWindowExpired,
} from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { IS_BACKEND } from '@/lib/config';
import { formatTokenAmount, shortenTxHash } from '@/lib/contract';
import { useRefreshKey } from '@/lib/refresh-context';
import { Link } from '@/lib/router';
import { Feature, FeatureState, Project, ProjectState } from '@/lib/types';

export default function FeatureDetailPage() {
  const params = useParams<{ projectId: string; featureId: string }>();
  const projectId = decodeURIComponent(String(params?.projectId ?? ''));
  const featureId = decodeURIComponent(String(params?.featureId ?? ''));
  const refreshKey = useRefreshKey();
  const { session } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [feature, setFeature] = useState<Feature | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [repoUrl, setRepoUrl] = useState('');
  const [commitHash, setCommitHash] = useState('e8c42b9');
  const [simulateMode, setSimulateMode] = useState<'pass' | 'fail'>('pass');
  // Backend mode: id of the latest report when we submitted; poll until a newer one lands.
  const [awaitingRunner, setAwaitingRunner] = useState<{ reportId: string | null } | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    const proj = await api.getProjectById(projectId);
    const found = proj?.features.find((f) => f.id === featureId) ?? null;
    setProject(proj);
    setFeature(found);
    if (found || proj) {
      setRepoUrl(found?.submittedRepoUrl || proj?.repoUrl || '');
    }
    setLoading(false);
  }, [projectId, featureId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (!awaitingRunner) return;
    const latestId = feature?.latestReport?.id ?? null;
    if (latestId !== awaitingRunner.reportId) {
      setAwaitingRunner(null);
      setFeedback(
        feature?.state === FeatureState.Passed
          ? 'The test runner finished: all checks passed and the review window is open.'
          : 'The test runner finished and at least one check failed. See the report below, fix it, and resubmit.'
      );
      return;
    }
    const timer = window.setInterval(() => void load(true), 15_000);
    return () => window.clearInterval(timer);
  }, [awaitingRunner, feature, load]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10 space-y-4 animate-pulse">
        <div className="h-8 w-80 rounded bg-slate-200" />
        <div className="h-40 w-full rounded bg-slate-100" />
      </div>
    );
  }

  if (!project || !feature) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Feature not found
        </h1>
        <Link href={`/projects/${projectId}`} className="text-sm font-medium text-blue-700 hover:underline">
          Return to project
        </Link>
      </div>
    );
  }

  const w = session.wallet?.toLowerCase() ?? '';
  const isClient = project.clientWallet.toLowerCase() === w;
  const isDeveloper = project.developerWallet.toLowerCase() === w;
  const isReviewer = project.reviewerWallet.toLowerCase() === w;
  const windowExpired = isReviewWindowExpired(feature);
  const pastGrace = isFeaturePastGracePeriod(feature, project.gracePeriodDays);
  const projectFunded =
    project.state === ProjectState.Funded ||
    project.state === ProjectState.Active ||
    project.state === ProjectState.Completed;

  const canSubmit =
    isDeveloper &&
    projectFunded &&
    (feature.state === FeatureState.Pending ||
      feature.state === FeatureState.SubmittedFailed);
  const canApproveEarly = isClient && feature.state === FeatureState.Passed;
  const canDevRelease =
    isDeveloper && feature.state === FeatureState.Passed && windowExpired;
  const canReclaim = isClient && pastGrace;
  const canDispute =
    (isClient || isDeveloper) &&
    (feature.state === FeatureState.Passed ||
      feature.state === FeatureState.SubmittedFailed);

  const graceEndDate = new Date(
    new Date(feature.deadline).getTime() + project.gracePeriodDays * 86_400_000
  );

  const handleSubmitCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session.wallet) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const updated = await api.submitFeatureCommit(
        session.wallet,
        project.id,
        feature.id,
        commitHash,
        simulateMode,
        repoUrl
      );
      if (IS_BACKEND) {
        // The real runner reports back asynchronously (usually a few minutes).
        setAwaitingRunner({ reportId: feature.latestReport?.id ?? null });
        await load(true);
        setFeedback('Submitted. The agreed tests are running on the ProofPay runner; this page updates when the report arrives.');
        return;
      }
      await load();
      setFeedback(
        updated.state === FeatureState.Passed
          ? `All automated checks passed. The ${project.reviewWindowDays}-day review window is now open.`
          : 'Commit ran against the automated checks, and at least one check failed. Fix the issue and resubmit.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit commit.');
    } finally {
      setBusy(false);
    }
  };

  const handleRelease = async () => {
    if (!session.wallet) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      await api.approveAndReleaseFeature(session.wallet, project.id, feature.id);
      await load();
      setFeedback(
        `Released ${formatTokenAmount(feature.price, project.tokenSymbol)} to the developer.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to release funds.');
    } finally {
      setBusy(false);
    }
  };

  const handleReclaim = async () => {
    if (!session.wallet) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      await api.reclaimOverdueFeature(session.wallet, project.id, feature.id);
      await load();
      setFeedback(
        `Reclaimed ${formatTokenAmount(feature.price, project.tokenSymbol)} back to the client wallet.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reclaim funds.');
    } finally {
      setBusy(false);
    }
  };

  const handleFastForward = async () => {
    setBusy(true);
    await api.fastForwardReviewWindow(project.id, feature.id);
    await load();
    setBusy(false);
    setFeedback('Testnet clock moved past the 5-day review window. The developer can now release payment.');
  };

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10 space-y-8">
      <div className="space-y-3">
        <Link
          href={`/projects/${project.id}`}
          className="text-sm text-slate-600 hover:text-slate-900"
        >
          ← {project.title}
        </Link>
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
                {feature.order}. {feature.title}
              </h1>
              <StatusBadge status={feature.state} />
            </div>
            <p className="text-sm sm:text-base text-slate-600 max-w-2xl">
              {feature.description}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>
                Deadline {new Date(feature.deadline).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Reclaim eligible after{' '}
                {graceEndDate.toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
              {feature.submittedCommit && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-700">
                    Commit {feature.submittedCommit}
                  </span>
                </>
              )}
              {(feature.submittedRepoUrl || (feature.submittedCommit && project.repoUrl)) && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={feature.submittedRepoUrl || project.repoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-700 hover:underline"
                  >
                    Submitted repository
                  </a>
                </>
              )}
            </div>
          </div>

          <div className="sm:text-right shrink-0">
            <p className="text-xs font-medium text-slate-500">Milestone payout</p>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatTokenAmount(feature.price, project.tokenSymbol)}
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </div>
      )}

      {/* Active review countdown */}
      {feature.state === FeatureState.Passed && feature.reviewWindowEndsAt && (
        <ReviewCountdown
          endsAt={feature.reviewWindowEndsAt}
          reviewWindowDays={project.reviewWindowDays}
          allowFastForward={!IS_BACKEND && (isDeveloper || isClient)}
          onFastForward={() => void handleFastForward()}
        />
      )}

      {/* Disputed banner */}
      {feature.state === FeatureState.Disputed && feature.disputeId && (
        <div className="rounded-lg border border-red-200 bg-red-50/70 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <Scale className="w-5 h-5 text-red-700 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-red-900">
                Payment is paused while a reviewer settles this dispute
              </p>
              <p className="mt-0.5 text-sm text-red-800">
                Only the assigned reviewer can release this feature to the developer or refund the client.
              </p>
            </div>
          </div>
          <Link
            href={`/reviewer/disputes/${feature.disputeId}`}
            className="inline-flex items-center justify-center rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-50 whitespace-nowrap shrink-0 min-h-[40px]"
          >
            {isReviewer ? 'Review dispute' : 'View dispute'}
          </Link>
        </div>
      )}

      {/* Settlement confirmation */}
      {(feature.state === FeatureState.Paid ||
        feature.state === FeatureState.Refunded ||
        feature.state === FeatureState.Reclaimed) && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <Check className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Feature settled as {feature.state}
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                {feature.settledAt && new Date(feature.settledAt).toLocaleString('en-US')}
                {feature.settlementTxHash && (
                  <>
                    {' · '}
                    <span className="font-mono">
                      Tx {shortenTxHash(feature.settlementTxHash)}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>
          <Link
            href={`/records/${project.developerWallet}`}
            className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap"
          >
            View developer record
          </Link>
        </div>
      )}

      {/* Role-gated action panel */}
      {(canApproveEarly || canDevRelease || canReclaim || canDispute) && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Available actions</h2>

          {canReclaim && (
            <div className="flex items-start gap-2.5 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-md p-3.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
              <p>
                This feature passed its deadline and the {project.gracePeriodDays}-day grace period without passing checks. You may reclaim{' '}
                <span className="font-mono font-semibold">
                  {formatTokenAmount(feature.price, project.tokenSymbol)}
                </span>
                .
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {canApproveEarly && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRelease()}
                className="rounded-md bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
              >
                Approve and release payment
              </button>
            )}
            {canDevRelease && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRelease()}
                className="rounded-md bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
              >
                Release payment (window ended)
              </button>
            )}
            {canReclaim && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleReclaim()}
                className="rounded-md bg-amber-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
              >
                Reclaim overdue funds
              </button>
            )}
            {canDispute && (
              <Link
                href={`/projects/${project.id}/features/${feature.id}/dispute`}
                className="inline-flex items-center justify-center rounded-md border border-red-300 bg-white px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50 min-h-[44px]"
              >
                Dispute one check
              </Link>
            )}
          </div>
        </section>
      )}

      <DeadlineExtension
        project={project}
        feature={feature}
        wallet={session.wallet}
        onChanged={async (message) => {
          await load(true);
          setError(null);
          setFeedback(message);
        }}
      />

      {/* Developer commit submission form */}
      {canSubmit && (
        <form
          onSubmit={(e) => void handleSubmitCommit(e)}
          className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
        >
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {feature.state === FeatureState.SubmittedFailed
                ? 'Resubmit a fixed commit'
                : 'Submit a commit for automated checks'}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              The isolated runner executes only the agreed named checks locked before acceptance.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
            <div className="sm:col-span-12">
              <label htmlFor="repo-url" className="block text-xs font-medium text-slate-700 mb-1.5">
                Repository link
              </label>
              <input
                id="repo-url"
                type="url"
                required
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://github.com/org/repo"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div className="sm:col-span-6">
              <label htmlFor="commit-hash" className="block text-xs font-medium text-slate-700 mb-1.5">
                Git commit hash
              </label>
              <input
                id="commit-hash"
                type="text"
                required
                value={commitHash}
                onChange={(e) => setCommitHash(e.target.value)}
                placeholder="e8c42b9"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
              />
            </div>

            {!IS_BACKEND && (
            <div className="sm:col-span-6">
              <label htmlFor="sim-mode" className="block text-xs font-medium text-slate-700 mb-1.5">
                Test runner outcome (preview only)
              </label>
              <select
                id="sim-mode"
                value={simulateMode}
                onChange={(e) =>
                  setSimulateMode(e.target.value as 'pass' | 'fail')
                }
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="pass">All checks pass</option>
                <option value="fail">Last check fails</option>
              </select>
            </div>
            )}
          </div>

          <button
            type="submit"
            disabled={busy || Boolean(awaitingRunner)}
            className="rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
          >
            {busy
              ? IS_BACKEND
                ? 'Submitting…'
                : 'Running automated checks…'
              : awaitingRunner
                ? 'Tests running…'
                : 'Submit commit and run checks'}
          </button>
        </form>
      )}

      {/* Latest Test Report */}
      {feature.latestReport && <TestReport report={feature.latestReport} />}

      {/* Locked Agreed Checks List */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">
          Agreed automated checks
        </h2>
        <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
          {feature.checks.map((check) => (
            <div key={check.id} className="p-4 sm:p-5 space-y-1">
              <p className="font-mono text-sm font-semibold text-slate-900">
                {check.name}
              </p>
              <p className="text-sm text-slate-600">{check.description}</p>
              <p className="font-mono text-xs text-slate-500 pt-1">
                {check.command}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
