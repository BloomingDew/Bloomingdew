'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { getSession } from '../../../lib/supabase-admin';
import { supabase } from '../../../lib/supabase';
import { toast } from '../../../components/Toast';
import { PageHeader, EmptyState, Notice, SkeletonRows } from '../../../components/admin/ui';
import { OrderedProducts, ProductPickGrid } from '../../../components/admin/ProductPicker';

type Product = { id: number; name: string; price: number; product_images: { url: string }[] };

type Collection = {
  id: string;
  title: string;
  launch_at: string | null;
  active: boolean;
  created_at: string;
  productIds: number[];
};

// Converts an ISO timestamp to the value a datetime-local input expects (local time).
const toLocalInput = (iso: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const fromLocalInput = (val: string): string | null => {
  if (!val) return null;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d.toISOString();
};

const formatLaunch = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function CollectionsAdminPage() {
  const router = useRouter();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  // Read once: "launches in the future" is judged against when the page opened.
  const [now] = useState(() => Date.now());

  // Create card
  const [newTitle, setNewTitle] = useState('');
  const [newLaunch, setNewLaunch] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Per-collection edit state (only for the expanded one)
  const [editTitle, setEditTitle] = useState('');
  const [editLaunch, setEditLaunch] = useState('');
  const [editIds, setEditIds] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const [saveMsg, setSaveMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [featuredMsg, setFeaturedMsg] = useState<string | null>(null); // collection id

  const fetchData = useCallback(async () => {
    const [colRes, prodRes] = await Promise.all([
      fetch('/api/admin/collections').then(r => r.json()).catch(() => ({ collections: [] })),
      supabase.from('products').select('id, name, price, product_images(url)').eq('available', true).order('name'),
    ]);
    setCollections(colRes.collections || []);
    setProducts((prodRes.data as Product[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    getSession().then(s => {
      if (!s) { router.push('/admin/login'); return; }
      fetchData();
    });
  }, [router, fetchData]);

  const createCollection = async () => {
    if (!newTitle.trim() || creating) return;
    setCreating(true);
    setCreateError('');
    const res = await fetch('/api/admin/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: newTitle.trim(), launch_at: fromLocalInput(newLaunch) }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      setCreateError(`Create failed: ${error}`);
    } else {
      const { collection } = await res.json();
      setCollections(prev => [collection, ...prev]);
      setNewTitle('');
      setNewLaunch('');
    }
    setCreating(false);
  };

  const toggleExpand = (c: Collection) => {
    if (expanded === c.id) {
      setExpanded(null);
      return;
    }
    setExpanded(c.id);
    setEditTitle(c.title);
    setEditLaunch(toLocalInput(c.launch_at));
    setEditIds(c.productIds);
    setSearch('');
    setSaveMsg('');
    setErrorMsg('');
  };

  const saveCollection = async (id: string) => {
    setErrorMsg('');
    const launch_at = fromLocalInput(editLaunch);
    const res = await fetch('/api/admin/collections', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, title: editTitle.trim(), launch_at, productIds: editIds }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      setErrorMsg(`Save failed: ${error}`);
      return;
    }
    setCollections(prev => prev.map(c => c.id === id
      ? { ...c, title: editTitle.trim() || c.title, launch_at, productIds: editIds }
      : c));
    setSaveMsg('Saved!');
    setTimeout(() => setSaveMsg(''), 2000);
  };

  const toggleActive = async (c: Collection) => {
    const res = await fetch('/api/admin/collections', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: c.id, active: !c.active }),
    });
    if (res.ok) {
      setCollections(prev => prev.map(x => x.id === c.id ? { ...x, active: !c.active } : x));
    } else {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Could not update the collection: ${error}`, 'error');
    }
  };

  const deleteCollection = async (id: string) => {
    if (!confirm('Delete this collection? This cannot be undone.')) return;
    const res = await fetch('/api/admin/collections', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (res.ok) {
      setCollections(prev => prev.filter(c => c.id !== id));
      if (expanded === id) setExpanded(null);
    } else {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Could not delete the collection: ${error}`, 'error');
    }
  };

  // Publishes the collection to the homepage's existing "New Collection" section.
  const featureOnHomepage = async (c: Collection) => {
    const ids = expanded === c.id ? editIds : c.productIds;
    const title = expanded === c.id ? editTitle.trim() || c.title : c.title;
    const [r1, r2] = await Promise.all([
      fetch('/api/admin/site-settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'new_collection_title', value: title }) }),
      fetch('/api/admin/site-settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'new_collection_product_ids', value: JSON.stringify(ids) }) }),
    ]);
    if (!r1.ok || !r2.ok) {
      setErrorMsg('Failed to feature on homepage. Please try again.');
      setTimeout(() => setErrorMsg(''), 3000);
      return;
    }
    setFeaturedMsg(c.id);
    setTimeout(() => setFeaturedMsg(null), 2500);
  };

  const toggleProduct = (productId: number) => {
    setEditIds(prev => prev.includes(productId) ? prev.filter(id => id !== productId) : [...prev, productId]);
  };

  const moveProduct = (index: number, direction: -1 | 1) => {
    setEditIds(prev => {
      const next = [...prev];
      const swapIdx = index + direction;
      if (swapIdx < 0 || swapIdx >= next.length) return prev;
      [next[index], next[swapIdx]] = [next[swapIdx], next[index]];
      return next;
    });
  };

  const selectedProducts = editIds.map(id => products.find(p => p.id === id)).filter((p): p is Product => p !== undefined);

  return (
    <div className="adm-page">
      <PageHeader title="Collections" subtitle="Named groups of products." />

      <Notice>
        Collections are not shown on the site yet. Making one active or giving it a launch date changes nothing
        for customers. The one thing that does reach the site is &quot;Feature on homepage&quot;, which copies a
        collection&apos;s title and products into the homepage&apos;s first product section.
      </Notice>

      <section className="adm-card adm-card--pad adm-section" aria-labelledby="new-collection">
        <h2 id="new-collection" className="adm-section-title">New collection</h2>
        {createError && <p role="alert" className="adm-bad" style={{ marginBottom: '0.75rem' }}>{createError}</p>}
        <div style={{ display: 'flex', gap: '0.75rem 1rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <label className="adm-label" htmlFor="col-new-title">Title</label>
            <input id="col-new-title" className="adm-input" value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="e.g. Harmattan Drop" />
          </div>
          <div style={{ flex: '0 1 240px', minWidth: 0 }}>
            <label className="adm-label" htmlFor="col-new-launch">Launch date (optional)</label>
            <input id="col-new-launch" type="datetime-local" className="adm-input" value={newLaunch} onChange={e => setNewLaunch(e.target.value)} />
          </div>
          <button type="button" className="adm-btn adm-btn--primary" onClick={createCollection} disabled={creating || !newTitle.trim()}>
            {creating ? 'Creating…' : 'Create'}
          </button>
        </div>
      </section>

      {loading ? (
        <div className="adm-table-wrap"><SkeletonRows rows={3} /></div>
      ) : collections.length === 0 ? (
        <div className="adm-table-wrap"><EmptyState title="No collections yet">Create your first collection above.</EmptyState></div>
      ) : (
        collections.map(c => {
          const isOpen = expanded === c.id;
          const count = isOpen ? editIds.length : c.productIds.length;
          const launchFuture = c.launch_at && new Date(c.launch_at).getTime() > now;
          return (
            <section key={c.id} className="adm-card" style={{ marginBottom: '1rem' }} aria-label={c.title}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem 1rem', padding: '1rem 1.25rem', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem 0.75rem', flexWrap: 'wrap' }}>
                    <h2 className="adm-section-title adm-wrap" style={{ marginBottom: 0 }}>{c.title}</h2>
                    <span className="adm-pill" data-tone={c.active ? 'good' : 'waiting'}>{c.active ? 'Active' : 'Inactive'}</span>
                    {featuredMsg === c.id && <span role="status" className="adm-good">Now on the homepage</span>}
                  </div>
                  <p className="adm-help">
                    {count} product{count !== 1 ? 's' : ''}
                    {launchFuture && c.launch_at ? ` · Launches ${formatLaunch(c.launch_at)}` : ''}
                  </p>
                </div>
                <div className="adm-row-actions">
                  <button type="button" className="adm-btn adm-btn--accent" onClick={() => featureOnHomepage(c)}>Feature on homepage</button>
                  <button type="button" className="adm-btn adm-btn--secondary" onClick={() => toggleActive(c)}>{c.active ? 'Deactivate' : 'Activate'}</button>
                  <button type="button" className="adm-btn adm-btn--secondary" aria-expanded={isOpen} onClick={() => toggleExpand(c)}>{isOpen ? 'Close' : 'Edit'}</button>
                </div>
              </div>

              {isOpen && (
                <div style={{ borderTop: '1px solid var(--adm-line)', padding: '1.25rem' }}>
                  {errorMsg && <p role="alert" className="adm-bad" style={{ marginBottom: '0.75rem' }}>{errorMsg}</p>}
                  <div className="adm-form-grid" style={{ marginBottom: '1.25rem' }}>
                    <div>
                      <label className="adm-label" htmlFor={`col-title-${c.id}`}>Title</label>
                      <input id={`col-title-${c.id}`} className="adm-input" value={editTitle} onChange={e => setEditTitle(e.target.value)} />
                    </div>
                    <div>
                      <label className="adm-label" htmlFor={`col-launch-${c.id}`}>Launch date</label>
                      <input id={`col-launch-${c.id}`} type="datetime-local" className="adm-input" value={editLaunch} onChange={e => setEditLaunch(e.target.value)} />
                    </div>
                  </div>

                  <OrderedProducts label="In this collection, in order" products={selectedProducts} onMove={moveProduct} onRemove={toggleProduct} />

                  <p className="adm-label">Choose products</p>
                  <ProductPickGrid
                    products={products}
                    isSelected={pid => editIds.includes(pid)}
                    onToggle={toggleProduct}
                    search={search}
                    onSearch={setSearch}
                    searchLabel={`Search products to add to ${c.title}`}
                  />

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginTop: '1.25rem' }}>
                    <button type="button" className="adm-btn adm-btn--danger" onClick={() => deleteCollection(c.id)}>Delete collection</button>
                    <div className="adm-row-actions">
                      {saveMsg && <span role="status" className="adm-good">Saved</span>}
                      <button type="button" className="adm-btn adm-btn--primary" onClick={() => saveCollection(c.id)}>Save</button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
