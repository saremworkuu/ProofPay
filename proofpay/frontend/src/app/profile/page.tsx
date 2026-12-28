'use client';

import { Check, ExternalLink, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { IS_BACKEND } from '@/lib/config';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Link } from '@/lib/router';
import { NotificationSettings, UserRole } from '@/lib/types';
import { shortenWallet } from '@/lib/wallet';

export default function ProfilePage() {
  const { session, user, refreshUser } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [skillsInput, setSkillsInput] = useState('');
  const [bio, setBio] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [notifications, setNotifications] = useState<NotificationSettings>({
    email: '',
    emailEnabled: false,
    onSubmission: true,
    onTestResult: true,
    onReviewWindowEnding: true,
    onDisputeOpened: true,
    onPaymentReleased: true,
  });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);
  const [linkingGitHub, setLinkingGitHub] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setSkillsInput((user.skills ?? []).join(', '));
      setBio(user.bio);
      setGithubUrl(user.githubUrl);
      setNotifications(user.notifications);
    }
  }, [user]);

  useEffect(() => {
    if (!IS_BACKEND || !session.wallet || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (!code || !state) return;

    const cleanUrl = `${window.location.origin}${window.location.pathname}`;
    window.history.replaceState({}, '', cleanUrl);
    setLinkingGitHub(true);
    setError(null);
    api
      .completeGitHubLink(code, state, cleanUrl)
      .then(async (updated) => {
        setGithubUrl(updated.githubUrl);
        await refreshUser();
        setSavedMsg(true);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Could not link GitHub account.');
      })
      .finally(() => {
        setLinkingGitHub(false);
      });
  }, [session.wallet, refreshUser]);

  if (!session.wallet) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Sign in to manage your profile
        </h1>
        <Link
          href="/sign-in"
          className="inline-flex items-center justify-center rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
        >
          Sign in
        </Link>
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMsg(false);
    setSaving(true);
    try {
      const parsedSkills = skillsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await api.upsertProfile(session.wallet!, {
        displayName: displayName || shortenWallet(session.wallet!),
        role: user?.role ?? UserRole.Client,
        skills: parsedSkills,
        bio,
        githubUrl,
        notifications,
      });
      await refreshUser();
      setSavedMsg(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleLinkGitHub = async () => {
    if (!session.wallet) return;
    setError(null);
    setLinkingGitHub(true);
    try {
      const redirectUri = `${window.location.origin}/profile`;
      const url = await api.getGitHubLinkUrl(redirectUri);
      window.location.href = url;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start GitHub linking.');
      setLinkingGitHub(false);
    }
  };

  const handleUnlinkGitHub = async () => {
    if (!session.wallet) return;
    setError(null);
    setLinkingGitHub(true);
    try {
      const updated = await api.unlinkGitHub(session.wallet);
      setGithubUrl(updated.githubUrl);
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlink GitHub account.');
    } finally {
      setLinkingGitHub(false);
    }
  };

  const toggleNotif = (key: keyof Omit<NotificationSettings, 'email'>) => {
    setNotifications((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            Profile and notifications
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            <span className="font-mono">{shortenWallet(session.wallet, 6)}</span>
            <span aria-hidden="true"> · </span>
            <span className="capitalize">{user?.role ?? 'Member'}</span>
          </p>
        </div>

        <Link
          href={`/records/${session.wallet}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline whitespace-nowrap"
        >
          View public record
          <ExternalLink className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
        <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
          <h2 className="text-lg font-semibold text-slate-900">Account details</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prof-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                Display name
              </label>
              <input
                id="prof-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="prof-github" className="block text-sm font-medium text-slate-800 mb-1.5">
                GitHub link
              </label>
              <div className="flex gap-2">
                <input
                  id="prof-github"
                  type="url"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/username"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
                {IS_BACKEND && (
                  githubUrl ? (
                    <button
                      type="button"
                      onClick={handleUnlinkGitHub}
                      disabled={linkingGitHub}
                      className="shrink-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {linkingGitHub ? 'Working…' : 'Unlink'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleLinkGitHub}
                      disabled={linkingGitHub}
                      className="shrink-0 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {linkingGitHub ? 'Connecting…' : 'Link GitHub'}
                    </button>
                  )
                )}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="prof-skills" className="block text-sm font-medium text-slate-800 mb-1.5">
              Skills (comma-separated)
            </label>
            <input
              id="prof-skills"
              type="text"
              value={skillsInput}
              onChange={(e) => setSkillsInput(e.target.value)}
              placeholder="TypeScript, React, Automated testing"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="prof-bio" className="block text-sm font-medium text-slate-800 mb-1.5">
              Bio
            </label>
            <textarea
              id="prof-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Notification settings
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Optional email alerts for escrow events. Wallet sign-in stays password-free.
            </p>
          </div>

          <div>
            <label htmlFor="prof-email" className="block text-sm font-medium text-slate-800 mb-1.5">
              Alert email address
            </label>
            <input
              id="prof-email"
              type="email"
              value={notifications.email}
              onChange={(e) =>
                setNotifications((prev) => ({ ...prev, email: e.target.value }))
              }
              placeholder="name@example.com"
              className="w-full max-w-md rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div className="divide-y divide-slate-100 border-t border-slate-200">
            {[
              { key: 'emailEnabled' as const, label: 'Enable email notifications' },
              { key: 'onSubmission' as const, label: 'When a developer submits a feature commit' },
              { key: 'onTestResult' as const, label: 'When automated test checks finish' },
              { key: 'onReviewWindowEnding' as const, label: '24 hours before a 5-day review window ends' },
              { key: 'onDisputeOpened' as const, label: 'When a dispute is opened or resolved' },
              { key: 'onPaymentReleased' as const, label: 'When escrow funds are paid or reclaimed' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between gap-4 py-3 text-sm text-slate-800 cursor-pointer min-h-[44px]"
              >
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={notifications[item.key]}
                  onChange={() => toggleNotif(item.key)}
                  className="h-4 w-4 accent-blue-700"
                />
              </label>
            ))}
          </div>
        </section>

        {error && (
          <p className="text-sm text-red-700" role="alert">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-4">
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
          {savedMsg && (
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
              <Check className="w-4 h-4" aria-hidden="true" />
              Profile updated
            </span>
          )}
        </div>
      </form>

      <section className="rounded-lg border border-slate-200 bg-white p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-slate-700 mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Admin access
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              {user?.role === UserRole.Admin
                ? 'You are signed in with a governance admin account.'
                : 'Governance admins manage approved reviewers and new-project controls from a separate console.'}
            </p>
          </div>
        </div>
        <Link
          href={user?.role === UserRole.Admin ? '/admin' : '/admin/sign-in'}
          className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 whitespace-nowrap shrink-0 min-h-[40px]"
        >
          {user?.role === UserRole.Admin ? 'Open admin console' : 'Sign in as Admin'}
        </Link>
      </section>
    </div>
  );
}
