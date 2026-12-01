import ShopClient from './ShopClient';
import { pageMetadata, absoluteUrl } from '../../lib/seo';
import { getProducts, type Product } from '../../lib/products';

export const metadata = pageMetadata({
  title: 'Shop',
  description: "Browse the Bloomingdew collection — handcrafted dresses, sets and bubus in sizes 12–18, cut in Lagos and shipped worldwide.",
  path: '/shop',
});

// Rendered on the server and re-generated at most every five minutes, so the
// HTML a crawler (or a slow phone) receives already lists every piece with
// its name, price, photo and link. Previously the grid was fetched in the
// browser and the served HTML was an empty shell.
export const revalidate = 300;

export default async function Page() {
  // Fail soft: if the database is unreachable (including at build time) the
  // page still renders, and the client retries the fetch once in the browser.
  let products: Product[] = [];
  let failed = false;
  try {
    products = await getProducts();
  } catch {
    failed = true;
  }

  const itemListLd = products.length > 0 ? {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Bloomingdew collection',
    numberOfItems: products.length,
    itemListElement: products.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: absoluteUrl(`/products/${p.id}`),
      name: p.name,
    })),
  } : null;

  return (
    <>
      {itemListLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListLd) }} />
      )}
      <ShopClient initialProducts={products} initialFailed={failed} />
    </>
  );
}
