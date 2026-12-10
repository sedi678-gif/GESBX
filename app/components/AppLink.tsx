"use client";

import React from 'react';

function normalizeHref(href: string): string {
  if (!href || href.startsWith('http') || href.startsWith('mailto:')) return href;
  if (href.includes('?')) {
    const [path, query] = href.split('?');
    const base = path === '/' ? '/' : path.endsWith('/') ? path : `${path}/`;
    return `${base}?${query}`;
  }
  return href === '/' ? '/' : href.endsWith('/') ? href : `${href}/`;
}

type AppLinkProps = React.AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
};

/** Static export + Capacitor üçün etibarlı səhifə keçidi */
export default function AppLink({ href, children, onClick, ...rest }: AppLinkProps) {
  const path = normalizeHref(href);

  const isExternal = path.startsWith('http://')
    || path.startsWith('https://')
    || path.startsWith('mailto:')
    || path.startsWith('tel:');

  if (isExternal) {
    return <a href={path} onClick={onClick} {...rest}>{children}</a>;
  }

  // Static export (output: 'export') hosts may not serve the App Router's
  // client-side RSC navigation payload for every route. A normal document
  // navigation requests the generated HTML file directly and avoids the
  // blank "page couldn't load" state on route changes. Firebase auth persists
  // in the browser, so the session survives this navigation.
  return <a href={path} onClick={onClick} {...rest}>{children}</a>;
}
