'use client';

import { useState, useEffect, useCallback, use } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getSession, supabaseAuth } from '../../../../lib/supabase-admin';
import { supabase } from '../../../../lib/supabase';
import { uploadSizedImage, removeImageByUrl } from '../../../../lib/uploadSizedImage';
import { toast } from '../../../../components/Toast';
import { STOCKED_SIZES } from '../../../../lib/sizes';
import { Notice } from '../../../../components/admin/ui';
import {
  ProductFormPage, FormSection, DetailsFields, PhotoFields, ColourFields,
  StockFields, MaterialFields, VisibilityFields,
} from '../../../../components/admin/ProductForm';

type Category = { id: number; name: string };
// colour_id tags a photo to a colourway (null = shown for every colour).
type ProductImage = { id: number; url: string; alt_text: string; position: number; colour_id: string | null };
type SizeInventory = { size: string; quantity: number };
type InventoryRow = { size: string; quantity: number; colour_id: string | null };
type Colour = { id: string; name: string; hex_code: string; display_order: number; is_available: boolean };

const DEFAULT_SIZES = STOCKED_SIZES;
const MAX_IMAGES = 12;
// Bucket key used when a product has no colourways (colour_id IS NULL).
const NO_COLOUR = '__none';

const zeroedSizes = (): SizeInventory[] => DEFAULT_SIZES.map(size => ({ size, quantity: 0 }));

