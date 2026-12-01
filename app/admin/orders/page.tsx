'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { getSession } from '../../../lib/supabase-admin';
import { formatAdminPrice } from '../../../lib/adminCurrency';
import { toast } from '../../../components/Toast';

type Order = {
  id: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  shipping_address: { address: string; apartment?: string | null; city: string; postcode: string; country: string };
  items: { id: number; name: string; size: string; colour?: string | null; quantity: number; price: string | number }[];
  subtotal: number;
  shipping_cost: number;
  tax_usd?: number | null;
  discount_code?: string | null;
  discount_usd?: number | null;
  total: number;
  // Square and Paystack orders record payment_provider + payment_id; the older
  // Stripe path recorded payment_method + payment_intent_id.
  payment_provider?: string | null;
  payment_id?: string | null;
  payment_method?: string | null;
  payment_intent_id?: string | null;
  status: string;
  notes: string;
  tracking_number?: string;
  tracking_url?: string;
  created_at: string;
};

const STATUSES = ['pending', 'paid', 'shipped', 'delivered', 'cancelled'];
const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  paid: 'New Order',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};
const STATUS_COLORS: Record<string, { bg: string; color: string }> = {
  pending: { bg: '#FFF8E1', color: '#F57F17' },
  paid: { bg: '#FFF3E0', color: '#E65100' },
  shipped: { bg: '#F3E5F5', color: '#6A1B9A' },
  delivered: { bg: '#E8F5E9', color: '#2E7D32' },
  cancelled: { bg: '#FFEBEE', color: '#C62828' },
};

