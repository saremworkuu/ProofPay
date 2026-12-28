'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DisputeForm } from '@/components/DisputeForm';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { feeAmount, formatBps, formatTokenAmount } from '@/lib/contract';
import { useRefreshKey } from '@/lib/refresh-context';
import { Link, useRouter } from '@/lib/router';
import { Feature, FeatureState, Project } from '@/lib/types';

export default function DisputeFeaturePage() {
  const params = useParams<{ projectId: string; featureId: string }>();
  const projectId = decodeURIComponent(String(params?.projectId ?? ''));
  const featureId = decodeURIComponent(String(params?.featureId ?? ''));
  const refreshKey = useRefreshKey();
  const { session } = useAuth();
  const { navigate } = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [feature, setFeature] = useState<Feature | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    void api.getProjectById(projectId).then((proj) => {
      setProject(proj);
      setFeature(proj?.features.find((f) => f.id === featureId) ?? null);
      setLoading(false);
    });
  }, [projectId, featureId, refreshKey]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-10 animate-pulse space-y-4">
        <div className="h-8 w-64 rounded bg-slate-200" />
        <div className="h-48 w-full rounded bg-slate-100" />
      </div>
    );
  }

  if (!project || !feature) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Feature not found
        </h1>
        <Link href="/projects" className="text-sm font-medium text-blue-700 hover:underline">
          Back to projects
        </Link>
      </div>
    );
  }

  const w = session.wallet?.toLowerCase() ?? '';
  const isParticipant =
    project.clientWallet.toLowerCase() === w ||
    project.developerWallet.toLowerCase() === w;
  const eligibleState =
    feature.state === FeatureState.Passed ||
    feature.state === FeatureState.SubmittedFailed;

  const handleSubmit = async (data: {
    checkId: string;
    reason: string;
    evidenceUrl?: string;
  }) => {
    if (!session.wallet) return;
    setError(null);
    setSubmitting(true);
    try {
      const dispute = await api.openDispute(
        session.wallet,
        project.id,
        feature.id,
        data
      );
      navigate(`/reviewer/disputes/${dispute.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open dispute.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-10 space-y-6">
      <div>
        <Link
          href={`/projects/${project.id}/features/${feature.id}`}
          className="text-sm text-slate-600 hover:text-slate-900"
        >
          ← {feature.title}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            Open a dispute
          </h1>
          <StatusBadge status={feature.state} />
        </div>
        <p className="mt-1.5 text-sm text-slate-600">
          Project: {project.title} · Feature: {feature.title}
        </p>
      </div>

      {!isParticipant ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-700">
          Only the client or developer assigned to this project can open a dispute on a feature.
        </div>
      ) : !eligibleState ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Disputes can only be opened when a feature is in Passed or Submitted (tests failed) state. Current state: {feature.state}.
        </div>
      ) : (
        <>
        {project.clientWallet.toLowerCase() === w && (project.disputeFeeBps ?? 0) > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Opening a dispute holds a fee of{' '}
            <span className="font-mono font-semibold">
              {formatTokenAmount(feeAmount(feature.price, project.disputeFeeBps ?? 0), project.tokenSymbol)}
            </span>{' '}
            ({formatBps(project.disputeFeeBps ?? 0)} of this feature, as agreed). You get it back unless the reviewer rules
            against you; then it goes to the developer.
          </div>
        )}
        <DisputeForm
          feature={feature}
          onSubmit={handleSubmit}
          submitting={submitting}
          error={error}
        />
        </>
      )}
    </div>
  );
}
