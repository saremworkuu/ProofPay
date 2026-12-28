'use client';

import { ArrowRight, ShieldCheck, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, DEMO_WALLETS } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Link, useRouter } from '@/lib/router';
import { UserRole } from '@/lib/types';
import { IS_BACKEND } from '@/lib/config';
import {
  connectInjectedWallet,
  getWalletErrorMessage,
  hasInjectedWallet,
  isEmbeddedIframe,
  shortenWallet,
  signLoginMessageWithInjectedWallet,
} from '@/lib/wallet';

const DEMO_ACCOUNTS = [
  {
    label: 'Maya Lin',
    role: 'Client',
    description: 'Northwind Online Shop owner — approve features, fund escrow, open disputes, reclaim overdue work.',
    wallet: DEMO_WALLETS.client,
  },
  {
    label: 'Daniel Ortiz',
    role: 'Developer',
    description: 'Freelance engineer — accept drafts, submit commits, view test logs, release passed features.',
    wallet: DEMO_WALLETS.developer,
  },
  {
    label: 'Elena Novak',
    role: 'Reviewer',
    description: 'Approved QA reviewer — inspect disputed checks and rule pay developer or refund client.',
    wallet: DEMO_WALLETS.reviewer,
  },
  {
    label: 'ProofPay Governance',
    role: 'Admin',
    description: 'Manage approved reviewer wallets and toggle the new-project pause switch.',
    wallet: DEMO_WALLETS.admin,
  },
];

export default function SignInPage() {
  const { signInWithDemoWallet, signInWithExternalSession, session } = useAuth();
  const { navigate } = useRouter();
  const [step, setStep] = useState<'connect' | 'sign'>('connect');
  const [pendingWallet, setPendingWallet] = useState<string | null>(null);
  const [networkName, setNetworkName] = useState('Sepolia Testnet');
  const [loginMessage, setLoginMessage] = useState('');
  const [loginNonce, setLoginNonce] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [walletEnv, setWalletEnv] = useState({ hasWallet: false, inIframe: false });

  useEffect(() => {
    setWalletEnv({
      hasWallet: hasInjectedWallet(),
      inIframe: isEmbeddedIframe(),
    });
  }, []);

  const handleConnectBrowserWallet = async () => {
    setError(null);
    setBusy(true);
    try {
      const result = await connectInjectedWallet();
      setPendingWallet(result.wallet);
      setNetworkName(result.networkName);
      // Backend mode signs the server-issued challenge; mock mode builds one locally.
      const challenge = await api.getLoginChallenge(result.wallet);
      setLoginMessage(challenge.message);
      setLoginNonce(challenge.nonce);
      setStep('sign');
    } catch (err) {
      setError(getWalletErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSignMessage = async () => {
    if (!pendingWallet) return;
    setError(null);
    setBusy(true);
    try {
      const { signature } = await signLoginMessageWithInjectedWallet(loginMessage);
      const profile = await signInWithExternalSession({
        wallet: pendingWallet,
        signedMessage: loginMessage,
        signature,
        signedAt: new Date().toISOString(),
        isDemoWallet: false,
        loginNonce,
      });
      if (profile?.role === UserRole.Admin) {
        navigate('/admin');
      } else {
        navigate(profile?.onboarded ? '/projects' : '/onboarding');
      }
    } catch (err) {
      setError(getWalletErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDemoSignIn = async (wallet: string) => {
    setError(null);
    setBusy(true);
    try {
      const profile = await signInWithDemoWallet(wallet);
      if (profile?.role === UserRole.Admin) {
        navigate('/admin');
      } else {
        navigate(profile?.onboarded ? '/projects' : '/onboarding');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-12 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
          Sign in with your wallet
        </h1>
        <p className="mt-2 text-base text-slate-600">
          ProofPay verifies ownership with a free signed login message. We never ask for passwords, seed phrases, or private keys.
        </p>
      </div>

      {/* Browser wallet flow */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex items-start gap-3">
          <Wallet className="w-5 h-5 text-slate-700 mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Connect a browser wallet
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {walletEnv.hasWallet
                ? walletEnv.inIframe
                  ? 'A wallet extension is installed, though browser wallets often block connections inside embedded previews. You can try connecting or use any testnet demo account below.'
                  : 'Detected an injected wallet extension. Connect and sign a gas-free message.'
                : 'Use MetaMask or another browser wallet on Sepolia testnet, or choose a sample account below to preview every role.'}
            </p>
          </div>
        </div>

        {step === 'connect' ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConnectBrowserWallet()}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer min-h-[44px]"
          >
            Connect wallet
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-slate-700">
              Connected: <span className="font-mono font-medium">{shortenWallet(pendingWallet ?? '', 6)}</span>
              <span aria-hidden="true"> · </span>
              {networkName}
            </p>
            <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs text-slate-700 whitespace-pre-wrap">
              {loginMessage}
            </pre>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSignMessage()}
                className="rounded-md bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
              >
                {busy ? 'Waiting for signature…' : 'Sign login message'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep('connect');
                  setPendingWallet(null);
                }}
                className="rounded-md border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer min-h-[44px]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {error && (
          <p className="text-sm text-red-700" role="alert">
            {error}
          </p>
        )}
      </section>

      {/* Testnet demo accounts (mock mode only: they have no real keys) */}
      {!IS_BACKEND && (
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Testnet demo accounts
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Pick a sample wallet to explore how each role sees ProofPay. Switching signs a local preview login message only.
          </p>
        </div>

        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white overflow-hidden">
          {DEMO_ACCOUNTS.map((acct) => {
            const isCurrent = session.wallet?.toLowerCase() === acct.wallet.toLowerCase();
            return (
              <div
                key={acct.wallet}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-base font-semibold text-slate-900">
                      {acct.label}
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                      {acct.role}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-mono text-xs text-slate-500">
                      {shortenWallet(acct.wallet, 4)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{acct.description}</p>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDemoSignIn(acct.wallet)}
                  className={`rounded-md px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] ${
                    isCurrent
                      ? 'border border-emerald-700 text-emerald-700 bg-emerald-50/40'
                      : 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  {isCurrent ? 'Active session' : `Sign in as ${acct.role}`}
                </button>
              </div>
            );
          })}
        </div>
      </section>
      )}

      <div className="flex items-start gap-2.5 text-sm text-slate-600">
        <ShieldCheck className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
        <p>
          New to ProofPay? After signing in with a new wallet, complete the short{' '}
          <Link href="/onboarding" className="text-blue-700 hover:underline">
            onboarding step
          </Link>{' '}
          to pick Client or Developer. Governance admin? Use the{' '}
          <Link href="/admin/sign-in" className="text-blue-700 hover:underline">
            dedicated admin sign-in
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
