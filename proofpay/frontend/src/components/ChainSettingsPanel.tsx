'use client';

import { KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatBps } from '@/lib/contract';
import { ChainSettingsInfo } from '@/lib/types';

/**
 * Read-only view of what the contract enforces (NFR-9, SRS 5.6 rule 6, SRS 9):
 * fees for new projects with their caps, and the attester key with any
 * announced change. Changing them is done by the contract owner's wallet
 * (contracts/scripts/attester.ts, setPlatformFee, setDisputeFee); a new
 * attester only takes effect after the public delay.
 */
export function ChainSettingsPanel() {
  const [s, setS] = useState<ChainSettingsInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getChainSettings().then(setS, (err: unknown) =>
      setError(err instanceof Error ? err.message : 'Unable to read the contract settings.')
    );
  }, []);

  const hours = (sec?: number) => (sec ? `${Math.round(sec / 3600)} hours` : '');

  return (
    <section aria-labelledby="chain-settings-heading" className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
      <div className="flex items-start gap-3">
        <KeyRound className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" aria-hidden="true" />
        <div>
          <h2 id="chain-settings-heading" className="text-base font-semibold text-slate-900">
            Fees and test attester
          </h2>
          <p className="text-sm text-slate-600">
            Set in the contract. Changes apply only to projects created afterwards; escrowed funds are never affected.
          </p>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {s && (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <div>
            <dt className="text-xs font-medium text-slate-500">Platform fee</dt>
            <dd className="text-slate-900">
              {formatBps(s.platformFeeBps)} of each payment to a developer (cap {formatBps(s.maxPlatformFeeBps)})
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Dispute fee</dt>
            <dd className="text-slate-900">
              {formatBps(s.disputeFeeBps)} of the disputed feature, paid by a client who opens a dispute; returned unless the reviewer rules against them (cap {formatBps(s.maxDisputeFeeBps)})
            </dd>
          </div>
          {s.chainEnabled && s.attester && (
            <>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Test attester (signs test results)</dt>
                <dd className="font-mono text-xs text-slate-900 break-all">{s.attester}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Attester change</dt>
                <dd className="text-slate-900">
                  {s.pendingAttester ? (
                    <>
                      <span className="font-mono text-xs break-all">{s.pendingAttester}</span> announced; it can take effect from{' '}
                      {new Date((s.attesterChangeAvailableAt ?? 0) * 1000).toLocaleString('en-US')}.
                    </>
                  ) : (
                    <>None announced. A new key only takes effect {hours(s.attesterChangeDelaySeconds)} after it is announced.</>
                  )}
                </dd>
              </div>
            </>
          )}
        </dl>
      )}
    </section>
  );
}
