import { createClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { rateLimit } from '../../../lib/rate-limit';
import { sendCustomRequestEmails, sendEnquiryNotificationEmail, sendNewsletterSignupNotificationEmail,
  sendEnquiryAcknowledgementEmail, sendNewsletterConfirmationEmail, } from '../../../lib/email';
import { issueFormToken, checkFormToken } from '../../../lib/form-token';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const ENQUIRY_TYPES = ['contact', 'custom', 'made-to-order', 'newsletter'];

// Only the fields the custom and made-to-order forms collect. Anything else,
// anything nested, and anything long is dropped: this value is stored as JSON
// and shown in the admin and in the studio notification email.
const MEASUREMENT_KEYS = ['bust', 'waist', 'hips', 'height', 'shoulder', 'inseam'] as const;
const MEASUREMENT_MAX_LENGTH = 20;

function cleanMeasurements(input: unknown): Record<string, string> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const source = input as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const key of MEASUREMENT_KEYS) {
    const raw = source[key];
    const value = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : raw;
    if (typeof value !== 'string') continue;
    const trimmed = value.trim().slice(0, MEASUREMENT_MAX_LENGTH);
    if (trimmed) out[key] = trimmed;
  }
  return Object.keys(out).length > 0 ? out : null;
}

// The page fetches a token on mount; POST requires it back, signed and aged.
export async function GET() {
  return NextResponse.json({ token: issueFormToken() });
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') ?? req.headers.get('x-real-ip') ?? 'unknown';
  const { allowed } = rateLimit(ip, 5, 60_000);

  if (!allowed) {
    return NextResponse.json({ error: 'Too many requests. Please wait a minute.' }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  // Bot gate.
  //
  // The honeypot is only ever filled by a script, so it gets a silent success:
  // a bot that sees 200 keeps its payload and never adapts.
  //
  // A bad token is different. Real visitors hit it (a tab left open past the
  // token's lifetime, a token request that failed, a very fast submit), and a
  // fake "sent" would throw their message away without telling them. So say
  // what happened and that trying again will work.
  const honeypotTripped = typeof body.website === 'string' && body.website.trim() !== '';
  if (honeypotTripped) {
    console.warn('[enquiry] dropped bot submission: honeypot');
    return NextResponse.json({ success: true });
  }
  const tokenStatus = checkFormToken(body.formToken);
  if (tokenStatus !== 'ok') {
    console.warn('[enquiry] rejected submission:', tokenStatus);
    const error = tokenStatus === 'too-young'
      ? 'That was a little quick. Please wait a few seconds and press send again.'
      : 'This form has timed out. Please refresh the page and send it again. Nothing has been sent yet.';
    return NextResponse.json({ error, retry: true, reason: tokenStatus }, { status: 400 });
  }

  const str = (v: unknown, max: number) =>
    typeof v === 'string' ? v.trim().slice(0, max) : null;

  const email = str(body.email, 200);
  const firstName = str(body.first_name, 100);
  const message = str(body.message, 5000);

  // Basic required-field + format validation
  const emailValid = email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (!firstName || !emailValid || !message) {
    return NextResponse.json(
      { error: 'Please provide your name, a valid email, and a message.' },
      { status: 400 },
    );
  }

  const requestedType = str(body.type, 50) || 'contact';
  const type = ENQUIRY_TYPES.includes(requestedType) ? requestedType : 'contact';
  const measurements = cleanMeasurements(body.measurements);

  // Has this address just written to us? Checked before saving, so the new row
  // doesn't count itself. A confirmation goes to whatever address was typed, so
  // each address gets at most one per ten minutes (and one newsletter welcome,
  // ever): repeat submissions can't be used to flood somebody's inbox.
  let confirmCustomer = true;
  try {
    let recent = supabase
      .from('enquiries')
      .select('id', { count: 'exact', head: true })
      .eq('email', email)
      .eq('type', type);
    if (type !== 'newsletter') {
      recent = recent.gte('created_at', new Date(Date.now() - 10 * 60 * 1000).toISOString());
    }
    const { count, error: recentError } = await recent;
    if (recentError || (count ?? 0) > 0) confirmCustomer = false;
  } catch {
    confirmCustomer = false;
  }

  const { error } = await supabase.from('enquiries').insert({
    type,
    first_name: firstName,
    last_name: str(body.last_name, 100),
    email,
    phone: str(body.phone, 50),
    subject: str(body.subject, 200),
    message,
    occasion: str(body.occasion, 200),
    budget: str(body.budget, 100),
    measurements,
    status: 'unread',
  });

  if (error) {
    console.error('[enquiry] insert error:', error.message);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }

  // Acknowledge to the customer and notify the studio. Best-effort: the
  // enquiry is already saved, so a mail failure must not tell the customer
  // their request didn't go through.
  if (type === 'custom' || type === 'made-to-order') {
    try {
      await sendCustomRequestEmails({
        firstName,
        lastName: str(body.last_name, 100),
        email,
        phone: str(body.phone, 50),
        occasion: str(body.occasion, 200),
        budget: str(body.budget, 100),
        message,
        measurements,
      });
    } catch (err) {
      console.error('[enquiry] custom request email failed:', err);
    }
  } else if (type === 'newsletter') {
    // A short heads-up only: there is nothing to reply to.
    try {
      await sendNewsletterSignupNotificationEmail(email);
    } catch (err) {
      console.error('[enquiry] newsletter notification failed:', err);
    }
    if (confirmCustomer) {
      try {
        await sendNewsletterConfirmationEmail(email);
      } catch (err) {
        console.error('[enquiry] newsletter confirmation failed:', err);
      }
    }
  } else if (type === 'contact') {
    // Tell the studio a message is waiting.
    try {
      await sendEnquiryNotificationEmail({
        firstName,
        lastName: str(body.last_name, 100),
        email,
        phone: str(body.phone, 50),
        subject: str(body.subject, 200),
        message,
      });
    } catch (err) {
      console.error('[enquiry] studio notification failed:', err);
    }
    if (confirmCustomer) {
      try {
        await sendEnquiryAcknowledgementEmail({ to: email, firstName });
      } catch (err) {
        console.error('[enquiry] customer acknowledgement failed:', err);
      }
    }
  }

  return NextResponse.json({ success: true });
}