export default function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>([]);
  const [images, setImages] = useState<ProductImage[]>([]);
  // Stock is per colour: key is the colour id, or NO_COLOUR for products
  // without colourways.
  const [sizeInventory, setSizeInventory] = useState<Record<string, SizeInventory[]>>({
    [NO_COLOUR]: zeroedSizes(),
  });
  const [activeColourId, setActiveColourId] = useState<string | null>(null);
  // Stock as it was when the page loaded (or last saved), keyed
  // `${bucket}::${size}`. Only cells that differ from this are sent on save, so
  // a sale made while this page was open isn't overwritten with a stale number.
  const [stockBaseline, setStockBaseline] = useState<Record<string, number>>({});
  // True once product, colours and stock have all loaded. Save is blocked
  // until then — saving a half-loaded form would write blanks and zeros.
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [hasColours, setHasColours] = useState(false);
  const [colours, setColours] = useState<Colour[]>([]);
  const [newColourName, setNewColourName] = useState('');
  const [newColourHex, setNewColourHex] = useState('#000000');

  const [form, setForm] = useState({
    name: '', price: '', category_id: '', discount: '0',
    description: '', fabric: '', care_instructions: '',
    available: true, made_to_order: true, lead_time: '7–10 days',
  });

  // Warn before leaving with unsaved form/stock changes.
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const fetchProduct = useCallback(async () => {
    setLoaded(false);
    setLoadError('');
    let productRes, inventoryRes, coloursRes;
    try {
      [productRes, inventoryRes, coloursRes] = await Promise.all([
        supabase.from('products').select('*, product_images(*)').eq('id', id).maybeSingle(),
        supabase.from('product_size_inventory').select('size, quantity, colour_id').eq('product_id', id),
        supabaseAuth.from('product_colours').select('*').eq('product_id', id).order('display_order'),
      ]);
    } catch {
      setLoadError('Could not load this product. Check your connection and try again.');
      return;
    }

    const failed = productRes.error || inventoryRes.error || coloursRes.error;
    if (failed) {
      setLoadError(`Could not load this product: ${failed.message}`);
      return;
    }
    const data = productRes.data;
    if (!data) {
      setLoadError('This product could not be found. It may have been deleted.');
      return;
    }
    const inventory = inventoryRes.data;
    const coloursData = (coloursRes.data || []) as Colour[];

    setForm({
      name: data.name, price: data.price.toString(), discount: (data.discount || 0).toString(),
      category_id: data.category_id?.toString() || '',
      description: data.description || '', fabric: data.fabric || '',
      care_instructions: data.care_instructions || '',
      available: data.available, made_to_order: data.made_to_order,
      lead_time: data.lead_time || '7–10 days',
    });
    // One gallery: every photo, colour-tagged or not, lives in `images`.
    const sorted = [...(data.product_images || [])].sort((a: ProductImage, b: ProductImage) => a.position - b.position);
    setImages(sorted);
    if (data.updated_at) setUpdatedAt(data.updated_at);
    setHasColours(data.has_colours || false);

    setColours(coloursData);
    if (coloursData.length) setActiveColourId(coloursData[0].id);

    // Every colour (plus the no-colour bucket) starts with all sizes at 0, then
    // saved rows are bucketed in by colour_id.
    const buckets: Record<string, SizeInventory[]> = { [NO_COLOUR]: zeroedSizes() };
    for (const c of coloursData) buckets[c.id] = zeroedSizes();
    const baseline: Record<string, number> = {};

    for (const row of (inventory || []) as InventoryRow[]) {
      const key = row.colour_id ?? NO_COLOUR;
      if (!buckets[key]) buckets[key] = zeroedSizes();
      const slot = buckets[key].find(s => s.size === row.size);
      if (slot) {
        slot.quantity = row.quantity || 0;
        baseline[`${key}::${row.size}`] = slot.quantity;
      }
    }
    setSizeInventory(buckets);
    setStockBaseline(baseline);
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    getSession().then(s => { if (!s) router.push('/admin/login'); });
    supabase.from('categories').select('id, name').then(({ data }) => setCategories(data || []));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flags for the product fetch
    fetchProduct();
  }, [router, fetchProduct]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    if (files.length === 0) return;
    if (images.length >= MAX_IMAGES) {
      toast(`Maximum ${MAX_IMAGES} images per product.`, 'error');
      input.value = '';
      return;
    }
    setUploadingImage(true);

    // `images` doesn't change inside this loop (state updates land on the next
    // render), so keep a running count: it enforces the cap across a
    // multi-file selection. The server assigns each photo the next position.
    let count = images.length;
    const failures: string[] = [];
    let skipped = 0;

    for (const file of files) {
      if (count >= MAX_IMAGES) { skipped++; continue; }
      try {
        let uploadedUrl: string;
        try {
          uploadedUrl = (await uploadSizedImage(supabaseAuth, file)).url;
        } catch (uploadError) {
          failures.push(`${file.name}: ${uploadError instanceof Error ? uploadError.message : 'upload failed'}`);
          continue;
        }
        const res = await fetch('/api/admin/product-images', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId: parseInt(id), url: uploadedUrl, altText: form.name }),
        });
        if (res.ok) {
          const { image } = await res.json();
          count++;
          setImages(prev => [...prev, image]);
        } else {
          // DB row failed — remove the just-uploaded, unreferenced file.
          await removeImageByUrl(supabaseAuth, uploadedUrl);
          const { error: msg } = await res.json().catch(() => ({ error: 'Unknown error' }));
          failures.push(`${file.name}: ${msg}`);
        }
      } catch {
        failures.push(`${file.name}: could not reach the server`);
      }
    }

    if (failures.length > 0) {
      toast(`${failures.length} photo${failures.length !== 1 ? 's' : ''} failed to upload — ${failures[0]}`, 'error');
    }
    if (skipped > 0) {
      toast(`${skipped} photo${skipped !== 1 ? 's were' : ' was'} not uploaded — the limit is ${MAX_IMAGES} per product.`, 'error');
    }
    setUploadingImage(false);
    // Let the same file be chosen again after a failure.
    input.value = '';
  };

  const savePositions = async (updated: ProductImage[]) => {
    const res = await fetch('/api/admin/product-images', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positions: updated.map(img => ({ id: img.id, position: img.position })) }),
    }).catch(() => null);
    return !!res && res.ok;
  };

  const deleteImage = async (imageId: number) => {
    const res = await fetch('/api/admin/product-images', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: imageId }),
    }).catch(() => null);
    if (!res || !res.ok) {
      const { error: msg } = res ? await res.json().catch(() => ({ error: 'Unknown error' })) : { error: 'could not reach the server' };
      toast(`Failed to delete image: ${msg}`, 'error');
      return;
    }
    const { warning } = await res.json().catch(() => ({ warning: undefined }));
    if (warning) toast(warning, 'error');
    const updated = images.filter(i => i.id !== imageId)
      .map((i, idx) => ({ ...i, position: idx }));
    setImages(updated);
    const ok = await savePositions(updated);
    if (!ok) toast('Photo deleted, but the new photo order could not be saved. Reload the page to see the saved order.', 'error');
  };

  const moveImage = async (index: number, direction: 'up' | 'down') => {
    const newImages = [...images];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newImages.length) return;
    [newImages[index], newImages[targetIndex]] = [newImages[targetIndex], newImages[index]];
    const updated = newImages.map((img, i) => ({ ...img, position: i }));
    const ok = await savePositions(updated);
    if (ok) setImages(updated);
    else toast('Could not save the new photo order.', 'error');
  };

  const addColour = async () => {
    if (!newColourName.trim()) return;
    const res = await fetch('/api/admin/product-colours', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: parseInt(id), name: newColourName.trim(),
        hexCode: newColourHex, displayOrder: colours.length,
      }),
    });
    if (!res.ok) {
      const { error: msg } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Failed to add colour: ${msg}`, 'error');
      return;
    }
    const { colour } = await res.json();
    setColours(prev => [...prev, colour]);
    // A new colour gets its own zeroed size grid straight away.
    setSizeInventory(prev => ({ ...prev, [colour.id]: zeroedSizes() }));
    setActiveColourId(prev => prev ?? colour.id);
    setNewColourName(''); setNewColourHex('#000000');
  };

  const deleteColour = async (colourId: string) => {
    const name = colours.find(c => c.id === colourId)?.name || 'this colour';
    if (!confirm(`Delete ${name}?\n\n- Its stock numbers for every size are removed for good.\n- Photos tagged with it are kept and become untagged ("All colours").\n\nThis cannot be undone.`)) return;
    const res = await fetch('/api/admin/product-colours', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: colourId }),
    });
    if (!res.ok) {
      const { error: msg } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Failed to delete colour: ${msg}`, 'error');
      return;
    }
    setColours(prev => {
      const remaining = prev.filter(c => c.id !== colourId);
      setActiveColourId(cur => (cur === colourId ? (remaining[0]?.id ?? null) : cur));
      return remaining;
    });
    // Photos tagged with the removed colour fall back to untagged.
    setImages(prev => prev.map(i => i.colour_id === colourId ? { ...i, colour_id: null } : i));
    setSizeInventory(prev => { const n = {...prev}; delete n[colourId]; return n; });
    setStockBaseline(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith(`${colourId}::`))));
  };

  const setImageColour = async (imageId: number, colourId: string | null) => {
    const previous = images.find(i => i.id === imageId)?.colour_id ?? null;
    setImages(prev => prev.map(i => i.id === imageId ? { ...i, colour_id: colourId } : i));
    const res = await fetch('/api/admin/product-images', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: imageId, colourId }),
    });
    if (!res.ok) {
      const { error: msg } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Failed to tag photo: ${msg}`, 'error');
      setImages(prev => prev.map(i => i.id === imageId ? { ...i, colour_id: previous } : i));
    }
  };

  // When the product has colourways, stock is edited one colour at a time.
  const useColourStock = hasColours && colours.length > 0;
  const activeKey = useColourStock ? (activeColourId ?? colours[0].id) : NO_COLOUR;
  const activeSizes = sizeInventory[activeKey] || zeroedSizes();

  const setQuantity = (size: string, quantity: number) => {
    setSizeInventory(prev => ({
      ...prev,
      [activeKey]: (prev[activeKey] || zeroedSizes()).map(s => s.size === size ? { ...s, quantity } : s),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loaded || loading) return;

    const price = parseFloat(form.price);
    if (!Number.isFinite(price) || price < 0) {
      setError('Please enter a valid price.');
      return;
    }

    // Flatten every bucket into [{ size, quantity, colourId }] — colourId is
    // null for the no-colour bucket.
    const flatInventory = useColourStock
      ? colours.flatMap(c => (sizeInventory[c.id] || zeroedSizes())
          .map(s => ({ size: s.size, quantity: s.quantity, colourId: c.id })))
      : (sizeInventory[NO_COLOUR] || zeroedSizes())
          .map(s => ({ size: s.size, quantity: s.quantity, colourId: null }));

    const allZero = flatInventory.every(s => s.quantity === 0);
    if (allZero && !window.confirm('All sizes have 0 stock. Save anyway?')) return;

    // Send only the cells this admin changed (or that have no saved row yet).
    // Untouched cells keep whatever the database holds now, which may be lower
    // than what this page loaded if an order came in meanwhile.
    const baselineKey = (s: { size: string; colourId: string | null }) => `${s.colourId ?? NO_COLOUR}::${s.size}`;
    const changedInventory = flatInventory.filter(s => stockBaseline[baselineKey(s)] !== s.quantity);

    setLoading(true);
    setError('');

    const res = await fetch('/api/admin/products', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: parseInt(id),
        fields: {
          name: form.name,
          price,
          discount: parseInt(form.discount) || 0,
          sizes: DEFAULT_SIZES,
          category_id: form.category_id ? parseInt(form.category_id) : null,
          description: form.description,
          fabric: form.fabric,
          care_instructions: form.care_instructions,
          available: form.available,
          made_to_order: form.made_to_order,
          lead_time: form.lead_time,
          has_colours: hasColours,
        },
        sizeInventory: changedInventory,
      }),
    }).catch(() => null);

    if (!res || !res.ok) {
      const { error: msg } = res
        ? await res.json().catch(() => ({ error: 'Unknown error' }))
        : { error: 'Could not reach the server. Please check the product before saving again.' };
      setError(msg || 'Failed to save.');
      setLoading(false);
      return;
    }

    // What was just written is the new baseline for those cells.
    setStockBaseline(prev => {
      const next = { ...prev };
      for (const s of changedInventory) next[baselineKey(s)] = s.quantity;
      return next;
    });

    setSuccess('Product updated!');
    setDirty(false);
    setLoading(false);
    setTimeout(() => setSuccess(''), 2500);
  };

  const handleDelete = async () => {
    if (!confirm('Delete this product? This cannot be undone.')) return;
    const res = await fetch('/api/admin/products', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [parseInt(id)] }),
    });
    if (!res.ok) {
      const { error: msg } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Failed to delete: ${msg}`, 'error');
      return;
    }
    const { warning } = await res.json().catch(() => ({ warning: undefined }));
    if (warning) toast(warning, 'error');
    // Nothing left to save: don't warn about unsaved changes on the way out.
    setDirty(false);
    router.push('/admin/products');
  };

  const totalStock = activeSizes.reduce((sum, s) => sum + s.quantity, 0);
  const allColoursStock = useColourStock
    ? colours.reduce((sum, c) => sum + (sizeInventory[c.id] || []).reduce((n, s) => n + s.quantity, 0), 0)
    : totalStock;

  // Stock-change history for this product.
  const [movements, setMovements] = useState<{ id: number; size: string; delta: number; reason: string; admin_email: string | null; created_at: string }[]>([]);
  const [showMovements, setShowMovements] = useState(false);
  useEffect(() => {
    fetch(`/api/admin/inventory-movements?productId=${id}`)
      .then(r => r.ok ? r.json() : { movements: [] })
      .then(({ movements: rows }) => setMovements(rows || []))
      .catch(() => {});
  }, [id]);

  return (
    <ProductFormPage
      title="Edit product"
      subtitle={updatedAt ? `Last updated ${new Date(updatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : undefined}
      headerActions={
        <a href={`/products/${id}`} target="_blank" rel="noopener noreferrer" className="adm-btn adm-btn--secondary">View on site</a>
      }
      extraSections={[
        ...(movements.length > 0 ? [{ id: 'history', label: 'Stock history' }] : []),
        { id: 'delete', label: 'Delete' },
      ]}
    >
      {loadError && (
        <Notice
          tone="error"
          action={<button type="button" className="adm-btn adm-btn--secondary" onClick={fetchProduct}>Try again</button>}
        >
          {loadError} Saving is switched off until it loads.
        </Notice>
      )}

      <form onSubmit={handleSubmit} onChange={() => setDirty(true)}>
        <FormSection id="details" title="Details">
          <DetailsFields form={form} setForm={setForm} categories={categories} />
        </FormSection>

        <FormSection id="photos" title="Photos" aside={`${images.length} of ${MAX_IMAGES} · the first photo is the main one`}>
          <PhotoFields
            photos={images.map(img => ({ key: img.id, url: img.url, colour: img.colour_id ?? '' }))}
            max={MAX_IMAGES}
            uploading={uploadingImage}
            onUpload={handleImageUpload}
            onDelete={i => deleteImage(images[i].id)}
            onMove={moveImage}
            colourOptions={hasColours ? colours.map(c => ({ value: c.id, label: c.name })) : []}
            onSetColour={(i, value) => setImageColour(images[i].id, value === '' ? null : value)}
          />
        </FormSection>

        <FormSection id="colours" title="Colours">
          <ColourFields
            enabled={hasColours}
            onToggle={setHasColours}
            colours={colours.map(c => ({ key: c.id, name: c.name, hex: c.hex_code, tagged: images.filter(i => i.colour_id === c.id).length }))}
            onRemove={idx => deleteColour(colours[idx].id)}
            newName={newColourName}
            newHex={newColourHex}
            onNewName={setNewColourName}
            onNewHex={setNewColourHex}
            onAdd={addColour}
            note="Upload every photo once in Photos above, then tag each one with the colour it shows. Untagged photos are used for any colour that has none of its own. Colours are added and removed straight away; everything else waits for Save."
          />
        </FormSection>

        <FormSection id="stock" title="Sizes and stock">
          <StockFields
            form={form}
            setForm={setForm}
            colourTabs={useColourStock ? colours.map(c => ({ key: c.id, name: c.name, hex: c.hex_code })) : []}
            activeKey={activeKey}
            onSelectColour={setActiveColourId}
            sizes={activeSizes}
            onQuantity={setQuantity}
            totalStock={totalStock}
            allColoursStock={allColoursStock}
          />
        </FormSection>

        <FormSection id="materials" title="Materials and care">
          <MaterialFields form={form} setForm={setForm} />
        </FormSection>

        <FormSection id="visibility" title="Visibility">
          <VisibilityFields form={form} setForm={setForm} />
        </FormSection>

        <div className="adm-savebar">
          <p className="adm-savebar-msg" role="status">
            {error ? <span className="adm-bad">{error}</span>
              : success ? <span className="adm-good">{success}</span>
              : dirty ? 'You have changes that are not saved yet.' : ''}
          </p>
          <Link href="/admin/products" className="adm-btn adm-btn--secondary">Cancel</Link>
          <button type="submit" className="adm-btn adm-btn--primary" disabled={loading || !loaded}>
            {loading ? 'Saving…' : !loaded ? (loadError ? 'Not loaded' : 'Loading…') : 'Save changes'}
          </button>
        </div>
      </form>

      {/* Stock history */}
      {movements.length > 0 && (
        <section id="history" className="adm-card adm-card--pad adm-form-section" style={{ marginTop: '1rem' }}>
          <div className="adm-panel-section-head" style={{ alignItems: 'center' }}>
            <h2 className="adm-section-title" style={{ marginBottom: 0 }}>Stock history</h2>
            <button type="button" className="adm-btn adm-btn--quiet" aria-expanded={showMovements} onClick={() => setShowMovements(!showMovements)}>
              {showMovements ? 'Hide' : `Show ${movements.length}`}
            </button>
          </div>
          {showMovements && (
            <ul className="adm-list adm-list--stack">
              {movements.map(m => (
                <li key={m.id}>
                  <span className="adm-list-time">
                    {new Date(m.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="adm-list-body">
                    Size {m.size}: <span className={m.delta > 0 ? 'adm-good' : 'adm-bad'}>{m.delta > 0 ? `+${m.delta}` : m.delta}</span>
                    {' '}· {m.reason}{m.admin_email ? ` · ${m.admin_email.split('@')[0]}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Danger zone */}
      <section id="delete" className="adm-danger adm-form-section" aria-label="Delete this product">
        <div>
          <p style={{ fontWeight: 500 }}>Delete this product</p>
          <p className="adm-help">This cannot be undone. All images and inventory will be removed.</p>
        </div>
        <button type="button" className="adm-btn adm-btn--danger" onClick={handleDelete}>Delete product</button>
      </section>
    </ProductFormPage>
  );
}
