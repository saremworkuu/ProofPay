'use client';

import { useState } from 'react';
import { Feature } from '../lib/types';

export function DisputeForm({
  feature,
  onSubmit,
  submitting = false,
  error,
}: {
  feature: Feature;
  onSubmit: (data: {
    checkId: string;
    reason: string;
    evidenceUrl?: string;
  }) => Promise<void>;
  submitting?: boolean;
  error?: string | null;
}) {
  const [checkId, setCheckId] = useState(feature.checks[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!checkId) {
      setLocalError('Choose one named check to dispute.');
      return;
    }
    if (reason.trim().length < 20) {
      setLocalError('Please explain the issue in at least 20 characters.');
      return;
    }
    await onSubmit({
      checkId,
      reason: reason.trim(),
      evidenceUrl: evidenceUrl.trim() || undefined,
    });
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
    >
      <div>
        <h2 className="text-lg font-semibold text-slate-900">
          Dispute one named check
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Disputes are scoped strictly to a single agreed automated check so the reviewer can make a clear, fast ruling.
        </p>
      </div>

      <fieldset className="space-y-2.5">
        <legend className="text-sm font-medium text-slate-800 mb-1">
          Select the check you are disputing
        </legend>
        <div className="divide-y divide-slate-200 rounded-md border border-slate-200">
          {feature.checks.map((check) => {
            const reportRow = feature.latestReport?.checks.find(
              (r) => r.checkId === check.id
            );
            const selected = checkId === check.id;
            return (
              <label
                key={check.id}
                className={`flex items-start gap-3 p-3.5 cursor-pointer transition-colors ${
                  selected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="disputedCheck"
                  value={check.id}
                  checked={selected}
                  onChange={() => setCheckId(check.id)}
                  className="mt-1 h-4 w-4 accent-blue-700"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium text-slate-900">
                      {check.name}
                    </span>
                    {reportRow && (
                      <span
                        className={`text-xs font-medium ${
                          reportRow.passed ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {reportRow.passed ? 'Passed in report' : 'Failed in report'}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm text-slate-600">
                    {check.description}
                  </p>
                </div>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div>
        <label
          htmlFor="dispute-reason"
          className="block text-sm font-medium text-slate-800 mb-1.5"
        >
          What specifically disagrees with this check?
        </label>
        <textarea
          id="dispute-reason"
          rows={4}
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Describe the exact input, expected output, and observed output for this single check."
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        />
      </div>

      <div>
        <label
          htmlFor="dispute-evidence"
          className="block text-sm font-medium text-slate-800 mb-1.5"
        >
          Link to issue, commit, or screenshot (optional)
        </label>
        <input
          id="dispute-evidence"
          type="url"
          value={evidenceUrl}
          onChange={(e) => setEvidenceUrl(e.target.value)}
          placeholder="https://github.com/org/repo/issues/42"
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        />
      </div>

      {(localError || error) && (
        <p className="text-sm text-red-700" role="alert">
          {localError || error}
        </p>
      )}

      <div className="flex items-center justify-end gap-3 pt-2">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-red-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50 transition-colors cursor-pointer min-h-[44px]"
        >
          {submitting ? 'Opening dispute…' : 'Open dispute'}
        </button>
      </div>
    </form>
  );
}
