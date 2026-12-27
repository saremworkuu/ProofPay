'use client';

import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { DEMO_WALLETS } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { UserRole } from '../lib/types';

const ROLE_OPTIONS = [
  { role: UserRole.Client, label: 'Client (Maya)', wallet: DEMO_WALLETS.client },
  { role: UserRole.Developer, label: 'Developer (Daniel)', wallet: DEMO_WALLETS.developer },
  { role: UserRole.Reviewer, label: 'Reviewer (Elena)', wallet: DEMO_WALLETS.reviewer },
  { role: UserRole.Admin, label: 'Admin', wallet: DEMO_WALLETS.admin },
];

export function RoleToolbar({ onChanged }: { onChanged?: () => void }) {
  const { user, session, signInWithDemoWallet, resetAllDemoData } = useAuth();
  const [busy, setBusy] = useState(false);

  const handleSwitch = async (wallet: string) => {
    setBusy(true);
    await signInWithDemoWallet(wallet);
    setBusy(false);
    onChanged?.();
  };

  const handleReset = async () => {
    setBusy(true);
    await resetAllDemoData();
    setBusy(false);
    onChanged?.();
  };

  return (
    <div className="border-b border-slate-200 bg-slate-100/70">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-slate-600">
          <span className="font-medium text-slate-800 whitespace-nowrap">
            Testnet preview (no real money)
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="whitespace-nowrap">Switch account:</span>
          <div className="inline-flex flex-wrap items-center gap-1" role="group" aria-label="Switch preview role">
            {ROLE_OPTIONS.map((opt) => {
              const active =
                session.wallet?.toLowerCase() === opt.wallet.toLowerCase();
              return (
                <button
                  key={opt.role}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSwitch(opt.wallet)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-200/80'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {user && (
            <span className="hidden sm:inline text-slate-500 whitespace-nowrap">
              Viewing as {user.displayName} ({user.role})
            </span>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset sample data
          </button>
        </div>
      </div>
    </div>
  );
}
