'use client';

import { ExternalLink, Lock, Pencil } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { FeatureCard } from '@/components/FeatureCard';
import { EditableFeatureDraft, FeatureEditor } from '@/components/FeatureEditor';
import { StatusBadge } from '@/components/StatusBadge';
import { ChainSetupPanel } from '@/components/ChainSetupPanel';
import { MutualCancelPanel } from '@/components/MutualCancelPanel';
import { CopyButton } from '@/components/ui/CopyButton';
import { CountUp } from '@/components/ui/CountUp';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { api, getOpenLockedAmount, getProjectBudget, getProjectReleased } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatBps, formatTokenAmount, shortenTxHash } from '@/lib/contract';
import { useRefreshKey } from '@/lib/refresh-context';
import { Link } from '@/lib/router';
import { Project, ProjectState, UserProfile } from '@/lib/types';
import { shortenWallet } from '@/lib/wallet';

export default function ProjectDetailPage() {
  const params = useParams<{ projectId: string }>();
  const projectId = decodeURIComponent(String(params?.projectId ?? ''));
  const refreshKey = useRefreshKey();
  const { session } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [users, setUsers] = useState<Record<string, UserProfile>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [showChangeForm, setShowChangeForm] = useState(false);
  const [changeMessage, setChangeMessage] = useState('');
  const [editingDraft, setEditingDraft] = useState(false);
  const [draftBudget, setDraftBudget] = useState(0);
  const [draftFeatures, setDraftFeatures] = useState<EditableFeatureDraft[]>([]);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    const [proj, allUsers] = await Promise.all([
      api.getProjectById(projectId),
      api.getAllUsers(),
    ]);
    const map: Record<string, UserProfile> = {};
    for (const u of allUsers) map[u.wallet.toLowerCase()] = u;
    setUsers(map);
    setProject(proj);
    if (proj) {
      setDraftBudget(proj.budget ?? getProjectBudget(proj));
      setDraftFeatures(
        proj.features.map((f) => ({
          id: f.id,
          title: f.title,
          description: f.description,
          price: f.price,
          deadline: f.deadline.slice(0, 10),
          checks: f.checks,
        }))
      );
    }
    setLoading(false);
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-6 animate-pulse">
        <div className="h-8 w-72 rounded bg-slate-200" />
        <div className="h-24 w-full rounded bg-slate-100" />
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
          Return to projects
        </Link>
      </div>
    );
  }

  const w = session.wallet?.toLowerCase() ?? '';
  const isClient = project.clientWallet.toLowerCase() === w;
  const isDeveloper = project.developerWallet.toLowerCase() === w;
  const isParticipant = isClient || isDeveloper;
  const hasAccepted =
    (isClient && project.clientAccepted) ||
    (isDeveloper && project.developerAccepted);

  const budget = getProjectBudget(project);
  const released = getProjectReleased(project);
  const isLocked = project.state !== ProjectState.Draft;

  const clientProfile = users[project.clientWallet.toLowerCase()];
  const devProfile = users[project.developerWallet.toLowerCase()];
  const revProfile = users[project.reviewerWallet.toLowerCase()];

  const handleAccept = async () => {
    if (!session.wallet) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const updated = await api.acceptProject(session.wallet, project.id);
      setProject(updated);
      setFeedback(
        updated.state === ProjectState.Agreed
          ? 'Both sides accepted. Features, prices, and tests are now locked. The client can deposit the full budget.'
          : 'Your acceptance has been recorded. Waiting for the other party.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept project.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session.wallet || !changeMessage.trim()) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const updated = await api.requestProjectChanges(
        session.wallet,
        project.id,
        changeMessage
      );
      setProject(updated);
      setChangeMessage('');
      setShowChangeForm(false);
      setFeedback('Change request sent. The draft remains unlocked until both sides accept.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send request.');
    } finally {
      setBusy(false);
    }
  };

  const handleDecline = async () => {
    if (!session.wallet) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const updated = await api.declineProject(session.wallet, project.id);
      setProject(updated);
      setFeedback('Project draft was declined and marked Cancelled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to decline project.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDraftFeatures = async () => {
    if (!session.wallet) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const nextFeatures = draftFeatures.map((f, idx) => ({
        ...project.features[idx],
        id: f.id,
        projectId: project.id,
        order: idx + 1,
        title: f.title,
        description: f.description,
        price: Number(f.price),
        deadline: new Date(f.deadline).toISOString(),
        state: project.features[idx]?.state ?? project.features[0].state,
        checks: f.checks,
      }));
      const updated = await api.updateDraftFeatures(
        session.wallet,
        project.id,
        nextFeatures,
        draftBudget
      );
      setProject(updated);
      setEditingDraft(false);
      setFeedback('Draft updated. The developer will need to review and accept the updated terms.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save draft edits.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-8">
      {/* Header */}
      <div className="space-y-3">
        <Link href="/projects" className="text-sm text-slate-600 hover:text-slate-900">
          ← Projects
        </Link>
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
                {project.title}
              </h1>
              <StatusBadge status={project.state} />
            </div>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {project.summary}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <a
                href={project.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 hover:underline"
              >
                Repository
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <span aria-hidden="true">·</span>
              <span>{project.networkName}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{project.reviewWindowDays}-day review window</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{project.gracePeriodDays}-day grace period</span>
              {project.platformFeeBps !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Platform fee {formatBps(project.platformFeeBps)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums" title="Paid by a client who opens a dispute; returned unless the reviewer rules against them">
                    Dispute fee {formatBps(project.disputeFeeBps ?? 0)} of the feature
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Primary role-and-state CTA */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {project.state === ProjectState.Agreed && isClient && (
              <Link
                href={`/projects/${project.id}/fund`}
                className="inline-flex items-center justify-center rounded-md bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap min-h-[44px]"
              >
                Deposit full budget
              </Link>
            )}
            {project.state === ProjectState.Draft && isParticipant && !hasAccepted && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAccept()}
                className="rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap min-h-[44px]"
              >
                Accept agreement
              </button>
            )}
            {project.state === ProjectState.Draft && isParticipant && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowChangeForm((prev) => !prev)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap min-h-[44px]"
              >
                Request changes
              </button>
            )}
            {(project.state === ProjectState.Draft || project.state === ProjectState.Agreed) &&
              isParticipant && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDecline()}
                  className="rounded-md border border-red-200 bg-white px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50 cursor-pointer whitespace-nowrap min-h-[44px]"
                >
                  Decline
                </button>
              )}
          </div>
        </div>
      </div>

      {/* Real testnet: register / confirm the agreement on-chain before funding */}
      <ChainSetupPanel project={project} onChanged={() => void load(true)} />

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

      {/* Request changes inline panel */}
      {showChangeForm && project.state === ProjectState.Draft && (
        <form
          onSubmit={(e) => void handleRequestChanges(e)}
          className="rounded-lg border border-slate-200 bg-white p-5 space-y-3"
        >
          <label htmlFor="change-note" className="block text-sm font-medium text-slate-900">
            Note for the other party
          </label>
          <textarea
            id="change-note"
            rows={3}
            required
            value={changeMessage}
            onChange={(e) => setChangeMessage(e.target.value)}
            placeholder="Describe which feature, price, deadline, or test check needs adjustment."
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowChangeForm(false)}
              className="rounded-md border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
            >
              Send change request
            </button>
          </div>
        </form>
      )}

      {/* Summary Metrics Strip */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <dl className="stagger grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-medium text-slate-500">Total budget</dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            <CountUp value={budget} format={(n) => formatTokenAmount(Math.round(n * 100) / 100, project.tokenSymbol)} />
          </dd>
        </div>
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-medium text-slate-500">Locked in escrow</dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {/* What the contract still holds: the deposit minus features already settled. */}
            <CountUp
              value={project.lockedAmount > 0 ? getOpenLockedAmount(project) : 0}
              format={(n) => formatTokenAmount(Math.round(n * 100) / 100, project.tokenSymbol)}
            />
          </dd>
        </div>
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-medium text-slate-500">Paid out</dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
            <CountUp value={released} format={(n) => formatTokenAmount(Math.round(n * 100) / 100, project.tokenSymbol)} />
          </dd>
        </div>
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-medium text-slate-500">Agreement status</dt>
          <dd className="mt-1 text-sm font-medium text-slate-900">
            {isLocked ? (
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Locked (both accepted)
              </span>
            ) : (
              <span>
                Client {project.clientAccepted ? 'accepted' : 'pending'} · Dev{' '}
                {project.developerAccepted ? 'accepted' : 'pending'}
              </span>
            )}
          </dd>
        </div>
      </dl>
      <div className="flex items-center gap-3 border-t border-slate-100 px-4 sm:px-5 py-3">
        <ProgressBar value={released} max={budget} label="Share of the budget paid out" className="flex-1" />
        <span className="text-xs font-medium text-slate-600 tabular-nums">
          {budget > 0 ? Math.round((released / budget) * 100) : 0}% paid
        </span>
      </div>
      </div>

      {/* Participants & Contract Reference */}
      <section className="stagger grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { role: 'Client', wallet: project.clientWallet, profile: clientProfile },
          { role: 'Developer', wallet: project.developerWallet, profile: devProfile },
          { role: 'Reviewer', wallet: project.reviewerWallet, profile: revProfile },
        ].map((party) => (
          <div key={party.role} className="card-lift flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <span
              aria-hidden="true"
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-semibold text-white ${
                party.role === 'Client' ? 'bg-blue-700' : party.role === 'Developer' ? 'bg-emerald-600' : 'bg-violet-600'
              }`}
            >
              {(party.profile?.displayName ?? party.wallet.slice(2)).trim().charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-medium text-slate-500">{party.role}</p>
              <Link
                href={`/records/${party.wallet}`}
                className="text-sm font-semibold text-slate-900 hover:text-blue-700 block truncate"
              >
                {party.profile?.displayName ?? shortenWallet(party.wallet, 5)}
              </Link>
              <p className="flex items-center gap-0.5 font-mono text-xs text-slate-500">
                {shortenWallet(party.wallet, 6)}
                <CopyButton value={party.wallet} label={`Copy ${party.role.toLowerCase()} wallet`} />
              </p>
            </div>
          </div>
        ))}
        {project.fundingTxHash && (
          <div className="md:col-span-3 flex flex-wrap items-center gap-1 text-xs text-slate-500">
            Escrow contract{' '}
            <span className="font-mono text-slate-700">
              {shortenWallet(project.contractAddress, 6)}
            </span>
            <CopyButton value={project.contractAddress} label="Copy contract address" />
            <span aria-hidden="true"> · </span>
            Funding tx{' '}
            <span className="font-mono text-slate-700">
              {shortenTxHash(project.fundingTxHash)}
            </span>
            <CopyButton value={project.fundingTxHash} label="Copy funding transaction" />
          </div>
        )}
      </section>

      {/* Change request notes (if any) */}
      {project.changeRequests.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">Change requests</h2>
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {project.changeRequests.map((note) => (
              <div key={note.id} className="p-4 sm:p-5 space-y-1">
                <p className="text-xs text-slate-500">
                  <span className="font-medium text-slate-800">{note.authorName}</span>
                  <span aria-hidden="true"> · </span>
                  {new Date(note.createdAt).toLocaleString('en-US')}
                </p>
                <p className="text-sm text-slate-700">{note.message}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Features section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Features</h2>
            <p className="text-sm text-slate-600">
              {isLocked
                ? 'Terms are locked after both sides accepted. Select a feature to inspect test reports or settle funds.'
                : 'Select a feature to inspect checks, or edit draft terms before both sides accept.'}
            </p>
          </div>
          {!isLocked && isClient && (
            <button
              type="button"
              onClick={() => setEditingDraft((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer min-h-[40px]"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              {editingDraft ? 'Close editor' : 'Edit draft features'}
            </button>
          )}
        </div>

        {editingDraft && !isLocked && isClient ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="draft-budget" className="text-sm font-medium text-slate-800">
                  Draft budget ({project.tokenSymbol})
                </label>
                <input
                  id="draft-budget"
                  type="number"
                  min={1}
                  step="1"
                  value={draftBudget}
                  onChange={(e) => setDraftBudget(Number(e.target.value))}
                  className="w-36 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
              {(() => {
                const sum = draftFeatures.reduce((s, f) => s + (Number(f.price) || 0), 0);
                const matches = Math.abs(sum - draftBudget) < 0.001;
                return (
                  <p
                    className={`text-xs font-medium tabular-nums ${
                      matches ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {matches
                      ? `Features add up to ${sum.toLocaleString('en-US')} ${project.tokenSymbol}`
                      : `Features total ${sum.toLocaleString('en-US')} ${project.tokenSymbol} — must equal ${draftBudget.toLocaleString('en-US')} ${project.tokenSymbol}`}
                  </p>
                );
              })()}
            </div>

            <FeatureEditor
              features={draftFeatures}
              onChange={setDraftFeatures}
              tokenSymbol={project.tokenSymbol}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingDraft(false)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  busy ||
                  Math.abs(
                    draftFeatures.reduce((s, f) => s + (Number(f.price) || 0), 0) -
                      draftBudget
                  ) > 0.001
                }
                onClick={() => void handleSaveDraftFeatures()}
                className="rounded-md bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Save updated draft
              </button>
            </div>
          </div>
        ) : (
          <div className="stagger rounded-xl border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden">
            {project.features.map((feature) => (
              <FeatureCard
                key={feature.id}
                feature={feature}
                tokenSymbol={project.tokenSymbol}
                gracePeriodDays={project.gracePeriodDays}
              />
            ))}
          </div>
        )}
      </section>

      {/* FR-6.3: both sides can end a funded project early with an agreed split */}
      <MutualCancelPanel project={project} onChanged={() => void load(true)} />
    </div>
  );
}
