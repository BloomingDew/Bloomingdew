'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getSession } from '../../lib/supabase-admin';
import { formatAdminPrice } from '../../lib/adminCurrency';
import { useAdminCounts } from '../../components/admin/AdminShell';
import { PageHeader, StatTile, Notice, SkeletonRows } from '../../components/admin/ui';
import { orderStatusLabel } from '../../components/admin/StatusPill';
import Icon from '../../components/admin/icons';

type Analytics = {
  revenue30d: number;
  orders30d: number;
  prevRevenue30d: number;
  prevOrders30d: number;
  avgOrderValue: number;
};

type Activity = {
  id: number;
  admin_email: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};

const ACTIVITY_PREVIEW = 8;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const count = (n: number) => n.toLocaleString('en-US');
const subscribeNever = () => () => {};
const formatToday = () =>
  new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

// "Up 12% on the previous 30 days", in words and in colour.
function compare(current: number, previous: number): { note: string; trend?: 'up' | 'down' } {
  if (previous <= 0 && current <= 0) return { note: 'Same as the previous 30 days' };
  if (previous <= 0) return { note: 'Nothing in the previous 30 days' };
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return { note: 'Level with the previous 30 days' };
  return pct > 0
    ? { note: `Up ${count(pct)}% on the previous 30 days`, trend: 'up' }
    : { note: `Down ${count(Math.abs(pct))}% on the previous 30 days`, trend: 'down' };
}

function describeActivity(a: Activity): string {
  const who = a.admin_email ? a.admin_email.split('@')[0] : 'admin';
  const details = a.details && typeof a.details === 'object' ? a.details : null;
  const ref = a.entity_id ? ` #${String(a.entity_id).slice(0, 8)}` : '';
  const status = details && 'status' in details ? ` → ${orderStatusLabel(String(details.status))}` : '';
  const name = details && 'name' in details ? ` (${String(details.name)})` : '';
  return `${who} · ${a.action} ${a.entity}${ref}${status}${name}`;
}

