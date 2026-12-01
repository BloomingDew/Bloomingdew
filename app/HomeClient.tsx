'use client';

import { useId, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import ProductCard, { RAIL_SIZES } from '../components/ProductCard';
import { useFormToken, honeypotProps } from '../lib/useFormToken';
import type { ProductCardData } from '../lib/products';
import type { HomeContent } from './api/new-collection/data';

const INSTAGRAM_URL = 'https://www.instagram.com/bloomingdeww/';
const DEFAULT_MARQUEE = 'New Collection · Handmade in Nigeria · Made to Order';

// All content arrives as props from the server page (app/page.tsx); nothing
// here is fetched in the browser except the newsletter form's own token.
export default function Home({ content, featured }: { content: HomeContent; featured: ProductCardData[] }) {
  const formToken = useFormToken();
  const [honeypot, setHoneypot] = useState('');
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterStatus, setNewsletterStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const emailId = useId();

  const { title: collectionTitle, products: collection, heroImageUrl: heroImage } = content;

  const handleNewsletterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewsletterStatus('sending');
    try {
      const res = await fetch('/api/enquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formToken, website: honeypot,
          type: 'newsletter',
          first_name: 'Newsletter',
          email: newsletterEmail,
          message: 'Newsletter signup from the homepage.',
        }),
      });
      setNewsletterStatus(res.ok ? 'sent' : 'error');
    } catch {
      setNewsletterStatus('error');
    }
  };

  // Normalise the admin-entered text into a " · "-separated loop segment.
  const marqueeText = (content.marqueeText || DEFAULT_MARQUEE).replace(/[\s·]+$/, '');
  const repeated = (marqueeText + ' · ').repeat(6);

  return (
    <div>

      {/* ── Hero ── */}
      <section className={`hero-section${heroImage ? '' : ' hero-no-image'}`} style={{ position: 'relative', backgroundColor: '#1A1208' }}>
        {/* Text */}
        <div className="hero-copy">
          {/* The season line is the collection title set in the admin, so it
              can never go stale the way a hard-coded "SS 2025" did. */}
          <p className="enter" style={{
            fontFamily: "'Jost', sans-serif", fontSize: '0.72rem',
            letterSpacing: '0.3em', textTransform: 'uppercase',
            color: '#C9A882', marginBottom: '1.5rem',
          }}>
            Bloomingdew — {collectionTitle}
          </p>
          <h1 className="enter enter-1" style={{
            fontFamily: "'Playfair Display', serif",
            fontSize: 'clamp(2.6rem, 5vw, 4.5rem)',
            fontWeight: 500, color: '#FAF7F4',
            lineHeight: 1.1, marginBottom: '1.5rem',
            letterSpacing: '-0.01em',
          }}>
            Wear the<br />
            <em style={{ color: '#C9A882', fontStyle: 'italic' }}>feeling.</em>
          </h1>
          <p className="enter enter-2" style={{
            fontFamily: "'Jost', sans-serif", fontSize: '1rem',
            fontWeight: 300, color: '#9A8F87',
            lineHeight: 1.8, marginBottom: '2.5rem',
            maxWidth: '380px',
          }}>
            Handcrafted pieces that move with you — each garment made with intention, designed to be felt as much as seen.
          </p>
          <Link href="/shop" className="enter enter-3" style={{
            display: 'inline-flex', alignItems: 'center', backgroundColor: '#C9A882',
            color: '#1A1208', padding: '0 2.25rem', minHeight: '52px',
            fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
            letterSpacing: '0.18em', textTransform: 'uppercase', fontWeight: 500,
            alignSelf: 'flex-start',
          }}>
            Shop the Collection
          </Link>
        </div>

        {/* Editorial frame: the admin-managed hero image (Media → Homepage
            Hero). Without one it is a quiet gradient, with no placeholder
            caption, and it is dropped entirely on a phone. */}
        <div className="hero-media" style={{
          position: 'relative', overflow: 'hidden',
          background: 'linear-gradient(160deg, #3D2B1F 0%, #1A1208 60%, #2C1A0E 100%)',
        }}>
          {heroImage && (
            <Image
              src={heroImage}
              alt=""
              fill
              // The one image worth preloading on this page: it is the LCP.
              preload
              loading="eager"
              fetchPriority="high"
              // Full width when stacked on a phone, half the viewport beside
              // the copy from 700px up.
              sizes="(max-width: 699px) 100vw, 50vw"
              style={{ objectFit: 'cover', objectPosition: 'center top' }}
            />
          )}
          <div aria-hidden="true" style={{
            position: 'absolute', top: '8%', left: '8%', right: '8%', bottom: '8%',
            border: '1px solid #C9A88240', zIndex: 1, pointerEvents: 'none',
          }} />
          <div aria-hidden="true" className="hero-blend" />
        </div>
      </section>

      {/* ── Marquee strip ──
          Pure CSS, compositor-driven. Screen readers get the sentence once. */}
      <div role="note" aria-label={marqueeText} style={{
        backgroundColor: '#C9A882', overflow: 'hidden',
        padding: '0.85rem 0', whiteSpace: 'nowrap',
      }}>
        <div className="marquee-track" aria-hidden="true">
          {[0, 1].map(i => (
            <span key={i} style={{
              display: 'inline-block',
              fontFamily: "'Jost', sans-serif", fontSize: '0.72rem',
              letterSpacing: '0.2em', textTransform: 'uppercase',
              color: '#1A1208', fontWeight: 500,
            }}>
              {repeated}
            </span>
          ))}
        </div>
      </div>

      {/* ── New Collection ── */}
      {collection.length > 0 && (
        <ProductRail eyebrow="Just Arrived" title={collectionTitle} products={collection} />
      )}

      {/* ── Best Sellers ── (omitted, heading and all, when none are set) */}
      {featured.length > 0 && (
        <ProductRail eyebrow="Customer Favourites" title="Best Sellers" products={featured} />
      )}

      {/* ── Made for You ──
          Was a two-column banner whose image half was a live "Lookbook image"
          placeholder. There is no lookbook image to show, so the banner is
          now the copy alone, centred. */}
      <section style={{
        backgroundColor: '#1A1208', marginTop: 'var(--section-y)',
        padding: 'var(--section-y) var(--gutter)', textAlign: 'center',
      }}>
        <div style={{ maxWidth: '560px', margin: '0 auto' }}>
          <p style={eyebrowStyle}>Made for You</p>
          <h2 style={{
            fontFamily: "'Playfair Display', serif",
            fontSize: 'clamp(2rem, 3.5vw, 3.2rem)',
            fontWeight: 500, color: '#FAF7F4',
            lineHeight: 1.15, marginBottom: '1.5rem',
          }}>
            Made for you,{' '}
            <em style={{ color: '#C9A882' }}>exactly.</em>
          </h2>
          <p style={{
            fontFamily: "'Jost', sans-serif", fontSize: '0.95rem',
            fontWeight: 300, color: '#9A8F87',
            lineHeight: 1.8, marginBottom: '2.5rem',
          }}>
            Need a size we don&apos;t stock, or a piece imagined entirely from scratch? Either way, we&apos;ll make it yours.
          </p>
          <Link href="/custom" style={{
            display: 'inline-flex', alignItems: 'center', border: '1px solid #C9A882',
            color: '#C9A882', padding: '0 2.25rem', minHeight: '52px',
            fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
            letterSpacing: '0.18em', textTransform: 'uppercase',
          }}>
            Explore Made for You
          </Link>
        </div>
      </section>

      {/* ── Brand Story ── */}
      <section style={{
        backgroundColor: '#E8DDD3', padding: 'var(--section-y) var(--gutter)',
        position: 'relative', overflow: 'hidden',
      }}>
        {/* large decorative letter */}
        <div aria-hidden="true" style={{
          position: 'absolute', top: '-0.2em', left: '-0.05em',
          fontFamily: "'Playfair Display', serif", fontSize: '28vw',
          fontWeight: 700, color: '#D4C4B510', lineHeight: 1,
          userSelect: 'none', pointerEvents: 'none',
        }}>B</div>
        <div style={{ maxWidth: '720px', margin: '0 auto', textAlign: 'center', position: 'relative' }}>
          <p style={{ ...eyebrowStyle, color: '#9A8F87' }}>Our Story</p>
          <h2 style={{
            fontFamily: "'Playfair Display', serif",
            fontSize: 'clamp(1.8rem, 4vw, 3rem)',
            fontWeight: 500, color: '#2C2C2C',
            lineHeight: 1.25, marginBottom: '1.5rem',
          }}>
            Every stitch is made with intention.
          </h2>
          <p style={{
            fontFamily: "'Jost', sans-serif", fontSize: '1rem',
            fontWeight: 300, color: '#5C5450',
            lineHeight: 1.9, marginBottom: '2.5rem',
          }}>
            Bloomingdew was born from a love of fabric, form, and the women who wear both with ease.
            Each piece is handcrafted in Nigeria — no shortcuts, no compromises. Just clothing made to last.
          </p>
          <Link href="/about" style={{
            display: 'inline-flex', alignItems: 'center', backgroundColor: '#2C2C2C',
            color: '#FAF7F4', padding: '0 2.5rem', minHeight: '52px',
            fontFamily: "'Jost', sans-serif", fontSize: '0.75rem',
            letterSpacing: '0.18em', textTransform: 'uppercase',
          }}>Meet the Maker</Link>
        </div>
      </section>

      {/* ── Instagram ──
          A plain invitation to follow. The four empty placeholder tiles that
          stood in for posts are gone; there is no feed integration to fill them. */}
      <section style={{ padding: 'clamp(3rem, 7vw, 5rem) var(--gutter)', backgroundColor: '#FAF7F4', textAlign: 'center' }}>
        <p style={{ ...eyebrowStyle, marginBottom: '0.5rem' }}>Follow us</p>
        <h2 style={{
          fontFamily: "'Playfair Display', serif",
          fontSize: 'clamp(1.6rem, 3vw, 2.2rem)',
          fontWeight: 500, color: '#2C2C2C', marginBottom: '0.5rem',
        }}>
          <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
            @bloomingdeww<span className="sr-only"> on Instagram (opens in a new tab)</span>
          </a>
        </h2>
        <p style={{
          fontFamily: "'Jost', sans-serif", fontSize: '0.88rem',
          fontWeight: 300, color: '#9A8F87', marginBottom: '1.75rem',
        }}>On Instagram for new arrivals, behind the scenes &amp; styling inspiration.</p>
        <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" style={{
          display: 'inline-flex', alignItems: 'center', gap: '0.6rem',
          border: '1px solid #2C2C2C', color: '#2C2C2C', padding: '0 1.75rem', minHeight: '48px',
          fontFamily: "'Jost', sans-serif", fontSize: '0.75rem',
          letterSpacing: '0.16em', textTransform: 'uppercase',
        }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>
          </svg>
          Follow on Instagram
        </a>
      </section>

      {/* ── Newsletter ── */}
      <section style={{ padding: 'var(--section-y) var(--gutter)', backgroundColor: '#1A1208', position: 'relative', overflow: 'hidden' }}>
        <div aria-hidden="true" style={{
          position: 'absolute', top: '-10%', right: '-5%',
          width: '40vw', height: '40vw', borderRadius: '50%',
          background: 'radial-gradient(circle, #C9A88212, transparent 70%)',
          pointerEvents: 'none',
        }} />
        <div style={{ maxWidth: '560px', margin: '0 auto', textAlign: 'center', position: 'relative' }}>
          <p style={{ ...eyebrowStyle, marginBottom: '1rem' }}>Stay in the loop</p>
          <h2 style={{
            fontFamily: "'Playfair Display', serif",
            fontSize: 'clamp(1.8rem, 3.5vw, 2.6rem)',
            fontWeight: 500, color: '#FAF7F4',
            lineHeight: 1.2, marginBottom: '1rem',
          }}>
            New pieces.<br />First access.
          </h2>
          <p style={{
            fontFamily: "'Jost', sans-serif", fontSize: '0.9rem',
            fontWeight: 300, color: '#9A8F87',
            lineHeight: 1.8, marginBottom: '2.5rem',
          }}>
            Sign up to hear about new collections, behind-the-scenes, and exclusive early access.
          </p>
          {newsletterStatus === 'sent' ? (
            <p role="status" style={{
              fontFamily: "'Jost', sans-serif", fontSize: '0.9rem',
              fontWeight: 300, color: '#C9A882', letterSpacing: '0.05em',
            }}>
              Thank you — you&apos;re on the list.
            </p>
          ) : (
            <form onSubmit={handleNewsletterSubmit} className="newsletter-form">
              <input {...honeypotProps} value={honeypot} onChange={e => setHoneypot(e.target.value)} />
              <label htmlFor={emailId} className="sr-only">Email address</label>
              <input
                id={emailId}
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                enterKeyHint="send"
                required
                value={newsletterEmail}
                onChange={e => setNewsletterEmail(e.target.value)}
                placeholder="Your email address"
                aria-describedby={newsletterStatus === 'error' ? `${emailId}-error` : undefined}
                style={{
                  flex: 1, minWidth: 0, padding: '0 1.2rem', minHeight: '52px',
                  border: '1px solid #9A8F8750',
                  backgroundColor: '#ffffff08', color: '#FAF7F4',
                  fontFamily: "'Jost', sans-serif", fontSize: '1rem',
                  fontWeight: 300, outline: 'none', borderRadius: 0,
                }}
              />
              <button type="submit" disabled={newsletterStatus === 'sending'} style={{
                padding: '0 1.5rem', minHeight: '52px', backgroundColor: '#C9A882', color: '#1A1208',
                fontFamily: "'Jost', sans-serif",
                fontSize: '0.72rem', letterSpacing: '0.15em', textTransform: 'uppercase',
                whiteSpace: 'nowrap', fontWeight: 500,
              }}>
                {newsletterStatus === 'sending' ? 'Signing up…' : 'Sign Up'}
              </button>
            </form>
          )}
          {newsletterStatus === 'error' && (
            <p id={`${emailId}-error`} role="alert" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#C0392B', marginTop: '0.8rem' }}>
              Something went wrong. Please try again.
            </p>
          )}
          <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', fontWeight: 300, color: '#9A8F87', marginTop: '1.25rem' }}>
            See our <Link href="/privacy" style={{ borderBottom: '1px solid #9A8F8780' }}>privacy policy</Link> for how we use your email.
          </p>
        </div>
      </section>

      <style>{`
        /* Hero: one column on a phone, copy beside the image from 700px. The
           height uses svh (the smallest the viewport gets, minus the sticky
           header), so nothing is cut off and nothing shifts as the mobile
           URL bar collapses. */
        .hero-section { display: grid; grid-template-columns: minmax(0, 1fr); }
        .hero-copy {
          display: flex; flex-direction: column; justify-content: center;
          padding: clamp(3rem, 12vw, 5rem) var(--gutter);
          position: relative; z-index: 2;
        }
        .hero-media { aspect-ratio: 4 / 5; max-height: 72svh; width: 100%; }
        .hero-no-image .hero-media { display: none; }
        .hero-blend {
          position: absolute; inset: 0; z-index: 3;
          background: linear-gradient(to bottom, #1A1208 0%, transparent 18%);
        }
        @media (min-width: 700px) {
          .hero-section {
            grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
            min-height: min(calc(100svh - var(--header-h)), 900px);
          }
          .hero-copy { padding: clamp(3rem, 6vw, 6rem) clamp(2rem, 5vw, 5rem); }
          .hero-media, .hero-no-image .hero-media { display: block; aspect-ratio: auto; max-height: none; }
          .hero-blend { background: linear-gradient(to right, #1A1208 0%, transparent 30%); }
        }
        .newsletter-form { display: flex; max-width: 440px; margin: 0 auto; }
        .newsletter-form input[type='email'] { border-right: none !important; }
        @media (max-width: 480px) {
          .newsletter-form { flex-direction: column; gap: 0.75rem; }
          .newsletter-form input[type='email'] { border-right: 1px solid #9A8F8750 !important; flex: none !important; }
        }
      `}</style>
    </div>
  );
}

