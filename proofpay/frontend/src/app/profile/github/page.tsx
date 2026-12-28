'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Link } from '@/lib/router';

/** GitHub sends the user back here after signing in (FR-1.5). */
export default function GithubCallbackPage() {
  const { session, refreshUser } = useAuth();
  const [status, setStatus] = useState<'working' | 'done' | 'error'>('working');
  const [message, setMessage] = useState('Linking your GitHub account…');
  const started = useRef(false);

  useEffect(() => {
    if (!session.wallet || started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (!code || !state) {
      setStatus('error');
      setMessage(params.get('error_description') ?? 'GitHub did not return a sign-in code.');
      return;
    }
    api
      .completeGithubLink(code, state)
      .then(async (user) => {
        await refreshUser();
        setStatus('done');
        setMessage(`Linked GitHub account @${user.githubLogin}.`);
      })
      .catch((err: unknown) => {
        setStatus('error');
        setMessage(err instanceof Error ? err.message : 'Could not link the GitHub account.');
      });
  }, [session.wallet, refreshUser]);

  return (
    <div className="mx-auto max-w-xl px-4 sm:px-6 py-16 space-y-4 text-center">
      <h1 className="font-display text-2xl font-bold text-slate-900">GitHub account</h1>
      <p role={status === 'error' ? 'alert' : 'status'} className={status === 'error' ? 'text-red-700' : 'text-slate-700'}>
        {session.wallet ? message : 'Sign in with your wallet first, then link GitHub from your profile.'}
      </p>
      <Link href="/profile" className="inline-block text-sm font-medium text-blue-700 hover:underline">
        Back to profile
      </Link>
    </div>
  );
}
