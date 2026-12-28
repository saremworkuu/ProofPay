'use client';

import { Check, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useState } from 'react';
import { TestReport as TestReportType } from '../lib/types';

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
    <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-5 py-4 border-b border-slate-200 bg-slate-50/70">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Automated test report
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Commit <span className="font-mono text-slate-800">{report.commitHash}</span>
            <span aria-hidden="true"> · </span>
            {passedCount} of {report.checks.length} checks passed
            <span aria-hidden="true"> · </span>
            <span className="tabular-nums">
              {(report.totalDurationMs / 1000).toFixed(1)}s runtime
            </span>
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 text-sm font-medium ${
            report.overallPassed ? 'text-emerald-700' : 'text-amber-700'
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

      <div className="divide-y divide-slate-200">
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
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="px-5 pb-4">
                  <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
                    {check.logOutput}
                  </pre>
                </div>
              )}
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
