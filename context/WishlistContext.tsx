'use client';

import { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { supabase } from '../lib/supabase';

export type WishlistItem = {
  id: number;
  name: string;
  priceUsd: number;          // unit price in USD (base currency)
  originalPriceUsd?: number; // pre-discount unit price in USD
  category: string;
};

type WishlistContextType = {
  items: WishlistItem[];
  addItem: (item: WishlistItem) => void;
  removeItem: (id: number) => void;
  isWishlisted: (id: number) => boolean;
  totalItems: number;
};

const WishlistContext = createContext<WishlistContextType | null>(null);

const STORAGE_KEY = 'bloomingdew_wishlist';
// Whose list the local copy is: GUEST, or the id of the account it mirrors.
// Absent only on a copy written before this marker existed.
const OWNER_KEY = 'bloomingdew_wishlist_owner';
const GUEST = 'guest';

const markGuest = () => { try { localStorage.setItem(OWNER_KEY, GUEST); } catch {} };

export function WishlistProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  // One sync at a time: getSession and the auth listener both fire on load,
  // and two overlapping merges could insert the same guest items twice.
  const syncing = useRef<string | null>(null);

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) setItems(JSON.parse(stored));
    } catch {}
    setHydrated(true);
  }, []);

  // Track logged-in user and sync wishlist from DB
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        setUserId(session.user.id);
        syncFromDB(session.user.id);
      } else {
        // Signed out on arrival: whatever is stored locally is a guest list.
        try { if (!localStorage.getItem(OWNER_KEY)) markGuest(); } catch {}
      }
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        setUserId(session.user.id);
        syncFromDB(session.user.id);
      } else {
        setUserId(null);
        if (event === 'SIGNED_OUT') {
          setItems([]);
          localStorage.removeItem(STORAGE_KEY);
          markGuest();
        }
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  // After sign-in the database is the truth.
  //
  // The local copy is one of two things, told apart by OWNER_KEY:
  //   - a guest list (owner === GUEST): built while signed out. Merged into
  //     the account once, so nothing saved while browsing is lost.
  //   - an account's cache (an account id, or no marker on a copy from before
  //     the marker existed and found alongside a live session): a mirror of
  //     the database from an earlier visit. It is replaced outright, never
  //     merged — merging is what brought back pieces the customer had removed
  //     on another device.
  const syncFromDB = async (uid: string) => {
    if (syncing.current === uid) return;
    syncing.current = uid;
    try {
      await runSync(uid);
    } finally {
      syncing.current = null;
    }
  };

  const runSync = async (uid: string) => {
    const { data, error } = await supabase
      .from('wishlists')
      .select('product_id, products(id, name, price, discount, categories(name))')
      .eq('user_id', uid);
    // On failure, keep whatever is already in local state rather than wiping it.
    if (error || !data) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST join rows
    const dbItems: WishlistItem[] = data.filter((row: any) => row.products).map((row: any) => {
      const rawPrice = Number(row.products?.price) || 0; // USD base
      const discount = Number(row.products?.discount) || 0;
      const salePrice = discount > 0 ? rawPrice * (1 - discount / 100) : rawPrice;
      return {
        id: row.product_id,
        name: row.products?.name || '',
        priceUsd: salePrice,
        originalPriceUsd: discount > 0 ? rawPrice : undefined,
        category: row.products?.categories?.name || '',
      };
    });

    let guestOnly: WishlistItem[] = [];
    let owner: string | null = null;
    try { owner = localStorage.getItem(OWNER_KEY); } catch {}

    if (owner === GUEST) {
      const dbIds = new Set(dbItems.map(i => i.id));
      let local: WishlistItem[] = [];
      try {
        local = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      } catch {}
      // Drop legacy pre-USD items (no numeric priceUsd) so stale strings don't linger.
      guestOnly = (Array.isArray(local) ? local : [])
        .filter(i => !dbIds.has(i.id) && typeof i.priceUsd === 'number');

      if (guestOnly.length > 0) {
        const { error: insertError } = await supabase
          .from('wishlists')
          .insert(guestOnly.map(i => ({ user_id: uid, product_id: i.id })));
        if (insertError) {
          console.error('Wishlist merge failed:', insertError.message);
          // Not saved to the account, so do not show them as if they were.
          guestOnly = [];
        }
      }
    }

    const merged = [...dbItems, ...guestOnly];
    setItems(merged);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      // From here on the local copy is this account's cache, not a guest list.
      localStorage.setItem(OWNER_KEY, uid);
    } catch {}
  };

  // Persist to localStorage whenever items change
  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, [items, hydrated]);

  const addItem = (item: WishlistItem) => {
    setItems(prev => prev.find(i => i.id === item.id) ? prev : [...prev, item]);
    if (userId) {
      supabase.from('wishlists').insert({ user_id: userId, product_id: item.id })
        .then(({ error }) => { if (error) console.error('Wishlist add failed:', error.message); });
    }
  };

  const removeItem = (id: number) => {
    setItems(prev => prev.filter(i => i.id !== id));
    if (userId) {
      supabase.from('wishlists').delete().match({ user_id: userId, product_id: id })
        .then(({ error }) => { if (error) console.error('Wishlist remove failed:', error.message); });
    }
  };

  const isWishlisted = (id: number) => items.some(i => i.id === id);

  return (
    <WishlistContext.Provider value={{ items, addItem, removeItem, isWishlisted, totalItems: items.length }}>
      {children}
    </WishlistContext.Provider>
  );
}

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error('useWishlist must be used within WishlistProvider');
  return ctx;
}