export default function AdminTodayPage() {
  const router = useRouter();
  const { counts, failed, refresh } = useAdminCounts();
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [analyticsFailed, setAnalyticsFailed] = useState(false);
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const [showAllActivity, setShowAllActivity] = useState(false);

  useEffect(() => {
    getSession().then(session => {
      if (!session) { router.push('/admin/login'); return; }
      // Fresh numbers every time Today is opened.
      refresh();
      fetch('/api/admin/analytics')
        .then(res => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
        .then(setAnalytics)
        .catch(() => setAnalyticsFailed(true));
      fetch('/api/admin/activity')
        .then(res => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
        .then(({ activity: rows }) => setActivity(rows || []))
        .catch(() => setActivity([]));
    });
  }, [router, refresh]);

  const lowStock = counts?.lowStock ?? [];
  const soldOut = counts?.soldOutSizes ?? lowStock.filter(i => i.quantity <= 0).length;
  const runningLow = counts?.lowStockSizes ?? lowStock.filter(i => i.quantity > 0).length;
  const stockTotal = soldOut + runningLow;

  // The date must come from the browser only. Rendered on the server it is
  // the server's day (UTC), which around midnight differs from the admin's own
  // day and made React report a mismatch on every load.
  const today = useSyncExternalStore(subscribeNever, formatToday, () => '');
  const datePrefix = today ? `${today}. ` : '';

  type Todo = {
    key: string;
    n: number | null;
    title: string;
    detail?: string;
    clear: string;
    action: React.ReactNode;
  };

  const todos: Todo[] = counts ? [
    {
      key: 'ship',
      n: counts.newOrders,
      title: `${plural(counts.newOrders, 'order', 'orders')} to ship`,
      detail: 'Paid and waiting to be sent.',
      clear: 'No orders waiting to ship.',
      action: <Link href="/admin/orders?status=paid" className="adm-btn adm-btn--primary">Ship orders</Link>,
    },
    {
      key: 'messages',
      n: counts.unreadEnquiries,
      title: `${plural(counts.unreadEnquiries, 'message', 'messages')} to answer`,
      detail: 'Unread enquiries. Newsletter sign-ups are not counted.',
      clear: 'No messages waiting for a reply.',
      action: <Link href="/admin/enquiries?status=unread" className="adm-btn adm-btn--primary">Read messages</Link>,
    },
    {
      key: 'stock',
      n: counts.lowStockError ? null : stockTotal,
      title: `ready-to-wear ${plural(stockTotal, 'size', 'sizes')} sold out or low`,
      detail: [
        soldOut > 0 ? `${count(soldOut)} sold out` : '',
        runningLow > 0 ? `${count(runningLow)} with ${count(counts.lowStockThreshold)} or fewer left` : '',
      ].filter(Boolean).join(' · '),
      clear: 'Ready-to-wear stock is healthy.',
      // Sold-out sizes first when there are any; otherwise the ones running low.
      action: <Link href={soldOut > 0 ? '/admin/stock?filter=out' : '/admin/stock?filter=low'} className="adm-btn adm-btn--primary">Review stock</Link>,
    },
    {
      key: 'abandoned',
      n: counts.abandonedCheckouts7d ?? null,
      title: `${plural(counts.abandonedCheckouts7d ?? 0, 'checkout', 'checkouts')} abandoned in the last 7 days`,
      detail: 'Shoppers who started paying and did not finish.',
      clear: 'No abandoned checkouts in the last 7 days.',
      action: <Link href="/admin/customers?view=abandoned" className="adm-btn adm-btn--primary">See who</Link>,
    },
  ] : [];

  const outstanding = todos.filter(t => (t.n ?? 0) > 0).length;
  const unknown = todos.some(t => t.n === null);

  const avgPrev = analytics && analytics.prevOrders30d > 0 ? analytics.prevRevenue30d / analytics.prevOrders30d : 0;
  const shownActivity = activity ? (showAllActivity ? activity : activity.slice(0, ACTIVITY_PREVIEW)) : [];

  return (
    <div className="adm-page">
      <PageHeader
        title="Today"
        subtitle={
          !counts ? today
            : outstanding === 0 && !unknown ? `${datePrefix}All caught up.`
            : `${datePrefix}${outstanding} ${plural(outstanding, 'thing needs', 'things need')} doing.`
        }
      />

      {failed && (
        <Notice
          tone="error"
          action={<button type="button" className="adm-btn adm-btn--secondary" onClick={() => refresh()}>Try again</button>}
        >
          Could not load the order, enquiry and stock numbers{counts ? ', so these may be out of date' : ''}.
        </Notice>
      )}

      {(counts || !failed) && <section className="adm-section" aria-label="To do">
        <div className="adm-card">
          {!counts ? (
            <SkeletonRows rows={4} />
          ) : (
            <ul className="adm-todo">
              {todos.map(t => {
                const clear = t.n === 0;
                return (
                  <li key={t.key} className="adm-todo-item" data-clear={clear}>
                    {t.n === null ? (
                      <span className="adm-todo-count" aria-hidden="true">–</span>
                    ) : clear ? (
                      <span className="adm-todo-done"><Icon name="check" /></span>
                    ) : (
                      <span className="adm-todo-count">{count(t.n)}</span>
                    )}
                    <div className="adm-todo-text">
                      {t.n === null ? (
                        <p className="adm-todo-title">Could not check {t.key === 'stock' ? 'stock levels' : 'abandoned checkouts'} just now.</p>
                      ) : clear ? (
                        <p className="adm-todo-title">{t.clear}</p>
                      ) : (
                        <>
                          <p className="adm-todo-title">{t.title}</p>
                          {t.detail && <p className="adm-todo-detail">{t.detail}</p>}
                        </>
                      )}
                    </div>
                    {!clear && t.n !== null && t.action}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>}

      <section className="adm-section" aria-labelledby="today-numbers">
        <h2 id="today-numbers" className="adm-section-title">Last 30 days</h2>
        {analyticsFailed ? (
          <Notice>Could not load the sales numbers. Reload the page to try again.</Notice>
        ) : (
          <div className="adm-stats">
            <StatTile
              label="Revenue"
              value={analytics ? formatAdminPrice(analytics.revenue30d) : '–'}
              {...(analytics ? compare(analytics.revenue30d, analytics.prevRevenue30d) : {})}
            />
            <StatTile
              label="Orders"
              value={analytics ? count(analytics.orders30d) : '–'}
              {...(analytics ? compare(analytics.orders30d, analytics.prevOrders30d) : {})}
            />
            <StatTile
              label="Average order"
              value={analytics ? formatAdminPrice(analytics.avgOrderValue) : '–'}
              {...(analytics ? compare(analytics.avgOrderValue, avgPrev) : {})}
            />
            <StatTile
              label="Revenue, all time"
              value={counts ? formatAdminPrice(counts.revenue) : '–'}
              note="Paid, shipped and delivered orders"
            />
          </div>
        )}
      </section>

      <section className="adm-section" aria-labelledby="today-activity">
        <h2 id="today-activity" className="adm-section-title">Recent activity</h2>
        <div className="adm-card adm-card--pad" style={{ paddingTop: '0.5rem', paddingBottom: '0.5rem' }}>
          {activity === null ? (
            <SkeletonRows rows={3} />
          ) : activity.length === 0 ? (
            <p className="adm-help" style={{ padding: '0.75rem 0' }}>Nothing has been changed in the admin yet.</p>
          ) : (
            <ul className="adm-list adm-list--stack">
              {shownActivity.map(a => (
                <li key={a.id}>
                  <span className="adm-list-time">
                    {new Date(a.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="adm-list-body">{describeActivity(a)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {activity && activity.length > ACTIVITY_PREVIEW && (
          <button
            type="button"
            className="adm-btn adm-btn--quiet"
            style={{ marginTop: '0.5rem' }}
            aria-expanded={showAllActivity}
            onClick={() => setShowAllActivity(v => !v)}
          >
            {showAllActivity ? 'Show fewer' : `Show all ${activity.length}`}
          </button>
        )}
      </section>
    </div>
  );
}
