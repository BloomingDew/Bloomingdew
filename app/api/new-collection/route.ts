import { NextResponse } from 'next/server';
import { getHomeContent, DEFAULT_COLLECTION_TITLE } from './data';

// Public, read-only home page content. The home page itself now reads this on
// the server (see app/page.tsx); the route remains for any client that wants
// the same data as JSON.
//
// Cached at the CDN for five minutes and served stale for up to an hour while
// it refreshes: the content changes when the admin edits it, not per visitor.
const CACHE = 'public, s-maxage=300, stale-while-revalidate=3600';

export async function GET() {
  try {
    const content = await getHomeContent();
    return NextResponse.json(content, { headers: { 'Cache-Control': CACHE } });
  } catch {
    // Fail soft with an empty section, and do not cache the failure.
    return NextResponse.json(
      { title: DEFAULT_COLLECTION_TITLE, products: [], marqueeText: null, heroImageUrl: null },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
