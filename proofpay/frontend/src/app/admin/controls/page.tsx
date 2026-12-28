'use client';

import { ShieldCheck } from 'lucide-react';
import { ChainSettingsPanel } from '@/components/ChainSettingsPanel';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useRefreshKey } from '@/lib/refresh-context';
import { SystemSettings } from '@/lib/types';

export default function AdminControlsPage() {
  const refreshKey = useRefreshKey();
  const { session } = useAuth();
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [pauseReason, setPauseReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const cfg = await api.getSettings();
      setSettings(cfg);
      setPauseReason(cfg.pauseReason);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load controls.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const handleTogglePause = async () => {
    if (!session.wallet || !settings) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const nextPaused = !settings.newProjectsPaused;
      const updated = await api.setNewProjectsPaused(
        session.wallet,
        nextPaused,
        nextPaused ? pauseReason || 'Scheduled maintenance' : ''
      );
      setSettings(updated);
      setFeedback(
        nextPaused
          ? 'Creating new projects is now paused. Existing escrowed projects continue normally.'
          : 'New project creation has been resumed.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update pause setting.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-52 rounded bg-slate-200" />
        <div className="h-44 rounded-lg bg-slate-100" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-lg border border-red-200 bg-white p-8 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Could not load controls
        </h1>
        <p className="text-sm text-red-700">{loadError}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
          Platform controls
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Pause or resume new project creation during maintenance or incident response.
        </p>
      </div>

      {feedback && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {feedback}
        </div>
      )}
      {error && (
        <div
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          role="alert"
        >
          {error}
        </div>
      )}

      <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              New project creation
            </h2>
            <p className="text-sm text-slate-600">
              Current state:{' '}
              <span
                className={`font-semibold ${
                  settings?.newProjectsPaused ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {settings?.newProjectsPaused ? 'Paused' : 'Open'}
              </span>
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !settings}
            onClick={() => void handleTogglePause()}
            className={`rounded-md px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 min-h-[40px] ${
              settings?.newProjectsPaused
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-amber-700 text-white hover:bg-amber-800'
            }`}
          >
            {settings?.newProjectsPaused
              ? 'Resume new projects'
              : 'Pause new projects'}
          </button>
        </div>

        <div>
          <label
            htmlFor="pause-reason"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Public notice shown when paused
          </label>
          <input
            id="pause-reason"
            type="text"
            value={pauseReason}
            onChange={(e) => setPauseReason(e.target.value)}
            placeholder="Example: Updating automated test runner container image."
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>
      </section>

      <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white px-5 py-4 text-sm text-slate-700">
        <ShieldCheck className="w-5 h-5 text-slate-700 mt-0.5 shrink-0" aria-hidden="true" />
        <p>
          Pausing only blocks <span className="font-semibold text-slate-900">new</span> agreements from being created. Funded and active projects continue accepting commits, test reports, approvals, releases, reclaims, and reviewer rulings normally.
        </p>
      </div>

      <ChainSettingsPanel />
    </div>
  );
}
