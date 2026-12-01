import { supabaseService } from '../../../lib/admin-server';

// site_settings is locked down by RLS, so the About image URL is read with
// the service role rather than the anon client. Server-only.
export async function getAboutImageUrl(): Promise<string | null> {
  const { data, error } = await supabaseService
    .from('site_settings')
    .select('value')
    .eq('key', 'about_image_url')
    .maybeSingle();
  if (error) throw error;
  return data?.value ?? null;
}
