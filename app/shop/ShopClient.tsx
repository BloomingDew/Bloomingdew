'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import ProductCard from '../../components/ProductCard';
import { getProducts, primaryImage, salePrice, slugify, type Product } from '../../lib/products';

const SORTS = ['Featured', 'Newest', 'Price: Low to High', 'Price: High to Low'] as const;
type Sort = (typeof SORTS)[number];

type Chip = { key: string; label: string };

const categoryKey = (p: Product) => p.category_slug || slugify(p.category);

// Reads ?category= from the URL. It lives in its own component, inside a
// Suspense boundary, because useSearchParams would otherwise opt the whole
// grid out of server rendering: this way the product list is still in the
// HTML, and only this (render-nothing) reader waits for the browser.
function CategoryParam({ onChange }: { onChange: (value: string) => void }) {
  const searchParams = useSearchParams();
  const value = searchParams.get('category') || 'all';
  useEffect(() => { onChange(value); }, [value, onChange]);
  return null;
}

export default function ShopClient({
  initialProducts,
  initialFailed,
}: {
  initialProducts: Product[];
  initialFailed: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();

  // Products arrive as props from the server page. The browser only fetches
  // if the server render could not reach the database.
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [loading, setLoading] = useState(initialFailed);
  const [error, setError] = useState(false);
  const [param, setParam] = useState('all');
  const [activeSort, setActiveSort] = useState<Sort>('Featured');

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    getProducts()
      .then(setProducts)
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  // One automatic retry in the browser, only when the server render failed
  // (`loading` already starts true in that case).
  useEffect(() => {
    if (!initialFailed) return;
    let cancelled = false;
    getProducts()
      .then(data => { if (!cancelled) setProducts(data); })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [initialFailed]);

  // Filter chips come from the catalogue itself, so a chip can never point at
  // a category that has no pieces (the old hard-coded list did).
  const chips = useMemo<Chip[]>(() => {
    const seen = new Map<string, string>();
    for (const p of products) {
      const key = categoryKey(p);
      if (key && !seen.has(key)) seen.set(key, p.category);
    }
    const list: Chip[] = [{ key: 'all', label: 'All' }];
    for (const [key, label] of seen) list.push({ key, label });
    if (products.some(p => p.discount > 0)) list.push({ key: 'sale', label: 'Sale' });
    return list;
  }, [products]);

  // Accept a slug ("dresses") or a name ("Dresses", "New In") in the URL.
  const requested = slugify(param);
  const activeKey = chips.some(c => c.key === requested) ? requested : 'all';

  const selectCategory = (key: string) => {
    setParam(key);
    // Keep the filter in the URL so it can be shared, bookmarked and reached
    // with the back button, without adding a history entry per tap.
    router.replace(key === 'all' ? pathname : `${pathname}?category=${encodeURIComponent(key)}`, { scroll: false });
  };

  const visible = useMemo(() => {
    const filtered = products.filter(p => {
      if (activeKey === 'all') return true;
      if (activeKey === 'sale') return p.discount > 0;
      return categoryKey(p) === activeKey;
    });

    const newest = (a: Product, b: Product) =>
      (b.created_at || '').localeCompare(a.created_at || '') || b.id - a.id;

    return [...filtered].sort((a, b) => {
      switch (activeSort) {
        // Sort by what the customer actually pays, not the pre-discount price.
        case 'Price: Low to High': return salePrice(a) - salePrice(b);
        case 'Price: High to Low': return salePrice(b) - salePrice(a);
        case 'Newest': return newest(a, b);
        // Featured: the pieces the studio has pinned, in its order, then the
        // rest newest first. (It used to be identical to Newest.)
        default: {
          if (a.featured !== b.featured) return a.featured ? -1 : 1;
          if (a.featured && b.featured) {
            const pa = a.featured_position ?? Number.MAX_SAFE_INTEGER;
            const pb = b.featured_position ?? Number.MAX_SAFE_INTEGER;
            if (pa !== pb) return pa - pb;
          }
          return newest(a, b);
        }
      }
    });
  }, [products, activeKey, activeSort]);

  const activeLabel = chips.find(c => c.key === activeKey)?.label ?? 'All';
  const countText = `${visible.length} ${visible.length === 1 ? 'piece' : 'pieces'}`;

  return (
    <div className="container" style={{ paddingTop: 'clamp(2rem, 5vw, 3rem)', paddingBottom: 'var(--section-y)' }}>
      <Suspense fallback={null}>
        <CategoryParam onChange={setParam} />
      </Suspense>

      {/* Page header */}
      <header style={{ marginBottom: '1.5rem', borderBottom: '1px solid #E8DDD3', paddingBottom: '1.5rem' }}>
        <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: 'clamp(2rem, 4vw, 3rem)', fontWeight: 500, color: '#2C2C2C', marginBottom: '0.5rem' }}>
          {activeKey === 'all' ? 'All Pieces' : activeLabel}
        </h1>
        <p aria-live="polite" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#9A8F87' }}>
          {loading ? 'Loading the collection…' : countText}
        </p>
      </header>

      {/* Filters bar */}
      <div className="shop-filters">
        <div className="shop-chips" role="group" aria-label="Filter by category">
          {chips.map(({ key, label }) => {
            const active = activeKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => selectCategory(key)}
                aria-pressed={active}
                className="shop-chip"
                style={{
                  borderColor: active ? '#2C2C2C' : '#E8DDD3',
                  backgroundColor: active ? '#2C2C2C' : 'transparent',
                  color: active ? '#FAF7F4' : '#2C2C2C',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0 }}>
          <label htmlFor="shop-sort" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9A8F87' }}>
            Sort
          </label>
          <select
            id="shop-sort"
            value={activeSort}
            onChange={e => setActiveSort(e.target.value as Sort)}
            style={{
              fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', color: '#2C2C2C',
              border: '1px solid #E8DDD3', backgroundColor: '#FAF7F4',
              padding: '0 2rem 0 0.8rem', minHeight: '44px', cursor: 'pointer', outline: 'none',
            }}
          >
            {SORTS.map(opt => <option key={opt}>{opt}</option>)}
          </select>
        </div>
      </div>

      <h2 className="sr-only">Products</h2>

      {/* Only reachable when the server could not load the catalogue. The
          skeleton uses the real grid, so it is two columns on a phone too. */}
      {loading && (
        <div className="product-grid-list" aria-hidden="true">
          {[...Array(8)].map((_, i) => (
            <div key={i}>
              <div className="skeleton" style={{ aspectRatio: '3/4', marginBottom: '0.85rem' }} />
              <div className="skeleton" style={{ height: '14px', marginBottom: '0.5rem', width: '70%' }} />
              <div className="skeleton" style={{ height: '14px', width: '30%' }} />
            </div>
          ))}
        </div>
      )}

      {!loading && error && (
        <div role="alert" style={{ textAlign: 'center', padding: '5rem 0', color: '#9A8F87' }}>
          <p style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.3rem', color: '#2C2C2C', marginBottom: '1rem' }}>
            We couldn&apos;t load the collection.
          </p>
          <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', marginBottom: '1.5rem' }}>
            Please check your connection and try again.
          </p>
          <button type="button" onClick={load} style={{
            fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.15em',
            textTransform: 'uppercase', padding: '0 2rem', minHeight: '48px',
            backgroundColor: '#2C2C2C', color: '#FAF7F4', border: 'none', cursor: 'pointer',
          }}>
            Try Again
          </button>
        </div>
      )}

      {!loading && !error && visible.length === 0 && (
        <div style={{ textAlign: 'center', padding: '5rem 0', color: '#9A8F87' }}>
          <p style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.3rem', color: '#2C2C2C', marginBottom: '1rem' }}>
            No pieces here just yet.
          </p>
          {activeKey !== 'all' && (
            <button type="button" className="tap" onClick={() => selectCategory('all')} style={{
              fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.15em',
              textTransform: 'uppercase', color: '#2C2C2C', borderBottom: '1px solid #2C2C2C',
            }}>
              View all pieces
            </button>
          )}
        </div>
      )}

      {!loading && visible.length > 0 && (
        <div className="product-grid-list">
          {visible.map((product, i) => (
            <ProductCard
              key={product.id}
              product={{
                id: product.id,
                name: product.name,
                price: product.price,
                discount: product.discount,
                category: product.category,
                image: primaryImage(product),
              }}
              // Only the first photo (the LCP candidate) is loaded eagerly
              // and preloaded. Eager images are preloaded too, so marking
              // the whole first row would put four preloads in the head.
              preload={i === 0}
            />
          ))}
        </div>
      )}

      <style>{`
        .shop-filters {
          display: flex; justify-content: space-between; align-items: center;
          gap: 1rem; margin-bottom: 2rem;
        }
        /* Chips scroll sideways on a phone instead of wrapping into a wall.
           The negative margin lets them run to the screen edge. */
        .shop-chips {
          display: flex; gap: 0.5rem; overflow-x: auto; scrollbar-width: none;
          overscroll-behavior-x: contain; min-width: 0;
          margin-inline: calc(var(--gutter) * -1); padding-inline: var(--gutter);
        }
        .shop-chips::-webkit-scrollbar { display: none; }
        .shop-chip {
          font-family: var(--sans); font-size: 0.75rem; letter-spacing: 0.12em;
          text-transform: uppercase; padding: 0 1.2rem; min-height: 44px;
          border: 1px solid; white-space: nowrap; flex-shrink: 0;
        }
        @media (max-width: 640px) {
          .shop-filters { flex-direction: column; align-items: stretch; }
          .shop-filters > div:last-child { justify-content: space-between; }
        }
        @media (min-width: 641px) {
          .shop-chips { flex-wrap: wrap; margin-inline: 0; padding-inline: 0; overflow: visible; }
        }
      `}</style>
    </div>
  );
}
