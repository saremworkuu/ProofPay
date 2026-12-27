'use client';

import { ArrowRight } from 'lucide-react';
import { isFeaturePastGracePeriod } from '../lib/api';
import { formatTokenAmount } from '../lib/contract';
import { Link } from '../lib/router';
import { Feature } from '../lib/types';
import { StatusBadge } from './StatusBadge';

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
  const formattedDeadline = new Date(feature.deadline).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <Link
      href={`/projects/${feature.projectId}/features/${feature.id}`}
      className="group block py-5 px-4 sm:px-5 hover:bg-slate-50 transition-colors focus-visible:bg-slate-50"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {String(feature.order).padStart(2, '0')}
            </span>
            <h3 className="text-base font-semibold text-slate-900 group-hover:text-blue-700 transition-colors">
              {feature.title}
            </h3>
          </div>
          <p className="mt-1.5 text-sm text-slate-600 line-clamp-2 max-w-2xl">
            {feature.description}
          </p>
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
