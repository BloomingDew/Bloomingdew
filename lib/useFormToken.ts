'use client';

import { useEffect, useState } from 'react';

/**
 * Fetches the anti-bot token the enquiry endpoint requires. Include the
 * returned value as `formToken` in the POST body, and render an off-screen
 * `website` input (the honeypot) that stays empty for humans.
 */
export function useFormToken(): string {
  const [token, setToken] = useState('');
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Tokens expire after 2 hours, so a tab left open would otherwise submit
    // a dead one. Fetch a fresh token well inside that window, and retry soon
    // if a fetch fails (e.g. a brief connection drop on page load).
    const REFRESH_MS = 45 * 60 * 1000;
    const RETRY_MS = 5_000;

    const load = () => {
      fetch('/api/enquiry', { cache: 'no-store' })
        .then(r => r.json())
        .then(d => {
          if (cancelled) return;
          if (d?.token) setToken(d.token);
          timer = setTimeout(load, d?.token ? REFRESH_MS : RETRY_MS);
        })
        .catch(() => {
          if (!cancelled) timer = setTimeout(load, RETRY_MS);
        });
    };
    load();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);
  return token;
}

/** Props for the honeypot input — visually gone, present to bots. */
export const honeypotProps = {
  name: 'website',
  tabIndex: -1,
  autoComplete: 'off',
  'aria-hidden': true,
  style: { position: 'absolute', left: '-9999px', width: '1px', height: '1px', opacity: 0 },
} as const;
