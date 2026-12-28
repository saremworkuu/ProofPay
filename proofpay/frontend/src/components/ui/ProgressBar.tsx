'use client';

/** Thin progress bar that grows in. `segments` draws one block per item instead of a smooth bar. */
export function ProgressBar({
  value,
  max,
  tone = 'emerald',
  segments,
  label,
  className = '',
}: {
  value: number;
  max: number;
  tone?: 'emerald' | 'blue' | 'amber' | 'red';
  segments?: Array<'done' | 'fail' | 'todo'>;
  label?: string;
  className?: string;
}) {
  const fill = {
    emerald: 'bg-emerald-500',
    blue: 'bg-blue-600',
    amber: 'bg-amber-500',
    red: 'bg-red-500',
  }[tone];

  if (segments && segments.length > 0) {
    return (
      <div className={`flex gap-1 ${className}`} role="img" aria-label={label}>
        {segments.map((s, i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-full bar-grow ${
              s === 'done' ? 'bg-emerald-500' : s === 'fail' ? 'bg-amber-500' : 'bg-slate-200'
            }`}
            style={{ animationDelay: `${i * 60}ms` }}
          />
        ))}
      </div>
    );
  }

  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      className={`h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 ${className}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-label={label}
    >
      <div className={`h-full rounded-full bar-grow ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
