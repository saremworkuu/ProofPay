'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Link, useRouter } from '@/lib/router';
import { UserRole } from '@/lib/types';
import { shortenWallet } from '@/lib/wallet';

export default function OnboardingPage() {
  const { session, user, refreshUser } = useAuth();
  const { navigate } = useRouter();
  const [role, setRole] = useState<UserRole>(
    user?.role === UserRole.Developer ? UserRole.Developer : UserRole.Client
  );
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [skillsInput, setSkillsInput] = useState((user?.skills ?? []).join(', '));
  const [bio, setBio] = useState(user?.bio ?? '');
  const [githubUrl, setGithubUrl] = useState(user?.githubUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session.wallet) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Connect a wallet first
        </h1>
        <p className="text-sm text-slate-600">
          Sign in with your testnet wallet before choosing your role and creating your profile.
        </p>
        <Link
          href="/sign-in"
          className="inline-flex items-center justify-center rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
        >
          Go to sign in
        </Link>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!displayName.trim()) {
      setError('Enter a display name.');
      return;
    }
    setSaving(true);
    try {
      const parsedSkills = skillsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await api.upsertProfile(session.wallet!, {
        displayName,
        role,
        skills: parsedSkills,
        bio,
        githubUrl,
      });
      await refreshUser();
      navigate('/projects');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 py-12 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
          Set up your ProofPay profile
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Wallet <span className="font-mono text-slate-900">{shortenWallet(session.wallet, 6)}</span> · Choose whether you primarily commission work or deliver features.
        </p>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-lg border border-slate-200 bg-white p-6 space-y-6"
      >
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-900">
            Choose your primary role
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                value: UserRole.Client,
                title: 'Client',
                desc: 'Create projects, lock testnet budgets, approve passing features, or reclaim overdue work.',
              },
              {
                value: UserRole.Developer,
                title: 'Developer',
                desc: 'Accept project drafts, submit commits to agreed checks, and receive payouts per feature.',
              },
            ].map((opt) => {
              const selected = role === opt.value;
              return (
                <label
                  key={opt.value}
                  className={`block rounded-md border p-4 cursor-pointer transition-colors ${
                    selected
                      ? 'border-blue-700 bg-blue-50/50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="role"
                    value={opt.value}
                    checked={selected}
                    onChange={() => setRole(opt.value)}
                    className="sr-only"
                  />
                  <p className="text-sm font-semibold text-slate-900">{opt.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {opt.desc}
                  </p>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div>
          <label htmlFor="onb-name" className="block text-sm font-medium text-slate-800 mb-1.5">
            Display name
          </label>
          <input
            id="onb-name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your name or studio"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>

        <div>
          <label htmlFor="onb-skills" className="block text-sm font-medium text-slate-800 mb-1.5">
            Skills (comma-separated)
          </label>
          <input
            id="onb-skills"
            type="text"
            value={skillsInput}
            onChange={(e) => setSkillsInput(e.target.value)}
            placeholder="TypeScript, Next.js, Playwright, Smart contracts"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
          {skillsInput.trim() && (
            <p className="mt-1.5 text-xs text-slate-500">
              Listed:{' '}
              {skillsInput
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="onb-github" className="block text-sm font-medium text-slate-800 mb-1.5">
            GitHub profile URL (optional)
          </label>
          <input
            id="onb-github"
            type="url"
            value={githubUrl}
            onChange={(e) => setGithubUrl(e.target.value)}
            placeholder="https://github.com/your-handle"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>

        <div>
          <label htmlFor="onb-bio" className="block text-sm font-medium text-slate-800 mb-1.5">
            Short bio (optional)
          </label>
          <textarea
            id="onb-bio"
            rows={3}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="What kind of software do you build or commission?"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </div>

        {error && (
          <p className="text-sm text-red-700" role="alert">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full sm:w-auto rounded-md bg-slate-900 px-6 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
        >
          {saving ? 'Saving profile…' : 'Save and continue'}
        </button>
      </form>
    </div>
  );
}
