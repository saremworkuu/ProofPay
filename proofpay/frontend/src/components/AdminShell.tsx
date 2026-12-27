'use client';

import {
  ArrowLeft,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { Link, useRouter } from '@/lib/router';
import { UserRole } from '@/lib/types';
import { shortenWallet } from '@/lib/wallet';

const NAV_ITEMS = [
  { href: '/admin', label: 'Overview', icon: LayoutDashboard, exact: true },
  { href: '/admin/reviewers', label: 'Reviewers', icon: Users, exact: false },
  { href: '/admin/projects', label: 'Projects', icon: FolderKanban, exact: false },
  { href: '/admin/disputes', label: 'Disputes', icon: Scale, exact: false },
  { href: '/admin/controls', label: 'Controls', icon: SlidersHorizontal, exact: false },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { pathname, navigate } = useRouter();
  const { user, session, loading, signOut } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isSignInPage = pathname === '/admin/sign-in';
  const isAdmin = user?.role === UserRole.Admin;

  const isActive = (item: (typeof NAV_ITEMS)[number]) =>
    item.exact
      ? pathname === item.href
      : pathname === item.href || pathname.startsWith(`${item.href}/`);

  const handleSignOut = () => {
    signOut();
    navigate('/admin/sign-in');
  };

  if (isSignInPage) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 sm:px-6 h-16">
            <Link
              href="/admin/sign-in"
              className="flex items-center gap-2 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap"
            >
              <ShieldCheck className="w-5 h-5 text-blue-700" aria-hidden="true" />
              ProofPay Admin
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Back to main site
            </Link>
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 py-4 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
            <span>ProofPay Governance Console · Testnet only</span>
            <span>Admins have no access to escrowed funds</span>
          </div>
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top admin bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white">
        <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen((prev) => !prev)}
              className="lg:hidden inline-flex items-center justify-center rounded-md border border-slate-300 p-2 text-slate-700 hover:bg-slate-50 min-h-[40px] min-w-[40px] cursor-pointer"
              aria-label={drawerOpen ? 'Close admin menu' : 'Open admin menu'}
              aria-expanded={drawerOpen}
            >
              {drawerOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <Link
              href="/admin"
              className="flex items-center gap-2 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap"
            >
              <ShieldCheck className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
              <span>ProofPay Admin</span>
            </Link>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/projects"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              Main site
            </Link>
            {isAdmin && session.wallet ? (
              <>
                <span className="hidden md:inline font-mono text-xs text-slate-500 whitespace-nowrap">
                  {shortenWallet(session.wallet, 4)}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap min-h-[36px]"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  Sign out
                </button>
              </>
            ) : (
              <Link
                href="/admin/sign-in"
                className="inline-flex items-center rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap min-h-[36px]"
              >
                Admin sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 flex min-w-0">
        {/* Desktop sidebar */}
        <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white">
          <nav aria-label="Admin" className="flex-1 p-4 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1.5">
            <p className="font-semibold text-slate-700">Escrow safeguard</p>
            <p className="leading-relaxed">
              Admin accounts cannot move escrowed funds, approve milestones, or resolve disputes.
            </p>
          </div>
        </aside>

        {/* Mobile navigation drawer */}
        {drawerOpen && (
          <div className="fixed inset-x-0 top-16 z-30 border-b border-slate-200 bg-white p-4 shadow-sm lg:hidden">
            <nav aria-label="Admin mobile" className="flex flex-col space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isActive(item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    className={`flex items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-medium min-h-[44px] ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {item.label}
                  </Link>
                );
              })}
              <Link
                href="/projects"
                onClick={() => setDrawerOpen(false)}
                className="mt-2 border-t border-slate-100 pt-3 px-3 text-sm font-medium text-slate-600 hover:text-slate-900 min-h-[40px] flex items-center"
              >
                Back to main site
              </Link>
            </nav>
          </div>
        )}

        {/* Main admin workspace */}
        <main className="flex-1 min-w-0">
          {loading ? (
            <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-10 space-y-6 animate-pulse">
              <div className="h-8 w-48 rounded bg-slate-200" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="h-24 rounded bg-slate-100" />
                <div className="h-24 rounded bg-slate-100" />
                <div className="h-24 rounded bg-slate-100" />
                <div className="h-24 rounded bg-slate-100" />
              </div>
              <div className="h-48 rounded bg-slate-100" />
            </div>
          ) : !isAdmin ? (
            <div className="mx-auto max-w-lg px-4 sm:px-6 py-20 text-center space-y-5">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-slate-200 bg-white">
                <ShieldCheck className="w-6 h-6 text-slate-700" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Admin sign-in required
                </h1>
                <p className="text-sm text-slate-600">
                  {user
                    ? `You are currently signed in as ${user.displayName} (${user.role}). Sign in with an approved governance admin wallet to open the admin console.`
                    : 'Sign in with a governance admin wallet to manage approved reviewers and platform controls.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/admin/sign-in"
                  className="inline-flex items-center justify-center rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 min-h-[44px]"
                >
                  Go to admin sign-in
                </Link>
                <Link
                  href="/projects"
                  className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  Back to projects
                </Link>
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8">{children}</div>
          )}
        </main>
      </div>
    </div>
  );
}
