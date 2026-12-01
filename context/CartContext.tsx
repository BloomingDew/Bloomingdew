'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { createReservation, removeReservation, clearAllReservations } from '../lib/inventory';
import { trackTikTok, toContents } from '../lib/tiktok';

export type CartItem = {
  id: number;
  name: string;
  priceUsd: number;          // unit price in USD (base currency)
  originalPriceUsd?: number; // pre-discount unit price in USD
  size: string;
  quantity: number;
  expiresAt?: Date;
  madeToOrder?: boolean;
  // Colourway. Stock, reservations and cart lines are keyed on
  // (product, colour, size), so Red/10 and Green/10 are separate lines.
  colourId?: string | null;
  colourName?: string | null;
  // Product photo URL for the bag and checkout. Optional: lines saved before
  // this field existed (and any caller that doesn't set it) simply have none.
  image?: string;
};

// A cart line is identified by product + colour + size.
export const sameLine = (
  a: { id: number; size: string; colourId?: string | null },
  b: { id: number; size: string; colourId?: string | null },
) => a.id === b.id && a.size === b.size && (a.colourId ?? null) === (b.colourId ?? null);

type CartContextType = {
  items: CartItem[];
  addItem: (item: CartItem) => Promise<{ success: boolean; message?: string }>;
  removeItem: (id: number, size: string, colourId?: string | null) => void;
  updateQuantity: (id: number, size: string, quantity: number, colourId?: string | null) => Promise<{ success: boolean; message?: string }>;
  clearCart: () => void;
  // Replace saved unit prices with the server's current ones (from
  // /api/cart/price). Returns true when any price actually changed.
  syncPrices: (lines: { id: number; size: string; colourId?: string | null; unitPrice: number }[]) => boolean;
  // A message the shopper should see about their bag (e.g. a hold expired).
  // Shown as a toast by the provider itself; exposed so pages can also place it inline.
  notice: string | null;
  dismissNotice: () => void;
  totalItems: number;
  totalPriceUsd: number; // cart subtotal in USD; format per currency at display time
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
};

