import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ProductClient from './ProductClient';
import { getProductById, type Product } from '../../../lib/products';
import { supabase } from '../../../lib/supabase';
import { getMadeToOrderSurchargePct, applySurcharge } from '../../../lib/made-to-order';
import { MADE_TO_ORDER_SIZES } from '../../../lib/sizes';
import { SITE_URL, absoluteUrl, ogImageUrl } from '../../../lib/seo';

type Params = { params: Promise<{ id: string }> };

// Product pages are rendered on the server (so the HTML carries the name,
// price, description, photos and structured data) and re-generated at most
// every five minutes. Stock is deliberately NOT baked into the page: the
// client reads live stock on load, so a cached page can never show a sold-out
// size as available.
export const revalidate = 300;

// No product is built ahead of time (the build must not depend on the
// database); each page is generated on its first request and then cached and
// refreshed on the schedule above. Without this export the route is rendered
// from scratch for every single visit.
export function generateStaticParams() {
  return [];
}

// One database read per request, shared by generateMetadata and the page.
const loadProduct = cache((id: number) => getProductById(id));

/** The price the checkout would actually charge for a stocked size. */
function shelfPrice(product: { price: number; discount: number }): number {
  return product.discount > 0
    ? Math.round(product.price * (1 - product.discount / 100) * 100) / 100
    : product.price;
}

/**
 * Units on hand across every stocked size and colourway, or null when the
 * lookup failed (in which case structured data claims nothing about stock).
 */
async function totalStock(product: Product): Promise<number | null> {
  const colourIds: Array<string | null> =
    product.has_colours && product.colours.length > 0 ? product.colours.map(c => c.id) : [null];
  try {
    const counts = await Promise.all(
      colourIds.flatMap(colourId =>
        product.sizes.map(async size => {
          const { data, error } = await supabase.rpc('get_available_stock_v2', {
            p_product_id: product.id,
            p_size: size,
            p_colour_id: colourId,
          });
          if (error) throw error;
          return Number(data) || 0;
        }),
      ),
    );
    return counts.reduce((sum, n) => sum + n, 0);
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const product = await loadProduct(Number(id)).catch(() => null);
  if (!product) return { title: 'Product not found', robots: { index: false, follow: true } };

  // The stored description is the real copy shown on the page; fall back to a
  // factual sentence rather than keyword filler when a product has none.
  const description = (product.description || '').trim()
    || `${product.name} — handcrafted by Bloomingdew in Lagos and shipped worldwide.`;

  const canonical = `/products/${product.id}`;
  // The share preview uses a 1200px transform, never the multi-megabyte
  // original (see ogImageUrl).
  const image = product.images[0]?.url ? ogImageUrl(product.images[0].url) : null;

  return {
    title: product.name,
    description: description.slice(0, 300),
    alternates: { canonical },
    openGraph: {
      type: 'website',
      title: `${product.name} | Bloomingdew`,
      description: description.slice(0, 300),
      url: canonical,
      ...(image ? { images: [{ url: image, width: 1200, alt: product.images[0]?.alt_text || product.name }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title: `${product.name} | Bloomingdew`,
      description: description.slice(0, 300),
      ...(image ? { images: [image] } : {}),
    },
  };
}

export default async function Page({ params }: Params) {
  const { id } = await params;
  // A database failure throws to error.tsx (a retry screen, never cached)
  // instead of being reported as a 404 for a product that exists.
  const product = await loadProduct(Number(id));
  if (!product) notFound();

  // Prices come from the same helpers the checkout uses, so a rich result can
  // never advertise a figure the basket contradicts.
  const [surchargePct, stock] = await Promise.all([
    getMadeToOrderSurchargePct().catch(() => 20),
    product.made_to_order ? Promise.resolve(null) : totalStock(product),
  ]);
  const base = shelfPrice(product);
  const madeToOrder = applySurcharge(base, surchargePct);
  const url = absoluteUrl(`/products/${product.id}`);
  const seller = { '@type': 'Organization', name: 'Bloomingdew' };

  // Availability reflects real stock. A piece that is cut to order says so;
  // a ready-to-wear piece is InStock only while at least one stocked size is
  // actually on the shelf. If stock could not be read, nothing is claimed.
  const stockedAvailability = product.made_to_order
    ? 'https://schema.org/MadeToOrder'
    : stock === null
      ? undefined
      : stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock';

  const productLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: (product.description || '').trim() || undefined,
    sku: String(product.id),
    url,
    image: product.images.map(i => ogImageUrl(i.url)),
    brand: { '@type': 'Brand', name: 'Bloomingdew' },
    ...(product.category ? { category: product.category } : {}),
    ...(product.fabric ? { material: product.fabric } : {}),
    // Two price points are genuinely offered: the stocked sizes and the
    // made-to-order uplift. Each carries its own availability.
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: 'USD',
      lowPrice: base.toFixed(2),
      highPrice: madeToOrder.toFixed(2),
      offerCount: product.sizes.length + MADE_TO_ORDER_SIZES.length,
      offers: [
        {
          '@type': 'Offer',
          name: `Sizes ${product.sizes.join(', ')}`,
          price: base.toFixed(2),
          priceCurrency: 'USD',
          ...(stockedAvailability ? { availability: stockedAvailability } : {}),
          url,
          seller,
        },
        {
          '@type': 'Offer',
          name: 'Made to order in other sizes',
          price: madeToOrder.toFixed(2),
          priceCurrency: 'USD',
          availability: 'https://schema.org/MadeToOrder',
          url,
          seller,
        },
      ],
    },
    // No aggregateRating: there are no reviews on this site, and inventing
    // them would breach Google's guidelines and mislead customers.
  };

  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: 'Shop', item: absoluteUrl('/shop') },
      ...(product.category && product.category_slug
        ? [{ '@type': 'ListItem', position: 3, name: product.category, item: absoluteUrl(`/shop?category=${product.category_slug}`) }]
        : []),
      {
        '@type': 'ListItem',
        position: product.category && product.category_slug ? 4 : 3,
        name: product.name,
        item: url,
      },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(productLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }} />
      {/* key: navigating from one product to another remounts the client
          component, so no selection or stock state leaks between products. */}
      <ProductClient key={product.id} product={product} />
    </>
  );
}
