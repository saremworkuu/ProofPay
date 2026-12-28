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

export default function AdminSignInPage() {
  const { signInWithDemoWallet, signInWithExternalSession, user } = useAuth();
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
      // Mock mode can pre-check the role; with the backend, an ADMIN_WALLETS
      // wallet may have no account until it signs in, so the check runs after login.
      const existing = IS_BACKEND ? null : await api.getUser(result.wallet);
      if (!IS_BACKEND && (!existing || existing.role !== UserRole.Admin)) {
        setError(
          `Wallet ${shortenWallet(result.wallet, 6)} is not registered as a governance admin.`
        );
        return;
      }
      setPendingWallet(result.wallet);
      setNetworkName(result.networkName);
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
      if (profile?.role !== UserRole.Admin) {
        setError('Only approved governance admin wallets can access the admin console.');
        return;
      }
      navigate('/admin');
    } catch (err) {
      setError(getWalletErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAdminPreviewSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      const profile = await signInWithDemoWallet(DEMO_WALLETS.admin);
      if (profile?.role !== UserRole.Admin) {
        setError('Preview admin account could not be loaded.');
        return;
      }
      navigate('/admin');
    } finally {
      setBusy(false);
    }
  };

  const alreadyAdmin = user?.role === UserRole.Admin;

  return (
    <div className="mx-auto max-w-xl px-4 sm:px-6 py-14 space-y-8">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
          Governance access
        </p>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
          Admin console sign-in
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Sign in with an approved governance admin wallet to manage the reviewer list, monitor platform activity, and pause new projects if needed.
        </p>
      </div>

      {alreadyAdmin && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-sm text-emerald-900">
            Already signed in as <span className="font-semibold">{user.displayName}</span>.
          </div>
          <Link
            href="/admin"
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-800 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-900 whitespace-nowrap"
          >
            Open dashboard
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* Browser wallet admin login */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex items-start gap-3">
          <Wallet className="w-5 h-5 text-slate-700 mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Connect governance wallet
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {walletEnv.hasWallet
                ? walletEnv.inIframe
                  ? 'A wallet extension is detected, though embedded previews may block direct connections. You can try connecting or use the testnet governance preview account below.'
                  : 'Connect your registered admin wallet and sign a gas-free login message.'
                : 'Connect MetaMask or another browser wallet registered as a ProofPay governance admin.'}
            </p>
          </div>
        </div>

        {step === 'connect' ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConnectBrowserWallet()}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer min-h-[44px]"
          >
            Connect admin wallet
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-slate-700">
              Verified admin wallet:{' '}
              <span className="font-mono font-medium">{shortenWallet(pendingWallet ?? '', 6)}</span>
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
                {busy ? 'Waiting for signature…' : 'Sign admin login message'}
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

      {/* Testnet preview admin sign-in (mock mode only) */}
      {!IS_BACKEND && (
      <section className="rounded-lg border border-slate-200 bg-white p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">
            Testnet preview admin account
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            ProofPay Governance ·{' '}
            <span className="font-mono text-slate-500">
              {shortenWallet(DEMO_WALLETS.admin, 4)}
            </span>
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleAdminPreviewSignIn()}
          className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
        >
          Sign in as Admin
        </button>
      </section>
      )}

      <div className="flex items-start gap-2.5 text-xs text-slate-600">
        <ShieldCheck className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
        <p className="leading-relaxed">
          Escrow safeguard: Admin accounts never hold withdrawal, approval, refund, or dispute-ruling authority over locked project funds. Not an admin?{' '}
          <Link href="/sign-in" className="text-blue-700 hover:underline">
            Go to user sign-in
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
