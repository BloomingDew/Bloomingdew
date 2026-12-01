'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import Icon from './icons';
import { PageHeader } from './ui';

// The parts of the product form that "Add product" and "Edit product" share.
// Each page keeps its own saving logic and hands these the values to show.

export type ProductFormValues = {
  name: string; price: string; category_id: string; discount: string;
  description: string; fabric: string; care_instructions: string;
  available: boolean; made_to_order: boolean; lead_time: string;
};

export const PRODUCT_SECTIONS = [
  { id: 'details', label: 'Details' },
  { id: 'photos', label: 'Photos' },
  { id: 'colours', label: 'Colours' },
  { id: 'stock', label: 'Sizes and stock' },
  { id: 'materials', label: 'Materials and care' },
  { id: 'visibility', label: 'Visibility' },
] as const;

export function ProductFormPage({ title, subtitle, headerActions, extraSections = [], children }: {
  title: string;
  subtitle?: ReactNode;
  headerActions?: ReactNode;
  /** Sections after the form (stock history, delete). */
  extraSections?: { id: string; label: string }[];
  children: ReactNode;
}) {
  return (
    <div className="adm-page">
      <Link href="/admin/products" className="adm-link tap" style={{ gap: '0.25rem' }}>
        <Icon name="chevronLeft" size={16} />
        Products
      </Link>
      <PageHeader title={title} subtitle={subtitle}>{headerActions}</PageHeader>
      <div className="adm-form-layout">
        <nav className="adm-section-nav" aria-label="Sections of this form">
          {[...PRODUCT_SECTIONS, ...extraSections].map(s => <a key={s.id} href={`#${s.id}`}>{s.label}</a>)}
        </nav>
        <div style={{ minWidth: 0, maxWidth: '860px' }}>{children}</div>
      </div>
    </div>
  );
}

