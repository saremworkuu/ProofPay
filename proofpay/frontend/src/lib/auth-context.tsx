'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, clearSession, DEMO_WALLETS, getSession, resetDemoData, saveSession } from './api';
import { SessionState, UserProfile } from './types';
import { IS_BACKEND } from './config';
import { buildLoginMessage, createDemoSignature, generateNonce } from './wallet';

interface AuthContextValue {
  session: SessionState;
  user: UserProfile | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  signInWithDemoWallet: (wallet: string) => Promise<UserProfile | null>;
  signInWithExternalSession: (session: SessionState) => Promise<UserProfile | null>;
  signOut: () => void;
  resetAllDemoData: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const EMPTY_SESSION: SessionState = {
  wallet: null,
  signedMessage: null,
  signature: null,
  signedAt: null,
  isDemoWallet: false,
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<SessionState>(EMPTY_SESSION);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [hydrated, setHydrated] = useState(false);

  const loadUser = useCallback(async (wallet: string | null) => {
    if (!wallet) {
      setUser(null);
      setLoading(false);
      return;
    }
    const profile = await api.getUser(wallet);
    setUser(profile);
    setLoading(false);
  }, []);

  useEffect(() => {
    const stored = getSession();
    // Backend mode: a stored wallet is only signed in if its API token is still valid.
    if (IS_BACKEND && stored.wallet && !api.hasSession()) {
      clearSession();
      setHydrated(true);
      setLoading(false);
      return;
    }
    if (stored.wallet) {
      setSession(stored);
      setHydrated(true);
      return;
    }

    const hasCleared = window.sessionStorage.getItem('proofpay_signed_out');
    // The auto demo account only exists in mock mode; real sign-in needs a wallet signature.
    if (!hasCleared && !IS_BACKEND) {
      const message = buildLoginMessage(DEMO_WALLETS.client, generateNonce());
      const nextSession: SessionState = {
        wallet: DEMO_WALLETS.client,
        signedMessage: message,
        signature: createDemoSignature(DEMO_WALLETS.client, message),
        signedAt: new Date().toISOString(),
        isDemoWallet: true,
      };
      saveSession(nextSession);
      setSession(nextSession);
      setHydrated(true);
      return;
    }

    setHydrated(true);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void loadUser(session.wallet);
  }, [hydrated, session.wallet, loadUser]);

  const refreshUser = useCallback(async () => {
    if (session.wallet) {
      const profile = await api.getUser(session.wallet);
      setUser(profile);
    }
  }, [session.wallet]);

  const signInWithDemoWallet = useCallback(async (wallet: string) => {
    if (IS_BACKEND) {
      throw new Error('Demo accounts are not available with the real backend. Connect a wallet instead.');
    }
    window.sessionStorage.removeItem('proofpay_signed_out');
    const message = buildLoginMessage(wallet, generateNonce());
    const nextSession: SessionState = {
      wallet,
      signedMessage: message,
      signature: createDemoSignature(wallet, message),
      signedAt: new Date().toISOString(),
      isDemoWallet: true,
    };
    saveSession(nextSession);
    setSession(nextSession);
    const profile = await api.getUser(wallet);
    setUser(profile);
    return profile;
  }, []);

  const signInWithExternalSession = useCallback(async (nextSession: SessionState) => {
    window.sessionStorage.removeItem('proofpay_signed_out');
    // Backend mode: exchanges the signature for an API session (throws if rejected).
    const profile = await api.completeLogin(nextSession);
    saveSession(nextSession);
    setSession(nextSession);
    setUser(profile);
    return profile;
  }, []);

  const signOut = useCallback(() => {
    window.sessionStorage.setItem('proofpay_signed_out', '1');
    api.signOut();
    clearSession();
    setSession({
      wallet: null,
      signedMessage: null,
      signature: null,
      signedAt: null,
      isDemoWallet: false,
    });
    setUser(null);
  }, []);

  const resetAllDemoData = useCallback(async () => {
    resetDemoData();
    if (session.wallet) {
      const profile = await api.getUser(session.wallet);
      setUser(profile);
    }
  }, [session.wallet]);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        loading,
        refreshUser,
        signInWithDemoWallet,
        signInWithExternalSession,
        signOut,
        resetAllDemoData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
