'use client';

import { Bell } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '../lib/auth-context';
import { useRouter } from '../lib/router';
import { AppNotification } from '../lib/types';

const POLL_MS = 30_000;

function timeAgo(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** In-app notifications (SRS FR-9.1): invitation, funding, submission, test result,
 *  review window ending, dispute, decision and payment. */
export function NotificationBell() {
  const { session } = useAuth();
  const { t } = useI18n();
  const { pathname, navigate } = useRouter();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wallet = session.wallet;

  const refresh = useCallback(async () => {
    if (!wallet || !api.hasSession()) return;
    try {
      const data = await api.getNotifications(wallet);
      setItems(data.notifications);
      setUnread(data.unread);
    } catch {
      // Keep the last list; the next poll tries again.
    }
  }, [wallet]);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(id);
  }, [refresh, pathname]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!wallet) return null;

  const openItem = async (n: AppNotification) => {
    setOpen(false);
    if (!n.read) {
      setItems((list) => list.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      setUnread((u) => Math.max(0, u - 1));
      void api.markNotificationsRead(wallet, [n.id]).catch(() => undefined);
    }
    navigate(n.link);
  };

  const markAll = async () => {
    setItems((list) => list.map((x) => ({ ...x, read: true })));
    setUnread(0);
    await api.markNotificationsRead(wallet, 'all').catch(() => undefined);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="notification-panel"
        aria-label={unread > 0 ? t('bell.unread', { n: unread }) : t('bell.title')}
        className={`group relative inline-flex items-center justify-center rounded-lg border p-2 text-slate-700 min-h-[40px] min-w-[40px] cursor-pointer ${
          open ? 'border-slate-400 bg-slate-100' : 'border-slate-300 hover:bg-slate-50'
        }`}
      >
        <Bell
          className="w-5 h-5 origin-top transition-transform group-hover:rotate-12"
          aria-hidden="true"
        />
        {unread > 0 && (
          <span
            aria-hidden="true"
            key={unread}
            className="animate-pop absolute -top-1.5 -right-1.5 min-w-[20px] h-5 rounded-full bg-red-600 px-1 text-[11px] font-semibold leading-5 text-white text-center tabular-nums ring-2 ring-white"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          id="notification-panel"
          role="region"
          aria-label="Notifications"
          className="animate-pop origin-top-right absolute right-0 mt-2 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 z-50 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">{t('bell.title')}</h2>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => void markAll()}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                {t('bell.markAll')}
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">
              {t('bell.empty')}
            </p>
          ) : (
            <ul className="stagger max-h-[26rem] overflow-y-auto divide-y divide-slate-100">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => void openItem(n)}
                    className={`w-full text-left px-4 py-3 hover:bg-slate-50 cursor-pointer ${n.read ? '' : 'bg-blue-50/60'}`}
                  >
                    <span className="flex items-start gap-2">
                      {!n.read && (
                        <>
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600" aria-hidden="true" />
                          <span className="sr-only">{t('bell.unreadPrefix')}</span>
                        </>
                      )}
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-slate-900">{n.title}</span>
                        <span className="mt-0.5 block text-xs text-slate-600 line-clamp-2">{n.body}</span>
                        <span className="mt-1 block text-[11px] text-slate-400">{timeAgo(n.createdAt)}</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
