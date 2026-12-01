import { supabase } from './supabase';

// Authorization header for storefront requests that should be tied to the
// signed-in customer (checkout). Empty for guests. The server verifies the
// token; see getRequestUserId in lib/admin-server.ts.
export async function customerAuthHeader(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}
