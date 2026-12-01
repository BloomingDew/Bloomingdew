import { supabase } from './supabase';
import { STOCKED_SIZES } from './sizes';

// Catalogue reads. These run with the public (anon) client, so the same
// functions work in server components — where the shop, product and home
// pages now fetch, so their HTML carries real content — and in the browser.

export type ProductColour = {
  id: string;
  name: string;
  hex_code: string;
  display_order: number;
  is_available: boolean;
};

export type ProductImage = {
  url: string;
  alt_text: string;
  position: number;
  colour_id: string | null;
};

export type Product = {
  id: number;
  name: string;
  slug: string;
  description: string;
  price: number;
  discount: number;
  category: string;
  category_slug: string;
  available: boolean;
  made_to_order: boolean;
  lead_time: string;
  fabric: string;
  care_instructions: string;
  sizes: string[];
  has_colours: boolean;
  colours: ProductColour[];
  images: ProductImage[];
  featured: boolean;
  featured_position: number | null;
  created_at: string | null;
};

/** The small shape a product card needs (home rails, search). */
export type ProductCardData = {
  id: number;
  name: string;
  price: number;
  discount: number;
  category?: string;
  image: string | null;
};

// Colours are selected everywhere a product is listed: the made-to-order form
// reads them from this list, and without them its colour picker never showed.
const PRODUCT_SELECT = `
  *,
  categories(name, slug),
  product_images(url, alt_text, position, colour_id),
  product_colours(id, name, hex_code, display_order, is_available)
`;

export async function getProducts(): Promise<Product[]> {
  const { data, error } = await supabase
    .from('products')
    .select(PRODUCT_SELECT)
    .eq('available', true)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data || []).map(normalise);
}

export async function getProductById(id: number): Promise<Product | null> {
  if (!Number.isInteger(id) || id <= 0) return null;

  const { data, error } = await supabase
    .from('products')
    .select(PRODUCT_SELECT)
    .eq('id', id)
    .eq('available', true)
    .single();

  // PGRST116 = no rows found (genuine 404); anything else is a real failure.
  if (error) {
    if (error.code === 'PGRST116') return null;
    throw error;
  }
  if (!data) return null;
  return normalise(data);
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const { data, error } = await supabase
    .from('products')
    .select(PRODUCT_SELECT)
    .eq('slug', slug)
    .single();

  if (error || !data) return null;
  return normalise(data);
}

/** Admin-curated "Best Sellers" for the home page, in the admin's order. */
export async function getFeaturedProducts(limit = 8): Promise<ProductCardData[]> {
  const { data, error } = await supabase
    .from('products')
    .select('id, name, price, discount, product_images(url, position)')
    .eq('featured', true)
    .eq('available', true)
    .order('featured_position', { ascending: true, nullsFirst: false })
    .limit(limit);

  if (error) throw error;
  return (data || []).map(toCardData);
}

/* eslint-disable @typescript-eslint/no-explicit-any -- rows come straight from
   PostgREST joins, which the generated types do not describe. */

/** First image by position, from a `product_images(url, position)` join. */
export function toCardData(row: any): ProductCardData {
  const images = [...(row.product_images || [])].sort(
    (a: any, b: any) => (a.position ?? 0) - (b.position ?? 0),
  );
  return {
    id: row.id,
    name: row.name,
    price: Number(row.price) || 0,
    discount: Number(row.discount) || 0,
    image: images[0]?.url ?? null,
  };
}

function normalise(data: any): Product {
  return {
    id: data.id,
    name: data.name,
    slug: data.slug,
    description: data.description || '',
    price: data.price,
    discount: data.discount || 0,
    category: data.categories?.name || '',
    category_slug: data.categories?.slug || '',
    available: data.available,
    made_to_order: data.made_to_order,
    lead_time: data.lead_time || '',
    fabric: data.fabric || '',
    care_instructions: data.care_instructions || '',
    sizes: data.sizes || STOCKED_SIZES,
    has_colours: data.has_colours || false,
    colours: (data.product_colours || [])
      .filter((c: any) => c.is_available)
      .sort((a: any, b: any) => a.display_order - b.display_order),
    images: (data.product_images || [])
      .map((i: any) => ({ url: i.url, alt_text: i.alt_text || '', position: i.position ?? 0, colour_id: i.colour_id ?? null }))
      .sort((a: ProductImage, b: ProductImage) => a.position - b.position),
    featured: !!data.featured,
    featured_position: data.featured_position ?? null,
    created_at: data.created_at ?? null,
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */

/** What the customer pays for a stocked size, in USD. */
export function salePrice(p: { price: number; discount: number }): number {
  return p.discount > 0 ? p.price * (1 - p.discount / 100) : p.price;
}

/** The photo a listing should show for a product: its first image. */
export function primaryImage(p: Product): string | null {
  return p.images[0]?.url ?? null;
}

/** Category name -> URL slug, for products whose category row has no slug. */
export function slugify(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