type DateRange = 'all' | '7d' | '30d';

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [dateRange, setDateRange] = useState<DateRange>('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [perPage, setPerPage] = useState(25);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState('shipped');
  const [trackingValues, setTrackingValues] = useState<Record<string, { number: string; url: string }>>({});
  const [unsavedNotes, setUnsavedNotes] = useState<Set<string>>(new Set());
  const [statusCounts, setStatusCounts] = useState<Record<string, number> | null>(null);
  const [loadError, setLoadError] = useState('');
  // Shipping-email failures stay on screen until dismissed (a toast is gone
  // in five seconds, and the customer still needs to be told).
  const [emailNotice, setEmailNotice] = useState('');

  useEffect(() => {
    getSession().then(s => {
      if (!s) router.push('/admin/login');
    });
  }, []);

  // Server-side pagination + search + status filter
  useEffect(() => {
    fetchOrders(page, activeSearch, filterStatus);
  }, [page, activeSearch, filterStatus]);

  const fetchOrders = async (p: number, q: string, status: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(p) });
      if (q) params.set('q', q);
      if (status && status !== 'all') params.set('status', status);
      const res = await fetch(`/api/admin/orders?${params}`);
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: '' }));
        throw new Error(error || `the server answered ${res.status}`);
      }
      const { orders: data, total: t, perPage: pp, statusCounts: counts } = await res.json();
      setOrders(data || []);
      setTotal(t || 0);
      if (pp) setPerPage(pp);
      setStatusCounts(counts || null);
      setLoadError('');
    } catch (err) {
      setOrders([]);
      setTotal(0);
      setLoadError(`Could not load orders: ${err instanceof Error ? err.message : 'please try again'}.`);
    }
    setLoading(false);
  };

  const submitSearch = () => {
    setPage(1);
    setActiveSearch(searchQuery.trim());
  };

  const toggleSelect = (id: string) => {
    setSelected(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  // Sends the "your order has shipped" email for one order. The server takes
  // the recipient and items from the order itself. Returns an error message,
  // or null when the email went out.
  const sendShippingEmail = async (orderId: string, tracking?: { number?: string; url?: string }): Promise<string | null> => {
    try {
      const res = await fetch('/api/email/shipping-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, trackingNumber: tracking?.number, trackingUrl: tracking?.url }),
      });
      if (res.ok) return null;
      const { error } = await res.json().catch(() => ({ error: '' }));
      return error || `the server answered ${res.status}`;
    } catch {
      return 'could not reach the server';
    }
  };

  const adjustCounts = (from: string, to: string) => {
    if (from === to) return;
    setStatusCounts(prev => prev && {
      ...prev,
      [from]: Math.max(0, (prev[from] ?? 0) - 1),
      [to]: (prev[to] ?? 0) + 1,
    });
  };

  const applyBulkStatus = async () => {
    if (selected.length === 0) return;
    const count = `${selected.length} order${selected.length !== 1 ? 's' : ''}`;
    const emailNote = bulkStatus === 'shipped'
      ? '\n\nEach customer whose order is not already shipped will be emailed a shipping notification.'
      : '';
    if (!window.confirm(`Set ${count} to "${STATUS_LABELS[bulkStatus]}"?${emailNote}`)) return;
    const res = await fetch('/api/admin/orders', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selected, status: bulkStatus }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const { error } = res ? await res.json().catch(() => ({ error: 'Unknown error' })) : { error: 'could not reach the server' };
      toast(`Bulk update failed: ${error}`, 'error');
      return;
    }
    const { changed } = await res.json().catch(() => ({ changed: undefined }));
    // Orders that really moved to the new status (falls back to what this
    // page knew if the server didn't say).
    const changedIds: string[] = Array.isArray(changed)
      ? changed
      : orders.filter(o => selected.includes(o.id) && o.status !== bulkStatus).map(o => o.id);

    for (const o of orders) {
      if (changedIds.includes(o.id)) adjustCounts(o.status, bulkStatus);
    }
    setOrders(prev => prev.map(o => selected.includes(o.id) ? { ...o, status: bulkStatus } : o));
    setSelected([]);

    if (bulkStatus === 'shipped' && changedIds.length > 0) {
      const failures: string[] = [];
      for (const orderId of changedIds) {
        const tv = trackingValues[orderId];
        const err = await sendShippingEmail(orderId, tv);
        if (err) failures.push(`#${orderId.slice(0, 8).toUpperCase()} (${err})`);
      }
      const sent = changedIds.length - failures.length;
      if (failures.length > 0) {
        setEmailNotice(`Marked as shipped, but ${failures.length} shipping email${failures.length !== 1 ? 's' : ''} did NOT send: ${failures.join(', ')}. Please contact ${failures.length !== 1 ? 'those customers' : 'that customer'} directly.`);
      }
      if (sent > 0) toast(`${sent} shipping email${sent !== 1 ? 's' : ''} sent.`, 'success');
    }
  };

  const patchOrder = async (orderId: string, updates: Record<string, string>) => {
    const res = await fetch('/api/admin/orders', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: orderId, ...updates }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const { error } = res ? await res.json().catch(() => ({ error: 'Unknown error' })) : { error: 'could not reach the server' };
      toast(`Failed to save: ${error}`, 'error');
      return false;
    }
    return true;
  };

  const updateStatus = async (orderId: string, status: string) => {
    const order = orders.find(o => o.id === orderId);
    if (!order || order.status === status) return;
    const ok = await patchOrder(orderId, { status });
    if (!ok) return;
    adjustCounts(order.status, status);
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status } : o));

    if (status === 'shipped') {
      // Use trackingValues (live typed values) if available; the server falls
      // back to the saved tracking details otherwise.
      const err = await sendShippingEmail(orderId, trackingValues[orderId]);
      if (err) {
        setEmailNotice(`Order #${orderId.slice(0, 8).toUpperCase()} is marked as shipped, but the shipping email to ${order.customer_email} did NOT send (${err}). Please contact the customer directly.`);
      } else {
        toast(`Shipping email sent to ${order.customer_email}.`, 'success');
      }
    }
  };

  const clearUnsaved = (orderId: string) =>
    setUnsavedNotes(prev => { const next = new Set(prev); next.delete(orderId); return next; });

  const saveNotes = async (orderId: string, notes: string) => {
    const order = orders.find(o => o.id === orderId);
    // Nothing changed (e.g. the box was only clicked into) — don't write.
    if (order && (order.notes || '') === notes) { clearUnsaved(orderId); return; }
    const ok = await patchOrder(orderId, { notes });
    if (!ok) return;
    // Keep the loaded order in step, otherwise collapsing and reopening it
    // shows the old text again.
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, notes } : o));
    clearUnsaved(orderId);
  };

  const saveTracking = async (orderId: string, tracking_number: string, tracking_url: string) => {
    const order = orders.find(o => o.id === orderId);
    if (order && (order.tracking_number || '') === tracking_number && (order.tracking_url || '') === tracking_url) return;
    const ok = await patchOrder(orderId, { tracking_number, tracking_url });
    if (!ok) return;
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, tracking_number, tracking_url } : o));
  };

  // Search + status run server-side; the date range narrows the loaded page.
  const now = new Date();
  const filtered = orders.filter(o => {
    if (dateRange !== 'all') {
      const days = dateRange === '7d' ? 7 : 30;
      const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      if (new Date(o.created_at) < cutoff) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(total / perPage));

  return (
    <div>
      <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '3rem 2rem' }}>

        {/* Stats */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1rem', marginBottom: '2.5rem' }}>
          {[
            // Whole-shop counts from the server; the page only holds 25 orders.
            { label: 'Total Orders', value: statusCounts ? Object.values(statusCounts).reduce((a, b) => a + b, 0) : total },
            { label: 'New Orders', value: statusCounts?.paid ?? orders.filter(o => o.status === 'paid').length },
            { label: 'Shipped', value: statusCounts?.shipped ?? orders.filter(o => o.status === 'shipped').length },
            { label: 'Delivered', value: statusCounts?.delivered ?? orders.filter(o => o.status === 'delivered').length },
            { label: 'Cancelled', value: statusCounts?.cancelled ?? orders.filter(o => o.status === 'cancelled').length },
          ].map(({ label, value }) => (
            <div key={label} style={{ backgroundColor: '#FFFFFF', padding: '1.2rem 1.5rem', border: '1px solid #E8DDD3' }}>
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.68rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: '#9A8F87', marginBottom: '0.4rem' }}>{label}</p>
              <p style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.8rem', fontWeight: 500, color: '#2C2C2C' }}>{value}</p>
            </div>
          ))}
        </div>

        {/* Search & date filters */}
        <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: '1 1 260px', display: 'flex', gap: '0.4rem' }}>
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') submitSearch(); }}
              placeholder="Search name, email, or order #..."
              style={{ flex: 1, padding: '0.5rem 0.85rem', border: '1px solid #E8DDD3', fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', color: '#2C2C2C', outline: 'none' }}
            />
            <button onClick={submitSearch} style={{
              padding: '0.5rem 1rem', backgroundColor: '#2C2C2C', color: '#FAF7F4', border: 'none',
              fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.1em', textTransform: 'uppercase', cursor: 'pointer',
            }}>
              Search
            </button>
            {activeSearch && (
              <button onClick={() => { setSearchQuery(''); setActiveSearch(''); setPage(1); }} style={{
                padding: '0.5rem 0.8rem', backgroundColor: 'transparent', color: '#9A8F87',
                border: '1px solid #E8DDD3', fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', cursor: 'pointer',
              }}>
                Clear
              </button>
            )}
          </div>
          <a href="/api/admin/orders/export" style={{
            padding: '0.5rem 1rem', border: '1px solid #E8DDD3', color: '#2C2C2C', textDecoration: 'none',
            fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.1em', textTransform: 'uppercase', backgroundColor: '#FFFFFF',
          }}>
            Export CSV
          </a>
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            {(['all', '7d', '30d'] as DateRange[]).map(r => (
              <button key={r} onClick={() => setDateRange(r)} style={{
                padding: '0.4rem 0.85rem', border: '1px solid', cursor: 'pointer',
                fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.08em', textTransform: 'uppercase',
                borderColor: dateRange === r ? '#2C2C2C' : '#E8DDD3',
                backgroundColor: dateRange === r ? '#2C2C2C' : '#FFFFFF',
                color: dateRange === r ? '#FAF7F4' : '#2C2C2C',
              }}>
                {r === 'all' ? 'All time' : r === '7d' ? 'Last 7 days' : 'Last 30 days'}
              </button>
            ))}
          </div>
        </div>

        {/* Status filter */}
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
          {['all', ...STATUSES].map(s => (
            <button key={s} onClick={() => { setFilterStatus(s); setPage(1); setSelected([]); }} style={{
              padding: '0.4rem 1rem', border: '1px solid', cursor: 'pointer',
              fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.1em', textTransform: 'uppercase',
              borderColor: filterStatus === s ? '#2C2C2C' : '#E8DDD3',
              backgroundColor: filterStatus === s ? '#2C2C2C' : '#FFFFFF',
              color: filterStatus === s ? '#FAF7F4' : '#2C2C2C',
            }}>
              {s === 'all' ? 'All' : STATUS_LABELS[s]}
            </button>
          ))}
        </div>

        {/* Bulk actions */}
        {selected.length > 0 && (
          <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 100, backgroundColor: '#2C2C2C', padding: '0.75rem 1.5rem', display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#FAF7F4' }}>
              {selected.length} selected
            </span>
            <select value={bulkStatus} onChange={e => setBulkStatus(e.target.value)} style={{
              padding: '0.35rem 0.7rem', border: '1px solid #9A8F87', backgroundColor: '#2C2C2C', color: '#FAF7F4',
              fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', outline: 'none', cursor: 'pointer',
            }}>
              {STATUSES.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
            </select>
            <button onClick={applyBulkStatus} style={{
              padding: '0.35rem 1rem', backgroundColor: '#C9A882', color: '#2C2C2C', border: 'none',
              fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.1em', textTransform: 'uppercase', cursor: 'pointer',
            }}>
              Apply
            </button>
            <button onClick={() => setSelected([])} style={{
              fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', color: '#9A8F87',
              background: 'none', border: 'none', cursor: 'pointer', marginLeft: 'auto',
            }}>
              Clear
            </button>
          </div>
        )}

        {emailNotice && (
          <div style={{ backgroundColor: '#FFF8F7', border: '1px solid #F5C6C2', padding: '1rem 1.5rem', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
            <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#C0392B', lineHeight: 1.6 }}>{emailNotice}</p>
            <button onClick={() => setEmailNotice('')} style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', color: '#9A8F87', background: 'none', border: 'none', cursor: 'pointer', whiteSpace: 'nowrap' }}>
              Dismiss
            </button>
          </div>
        )}

        {/* Orders list */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {loading ? (
            <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#9A8F87', textAlign: 'center', padding: '4rem' }}>Loading orders...</p>
          ) : loadError ? (
            <div style={{ backgroundColor: '#FFF8F7', border: '1px solid #F5C6C2', padding: '2rem', textAlign: 'center' }}>
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', color: '#C0392B', marginBottom: '1rem' }}>{loadError}</p>
              <button onClick={() => fetchOrders(page, activeSearch, filterStatus)} style={{
                padding: '0.5rem 1.2rem', backgroundColor: '#2C2C2C', color: '#FAF7F4', border: 'none',
                fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.1em', textTransform: 'uppercase', cursor: 'pointer',
              }}>
                Try again
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E8DDD3', padding: '4rem', textAlign: 'center' }}>
              <p style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.2rem', color: '#2C2C2C', marginBottom: '0.5rem' }}>No orders yet</p>
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#9A8F87' }}>Orders will appear here when customers check out.</p>
            </div>
          ) : filtered.map(order => (
            <div key={order.id} style={{ backgroundColor: '#FFFFFF', border: '1px solid #E8DDD3' }}>
              {/* Order header */}
              <div style={{ padding: '1.2rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', cursor: 'pointer' }}
                onClick={() => setExpanded(expanded === order.id ? null : order.id)}>
                <div style={{ display: 'flex', gap: '2rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="checkbox"
                    checked={selected.includes(order.id)}
                    onChange={() => toggleSelect(order.id)}
                    onClick={e => e.stopPropagation()}
                  />
                  <div>
                    <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', fontWeight: 500, color: '#2C2C2C' }}>{order.customer_name}</p>
                    <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', color: '#9A8F87' }}>{order.customer_email}</p>
                  </div>
                  <div>
                    <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', color: '#C9A882', letterSpacing: '0.06em' }}>#{order.id.slice(0, 8).toUpperCase()}</p>
                    <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', color: '#9A8F87' }}>
                      {new Date(order.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </p>
                  </div>
                  <div>
                    <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', color: '#2C2C2C' }}>{formatAdminPrice(order.total)}</p>
                    <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', color: '#9A8F87' }}>{order.items?.length} item{order.items?.length !== 1 ? 's' : ''}</p>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                  <select
                    value={order.status}
                    onChange={e => { e.stopPropagation(); updateStatus(order.id, e.target.value); }}
                    onClick={e => e.stopPropagation()}
                    style={{
                      padding: '0.4rem 0.8rem', border: '1px solid #E8DDD3', cursor: 'pointer',
                      fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', outline: 'none',
                      backgroundColor: STATUS_COLORS[order.status]?.bg || '#F5F5F5',
                      color: STATUS_COLORS[order.status]?.color || '#2C2C2C',
                    }}>
                    {STATUSES.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                  </select>
                  <span style={{ color: '#9A8F87', fontSize: '0.8rem' }}>{expanded === order.id ? '▲' : '▼'}</span>
                </div>
              </div>

              {/* Expanded details */}
              {expanded === order.id && (
                <div style={{ borderTop: '1px solid #E8DDD3', padding: '1.5rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <p style={detailLabel}>Items Ordered</p>
                      <a href={`/admin/orders/${order.id}/packing-slip`} target="_blank" rel="noopener noreferrer" style={{
                        fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.08em',
                        textTransform: 'uppercase', color: '#C9A882', textDecoration: 'none',
                        borderBottom: '1px solid #C9A882',
                      }}>
                        Packing Slip
                      </a>
                    </div>
                    {order.items?.map((item, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.5rem 0', borderBottom: '1px solid #F5F5F5' }}>
                        <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#2C2C2C' }}>{item.name} — {item.colour ? `${item.colour}, ` : ''}Size {item.size} × {item.quantity}</span>
                        <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#9A8F87' }}>
                          {typeof item.price === 'number' ? formatAdminPrice(item.price) : item.price}
                        </span>
                      </div>
                    ))}
                    <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#9A8F87' }}>Subtotal</span>
                        <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#2C2C2C' }}>{formatAdminPrice(order.subtotal)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#9A8F87' }}>Shipping</span>
                        <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#2C2C2C' }}>{order.shipping_cost === 0 ? 'Free' : formatAdminPrice(order.shipping_cost)}</span>
                      </div>
                      {Number(order.discount_usd) > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#9A8F87' }}>Discount{order.discount_code ? ` (${order.discount_code})` : ''}</span>
                          <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#2C2C2C' }}>−{formatAdminPrice(Number(order.discount_usd))}</span>
                        </div>
                      )}
                      {Number(order.tax_usd) > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#9A8F87' }}>Tax</span>
                          <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#2C2C2C' }}>{formatAdminPrice(Number(order.tax_usd))}</span>
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #E8DDD3', paddingTop: '0.3rem' }}>
                        <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 500, color: '#2C2C2C' }}>Total</span>
                        <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 500, color: '#2C2C2C' }}>{formatAdminPrice(order.total)}</span>
                      </div>
                    </div>

                    <p style={{ ...detailLabel, marginTop: '1.5rem' }}>Payment</p>
                    {(() => {
                      const provider = order.payment_provider || order.payment_method;
                      const reference = order.payment_id || order.payment_intent_id;
                      return (
                        <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', fontWeight: 300, color: '#2C2C2C', lineHeight: 1.8, wordBreak: 'break-all' }}>
                          Paid with: <span style={{ textTransform: 'capitalize' }}>{provider || 'not recorded'}</span><br />
                          Reference: {reference || 'not recorded'}
                        </p>
                      );
                    })()}
                  </div>

                  <div>
                    <p style={detailLabel}>Shipping Address</p>
                    <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#2C2C2C', lineHeight: 1.8 }}>
                      {order.shipping_address?.address}<br />
                      {order.shipping_address?.apartment?.trim() && (<>{order.shipping_address.apartment}<br /></>)}
                      {order.shipping_address?.city}, {order.shipping_address?.postcode}<br />
                      {order.shipping_address?.country}
                    </p>
                    <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', color: '#9A8F87', marginTop: '0.5rem' }}>
                      Phone: {order.customer_phone?.trim() || 'not provided'}
                    </p>

                    {/* Tracking */}
                    <p style={{ ...detailLabel, marginTop: '1.5rem' }}>Tracking</p>
                    <input
                      key={`tn-${order.id}`}
                      defaultValue={order.tracking_number || ''}
                      onChange={e => setTrackingValues(prev => ({
                        ...prev,
                        [order.id]: { number: e.target.value, url: prev[order.id]?.url ?? order.tracking_url ?? '' },
                      }))}
                      onBlur={e => saveTracking(order.id, e.target.value, trackingValues[order.id]?.url ?? order.tracking_url ?? '')}
                      placeholder="Tracking number..."
                      style={{ width: '100%', padding: '0.6rem 0.75rem', border: '1px solid #E8DDD3', fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', color: '#2C2C2C', outline: 'none', marginBottom: '0.5rem', boxSizing: 'border-box' }}
                    />
                    <input
                      key={`tu-${order.id}`}
                      defaultValue={order.tracking_url || ''}
                      onChange={e => setTrackingValues(prev => ({
                        ...prev,
                        [order.id]: { number: prev[order.id]?.number ?? order.tracking_number ?? '', url: e.target.value },
                      }))}
                      onBlur={e => saveTracking(order.id, trackingValues[order.id]?.number ?? order.tracking_number ?? '', e.target.value)}
                      placeholder="Tracking URL (e.g. https://dhl.com/track/...)"
                      style={{ width: '100%', padding: '0.6rem 0.75rem', border: '1px solid #E8DDD3', fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', color: '#2C2C2C', outline: 'none', marginBottom: '1rem', boxSizing: 'border-box' }}
                    />
                    <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.7rem', color: '#9A8F87', marginBottom: '1.5rem' }}>
                      Tracking info is included in the shipping email when you mark the order as Shipped.
                    </p>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                      <p style={{ ...detailLabel, marginBottom: 0 }}>Internal Notes</p>
                      {unsavedNotes.has(order.id) && (
                        <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.68rem', color: '#E65100' }}>• unsaved</span>
                      )}
                    </div>
                    <textarea
                      defaultValue={order.notes || ''}
                      onChange={() => setUnsavedNotes(prev => new Set(prev).add(order.id))}
                      onBlur={e => saveNotes(order.id, e.target.value)}
                      placeholder="Add notes about this order..."
                      style={{ width: '100%', padding: '0.75rem', border: '1px solid #E8DDD3', fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', fontWeight: 300, color: '#2C2C2C', outline: 'none', resize: 'vertical', minHeight: '80px', backgroundColor: '#FAFAFA' }}
                    />
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '1rem', marginTop: '2rem' }}>
            <button
              onClick={() => { setPage(p => Math.max(1, p - 1)); setSelected([]); }}
              disabled={page <= 1}
              style={{
                padding: '0.5rem 1.2rem', border: '1px solid #E8DDD3', backgroundColor: '#FFFFFF',
                fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.1em', textTransform: 'uppercase',
                color: page <= 1 ? '#D4C4B5' : '#2C2C2C', cursor: page <= 1 ? 'default' : 'pointer',
              }}>
              ← Prev
            </button>
            <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', color: '#9A8F87' }}>
              Page {page} of {totalPages} · {total} orders
            </span>
            <button
              onClick={() => { setPage(p => Math.min(totalPages, p + 1)); setSelected([]); }}
              disabled={page >= totalPages}
              style={{
                padding: '0.5rem 1.2rem', border: '1px solid #E8DDD3', backgroundColor: '#FFFFFF',
                fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.1em', textTransform: 'uppercase',
                color: page >= totalPages ? '#D4C4B5' : '#2C2C2C', cursor: page >= totalPages ? 'default' : 'pointer',
              }}>
              Next →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const detailLabel: React.CSSProperties = {
  fontFamily: "'Jost', sans-serif", fontSize: '0.68rem',
  letterSpacing: '0.14em', textTransform: 'uppercase',
  color: '#C9A882', marginBottom: '0.75rem',
};
