'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, clearSession, DEMO_WALLETS, getSession, resetDemoData, saveSession } from './api';
import { SessionState, UserProfile } from './types';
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
    if (stored.wallet) {
      setSession(stored);
      setHydrated(true);
      return;
    }

    const hasCleared = window.sessionStorage.getItem('proofpay_signed_out');
    if (!hasCleared) {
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
    saveSession(nextSession);
    setSession(nextSession);
    const profile = nextSession.wallet ? await api.getUser(nextSession.wallet) : null;
    setUser(profile);
    return profile;
  }, []);

  const signOut = useCallback(() => {
    window.sessionStorage.setItem('proofpay_signed_out', '1');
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
