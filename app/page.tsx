import type { Metadata } from 'next';
import HomeClient from './HomeClient';
import { getFeaturedProducts, type ProductCardData } from '../lib/products';
import { getHomeContent, DEFAULT_COLLECTION_TITLE, type HomeContent } from './api/new-collection/data';

export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

// The hero, the collection and the best sellers are fetched here, on the
// server, and re-generated at most every five minutes. The page used to fetch
// all of it in the browser, so the served HTML had no hero image and no
// products, and both popped in after load.
export const revalidate = 300;

const EMPTY: HomeContent = {
  title: DEFAULT_COLLECTION_TITLE,
  products: [],
  marqueeText: null,
  heroImageUrl: null,
};

export default async function Page() {
  // Each read fails soft on its own: an unreachable database (including at
  // build time) yields a page without that section, never an error page.
  const [contentResult, featuredResult] = await Promise.allSettled([
    getHomeContent(),
    getFeaturedProducts(8),
  ]);
  const content = contentResult.status === 'fulfilled' ? contentResult.value : EMPTY;
  const featured: ProductCardData[] = featuredResult.status === 'fulfilled' ? featuredResult.value : [];

  return <HomeClient content={content} featured={featured} />;
}
