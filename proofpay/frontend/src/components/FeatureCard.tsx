'use client';

import { ArrowRight } from 'lucide-react';
import { isFeaturePastGracePeriod } from '../lib/api';
import { formatTokenAmount } from '../lib/contract';
import { Link } from '../lib/router';
import { Feature, FeatureState } from '../lib/types';
import { StatusBadge } from './StatusBadge';
import { ProgressBar } from './ui/ProgressBar';

export function FeatureCard({
  feature,
  tokenSymbol,
  gracePeriodDays,
}: {
  feature: Feature;
  tokenSymbol: string;
  gracePeriodDays: number;
}) {
  const passedCount =
    feature.latestReport?.checks.filter((c) => c.passed).length ?? 0;
  const totalChecks = feature.checks.length;
  const pastGrace = isFeaturePastGracePeriod(feature, gracePeriodDays);
  const paid = feature.state === FeatureState.Paid;
  const segments: Array<'done' | 'fail' | 'todo'> = feature.checks.map((check, i) => {
    if (paid) return 'done';
    const result = feature.latestReport?.checks.find((c) => c.name === check.name) ?? feature.latestReport?.checks[i];
    if (!result) return 'todo';
    return result.passed ? 'done' : 'fail';
  });
  const formattedDeadline = new Date(feature.deadline).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <Link
      href={`/projects/${feature.projectId}/features/${feature.id}`}
      className="group relative block py-5 px-4 sm:px-5 hover:bg-slate-50/80 transition-colors focus-visible:bg-slate-50 before:absolute before:left-0 before:top-3 before:bottom-3 before:w-0.5 before:rounded-full before:bg-blue-700 before:opacity-0 before:transition-opacity hover:before:opacity-100"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="grid h-6 w-6 place-items-center rounded-md bg-slate-100 font-mono text-[11px] text-slate-500 tabular-nums group-hover:bg-blue-50 group-hover:text-blue-700 transition-colors">
              {String(feature.order).padStart(2, '0')}
            </span>
            <h3 className="text-base font-semibold text-slate-900 group-hover:text-blue-700 transition-colors">
              {feature.title}
            </h3>
          </div>
          <p className="mt-1.5 text-sm text-slate-600 line-clamp-2 max-w-2xl">
            {feature.description}
          </p>
          {segments.length > 0 && (
            <ProgressBar
              value={segments.filter((s) => s === 'done').length}
              max={segments.length}
              segments={segments}
              label={`${segments.filter((s) => s === 'done').length} of ${segments.length} checks passed`}
              className="mt-3 max-w-xs"
            />
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span>Due {formattedDeadline}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {feature.latestReport
                ? `${passedCount} of ${totalChecks} checks passed`
                : `${totalChecks} agreed ${totalChecks === 1 ? 'check' : 'checks'}`}
            </span>
            {feature.submittedCommit && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{feature.submittedCommit}</span>
              </>
            )}
            {pastGrace && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-amber-700">
                  Past {gracePeriodDays}-day grace period
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between sm:flex-col sm:items-end gap-2 shrink-0 pt-1 sm:pt-0">
          <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
            {formatTokenAmount(feature.price, tokenSymbol)}
          </span>
          <div className="flex items-center gap-3">
            <StatusBadge status={feature.state} />
            <ArrowRight
              className="w-4 h-4 text-slate-400 group-hover:text-blue-700 group-hover:translate-x-0.5 transition-all"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>
    </Link>
  );
}