const CartContext = createContext<CartContextType | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Ready-to-wear lines are held for 30 minutes. When a hold lapses the line
  // is removed (we can no longer promise the piece) — but never silently: say
  // which pieces went and that they can be added again.
  const expiredNotice = (expired: CartItem[]) => {
    const names = [...new Set(expired.map(i => `${i.name} (size ${i.size})`))];
    return `Your 30-minute hold on ${names.join(', ')} ran out, so ${names.length > 1 ? 'they were' : 'it was'} removed from your bag. You can add ${names.length > 1 ? 'them' : 'it'} again if still available.`;
  };
  const isExpired = (i: CartItem, now: number) =>
    // expiresAt may be a string after rehydration from localStorage
    !i.madeToOrder && !!i.expiresAt && new Date(i.expiresAt).getTime() <= now;

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem('bloomingdew_cart');
      if (stored) {
        const parsed: CartItem[] = JSON.parse(stored);
        const now = Date.now();
        // Drop legacy items saved before the USD refactor (no numeric priceUsd)…
        const priced = parsed.filter(i => typeof i.priceUsd === 'number');
        // …and expired reservations, telling the shopper which ones.
        const expired = priced.filter(i => isExpired(i, now));
        if (expired.length > 0) setNotice(expiredNotice(expired));
        setItems(priced.filter(i => !isExpired(i, now)));
      }
    } catch {}
    setHydrated(true);
  }, []);

  // Persist to localStorage whenever items change
  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem('bloomingdew_cart', JSON.stringify(items));
  }, [items, hydrated]);

  // Check for expired reservations every minute
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      setItems(prev => {
        const expired = prev.filter(item => isExpired(item, now));
        if (expired.length === 0) return prev;
        setNotice(expiredNotice(expired));
        return prev.filter(item => !isExpired(item, now));
      });
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Every add-to-cart in the app funnels through addItem, so this is the one
  // place the pixel event needs to live.
  const trackAdd = (item: CartItem) => {
    trackTikTok('AddToCart', {
      contents: toContents([item]),
      value: Number((item.priceUsd * item.quantity).toFixed(2)),
      currency: 'USD',
    });
  };

  const addItem = async (item: CartItem): Promise<{ success: boolean; message?: string }> => {
    const colourId = item.colourId ?? null;

    // Made to order — no reservation needed
    if (item.madeToOrder) {
      setItems(prev => {
        const existing = prev.find(i => sameLine(i, item));
        if (existing) {
          return prev.map(i => sameLine(i, item)
            ? { ...i, quantity: i.quantity + item.quantity }
            : i
          );
        }
        return [...prev, item];
      });
      setIsOpen(true);
      trackAdd(item);
      return { success: true };
    }

    // Ready to wear — reserve the FULL new quantity, not just the delta.
    // createReservation replaces our existing hold, so reserving only the
    // added amount would shrink the hold below what the cart shows.
    const existing = items.find(i => sameLine(i, item));
    const newQuantity = (existing?.quantity || 0) + item.quantity;
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    if (existing) await removeReservation(item.id, item.size, colourId);
    const success = await createReservation(item.id, item.size, newQuantity, colourId);

    if (!success) {
      // Restore the previous hold so the cart stays consistent.
      if (existing) await createReservation(item.id, item.size, existing.quantity, colourId);
      return { success: false, message: 'Sorry, this item is no longer available in this size.' };
    }

    setItems(prev => {
      const current = prev.find(i => sameLine(i, item));
      if (current) {
        return prev.map(i => sameLine(i, item)
          ? { ...i, quantity: newQuantity, expiresAt }
          : i
        );
      }
      return [...prev, { ...item, expiresAt }];
    });
    setIsOpen(true);
    trackAdd(item);
    return { success: true };
  };

  const removeItem = (id: number, size: string, colourId: string | null = null) => {
    const key = { id, size, colourId };
    const item = items.find(i => sameLine(i, key));
    if (item && !item.madeToOrder) removeReservation(id, size, colourId);
    setItems(prev => prev.filter(i => !sameLine(i, key)));
  };

  const updateQuantity = async (
    id: number,
    size: string,
    quantity: number,
    colourId: string | null = null,
  ): Promise<{ success: boolean; message?: string }> => {
    const key = { id, size, colourId };
    if (quantity < 1) {
      removeItem(id, size, colourId);
      return { success: true };
    }

    const item = items.find(i => sameLine(i, key));
    if (!item) return { success: false };

    // Made to order — no stock limit
    if (item.madeToOrder) {
      setItems(prev => prev.map(i => sameLine(i, key) ? { ...i, quantity } : i));
      return { success: true };
    }

    // Ready to wear — re-reserve at the new quantity so we never exceed stock.
    // Release our current hold first so our own reserved units count as available.
    await removeReservation(id, size, colourId);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const success = await createReservation(id, size, quantity, colourId);

    if (!success) {
      // Restore the previous hold and report the cap.
      await createReservation(id, size, item.quantity, colourId);
      return { success: false, message: 'Sorry, there is not enough stock in this size.' };
    }

    setItems(prev => prev.map(i => sameLine(i, key) ? { ...i, quantity, expiresAt } : i));
    return { success: true };
  };

  const clearCart = () => {
    clearAllReservations();
    setItems([]);
    localStorage.removeItem('bloomingdew_cart');
  };

  // Not a state updater on purpose: the caller needs to know, synchronously,
  // whether anything changed (to tell the shopper), so this compares against
  // the items of the current render.
  const syncPrices = (
    lines: { id: number; size: string; colourId?: string | null; unitPrice: number }[],
  ): boolean => {
    let changed = false;
    const next = items.map(item => {
      const line = lines.find(l => sameLine(l, item));
      if (!line || !Number.isFinite(line.unitPrice) || Math.abs(line.unitPrice - item.priceUsd) < 0.005) return item;
      changed = true;
      // A struck-through "was" price only makes sense while it is higher.
      const keepOriginal = item.originalPriceUsd !== undefined && item.originalPriceUsd > line.unitPrice;
      return { ...item, priceUsd: line.unitPrice, originalPriceUsd: keepOriginal ? item.originalPriceUsd : undefined };
    });
    if (changed) setItems(next);
    return changed;
  };

  const dismissNotice = useCallback(() => setNotice(null), []);

  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);
  const totalPriceUsd = items.reduce((sum, i) => sum + i.priceUsd * i.quantity, 0);

  return (
    <CartContext.Provider value={{
      items, addItem, removeItem, updateQuantity, clearCart,
      syncPrices, notice, dismissNotice,
      totalItems, totalPriceUsd,
      isOpen, openCart: () => setIsOpen(true), closeCart: () => setIsOpen(false),
    }}>
      {children}
      {/* Bag notice. Rendered here so it appears on whatever page the shopper
          is on when a hold expires, without every page having to place it. */}
      {notice && (
        <div role="status" aria-live="polite" style={{
          position: 'fixed', left: '1rem', right: '1rem', bottom: '1rem', zIndex: 1000,
          maxWidth: '440px', margin: '0 auto',
          backgroundColor: '#FFF8F0', border: '1px solid #C9A882',
          padding: '0.9rem 1rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start',
          boxShadow: '0 6px 24px rgba(44,44,44,0.12)',
        }}>
          <p style={{ flex: 1, margin: 0, fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', lineHeight: 1.6, color: '#2C2C2C' }}>
            {notice}
          </p>
          <button onClick={dismissNotice} aria-label="Dismiss" style={{
            background: 'none', border: 'none', cursor: 'pointer', padding: 0,
            fontFamily: "'Jost', sans-serif", fontSize: '0.95rem', lineHeight: 1, color: '#5C5450',
          }}>
            ✕
          </button>
        </div>
      )}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
