'use client';

import { useWishlist, type WishlistItem } from '../../context/WishlistContext';
import { useCurrency } from '../../context/CurrencyContext';
import Link from 'next/link';
import Image from 'next/image';
import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { GRID_SIZES } from '../../components/ProductCard';

export default function WishlistPage() {
  const { items, removeItem } = useWishlist();
  const { format } = useCurrency();
  const [images, setImages] = useState<Record<number, string>>({});

  // Fetch all wishlist images in a single query instead of one per card.
  // Keyed on the set of ids, so removing a piece does not refetch the rest.
  const idKey = [...new Set(items.map(i => i.id))].sort((a, b) => a - b).join(',');
  useEffect(() => {
    if (!idKey) return;
    let cancelled = false;
    supabase.from('product_images').select('product_id, url, position').in('product_id', idKey.split(',').map(Number)).order('position')
      .then(({ data }) => {
        if (cancelled) return;
        const map: Record<number, string> = {};
        (data || []).forEach(row => { if (!map[row.product_id]) map[row.product_id] = row.url; });
        setImages(prev => ({ ...prev, ...map }));
      });
    return () => { cancelled = true; };
  }, [idKey]);

  return (
    <div className="container" style={{ paddingTop: 'clamp(2rem, 5vw, 3rem)', paddingBottom: 'var(--section-y)' }}>
      <header style={{ marginBottom: '2rem', borderBottom: '1px solid #E8DDD3', paddingBottom: '1.5rem' }}>
        <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: 'clamp(2rem, 4vw, 3rem)', fontWeight: 500, color: '#2C2C2C', marginBottom: '0.5rem' }}>
          Your Wishlist
        </h1>
        <p aria-live="polite" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#9A8F87' }}>
          {items.length} {items.length === 1 ? 'piece' : 'pieces'} saved
        </p>
      </header>

      {items.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 'clamp(3rem, 10vw, 6rem) 0' }}>
          <h2 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.5rem', color: '#2C2C2C', marginBottom: '1rem' }}>
            Nothing saved yet
          </h2>
          <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.9rem', fontWeight: 300, color: '#9A8F87', marginBottom: '2rem' }}>
            Browse the collection and save pieces you love.
          </p>
          <Link href="/shop" style={{
            fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
            letterSpacing: '0.15em', textTransform: 'uppercase',
            padding: '0 2.5rem', minHeight: '52px', backgroundColor: '#2C2C2C',
            color: '#FAF7F4', display: 'inline-flex', alignItems: 'center',
          }}>
            Shop Now
          </Link>
        </div>
      ) : (
        // The same grid as the shop: two columns on a phone, up to four.
        <div className="product-grid-list">
          {items.map(item => (
            <WishlistCard key={item.id} item={item} imageUrl={images[item.id] ?? null} format={format} onRemove={() => removeItem(item.id)} />
          ))}
        </div>
      )}

      <style>{`
        .wishlist-cta {
          display: flex; align-items: center; justify-content: center;
          min-height: 46px; border: 1px solid var(--text);
          font-family: var(--sans); font-size: 0.75rem; letter-spacing: 0.15em;
          text-transform: uppercase; color: var(--text);
        }
        @media (hover: hover) and (pointer: fine) {
          .wishlist-cta:hover { background-color: var(--text); color: var(--bg); }
        }
      `}</style>
    </div>
  );
}

function WishlistCard({ item, imageUrl, format, onRemove }: {
  item: WishlistItem;
  imageUrl: string | null;
  format: (usd: number) => string;
  onRemove: () => void;
}) {
  return (
    <article className="pcard" style={{ display: 'flex', flexDirection: 'column' }}>
      <Link href={`/products/${item.id}`} className="pcard-link" style={{ marginBottom: '0.85rem' }}>
        <div className="pcard-media">
          {imageUrl ? (
            <Image src={imageUrl} alt={item.name} fill sizes={GRID_SIZES} className="pcard-img" />
          ) : (
            <span className="pcard-empty">Photo coming soon</span>
          )}
        </div>
        <div className="pcard-body">
          <div style={{ minWidth: 0 }}>
            <h2 className="pcard-name">{item.name}</h2>
            {item.category && <p className="pcard-meta">{item.category}</p>}
          </div>
          <p className="pcard-price">
            {item.originalPriceUsd ? (
              <>
                <span className="sr-only">Sale price </span>
                <span style={{ color: '#C0392B', fontWeight: 400 }}>{format(item.priceUsd)}</span>{' '}
                <span className="sr-only">, was </span>
                <span style={{ color: '#9A8F87', textDecoration: 'line-through', fontSize: '0.8rem' }}>{format(item.originalPriceUsd)}</span>
              </>
            ) : format(item.priceUsd)}
          </p>
        </div>
      </Link>

      <button type="button" className="heart-btn" onClick={onRemove} aria-label={`Remove ${item.name} from wishlist`}>
        <span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2C2C2C" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </span>
      </button>

      {/* Sizes carry per-size stock, so adding straight from the wishlist
          can't pick one — send the shopper to choose. */}
      <Link href={`/products/${item.id}`} className="wishlist-cta" style={{ marginTop: 'auto' }}>
        Select Size<span className="sr-only"> for {item.name}</span>
      </Link>
    </article>
  );
}
