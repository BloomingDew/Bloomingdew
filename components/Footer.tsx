'use client';

import Link from 'next/link';
import { openConsentSettings } from './ConsentBanner';

const INSTAGRAM_URL = 'https://www.instagram.com/bloomingdeww/';

export default function Footer() {
  return (
    <footer style={{
      backgroundColor: '#2C2C2C',
      color: '#E8DDD3',
      padding: 'clamp(3rem, 7vw, 4rem) var(--gutter) calc(2rem + env(safe-area-inset-bottom, 0px))',
      marginTop: 'auto',
    }}>
      <div className="footer-grid">

        {/* Brand */}
        <div className="footer-brand">
          <p style={{
            fontFamily: "'Playfair Display', serif",
            fontSize: '1.3rem',
            fontWeight: 500,
            color: '#FAF7F4',
            marginBottom: '0.75rem',
          }}>
            Bloomingdew
          </p>
          <p style={{ fontSize: '0.88rem', lineHeight: 1.8, color: '#9A8F87', maxWidth: '28ch' }}>
            Handcrafted clothing made with love. Every piece tells a story.
          </p>
        </div>

        <nav aria-label="Shop">
          <h2 style={footerHeading}>Explore</h2>
          <ul style={listStyle}>
            <li><Link href="/shop" className="footer-link">Shop All</Link></li>
            <li><Link href="/custom" className="footer-link">Made for You</Link></li>
            <li><Link href="/order-guide" className="footer-link">Order Guide</Link></li>
            <li><Link href="/about" className="footer-link">About</Link></li>
          </ul>
        </nav>

        <nav aria-label="Help and policies">
          <h2 style={footerHeading}>Help</h2>
          <ul style={listStyle}>
            <li><Link href="/faq" className="footer-link">FAQ</Link></li>
            <li><Link href="/contact" className="footer-link">Contact</Link></li>
            <li><Link href="/refund-policy" className="footer-link">Refund Policy</Link></li>
            <li><Link href="/privacy" className="footer-link">Privacy Policy</Link></li>
            <li><Link href="/terms" className="footer-link">Terms</Link></li>
            <li>
              <button type="button" className="footer-link" onClick={openConsentSettings}>
                Cookie settings
              </button>
            </li>
          </ul>
        </nav>

        {/* Only channels with a real address are listed. The TikTok and
            Facebook entries pointed at "#" and have been removed; add them
            back here when the accounts exist. */}
        <div>
          <h2 style={footerHeading}>Get in Touch</h2>
          <ul style={listStyle}>
            <li>
              <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="footer-link">
                Instagram<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
            <li><a href="mailto:info@bloomingdew.com" className="footer-link">info@bloomingdew.com</a></li>
          </ul>
        </div>
      </div>

      <div style={{
        maxWidth: '1280px',
        margin: '0 auto',
        paddingTop: '1.5rem',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.5rem 1rem',
        fontSize: '0.78rem',
        color: '#9A8F87',
      }}>
        <span>© {new Date().getFullYear()} Bloomingdew. All rights reserved.</span>
        <span>Made with love.</span>
      </div>

      <style>{`
        .footer-grid {
          max-width: 1280px; margin: 0 auto;
          display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 2.5rem 1.5rem; padding-bottom: 2.5rem;
          border-bottom: 1px solid #9A8F8740;
        }
        .footer-brand { grid-column: 1 / -1; }
        @media (min-width: 768px) {
          .footer-grid { grid-template-columns: 1.4fr 1fr 1fr 1fr; gap: 3rem; }
          .footer-brand { grid-column: auto; }
        }
        /* 44px rows on touch; the text keeps its size. */
        .footer-link {
          display: inline-flex; align-items: center; min-height: 44px;
          font-family: var(--sans); font-size: 0.88rem; font-weight: 300;
          color: #9A8F87; text-align: left; overflow-wrap: anywhere;
        }
        @media (hover: hover) and (pointer: fine) {
          .footer-link { min-height: 32px; }
          .footer-link:hover { color: #FAF7F4; opacity: 1; }
        }
      `}</style>
    </footer>
  );
}

const footerHeading: React.CSSProperties = {
  fontFamily: "'Jost', sans-serif",
  fontWeight: 500,
  fontSize: '0.75rem',
  letterSpacing: '0.15em',
  textTransform: 'uppercase',
  color: '#FAF7F4',
  marginBottom: '0.5rem',
};

const listStyle: React.CSSProperties = {
  listStyle: 'none',
  display: 'flex',
  flexDirection: 'column',
};
