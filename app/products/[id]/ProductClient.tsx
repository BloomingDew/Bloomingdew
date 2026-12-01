'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useCart } from '../../../context/CartContext';
import { useWishlist } from '../../../context/WishlistContext';
import { useCurrency } from '../../../context/CurrencyContext';
import { salePrice, type Product } from '../../../lib/products';
import { getAllSizesStock } from '../../../lib/inventory';
import { trackTikTok } from '../../../lib/tiktok';
import { STOCKED_SIZES, SIZE_GUIDE } from '../../../lib/sizes';
import { useOverlay } from '../../../components/useOverlay';

type StockSnapshot = { key: string; sizes: Record<string, number> };

// The product itself arrives as a prop from the server page, already in the
// HTML. This component only adds what needs a browser: the selection state,
// live stock, the bag and the wishlist.
export default function ProductClient({ product }: { product: Product }) {
  const sizes = product.sizes?.length ? product.sizes : STOCKED_SIZES;
  const hasColours = product.has_colours && product.colours.length > 0;

  // The first colour is chosen in the initial state rather than in an effect,
  // so there is never a render (or a stock request) with "no colour" for a
  // product that has colours. That request used to race the real one.
  const [selectedColour, setSelectedColour] = useState<string | null>(
    hasColours ? product.colours[0].id : null,
  );
  const [selectedSize, setSelectedSize] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'details' | 'care'>('details');
  const [addedMsg, setAddedMsg] = useState(false);
  const [adding, setAdding] = useState(false);
  const [stockError, setStockError] = useState('');
  const [activeImage, setActiveImage] = useState(0);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [sizeListOpen, setSizeListOpen] = useState(false);
  const [stock, setStock] = useState<StockSnapshot | null>(null);
  const [stockTick, setStockTick] = useState(0);

  const { addItem } = useCart();
  const { addItem: wishlistAdd, removeItem: wishlistRemove, isWishlisted } = useWishlist();
  const { format } = useCurrency();

  const uid = useId();
  const trackRef = useRef<HTMLDivElement>(null);
  const sizeBoxRef = useRef<HTMLDivElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  const guideCloseRef = useRef<HTMLButtonElement>(null);
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const price = salePrice(product);
  const onSale = product.discount > 0;
  const wishlisted = isWishlisted(product.id);

  // Stock is tracked per colourway (null for products without colours).
  const stockColourId = hasColours ? selectedColour : null;
  const stockKey = stockColourId ?? 'none';

  // One request per colourway returns every size. Each response is tagged with
  // the colour it was asked for and ignored if the shopper has moved on, so a
  // slow reply for the previous colour can never overwrite the current one.
  useEffect(() => {
    if (product.made_to_order) return;
    let cancelled = false;
    getAllSizesStock(product.id, sizes, stockColourId).then(result => {
      if (!cancelled) setStock({ key: stockKey, sizes: result });
    });
    return () => { cancelled = true; };
    // `sizes` is derived from the product, which never changes for a mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id, product.made_to_order, stockColourId, stockKey, stockTick]);

  // Stock for the colour on screen, or null while it is still loading. A
  // snapshot for a different colour counts as "not loaded", never as truth.
  const currentStock = !product.made_to_order && stock?.key === stockKey ? stock.sizes : null;
  const stockFor = (size: string): number | null => currentStock?.[size] ?? null;
  const availableStock = selectedSize ? stockFor(selectedSize) : null;
  const soldOut = !product.made_to_order && availableStock === 0;

  // ViewContent — once per product, at the discounted price the shopper sees.
  useEffect(() => {
    trackTikTok('ViewContent', {
      contents: [{
        content_id: String(product.id),
        content_name: product.name,
        content_type: 'product',
        price: Number(price.toFixed(2)),
        quantity: 1,
      }],
      value: Number(price.toFixed(2)),
      currency: 'USD',
    });
    // Once per mount; the page remounts this component per product.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => { if (addedTimer.current) clearTimeout(addedTimer.current); }, []);

  // Close the size list on an outside click or Escape.
  useEffect(() => {
    if (!sizeListOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!sizeBoxRef.current?.contains(e.target as Node)) setSizeListOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSizeListOpen(false);
        sizeBoxRef.current?.querySelector<HTMLElement>('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [sizeListOpen]);

  useOverlay(sizeGuideOpen, () => setSizeGuideOpen(false), guideRef, guideCloseRef);

  // Photos for the selected colourway; pieces without per-colour photos (or
  // without colours) show the shared set.
  const displayedImages = useMemo(() => {
    if (!hasColours || !selectedColour) return product.images;
    const forColour = product.images.filter(img => img.colour_id === selectedColour);
    if (forColour.length > 0) return forColour;
    const shared = product.images.filter(img => !img.colour_id);
    return shared.length > 0 ? shared : product.images;
  }, [product.images, hasColours, selectedColour]);

  const chooseColour = (id: string) => {
    if (id === selectedColour) return;
    // A different colourway has different photos and different stock, so the
    // size choice is cleared rather than left pointing at stale numbers.
    setSelectedColour(id);
    setSelectedSize(null);
    setStockError('');
    setActiveImage(0);
    trackRef.current?.scrollTo({ left: 0 });
  };

  const goToImage = (index: number) => {
    const track = trackRef.current;
    if (!track) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.scrollTo({ left: index * track.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
    setActiveImage(index);
  };

  // The gallery is a native scroll-snap track, so a swipe moves it. This keeps
  // the thumbnail highlight in step; it only sets state when the slide changes.
  const onGalleryScroll = () => {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    const index = Math.round(track.scrollLeft / track.clientWidth);
    setActiveImage(prev => (prev === index ? prev : index));
  };

  const handleAddToCart = async () => {
    setStockError('');
    // Require an explicit size choice — never silently default.
    if (!selectedSize) {
      setStockError('Please select a size first.');
      setSizeListOpen(true);
      return;
    }
    setAdding(true);
    const result = await addItem({
      id: product.id,
      name: product.name,
      priceUsd: price,
      originalPriceUsd: onSale ? product.price : undefined,
      size: selectedSize,
      quantity: 1,
      madeToOrder: product.made_to_order,
      image: displayedImages[0]?.url ?? product.images[0]?.url,
      colourId: stockColourId,
      colourName: stockColourId
        ? product.colours.find(c => c.id === stockColourId)?.name ?? null
        : null,
    });
    setAdding(false);
    // Either way the reservation picture has changed: read stock again.
    setStockTick(t => t + 1);
    if (!result.success) {
      setStockError(result.message || 'Item unavailable.');
      return;
    }
    setAddedMsg(true);
    if (addedTimer.current) clearTimeout(addedTimer.current);
    addedTimer.current = setTimeout(() => setAddedMsg(false), 2000);
  };

  const handleWishlist = () => {
    if (wishlisted) wishlistRemove(product.id);
    else wishlistAdd({
      id: product.id,
      name: product.name,
      priceUsd: price,
      originalPriceUsd: onSale ? product.price : undefined,
      category: product.category,
    });
  };

  // The two tabs now hold different things: what the piece is, and what it is
  // made of and how to look after it. (Both used to render the same list.)
  const detailItems = [
    product.made_to_order ? 'Handmade to order' : 'Ready to ship',
    `Available in sizes ${sizes.join(', ')}`,
    'Other sizes can be made to order',
    'Made in Nigeria',
  ];
  const careItems = [
    product.fabric ? `Fabric: ${product.fabric}` : null,
    ...product.care_instructions.split(/\r?\n/).map(line => line.trim()).filter(Boolean),
  ].filter(Boolean) as string[];
  const tabItems = activeTab === 'details' ? detailItems : careItems;

  const selectedColourName = product.colours.find(c => c.id === selectedColour)?.name || '';

  return (
    <div className="container" style={{ paddingTop: 'clamp(1.25rem, 4vw, 3rem)', paddingBottom: 'var(--section-y)' }}>

      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" style={{ marginBottom: 'clamp(1rem, 3vw, 2.5rem)' }}>
        <ol style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', listStyle: 'none', fontFamily: "'Jost', sans-serif", fontSize: '0.75rem' }}>
          <li><Link href="/" className="tap" style={{ color: '#9A8F87' }}>Home</Link></li>
          <li aria-hidden="true" style={{ color: '#C9A882', fontSize: '0.7rem', margin: '0 0.5rem' }}>›</li>
          <li><Link href="/shop" className="tap" style={{ color: '#9A8F87' }}>Shop</Link></li>
          <li aria-hidden="true" style={{ color: '#C9A882', fontSize: '0.7rem', margin: '0 0.5rem' }}>›</li>
          <li aria-current="page" className="wrap-anywhere" style={{ color: '#2C2C2C' }}>{product.name}</li>
        </ol>
      </nav>

      <div className="product-layout">

        {/* Left — gallery */}
        <div style={{ minWidth: 0 }}>
          <div className="gallery-frame">
            {displayedImages.length > 0 ? (
              <div
                ref={trackRef}
                className="gallery-track"
                onScroll={onGalleryScroll}
                role="group"
                aria-roledescription="carousel"
                aria-label={`${product.name} photos`}
                tabIndex={displayedImages.length > 1 ? 0 : undefined}
              >
                {displayedImages.map((img, i) => (
                  <div key={`${img.url}-${i}`} className="gallery-slide" role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${displayedImages.length}`}>
                    <Image
                      src={img.url}
                      alt={img.alt_text || `${product.name}${displayedImages.length > 1 ? `, photo ${i + 1}` : ''}`}
                      fill
                      // Half the viewport beside the details column on desktop,
                      // the full width on a phone, capped by the 1280 container.
                      sizes="(max-width: 699px) 100vw, (max-width: 1280px) 50vw, 600px"
                      // contain: on its own page the piece is never cropped.
                      style={{ objectFit: 'contain' }}
                      // Only the first photo is the LCP candidate; the rest
                      // load lazily as they are swiped to.
                      loading={i === 0 ? 'eager' : 'lazy'}
                      preload={i === 0}
                      fetchPriority={i === 0 ? 'high' : undefined}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <span className="pcard-empty">Photo coming soon</span>
            )}
            {displayedImages.length > 1 && (
              <span className="gallery-count" aria-hidden="true">{activeImage + 1} / {displayedImages.length}</span>
            )}
          </div>

          {displayedImages.length > 1 && (
            <div className="gallery-thumbs">
              {displayedImages.map((img, i) => (
                <button
                  key={`${img.url}-${i}`}
                  type="button"
                  onClick={() => goToImage(i)}
                  aria-label={`Show photo ${i + 1} of ${displayedImages.length}`}
                  aria-current={activeImage === i ? 'true' : undefined}
                  className="gallery-thumb"
                  style={{ borderColor: activeImage === i ? '#2C2C2C' : 'transparent' }}
                >
                  <Image src={img.url} alt="" fill sizes="72px" style={{ objectFit: 'cover' }} />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right — product info */}
        <div className="product-info">
          {product.category && (
            <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.2em', textTransform: 'uppercase', color: '#C9A882', marginBottom: '0.75rem' }}>
              {product.category}
            </p>
          )}
          <h1 className="wrap-anywhere" style={{ fontFamily: "'Playfair Display', serif", fontSize: 'clamp(1.6rem, 3vw, 2.2rem)', fontWeight: 500, color: '#2C2C2C', marginBottom: '1rem', lineHeight: 1.2 }}>
            {product.name}
          </h1>
          <div style={{ marginBottom: '1.5rem', fontVariantNumeric: 'tabular-nums' }}>
            {onSale ? (
              <p style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem', flexWrap: 'wrap', fontFamily: "'Jost', sans-serif" }}>
                <span className="sr-only">Sale price</span>
                <span style={{ fontSize: '1.1rem', fontWeight: 400, color: '#C0392B' }}>{format(price)}</span>
                <span className="sr-only">, was</span>
                <span style={{ fontSize: '0.95rem', fontWeight: 300, color: '#9A8F87', textDecoration: 'line-through' }}>{format(product.price)}</span>
                <span style={{ fontSize: '0.78rem', color: '#C0392B', fontWeight: 400 }}>-{product.discount}%</span>
              </p>
            ) : (
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '1.1rem', fontWeight: 300, color: '#2C2C2C' }}>
                {format(product.price)}
              </p>
            )}
          </div>
          {product.description && (
            <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.92rem', fontWeight: 300, color: '#5C5450', lineHeight: 1.8, marginBottom: '2rem', whiteSpace: 'pre-line' }}>
              {product.description}
            </p>
          )}

          {/* Colour swatches */}
          {hasColours && (
            <div style={{ marginBottom: '1.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.75rem' }}>
                <span id={`${uid}-colour`} style={fieldLabel}>Colour</span>
                <span aria-live="polite" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', fontWeight: 300, color: '#5C5450' }}>
                  {selectedColourName}
                </span>
              </div>
              <div role="radiogroup" aria-labelledby={`${uid}-colour`} style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap', marginLeft: '-6px' }}>
                {product.colours.map(colour => {
                  const active = selectedColour === colour.id;
                  return (
                    <button
                      key={colour.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={colour.name}
                      title={colour.name}
                      onClick={() => chooseColour(colour.id)}
                      // 44px target; the swatch itself stays a 30px disc.
                      style={{ width: '44px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
                    >
                      <span style={{
                        width: '30px', height: '30px', borderRadius: '50%',
                        backgroundColor: colour.hex_code,
                        outline: active ? '2px solid #2C2C2C' : '1px solid #E8DDD3',
                        outlineOffset: '3px',
                      }} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Size selector */}
          <div style={{ marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
              <span id={`${uid}-size`} style={fieldLabel}>Size</span>
              <button type="button" className="tap" onClick={() => setSizeGuideOpen(true)} aria-haspopup="dialog" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', color: '#9A8F87', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
                Size Guide
              </button>
            </div>
            <div ref={sizeBoxRef} style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => setSizeListOpen(o => !o)}
                aria-haspopup="listbox"
                aria-expanded={sizeListOpen}
                aria-controls={`${uid}-sizes`}
                aria-labelledby={`${uid}-size ${uid}-size-value`}
                style={{
                  width: '100%', padding: '0 1.2rem', minHeight: '52px',
                  border: '1px solid #2C2C2C', backgroundColor: '#FFFFFF',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  fontFamily: "'Jost', sans-serif", fontSize: '0.9rem', fontWeight: 300,
                  color: selectedSize ? '#2C2C2C' : '#9A8F87',
                }}
              >
                <span id={`${uid}-size-value`}>{selectedSize || 'Select a size'}</span>
                <svg width="12" height="8" viewBox="0 0 12 8" fill="none" stroke="#9A8F87" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                  <path d={sizeListOpen ? 'M1 7l5-5 5 5' : 'M1 1l5 5 5-5'} />
                </svg>
              </button>

              {sizeListOpen && (
                <div
                  id={`${uid}-sizes`}
                  role="listbox"
                  aria-labelledby={`${uid}-size`}
                  className="popover"
                  style={{
                    position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50,
                    border: '1px solid #2C2C2C', borderTop: 'none',
                    backgroundColor: '#FFFFFF', boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                    ['--origin' as string]: 'top center',
                  }}
                >
                  {sizes.map(size => {
                    const count = stockFor(size);
                    const none = count === 0;
                    const few = count !== null && count > 0 && count <= 3;
                    const selected = selectedSize === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        aria-disabled={none}
                        onClick={() => {
                          if (none) return;
                          setSelectedSize(size);
                          setStockError('');
                          setSizeListOpen(false);
                        }}
                        style={{
                          width: '100%', padding: '0 1.2rem', minHeight: '48px',
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem',
                          backgroundColor: selected ? '#F9F6F3' : '#FFFFFF',
                          borderBottom: '1px solid #F0EBE5',
                          cursor: none ? 'not-allowed' : 'pointer',
                          fontFamily: "'Jost', sans-serif", fontSize: '0.9rem',
                          textAlign: 'left', opacity: none ? 0.45 : 1,
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <span style={{ color: '#2C2C2C', fontWeight: selected ? 500 : 300 }}>{size}</span>
                          {none && <span style={{ fontSize: '0.72rem', color: '#9A8F87', letterSpacing: '0.08em' }}>Sold out</span>}
                          {few && <span style={{ fontSize: '0.72rem', color: '#C0392B', letterSpacing: '0.08em' }}>{count === 1 ? 'Last one' : `Only ${count} left`}</span>}
                        </span>
                        <span style={{ fontSize: '0.85rem', fontWeight: 300, color: none ? '#9A8F87' : '#2C2C2C', fontVariantNumeric: 'tabular-nums' }}>
                          {format(price)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Made-to-order escape hatch. Every piece is offered in 12–18 only,
              so for a large share of visitors the size they need simply isn't
              in the list — without this the page is a dead end for them. */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            flexWrap: 'wrap', gap: '0.75rem',
            padding: '0.9rem 1rem', marginBottom: '1.5rem',
            backgroundColor: '#FAF7F4', border: '1px solid #E8DDD3',
          }}>
            <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#5C5450', flex: '1 1 12rem' }}>
              Don&apos;t see your size? We can make this piece to order.
            </span>
            <Link
              href={`/custom?tab=made-to-order&product=${product.id}`}
              style={{
                fontFamily: "'Jost', sans-serif", fontSize: '0.7rem', letterSpacing: '0.16em',
                textTransform: 'uppercase', color: '#2C2C2C', backgroundColor: '#C9A882',
                padding: '0 1.2rem', minHeight: '44px', display: 'inline-flex', alignItems: 'center',
                whiteSpace: 'nowrap',
              }}
            >
              Made to order
            </Link>
          </div>

          {/* Stock for the selected size. Announced politely; it never shows a
              figure for a colour or size other than the one on screen. */}
          <div aria-live="polite" style={{ minHeight: '1.6rem', marginBottom: '0.5rem' }}>
            {!product.made_to_order && selectedSize && availableStock !== null && (
              availableStock === 0 ? (
                <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#C0392B', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                  Sold out in this size
                </p>
              ) : availableStock <= 3 ? (
                <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', color: '#E65100', letterSpacing: '0.06em' }}>
                  Only {availableStock} left
                </p>
              ) : (
                <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', color: '#2E7D32', letterSpacing: '0.06em' }}>
                  In stock
                </p>
              )
            )}
          </div>

          {stockError && (
            <p role="alert" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#C0392B', marginBottom: '0.75rem' }}>
              {stockError}
            </p>
          )}

          <button
            type="button"
            onClick={handleAddToCart}
            disabled={soldOut || adding}
            style={{
              width: '100%', minHeight: '54px',
              backgroundColor: soldOut ? '#E8DDD3' : addedMsg ? '#C9A882' : '#2C2C2C',
              color: soldOut ? '#9A8F87' : '#FAF7F4',
              fontFamily: "'Jost', sans-serif", fontSize: '0.8rem',
              letterSpacing: '0.18em', textTransform: 'uppercase',
              cursor: soldOut ? 'not-allowed' : 'pointer',
              marginBottom: '0.75rem',
            }}
          >
            {soldOut ? 'Sold Out' : addedMsg ? 'Added to Bag ✓' : adding ? 'Adding…' : 'Add to Bag'}
          </button>
          <span className="sr-only" role="status">{addedMsg ? `${product.name} added to your bag` : ''}</span>

          <button
            type="button"
            onClick={handleWishlist}
            aria-pressed={wishlisted}
            style={{
              width: '100%', minHeight: '54px', backgroundColor: 'transparent',
              fontFamily: "'Jost', sans-serif", fontSize: '0.8rem',
              letterSpacing: '0.18em', textTransform: 'uppercase',
              border: `1px solid ${wishlisted ? '#C9A882' : '#E8DDD3'}`,
              color: wishlisted ? '#C9A882' : '#2C2C2C',
              marginBottom: '2.5rem',
            }}
          >
            {wishlisted ? 'Saved to Wishlist ♥' : 'Save to Wishlist'}
          </button>

          {/* Details tabs */}
          <div style={{ borderTop: '1px solid #E8DDD3' }}>
            <div role="tablist" aria-label="Product information" style={{ display: 'flex' }}>
              {(['details', 'care'] as const).map(tab => {
                const active = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    id={`${uid}-tab-${tab}`}
                    aria-selected={active}
                    aria-controls={`${uid}-panel`}
                    onClick={() => setActiveTab(tab)}
                    style={{
                      flex: 1, padding: '0 0.5rem', minHeight: '52px',
                      fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.14em', textTransform: 'uppercase',
                      color: active ? '#2C2C2C' : '#9A8F87', backgroundColor: 'transparent',
                      borderBottom: `2px solid ${active ? '#2C2C2C' : 'transparent'}`,
                    }}
                  >
                    {tab === 'details' ? 'Product Details' : 'Care & Fabric'}
                  </button>
                );
              })}
            </div>
            <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-tab-${activeTab}`} style={{ padding: '1.5rem 0' }}>
              {tabItems.length > 0 ? (
                <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {tabItems.map((d, i) => (
                    <li key={i} style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', fontWeight: 300, color: '#5C5450', display: 'flex', alignItems: 'baseline', gap: '0.75rem', lineHeight: 1.6 }}>
                      <span aria-hidden="true" style={{ color: '#C9A882', fontSize: '0.5rem', flexShrink: 0, position: 'relative', top: '-0.2em' }}>●</span>
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', fontWeight: 300, color: '#5C5450', lineHeight: 1.7 }}>
                  Fabric and care notes for this piece are not listed yet.{' '}
                  <Link href="/contact" style={{ color: '#2C2C2C', borderBottom: '1px solid #C9A882' }}>Ask us</Link>{' '}
                  and we&apos;ll gladly advise.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Size guide. Always in the DOM so it can fade; inert while closed, so
          neither Tab nor a screen reader can wander into it. */}
      <div
        className="overlay"
        data-open={sizeGuideOpen}
        inert={!sizeGuideOpen}
        onClick={() => setSizeGuideOpen(false)}
        style={{ backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
      >
        <div
          ref={guideRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${uid}-guide-title`}
          className="modal-card"
          onClick={e => e.stopPropagation()}
          style={{
            backgroundColor: '#FAF7F4', maxWidth: '520px', width: '100%',
            padding: 'clamp(1.5rem, 5vw, 2.5rem)', position: 'relative',
            maxHeight: '90dvh', overflowY: 'auto', overscrollBehavior: 'contain',
          }}
        >
          <button ref={guideCloseRef} type="button" className="icon-btn" onClick={() => setSizeGuideOpen(false)} aria-label="Close size guide" style={{ position: 'absolute', top: '0.5rem', right: '0.5rem', color: '#9A8F87', fontSize: '1.1rem' }}>
            <span aria-hidden="true">✕</span>
          </button>

          <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.7rem', letterSpacing: '0.2em', textTransform: 'uppercase', color: '#C9A882', marginBottom: '0.5rem' }}>
            Bloomingdew
          </p>
          <h2 id={`${uid}-guide-title`} style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.3rem', fontWeight: 500, color: '#2C2C2C', marginBottom: '0.5rem' }}>
            Size Guide
          </h2>
          <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', fontWeight: 300, color: '#9A8F87', marginBottom: '1.5rem' }}>
            All measurements are in inches.
          </p>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #E8DDD3' }}>
                {['Size', 'Bust', 'Waist', 'Hip'].map(h => (
                  <th key={h} scope="col" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: '#9A8F87', padding: '0.75rem', textAlign: 'left', fontWeight: 400 }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SIZE_GUIDE.map((row, i) => (
                <tr key={row.size} style={{ backgroundColor: i % 2 === 0 ? '#FFFFFF' : '#F9F6F3', borderBottom: '1px solid #E8DDD3' }}>
                  <th scope="row" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', fontWeight: 500, color: '#2C2C2C', padding: '0.85rem 0.75rem', textAlign: 'left' }}>{row.size}</th>
                  {[row.bust, row.waist, row.hip].map((v, j) => (
                    <td key={j} style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', fontWeight: 300, color: '#5C5450', padding: '0.85rem 0.75rem' }}>{v}&quot;</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>

          <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', fontWeight: 300, color: '#9A8F87', marginTop: '1.5rem', lineHeight: 1.7 }}>
            Between sizes? We recommend sizing up. Need a size we don&apos;t stock? Visit{' '}
            <Link href={`/custom?tab=made-to-order&product=${product.id}`} style={{ color: '#C9A882', borderBottom: '1px solid #C9A882' }}>Made for You</Link>.
          </p>
        </div>
      </div>

      <style>{`
        .product-layout {
          display: grid; grid-template-columns: minmax(0, 1fr);
          gap: 2rem; align-items: start;
        }
        /* Two columns from 700px, so a tablet in portrait gets the photo and
           the details side by side instead of one screen-filling photo. */
        @media (min-width: 700px) {
          .product-layout { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: clamp(1.5rem, 5vw, 5rem); }
          /* The details column follows the scroll beside a tall gallery. */
          .product-info { position: sticky; top: calc(var(--header-h) + 1.5rem); }
        }
        /* Fixed 3:4 frame: the layout is settled before any photo arrives. */
        .gallery-frame {
          position: relative; aspect-ratio: 3 / 4; overflow: hidden;
          background-color: var(--bg);
          display: flex; align-items: center; justify-content: center;
        }
        @media (max-width: 699px) {
          /* Edge to edge on a phone, like a native product screen, and never
             taller than the screen so the name and price stay within reach. */
          .gallery-frame { margin-inline: calc(var(--gutter) * -1); max-height: 78svh; }
        }
        .gallery-track {
          position: absolute; inset: 0; display: flex;
          overflow-x: auto; overflow-y: hidden;
          scroll-snap-type: x mandatory; scrollbar-width: none;
          overscroll-behavior-x: contain;
        }
        .gallery-track::-webkit-scrollbar { display: none; }
        .gallery-slide { position: relative; flex: 0 0 100%; scroll-snap-align: start; scroll-snap-stop: always; }
        .gallery-count {
          position: absolute; right: 0.75rem; bottom: 0.75rem;
          font-family: var(--sans); font-size: 0.7rem; letter-spacing: 0.08em;
          color: var(--text); background-color: var(--bg); padding: 0.2rem 0.55rem;
          font-variant-numeric: tabular-nums; pointer-events: none;
        }
        .gallery-thumbs {
          display: flex; gap: 0.5rem; margin-top: 0.75rem;
          overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain;
          padding-bottom: 2px;
        }
        .gallery-thumbs::-webkit-scrollbar { display: none; }
        .gallery-thumb {
          position: relative; flex: 0 0 auto; width: 66px; aspect-ratio: 3 / 4;
          border: 2px solid transparent; padding: 0; overflow: hidden;
          background-color: var(--secondary);
        }
      `}</style>
    </div>
  );
}

const fieldLabel: React.CSSProperties = {
  fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.12em',
  textTransform: 'uppercase', color: '#2C2C2C',
};
