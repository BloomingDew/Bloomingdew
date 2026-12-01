-- Bloomingdew security lockdown, 005.
-- Closes what 004 Section B left open. Idempotent; run in the Supabase SQL editor.
-- Ships with the owner-only /api/admin/email-templates route (the editor no
-- longer writes from the browser).
begin;

-- 1. Storage: only admins may manage product images. Public links keep working
--    because the bucket is public.
drop policy if exists "open_access" on storage.objects;
drop policy if exists "Authenticated users can delete images" on storage.objects;
drop policy if exists "Authenticated users can upload images" on storage.objects;
drop policy if exists "Authenticated users can update images" on storage.objects;
drop policy if exists product_image_admin_all on storage.objects;
create policy product_image_admin_all on storage.objects
  for all to authenticated
  using (bucket_id = 'product-image' and public.is_admin())
  with check (bucket_id = 'product-image' and public.is_admin());

-- 2. Stock: anyone may read, only the server may write.
alter table public.product_size_inventory enable row level security;
drop policy if exists product_size_inventory_public_read on public.product_size_inventory;
create policy product_size_inventory_public_read on public.product_size_inventory
  for select using (true);

-- 3. decrement_stock: server only.
revoke execute on function public.decrement_stock(integer, text, integer) from public, anon, authenticated;
grant execute on function public.decrement_stock(integer, text, integer) to service_role;

-- 4. Email templates: read-only from the browser key.
alter table public.email_templates enable row level security;
drop policy if exists email_templates_read on public.email_templates;
create policy email_templates_read on public.email_templates
  for select using (true);

-- 5. Enquiries: admins only. The public form inserts through the server.
drop policy if exists "Anyone can submit enquiry" on public.enquiries;
drop policy if exists "Authenticated can read enquiries" on public.enquiries;
drop policy if exists "Authenticated can update enquiries" on public.enquiries;
drop policy if exists enquiries_admin_select on public.enquiries;
drop policy if exists enquiries_admin_update on public.enquiries;
create policy enquiries_admin_select on public.enquiries
  for select to authenticated using (public.is_admin());
create policy enquiries_admin_update on public.enquiries
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- 6. Tidy: duplicate read policy, fixed function search paths.
drop policy if exists "Public can read site settings" on public.site_settings;
alter function public.decrement_stock(integer, text, integer) set search_path = public;
alter function public.get_available_stock(integer, text) set search_path = public;
alter function public.get_available_stock_v2(bigint, text, uuid) set search_path = public;
alter function public.refresh_product_stock_total(bigint) set search_path = public;

commit;
