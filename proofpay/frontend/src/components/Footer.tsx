'use client';

import { DEMO_WALLETS } from '../lib/api';
import { IS_BACKEND } from '../lib/config';
import { Link } from '../lib/router';

export function Footer() {
  return (
    <footer className="mt-16 border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-display text-base font-bold text-slate-900">ProofPay</p>
          <p className="mt-1 text-sm text-slate-500">
            Testnet only. No real money is deposited or moved.
          </p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
          <Link href="/projects" className="hover:text-slate-900">
            Projects
          </Link>
          <Link href="/projects/new" className="hover:text-slate-900">
            New project
          </Link>
          <Link href="/reviewer" className="hover:text-slate-900">
            Reviewer queue
          </Link>
          {!IS_BACKEND && (
            <Link href={`/records/${DEMO_WALLETS.developer}`} className="hover:text-slate-900">
              Public records
            </Link>
          )}
          <Link href="/admin" className="hover:text-slate-900">
            Admin
          </Link>
        </nav>
      </div>
    </footer>
  );
}
