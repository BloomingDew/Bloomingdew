'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getSession } from '../../../lib/supabase-admin';
import { supabase } from '../../../lib/supabase';
import { formatAdminPrice } from '../../../lib/adminCurrency';
import { toast } from '../../../components/Toast';
import { PageHeader, EmptyState, Notice, SkeletonRows } from '../../../components/admin/ui';

type Product = {
  id: number;
  name: string;
  price: number;
  available: boolean;
  made_to_order: boolean;
  stock_quantity: number | null;
  has_colours: boolean | null;
  // Many-to-one: Supabase returns a single object here, not an array.
  categories: { name: string } | { name: string }[] | null;
  product_images: { url: string; position?: number | null }[];
  product_size_inventory: { quantity: number | null; colour_id: string | null }[] | null;
  product_colours: { id: string }[] | null;
};

const categoryName = (p: Product): string | null => {
  const c = Array.isArray(p.categories) ? p.categories[0] : p.categories;
  return c?.name || null;
};

// Real stock for a ready-to-wear product: the sum of its size rows, using the
// per-colour rows when colour variants are on (same rule as the editor) and
// the plain rows otherwise. Falls back to the stored total, then to 0.
const stockOf = (p: Product): number => {
  const rows = p.product_size_inventory;
  if (!rows) return p.stock_quantity ?? 0;
  const usesColours = !!p.has_colours && (p.product_colours?.length ?? 0) > 0;
  return rows
    .filter(r => usesColours ? r.colour_id !== null : r.colour_id === null)
    .reduce((sum, r) => sum + (Number(r.quantity) || 0), 0);
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

type StatusFilter = 'all' | 'live' | 'hidden';

export default function ProductsAdminPage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [loadError, setLoadError] = useState('');

  const fetchProducts = useCallback(async () => {
    // Page through with .range(): a plain select stops at 1000 rows.
    const all: Product[] = [];
    const PAGE = 500;
    let failed = '';
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, price, available, made_to_order, stock_quantity, has_colours, categories(name), product_images(url, position), product_size_inventory(quantity, colour_id), product_colours(id)')
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, from + PAGE - 1);
      if (error) {
        failed = `Could not load products: ${error.message}`;
        break;
      }
      const rows = (data || []) as unknown as Product[];
      for (const p of rows) {
        // Show the main photo (lowest position) as the thumbnail.
        p.product_images = [...(p.product_images || [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
      }
      all.push(...rows);
      if (rows.length < PAGE) break;
    }
    setProducts(all);
    setLoadError(failed);
    setLoading(false);
  }, []);

  useEffect(() => {
    getSession().then((session) => {
      if (!session) { router.push('/admin/login'); return; }
      fetchProducts();
    });
  }, [router, fetchProducts]);

  const toggleAvailable = async (id: number, current: boolean) => {
    const res = await fetch('/api/admin/products', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [id], available: !current }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Failed to update: ${error}`, 'error');
      return;
    }
    setProducts(prev => prev.map(p => p.id === id ? { ...p, available: !current } : p));
  };

  const toggleSelect = (id: number) => {
    setSelected(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const clearSelection = () => setSelected([]);

  const bulkSetAvailable = async (available: boolean) => {
    if (!available && !window.confirm(`Hide ${selected.length} product${selected.length !== 1 ? 's' : ''}?`)) return;
    const res = await fetch('/api/admin/products', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selected, available }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Failed to update: ${error}`, 'error');
      return;
    }
    setProducts(prev => prev.map(p => selected.includes(p.id) ? { ...p, available } : p));
    setSelected([]);
  };

  const bulkDelete = async () => {
    if (!window.confirm(`Delete ${selected.length} product${selected.length !== 1 ? 's' : ''}? This cannot be undone.`)) return;
    const res = await fetch('/api/admin/products', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selected }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Failed to delete: ${error}`, 'error');
      return;
    }
    const { warning } = await res.json().catch(() => ({ warning: undefined }));
    if (warning) toast(warning, 'error');
    setProducts(prev => prev.filter(p => !selected.includes(p.id)));
    setSelected([]);
  };

  const filtered = products
    .filter(p => p.name.toLowerCase().includes(search.toLowerCase()))
    .filter(p => statusFilter === 'all' ? true : statusFilter === 'live' ? p.available : !p.available);

  const allSelected = filtered.length > 0 && filtered.every(p => selected.includes(p.id));
  const live = products.filter(p => p.available).length;
  const withPhotos = products.filter(p => p.product_images?.length > 0).length;
  const counts: Record<StatusFilter, number> = { all: products.length, live, hidden: products.length - live };
  const LABELS: Record<StatusFilter, string> = { all: 'All', live: 'Live', hidden: 'Hidden' };

  return (
    <div className={`adm-page${selected.length > 0 ? ' adm-has-bulkbar' : ''}`}>
      <PageHeader
        title="Products"
        subtitle={loading ? undefined : `${products.length} ${plural(products.length, 'product', 'products')} · ${withPhotos} with photos`}
      >
        <Link href="/admin/products/new" className="adm-btn adm-btn--primary">Add product</Link>
      </PageHeader>

      <div className="adm-chips" role="group" aria-label="Filter by visibility">
        {(Object.keys(LABELS) as StatusFilter[]).map(f => (
          <button key={f} type="button" className="adm-chip" aria-pressed={statusFilter === f} onClick={() => setStatusFilter(f)}>
            {LABELS[f]}
            {!loading && <span className="adm-chip-count">{counts[f]}</span>}
          </button>
        ))}
      </div>

      <div className="adm-toolbar">
        <div className="adm-search">
          <input
            type="search"
            className="adm-input"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search products by name"
            aria-label="Search products by name"
            enterKeyHint="search"
          />
        </div>
      </div>

      {loadError && <Notice tone="error">{loadError}</Notice>}

      <div className="adm-table-wrap">
        {loading ? (
          <SkeletonRows rows={8} />
        ) : products.length === 0 && !loadError ? (
          <EmptyState title="No products yet" action={<Link href="/admin/products/new" className="adm-btn adm-btn--primary">Add your first product</Link>}>
            Products you add appear here and, once live, in the shop.
          </EmptyState>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No products match"
            action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => { setSearch(''); setStatusFilter('all'); }}>Show all products</button>}
          />
        ) : (
          <table className="adm-table adm-table--static adm-products">
            <thead>
              <tr>
                <th className="adm-col-check">
                  <label className="adm-check">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={e => e.target.checked ? setSelected(filtered.map(p => p.id)) : clearSelection()}
                      aria-label="Select every product shown"
                    />
                  </label>
                </th>
                <th className="adm-col-photo"><span className="sr-only">Photo</span></th>
                <th className="adm-col-name">Product</th>
                <th className="adm-col-category">Category</th>
                <th className="adm-col-price adm-col-right">Price</th>
                <th className="adm-col-stock">Stock</th>
                <th className="adm-col-status">Status</th>
                <th className="adm-col-links"><span className="sr-only">On the site</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(product => {
                const stock = product.made_to_order ? null : stockOf(product);
                return (
                  <tr key={product.id} data-selected={selected.includes(product.id)}>
                    <td className="adm-col-check">
                      <label className="adm-check">
                        <input type="checkbox" checked={selected.includes(product.id)} onChange={() => toggleSelect(product.id)} aria-label={`Select ${product.name}`} />
                      </label>
                    </td>
                    <td className="adm-col-photo">
                      <span className="adm-thumb">
                        {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail straight from storage */}
                        {product.product_images?.[0] && <img src={product.product_images[0].url} alt="" loading="lazy" />}
                      </span>
                    </td>
                    <td className="adm-col-name">
                      <Link href={`/admin/products/${product.id}`} className="adm-cell-main" title={product.name}>{product.name || 'Untitled product'}</Link>
                    </td>
                    <td className="adm-col-category">
                      <span className="adm-cell-sub">{categoryName(product) || 'No category'}</span>
                    </td>
                    <td className="adm-col-price adm-col-right adm-num">{formatAdminPrice(product.price)}</td>
                    <td className="adm-col-stock adm-num">
                      {stock === null ? 'Made to order'
                        : stock === 0 ? <span className="adm-bad">Sold out</span>
                        : stock <= 3 ? <span className="adm-warn">{stock} left</span>
                        : `${stock} in stock`}
                    </td>
                    <td className="adm-col-status">
                      <button
                        type="button"
                        className="adm-pill"
                        data-tone={product.available ? 'good' : 'waiting'}
                        onClick={() => toggleAvailable(product.id, product.available)}
                        title={product.available ? 'Live on the site. Press to hide.' : 'Hidden from the site. Press to make live.'}
                        aria-label={`${product.name}: ${product.available ? 'live, press to hide' : 'hidden, press to make live'}`}
                      >
                        {product.available ? 'Live' : 'Hidden'}
                      </button>
                    </td>
                    <td className="adm-col-links">
                      {/* The product name opens the editor; this opens the public page. */}
                      <Link href={`/products/${product.id}`} target="_blank" className="adm-link tap" aria-label={`View ${product.name} on the site`}>View</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {selected.length > 0 && (
        <div className="adm-bulkbar" role="region" aria-label="Change the selected products">
          <span className="adm-bulkbar-count adm-num">{selected.length} selected</span>
          <button type="button" className="adm-btn adm-btn--accent" onClick={() => bulkSetAvailable(true)}>Set live</button>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={() => bulkSetAvailable(false)}>Hide</button>
          <button type="button" className="adm-btn adm-btn--danger" onClick={bulkDelete}>Delete</button>
          <button type="button" className="adm-btn adm-btn--quiet adm-bulkbar-clear" onClick={clearSelection}>Clear</button>
        </div>
      )}
    </div>
  );
}
