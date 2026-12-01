'use client';

import { formatAdminPrice } from '../../lib/adminCurrency';
import Icon from './icons';

// Choosing and ordering products, shared by Collections and the homepage
// sections under Content.

type PickProduct = { id: number; name: string; price: number; product_images: { url: string }[] };

/** The chosen products, in the order they will appear, with move and remove. */
export function OrderedProducts({ label, products, onMove, onRemove }: {
  label: string;
  products: { id: number; name: string }[];
  onMove: (index: number, direction: -1 | 1) => void;
  onRemove: (id: number) => void;
}) {
  if (products.length === 0) return null;
  return (
    <>
      <p className="adm-label">{label}</p>
      <ol className="adm-ordered">
        {products.map((p, idx) => (
          <li key={p.id}>
            <span>{idx + 1}. {p.name}</span>
            <button type="button" className="adm-btn adm-btn--quiet adm-btn--icon44" aria-label={`Move ${p.name} up`} disabled={idx === 0} onClick={() => onMove(idx, -1)}>
              <span style={{ display: 'flex', transform: 'rotate(90deg)' }}><Icon name="chevronLeft" /></span>
            </button>
            <button type="button" className="adm-btn adm-btn--quiet adm-btn--icon44" aria-label={`Move ${p.name} down`} disabled={idx === products.length - 1} onClick={() => onMove(idx, 1)}>
              <span style={{ display: 'flex', transform: 'rotate(90deg)' }}><Icon name="chevronRight" /></span>
            </button>
            <button type="button" className="adm-btn adm-btn--quiet adm-btn--icon44" aria-label={`Remove ${p.name}`} onClick={() => onRemove(p.id)}>
              <Icon name="close" />
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}

/** Every product as a pressable tile; pressed means chosen. */
export function ProductPickGrid({ products, isSelected, onToggle, search, onSearch, searchLabel }: {
  products: PickProduct[];
  isSelected: (id: number) => boolean;
  onToggle: (id: number) => void;
  /** Pass search + onSearch to show a search box above the tiles. */
  search?: string;
  onSearch?: (value: string) => void;
  searchLabel?: string;
}) {
  const q = (search ?? '').toLowerCase();
  const shown = q ? products.filter(p => p.name.toLowerCase().includes(q)) : products;
  return (
    <>
      {onSearch && (
        <input
          type="search"
          className="adm-input"
          style={{ marginBottom: '0.75rem' }}
          placeholder="Search products"
          aria-label={searchLabel ?? 'Search products'}
          value={search ?? ''}
          onChange={e => onSearch(e.target.value)}
          enterKeyHint="search"
        />
      )}
      {shown.length === 0 ? (
        <p className="adm-help">{products.length === 0 ? 'There are no live products to choose from.' : 'No products match that search.'}</p>
      ) : (
        <div className="adm-picker">
          {shown.map(product => {
            const selected = isSelected(product.id);
            return (
              <button key={product.id} type="button" className="adm-pick" aria-pressed={selected} onClick={() => onToggle(product.id)}>
                <span className="adm-thumb">
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail straight from storage */}
                  {product.product_images?.[0] && <img src={product.product_images[0].url} alt="" loading="lazy" />}
                </span>
                <span className="adm-pick-text">
                  <span className="adm-truncate" style={{ display: 'block', fontWeight: 500 }} title={product.name}>{product.name}</span>
                  <span className="adm-num" style={{ display: 'block', fontWeight: 300 }}>{formatAdminPrice(product.price)}</span>
                </span>
                <span className="adm-pick-mark" aria-hidden="true"><Icon name="check" size={14} /></span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
