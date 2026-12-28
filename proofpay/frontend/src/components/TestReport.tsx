'use client';

import { Check, ChevronDown, X } from 'lucide-react';
import { useState } from 'react';
import { TestReport as TestReportType } from '../lib/types';
import { CopyButton } from './ui/CopyButton';
import { ProgressBar } from './ui/ProgressBar';

export function TestReport({ report }: { report: TestReportType }) {
  const [openChecks, setOpenChecks] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const check of report.checks) {
      if (!check.passed) initial[check.checkId] = true;
    }
    return initial;
  });

  const toggle = (id: string) =>
    setOpenChecks((prev) => ({ ...prev, [id]: !prev[id] }));

  const passedCount = report.checks.filter((c) => c.passed).length;

  return (
    <section className="animate-enter rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-5 py-4 border-b border-slate-200 bg-slate-50/70">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Automated test report
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Commit <span className="font-mono text-slate-800">{report.commitHash}</span>
            <CopyButton value={report.commitHash} label="Copy commit" />
            <span aria-hidden="true"> · </span>
            {passedCount} of {report.checks.length} checks passed
            <span aria-hidden="true"> · </span>
            <span className="tabular-nums">
              {(report.totalDurationMs / 1000).toFixed(1)}s runtime
            </span>
          </p>
        </div>
        <span
          className={`animate-pop inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ring-1 ring-inset ${
            report.overallPassed ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-amber-50 text-amber-700 ring-amber-200'
          }`}
        >
          {report.overallPassed ? (
            <Check className="w-4 h-4" aria-hidden="true" />
          ) : (
            <X className="w-4 h-4" aria-hidden="true" />
          )}
          {report.overallPassed ? 'All checks passed' : 'Tests failed'}
        </span>
      </div>

      <div className="px-5 pt-3">
        <ProgressBar
          value={passedCount}
          max={report.checks.length}
          segments={report.checks.map((c) => (c.passed ? 'done' : 'fail'))}
          label={`${passedCount} of ${report.checks.length} checks passed`}
        />
      </div>

      <div className="stagger divide-y divide-slate-200">
        {report.checks.map((check) => {
          const isOpen = Boolean(openChecks[check.checkId]);
          return (
            <div key={check.checkId}>
              <button
                type="button"
                onClick={() => toggle(check.checkId)}
                className="flex w-full items-start justify-between gap-4 px-5 py-3.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                aria-expanded={isOpen}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        check.passed ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {check.passed ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {check.passed ? 'Pass' : 'Fail'}
                    </span>
                    <span className="font-mono text-sm font-medium text-slate-900">
                      {check.name}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{check.summary}</p>
                </div>

                <div className="flex items-center gap-3 shrink-0 pt-0.5">
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {(check.durationMs / 1000).toFixed(2)}s
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </div>
              </button>

              {/* Log slides open and closed */}
              <div
                className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                  isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="overflow-hidden" aria-hidden={!isOpen}>
                  <div className="px-5 pb-4">
                    <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
                      {check.logOutput}
                    </pre>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span suppressHydrationWarning>
          Ran {new Date(report.executedAt).toLocaleString('en-US')}
        </span>
        <span className="font-mono break-all">Runner signature: {report.runnerSignature}</span>
        {report.reportHash && (
          <span className="w-full font-mono break-all">
            Report hash (recorded on-chain): {report.reportHash}
            <CopyButton value={report.reportHash} label="Copy report hash" />
            {report.reportUri?.startsWith('ipfs://') && (
              <>
                {' · '}
                <a
                  href={`https://ipfs.io/ipfs/${report.reportUri.slice('ipfs://'.length)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-700 hover:underline"
                >
                  Full report on IPFS
                </a>
              </>
            )}
          </span>
        )}
      </div>
    </section>
  );
}
