'use client';

import { BadgeCheck } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { UserProfile } from '@/lib/types';

/**
 * SRS FR-1.5: link a GitHub account by signing in on github.com. Only a
 * signed-in GitHub account counts as linked; ProofPay reads the public
 * username and id and stores no GitHub token.
 */
export function GithubLink({ user, onChanged }: { user: UserProfile; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setError(null);
    setBusy(true);
    try {
      window.location.assign(await api.startGithubLink());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start GitHub sign-in.');
      setBusy(false);
    }
  };

  const unlink = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.unlinkGithub(user.wallet);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlink GitHub.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <p className="block text-sm font-medium text-slate-800">GitHub account</p>
      {user.githubLogin ? (
        <div className="flex flex-wrap items-center gap-3">
          <a
            href={`https://github.com/${user.githubLogin}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-900 hover:underline"
          >
            <BadgeCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />@{user.githubLogin}
          </a>
          <span className="text-xs text-slate-500">Verified by signing in with GitHub</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void unlink()}
            className="text-sm font-medium text-red-700 hover:underline disabled:opacity-50 cursor-pointer"
          >
            Unlink
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void start()}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50 cursor-pointer min-h-[40px]"
          >
            {busy ? 'Opening GitHub…' : 'Link GitHub account'}
          </button>
          <p className="text-xs text-slate-500">
            You sign in on github.com; ProofPay only reads your public username.
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
