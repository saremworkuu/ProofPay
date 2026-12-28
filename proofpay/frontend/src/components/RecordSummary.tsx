'use client';

import { BadgeCheck, ExternalLink, Link2, ShieldCheck } from 'lucide-react';
import { formatTokenAmount, shortenTxHash } from '../lib/contract';
import { OnChainReputation, ReviewerHistory, WalletRecordSummary } from '../lib/types';
import { shortenWallet } from '../lib/wallet';
import { StatusBadge } from './StatusBadge';
import { CountUp } from './ui/CountUp';

export function RecordSummary({ record }: { record: WalletRecordSummary }) {
  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center gap-5">
        {record.profile.avatarUrl ? (
          <img
            src={record.profile.avatarUrl}
            alt={record.profile.displayName}
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-full object-cover border border-slate-200 shrink-0"
          />
        ) : (
          <div className="w-16 h-16 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center font-display text-xl font-bold shrink-0">
            {record.profile.displayName.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div className="min-w-0">
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            {record.profile.displayName}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
            <span className="capitalize">{record.profile.role}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-xs text-slate-700 break-all">
              {shortenWallet(record.profile.wallet, 6)}
            </span>
            {record.profile.githubLogin ? (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={`https://github.com/${record.profile.githubLogin}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                  title="Verified by signing in with GitHub"
                >
                  <BadgeCheck className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  @{record.profile.githubLogin}
                  <span className="sr-only">(GitHub account, verified)</span>
                </a>
              </>
            ) : record.profile.githubUrl && (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={record.profile.githubUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                >
                  GitHub
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </>
            )}
          </div>
          {record.profile.skills && record.profile.skills.length > 0 && (
            <p className="mt-1.5 text-xs text-slate-500">
              {record.profile.skills.join(' · ')}
            </p>
          )}
          {record.profile.bio && (
            <p className="mt-2 text-sm text-slate-600 max-w-2xl">
              {record.profile.bio}
            </p>
          )}
        </div>
      </div>

      <dl className="stagger grid grid-cols-2 sm:grid-cols-4 rounded-xl border border-slate-200 overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white [&>div]:transition-colors [&>div:hover]:bg-slate-50">
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-medium text-slate-500">Value settled</dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            <CountUp value={record.totalValueSettled} format={(n) => formatTokenAmount(Math.round(n * 100) / 100, record.tokenSymbol)} />
          </dd>
        </div>
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-medium text-slate-500">Features paid</dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            <CountUp value={record.featuresPaid} />
          </dd>
        </div>
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-medium text-slate-500">
            Refunded / reclaimed
          </dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            <CountUp value={record.featuresRefunded + record.featuresReclaimed} />
          </dd>
        </div>
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-medium text-slate-500">Disputes (won / lost)</dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {record.disputesWon} / {record.disputesLost}
          </dd>
        </div>
      </dl>

      {record.onChain && <OnChainRecord data={record.onChain} />}

      {record.reviewer && <ReviewerDecisions data={record.reviewer} />}

      {record.endedEarly && record.endedEarly.length > 0 && <EndedEarly items={record.endedEarly} />}

      <div className="flex items-start gap-2.5 text-xs text-slate-600">
        <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          Private project titles, descriptions, repository links, test logs, and email addresses are hidden from public records. Only on-chain settlement outcomes are shown below.
        </p>
      </div>

      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900">
            Public settlement history
          </h2>
          <span className="text-xs text-slate-500 tabular-nums">
            {record.projectsActive} active · {record.projectsCompleted} completed
          </span>
        </div>

        {record.history.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white px-5 py-10 text-center">
            <p className="text-sm font-medium text-slate-800">
              No settled milestones yet
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Completed paid, refunded, and reclaimed settlements for this wallet will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[580px] text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Escrow reference</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Tx hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {record.history.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs text-slate-900 whitespace-nowrap">
                      {item.escrowRef} · Milestone #{item.milestoneNumber}
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-700 whitespace-nowrap">
                      {item.role}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={item.state} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {formatTokenAmount(item.amount, item.tokenSymbol)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {new Date(item.settledAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {shortenTxHash(item.txHash)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Counter({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="font-mono text-sm font-semibold text-slate-900 tabular-nums">{value}</dd>
    </div>
  );
}

/** The contract's own counters for this wallet: readable by anyone, no backend trust needed. */
function OnChainRecord({ data }: { data: OnChainReputation }) {
  return (
    <section aria-labelledby="onchain-record" className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex items-start gap-2.5">
        <Link2 className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <h2 id="onchain-record" className="text-sm font-semibold text-slate-900">
            Recorded on the blockchain
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Kept by the escrow contract itself and tied to this wallet, so it moves with the wallet and anyone can check it.
            Contract <span className="font-mono break-all">{data.contract}</span> · chain {data.chainId}
          </p>
        </div>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">As a developer</h3>
          <dl className="mt-1 divide-y divide-slate-100">
            <Counter label="Features delivered" value={data.developer.featuresDelivered} />
            <Counter label="Features paid" value={data.developer.featuresPaid} />
            <Counter label="Disputes won" value={data.developer.disputesWon} />
            <Counter label="Disputes lost" value={data.developer.disputesLost} />
          </dl>
        </div>
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">As a client</h3>
          <dl className="mt-1 divide-y divide-slate-100">
            <Counter label="Projects funded" value={data.client.projectsFunded} />
            <Counter label="Features paid on time" value={data.client.featuresPaidOnTime} />
            <Counter label="Disputes opened" value={data.client.disputesOpened} />
            <Counter label="Disputes lost" value={data.client.disputesLost} />
          </dl>
        </div>
      </div>
    </section>
  );
}

const OUTCOME_LABEL: Record<ReviewerHistory['decisions'][number]['outcome'], string> = {
  paid_developer: 'Paid developer',
  refunded_client: 'Refunded client',
  no_decision_fallback: 'No decision in 7 days (fallback applied)',
  closed: 'Closed',
};

/** SRS FR-7.8: a reviewer's public decision history. Outcomes and timing only. */
/** Projects both sides ended early by agreement, with the split (FR-6.3). Amounts only. */
function EndedEarly({ items }: { items: NonNullable<WalletRecordSummary['endedEarly']> }) {
  return (
    <section aria-labelledby="ended-early" className="space-y-3">
      <h2 id="ended-early" className="text-lg font-semibold text-slate-900">
        Ended early by agreement
      </h2>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-medium text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-2.5">Escrow</th>
              <th scope="col" className="px-4 py-2.5">Role</th>
              <th scope="col" className="px-4 py-2.5 text-right">To developer</th>
              <th scope="col" className="px-4 py-2.5 text-right">Back to client</th>
              <th scope="col" className="px-4 py-2.5">Ended</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((e) => (
              <tr key={`${e.reference}-${e.endedAt}`} className="hover:bg-slate-50/80 transition-colors">
                <td className="px-4 py-2.5 font-mono text-xs text-slate-800">{e.reference}</td>
                <td className="px-4 py-2.5 capitalize text-slate-700">{e.role}</td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                  {formatTokenAmount(e.developerAmount, e.tokenSymbol)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                  {e.clientAmount === null ? '—' : formatTokenAmount(e.clientAmount, e.tokenSymbol)}
                </td>
                <td className="px-4 py-2.5 text-slate-600" suppressHydrationWarning>
                  {new Date(e.endedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  {e.txHash && <span className="ml-2 font-mono text-xs text-slate-500">{shortenTxHash(e.txHash)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReviewerDecisions({ data }: { data: ReviewerHistory }) {
  const s = data.summary;
  return (
    <section aria-labelledby="reviewer-decisions" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="reviewer-decisions" className="text-lg font-semibold text-slate-900">
          Reviewer decision history
        </h2>
        <span className="text-xs text-slate-500">
          Outcomes and timing only. Disputed checks, reasons and evidence stay private.
        </span>
      </div>
      <dl className="stagger grid grid-cols-2 sm:grid-cols-5 rounded-xl border border-slate-200 overflow-hidden divide-x divide-slate-200 bg-white [&>div]:transition-colors [&>div:hover]:bg-slate-50">
        {[
          ['Decisions', s.decided],
          ['Paid developer', s.paidDeveloper],
          ['Refunded client', s.refundedClient],
          ['Missed 7-day deadline', s.missedDeadline],
          ['Average time to decide', s.averageDaysToDecide === null ? '—' : `${s.averageDaysToDecide} days`],
        ].map(([label, value]) => (
          <div key={label as string} className="p-4">
            <dt className="text-xs font-medium text-slate-500">{label}</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {s.open > 0 && (
        <p className="text-xs text-slate-500">
          {s.open} dispute{s.open === 1 ? '' : 's'} waiting for a decision.
        </p>
      )}
      {data.decisions.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white px-5 py-6 text-center text-sm text-slate-500">
          No disputes decided yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[560px] text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Escrow reference</th>
                <th className="py-3 px-4">Outcome</th>
                <th className="py-3 px-4">Decided</th>
                <th className="py-3 px-4 text-right">Time taken</th>
                <th className="py-3 px-4">Tx hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {data.decisions.map((d, i) => (
                <tr key={`${d.reference}-${i}`} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3 px-4 font-mono text-xs text-slate-900 whitespace-nowrap">{d.reference}</td>
                  <td className="py-3 px-4 text-slate-700">{OUTCOME_LABEL[d.outcome]}</td>
                  <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                    {d.decidedAt
                      ? new Date(d.decidedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                      : '—'}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                    {d.daysToDecide === null ? '—' : `${d.daysToDecide} days`}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                    {d.txHash ? shortenTxHash(d.txHash) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
