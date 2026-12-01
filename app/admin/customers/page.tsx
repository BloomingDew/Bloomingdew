'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getSession } from '../../../lib/supabase-admin';
import { formatAdminPrice } from '../../../lib/adminCurrency';
import { PageHeader, EmptyState, Notice, SkeletonRows, StatTile } from '../../../components/admin/ui';
import StatusPill from '../../../components/admin/StatusPill';
import SlideOver from '../../../components/admin/SlideOver';
import Icon from '../../../components/admin/icons';

type CustomerOrder = {
  id: string;
  total: number;
  status: string;
  created_at: string;
  itemCount: number;
};

type Customer = {
  email: string;
  name: string;
  // Paid, shipped or delivered orders only.
  orders: number;
  // Every order for this email, whatever its status.
  totalOrders: number;
  totalSpent: number;
  lastOrderAt: string;
  firstOrderAt: string;
  recentOrders: CustomerOrder[];
};

type AbandonedRow = {
  id: string;
  email: string;
  first_name: string | null;
  items: { quantity?: number }[] | null;
  subtotal: number;
  created_at: string;
};

type Account = {
  id: string;
  email: string;
  created_at: string;
  last_sign_in_at: string | null;
  orders: number | null;
};

type View = 'customers' | 'accounts' | 'abandoned';

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

const isVip = (c: Customer) => c.totalSpent >= 500 || c.orders >= 3;

export default function CustomersPage() {
  // useSearchParams (?view=abandoned from Today) needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="adm-page"><PageHeader title="Customers" /></div>}>
      <CustomersScreen />
    </Suspense>
  );
}

function CustomersScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const param = searchParams.get('view');
  const view: View = param === 'accounts' || param === 'abandoned' ? param : 'customers';

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [avgOrderValue, setAvgOrderValue] = useState(0);
  const [loading, setLoading] = useState(true);
  const [customersError, setCustomersError] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [abandoned, setAbandoned] = useState<AbandonedRow[]>([]);
  const [abandonedLoaded, setAbandonedLoaded] = useState(false);
  const [abandonedError, setAbandonedError] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  // Accounts are loaded a page at a time, and only when that view is opened.
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [accountsPage, setAccountsPage] = useState(1);
  const [accountsTotal, setAccountsTotal] = useState<number | null>(null);
  const [accountsHasMore, setAccountsHasMore] = useState(false);
  const [accountsError, setAccountsError] = useState('');
  const [accountsNote, setAccountsNote] = useState('');
  const [accountsLoading, setAccountsLoading] = useState(false);

  // Detail panel for one customer.
  const [panelEmail, setPanelEmail] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelInstant, setPanelInstant] = useState(false);

  const fetchAbandoned = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/abandoned');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setAbandoned(data.abandoned || []);
      setAbandonedError(false);
    } catch {
      setAbandoned([]);
      setAbandonedError(true);
    }
    setAbandonedLoaded(true);
  }, []);

  const fetchCustomers = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/customers');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setCustomers(data.customers || []);
      setAvgOrderValue(data.stats?.avgOrderValue || 0);
      setCustomersError(false);
    } catch {
      setCustomers([]);
      setCustomersError(true);
    }
    setLoading(false);
  }, []);

  const fetchAccounts = useCallback(async (page: number) => {
    setAccountsLoading(true);
    setAccountsError('');
    try {
      const res = await fetch(`/api/admin/accounts?page=${page}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `the server answered ${res.status}`);
      setAccounts(data.accounts || []);
      setAccountsTotal(typeof data.total === 'number' ? data.total : null);
      setAccountsHasMore(!!data.hasMore);
      setAccountsNote(data.ordersError || '');
    } catch (err) {
      setAccountsError(`Could not load accounts: ${err instanceof Error ? err.message : 'please try again'}.`);
    }
    setAccountsLoading(false);
  }, []);

  useEffect(() => {
    getSession().then(s => {
      if (!s) {
        router.push('/admin/login');
      } else {
        setSignedIn(true);
        fetchCustomers();
        fetchAbandoned();
      }
    });
  }, [router, fetchCustomers, fetchAbandoned]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag for the page of accounts being fetched
    if (signedIn && view === 'accounts') fetchAccounts(accountsPage);
  }, [signedIn, view, accountsPage, fetchAccounts]);

  // Only people with at least one paid order are customers. An email whose
  // only orders were cancelled or never paid for is not counted.
  const paying = customers.filter(c => c.orders > 0);
  const repeat = paying.filter(c => c.orders >= 2).length;

  const q = searchQuery.trim().toLowerCase();
  const filtered = paying.filter(c =>
    !q || c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q)
  );

  const setView = (v: View) => router.replace(v === 'customers' ? '/admin/customers' : `/admin/customers?view=${v}`, { scroll: false });

  const panelCustomer = paying.find(c => c.email === panelEmail) ?? null;
  const openPanel = (email: string, viaKeyboard: boolean) => {
    setPanelInstant(viaKeyboard);
    setPanelEmail(email);
    setPanelOpen(true);
  };

  return (
    <div className="adm-page">
      <PageHeader title="Customers" />

      <div className="adm-chips" role="group" aria-label="What to show">
        <button type="button" className="adm-chip" aria-pressed={view === 'customers'} onClick={() => setView('customers')}>
          Customers
          {!loading && !customersError && <span className="adm-chip-count">{paying.length}</span>}
        </button>
        <button type="button" className="adm-chip" aria-pressed={view === 'accounts'} onClick={() => setView('accounts')}>
          Accounts
          {accountsTotal !== null && <span className="adm-chip-count">{accountsTotal}</span>}
        </button>
        <button type="button" className="adm-chip" aria-pressed={view === 'abandoned'} onClick={() => setView('abandoned')}>
          Abandoned checkouts
          {abandonedLoaded && !abandonedError && <span className="adm-chip-count">{abandoned.length}</span>}
        </button>
      </div>

      {view === 'customers' && (
        <>
          <p className="adm-help" style={{ marginBottom: '1rem' }}>
            People with at least one paid order. Cancelled and unpaid orders do not count towards orders or spend.
          </p>
          {customersError ? (
            <Notice tone="error" action={<button type="button" className="adm-btn adm-btn--secondary" onClick={fetchCustomers}>Try again</button>}>
              Could not load customers.
            </Notice>
          ) : (
            <>
              <div className="adm-stats adm-section" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))' }}>
                <StatTile label="Customers" value={loading ? '–' : paying.length} />
                <StatTile label="Repeat customers" value={loading ? '–' : repeat} note="Two or more paid orders" />
                <StatTile label="Average order" value={loading ? '–' : formatAdminPrice(avgOrderValue)} />
              </div>

              <div className="adm-toolbar">
                <div className="adm-search">
                  <input
                    type="search"
                    className="adm-input"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Search by name or email"
                    aria-label="Search customers by name or email"
                    enterKeyHint="search"
                  />
                </div>
              </div>

              <div className="adm-table-wrap">
                {loading ? <SkeletonRows rows={6} /> : paying.length === 0 ? (
                  <EmptyState title="No customers yet">Customers will appear here once paid orders come in.</EmptyState>
                ) : filtered.length === 0 ? (
                  <EmptyState
                    title="No customers match"
                    action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => setSearchQuery('')}>Show all customers</button>}
                  />
                ) : (
                  <table className="adm-table adm-table--stack">
                    <thead>
                      <tr>
                        <th>Customer</th>
                        <th className="adm-col-right" style={{ width: '96px' }}>Orders</th>
                        <th className="adm-col-right" style={{ width: '140px' }}>Total spent</th>
                        <th style={{ width: '140px' }}>Last order</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map(customer => (
                        <tr key={customer.email} data-open={panelOpen && panelEmail === customer.email} onClick={() => openPanel(customer.email, false)}>
                          <td className="adm-td-main">
                            <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                              <button
                                type="button"
                                className="adm-rowlink adm-truncate"
                                title={customer.name || customer.email}
                                aria-label={`Open ${customer.name || customer.email}`}
                                onClick={e => { e.stopPropagation(); openPanel(customer.email, e.detail === 0); }}
                              >
                                <bdi>{customer.name || customer.email}</bdi>
                              </button>
                              {isVip(customer) && <span className="adm-tag adm-tag--accent">VIP</span>}
                            </span>
                            {customer.name && <span className="adm-cell-sub" title={customer.email}>{customer.email}</span>}
                          </td>
                          <td data-label="Orders" className="adm-col-right adm-num">{customer.orders}</td>
                          <td data-label="Spent" className="adm-col-right adm-num">{formatAdminPrice(customer.totalSpent)}</td>
                          <td data-label="Last order" className="adm-num">{formatDate(customer.lastOrderAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </>
      )}

      {view === 'accounts' && (
        <>
          <p className="adm-help" style={{ marginBottom: '1rem' }}>
            Everyone who has created an account on the site, whether or not they have ordered.
          </p>
          {accountsError ? (
            <Notice tone="error" action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => fetchAccounts(accountsPage)}>Try again</button>}>
              {accountsError}
            </Notice>
          ) : (
            <>
              {accountsNote && <Notice>{accountsNote}</Notice>}
              <div className="adm-table-wrap">
                {!accounts ? <SkeletonRows rows={8} /> : accounts.length === 0 ? (
                  <EmptyState title={accountsPage > 1 ? 'No more accounts' : 'No accounts yet'}>
                    {accountsPage > 1 ? 'There is nothing on this page.' : 'Accounts appear here when people sign up on the site.'}
                  </EmptyState>
                ) : (
                  <table className="adm-table adm-table--static adm-table--stack" aria-busy={accountsLoading}>
                    <thead>
                      <tr>
                        <th>Email</th>
                        <th style={{ width: '140px' }}>Created</th>
                        <th style={{ width: '140px' }}>Last sign-in</th>
                        <th className="adm-col-right" style={{ width: '96px' }}>Orders</th>
                      </tr>
                    </thead>
                    <tbody>
                      {accounts.map(a => (
                        <tr key={a.id}>
                          <td className="adm-td-main"><span className="adm-cell-main" title={a.email}>{a.email || 'No email address'}</span></td>
                          <td data-label="Created" className="adm-num">{formatDate(a.created_at)}</td>
                          <td data-label="Last sign-in" className="adm-num">{a.last_sign_in_at ? formatDate(a.last_sign_in_at) : 'Never'}</td>
                          <td data-label="Orders" className="adm-col-right adm-num">{a.orders === null ? 'Unknown' : a.orders}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              {accounts && (accountsPage > 1 || accountsHasMore) && (
                <div className="adm-pagination">
                  <p className="adm-help adm-num">
                    Page {accountsPage}{accountsTotal !== null ? ` of ${Math.max(1, Math.ceil(accountsTotal / 50))} · ${accountsTotal} ${plural(accountsTotal, 'account', 'accounts')}` : ''}
                  </p>
                  <div className="adm-pagination-buttons">
                    <button type="button" className="adm-btn adm-btn--secondary" disabled={accountsPage <= 1 || accountsLoading} onClick={() => setAccountsPage(p => Math.max(1, p - 1))}>
                      <Icon name="chevronLeft" size={18} />
                      Previous
                    </button>
                    <button type="button" className="adm-btn adm-btn--secondary" disabled={!accountsHasMore || accountsLoading} onClick={() => setAccountsPage(p => p + 1)}>
                      Next
                      <Icon name="chevronRight" size={18} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {view === 'abandoned' && (
        <>
          <p className="adm-help" style={{ marginBottom: '1rem' }}>
            {abandonedLoaded && !abandonedError && abandoned.length > 0
              ? `${abandoned.length} ${plural(abandoned.length, 'shopper', 'shoppers')} started checkout in the last 30 days without buying.`
              : 'Shoppers who started checkout in the last 30 days without buying.'}
          </p>
          {abandonedError ? (
            <Notice tone="error" action={<button type="button" className="adm-btn adm-btn--secondary" onClick={fetchAbandoned}>Try again</button>}>
              Could not load abandoned checkouts.
            </Notice>
          ) : (
            <div className="adm-table-wrap">
              {!abandonedLoaded ? <SkeletonRows rows={4} /> : abandoned.length === 0 ? (
                <EmptyState title="No abandoned checkouts">Nobody has left a checkout unfinished in the last 30 days.</EmptyState>
              ) : (
                <table className="adm-table adm-table--static adm-table--stack">
                  <thead>
                    <tr>
                      <th>Email</th>
                      <th style={{ width: '16%' }}>First name</th>
                      <th style={{ width: '22%' }}>Basket</th>
                      <th style={{ width: '130px' }}>Started</th>
                      <th style={{ width: '132px' }}><span className="sr-only">Contact</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {abandoned.map(row => {
                      const itemCount = (row.items || []).reduce((sum, i) => sum + (Number(i.quantity) || 1), 0);
                      return (
                        <tr key={row.id}>
                          <td className="adm-td-main"><span className="adm-cell-main" title={row.email}>{row.email}</span></td>
                          <td data-label="First name">{row.first_name || 'Not given'}</td>
                          <td data-label="Basket" className="adm-num">
                            {itemCount} {plural(itemCount, 'item', 'items')} · {formatAdminPrice(Number(row.subtotal) || 0)}
                          </td>
                          <td data-label="Started" className="adm-num">{formatDate(row.created_at)}</td>
                          <td className="adm-td-actions">
                            <a
                              href={`mailto:${encodeURIComponent(row.email)}?subject=${encodeURIComponent('You left something behind — Bloomingdew')}`}
                              className="adm-link tap"
                            >
                              Email them
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </>
      )}

      <SlideOver
        open={panelOpen && !!panelCustomer}
        instant={panelInstant}
        contentKey={panelEmail}
        onClose={viaKeyboard => { setPanelInstant(viaKeyboard); setPanelOpen(false); }}
        title={panelCustomer ? (panelCustomer.name || panelCustomer.email) : 'Customer'}
      >
        {panelCustomer && (
          <>
            <section className="adm-panel-section">
              <p className="adm-wrap">
                <a href={`mailto:${encodeURIComponent(panelCustomer.email)}`} className="adm-link">{panelCustomer.email}</a>
                {isVip(panelCustomer) && <span className="adm-tag adm-tag--accent" style={{ marginLeft: '0.5rem' }}>VIP</span>}
              </p>
              <p className="adm-help">Customer since {formatDate(panelCustomer.firstOrderAt)}</p>
              <div style={{ marginTop: '0.75rem' }}>
                <div className="adm-kv"><span>Paid orders</span><span>{panelCustomer.orders}</span></div>
                <div className="adm-kv"><span>Total spent</span><span>{formatAdminPrice(panelCustomer.totalSpent)}</span></div>
              </div>
            </section>
            <section className="adm-panel-section">
              <p className="adm-label">Orders ({panelCustomer.totalOrders ?? panelCustomer.orders}), every status</p>
              <ul className="adm-items">
                {panelCustomer.recentOrders.map(order => (
                  <li key={order.id} style={{ alignItems: 'center' }}>
                    <span style={{ minWidth: 0 }}>
                      <span className="adm-item-name adm-num">#{order.id.slice(0, 8).toUpperCase()}</span>
                      <span className="adm-item-meta">{formatDate(order.created_at)} · {order.itemCount} {plural(order.itemCount, 'item', 'items')}</span>
                    </span>
                    <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.25rem' }}>
                      {formatAdminPrice(order.total)}
                      <StatusPill status={order.status} />
                    </span>
                  </li>
                ))}
              </ul>
              {(panelCustomer.totalOrders ?? panelCustomer.orders) > panelCustomer.recentOrders.length && (
                <p className="adm-help" style={{ marginTop: '0.5rem' }}>
                  Showing {panelCustomer.recentOrders.length} most recent of {panelCustomer.totalOrders ?? panelCustomer.orders} orders.
                </p>
              )}
            </section>
          </>
        )}
      </SlideOver>
    </div>
  );
}
