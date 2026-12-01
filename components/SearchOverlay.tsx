'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { supabase } from '../lib/supabase';
import { useCurrency } from '../context/CurrencyContext';
import { slugify } from '../lib/products';
import { useOverlay } from './useOverlay';

type Result = {
  id: number;
  name: string;
  price: number;
  discount: number;
  category: string;
  image: string | null;
};

type Shortcut = { label: string; slug: string };

type Props = { isOpen: boolean; onClose: () => void };

const MIN_QUERY = 2;

/* eslint-disable @typescript-eslint/no-explicit-any -- PostgREST join rows */
const categoryOf = (row: any): { name: string; slug: string } | null => {
  const c = Array.isArray(row.categories) ? row.categories[0] : row.categories;
  return c?.name ? { name: c.name, slug: c.slug || slugify(c.name) } : null;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

export default function SearchOverlay({ isOpen, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  // The query the current `results` actually answer. "No results" is only
  // ever shown for this exact query, never while a newer one is in flight.
  const [answered, setAnswered] = useState('');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [shortcuts, setShortcuts] = useState<Shortcut[]>([]);

  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Each request gets a number; only the latest one may write its results.
  // Without this a slow reply for "dre" could land after, and replace, the
  // reply for "dress".
  const requestRef = useRef(0);
  const shortcutsLoaded = useRef(false);
  const { format } = useCurrency();

  const close = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    requestRef.current += 1;
    setQuery('');
    setResults([]);
    setAnswered('');
    setLoading(false);
    setFailed(false);
    onClose();
  }, [onClose]);

  useOverlay(isOpen, close, panelRef, inputRef);

  // Category shortcuts come from the catalogue the first time search opens,
  // so every shortcut is a category that exists and has pieces in it. (The
  // old hard-coded list linked to "tops", which is not a category, and to
  // slugs the shop did not recognise.)
  useEffect(() => {
    if (!isOpen || shortcutsLoaded.current) return;
    shortcutsLoaded.current = true;
    supabase
      .from('products')
      .select('categories(name, slug)')
      .eq('available', true)
      .then(({ data }) => {
        const seen = new Map<string, string>();
        for (const row of data || []) {
          const c = categoryOf(row);
          if (c && !seen.has(c.slug)) seen.set(c.slug, c.name);
        }
        setShortcuts([...seen].map(([slug, label]) => ({ slug, label })));
      });
  }, [isOpen]);

  const onQueryChange = (value: string) => {
    setQuery(value);
    setFailed(false);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const term = value.trim();
    const request = ++requestRef.current;

    if (term.length < MIN_QUERY) {
      setResults([]);
      setAnswered('');
      setLoading(false);
      return;
    }

    // Loading from the first keystroke, so the debounce gap never reads as
    // "no results".
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      // % and _ are wildcards in ILIKE; match them literally.
      const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      const { data, error } = await supabase
        .from('products')
        .select('id, name, price, discount, categories(name, slug), product_images(url, position)')
        .eq('available', true)
        .ilike('name', pattern)
        .limit(8);

      if (request !== requestRef.current) return; // superseded
      setLoading(false);
      if (error) {
        setFailed(true);
        return;
      }
      setResults((data || []).map(row => {
        const images = [...(row.product_images || [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
        return {
          id: row.id,
          name: row.name,
          price: Number(row.price) || 0,
          discount: Number(row.discount) || 0,
          category: categoryOf(row)?.name || '',
          image: images[0]?.url ?? null,
        };
      }));
      setAnswered(term);
    }, 250);
  };

  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

  const term = query.trim();
  const showEmpty = !loading && !failed && term.length >= MIN_QUERY && answered === term && results.length === 0;

  return (
    // Always mounted so it can fade; inert while closed, so it is out of the
    // tab order and hidden from assistive technology.
    <div
      ref={panelRef}
      className="overlay"
      data-open={isOpen}
      inert={!isOpen}
      role="dialog"
      aria-modal="true"
      aria-label="Search"
      style={{
        // Opaque: the page behind showed through as ghost text at 97%.
        backgroundColor: '#FAF7F4',
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        padding: 'calc(4.5rem + env(safe-area-inset-top, 0px)) var(--gutter) 2rem',
        overflowY: 'auto', overscrollBehavior: 'contain',
      }}
    >
      <button type="button" onClick={close} aria-label="Close search" className="icon-btn" style={{
        position: 'absolute', top: 'calc(0.75rem + env(safe-area-inset-top, 0px))', right: 'max(calc(var(--gutter) - 13px), 0.25rem)',
      }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>

      {/* Search input */}
      <form role="search" onSubmit={e => e.preventDefault()} style={{ width: '100%', maxWidth: '600px', position: 'relative' }}>
        <label htmlFor="site-search" className="sr-only">Search for a piece</label>
        <input
          id="site-search"
          ref={inputRef}
          type="search"
          value={query}
          onChange={e => onQueryChange(e.target.value)}
          placeholder="Search for a piece..."
          autoComplete="off"
          autoCorrect="off"
          enterKeyHint="search"
          style={{
            width: '100%',
            fontFamily: "'Playfair Display', serif",
            fontSize: 'clamp(1.2rem, 3vw, 1.8rem)',
            fontWeight: 400,
            color: '#2C2C2C',
            backgroundColor: 'transparent',
            border: 'none',
            borderBottom: '1px solid #2C2C2C',
            borderRadius: 0,
            outline: 'none',
            padding: '0.75rem 2rem 0.75rem 0',
            appearance: 'none',
            WebkitAppearance: 'none',
          }}
        />
        <span aria-hidden="true" style={{ position: 'absolute', right: 0, top: '50%', transform: 'translateY(-50%)', color: loading ? '#C9A882' : '#9A8F87', pointerEvents: 'none' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
        </span>
      </form>

      <div style={{ width: '100%', maxWidth: '600px', marginTop: '1.5rem' }}>
        {/* One polite live region for the state of the search. */}
        <p aria-live="polite" className={showEmpty || failed ? undefined : 'sr-only'} style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.9rem', fontWeight: 300, color: '#9A8F87', textAlign: 'center', paddingTop: showEmpty || failed ? '2rem' : 0 }}>
          {failed
            ? 'Search is unavailable right now. Please try again.'
            : showEmpty
              ? <>No results for &ldquo;<span className="wrap-anywhere">{term}</span>&rdquo;</>
              : loading
                ? 'Searching…'
                : answered === term && results.length > 0
                  ? `${results.length} ${results.length === 1 ? 'result' : 'results'}`
                  : ''}
        </p>

        {results.length > 0 && term.length >= MIN_QUERY && (
          <ul style={{ listStyle: 'none', opacity: loading ? 0.6 : 1, transition: 'opacity var(--dur-ui) ease' }}>
            {results.map(product => {
              const sale = product.discount > 0 ? product.price * (1 - product.discount / 100) : null;
              return (
                <li key={product.id} style={{ borderBottom: '1px solid #E8DDD3' }}>
                  <Link href={`/products/${product.id}`} onClick={close} style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    gap: '1rem', padding: '0.85rem 0',
                  }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '1rem', minWidth: 0 }}>
                      {/* 3:4 like every other product photo on the site. */}
                      <span style={{ width: '48px', aspectRatio: '3 / 4', flexShrink: 0, backgroundColor: '#E8DDD3', overflow: 'hidden', position: 'relative', display: 'block' }}>
                        {product.image && <Image src={product.image} alt="" fill sizes="48px" style={{ objectFit: 'cover' }} />}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <span className="wrap-anywhere" style={{ display: 'block', fontFamily: "'Jost', sans-serif", fontSize: '0.92rem', fontWeight: 400, color: '#2C2C2C', marginBottom: '0.2rem' }}>
                          {product.name}
                        </span>
                        {product.category && (
                          <span style={{ display: 'block', fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', color: '#9A8F87', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                            {product.category}
                          </span>
                        )}
                      </span>
                    </span>
                    <span style={{ textAlign: 'right', flexShrink: 0, fontFamily: "'Jost', sans-serif", fontVariantNumeric: 'tabular-nums' }}>
                      {sale !== null ? (
                        <>
                          <span style={{ display: 'block', fontSize: '0.88rem', color: '#C0392B', fontWeight: 400 }}>{format(sale)}</span>
                          <span style={{ display: 'block', fontSize: '0.75rem', color: '#9A8F87', textDecoration: 'line-through' }}>{format(product.price)}</span>
                        </>
                      ) : (
                        <span style={{ fontSize: '0.88rem', color: '#2C2C2C' }}>{format(product.price)}</span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        {term.length < MIN_QUERY && (
          <div style={{ textAlign: 'center', paddingTop: '1.5rem' }}>
            <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: '#9A8F87' }}>
              Browse
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem', marginTop: '1.2rem', flexWrap: 'wrap' }}>
              {[{ label: 'All Pieces', slug: '' }, ...shortcuts].map(({ label, slug }) => (
                <Link key={slug || 'all'} href={slug ? `/shop?category=${encodeURIComponent(slug)}` : '/shop'} onClick={close} style={{
                  fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
                  letterSpacing: '0.14em', textTransform: 'uppercase',
                  padding: '0 1.2rem', minHeight: '44px', display: 'inline-flex', alignItems: 'center',
                  border: '1px solid #E8DDD3', color: '#2C2C2C',
                }}>
                  {label}
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
