'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  CONSENT_EVENT,
  CONSENT_OPEN_EVENT,
  hasGlobalPrivacyControl,
  readConsent,
  writeConsent,
  type Consent,
} from '../lib/tiktok';

// 'pending' is the server render and the first client render (the cookie
// cannot be read yet); 'unset' means the visitor has genuinely not chosen.
type ConsentState = Consent | 'unset' | 'pending';

function subscribe(onChange: () => void) {
  window.addEventListener(CONSENT_EVENT, onChange);
  return () => window.removeEventListener(CONSENT_EVENT, onChange);
}

/** The visitor's stored choice, kept in step across components. */
export function useConsent(): ConsentState {
  return useSyncExternalStore<ConsentState>(
    subscribe,
    () => readConsent() ?? 'unset',
    () => 'pending',
  );
}

/** Reopen the banner from anywhere (the footer's "Cookie settings" link). */
export function openConsentSettings() {
  window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
}

// A small, non-blocking consent notice for the one optional tracker the site
// uses: the TikTok pixel. Nothing is loaded until "Accept". Both choices are
// given equal weight, the choice is remembered for six months, and it can be
// changed at any time from the footer.
export default function ConsentBanner() {
  const consent = useConsent();
  const [reopened, setReopened] = useState(false);

  useEffect(() => {
    const open = () => setReopened(true);
    window.addEventListener(CONSENT_OPEN_EVENT, open);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, open);
  }, []);

  // Asked once, unless the browser already says "do not track me" (Global
  // Privacy Control), in which case the answer is taken as no without asking.
  const unanswered = consent === 'unset' && !hasGlobalPrivacyControl();
  if (consent === 'pending' || (!unanswered && !reopened)) return null;

  const choose = (value: Consent) => {
    writeConsent(value);
    setReopened(false);
  };

  return (
    <section
      aria-label="Cookie preferences"
      className="consent enter"
      style={{
        position: 'fixed', zIndex: 150,
        left: 'max(1rem, env(safe-area-inset-left, 0px))',
        bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
        width: 'min(400px, calc(100vw - 2rem))',
        backgroundColor: '#FAF7F4', border: '1px solid #2C2C2C',
        boxShadow: '0 8px 32px rgba(44,44,44,0.12)',
        padding: '1.25rem',
      }}
    >
      <h2 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.05rem', fontWeight: 500, color: '#2C2C2C', marginBottom: '0.5rem' }}>
        A note on cookies
      </h2>
      <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#5C5450', lineHeight: 1.65, marginBottom: '1rem' }}>
        We&apos;d like to use a TikTok pixel to see which of our ads lead to visits and orders.
        It only loads if you accept.{' '}
        <Link href="/privacy#cookies" style={{ color: '#2C2C2C', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
          Privacy policy
        </Link>
        {consent === 'granted' || consent === 'denied' ? (
          <span role="status"> You currently have it {consent === 'granted' ? 'switched on' : 'switched off'}.</span>
        ) : null}
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
        <button type="button" onClick={() => choose('denied')} style={{
          minHeight: '44px', border: '1px solid #2C2C2C', color: '#2C2C2C',
          fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.16em', textTransform: 'uppercase',
        }}>
          Decline
        </button>
        <button type="button" onClick={() => choose('granted')} style={{
          minHeight: '44px', border: '1px solid #2C2C2C', backgroundColor: '#2C2C2C', color: '#FAF7F4',
          fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.16em', textTransform: 'uppercase',
        }}>
          Accept
        </button>
      </div>
    </section>
  );
}
