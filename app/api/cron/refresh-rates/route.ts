import { NextRequest, NextResponse } from 'next/server';
import { supabaseService } from '../../../../lib/admin-server';

// Daily FX refresh (triggered by Vercel Cron — see vercel.json).
// Pulls USD-based rates from a free, no-key source and upserts every row that
// is NOT flagged is_manual. Manual rows are left untouched.
//
// Margins: the source tracks OFFICIAL rates, which for some currencies sit well
// below the rate a business actually transacts at. Rather than pinning those
// currencies (which then silently go stale), a per-currency multiplier in
// site_settings.fx_margins scales the source rate — so the price still follows
// the market daily, at the level we actually sell at.
//   {"NGN": 1.177645}  ->  official 1358.64 becomes 1600.00
const RATE_SOURCE = 'https://open.er-api.com/v6/latest/USD';

// A stored rate moving more than this in one refresh is surprising enough to
// log. Applied anyway — currencies really do move — but it leaves a trail if
// the source ever returns something wrong and prices shift underneath us.
const NOTABLE_MOVE = 0.1;

// A move bigger than this in a single refresh is far more likely to be a bad
// source value than a real market move, and every displayed price (and every
// Naira charge) follows these rates. Such a rate is NOT applied: the stored
// value stays, the skip is logged and reported. To accept a genuine large
// move, set the rate by hand in the admin (manual rows are never touched
// here), or call this endpoint once with ?force=1.
const MAX_MOVE = 0.3;

async function loadMargins(): Promise<Record<string, number>> {
  const { data } = await supabaseService
    .from('site_settings')
    .select('value')
    .eq('key', 'fx_margins')
    .maybeSingle();
  if (!data?.value) return {};
  try {
    const parsed = JSON.parse(data.value);
    const out: Record<string, number> = {};
    for (const [code, mult] of Object.entries(parsed)) {
      const n = Number(mult);
      // A zero/negative/garbage multiplier would zero out prices.
      if (Number.isFinite(n) && n > 0) out[code] = n;
    }
    return out;
  } catch {
    console.error('[cron/refresh-rates] fx_margins is not valid JSON — ignoring');
    return {};
  }
}

export async function GET(req: NextRequest) {
  // Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. Fail CLOSED if the
  // secret is unset — otherwise anyone could rewrite every FX rate (and thus
  // every displayed and Paystack-charged price) by hitting this endpoint.
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error('[cron/refresh-rates] CRON_SECRET not set — refusing to run');
    return NextResponse.json({ error: 'Not configured' }, { status: 503 });
  }
  const auth = req.headers.get('authorization');
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const res = await fetch(RATE_SOURCE, { cache: 'no-store' });
    const data = await res.json();
    if (data?.result !== 'success' || !data.rates) {
      return NextResponse.json({ error: 'Rate source unavailable' }, { status: 502 });
    }

    // Existing rows: which are manual (never overwrite), and what we currently
    // store (so a large move can be reported).
    const { data: existingRows, error: readError } = await supabaseService
      .from('fx_rates')
      .select('currency, rate_vs_usd, is_manual');
    // Without this read we don't know which rows are manual. Carrying on with
    // an empty list would overwrite every hand-set rate (the Naira selling
    // rate among them), so stop instead.
    if (readError || !existingRows) {
      console.error('[cron/refresh-rates] could not read existing rates — aborting:', readError?.message);
      return NextResponse.json({ error: 'Could not read existing rates; nothing was changed.' }, { status: 500 });
    }
    const force = req.nextUrl.searchParams.get('force') === '1';
    const ignored: string[] = [];
    const manual = new Set((existingRows || []).filter(r => r.is_manual).map(r => r.currency));
    const previous = new Map((existingRows || []).map(r => [r.currency, Number(r.rate_vs_usd)]));

    const margins = await loadMargins();
    const now = new Date().toISOString();
    const moved: string[] = [];

    const rows = Object.entries(data.rates as Record<string, number>)
      .filter(([code]) => !manual.has(code))
      .map(([currency, sourceRate]) => {
        const rate = Number(sourceRate) * (margins[currency] ?? 1);
        const before = previous.get(currency);
        if (before && before > 0 && Math.abs(rate - before) / before > NOTABLE_MOVE) {
          moved.push(`${currency} ${before.toFixed(2)}->${rate.toFixed(2)}`);
        }
        return { currency, rate_vs_usd: rate, is_manual: false, updated_at: now };
      })
      // A non-finite or non-positive rate would make everything free.
      .filter(r => Number.isFinite(r.rate_vs_usd) && r.rate_vs_usd > 0)
      // Implausible jump: keep the stored rate (see MAX_MOVE).
      .filter(r => {
        const before = previous.get(r.currency);
        if (force || !before || before <= 0) return true;
        if (Math.abs(r.rate_vs_usd - before) / before <= MAX_MOVE) return true;
        ignored.push(`${r.currency} ${before.toFixed(2)}->${r.rate_vs_usd.toFixed(2)}`);
        return false;
      });

    const { error } = await supabaseService
      .from('fx_rates')
      .upsert(rows, { onConflict: 'currency' });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    if (moved.length) {
      console.warn('[cron/refresh-rates] notable moves:', moved.join(', '));
    }
    if (ignored.length) {
      console.error('[cron/refresh-rates] IGNORED implausible moves (>30%), stored rates kept:', ignored.join(', '));
    }

    return NextResponse.json({
      updated: rows.length,
      skippedManual: manual.size,
      marginsApplied: Object.keys(margins),
      notableMoves: moved,
      ignoredMoves: ignored,
    });
  } catch (err: any) {
    console.error('[cron/refresh-rates] error:', err?.message || err);
    return NextResponse.json({ error: 'Refresh failed' }, { status: 500 });
  }
}
