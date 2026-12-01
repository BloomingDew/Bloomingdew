import type { Metadata } from 'next';
import { NOINDEX } from '../../lib/seo';

// Sign-in, sign-up, password reset and the account area: private pages that
// should never appear in search results. They are client components, which
// cannot export metadata, so this server layout carries it for all of them.
export const metadata: Metadata = {
  title: 'Your Account',
  robots: NOINDEX,
};

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
