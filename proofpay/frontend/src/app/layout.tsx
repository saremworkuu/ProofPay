import type { Metadata } from 'next';
import { AppShell } from '@/components/AppShell';
import './globals.css';

export const metadata: Metadata = {
  title: 'ProofPay — Automated Test Escrow for Freelance Software',
  description:
    'Lock project budgets in a testnet smart contract and release payment one feature at a time after agreed automated checks pass.',
  openGraph: {
    title: 'ProofPay — Automated Test Escrow for Freelance Software',
    description:
      'Lock project budgets in a testnet smart contract and release payment one feature at a time after agreed automated checks pass.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
  },
};

const metamaskGuardScript = `(function () {
  function isMetaMaskExtError(msg, src, stack) {
    var m = String(msg || '');
    var s = String(src || '') + ' ' + String(stack || '');
    return m.indexOf('Failed to connect to MetaMask') !== -1 && s.indexOf('chrome-extension://') !== -1;
  }
  window.addEventListener('unhandledrejection', function (event) {
    var r = event.reason;
    if (isMetaMaskExtError(r && r.message, r && r.fileName, r && r.stack)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  window.addEventListener('error', function (event) {
    var err = event.error;
    if (isMetaMaskExtError(event.message || (err && err.message), event.filename, err && err.stack)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: metamaskGuardScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700&family=DM+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        suppressHydrationWarning
        className="bg-slate-50 text-slate-900 antialiased selection:bg-blue-100 selection:text-blue-900"
      >
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
