'use client';

import { Languages } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

/** English / Amharic switch (SRS 7.1). Remembered in this browser. */
export function LanguageSwitch() {
  const { lang, setLang, t } = useI18n();
  const next = lang === 'en' ? 'am' : 'en';
  return (
    <button
      type="button"
      onClick={() => setLang(next)}
      lang={next}
      aria-label={`${t('lang.label')}: ${t('lang.other')}`}
      className="inline-flex items-center gap-1.5 rounded-md px-2 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 min-h-[40px] cursor-pointer"
    >
      <Languages className="w-4 h-4 text-slate-500" aria-hidden="true" />
      <span>{t('lang.other')}</span>
    </button>
  );
}
