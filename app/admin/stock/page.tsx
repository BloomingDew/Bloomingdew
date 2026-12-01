'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { getSession } from '../../../lib/supabase-admin';
import { PageHeader, EmptyState, Notice, SkeletonRows } from '../../../components/admin/ui';

type StockItem = { product_id: number; name: string; colour: string | null; size: string; quantity: number };
type Filter = 'all' | 'low' | 'out';

const LABELS: Record<Filter, string> = { all: 'All', low: 'Low', out: 'Sold out' };
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export default function StockPage() {
  // useSearchParams (the ?filter= deep link from Today) needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="adm-page"><PageHeader title="Stock" /></div>}>
      <StockScreen />
    </Suspense>
  );
}

function StockScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const param = searchParams.get('filter');
  const filter: Filter = param === 'low' || param === 'out' ? param : 'all';

  const [items, setItems] = useState<StockItem[] | null>(null);
  const [threshold, setThreshold] = useState(3);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const res = await fetch('/api/admin/stock');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `the server answered ${res.status}`);
      setItems(data.items || []);
      if (typeof data.lowStockThreshold === 'number') setThreshold(data.lowStockThreshold);
    } catch (err) {
      setLoadError(`Could not load stock: ${err instanceof Error ? err.message : 'please try again'}.`);
    }
  }, []);

  useEffect(() => {
    getSession().then(session => {
      if (!session) { router.push('/admin/login'); return; }
      load();
    });
  }, [router, load]);

  const isOut = (i: StockItem) => i.quantity <= 0;
  const isLow = (i: StockItem) => i.quantity > 0 && i.quantity <= threshold;

  const all = items ?? [];
  const counts: Record<Filter, number> = { all: all.length, low: all.filter(isLow).length, out: all.filter(isOut).length };
  const q = search.trim().toLowerCase();
  const shown = all
    .filter(i => filter === 'all' ? true : filter === 'low' ? isLow(i) : isOut(i))
    .filter(i => !q || i.name.toLowerCase().includes(q) || (i.colour ?? '').toLowerCase().includes(q));

  const setFilter = (f: Filter) => router.replace(f === 'all' ? '/admin/stock' : `/admin/stock?filter=${f}`, { scroll: false });

  return (
    <div className="adm-page">
      <PageHeader
        title="Stock"
        subtitle={`Ready-to-wear sizes only. Made-to-order pieces are not listed. Low means ${threshold} or fewer left.`}
      >
        <Link href="/admin/settings" className="adm-btn adm-btn--secondary">Change the low level</Link>
      </PageHeader>

      <div className="adm-chips" role="group" aria-label="Filter stock">
        {(Object.keys(LABELS) as Filter[]).map(f => (
          <button key={f} type="button" className="adm-chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {LABELS[f]}
            {items && <span className="adm-chip-count">{counts[f]}</span>}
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
            placeholder="Search by product or colour"
            aria-label="Search stock by product or colour"
            enterKeyHint="search"
          />
        </div>
      </div>

      {loadError ? (
        <Notice tone="error" action={<button type="button" className="adm-btn adm-btn--secondary" onClick={load}>Try again</button>}>
          {loadError}
        </Notice>
      ) : (
        <div className="adm-table-wrap">
          {!items ? (
            <SkeletonRows rows={8} />
          ) : all.length === 0 ? (
            <EmptyState title="No ready-to-wear stock yet">
              Sizes appear here once a product is saved with &quot;Made to order&quot; switched off.
            </EmptyState>
          ) : shown.length === 0 ? (
            <EmptyState
              title={q ? 'Nothing matches' : filter === 'out' ? 'Nothing is sold out' : filter === 'low' ? 'Nothing is running low' : 'Nothing to show'}
              action={(q || filter !== 'all') ? (
                <button type="button" className="adm-btn adm-btn--secondary" onClick={() => { setSearch(''); setFilter('all'); }}>Show all stock</button>
              ) : undefined}
            />
          ) : (
            <table className="adm-table adm-table--static adm-table--stack">
              <thead>
                <tr>
                  <th>Product</th>
                  <th style={{ width: '22%' }}>Colour</th>
                  <th style={{ width: '14%' }}>Size</th>
                  <th style={{ width: '18%' }}>Left</th>
                  <th style={{ width: '112px' }}><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map(item => (
                  <tr key={`${item.product_id}-${item.colour ?? ''}-${item.size}`}>
                    <td className="adm-td-main"><span className="adm-cell-main" title={item.name}>{item.name}</span></td>
                    <td data-label="Colour">{item.colour || 'One colour'}</td>
                    <td data-label="Size">{item.size}</td>
                    <td className="adm-num">
                      {isOut(item) ? <span className="adm-bad">Sold out</span>
                        : isLow(item) ? <span className="adm-warn">{item.quantity} left</span>
                        : `${item.quantity} left`}
                    </td>
                    <td className="adm-td-end">
                      <Link href={`/admin/products/${item.product_id}#stock`} className="adm-link tap" aria-label={`Update stock for ${item.name}`}>Update</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {items && shown.length > 0 && (
        <p className="adm-help adm-num" style={{ marginTop: '0.75rem' }}>
          Showing {shown.length} of {all.length} {plural(all.length, 'size', 'sizes')}.
        </p>
      )}
    </div>
  );
}
