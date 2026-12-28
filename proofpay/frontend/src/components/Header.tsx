'use client';

import { Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEMO_WALLETS } from '../lib/api';
import { IS_BACKEND } from '../lib/config';
import { useAuth } from '../lib/auth-context';
import { useI18n } from '../lib/i18n';
import { LanguageSwitch } from './LanguageSwitch';
import { Link, useRouter } from '../lib/router';
import { NotificationBell } from './NotificationBell';
import { WalletButton } from './WalletButton';

export function Header() {
  const { pathname } = useRouter();
  const { session } = useAuth();
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => setMobileOpen(false), [pathname]);

  const navItems = [
    { href: '/projects', label: t('nav.projects') },
    { href: '/reviewer', label: t('nav.reviewer') },
    {
      // Mock mode falls back to a demo record; with the backend, sign in to see yours.
      href: session.wallet
        ? `/records/${session.wallet}`
        : IS_BACKEND
          ? '/sign-in'
          : `/records/${DEMO_WALLETS.developer}`,
      label: t('nav.records'),
      matchPrefix: '/records',
    },
    { href: '/profile', label: t('nav.profile') },
  ];

  const isActive = (item: (typeof navItems)[number]) => {
    const prefix = item.matchPrefix ?? item.href;
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  };

  return (
    <header
      className={`sticky top-0 z-40 border-b bg-white/80 backdrop-blur-md transition-shadow duration-300 ${
        scrolled ? 'border-slate-200 shadow-[0_4px_20px_-12px_rgb(15_23_42/0.25)]' : 'border-slate-200/70'
      }`}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 h-16">
        {/* Zone 1: Single text element wordmark */}
        <Link
          href="/"
          className="group inline-flex items-center gap-2 font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          <span
            aria-hidden="true"
            className="grid h-7 w-7 place-items-center rounded-lg bg-slate-900 text-white text-sm transition-transform duration-300 group-hover:rotate-[-8deg] group-hover:scale-105"
          >
            ✓
          </span>
          ProofPay
        </Link>

        {/* Zone 2: 5 concise single-line nav links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-1 rounded-full bg-slate-100/80 p-1 text-sm font-medium text-slate-600"
        >
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item) ? 'page' : undefined}
              className={`whitespace-nowrap shrink-0 rounded-full px-4 py-1.5 ${
                isActive(item)
                  ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200'
                  : 'hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {/* Zone 3: 1 primary action (+ mobile menu toggle on small screens) */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:block">
            <LanguageSwitch />
          </div>
          <NotificationBell />
          <div className="hidden md:block">
            <WalletButton />
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center rounded-md border border-slate-300 p-2 text-slate-700 hover:bg-slate-50 min-h-[44px] min-w-[44px] cursor-pointer"
            aria-label={mobileOpen ? t('nav.closeMenu') : t('nav.openMenu')}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden animate-enter border-t border-slate-200 bg-white px-4 pb-5 pt-3">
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
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <WalletButton />
            <LanguageSwitch />
          </div>
        </div>
      )}
    </header>
  );
}
