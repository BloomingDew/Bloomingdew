'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getSession, supabaseAuth } from '../../../../lib/supabase-admin';
import { supabase } from '../../../../lib/supabase';
import { uploadSizedImage, removeImageByUrl } from '../../../../lib/uploadSizedImage';
import { toast } from '../../../../components/Toast';
import { STOCKED_SIZES } from '../../../../lib/sizes';
import {
  ProductFormPage, FormSection, DetailsFields, PhotoFields, ColourFields,
  StockFields, MaterialFields, VisibilityFields,
} from '../../../../components/admin/ProductForm';

type Category = { id: number; name: string };
type PendingColour = { name: string; hex_code: string };
type SizeInventory = { size: string; quantity: number };

const DEFAULT_SIZES = STOCKED_SIZES;
const MAX_IMAGES = 12;
// Bucket key used when the product has no colourways.
const NO_COLOUR = '__none';

const zeroedSizes = (): SizeInventory[] => DEFAULT_SIZES.map(size => ({ size, quantity: 0 }));

export default function NewProductPage() {
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  // colourIndex tags a photo to a colourway (null = shown for every colour).
  const [images, setImages] = useState<{ url: string; alt_text: string; path: string; colourIndex: number | null }[]>([]);
  // Colours have no ids until the product is created, so stock buckets are
  // keyed by the colour's index in pendingColours (NO_COLOUR when disabled).
  const [sizeInventory, setSizeInventory] = useState<Record<string, SizeInventory[]>>({
    [NO_COLOUR]: zeroedSizes(),
  });
  const [activeColourIndex, setActiveColourIndex] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  // Set once the product row exists; Save stays disabled from then on.
  const [createdId, setCreatedId] = useState<number | null>(null);
  const submittingRef = useRef(false);
  const [hasColours, setHasColours] = useState(false);
  const [pendingColours, setPendingColours] = useState<PendingColour[]>([]);
  const [newColourName, setNewColourName] = useState('');
  const [newColourHex, setNewColourHex] = useState('#000000');

  const [form, setForm] = useState({
    name: '', price: '', category_id: '', discount: '0',
    description: '', fabric: '', care_instructions: '',
    available: true, made_to_order: true, lead_time: '7–10 days',
  });

  useEffect(() => {
    getSession().then(s => { if (!s) router.push('/admin/login'); });
    supabase.from('categories').select('id, name').then(({ data }) => setCategories(data || []));
  }, [router]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (images.length >= MAX_IMAGES) {
      toast(`Maximum ${MAX_IMAGES} images per product.`, 'error');
      return;
    }
    setUploadingImage(true);

    // Compress client-side (phone photos are often 3-12 MB) and upload in
    // parallel; results are appended in the original selection order.
    const slots = Math.max(0, MAX_IMAGES - images.length);
    const selected = Array.from(files).slice(0, slots);
    const uploaded = await Promise.all(selected.map(async (file) => {
      try {
        const { url } = await uploadSizedImage(supabaseAuth, file);
        return { url, alt_text: form.name || file.name, path: url, colourIndex: null };
      } catch {
        return null;
      }
    }));
    const successful = uploaded.filter((u): u is NonNullable<typeof u> => u !== null);
    if (successful.length > 0) setImages(prev => [...prev, ...successful].slice(0, MAX_IMAGES));
    const failedCount = selected.length - successful.length;
    if (failedCount > 0) {
      toast(`${failedCount} photo${failedCount !== 1 ? 's' : ''} failed to upload. Please try ${failedCount !== 1 ? 'them' : 'it'} again.`, 'error');
    }
    if (files.length > selected.length) {
      toast(`Only ${selected.length} more photo${selected.length !== 1 ? 's' : ''} fitted — the limit is ${MAX_IMAGES} per product.`, 'error');
    }
    setUploadingImage(false);
    // Let the same file be chosen again after a failure.
    e.target.value = '';
  };

  const removeImage = async (index: number) => {
    const img = images[index];
    if (img?.path) {
      await removeImageByUrl(supabaseAuth, img.url);
    }
    setImages(prev => prev.filter((_, i) => i !== index));
  };

  const moveImage = (index: number, direction: 'up' | 'down') => {
    const newImages = [...images];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newImages.length) return;
    [newImages[index], newImages[targetIndex]] = [newImages[targetIndex], newImages[index]];
    setImages(newImages);
  };

  const setImageColour = (imageIndex: number, colourIndex: number | null) => {
    setImages(prev => prev.map((img, i) => i === imageIndex ? { ...img, colourIndex } : img));
  };

  const addColour = () => {
    if (!newColourName.trim()) return;
    const idx = pendingColours.length;
    setPendingColours(prev => [...prev, { name: newColourName.trim(), hex_code: newColourHex }]);
    // New colour gets its own zeroed size grid straight away.
    setSizeInventory(prev => ({ ...prev, [String(idx)]: zeroedSizes() }));
    setNewColourName(''); setNewColourHex('#000000');
  };

  const removeColour = (idx: number) => {
    setPendingColours(prev => prev.filter((_, i) => i !== idx));
    // Buckets are index-keyed, so drop the removed one and re-index the rest.
    setSizeInventory(prev => {
      const next: Record<string, SizeInventory[]> = { [NO_COLOUR]: prev[NO_COLOUR] || zeroedSizes() };
      let cursor = 0;
      for (let i = 0; i < pendingColours.length; i++) {
        if (i === idx) continue;
        next[String(cursor)] = prev[String(i)] || zeroedSizes();
        cursor++;
      }
      return next;
    });
    setImages(prev => prev.map(img => {
      if (img.colourIndex === null) return img;
      if (img.colourIndex === idx) return { ...img, colourIndex: null };
      return img.colourIndex > idx ? { ...img, colourIndex: img.colourIndex - 1 } : img;
    }));
    setActiveColourIndex(cur => (cur >= idx && cur > 0 ? cur - 1 : cur));
  };

  // When colours are enabled, stock is edited one colour at a time.
  const useColourStock = hasColours && pendingColours.length > 0;
  const activeKey = useColourStock
    ? String(Math.min(activeColourIndex, pendingColours.length - 1))
    : NO_COLOUR;
  const activeSizes = sizeInventory[activeKey] || zeroedSizes();

  const setQuantity = (size: string, quantity: number) => {
    setSizeInventory(prev => ({
      ...prev,
      [activeKey]: (prev[activeKey] || zeroedSizes()).map(s => s.size === size ? { ...s, quantity } : s),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // One create per page visit: ignore repeat presses while a save is in
    // flight or after the product exists.
    if (submittingRef.current || createdId !== null) return;
    setError('');

    if (!form.category_id) {
      setError('Please select a category before saving.');
      return;
    }
    const price = parseFloat(form.price);
    if (!Number.isFinite(price) || price < 0) {
      setError('Please enter a valid price.');
      return;
    }
    if (uploadingImage) {
      setError('Photos are still uploading. Please wait for them to finish, then save.');
      return;
    }
    submittingRef.current = true;
    setLoading(true);

    // Flatten to [{ size, quantity, colourIndex }] — colourIndex maps into the
    // `colours` array posted below (null when the product has no colourways).
    const flatInventory = useColourStock
      ? pendingColours.flatMap((_c, idx) => (sizeInventory[String(idx)] || zeroedSizes())
          .map(s => ({ size: s.size, quantity: s.quantity, colourIndex: idx })))
      : (sizeInventory[NO_COLOUR] || zeroedSizes())
          .map(s => ({ size: s.size, quantity: s.quantity, colourIndex: null }));

    const slug = form.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

    let res: Response;
    try {
      res = await fetch('/api/admin/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        product: {
          name: form.name, slug,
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
        images: images.map(img => ({
          url: img.url,
          alt_text: img.alt_text || form.name,
          colourIndex: hasColours ? img.colourIndex : null,
        })),
        sizeInventory: flatInventory,
        colours: hasColours ? pendingColours : [],
      }),
      });
    } catch {
      // The request may or may not have reached the server, so don't guess.
      setError('Could not reach the server. Check the Products list before trying again — the product may already have been saved. Your photos are still here.');
      submittingRef.current = false;
      setLoading(false);
      return;
    }

    const result = await res.json().catch(() => ({ error: 'Unknown error' }));

    if (result.id) {
      // The product row exists (fully, or with a part that failed). Either
      // way it must not be created again: keep Save disabled and move to the
      // edit page, where anything missing can be added.
      setCreatedId(result.id);
      if (res.ok) {
        setSuccess('Product created! Opening it now…');
      } else {
        setError(`${result.error || 'Part of the product could not be saved.'} The product itself was created. Opening it so you can finish it there…`);
      }
      setLoading(false);
      setTimeout(() => router.push(`/admin/products/${result.id}`), res.ok ? 1500 : 5000);
      return;
    }

    // Nothing was created. Uploaded photos are kept on purpose so pressing
    // Save again works without re-uploading.
    setError(result.error || 'Failed to create product.');
    submittingRef.current = false;
    setLoading(false);
  };

  const totalStock = activeSizes.reduce((sum, s) => sum + s.quantity, 0);
  const allColoursStock = useColourStock
    ? pendingColours.reduce((sum, _c, idx) => sum + (sizeInventory[String(idx)] || []).reduce((n, s) => n + s.quantity, 0), 0)
    : totalStock;

  return (
    <ProductFormPage title="Add product">
      <form onSubmit={handleSubmit}>
        <FormSection id="details" title="Details">
          <DetailsFields
            form={form} setForm={setForm} categories={categories}
            categoryRequired categoryInvalid={!form.category_id && !!error} examples
          />
        </FormSection>

        <FormSection id="photos" title="Photos" aside={`${images.length} of ${MAX_IMAGES} · the first photo is the main one`}>
          <PhotoFields
            photos={images.map(img => ({ key: img.url, url: img.url, colour: img.colourIndex === null ? '' : String(img.colourIndex) }))}
            max={MAX_IMAGES}
            uploading={uploadingImage}
            onUpload={handleImageUpload}
            onDelete={removeImage}
            onMove={moveImage}
            colourOptions={hasColours ? pendingColours.map((c, ci) => ({ value: String(ci), label: c.name })) : []}
            onSetColour={(i, value) => setImageColour(i, value === '' ? null : Number(value))}
          />
        </FormSection>

        <FormSection id="colours" title="Colours">
          <ColourFields
            enabled={hasColours}
            onToggle={setHasColours}
            colours={pendingColours.map((c, idx) => ({ key: idx, name: c.name, hex: c.hex_code, tagged: images.filter(im => im.colourIndex === idx).length }))}
            onRemove={removeColour}
            newName={newColourName}
            newHex={newColourHex}
            onNewName={setNewColourName}
            onNewHex={setNewColourHex}
            onAdd={addColour}
            note="Upload every photo once in Photos above, then tag each one with the colour it shows. Untagged photos are used for any colour that has none of its own. Stock is set per colour in Sizes and stock below."
          />
        </FormSection>

        <FormSection id="stock" title="Sizes and stock">
          <StockFields
            form={form}
            setForm={setForm}
            colourTabs={useColourStock ? pendingColours.map((c, idx) => ({ key: String(idx), name: c.name, hex: c.hex_code })) : []}
            activeKey={activeKey}
            onSelectColour={key => setActiveColourIndex(Number(key))}
            sizes={activeSizes}
            onQuantity={setQuantity}
            totalStock={totalStock}
            allColoursStock={allColoursStock}
          />
        </FormSection>

        <FormSection id="materials" title="Materials and care">
          <MaterialFields form={form} setForm={setForm} examples />
        </FormSection>

        <FormSection id="visibility" title="Visibility">
          <VisibilityFields form={form} setForm={setForm} />
        </FormSection>

        <div className="adm-savebar">
          <p className="adm-savebar-msg" role="status">
            {error ? <span className="adm-bad">{error}</span> : success ? <span className="adm-good">{success}</span> : ''}
          </p>
          <Link href="/admin/products" className="adm-btn adm-btn--secondary">Cancel</Link>
          <button type="submit" className="adm-btn adm-btn--primary" disabled={loading || createdId !== null}>
            {loading ? 'Saving…' : createdId !== null ? 'Saved' : 'Save product'}
          </button>
        </div>
      </form>
    </ProductFormPage>
  );
}
