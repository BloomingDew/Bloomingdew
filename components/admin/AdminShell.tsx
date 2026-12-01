'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getSession, signOut } from '../../lib/supabase-admin';
import Icon, { type IconName } from './icons';
import SlideOver from './SlideOver';

// ── Counts shared by the menu badges and the Today screen ──────────────────

export type LowStockItem = { product_id: number; name: string; colour: string | null; size: string; quantity: number };

export type AdminCounts = {
  unreadEnquiries: number;
  /** Paid orders waiting to be shipped. */
  newOrders: number;
  /** Paid + shipped + delivered, all time. */
  revenue: number;
  lowStock: LowStockItem[];
  lowStockError: string | null;
  lowStockThreshold: number;
  soldOutSizes?: number | null;
  lowStockSizes?: number | null;
  abandonedCheckouts7d?: number | null;
};

type CountsState = {
  counts: AdminCounts | null;
  /** True when the last attempt to load the numbers failed. */
  failed: boolean;
  refresh: () => Promise<void>;
};

const CountsContext = createContext<CountsState>({ counts: null, failed: false, refresh: async () => {} });

/** Order, enquiry, stock and revenue numbers, loaded once by the shell. Call
 *  refresh() after changing something that moves them. */
export function useAdminCounts() {
  return useContext(CountsContext);
}

// ── Menu ───────────────────────────────────────────────────────────────────

type NavItem = { label: string; href: string; icon: IconName; badge?: 'orders' | 'enquiries' };

const NAV: NavItem[] = [
  { label: 'Today', href: '/admin', icon: 'today' },
  { label: 'Orders', href: '/admin/orders', icon: 'orders', badge: 'orders' },
  { label: 'Products', href: '/admin/products', icon: 'products' },
  { label: 'Stock', href: '/admin/stock', icon: 'stock' },
  { label: 'Customers', href: '/admin/customers', icon: 'customers' },
  { label: 'Enquiries', href: '/admin/enquiries', icon: 'enquiries', badge: 'enquiries' },
  { label: 'Discounts', href: '/admin/discounts', icon: 'discounts' },
  { label: 'Collections', href: '/admin/collections', icon: 'collections' },
  { label: 'Content', href: '/admin/media', icon: 'media' },
  { label: 'Emails', href: '/admin/email-templates', icon: 'emails' },
  { label: 'Settings', href: '/admin/settings', icon: 'settings' },
];

// The four screens used most get a tab on a phone; the rest live under More.
const TAB_HREFS = ['/admin', '/admin/orders', '/admin/products', '/admin/enquiries'];
const TABS = NAV.filter(n => TAB_HREFS.includes(n.href));
const MORE = NAV.filter(n => !TAB_HREFS.includes(n.href));

