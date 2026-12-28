'use client';

import { ChevronDown, LogOut, User } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../lib/auth-context';
import { Link, useRouter } from '../lib/router';
import { shortenWallet } from '../lib/wallet';

export function WalletButton() {
  const { session, user, signOut } = useAuth();
  const { t } = useI18n();
  const { navigate } = useRouter();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  if (!session.wallet) {
    return (
      <Link
        href="/sign-in"
        className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
      >
        {t('wallet.signIn')}
      </Link>
    );
  }

  return (
    <div className="relative shrink-0" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer"
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <span className="font-mono text-xs tabular-nums">
          {shortenWallet(session.wallet, 4)}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-60 rounded-lg border border-slate-200 bg-white py-2 shadow-lg z-50"
        >
          <div className="px-4 py-2 border-b border-slate-100">
            <p className="text-sm font-semibold text-slate-900 truncate">
              {user?.displayName ?? 'Unnamed account'}
            </p>
            <p className="text-xs text-slate-500 mt-0.5 capitalize">
              {user?.role ?? 'Not onboarded'} · Testnet
            </p>
          </div>
          <div className="py-1">
            <Link
              href="/profile"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 hover:text-slate-900"
            >
              <User className="w-4 h-4 text-slate-400" aria-hidden="true" />
              {t('wallet.profile')}
            </Link>
            <Link
              href={`/records/${session.wallet}`}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 hover:text-slate-900"
            >
              <span className="w-4 h-4 inline-flex items-center justify-center text-slate-400 font-mono text-xs">
                R
              </span>
              {t('wallet.record')}
            </Link>
          </div>
          <div className="pt-1 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                signOut();
                navigate('/sign-in');
              }}
              className="flex w-full items-center gap-2.5 px-4 py-2 text-sm text-red-700 hover:bg-red-50 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              {t('wallet.signOut')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
