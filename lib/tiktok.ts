// TikTok Pixel — consent state and browser-side event helpers.
//
// The pixel ID is public by design (it ships in client JS), so the literal is a
// safe fallback; the env var only exists so the ID can be swapped without a
// code change. Values are reported in USD — our DB base currency — rather than
// the visitor's displayed currency, so TikTok's revenue figures stay consistent
// regardless of where the buyer is.
//
// Nothing here runs unless the visitor has accepted marketing tracking in the
// consent banner (components/ConsentBanner.tsx). The script itself is only
// injected after that choice (components/TikTokPixel.tsx).

export const TIKTOK_PIXEL_ID =
  process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID || 'D9UCPTBC77UDTFS1R7M0';

// ---------------------------------------------------------------------------
// Consent
// ---------------------------------------------------------------------------

/** First-party cookie holding the visitor's choice. Read on the server too. */
export const CONSENT_COOKIE = 'bd_consent';
/** Fired on window whenever the choice changes. */
export const CONSENT_EVENT = 'bd-consent';
/** Fired on window to reopen the banner (the footer's "Cookie settings"). */
export const CONSENT_OPEN_EVENT = 'bd-consent-open';

export type Consent = 'granted' | 'denied';

// Six months, then the question is asked again.
const CONSENT_MAX_AGE = 60 * 60 * 24 * 180;

const isConsent = (value: unknown): value is Consent => value === 'granted' || value === 'denied';

function setConsentCookie(value: Consent, maxAge: number) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${CONSENT_COOKIE}=${value}; path=/; max-age=${maxAge}; SameSite=Lax${secure}`;
}

/**
 * The stored choice, or null if the visitor has not been asked yet.
 *
 * The cookie is what the server reads. Some browsers (Safari) expire
 * script-set cookies after a week, which would bring the banner back every
 * week, so the choice and its date are also kept in localStorage and the
 * cookie is restored from there while the choice is still within its six
 * months.
 */
export function readConsent(): Consent | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp('(?:^|; )' + CONSENT_COOKIE + '=([^;]*)'));
  const cookie = match ? decodeURIComponent(match[1]) : null;
  if (isConsent(cookie)) return cookie;

  try {
    const stored = JSON.parse(localStorage.getItem(CONSENT_COOKIE) || 'null');
    const ageSeconds = stored ? (Date.now() - Number(stored.at)) / 1000 : Infinity;
    if (stored && isConsent(stored.value) && ageSeconds >= 0 && ageSeconds < CONSENT_MAX_AGE) {
      setConsentCookie(stored.value, Math.floor(CONSENT_MAX_AGE - ageSeconds));
      return stored.value;
    }
  } catch {
    // Storage unavailable or malformed: treat as not asked.
  }
  return null;
}

export function writeConsent(value: Consent) {
  if (typeof document === 'undefined') return;
  setConsentCookie(value, CONSENT_MAX_AGE);
  try {
    localStorage.setItem(CONSENT_COOKIE, JSON.stringify({ value, at: Date.now() }));
  } catch {
    // The cookie alone still records the choice.
  }
  if (value === 'denied') {
    // If the pixel was already running this session, tell it to stop.
    try { window.ttq?.revokeConsent?.(); } catch { /* best-effort */ }
  }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/**
 * The browser's Global Privacy Control signal. Treated as a standing "no":
 * the banner is not shown and the pixel stays off unless the visitor opts in
 * from Cookie settings.
 */
export function hasGlobalPrivacyControl(): boolean {
  return typeof navigator !== 'undefined'
    && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

/**
 * Pages the pixel never runs on, whatever the consent choice: sign-in,
 * sign-up, password reset and the account area (and the admin). Credentials
 * and personal details are entered there, and a marketing script has no
 * business being present.
 */
export function isPixelExcludedPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname.startsWith('/account') || pathname.startsWith('/admin');
}

function mayTrack(): boolean {
  if (typeof window === 'undefined' || !window.ttq) return false;
  if (readConsent() !== 'granted') return false;
  return !isPixelExcludedPath(window.location.pathname);
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

type Ttq = {
  page: () => void;
  track: (event: string, params?: Record<string, unknown>, opts?: { event_id?: string }) => void;
  identify: (params: Record<string, unknown>) => void;
  revokeConsent?: () => void;
  grantConsent?: () => void;
};

declare global {
  interface Window {
    ttq?: Ttq;
  }
}

export type TikTokContent = {
  content_id: string;
  content_name: string;
  content_type: 'product';
  price: number;
  quantity: number;
};

/**
 * Fire a pixel event. Never throws: analytics must not be able to break a
 * checkout. Silently no-ops without consent, on excluded pages, or if the
 * script hasn't loaded (blocked, offline, or still downloading).
 */
export function trackTikTok(
  event: string,
  params?: Record<string, unknown>,
  eventId?: string,
) {
  try {
    if (!mayTrack()) return;
    window.ttq!.track(event, params ?? {}, eventId ? { event_id: eventId } : undefined);
  } catch {
    // Ignore — analytics is best-effort.
  }
}

/** Count a page view (called on load and on client-side navigation). */
export function pageTikTok() {
  try {
    if (!mayTrack()) return;
    window.ttq!.page();
  } catch {
    // Ignore — analytics is best-effort.
  }
}

/**
 * Attach identifiers to the current visitor for match-quality purposes. The
 * pixel normalises and SHA-256 hashes these in the browser; raw values never
 * leave the page.
 */
export function identifyTikTok(params: { email?: string; phone?: string }) {
  try {
    if (!mayTrack()) return;
    const payload: Record<string, unknown> = {};
    if (params.email) payload.email = params.email.trim().toLowerCase();
    if (params.phone) payload.phone_number = params.phone.replace(/[^\d+]/g, '');
    if (Object.keys(payload).length) window.ttq!.identify(payload);
  } catch {
    // Ignore — analytics is best-effort.
  }
}

/** Build a `contents` array from cart-shaped lines. */
export function toContents(
  lines: Array<{ id: number | string; name: string; priceUsd: number; quantity: number }>,
): TikTokContent[] {
  return lines.map(l => ({
    content_id: String(l.id),
    content_name: l.name,
    content_type: 'product' as const,
    price: Number(l.priceUsd.toFixed(2)),
    quantity: l.quantity,
  }));
}
