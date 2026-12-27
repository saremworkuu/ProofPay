'use client';

import React, { useCallback } from 'react';
import NextLink from 'next/link';
import { usePathname, useRouter as useNextRouter } from 'next/navigation';

export function RouterProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export function useRouter() {
  const pathname = usePathname() || '/';
  const nextRouter = useNextRouter();

  const navigate = useCallback(
    (to: string, options?: { replace?: boolean }) => {
      const target = to.startsWith('/') ? to : `/${to}`;
      if (options?.replace) {
        nextRouter.replace(target);
      } else {
        nextRouter.push(target);
      }
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [nextRouter]
  );

  return { pathname, navigate };
}

export function Link({
  href,
  children,
  className,
  onClick,
  ...rest
}: Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string }) {
  return (
    <NextLink href={href} prefetch={true} className={className} onClick={onClick} {...rest}>
      {children}
    </NextLink>
  );
}
