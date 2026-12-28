'use client';

import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { DEMO_WALLETS } from '../lib/api';
import { IS_BACKEND } from '../lib/config';
import { useAuth } from '../lib/auth-context';
import { Link, useRouter } from '../lib/router';
import { NotificationBell } from './NotificationBell';
import { WalletButton } from './WalletButton';

export function Header() {
  const { pathname } = useRouter();
  const { session } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { href: '/projects', label: 'Projects' },
    { href: '/reviewer', label: 'Reviewer' },
    {
      // Mock mode falls back to a demo record; with the backend, sign in to see yours.
      href: session.wallet
        ? `/records/${session.wallet}`
        : IS_BACKEND
          ? '/sign-in'
          : `/records/${DEMO_WALLETS.developer}`,
      label: 'Records',
      matchPrefix: '/records',
    },
    { href: '/profile', label: 'Profile' },
  ];

  const isActive = (item: (typeof navItems)[number]) => {
    const prefix = item.matchPrefix ?? item.href;
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 h-16">
        {/* Zone 1: Single text element wordmark */}
        <Link
          href="/"
          className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          ProofPay
        </Link>

        {/* Zone 2: 5 concise single-line nav links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
        >
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`whitespace-nowrap shrink-0 transition-colors py-1 border-b-2 ${
                isActive(item)
                  ? 'text-slate-900 border-blue-700'
                  : 'border-transparent hover:text-slate-900 hover:border-slate-300'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {/* Zone 3: 1 primary action (+ mobile menu toggle on small screens) */}
        <div className="flex items-center gap-2 shrink-0">
          <NotificationBell />
          <div className="hidden md:block">
            <WalletButton />
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center rounded-md border border-slate-300 p-2 text-slate-700 hover:bg-slate-50 min-h-[44px] min-w-[44px] cursor-pointer"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 pb-5 pt-3">
          <nav aria-label="Mobile" className="flex flex-col divide-y divide-slate-100">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`py-3 text-base font-medium min-h-[44px] flex items-center ${
                  isActive(item) ? 'text-blue-700' : 'text-slate-800'
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4 pt-3 border-t border-slate-100">
            <WalletButton />
          </div>
        </div>
      )}
    </header>
  );
}
