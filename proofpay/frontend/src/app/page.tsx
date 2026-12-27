'use client';

import { ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FeatureCard } from '@/components/FeatureCard';
import { api, getProjectBudget, getProjectReleased } from '@/lib/api';
import { formatTokenAmount } from '@/lib/contract';
import { Link } from '@/lib/router';
import { Project } from '@/lib/types';

export default function LandingPage() {
  const [sampleProject, setSampleProject] = useState<Project | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    void api.getProjectById('proj-shop-001').then(setSampleProject);
  }, []);

  return (
    <div className="bg-slate-50">
      {/* Hero Section */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-medium text-blue-700">
                Testnet escrow for software milestones
              </p>
              <h1 className="mt-3 font-display text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-tight text-slate-900">
                Pay one feature at a time, after tests pass.
              </h1>
              <p className="mt-5 text-base sm:text-lg leading-relaxed text-slate-600 max-w-xl">
                The client locks the full budget in a testnet smart contract before work starts. Developers ship each feature commit against agreed automated checks, and payment releases when the checks pass.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link
                  href="/projects/proj-shop-001"
                  className="inline-flex items-center justify-center gap-2 rounded-md bg-slate-900 px-5 py-3 text-sm font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap min-h-[44px]"
                >
                  Open sample shop project
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/projects/new"
                  className="text-sm font-medium text-slate-700 hover:text-slate-900 underline underline-offset-4 py-2 whitespace-nowrap"
                >
                  Create a project
                </Link>
              </div>
              <p className="mt-4 text-xs text-slate-500">
                Sepolia testnet only · No real money · No passwords or private keys
              </p>
            </div>

            <div className="lg:col-span-6">
              {!imgFailed ? (
                <img
                  src="/images/hero_escrow_workspace_1798383744050.jpg"
                  alt="Clean software engineering desk running automated verification checks"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-64 sm:h-80 lg:h-full w-full rounded-lg border border-slate-200 object-cover"
                />
              ) : (
                <div className="h-64 sm:h-80 lg:h-full w-full rounded-lg border border-slate-200 bg-gradient-to-br from-slate-100 via-slate-50 to-blue-50 flex items-center justify-center p-8 text-center">
                  <p className="font-display text-xl font-semibold text-slate-800">
                    Locked budget. Named checks. Verifiable payouts.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Key Contract Rules Strip */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <dl className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="py-6 pr-4 lg:px-6 lg:first:pl-0">
              <dt className="text-xs font-medium text-slate-500">Default review window</dt>
              <dd className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                5 days
              </dd>
              <dd className="mt-1 text-xs text-slate-600">
                Time for the client to approve or dispute a passing feature.
              </dd>
            </div>
            <div className="py-6 pl-4 lg:px-6">
              <dt className="text-xs font-medium text-slate-500">Deadline grace period</dt>
              <dd className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                3 days
              </dd>
              <dd className="mt-1 text-xs text-slate-600">
                Wait period after a missed deadline before client reclaim opens.
              </dd>
            </div>
            <div className="py-6 pr-4 lg:px-6">
              <dt className="text-xs font-medium text-slate-500">Dispute scope</dt>
              <dd className="mt-1 font-display text-2xl font-bold text-slate-900">
                1 named check
              </dd>
              <dd className="mt-1 text-xs text-slate-600">
                Reviewers decide strictly to pay the developer or refund the client.
              </dd>
            </div>
            <div className="py-6 pl-4 lg:px-6 lg:last:pr-0">
              <dt className="text-xs font-medium text-slate-500">Admin fund access</dt>
              <dd className="mt-1 font-display text-2xl font-bold text-slate-900">
                None
              </dd>
              <dd className="mt-1 text-xs text-slate-600">
                Admins can pause new projects and approve reviewers, never move funds.
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* How ProofPay works */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-16">
        <div className="max-w-2xl">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            How every milestone settles
          </h2>
          <p className="mt-2 text-base text-slate-600">
            Both sides agree on exact features, prices, and automated checks before a single test token is deposited.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="border-t border-slate-300 pt-5">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              01. Agree and lock terms
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              The client drafts features, prices, deadlines, named checks, and an approved reviewer. After both sides accept, the scope is locked and the client deposits the full budget.
            </p>
          </div>
          <div className="border-t border-slate-300 pt-5">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              02. Submit commits to checks
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              The developer submits a Git commit hash for one feature. Failed checks keep the feature editable for resubmission; passing checks open the 5-day review window.
            </p>
          </div>
          <div className="border-t border-slate-300 pt-5">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              03. Release, reclaim, or review
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              The client can approve early, or the developer releases once the review window ends. If a single check is disputed, the assigned reviewer settles the feature.
            </p>
          </div>
        </div>
      </section>

      {/* Live Sample Project Preview */}
      {sampleProject && (
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pb-16">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Example project: {sampleProject.title}
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
                {formatTokenAmount(getProjectReleased(sampleProject), sampleProject.tokenSymbol)} released of{' '}
                {formatTokenAmount(getProjectBudget(sampleProject), sampleProject.tokenSymbol)} locked across{' '}
                {sampleProject.features.length} features. Click any feature to inspect its checks and actions.
              </p>
            </div>
            <Link
              href={`/projects/${sampleProject.id}`}
              className="text-sm font-medium text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              View project dashboard
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden">
            {sampleProject.features.map((feature) => (
              <FeatureCard
                key={feature.id}
                feature={feature}
                tokenSymbol={sampleProject.tokenSymbol}
                gracePeriodDays={sampleProject.gracePeriodDays}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
