'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { signOut } from '../lib/supabase-admin';

const navLinks = [
  { label: 'Dashboard', href: '/admin' },
  { label: 'Products', href: '/admin/products' },
  { label: 'Orders', href: '/admin/orders' },
  { label: 'Customers', href: '/admin/customers' },
  { label: 'Enquiries', href: '/admin/enquiries' },
  { label: 'Discounts', href: '/admin/discounts' },
  { label: 'Collections', href: '/admin/collections' },
  { label: 'Media', href: '/admin/media' },
  { label: 'Emails', href: '/admin/email-templates' },
];

export default function AdminTopbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [enquiryCount, setEnquiryCount] = useState(0);
  const [orderCount, setOrderCount] = useState(0);

  // The sign-in screen is inside the admin layout but must not show the menu
  // (or ask for counts it isn't allowed to see).
  const onLoginPage = pathname === '/admin/login' || pathname.startsWith('/admin/login/');

  useEffect(() => {
    if (onLoginPage) return;
    async function fetchCounts() {
      try {
        const res = await fetch('/api/admin/counts');
        if (!res.ok) return;
        // newOrders = paid orders waiting to be shipped.
        const { unreadEnquiries, newOrders } = await res.json();
        setEnquiryCount(unreadEnquiries ?? 0);
        setOrderCount(newOrders ?? 0);
      } catch {
        // Badges stay at 0 if counts are unavailable.
      }
    }
    fetchCounts();
  }, [onLoginPage]);

  const handleSignOut = async () => {
    await signOut();
    router.push('/admin/login');
  };

  const isActive = (href: string) => {
    if (href === '/admin') return pathname === '/admin';
    return pathname.startsWith(href);
  };

  const getBadgeCount = (label: string) => {
    if (label === 'Enquiries') return enquiryCount;
    if (label === 'Orders') return orderCount;
    return 0;
  };

  if (onLoginPage) return null;

  return (
    <div style={{
      backgroundColor: '#2C2C2C',
      padding: '0 2rem',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: '1rem',
      height: '56px',
      position: 'sticky',
      top: 0,
      zIndex: 100,
      // On narrow screens the bar scrolls sideways so every section and
      // Sign Out stay reachable.
      overflowX: 'auto',
      overflowY: 'hidden',
      WebkitOverflowScrolling: 'touch',
    }}>
      {/* Logo — links to the admin home (Products) */}
      <Link href="/admin" aria-label="Admin home" style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
        {/* Logo art is black; invert it to read on the dark topbar */}
        <Image src="/logo.png" alt="Bloomingdew" width={40} height={30} style={{ height: '30px', width: 'auto', filter: 'invert(1)' }} />
      </Link>

      {/* Nav */}
      <nav style={{ display: 'flex', gap: '0.25rem', alignItems: 'center', flexShrink: 0 }}>
        {navLinks.map(({ label, href }) => {
          const badgeCount = getBadgeCount(label);
          return (
            <Link key={href} href={href} style={{
              fontFamily: "'Jost', sans-serif",
              fontSize: '0.72rem', letterSpacing: '0.1em',
              textTransform: 'uppercase', textDecoration: 'none',
              padding: '0.4rem 0.9rem',
              color: isActive(href) ? '#FAF7F4' : '#9A8F87',
              backgroundColor: isActive(href) ? 'rgba(255,255,255,0.08)' : 'transparent',
              borderRadius: '2px',
              transition: 'color 0.15s',
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}>
              {label}
              {badgeCount > 0 && (
                <span style={{
                  backgroundColor: '#C8A96E',
                  color: '#2C2C2C',
                  borderRadius: '50%',
                  width: '16px',
                  height: '16px',
                  fontSize: '0.6rem',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  lineHeight: 1,
                }}>
                  {badgeCount > 99 ? '99+' : badgeCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Right */}
      <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'center', flexShrink: 0 }}>
        <button onClick={handleSignOut} style={{
          fontFamily: "'Jost', sans-serif", fontSize: '0.72rem',
          letterSpacing: '0.1em', textTransform: 'uppercase',
          color: '#9A8F87', background: 'none', border: 'none',
          cursor: 'pointer', whiteSpace: 'nowrap',
        }}>
          Sign Out
        </button>
      </div>
    </div>
  );
}
