'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import { useUser } from '../context/UserContext';
import SearchOverlay from './SearchOverlay';
import CurrencySelector from './CurrencySelector';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const { openCart, totalItems } = useCart();
  const { totalItems: wishlistCount } = useWishlist();
  const { user } = useUser();

  // Escape closes the mobile menu and returns focus to its button.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  useEffect(() => () => { if (profileTimer.current) clearTimeout(profileTimer.current); }, []);

  const openProfile = () => {
    if (profileTimer.current) clearTimeout(profileTimer.current);
    setProfileOpen(true);
  };
  const closeProfileSoon = () => {
    if (profileTimer.current) clearTimeout(profileTimer.current);
    profileTimer.current = setTimeout(() => setProfileOpen(false), 200);
  };

  const accountIcon = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
    </svg>
  );

  return (
    <>
      <SearchOverlay isOpen={searchOpen} onClose={() => setSearchOpen(false)} />

      <header style={{
        position: 'sticky', top: 0, zIndex: 100,
        backgroundColor: '#FAF7F4',
        borderBottom: '1px solid #E8DDD3',
        // Paint under the notch, keep the content clear of it.
        paddingTop: 'env(safe-area-inset-top, 0px)',
      }}>
        {/* Top row */}
        <div className="nav-bar">
          {/* Left — mobile toggle + logo */}
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '0.25rem', minWidth: 0 }}>
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMenuOpen(o => !o)}
              className="icon-btn mobile-menu-btn"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                {menuOpen
                  ? <path d="M6 6l12 12M18 6L6 18" />
                  : <path d="M3 7h18M3 12h18M3 17h18" />}
              </svg>
            </button>
            {/* flex-shrink: 0 and an explicit box. The logo used to be sized
                "height 36, width auto" inside a shrinking flex row, and on a
                phone the row squeezed it to a sliver about 10px wide. */}
            <Link href="/" aria-label="Bloomingdew home" style={{ display: 'flex', alignItems: 'center', flexShrink: 0, minHeight: '44px' }}>
              <Image
                src="/logo.png"
                alt=""
                width={48}
                height={36}
                style={{ width: '48px', height: '36px', maxWidth: 'none', objectFit: 'contain', flexShrink: 0 }}
              />
            </Link>
          </div>

          {/* Center — wordmark (hidden on narrow screens where the logo mark carries the brand) */}
          <Link href="/" className="nav-wordmark" tabIndex={-1} aria-hidden="true" style={{
            fontFamily: "'Playfair Display', serif", fontSize: '1.6rem', fontWeight: 500,
            letterSpacing: '0.08em', color: '#2C2C2C',
            position: 'absolute', left: '50%', transform: 'translateX(-50%)', whiteSpace: 'nowrap',
          }}>
            Bloomingdew
          </Link>

          {/* Right — icons. Each is a 44px target. On a phone the currency
              picker and account link move into the menu so the row fits 320px. */}
          <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.125rem' }}>
            <div className="nav-desktop-only" style={{ marginRight: '0.5rem' }}>
              <CurrencySelector />
            </div>

            <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search" aria-haspopup="dialog" className="icon-btn">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
            </button>

            <div className="nav-desktop-only">
              {user ? (
                <Link href="/account" aria-label="Your account" className="icon-btn">
                  {accountIcon}
                  <span aria-hidden="true" style={{ position: 'absolute', top: '9px', right: '9px', width: '8px', height: '8px', backgroundColor: '#C9A882', borderRadius: '50%' }} />
                </Link>
              ) : (
                <div
                  style={{ position: 'relative' }}
                  onMouseEnter={openProfile}
                  onMouseLeave={closeProfileSoon}
                  onFocus={openProfile}
                  onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) closeProfileSoon(); }}
                >
                  <Link href="/account/login" aria-label="Sign in or create an account" className="icon-btn">
                    {accountIcon}
                  </Link>

                  {profileOpen && (
                    <div className="popover" style={{
                      position: 'absolute', top: 'calc(100% + 4px)', right: 0,
                      width: '320px', backgroundColor: '#FAF7F4',
                      border: '1px solid #E8DDD3',
                      boxShadow: '0 8px 32px rgba(44,44,44,0.12)',
                      padding: '1.8rem', zIndex: 300,
                    }}>
                      {/* Arrow */}
                      <div aria-hidden="true" style={{
                        position: 'absolute', top: '-6px', right: '16px',
                        width: '10px', height: '10px',
                        backgroundColor: '#FAF7F4', border: '1px solid #E8DDD3',
                        borderBottom: 'none', borderRight: 'none',
                        transform: 'rotate(45deg)',
                      }} />

                      <p style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.1rem', fontWeight: 500, color: '#2C2C2C', marginBottom: '1.2rem' }}>
                        Sign in / Sign up
                      </p>
                      <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 500, color: '#2C2C2C', marginBottom: '0.4rem' }}>
                        Already a member?
                      </p>
                      <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', fontWeight: 300, color: '#9A8F87', lineHeight: 1.8, marginBottom: '1.2rem' }}>
                        Sign in to see your orders, saved addresses and wishlist.
                      </p>

                      <Link href="/account/login" style={{
                        display: 'block', padding: '1rem',
                        backgroundColor: '#2C2C2C', color: '#FAF7F4',
                        fontFamily: "'Jost', sans-serif", fontSize: '0.72rem',
                        letterSpacing: '0.18em', textTransform: 'uppercase',
                        textAlign: 'center', marginBottom: '1.2rem',
                      }}>
                        Log In
                      </Link>

                      <div style={{ borderTop: '1px solid #E8DDD3', paddingTop: '1.2rem' }}>
                        <Link href="/account/signup" style={{
                          fontFamily: "'Jost', sans-serif", fontSize: '0.82rem',
                          fontWeight: 300, color: '#2C2C2C',
                        }}>
                          Not a member yet?{' '}
                          <span style={{ color: '#C9A882', borderBottom: '1px solid #C9A882' }}>
                            Create an account
                          </span>
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <Link href="/wishlist" aria-label={wishlistCount > 0 ? `Wishlist, ${plural(wishlistCount, 'piece')}` : 'Wishlist'} className="icon-btn">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
              </svg>
              {wishlistCount > 0 && <Badge count={wishlistCount} />}
            </Link>

            <button type="button" onClick={openCart} aria-label={totalItems > 0 ? `Bag, ${plural(totalItems, 'item')}` : 'Bag'} aria-haspopup="dialog" className="icon-btn">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>
              </svg>
              {totalItems > 0 && <Badge count={totalItems} />}
            </button>
          </div>
        </div>

        {/* Second row — desktop nav */}
        <nav className="desktop-nav" aria-label="Main" style={{ borderTop: '1px solid #E8DDD3', padding: '0 var(--gutter)' }}>
          <ul style={{
            maxWidth: '1280px', margin: '0 auto',
            display: 'flex', justifyContent: 'center', gap: 'clamp(1.5rem, 3vw, 3rem)',
            listStyle: 'none', height: '44px', alignItems: 'center',
          }}>
            {navLinks.map(({ label, href }) => (
              <li key={href}><Link href={href} className="tap" style={navLink}>{label}</Link></li>
            ))}
          </ul>
        </nav>

        {/* Mobile menu */}
        {menuOpen && (
          <nav id="mobile-menu" className="mobile-menu" aria-label="Main">
            <ul style={{ listStyle: 'none' }}>
              {navLinks.map(({ label, href }) => (
                <li key={href}>
                  <Link href={href} onClick={() => setMenuOpen(false)} style={{ ...navLink, display: 'flex', alignItems: 'center', minHeight: '48px' }}>{label}</Link>
                </li>
              ))}
              <li style={{ borderTop: '1px solid #E8DDD3', marginTop: '0.5rem', paddingTop: '0.5rem' }}>
                <Link href={user ? '/account' : '/account/login'} onClick={() => setMenuOpen(false)} style={{ ...navLink, display: 'flex', alignItems: 'center', gap: '0.6rem', minHeight: '48px' }}>
                  {accountIcon}
                  {user ? 'My Account' : 'Sign In'}
                </Link>
              </li>
              <li style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: '48px' }}>
                <span style={navLink}>Currency</span>
                <CurrencySelector />
              </li>
            </ul>
          </nav>
        )}

        <style>{`
          .nav-bar {
            max-width: 1280px; margin: 0 auto;
            /* Icon buttons carry their own 13px of inset, so the bar's gutter
               is trimmed to keep the glyphs on the page's content edge. */
            padding: 0 max(calc(var(--gutter) - 13px), 0.25rem);
            height: 68px; display: flex; align-items: center;
            justify-content: space-between; position: relative;
          }
          .mobile-menu-btn { display: none; }
          .nav-desktop-only { display: flex; align-items: center; }
          .mobile-menu {
            background-color: var(--bg); border-top: 1px solid var(--secondary);
            padding: 0.75rem var(--gutter) 1.25rem;
            /* Never taller than the screen: the list scrolls inside itself. */
            max-height: calc(100dvh - 68px - env(safe-area-inset-top, 0px));
            overflow-y: auto; overscroll-behavior: contain;
            transition: opacity var(--dur-ui) var(--ease-out), transform var(--dur-ui) var(--ease-out);
          }
          @starting-style {
            .mobile-menu { opacity: 0; transform: translateY(-6px); }
          }
          @media (prefers-reduced-motion: reduce) {
            @starting-style { .mobile-menu { transform: none; } }
          }
          @media (max-width: 900px) {
            /* The absolutely-centered wordmark collides with the logo and the
               right-side icons on narrow screens — the logo mark is the brand. */
            .nav-wordmark { display: none; }
          }
          @media (max-width: 768px) {
            .desktop-nav, .nav-desktop-only { display: none; }
            .mobile-menu-btn { display: inline-flex; }
          }
          @media (min-width: 769px) {
            .mobile-menu { display: none; }
          }
        `}</style>
      </header>
    </>
  );
}

function Badge({ count }: { count: number }) {
  return (
    <span aria-hidden="true" style={{
      position: 'absolute', top: '5px', right: '3px',
      backgroundColor: '#C9A882', color: '#FAF7F4',
      borderRadius: '8px', minWidth: '16px', height: '16px', padding: '0 4px',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: "'Jost', sans-serif", fontSize: '0.6rem', fontWeight: 500,
      fontVariantNumeric: 'tabular-nums',
    }}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

const navLinks = [
  { label: 'Shop', href: '/shop' },
  { label: 'Made for You', href: '/custom' },
  { label: 'Order Guide', href: '/order-guide' },
  { label: 'FAQ', href: '/faq' },
  { label: 'About', href: '/about' },
];

const navLink: React.CSSProperties = {
  fontFamily: "'Jost', sans-serif", fontWeight: 400,
  fontSize: '0.78rem', letterSpacing: '0.14em',
  textTransform: 'uppercase', color: '#2C2C2C',
};
