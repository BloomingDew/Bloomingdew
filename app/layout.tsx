import './globals.css';
import type { Metadata, Viewport } from 'next';
import { Playfair_Display, Jost } from 'next/font/google';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import SiteShell from '../components/SiteShell';
import { SITE_URL, SITE_NAME, DEFAULT_DESCRIPTION } from '../lib/seo';

// Brand fonts, self-hosted by next/font at build time: no render-blocking
// request to Google, no layout shift while they load. Both are variable fonts,
// so one file covers every weight the site uses. latin-ext carries the naira
// and cedi signs used in prices.
const playfair = Playfair_Display({
  subsets: ['latin', 'latin-ext'],
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-playfair',
});

const jost = Jost({
  subsets: ['latin', 'latin-ext'],
  display: 'swap',
  variable: '--font-jost',
});

// This layout is intentionally a SERVER component. Metadata is only honoured
// when exported from a layout.tsx or page.tsx, and never from a client one —
// which is why the site previously had no title tag anywhere.
//
// No `alternates.canonical` here on purpose: metadata is inherited, so a
// canonical at the root made every page without its own (account, wishlist,
// checkout, ...) claim the home page as its canonical URL. Each indexable page
// sets its own canonical instead (see pageMetadata in lib/seo.ts).
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Bloomingdew | Handcrafted Clothing, Made in Lagos',
    // Pages set only their own name; this supplies the brand.
    template: '%s | Bloomingdew',
  },
  description: DEFAULT_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    locale: 'en_GB',
    url: SITE_URL,
    title: 'Bloomingdew | Handcrafted Clothing, Made in Lagos',
    description: DEFAULT_DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Bloomingdew | Handcrafted Clothing, Made in Lagos',
    description: DEFAULT_DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'large' },
  },
};

// viewport-fit=cover lets the page paint under the notch and home indicator;
// fixed UI pads itself back out with env(safe-area-inset-*). Zoom is left
// enabled: input zoom is fixed at the cause (16px fields), not by locking it.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Matches the header, which is the colour at the very top of every page.
  themeColor: '#FAF7F4',
};

// Organization markup, sitewide. Only claims that are true and verifiable:
// no ratings, no invented awards.
const organizationLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: SITE_NAME,
  url: SITE_URL,
  logo: `${SITE_URL}/logo.png`,
  description: DEFAULT_DESCRIPTION,
  email: 'info@bloomingdew.com',
  address: {
    '@type': 'PostalAddress',
    addressLocality: 'Lagos',
    addressCountry: 'NG',
  },
  sameAs: ['https://www.instagram.com/bloomingdeww/'],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${playfair.variable} ${jost.variable}`}>
      {/* dvh, with vh as the fallback: the footer sits at the bottom of the
          visible area on phones rather than under the browser chrome. */}
      <body style={{ display: 'flex', flexDirection: 'column', minHeight: '100dvh' }}>
        <SiteShell>{children}</SiteShell>
        <Analytics />
        <SpeedInsights />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationLd) }}
        />
      </body>
    </html>
  );
}
