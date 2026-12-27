'use client';

import { Link } from '@/lib/router';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 py-20 text-center space-y-4">
      <h1 className="font-display text-3xl font-bold text-slate-900">
        Page not found
      </h1>
      <p className="text-sm text-slate-600">
        No ProofPay page matches this address.
      </p>
      <Link
        href="/"
        className="inline-flex items-center justify-center rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
      >
        Go home
      </Link>
    </div>
  );
}
