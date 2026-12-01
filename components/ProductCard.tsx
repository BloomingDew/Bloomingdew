'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useWishlist } from '../context/WishlistContext';
import { useCurrency } from '../context/CurrencyContext';
import { salePrice, type ProductCardData } from '../lib/products';

// What the browser should assume about a card's rendered width when picking
// an image candidate. The shop grid is 2 / 3 / 4 columns; without an accurate
// `sizes`, phones downloaded desktop-width photos.
export const GRID_SIZES = '(max-width: 767px) 50vw, (max-width: 1099px) 33vw, 300px';
export const RAIL_SIZES = '(max-width: 559px) 72vw, (max-width: 899px) 42vw, 300px';

type Props = {
  product: ProductCardData;
  sizes?: string;
  /** Above the fold: load now instead of lazily. */
  eager?: boolean;
  /** The single likely LCP image on the page: also preload it. */
  preload?: boolean;
};

// One product card for the shop grid and the home page rails.
//
// The photo fills a fixed 3:4 frame with object-fit: cover. Photos now arrive
// whole and at their natural proportions (see lib/image-loader.ts), and the
// catalogue is shot in portrait, so cover frames them cleanly; the earlier
// blurred-echo layer existed only to hide the cropped strips and is gone,
// which also halves the image requests per card.
export default function ProductCard({ product, sizes = GRID_SIZES, eager = false, preload = false }: Props) {
  const { addItem, removeItem, isWishlisted } = useWishlist();
  const { format } = useCurrency();
  const [imageFailed, setImageFailed] = useState(false);

  const wishlisted = isWishlisted(product.id);
  const onSale = product.discount > 0;
  const price = salePrice(product);

  const toggleWishlist = () => {
    if (wishlisted) removeItem(product.id);
    else addItem({
      id: product.id,
      name: product.name,
      priceUsd: price,
      originalPriceUsd: onSale ? product.price : undefined,
      category: product.category || '',
    });
  };

  return (
    <article className="pcard">
      <Link href={`/products/${product.id}`} className="pcard-link">
        <div className="pcard-media">
          {product.image && !imageFailed ? (
            <Image
              src={product.image}
              alt={product.name}
              fill
              sizes={sizes}
              className="pcard-img"
              loading={eager || preload ? 'eager' : 'lazy'}
              preload={preload}
              fetchPriority={preload ? 'high' : undefined}
              onError={() => setImageFailed(true)}
            />
          ) : (
            <span className="pcard-empty">Photo coming soon</span>
          )}
        </div>

        <div className="pcard-body">
          <div style={{ minWidth: 0 }}>
            <h3 className="pcard-name">{product.name}</h3>
            {product.category && <p className="pcard-meta">{product.category}</p>}
          </div>
          <p className="pcard-price">
            {onSale ? (
              <>
                <span className="sr-only">Sale price </span>
                <span style={{ color: '#C0392B', fontWeight: 400 }}>{format(price)}</span>{' '}
                <span className="sr-only">, was </span>
                <span style={{ color: '#9A8F87', textDecoration: 'line-through', fontSize: '0.8rem' }}>{format(product.price)}</span>
              </>
            ) : (
              format(product.price)
            )}
          </p>
        </div>
      </Link>

      {/* A sibling of the link, not a child: a button inside a link is invalid
          and unreachable for some assistive tech. Always visible, because a
          touch screen has no hover to reveal it. */}
      <button
        type="button"
        className="heart-btn"
        onClick={toggleWishlist}
        aria-pressed={wishlisted}
        aria-label={wishlisted ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
      >
        <span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill={wishlisted ? '#C9A882' : 'none'} stroke={wishlisted ? '#C9A882' : '#2C2C2C'} strokeWidth="1.5" aria-hidden="true">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
          </svg>
        </span>
      </button>
    </article>
  );
}
