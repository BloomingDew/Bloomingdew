import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabaseService } from '../../../../lib/admin-server';
import { rateLimit } from '../../../../lib/rate-limit';

// Deletes the caller's own customer account.
//
// Who is being deleted comes only from the caller's verified Supabase access
// token (Authorization: Bearer ...), never from the request body and never
// from cookies. The storefront session lives in localStorage, so the auth
// cookies the server can see belong to the *admin* sign-in, if anyone's:
// reading them here could delete the wrong account.
//
// The password is checked again on the server, so a leaked access token on
// its own is not enough to destroy an account.
//
// orders.user_id references auth.users with no cascade, and the shop keeps its
// order records, so the caller's orders are unlinked (user_id = null) before
// the auth user is removed. profiles, addresses and wishlists cascade.

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return fail(401, 'Please sign in again to delete your account.');

  const { data: userData, error: authError } = await supabaseService.auth.getUser(token);
  const user = userData?.user;
  if (authError || !user?.email) return fail(401, 'Please sign in again to delete your account.');

  // Password guesses against a stolen token are capped per account.
  if (!rateLimit(`account-delete:${user.id}`, 5, 10 * 60_000).allowed) {
    return fail(429, 'Too many attempts. Please wait a few minutes and try again.');
  }

  let body: { password?: unknown; confirmEmail?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    return fail(400, 'Invalid request.');
  }
  const password = typeof body.password === 'string' ? body.password : '';
  const confirmEmail = typeof body.confirmEmail === 'string' ? body.confirmEmail.trim().toLowerCase() : '';

  if (confirmEmail !== user.email.toLowerCase()) {
    return fail(400, 'The email you typed does not match this account.');
  }
  if (!password) return fail(400, 'Enter your current password.');

  // A throwaway client: signing in on the shared service client would swap its
  // service-role credentials for this customer's session.
  const verifier = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
  const { data: signIn, error: signInError } = await verifier.auth.signInWithPassword({
    email: user.email,
    password,
  });
  if (signInError || signIn.user?.id !== user.id) {
    return fail(403, 'That password is not correct.');
  }

  // Shop staff sign in with the same kind of account. Removing one here would
  // silently remove their admin access too, so that goes through the owner.
  const { data: adminRow, error: adminError } = await supabaseService
    .from('admins')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (adminError) {
    console.error('[account/delete] admin check failed:', adminError.message);
    return fail(500, 'We could not delete your account just now. Please try again.');
  }
  if (adminRow) {
    return fail(403, 'This account manages the shop and cannot be deleted here.');
  }

  // Unlink the orders, remembering which ones so they can be re-linked if the
  // account deletion itself then fails.
  const { data: unlinked, error: unlinkError } = await supabaseService
    .from('orders')
    .update({ user_id: null })
    .eq('user_id', user.id)
    .select('id');
  if (unlinkError) {
    console.error('[account/delete] unlinking orders failed:', unlinkError.message);
    return fail(500, 'We could not delete your account just now. Nothing was changed. Please try again.');
  }

  const { error: deleteError } = await supabaseService.auth.admin.deleteUser(user.id);
  if (deleteError) {
    console.error('[account/delete] deleteUser failed:', deleteError.message);
    const ids = (unlinked || []).map(o => o.id);
    if (ids.length) {
      const { error: relinkError } = await supabaseService
        .from('orders')
        .update({ user_id: user.id })
        .in('id', ids);
      if (relinkError) {
        console.error('[account/delete] re-linking orders failed for user', user.id, relinkError.message);
      }
    }
    return fail(500, 'We could not delete your account just now. Please try again, or contact us if it keeps happening.');
  }

  return NextResponse.json({ deleted: true });
}
