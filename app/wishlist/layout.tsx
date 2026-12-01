import type { Metadata } from 'next';
import { NOINDEX } from '../../lib/seo';

// The wishlist is personal to each visitor and its page is a client
// component, which cannot export metadata; this server layout carries it.
export const metadata: Metadata = {
  title: 'Your Wishlist',
  robots: NOINDEX,
};

export default function WishlistLayout({ children }: { children: React.ReactNode }) {
  return children;
}
