'use client';

import React, { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { RoleToolbar } from '@/components/RoleToolbar';
import { IS_BACKEND } from '@/lib/config';
import { AuthProvider } from '@/lib/auth-context';
import { LanguageProvider } from '@/lib/i18n';
import { RefreshProvider, useTriggerRefresh } from '@/lib/refresh-context';

function ShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const triggerRefresh = useTriggerRefresh();

  useEffect(() => {
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason as { message?: string; stack?: string } | undefined;
      const msg = String(reason?.message ?? '');
      const stack = String(reason?.stack ?? '');
      if (
        msg.includes('Failed to connect to MetaMask') &&
        stack.includes('chrome-extension://')
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => window.removeEventListener('unhandledrejection', onUnhandledRejection);
  }, []);

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Header />
      {/* Demo role switcher: mock mode only (real accounts need real wallet signatures) */}
      {!IS_BACKEND && pathname !== '/' && <RoleToolbar onChanged={triggerRefresh} />}
      <main className="flex-1">
        {/* Each page fades up when you arrive on it */}
        <div key={pathname} className="animate-enter">
          {children}
        </div>
      </main>
      <Footer />
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <LanguageProvider>
      <AuthProvider>
        <RefreshProvider>
          <ShellInner>{children}</ShellInner>
        </RefreshProvider>
      </AuthProvider>
    </LanguageProvider>
  );
}