const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '';
  const router = useRouter();

  // The sign-in screen sits inside the admin layout but must not show the
  // menu, or ask for numbers it is not allowed to see.
  const bare = pathname === '/admin/login' || pathname.startsWith('/admin/login/');

  const [counts, setCounts] = useState<AdminCounts | null>(null);
  const [failed, setFailed] = useState(false);
  const [email, setEmail] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreInstant, setMoreInstant] = useState(false);

  // One request at a time: the shell and the Today screen both ask on load.
  const inFlight = useRef<Promise<void> | null>(null);
  const refresh = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    const run = (async () => {
      try {
        const res = await fetch('/api/admin/counts');
        if (!res.ok) throw new Error(String(res.status));
        setCounts(await res.json());
        setFailed(false);
      } catch {
        // Badges stay as they were; screens that need the numbers say so.
        setFailed(true);
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = run;
    return run;
  }, []);

  useEffect(() => {
    if (bare) return;
    refresh();
    getSession().then(session => setEmail(session?.user?.email ?? '')).catch(() => {});
  }, [bare, refresh]);

  const handleSignOut = async () => {
    await signOut();
    router.push('/admin/login');
  };

  const isActive = (href: string) =>
    href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`);

  const badgeFor = (item: NavItem) => {
    if (!counts) return 0;
    if (item.badge === 'orders') return counts.newOrders ?? 0;
    if (item.badge === 'enquiries') return counts.unreadEnquiries ?? 0;
    return 0;
  };
  const badgeLabel = (item: NavItem, n: number) =>
    item.badge === 'orders' ? `${n} to ship` : `${n} unread`;

  if (bare) {
    return <div className="adm adm--bare"><div className="adm-main">{children}</div></div>;
  }

  const navLink = (item: NavItem, onNavigate?: () => void) => {
    const n = badgeFor(item);
    return (
      <Link
        key={item.href}
        href={item.href}
        className="adm-nav-link"
        aria-current={isActive(item.href) ? 'page' : undefined}
        onClick={onNavigate}
      >
        <Icon name={item.icon} />
        <span className="adm-nav-label">{item.label}</span>
        {n > 0 && <span className="adm-badge" aria-label={badgeLabel(item, n)}>{badgeText(n)}</span>}
      </Link>
    );
  };

  const moreIsCurrent = MORE.some(item => isActive(item.href));

  return (
    <CountsContext.Provider value={{ counts, failed, refresh }}>
      <div className="adm">
        <aside className="adm-sidebar">
          <Link href="/admin" className="adm-wordmark" aria-label="Bloomingdew admin, Today">
            Bloomingdew
            <small>Admin</small>
          </Link>
          <nav className="adm-nav" aria-label="Admin sections">
            {NAV.slice(0, -1).map(item => navLink(item))}
            <div className="adm-nav-sep" aria-hidden="true" />
            {navLink(NAV[NAV.length - 1])}
          </nav>
          <div className="adm-account">
            <p className="adm-account-label">Signed in</p>
            <p className="adm-account-email" title={email || undefined}>{email || 'Admin'}</p>
            <button type="button" className="adm-btn adm-btn--secondary adm-btn--block" onClick={handleSignOut}>
              <Icon name="signOut" size={18} />
              Sign out
            </button>
          </div>
        </aside>

        <div className="adm-main">{children}</div>

        <nav className="adm-tabbar" aria-label="Admin sections">
          {TABS.map(item => {
            const n = badgeFor(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="adm-tab"
                aria-current={isActive(item.href) ? 'page' : undefined}
              >
                <span className="adm-tab-icon">
                  <Icon name={item.icon} size={22} />
                  {n > 0 && <span className="adm-badge" aria-label={badgeLabel(item, n)}>{badgeText(n)}</span>}
                </span>
                <span className="adm-tab-label">{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            className="adm-tab"
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            aria-current={moreIsCurrent ? 'page' : undefined}
            onClick={e => { setMoreInstant(e.detail === 0); setMoreOpen(true); }}
          >
            <span className="adm-tab-icon"><Icon name="more" size={22} /></span>
            <span className="adm-tab-label">More</span>
          </button>
        </nav>

        <SlideOver
          variant="sheet"
          title="More"
          open={moreOpen}
          instant={moreInstant}
          onClose={viaKeyboard => { setMoreInstant(viaKeyboard); setMoreOpen(false); }}
        >
          <nav className="adm-nav" style={{ padding: 0 }} aria-label="More admin sections">
            {/* Going to another screen is navigation: the sheet just goes. */}
            {MORE.map(item => navLink(item, () => { setMoreInstant(true); setMoreOpen(false); }))}
          </nav>
          <div className="adm-sheet-account">
            <p className="adm-account-label">Signed in</p>
            <p className="adm-account-email" title={email || undefined}>{email || 'Admin'}</p>
            <button type="button" className="adm-btn adm-btn--secondary adm-btn--block" onClick={handleSignOut}>
              <Icon name="signOut" size={18} />
              Sign out
            </button>
          </div>
        </SlideOver>
      </div>
    </CountsContext.Provider>
  );
}
