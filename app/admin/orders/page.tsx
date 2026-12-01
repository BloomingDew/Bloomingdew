'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getSession } from '../../../lib/supabase-admin';
import { formatAdminPrice } from '../../../lib/adminCurrency';
import { toast } from '../../../components/Toast';
import { useAdminCounts } from '../../../components/admin/AdminShell';
import { PageHeader, EmptyState, Notice, SkeletonRows } from '../../../components/admin/ui';
import StatusPill, { ORDER_STATUSES, ORDER_STATUS_LABELS } from '../../../components/admin/StatusPill';
import SlideOver from '../../../components/admin/SlideOver';
import Dialog from '../../../components/admin/Dialog';
import Icon from '../../../components/admin/icons';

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
  // What the customer's card or bank was actually charged, when the payment
  // was taken in another currency (Paystack charges in Naira).
  charged_amount?: number | null;
  charged_currency?: string | null;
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

type DateRange = 'all' | '7d' | '30d';
const DATE_LABELS: Record<DateRange, string> = { all: 'All time', '7d': 'Last 7 days', '30d': 'Last 30 days' };

// To ship first: it is the one that needs doing.
const FILTERS = ['all', 'paid', 'shipped', 'delivered', 'cancelled', 'pending'] as const;

const ref = (id: string) => `#${id.slice(0, 8).toUpperCase()}`;
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const num = (n: number) => n.toLocaleString('en-US');
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const longDate = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function formatCharged(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(amount);
  } catch {
    return `${amount.toLocaleString('en-US')} ${currency.toUpperCase()}`;
  }
}

export default function OrdersPage() {
  // useSearchParams (the ?status= deep link) needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="adm-page"><PageHeader title="Orders" /></div>}>
      <OrdersScreen />
    </Suspense>
  );
}

function OrdersScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refresh: refreshCounts } = useAdminCounts();

  // The status filter lives in the address (?status=paid), so Today can link
  // straight to "To ship" and a reload keeps the filter.
  const statusParam = searchParams.get('status') || '';
  const filterStatus = (ORDER_STATUSES as readonly string[]).includes(statusParam) ? statusParam : 'all';

  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [dateRange, setDateRange] = useState<DateRange>('all');
  // The page number belongs to one status filter; a different filter starts at 1.
  const [pageFor, setPageFor] = useState({ status: filterStatus, page: 1 });
  const page = pageFor.status === filterStatus ? pageFor.page : 1;
  const setPage = (p: number) => setPageFor({ status: filterStatus, page: p });
  const [total, setTotal] = useState(0);
  const [perPage, setPerPage] = useState(25);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState('shipped');
  const [trackingValues, setTrackingValues] = useState<Record<string, { number: string; url: string }>>({});
  const [unsavedNotes, setUnsavedNotes] = useState<Set<string>>(new Set());
  const [savedNotesFor, setSavedNotesFor] = useState<string | null>(null);
  const [statusCounts, setStatusCounts] = useState<Record<string, number> | null>(null);
  const [loadError, setLoadError] = useState('');
  // Shipping-email failures stay on screen until dismissed (a toast is gone
  // in five seconds, and the customer still needs to be told).
  const [emailNotice, setEmailNotice] = useState('');
  // Detail panel. The id is kept after closing so the panel still has its
  // content while it slides away.
  const [panelId, setPanelId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelInstant, setPanelInstant] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  // Marking an order shipped can email the customer, so it always asks first.
  // Holds the order ids waiting for that answer.
  const [shipAsk, setShipAsk] = useState<{ ids: string[]; bulk: boolean } | null>(null);

  useEffect(() => {
    getSession().then(s => {
      if (!s) router.push('/admin/login');
    });
  }, [router]);

  const fetchOrders = useCallback(async (p: number, q: string, status: string) => {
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
    setLoadedOnce(true);
  }, []);

  // Server-side pagination + search + status filter
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag for a fetch keyed on these filters
    fetchOrders(page, activeSearch, filterStatus);
  }, [page, activeSearch, filterStatus, fetchOrders]);

  const setFilter = (status: string) => {
    setSelected([]);
    router.replace(status === 'all' ? '/admin/orders' : `/admin/orders?status=${status}`, { scroll: false });
  };

  const submitSearch = () => {
    setPage(1);
    setActiveSearch(searchQuery.trim());
  };

  const clearSearch = () => {
    setSearchQuery('');
    setActiveSearch('');
    setPage(1);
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

  // Bulk "Apply". Shipped goes through the ask-first dialog instead of the
  // plain confirmation, because it can email every customer selected.
  const startBulkStatus = () => {
    if (selected.length === 0) return;
    if (bulkStatus === 'shipped') { setShipAsk({ ids: selected, bulk: true }); return; }
    const count = `${selected.length} order${selected.length !== 1 ? 's' : ''}`;
    if (!window.confirm(`Set ${count} to "${ORDER_STATUS_LABELS[bulkStatus]}"?`)) return;
    applyBulkStatus(false);
  };

  const applyBulkStatus = async (sendEmails: boolean) => {
    if (selected.length === 0) return;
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
    // Keep the "to ship" badge in the menu in step.
    refreshCounts();

    if (bulkStatus === 'shipped' && changedIds.length > 0 && !sendEmails) {
      toast(`${changedIds.length} order${changedIds.length !== 1 ? 's' : ''} marked as shipped. No emails were sent.`, 'success');
    }
    if (bulkStatus === 'shipped' && changedIds.length > 0 && sendEmails) {
      const failures: string[] = [];
      for (const orderId of changedIds) {
        const tv = trackingValues[orderId];
        const err = await sendShippingEmail(orderId, tv);
        if (err) failures.push(`${ref(orderId)} (${err})`);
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

  // Every status control in the panel comes through here.
  const requestStatus = (orderId: string, status: string) => {
    const order = orders.find(o => o.id === orderId);
    if (!order || order.status === status || statusBusy) return;
    if (status === 'shipped') { setShipAsk({ ids: [orderId], bulk: false }); return; }
    updateStatus(orderId, status, false);
  };

  const updateStatus = async (orderId: string, status: string, sendEmail: boolean) => {
    const order = orders.find(o => o.id === orderId);
    if (!order || order.status === status || statusBusy) return;
    setStatusBusy(true);
    const ok = await patchOrder(orderId, { status });
    if (!ok) { setStatusBusy(false); return; }
    adjustCounts(order.status, status);
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status } : o));
    refreshCounts();

    if (status === 'shipped' && !sendEmail) {
      toast(`Order ${ref(orderId)} marked as shipped. No email was sent.`, 'success');
    }
    if (status === 'shipped' && sendEmail) {
      // Use trackingValues (live typed values) if available; the server falls
      // back to the saved tracking details otherwise.
      const err = await sendShippingEmail(orderId, trackingValues[orderId]);
      if (err) {
        setEmailNotice(`Order ${ref(orderId)} is marked as shipped, but the shipping email to ${order.customer_email} did NOT send (${err}). Please contact the customer directly.`);
      } else {
        toast(`Shipping email sent to ${order.customer_email}.`, 'success');
      }
    }
    setStatusBusy(false);
  };

  const clearUnsaved = (orderId: string) =>
    setUnsavedNotes(prev => { const next = new Set(prev); next.delete(orderId); return next; });

  const saveNotes = async (orderId: string, notes: string) => {
    const order = orders.find(o => o.id === orderId);
    // Nothing changed (e.g. the box was only clicked into) — don't write.
    if (order && (order.notes || '') === notes) { clearUnsaved(orderId); return; }
    const ok = await patchOrder(orderId, { notes });
    if (!ok) return;
    // Keep the loaded order in step, otherwise closing and reopening it
    // shows the old text again.
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, notes } : o));
    clearUnsaved(orderId);
    setSavedNotesFor(orderId);
    setTimeout(() => setSavedNotesFor(cur => (cur === orderId ? null : cur)), 2000);
  };

  const saveTracking = async (orderId: string, tracking_number: string, tracking_url: string) => {
    const order = orders.find(o => o.id === orderId);
    if (order && (order.tracking_number || '') === tracking_number && (order.tracking_url || '') === tracking_url) return;
    const ok = await patchOrder(orderId, { tracking_number, tracking_url });
    if (!ok) return;
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, tracking_number, tracking_url } : o));
  };

  // Search + status run server-side; the date range narrows the loaded page.
  const [now] = useState(() => Date.now());
  const filtered = orders.filter(o => {
    if (dateRange !== 'all') {
      const days = dateRange === '7d' ? 7 : 30;
      if (new Date(o.created_at).getTime() < now - days * 24 * 60 * 60 * 1000) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const shopTotal = statusCounts ? Object.values(statusCounts).reduce((a, b) => a + b, 0) : null;
  const toShip = statusCounts?.paid ?? null;

  const openPanel = (id: string, viaKeyboard: boolean) => {
    setPanelInstant(viaKeyboard);
    setPanelId(id);
    setPanelOpen(true);
  };
  const closePanel = (viaKeyboard: boolean) => {
    // Notes and tracking save when their field loses focus; make sure that
    // happens even when Escape closes the panel.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setPanelInstant(viaKeyboard);
    setPanelOpen(false);
  };

  const panelOrder = orders.find(o => o.id === panelId) ?? null;
  const panelIndex = panelOrder ? filtered.findIndex(o => o.id === panelOrder.id) : -1;
  const step = (delta: number) => {
    const next = filtered[panelIndex + delta];
    if (next) setPanelId(next.id);
  };

  const allOnPageSelected = filtered.length > 0 && filtered.every(o => selected.includes(o.id));
  const toggleSelectAll = () => {
    const ids = filtered.map(o => o.id);
    setSelected(prev => allOnPageSelected ? prev.filter(id => !ids.includes(id)) : [...new Set([...prev, ...ids])]);
  };

  const emailNoticeBox = emailNotice && (
    <Notice
      tone="error"
      action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => setEmailNotice('')}>Dismiss</button>}
    >
      {emailNotice}
    </Notice>
  );

  const hasFilters = !!activeSearch || filterStatus !== 'all';

  return (
    <div className={`adm-page${selected.length > 0 ? ' adm-has-bulkbar' : ''}`}>
      <PageHeader
        title="Orders"
        subtitle={shopTotal === null ? undefined : (
          <>
            {num(shopTotal)} {plural(shopTotal, 'order', 'orders')}
            {toShip !== null && toShip > 0 ? ` · ${num(toShip)} to ship` : ''}
          </>
        )}
      >
        <a href="/api/admin/orders/export" className="adm-btn adm-btn--secondary">
          <Icon name="download" size={18} />
          Export CSV
        </a>
      </PageHeader>

      {/* Status filter, with whole-shop counts (the page itself only holds 25 orders). */}
      <div className="adm-chips" role="group" aria-label="Filter by status">
        {FILTERS.map(s => (
          <button
            key={s}
            type="button"
            className="adm-chip"
            aria-pressed={filterStatus === s}
            onClick={() => setFilter(s)}
          >
            {s === 'all' ? 'All' : ORDER_STATUS_LABELS[s]}
            {statusCounts && (
              <span className="adm-chip-count">{num(s === 'all' ? shopTotal ?? 0 : statusCounts[s] ?? 0)}</span>
            )}
          </button>
        ))}
      </div>

      <div className="adm-toolbar">
        <form className="adm-search" role="search" onSubmit={e => { e.preventDefault(); submitSearch(); }}>
          <input
            type="search"
            className="adm-input"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Name, email or order number"
            aria-label="Search orders by name, email or order number"
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
          />
          <button type="submit" className="adm-btn adm-btn--primary">Search</button>
          {activeSearch && (
            <button type="button" className="adm-btn adm-btn--secondary" onClick={clearSearch}>Clear</button>
          )}
        </form>
        <select
          className="adm-select"
          value={dateRange}
          onChange={e => setDateRange(e.target.value as DateRange)}
          aria-label="Filter by date"
        >
          {(Object.keys(DATE_LABELS) as DateRange[]).map(r => <option key={r} value={r}>{DATE_LABELS[r]}</option>)}
        </select>
      </div>

      {emailNoticeBox}

      {!loadedOnce ? (
        <div className="adm-table-wrap"><SkeletonRows rows={8} /></div>
      ) : loadError ? (
        <Notice
          tone="error"
          action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => fetchOrders(page, activeSearch, filterStatus)}>Try again</button>}
        >
          {loadError}
        </Notice>
      ) : orders.length === 0 ? (
        <div className="adm-table-wrap">
          {loading ? <SkeletonRows rows={4} /> : hasFilters ? (
            <EmptyState
              title="No orders match"
              action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => { clearSearch(); setFilter('all'); }}>Show all orders</button>}
            >
              {activeSearch ? `Nothing found for "${activeSearch}"` : 'There are no orders'}
              {filterStatus !== 'all' ? ` with the status "${ORDER_STATUS_LABELS[filterStatus]}"` : ''}.
            </EmptyState>
          ) : (
            <EmptyState title="No orders yet">Orders will appear here when customers check out.</EmptyState>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="adm-table-wrap">
          <EmptyState
            title={`Nothing on this page from the ${DATE_LABELS[dateRange].toLowerCase()}`}
            action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => setDateRange('all')}>Show all time</button>}
          >
            The date filter only looks at the {num(orders.length)} {plural(orders.length, 'order', 'orders')} on this page.
          </EmptyState>
        </div>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table adm-orders" aria-busy={loading}>
            <thead>
              <tr>
                <th className="adm-col-check">
                  <label className="adm-check">
                    <input type="checkbox" checked={allOnPageSelected} onChange={toggleSelectAll} aria-label="Select every order on this page" />
                  </label>
                </th>
                <th className="adm-col-order">Order</th>
                <th className="adm-col-customer">Customer</th>
                <th className="adm-col-items adm-col-right">Items</th>
                <th className="adm-col-total adm-col-right">Total</th>
                <th className="adm-col-status">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(order => {
                const who = order.customer_name?.trim() || order.customer_email || 'No name given';
                const itemCount = order.items?.length ?? 0;
                return (
                  <tr
                    key={order.id}
                    data-open={panelOpen && panelId === order.id}
                    data-selected={selected.includes(order.id)}
                    onClick={() => openPanel(order.id, false)}
                  >
                    <td className="adm-col-check" onClick={e => e.stopPropagation()}>
                      <label className="adm-check">
                        <input
                          type="checkbox"
                          checked={selected.includes(order.id)}
                          onChange={() => toggleSelect(order.id)}
                          aria-label={`Select order ${ref(order.id)} from ${who}`}
                        />
                      </label>
                    </td>
                    <td className="adm-col-order">
                      <button
                        type="button"
                        className="adm-rowlink"
                        aria-label={`Open order ${ref(order.id)} from ${who}`}
                        onClick={e => { e.stopPropagation(); openPanel(order.id, e.detail === 0); }}
                      >
                        {ref(order.id)}
                      </button>
                      <span className="adm-cell-sub">{shortDate(order.created_at)}</span>
                    </td>
                    <td className="adm-col-customer">
                      <span className="adm-cell-main" title={who}><bdi>{who}</bdi></span>
                      {order.customer_name?.trim() && order.customer_email && (
                        <span className="adm-cell-sub" title={order.customer_email}>{order.customer_email}</span>
                      )}
                    </td>
                    <td className="adm-col-items adm-col-right adm-num">
                      {num(itemCount)} {plural(itemCount, 'item', 'items')}
                    </td>
                    <td className="adm-col-total adm-col-right adm-num">{formatAdminPrice(order.total)}</td>
                    <td className="adm-col-status"><StatusPill status={order.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {loadedOnce && !loadError && orders.length > 0 && (
        <div className="adm-pagination">
          <p className="adm-help adm-num" aria-live="polite">
            {dateRange !== 'all' && filtered.length !== orders.length
              ? `Showing ${num(filtered.length)} of the ${num(orders.length)} on this page (${DATE_LABELS[dateRange].toLowerCase()}). `
              : ''}
            Page {num(page)} of {num(totalPages)} · {num(total)} {plural(total, 'order', 'orders')}
          </p>
          {totalPages > 1 && (
            <div className="adm-pagination-buttons">
              <button
                type="button"
                className="adm-btn adm-btn--secondary"
                onClick={() => { setPage(Math.max(1, page - 1)); setSelected([]); }}
                disabled={page <= 1}
              >
                <Icon name="chevronLeft" size={18} />
                Previous
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--secondary"
                onClick={() => { setPage(Math.min(totalPages, page + 1)); setSelected([]); }}
                disabled={page >= totalPages}
              >
                Next
                <Icon name="chevronRight" size={18} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Bulk actions */}
      {selected.length > 0 && (
        <div className="adm-bulkbar" role="region" aria-label="Change the selected orders">
          <span className="adm-bulkbar-count adm-num">{num(selected.length)} selected</span>
          <select
            className="adm-select"
            value={bulkStatus}
            onChange={e => setBulkStatus(e.target.value)}
            aria-label="New status for the selected orders"
          >
            {ORDER_STATUSES.map(s => <option key={s} value={s}>{ORDER_STATUS_LABELS[s]}</option>)}
          </select>
          <button type="button" className="adm-btn adm-btn--accent" onClick={startBulkStatus}>Apply</button>
          <button type="button" className="adm-btn adm-btn--quiet adm-bulkbar-clear" onClick={() => setSelected([])}>Clear</button>
        </div>
      )}

      <SlideOver
        open={panelOpen && !!panelOrder}
        instant={panelInstant}
        contentKey={panelId}
        suspended={shipAsk !== null}
        onClose={closePanel}
        title={panelOrder ? `Order ${ref(panelOrder.id)}` : 'Order'}
        headerActions={panelOrder && filtered.length > 1 && (
          <>
            <button type="button" className="adm-btn adm-btn--quiet adm-btn--icon44" aria-label="Previous order" disabled={panelIndex <= 0} onClick={() => step(-1)}>
              <Icon name="chevronLeft" />
            </button>
            <button type="button" className="adm-btn adm-btn--quiet adm-btn--icon44" aria-label="Next order" disabled={panelIndex < 0 || panelIndex >= filtered.length - 1} onClick={() => step(1)}>
              <Icon name="chevronRight" />
            </button>
          </>
        )}
        footer={panelOrder && (
          <>
            <label className="adm-field" style={{ flex: '1 1 180px' }}>
              <span className="sr-only">Status</span>
              <select
                className="adm-select"
                value={panelOrder.status}
                disabled={statusBusy}
                onChange={e => requestStatus(panelOrder.id, e.target.value)}
              >
                {ORDER_STATUSES.map(s => <option key={s} value={s}>{ORDER_STATUS_LABELS[s]}</option>)}
              </select>
            </label>
            {panelOrder.status === 'paid' && (
              <button type="button" className="adm-btn adm-btn--primary" style={{ flex: '1 1 180px' }} disabled={statusBusy} onClick={() => requestStatus(panelOrder.id, 'shipped')}>
                {statusBusy ? 'Saving…' : 'Mark as shipped'}
              </button>
            )}
            {panelOrder.status === 'shipped' && (
              <button type="button" className="adm-btn adm-btn--primary" style={{ flex: '1 1 180px' }} disabled={statusBusy} onClick={() => requestStatus(panelOrder.id, 'delivered')}>
                {statusBusy ? 'Saving…' : 'Mark as delivered'}
              </button>
            )}
            {panelOrder.status === 'paid' && (
              <p className="adm-help" style={{ flex: '1 1 100%' }}>
                You will be asked whether to email the customer before anything is sent.
              </p>
            )}
          </>
        )}
      >
        {panelOrder && <OrderDetail
          key={panelOrder.id}
          order={panelOrder}
          notice={emailNoticeBox}
          notesUnsaved={unsavedNotes.has(panelOrder.id)}
          notesSaved={savedNotesFor === panelOrder.id}
          onNotesChange={() => setUnsavedNotes(prev => new Set(prev).add(panelOrder.id))}
          onNotesBlur={value => saveNotes(panelOrder.id, value)}
          onTrackingChange={(field, value) => setTrackingValues(prev => ({
            ...prev,
            [panelOrder.id]: {
              number: field === 'number' ? value : prev[panelOrder.id]?.number ?? panelOrder.tracking_number ?? '',
              url: field === 'url' ? value : prev[panelOrder.id]?.url ?? panelOrder.tracking_url ?? '',
            },
          }))}
          onTrackingBlur={(field, value) => saveTracking(
            panelOrder.id,
            field === 'number' ? value : trackingValues[panelOrder.id]?.number ?? panelOrder.tracking_number ?? '',
            field === 'url' ? value : trackingValues[panelOrder.id]?.url ?? panelOrder.tracking_url ?? '',
          )}
        />}
      </SlideOver>

      <ShipDialog
        ask={shipAsk}
        orders={orders}
        trackingValues={trackingValues}
        onCancel={() => setShipAsk(null)}
        onAnswer={sendEmail => {
          const ask = shipAsk;
          setShipAsk(null);
          if (!ask) return;
          if (ask.bulk) applyBulkStatus(sendEmail);
          else updateStatus(ask.ids[0], 'shipped', sendEmail);
        }}
      />
    </div>
  );
}

// "Mark as shipped" always asks first: who would be emailed, with which
// tracking details, and whether to send the email at all.
function ShipDialog({ ask, orders, trackingValues, onCancel, onAnswer }: {
  ask: { ids: string[]; bulk: boolean } | null;
  orders: Order[];
  trackingValues: Record<string, { number: string; url: string }>;
  onCancel: () => void;
  onAnswer: (sendEmail: boolean) => void;
}) {
  // Keep the last question on screen while the dialog fades out.
  const [shown, setShown] = useState(ask);
  if (ask && ask !== shown) setShown(ask);
  const current = ask ?? shown;

  // Orders already shipped are left alone by the server and not emailed.
  const rows = (current?.ids ?? [])
    .map(id => orders.find(o => o.id === id))
    .filter((o): o is Order => !!o && o.status !== 'shipped')
    .map(o => ({
      id: o.id,
      email: o.customer_email?.trim() || '',
      number: (trackingValues[o.id]?.number ?? o.tracking_number ?? '').trim(),
      url: (trackingValues[o.id]?.url ?? o.tracking_url ?? '').trim(),
    }));
  const n = rows.length;
  const single = !current?.bulk && n === 1 ? rows[0] : null;
  const missingEmail = rows.filter(r => !r.email).length;

  return (
    <Dialog
      open={ask !== null}
      onClose={onCancel}
      title={single ? `Mark order ${ref(single.id)} as shipped?` : `Mark ${num(n)} ${plural(n, 'order', 'orders')} as shipped?`}
      actions={n === 0 ? (
        <button type="button" className="adm-btn adm-btn--secondary" onClick={onCancel}>Close</button>
      ) : (
        <>
          <button type="button" className="adm-btn adm-btn--primary" onClick={() => onAnswer(true)}>
            Mark shipped and email {n === 1 ? 'customer' : 'customers'}
          </button>
          <button type="button" className="adm-btn adm-btn--secondary" onClick={() => onAnswer(false)}>
            Mark shipped, no email
          </button>
          <button type="button" className="adm-btn adm-btn--quiet" onClick={onCancel}>Cancel</button>
        </>
      )}
    >
      {n === 0 ? (
        <p>{current && current.ids.length > 0 ? 'The selected orders are already marked as shipped.' : ''}</p>
      ) : single ? (
        <>
          <div className="adm-kv"><span>Email goes to</span><span className="adm-wrap" style={{ flexShrink: 1 }}>{single.email || 'no email address on this order'}</span></div>
          <div className="adm-kv"><span>Tracking number</span><span className="adm-wrap" style={{ flexShrink: 1 }}>{single.number || 'not added'}</span></div>
          <div className="adm-kv"><span>Tracking link</span><span className="adm-wrap" style={{ flexShrink: 1 }}>{single.url || 'not added'}</span></div>
          {!single.number && !single.url && (
            <p className="adm-help" style={{ marginTop: '0.5rem' }}>The email would go out without tracking details. Cancel to add them first.</p>
          )}
        </>
      ) : (
        <>
          <p className="adm-help" style={{ marginBottom: '0.5rem' }}>
            {current && current.ids.length > n ? `${num(current.ids.length - n)} already shipped and left as they are. ` : ''}
            Each customer below would get the shipping email.
          </p>
          <ul className="adm-list" style={{ maxHeight: '240px', overflowY: 'auto' }}>
            {rows.map(r => (
              <li key={r.id} style={{ display: 'block' }}>
                <span className="adm-num" style={{ fontWeight: 500 }}>{ref(r.id)}</span>{' '}
                <span className="adm-wrap">{r.email || 'no email address'}</span>
                <span className="adm-help adm-wrap" style={{ display: 'block' }}>
                  {r.number || r.url ? `Tracking: ${[r.number, r.url].filter(Boolean).join(' · ')}` : 'No tracking details'}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {missingEmail > 0 && n > 0 && (
        <p className="adm-warn" style={{ marginTop: '0.5rem', fontSize: '0.875rem' }}>
          {missingEmail === 1 && n === 1 ? 'This order has no email address, so no email can be sent.' : `${num(missingEmail)} of these have no email address and cannot be emailed.`}
        </p>
      )}
    </Dialog>
  );
}

function OrderDetail({ order, notice, notesUnsaved, notesSaved, onNotesChange, onNotesBlur, onTrackingChange, onTrackingBlur }: {
  order: Order;
  notice: React.ReactNode;
  notesUnsaved: boolean;
  notesSaved: boolean;
  onNotesChange: () => void;
  onNotesBlur: (value: string) => void;
  onTrackingChange: (field: 'number' | 'url', value: string) => void;
  onTrackingBlur: (field: 'number' | 'url', value: string) => void;
}) {
  const provider = order.payment_provider || order.payment_method;
  const reference = order.payment_id || order.payment_intent_id;
  const address = order.shipping_address;
  const cityLine = [address?.city, address?.postcode].map(v => v?.trim()).filter(Boolean).join(', ');
  const phone = order.customer_phone?.trim();
  const charged = typeof order.charged_amount === 'number' && order.charged_currency
    ? formatCharged(order.charged_amount, order.charged_currency)
    : null;
  const items = order.items ?? [];

  return (
    <>
      {notice}

      <section className="adm-panel-section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
          <StatusPill status={order.status} />
          <span className="adm-help">Placed {longDate(order.created_at)}</span>
        </div>
        <p className="adm-item-name"><bdi>{order.customer_name?.trim() || 'No name given'}</bdi></p>
        {order.customer_email && (
          <p className="adm-wrap">
            <a href={`mailto:${order.customer_email}`} className="adm-link">{order.customer_email}</a>
          </p>
        )}
        <p>Phone: {phone ? <a href={`tel:${phone.replace(/[^+\d]/g, '')}`} className="adm-link">{phone}</a> : 'not provided'}</p>
      </section>

      <section className="adm-panel-section">
        <div className="adm-panel-section-head">
          <p className="adm-label">{items.length} {plural(items.length, 'item', 'items')} ordered</p>
          <a href={`/admin/orders/${order.id}/packing-slip`} target="_blank" rel="noopener noreferrer" className="adm-btn adm-btn--secondary">
            <Icon name="print" size={18} />
            Packing slip
          </a>
        </div>
        <ul className="adm-items">
          {items.map((item, i) => (
            <li key={i}>
              <span style={{ minWidth: 0 }}>
                <span className="adm-item-name">{item.name}</span>
                <span className="adm-item-meta">{item.colour ? `${item.colour}, ` : ''}Size {item.size} × {item.quantity}</span>
              </span>
              <span>{typeof item.price === 'number' ? formatAdminPrice(item.price) : item.price}</span>
            </li>
          ))}
        </ul>
        <div style={{ marginTop: '0.75rem' }}>
          <div className="adm-kv"><span>Subtotal</span><span>{formatAdminPrice(order.subtotal)}</span></div>
          <div className="adm-kv"><span>Shipping</span><span>{order.shipping_cost === 0 ? 'Free' : formatAdminPrice(order.shipping_cost)}</span></div>
          {Number(order.discount_usd) > 0 && (
            <div className="adm-kv">
              <span>Discount{order.discount_code ? ` (${order.discount_code})` : ''}</span>
              <span>−{formatAdminPrice(Number(order.discount_usd))}</span>
            </div>
          )}
          {Number(order.tax_usd) > 0 && (
            <div className="adm-kv"><span>Tax</span><span>{formatAdminPrice(Number(order.tax_usd))}</span></div>
          )}
          <div className="adm-kv adm-kv--total"><span>Total</span><span>{formatAdminPrice(order.total)}</span></div>
          {charged && (
            <div className="adm-kv"><span>Customer was charged</span><span>{charged}</span></div>
          )}
        </div>
      </section>

      <section className="adm-panel-section">
        <p className="adm-label">Payment</p>
        <p>Paid with: <span style={{ textTransform: 'capitalize' }}>{provider || 'not recorded'}</span></p>
        <p className="adm-wrap">Reference: {reference || 'not recorded'}</p>
      </section>

      <section className="adm-panel-section">
        <p className="adm-label">Shipping address</p>
        <p className="adm-wrap">
          {address?.address}<br />
          {address?.apartment?.trim() && (<>{address.apartment}<br /></>)}
          {cityLine && (<>{cityLine}<br /></>)}
          {address?.country}
        </p>
      </section>

      <section className="adm-panel-section">
        <p className="adm-label">Tracking</p>
        <label className="adm-field" style={{ marginBottom: '0.5rem' }}>
          <span className="sr-only">Tracking number</span>
          <input
            className="adm-input"
            defaultValue={order.tracking_number || ''}
            onChange={e => onTrackingChange('number', e.target.value)}
            onBlur={e => onTrackingBlur('number', e.target.value)}
            placeholder="Tracking number"
            autoCapitalize="characters"
            autoCorrect="off"
            enterKeyHint="done"
          />
        </label>
        <label className="adm-field" style={{ marginBottom: '0.5rem' }}>
          <span className="sr-only">Tracking link</span>
          <input
            className="adm-input"
            type="url"
            inputMode="url"
            defaultValue={order.tracking_url || ''}
            onChange={e => onTrackingChange('url', e.target.value)}
            onBlur={e => onTrackingBlur('url', e.target.value)}
            placeholder="Tracking link, e.g. https://dhl.com/track/…"
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint="done"
          />
        </label>
        <p className="adm-help">
          Tracking info is included in the shipping email when you mark the order as Shipped.
        </p>
      </section>

      <section className="adm-panel-section">
        <div className="adm-panel-section-head">
          <label className="adm-label" htmlFor={`notes-${order.id}`}>Internal notes</label>
          {notesUnsaved ? (
            <span role="status" style={{ color: 'var(--adm-orange)', fontSize: '0.8125rem', fontWeight: 500 }}>Not saved yet</span>
          ) : notesSaved ? (
            <span role="status" style={{ color: 'var(--adm-green)', fontSize: '0.8125rem', fontWeight: 500 }}>Saved</span>
          ) : null}
        </div>
        <textarea
          id={`notes-${order.id}`}
          className="adm-textarea"
          defaultValue={order.notes || ''}
          onChange={onNotesChange}
          onBlur={e => onNotesBlur(e.target.value)}
          placeholder="Add notes about this order. Only the team sees these."
        />
        <p className="adm-help" style={{ marginTop: '0.375rem' }}>Notes save when you click or tap outside the box.</p>
      </section>
    </>
  );
}
