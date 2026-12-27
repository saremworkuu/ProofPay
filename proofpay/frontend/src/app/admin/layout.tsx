import type { Metadata } from 'next';
import { AdminShell } from '@/components/AdminShell';

export const metadata: Metadata = {
  title: 'ProofPay Admin — Governance Console',
  description:
    'Dedicated governance console for managing approved reviewers, read-only oversight, and the new-project pause control.',
};

export default function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <AdminShell>{children}</AdminShell>;
}
