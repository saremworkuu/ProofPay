'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

/**
 * Interface language (SRS 7.1: English first, Amharic as an option).
 * Covers the shared interface (navigation, notifications, account menu, footer).
 * Page content is still English. Amharic wording should be checked by a native
 * speaker before real use.
 */
export type Lang = 'en' | 'am';

const STORAGE_KEY = 'proofpay.lang';

const en = {
  'nav.projects': 'Projects',
  'nav.reviewer': 'Reviewer',
  'nav.records': 'Records',
  'nav.profile': 'Profile',
  'nav.openMenu': 'Open navigation menu',
  'nav.closeMenu': 'Close navigation menu',
  'footer.testnet': 'Testnet only. No real money is deposited or moved.',
  'footer.newProject': 'New project',
  'footer.reviewerQueue': 'Reviewer queue',
  'footer.publicRecords': 'Public records',
  'footer.admin': 'Admin',
  'bell.title': 'Notifications',
  'bell.unread': 'Notifications, {n} unread',
  'bell.markAll': 'Mark all as read',
  'bell.empty': 'Nothing yet. Invitations, test results, payments and disputes will show up here.',
  'bell.unreadPrefix': 'Unread: ',
  'wallet.signIn': 'Sign in',
  'wallet.profile': 'Profile and alerts',
  'wallet.record': 'Public record',
  'wallet.signOut': 'Sign out',
  'lang.label': 'Language',
  'lang.other': 'አማርኛ',
};

export type MessageKey = keyof typeof en;

const am: Record<MessageKey, string> = {
  'nav.projects': 'ፕሮጀክቶች',
  'nav.reviewer': 'ገምጋሚ',
  'nav.records': 'መዝገቦች',
  'nav.profile': 'መገለጫ',
  'nav.openMenu': 'ማውጫውን ክፈት',
  'nav.closeMenu': 'ማውጫውን ዝጋ',
  'footer.testnet': 'የሙከራ አውታረ መረብ ብቻ። ምንም እውነተኛ ገንዘብ አይቀመጥም ወይም አይተላለፍም።',
  'footer.newProject': 'አዲስ ፕሮጀክት',
  'footer.reviewerQueue': 'የግምገማ ወረፋ',
  'footer.publicRecords': 'ይፋዊ መዝገቦች',
  'footer.admin': 'አስተዳዳሪ',
  'bell.title': 'ማሳወቂያዎች',
  'bell.unread': 'ማሳወቂያዎች፣ {n} ያልተነበቡ',
  'bell.markAll': 'ሁሉንም እንደተነበቡ ምልክት አድርግ',
  'bell.empty': 'ገና ምንም የለም። ግብዣዎች፣ የሙከራ ውጤቶች፣ ክፍያዎች እና ክርክሮች እዚህ ይታያሉ።',
  'bell.unreadPrefix': 'ያልተነበበ፦ ',
  'wallet.signIn': 'ግባ',
  'wallet.profile': 'መገለጫ እና ማሳወቂያዎች',
  'wallet.record': 'ይፋዊ መዝገብ',
  'wallet.signOut': 'ውጣ',
  'lang.label': 'ቋንቋ',
  'lang.other': 'English',
};

const MESSAGES: Record<Lang, Record<MessageKey, string>> = { en, am };

interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18n>({
  lang: 'en',
  setLang: () => undefined,
  t: (key, vars) => format(en[key], vars),
});

function format(text: string, vars?: Record<string, string | number>): string {
  return vars ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? '')) : text;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // English on the server and first paint; the saved choice is applied after mount.
  const [lang, setLangState] = useState<Lang>('en');

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'am' || saved === 'en') setLangState(saved);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    window.localStorage.setItem(STORAGE_KEY, next);
  }, []);

  const value = useMemo<I18n>(
    () => ({ lang, setLang, t: (key, vars) => format(MESSAGES[lang][key] ?? en[key], vars) }),
    [lang, setLang]
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}
