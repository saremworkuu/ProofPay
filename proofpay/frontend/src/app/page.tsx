'use client';

import { ArrowRight, BadgeCheck, FileSignature, GitCommitHorizontal } from 'lucide-react';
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
      <section className="relative overflow-hidden border-b border-slate-200 bg-white">
        <div aria-hidden="true" className="bg-grid pointer-events-none absolute inset-0" />
        <div aria-hidden="true" className="pointer-events-none absolute -top-24 right-0 h-72 w-72 rounded-full bg-blue-200/40 blur-3xl animate-float" />
        <div className="relative mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="stagger lg:col-span-6 flex flex-col justify-center">
              <p className="inline-flex w-fit items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700">
                <span className="live-dot" aria-hidden="true" />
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
                  className="group inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-3 text-sm font-medium text-white shadow-sm hover:bg-slate-800 hover:shadow-lg hover:-translate-y-0.5 active:translate-y-0 whitespace-nowrap min-h-[44px]"
                >
                  Open sample shop project
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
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

            <div className="lg:col-span-6 animate-pop [animation-delay:150ms]">
              {!imgFailed ? (
                <img
                  src="/images/hero_escrow_workspace_1798383744050.jpg"
                  alt="Clean software engineering desk running automated verification checks"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-64 sm:h-80 lg:h-full w-full rounded-xl border border-slate-200 object-cover shadow-xl shadow-slate-900/10 transition-transform duration-500 hover:scale-[1.01]"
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
          <dl className="stagger grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 [&>div]:transition-colors [&>div:hover]:bg-slate-50">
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

        <div className="stagger mt-10 grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="card-lift group rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <span className="grid h-10 w-10 place-items-center rounded-lg bg-slate-900 text-white transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6">
                <FileSignature className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className="font-mono text-xs text-slate-400">01</span>
            </div>
            <h3 className="mt-4 font-display text-lg font-semibold text-slate-900">
              Agree and lock terms
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              The client drafts features, prices, deadlines, named checks, and an approved reviewer. After both sides accept, the scope is locked and the client deposits the full budget.
            </p>
          </div>
          <div className="card-lift group rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <span className="grid h-10 w-10 place-items-center rounded-lg bg-slate-900 text-white transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6">
                <GitCommitHorizontal className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className="font-mono text-xs text-slate-400">02</span>
            </div>
            <h3 className="mt-4 font-display text-lg font-semibold text-slate-900">
              Submit commits to checks
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              The developer submits a Git commit hash for one feature. Failed checks keep the feature editable for resubmission; passing checks open the 5-day review window.
            </p>
          </div>
          <div className="card-lift group rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <span className="grid h-10 w-10 place-items-center rounded-lg bg-slate-900 text-white transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6">
                <BadgeCheck className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className="font-mono text-xs text-slate-400">03</span>
            </div>
            <h3 className="mt-4 font-display text-lg font-semibold text-slate-900">
              Release, reclaim, or review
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

          <div className="stagger rounded-xl border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden">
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
