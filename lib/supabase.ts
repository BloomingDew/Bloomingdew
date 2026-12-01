import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// The storefront's browser client (customer sign-in lives in localStorage).
//
// It is created on first use, not on import. The admin signs in through a
// separate cookie-based client (lib/supabase-admin.ts), and the storefront
// providers that import this file are bundled into every page, admin
// included. Creating the client at import time meant two auth clients sharing
// one storage key on every admin page, which Supabase warns can misbehave.
let client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (!client) {
    client = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
  }
  return client;
}

export const supabase = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const real = getClient();
    const value = Reflect.get(real, prop, real);
    return typeof value === 'function' ? value.bind(real) : value;
  },
});
