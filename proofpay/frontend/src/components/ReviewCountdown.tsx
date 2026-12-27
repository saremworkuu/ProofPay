'use client';

import { Clock } from 'lucide-react';
import { useEffect, useState } from 'react';

function formatRemaining(targetMs: number, nowMs: number): {
  expired: boolean;
  label: string;
} {
  const diff = targetMs - nowMs;
  if (diff <= 0) {
    return { expired: true, label: '0d 0h 0m remaining' };
  }
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const minutes = Math.floor((diff % 3_600_000) / 60_000);
  return {
    expired: false,
    label: `${days}d ${hours}h ${minutes}m remaining`,
  };
}

export function ReviewCountdown({
  endsAt,
  reviewWindowDays,
  onFastForward,
  allowFastForward = false,
}: {
  endsAt: string;
  reviewWindowDays: number;
  onFastForward?: () => void;
  allowFastForward?: boolean;
}) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const targetMs = new Date(endsAt).getTime();
  const { expired, label } =
    now === null ? { expired: false, label: 'Calculating time remaining...' } : formatRemaining(targetMs, now);

  return (
    <div className="rounded-lg border border-slate-200 bg-white px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="flex items-start gap-3">
        <Clock
          className={`w-4 h-4 mt-0.5 shrink-0 ${
            expired ? 'text-emerald-700' : 'text-blue-700'
          }`}
          aria-hidden="true"
        />
        <div>
          <p className="text-sm font-semibold text-slate-900">
            {expired
              ? 'Review window has ended'
              : `${reviewWindowDays}-day review window is open`}
          </p>
          <p className="mt-0.5 text-sm text-slate-600 tabular-nums" suppressHydrationWarning>
            {expired
              ? 'The developer can now release payment for this passed feature.'
              : now === null
                ? label
                : `${label} · Ends ${new Date(endsAt).toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}`}
          </p>
        </div>
      </div>

      {!expired && allowFastForward && onFastForward && (
        <button
          type="button"
          onClick={onFastForward}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
        >
          Simulate window end
        </button>
      )}
    </div>
  );
}
