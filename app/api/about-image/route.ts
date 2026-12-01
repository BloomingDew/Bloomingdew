import { NextResponse } from 'next/server';
import { getAboutImageUrl } from './data';

// Public, read-only. The About page reads the same value on the server (see
// app/about/page.tsx); the route stays for JSON consumers.
export async function GET() {
  try {
    const url = await getAboutImageUrl();
    // Changes only when the admin swaps the photo: cache at the CDN.
    return NextResponse.json({ url }, {
      headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600' },
    });
  } catch {
    return NextResponse.json({ url: null }, { headers: { 'Cache-Control': 'no-store' } });
  }
}