export function FormSection({ id, title, aside, children }: {
  id: string; title: string; aside?: ReactNode; children: ReactNode;
}) {
  return (
    <section id={id} className="adm-card adm-card--pad adm-form-section" aria-labelledby={`${id}-title`}>
      <div className="adm-panel-section-head" style={{ marginBottom: '1rem', flexWrap: 'wrap' }}>
        <h2 id={`${id}-title`} className="adm-section-title" style={{ marginBottom: 0 }}>{title}</h2>
        {aside && <span className="adm-help">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

type SetForm = (next: ProductFormValues) => void;

export function DetailsFields({ form, setForm, categories, categoryRequired = false, categoryInvalid = false, examples = false }: {
  form: ProductFormValues;
  setForm: SetForm;
  categories: { id: number; name: string }[];
  categoryRequired?: boolean;
  categoryInvalid?: boolean;
  /** Show example text in empty fields (new product). */
  examples?: boolean;
}) {
  const discount = parseInt(form.discount);
  return (
    <div className="adm-form-grid">
      <div className="adm-span-all">
        <label className="adm-label" htmlFor="pf-name">Product name *</label>
        <input id="pf-name" required className="adm-input" value={form.name}
          onChange={e => setForm({ ...form, name: e.target.value })} placeholder={examples ? 'e.g. Linen Wrap Dress' : undefined} />
      </div>
      <div>
        <label className="adm-label" htmlFor="pf-price">Price (USD $) *</label>
        <input id="pf-price" required type="number" inputMode="decimal" step="0.01" className="adm-input" value={form.price}
          onChange={e => setForm({ ...form, price: e.target.value })} placeholder={examples ? '120.00' : undefined} />
      </div>
      <div>
        <label className="adm-label" htmlFor="pf-discount">Discount (%)</label>
        <input id="pf-discount" type="number" inputMode="numeric" min="0" max="100" className="adm-input" value={form.discount}
          onChange={e => setForm({ ...form, discount: e.target.value })} placeholder="0" />
        {discount > 0 && form.price && (
          <p className="adm-field-note adm-bad">
            Sale price: ${Math.round(parseFloat(form.price) * (1 - discount / 100)).toLocaleString()}
          </p>
        )}
      </div>
      <div>
        <label className="adm-label" htmlFor="pf-category">Category{categoryRequired ? ' *' : ''}</label>
        <select id="pf-category" className="adm-select" value={form.category_id}
          aria-invalid={categoryInvalid || undefined}
          style={categoryInvalid ? { borderColor: 'var(--adm-red)' } : undefined}
          onChange={e => setForm({ ...form, category_id: e.target.value })}>
          <option value="">Select category</option>
          {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
        </select>
      </div>
      <div className="adm-span-all">
        <label className="adm-label" htmlFor="pf-description">Description</label>
        <textarea id="pf-description" className="adm-textarea" value={form.description}
          onChange={e => setForm({ ...form, description: e.target.value })} placeholder={examples ? 'Describe the piece…' : undefined} />
      </div>
    </div>
  );
}

export type PhotoTile = { key: string | number; url: string; colour: string };

export function PhotoFields({ photos, max, uploading, onUpload, onDelete, onMove, colourOptions, onSetColour }: {
  photos: PhotoTile[];
  max: number;
  uploading: boolean;
  onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onDelete: (index: number) => void;
  onMove: (index: number, direction: 'up' | 'down') => void;
  /** Colourways a photo can be tagged with; empty when colours are off. */
  colourOptions: { value: string; label: string }[];
  onSetColour: (index: number, value: string) => void;
}) {
  return (
    <>
      <div className="adm-photos">
        {photos.map((photo, i) => (
          <div key={photo.key}>
            <div className="adm-photo-frame" data-main={i === 0}>
              {/* eslint-disable-next-line @next/next/no-img-element -- admin preview straight from storage */}
              <img src={photo.url} alt={`Photo ${i + 1}`} />
              {i === 0 && <span className="adm-photo-tag">Main</span>}
            </div>
            <div className="adm-photo-tools">
              <button type="button" className="adm-btn adm-btn--quiet" aria-label={`Move photo ${i + 1} earlier`} disabled={i === 0} onClick={() => onMove(i, 'up')}>
                <Icon name="chevronLeft" />
              </button>
              <button type="button" className="adm-btn adm-btn--quiet" aria-label={`Move photo ${i + 1} later`} disabled={i === photos.length - 1} onClick={() => onMove(i, 'down')}>
                <Icon name="chevronRight" />
              </button>
              <button type="button" className="adm-btn adm-btn--quiet" aria-label={`Delete photo ${i + 1}`} onClick={() => onDelete(i)}>
                <Icon name="close" />
              </button>
            </div>
            {colourOptions.length > 0 && (
              <select
                className="adm-select"
                aria-label={`Colour shown in photo ${i + 1}`}
                value={photo.colour}
                onChange={e => onSetColour(i, e.target.value)}
              >
                <option value="">All colours</option>
                {colourOptions.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            )}
          </div>
        ))}
        {photos.length < max && (
          <label className="adm-photo-add adm-upload">
            <input type="file" accept="image/*" multiple onChange={onUpload} />
            {uploading ? 'Uploading…' : (
              <>
                <span>Add photos</span>
                <span className="adm-help">{photos.length} of {max} used</span>
              </>
            )}
          </label>
        )}
      </div>
      {photos.length >= max && <p className="adm-help" style={{ marginTop: '0.75rem' }}>This product has the maximum of {max} photos.</p>}
    </>
  );
}

export function ColourFields({ enabled, onToggle, colours, onRemove, newName, newHex, onNewName, onNewHex, onAdd, note }: {
  enabled: boolean;
  onToggle: (on: boolean) => void;
  colours: { key: string | number; name: string; hex: string; tagged: number }[];
  onRemove: (index: number) => void;
  newName: string;
  newHex: string;
  onNewName: (v: string) => void;
  onNewHex: (v: string) => void;
  onAdd: () => void;
  note: ReactNode;
}) {
  return (
    <>
      <label className="adm-option">
        <input type="checkbox" checked={enabled} onChange={e => onToggle(e.target.checked)} />
        This product comes in more than one colour
      </label>
      {enabled && (
        <div style={{ marginTop: '0.75rem' }}>
          {colours.map((colour, idx) => (
            <div key={colour.key} className="adm-bordered-row">
              <span className="adm-swatch" style={{ backgroundColor: colour.hex }} aria-hidden="true" />
              <span className="adm-grow" style={{ fontWeight: 500 }}>{colour.name}</span>
              <span className="adm-help">
                {colour.tagged > 0 ? `${colour.tagged} photo${colour.tagged !== 1 ? 's' : ''} tagged` : 'uses main photos'} · {colour.hex}
              </span>
              <button type="button" className="adm-btn adm-btn--danger" onClick={() => onRemove(idx)} aria-label={`Remove ${colour.name}`}>Remove</button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap', marginTop: '0.75rem' }}>
            <div style={{ flex: '1 1 180px', minWidth: 0 }}>
              <label className="adm-label" htmlFor="pf-colour-name">Colour name</label>
              <input id="pf-colour-name" className="adm-input" placeholder="e.g. Midnight Navy" value={newName}
                onChange={e => onNewName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onAdd(); } }} />
            </div>
            <div>
              <label className="adm-label" htmlFor="pf-colour-hex">Swatch</label>
              <input id="pf-colour-hex" type="color" className="adm-colour-input" value={newHex} onChange={e => onNewHex(e.target.value)} />
            </div>
            <button type="button" className="adm-btn adm-btn--secondary" onClick={onAdd}>Add colour</button>
          </div>
          <p className="adm-help" style={{ marginTop: '0.75rem' }}>{note}</p>
        </div>
      )}
    </>
  );
}

export function StockFields({ form, setForm, colourTabs, activeKey, onSelectColour, sizes, onQuantity, totalStock, allColoursStock }: {
  form: ProductFormValues;
  setForm: SetForm;
  /** One tab per colourway when stock is kept per colour; empty otherwise. */
  colourTabs: { key: string; name: string; hex: string }[];
  activeKey: string;
  onSelectColour: (key: string) => void;
  sizes: { size: string; quantity: number }[];
  onQuantity: (size: string, quantity: number) => void;
  totalStock: number;
  allColoursStock: number;
}) {
  const perColour = colourTabs.length > 0;
  return (
    <>
      <div className="adm-form-grid" style={{ marginBottom: '1rem', alignItems: 'end' }}>
        <label className="adm-option">
          <input type="checkbox" checked={form.made_to_order} onChange={e => setForm({ ...form, made_to_order: e.target.checked })} />
          Made to order
        </label>
        <div>
          <label className="adm-label" htmlFor="pf-lead">Lead time</label>
          <input id="pf-lead" className="adm-input" value={form.lead_time}
            onChange={e => setForm({ ...form, lead_time: e.target.value })} placeholder="7–10 days" />
        </div>
      </div>

      <div className="adm-panel-section-head">
        <p className="adm-label">{perColour ? 'Stock per size and colour' : 'Stock per size'}</p>
        <span className="adm-help adm-num">
          Total: {totalStock} units{perColour ? ` · all colours: ${allColoursStock} units` : ''}
        </span>
      </div>

      {perColour && (
        <div className="adm-chips" role="group" aria-label="Colour to set stock for" style={{ flexWrap: 'wrap', overflow: 'visible', marginInline: 0, paddingInline: 0 }}>
          {colourTabs.map(colour => (
            <button key={colour.key} type="button" className="adm-chip" aria-pressed={colour.key === activeKey} onClick={() => onSelectColour(colour.key)}>
              <span className="adm-swatch adm-swatch--sm" style={{ backgroundColor: colour.hex }} aria-hidden="true" />
              {colour.name}
            </button>
          ))}
        </div>
      )}

      <div className="adm-sizes">
        {sizes.map(({ size, quantity }) => (
          <div key={size}>
            <label className="adm-label" htmlFor={`pf-size-${size}`}>{size}</label>
            <input
              id={`pf-size-${size}`}
              className="adm-input"
              type="number" inputMode="numeric" min="0"
              value={quantity}
              onChange={e => onQuantity(size, parseInt(e.target.value) || 0)}
            />
            <p className={quantity === 0 ? 'adm-bad' : quantity <= 3 ? 'adm-warn' : 'adm-good'}>
              {quantity === 0 ? 'Sold out' : quantity <= 3 ? 'Low stock' : 'In stock'}
            </p>
          </div>
        ))}
      </div>
    </>
  );
}

export function MaterialFields({ form, setForm, examples = false }: { form: ProductFormValues; setForm: SetForm; examples?: boolean }) {
  return (
    <div className="adm-form-grid">
      <div>
        <label className="adm-label" htmlFor="pf-fabric">Fabric / material</label>
        <input id="pf-fabric" className="adm-input" value={form.fabric}
          onChange={e => setForm({ ...form, fabric: e.target.value })} placeholder={examples ? 'e.g. 100% Natural Linen' : undefined} />
      </div>
      <div>
        <label className="adm-label" htmlFor="pf-care">Care instructions</label>
        <input id="pf-care" className="adm-input" value={form.care_instructions}
          onChange={e => setForm({ ...form, care_instructions: e.target.value })} placeholder={examples ? 'e.g. Hand wash cold' : undefined} />
      </div>
    </div>
  );
}

export function VisibilityFields({ form, setForm }: { form: ProductFormValues; setForm: SetForm }) {
  return (
    <>
      <label className="adm-option">
        <input type="checkbox" checked={form.available} onChange={e => setForm({ ...form, available: e.target.checked })} />
        Visible on the site
      </label>
      <p className="adm-help">
        {form.available ? 'Customers can see and order this product.' : 'Hidden: customers cannot see this product.'}
      </p>
    </>
  );
}
