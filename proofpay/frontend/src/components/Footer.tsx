'use client';

import { DEMO_WALLETS } from '../lib/api';
import { IS_BACKEND } from '../lib/config';
import { useI18n } from '../lib/i18n';
import { Link } from '../lib/router';

export function Footer() {
  const { t } = useI18n();
  return (
    <footer className="mt-16 border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-display text-base font-bold text-slate-900">ProofPay</p>
          <p className="mt-1 text-sm text-slate-500">
            {t('footer.testnet')}
          </p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
          <Link href="/projects" className="hover:text-slate-900">
            {t('nav.projects')}
          </Link>
          <Link href="/projects/new" className="hover:text-slate-900">
            {t('footer.newProject')}
          </Link>
          <Link href="/reviewer" className="hover:text-slate-900">
            {t('footer.reviewerQueue')}
          </Link>
          {!IS_BACKEND && (
            <Link href={`/records/${DEMO_WALLETS.developer}`} className="hover:text-slate-900">
              {t('footer.publicRecords')}
            </Link>
          )}
          <Link href="/admin" className="hover:text-slate-900">
            {t('footer.admin')}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
