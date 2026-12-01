// One-time conversion of existing photos to ready-made sizes.
// See lib/sized-images.ts for why. Safe to re-run: photos already converted
// are skipped.
//
//   node scripts/backfill-sized-images.mjs            # dry run: lists what would change
//   node scripts/backfill-sized-images.mjs --apply    # uploads sizes and updates the database
//
// Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
// It never deletes anything: the original files stay in storage, so the old
// URLs keep working and the change can be undone by restoring the URLs printed
// in the log file it writes.
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { writeFileSync } from 'node:fs';

process.loadEnvFile('.env.local');
const APPLY = process.argv.includes('--apply');
const BUCKET = 'product-image';
const WIDTHS = [400, 800, 1200, 1600];
const SIZED = /\/product-image\/sized\//;

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: imageRows, error: imageError } = await supabase.from('product_images').select('id, url');
if (imageError) throw new Error(imageError.message);
const { data: settingRows, error: settingError } = await supabase
  .from('site_settings').select('key, value').in('key', ['hero_image_url', 'about_image_url']);
if (settingError) throw new Error(settingError.message);

const urls = new Set();
for (const row of imageRows) if (row.url && !SIZED.test(row.url) && row.url.includes('/product-image/')) urls.add(row.url);
for (const row of settingRows) if (row.value && !SIZED.test(row.value) && row.value.includes('/product-image/')) urls.add(row.value);

console.log(`${urls.size} photo(s) to convert${APPLY ? '' : ' (dry run, nothing will change)'}`);
const log = [];
let done = 0, failed = 0;

for (const url of urls) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    if (!APPLY) { console.log('would convert', url.split('/product-image/')[1]); continue; }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`download ${res.status}`);
    const original = Buffer.from(await res.arrayBuffer());
    const uploaded = [];
    for (const width of WIDTHS) {
      const body = await sharp(original)
        .rotate() // honour the camera's orientation tag
        .resize({ width, withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer();
      const path = `sized/${id}/${width}.jpg`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, body, {
        contentType: 'image/jpeg', cacheControl: '31536000',
      });
      if (error) {
        if (uploaded.length) await supabase.storage.from(BUCKET).remove(uploaded);
        throw new Error(`upload ${path}: ${error.message}`);
      }
      uploaded.push(path);
    }
    const newUrl = supabase.storage.from(BUCKET).getPublicUrl(`sized/${id}/1600.jpg`).data.publicUrl;
    const a = await supabase.from('product_images').update({ url: newUrl }).eq('url', url);
    if (a.error) throw new Error(`product_images: ${a.error.message}`);
    const b = await supabase.from('site_settings').update({ value: newUrl }).eq('value', url);
    if (b.error) throw new Error(`site_settings: ${b.error.message}`);
    log.push({ from: url, to: newUrl });
    done++;
    if (done % 20 === 0) console.log(`${done}/${urls.size}`);
  } catch (err) {
    failed++;
    console.error('FAILED', url.split('/product-image/')[1], '-', err.message);
  }
}

if (APPLY) {
  const file = `backfill-sized-images-${new Date().toISOString().slice(0, 10)}.json`;
  writeFileSync(file, JSON.stringify(log, null, 2));
  console.log(`converted ${done}, failed ${failed}. Undo log: ${file}`);
}
