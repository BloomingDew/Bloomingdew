import { NextRequest, NextResponse } from 'next/server';
import { COUNTRY_CURRENCY } from '../../../lib/currency';

// What does geo detection see for this request? The currency context calls
// this when no currency cookie has been set yet, and it doubles as a way to
// check country detection from any device.
export async function GET(req: NextRequest) {
  const country = (req.headers.get('x-vercel-ip-country') || '').toUpperCase() || null;
  return NextResponse.json(
    {
      detectedCountry: country,
      mappedCurrency: country ? COUNTRY_CURRENCY[country] ?? null : null,
      cookieCurrency: req.cookies.get('bd_currency')?.value ?? null,
      cookieSource: req.cookies.get('bd_currency_src')?.value ?? 'geo (or unset)',
    },
    // The answer depends on who is asking (their country and cookies), so it
    // must never be stored by a shared cache and replayed to someone else.
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
