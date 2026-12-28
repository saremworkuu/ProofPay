'use client';

import {
  AlertTriangle,
  Check,
  Clock,
  RotateCcw,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import { DisputeStatus, FeatureState, ProjectState } from '../lib/types';

type AnyStatus = ProjectState | FeatureState | DisputeStatus;

interface StyleConfig {
  text: string;
  label: string;
  icon: 'check' | 'clock' | 'alert' | 'scale' | 'refund' | 'shield' | 'x';
}

const STATUS_MAP: Record<AnyStatus, StyleConfig> = {
  // Project states
  [ProjectState.Draft]: { text: 'text-slate-600', label: 'Draft', icon: 'clock' },
  [ProjectState.Agreed]: { text: 'text-blue-700', label: 'Agreed', icon: 'shield' },
  [ProjectState.Funded]: { text: 'text-blue-700', label: 'Funded', icon: 'shield' },
  [ProjectState.Active]: { text: 'text-blue-700', label: 'Active', icon: 'clock' },
  [ProjectState.Completed]: { text: 'text-emerald-700', label: 'Completed', icon: 'check' },
  [ProjectState.Cancelled]: { text: 'text-red-700', label: 'Cancelled', icon: 'x' },

  // Feature states
  [FeatureState.Pending]: { text: 'text-slate-600', label: 'Pending', icon: 'clock' },
  [FeatureState.SubmittedFailed]: {
    text: 'text-amber-700',
    label: 'Submitted (tests failed)',
    icon: 'alert',
  },
  [FeatureState.Passed]: { text: 'text-emerald-700', label: 'Passed', icon: 'check' },
  [FeatureState.Disputed]: { text: 'text-red-700', label: 'Disputed', icon: 'scale' },
  [FeatureState.Paid]: { text: 'text-emerald-700', label: 'Paid', icon: 'check' },
  [FeatureState.Refunded]: { text: 'text-red-700', label: 'Refunded', icon: 'refund' },
  [FeatureState.Reclaimed]: { text: 'text-amber-700', label: 'Reclaimed', icon: 'refund' },
  [FeatureState.Cancelled]: { text: 'text-slate-600', label: 'Closed early', icon: 'x' },

  // Dispute states
  [DisputeStatus.Open]: { text: 'text-red-700', label: 'Open', icon: 'scale' },
  [DisputeStatus.ResolvedPayDeveloper]: {
    text: 'text-emerald-700',
    label: 'Paid developer',
    icon: 'check',
  },
  [DisputeStatus.ResolvedRefundClient]: {
    text: 'text-amber-700',
    label: 'Refunded client',
    icon: 'refund',
  },
  [DisputeStatus.TimedOutPayDeveloper]: {
    text: 'text-emerald-700',
    label: 'No decision: fallback paid developer',
    icon: 'clock',
  },
  [DisputeStatus.TimedOutNoDecision]: {
    text: 'text-amber-700',
    label: 'No decision: back to tests failed',
    icon: 'clock',
  },
  [DisputeStatus.ClosedByMutualCancel]: {
    text: 'text-slate-600',
    label: 'Closed (project ended early)',
    icon: 'x',
  },
};

function StatusIcon({ type }: { type: StyleConfig['icon'] }) {
  const cls = 'w-3.5 h-3.5 shrink-0';
  switch (type) {
    case 'check':
      return <Check className={cls} aria-hidden="true" />;
    case 'clock':
      return <Clock className={cls} aria-hidden="true" />;
    case 'alert':
      return <AlertTriangle className={cls} aria-hidden="true" />;
    case 'scale':
      return <Scale className={cls} aria-hidden="true" />;
    case 'refund':
      return <RotateCcw className={cls} aria-hidden="true" />;
    case 'shield':
      return <ShieldCheck className={cls} aria-hidden="true" />;
    case 'x':
      return <X className={cls} aria-hidden="true" />;
  }
}

export function StatusBadge({
  status,
  className = '',
}: {
  status: AnyStatus;
  className?: string;
}) {
  const cfg = STATUS_MAP[status] ?? {
    text: 'text-slate-700',
    label: String(status),
    icon: 'clock',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap ${cfg.text} ${className}`}
    >
      <StatusIcon type={cfg.icon} />
      <span>{cfg.label}</span>
    </span>
  );
}
