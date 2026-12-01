'use client';

import Script from 'next/script';
import { Suspense, useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { TIKTOK_PIXEL_ID, isPixelExcludedPath, pageTikTok } from '../lib/tiktok';
import { useConsent } from './ConsentBanner';

// One page view per URL: on first load once the pixel is allowed, and on every
// client-side navigation after that. (The vendor snippet's own ttq.page() call
// is removed below so the landing page is not counted twice.) pageTikTok
// itself refuses to fire without consent or on an excluded page.
function PageViews() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    // The snippet defines window.ttq when its inline script runs, which can
    // be a tick after this effect on the very first render: wait briefly.
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fire = () => {
      if (window.ttq) { pageTikTok(); return; }
      if (tries++ < 20) timer = setTimeout(fire, 100);
    };
    fire();
    return () => { if (timer) clearTimeout(timer); };
  }, [pathname, searchParams]);

  return null;
}

// The TikTok pixel, loaded only after the visitor accepts it in the consent
// banner. Until then no request is made to TikTok at all. It is never loaded
// on account and sign-in pages (see isPixelExcludedPath).
export default function TikTokPixel() {
  const consent = useConsent();
  const pathname = usePathname();

  if (consent !== 'granted' || isPixelExcludedPath(pathname)) return null;

  return (
    <>
      <Script id="tiktok-pixel" strategy="afterInteractive">
        {`
!function (w, d, t) {
  w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(
var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=document.createElement("script")
;n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=document.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};
  ttq.load('${TIKTOK_PIXEL_ID}');
}(window, document, 'ttq');
        `}
      </Script>
      {/* useSearchParams needs a boundary or it opts every page out of static rendering. */}
      <Suspense fallback={null}>
        <PageViews />
      </Suspense>
    </>
  );
}
