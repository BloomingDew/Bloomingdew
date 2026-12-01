import { supabaseService } from '../../../lib/admin-server';
import { toCardData, type ProductCardData } from '../../../lib/products';

// Home page content set in the admin: the New Collection title and pieces,
// the marquee text and the hero image.
//
// Server-only (it uses the service-role client, because site_settings is
// closed to the public key). Shared by the home page, which renders it into
// the HTML, and by the /api/new-collection route.

export type HomeContent = {
  title: string;
  products: ProductCardData[];
  marqueeText: string | null;
  heroImageUrl: string | null;
};

export const DEFAULT_COLLECTION_TITLE = 'New Collection';

export async function getHomeContent(): Promise<HomeContent> {
  const { data: rows, error } = await supabaseService
    .from('site_settings')
    .select('key, value')
    .in('key', ['new_collection_title', 'new_collection_product_ids', 'marquee_text', 'hero_image_url']);
  if (error) throw error;

  const setting = (key: string): string | null =>
    (rows || []).find(r => r.key === key)?.value ?? null;

  const title = setting('new_collection_title') || DEFAULT_COLLECTION_TITLE;
  const marqueeText = setting('marquee_text');
  const heroImageUrl = setting('hero_image_url');

  let ids: number[] = [];
  try {
    const raw = setting('new_collection_product_ids');
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) ids = parsed.filter((n): n is number => Number.isInteger(n));
  } catch {
    // Malformed setting — render the section empty rather than fail the page.
  }

  if (ids.length === 0) return { title, products: [], marqueeText, heroImageUrl };

  const { data: products } = await supabaseService
    .from('products')
    .select('id, name, price, discount, product_images(url, position)')
    .in('id', ids)
    .eq('available', true);

  // Preserve the admin-defined order.
  const ordered = ids
    .map(id => (products || []).find(p => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map(toCardData);

  return { title, products: ordered, marqueeText, heroImageUrl };
}