const eyebrowStyle: React.CSSProperties = {
  fontFamily: "'Jost', sans-serif", fontSize: '0.72rem',
  letterSpacing: '0.28em', textTransform: 'uppercase',
  color: '#C9A882', marginBottom: '1.2rem',
};

// A horizontal rail of product cards on native scroll-snap.
//
// It replaces a conveyor belt that slid sideways forever: cards moved while
// people tried to tap them, every card (and photo) was rendered twice to fake
// the loop, and the duplicate links were hidden from screen readers but still
// focusable. Here nothing moves unless the visitor swipes, scrolls or uses
// the arrow buttons (shown only where there is a mouse).
function ProductRail({ eyebrow, title, products }: { eyebrow: string; title: string; products: ProductCardData[] }) {
  const railRef = useRef<HTMLDivElement>(null);
  const headingId = useId();

  const scrollByPage = (direction: 1 | -1) => {
    const rail = railRef.current;
    if (!rail) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    rail.scrollBy({ left: direction * rail.clientWidth * 0.8, behavior: reduce ? 'auto' : 'smooth' });
  };

  return (
    <section aria-labelledby={headingId} style={{ paddingTop: 'var(--section-y)', backgroundColor: '#FAF7F4' }}>
      <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '1rem', paddingBottom: '2rem' }}>
        <div style={{ minWidth: 0 }}>
          <p style={{ ...eyebrowStyle, marginBottom: '0.6rem' }}>{eyebrow}</p>
          <h2 id={headingId} className="wrap-anywhere" style={{
            fontFamily: "'Playfair Display', serif",
            fontSize: 'clamp(1.8rem, 3.5vw, 2.8rem)',
            fontWeight: 500, color: '#2C2C2C', lineHeight: 1.1,
          }}>
            {title}
          </h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexShrink: 0 }}>
          <Link href="/shop" className="tap" style={{
            fontFamily: "'Jost', sans-serif", fontSize: '0.75rem',
            letterSpacing: '0.15em', textTransform: 'uppercase',
            color: '#2C2C2C', textDecoration: 'underline', textUnderlineOffset: '5px',
          }}>
            View All<span className="sr-only"> pieces</span>
          </Link>
          {products.length > 4 && (
            <div className="rail-nav">
              <button type="button" onClick={() => scrollByPage(-1)} aria-label={`Scroll ${title} back`}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
              </button>
              <button type="button" onClick={() => scrollByPage(1)} aria-label={`Scroll ${title} forward`}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6" /></svg>
              </button>
            </div>
          )}
        </div>
      </div>

      <div ref={railRef} className="rail" tabIndex={0} role="group" aria-labelledby={headingId}>
        {products.map(product => (
          <ProductCard key={product.id} product={product} sizes={RAIL_SIZES} />
        ))}
      </div>
    </section>
  );
}
