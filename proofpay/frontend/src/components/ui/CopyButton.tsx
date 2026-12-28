'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** Small icon button that copies a value and confirms with a check mark. */
export function CopyButton({ value, label = 'Copy', className = '' }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard blocked: nothing to do */
    }
  };

  return (
    <button
      type="button"
      onClick={(e) => void copy(e)}
      aria-label={copied ? 'Copied' : `${label}: ${value}`}
      title={copied ? 'Copied' : label}
      className={`relative inline-flex items-center justify-center rounded p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer align-middle ${className}`}
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-emerald-600 animate-pop" aria-hidden="true" />
      ) : (
        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
      )}
      {copied && (
        <span className="animate-pop pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium text-white whitespace-nowrap">
          Copied
        </span>
      )}
    </button>
  );
}
