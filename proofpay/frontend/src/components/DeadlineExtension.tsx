'use client';

import { CalendarClock } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Feature, FeatureState, Project, ProjectState } from '@/lib/types';

/**
 * SRS FR-6.4: the developer asks for a later deadline for one unfinished
 * feature; the client accepts or refuses. Accepting moves the deadline, and
 * with it the date the client could reclaim the funds.
 */
export function DeadlineExtension({
  project,
  feature,
  wallet,
  onChanged,
}: {
  project: Project;
  feature: Feature;
  wallet: string | null;
  onChanged: (message: string) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const w = wallet?.toLowerCase() ?? '';
  const isClient = project.clientWallet.toLowerCase() === w;
  const isDeveloper = project.developerWallet.toLowerCase() === w;
  const funded = project.state === ProjectState.Funded || project.state === ProjectState.Active;
  const unfinished = feature.state === FeatureState.Pending || feature.state === FeatureState.SubmittedFailed;
  const request = feature.extensionRequest ?? null;

  if (!funded || !unfinished || (!isClient && !isDeveloper)) return null;
  if (isClient && !request) return null;

  const fmt = (iso: string) =>
    new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

  const run = async (action: () => Promise<unknown>, done: string) => {
    if (!wallet) return;
    setError(null);
    setBusy(true);
    try {
      await action();
      setOpen(false);
      setReason('');
      await onChanged(done);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  // Earliest choosable day: the day after the current deadline.
  const minDate = new Date(new Date(feature.deadline).getTime() + 86_400_000).toISOString().slice(0, 10);

  return (
    <section
      aria-labelledby="extension-heading"
      className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 space-y-3"
    >
      <div className="flex items-start gap-3">
        <CalendarClock className="w-5 h-5 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <h2 id="extension-heading" className="text-base font-semibold text-slate-900">
            {request ? 'Request for more time' : 'Need more time?'}
          </h2>
          {request ? (
            <p className="text-sm text-slate-700">
              {isClient ? 'The developer asks' : 'You asked'} to move the deadline from{' '}
              <span className="font-medium">{fmt(feature.deadline)}</span> to{' '}
              <span className="font-medium">{fmt(request.newDeadline)}</span>.
              {request.reason && (
                <>
                  {' '}
                  Reason: <span className="italic">“{request.reason}”</span>
                </>
              )}
            </p>
          ) : (
            <p className="text-sm text-slate-600">
              Ask the client for a later deadline. Until they accept, the current deadline stays.
            </p>
          )}
          {request && isClient && (
            <p className="text-xs text-slate-500">
              If you accept, you can only reclaim this feature&apos;s funds after the new deadline plus the{' '}
              {project.gracePeriodDays}-day grace period.
            </p>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      {isClient && request && (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(
                () => api.respondDeadlineExtension(wallet!, project.id, feature.id, true),
                `New deadline accepted: ${fmt(request.newDeadline)}.`
              )
            }
            className="rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
          >
            Accept new deadline
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(
                () => api.respondDeadlineExtension(wallet!, project.id, feature.id, false),
                'Request refused. The original deadline stays.'
              )
            }
            className="rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer min-h-[44px]"
          >
            Keep the current deadline
          </button>
        </div>
      )}

      {isDeveloper && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer min-h-[44px]"
        >
          {request ? 'Change the request' : 'Ask for more time'}
        </button>
      )}

      {isDeveloper && open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            // End of the chosen day, local time.
            const newDeadline = new Date(`${date}T23:59:00`).toISOString();
            void run(
              () => api.requestDeadlineExtension(wallet!, project.id, feature.id, newDeadline, reason),
              'Request sent. The client will be notified.'
            );
          }}
          className="grid gap-3 sm:grid-cols-2"
        >
          <div>
            <label htmlFor="ext-date" className="block text-xs font-medium text-slate-700 mb-1.5">
              New deadline
            </label>
            <input
              id="ext-date"
              type="date"
              required
              min={minDate}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label htmlFor="ext-reason" className="block text-xs font-medium text-slate-700 mb-1.5">
              Reason (optional)
            </label>
            <input
              id="ext-reason"
              type="text"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. waiting for API keys from the client"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div className="sm:col-span-2 flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={busy || !date}
              className="rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
            >
              {busy ? 'Sending…' : 'Send request'}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 cursor-pointer min-h-[44px]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
