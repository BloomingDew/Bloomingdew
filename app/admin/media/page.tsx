'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { getSession, supabaseAuth } from '../../../lib/supabase-admin';
import { uploadSizedImage, removeImageByUrl } from '../../../lib/uploadSizedImage';
import { toast } from '../../../components/Toast';
import { PageHeader } from '../../../components/admin/ui';
import { OrderedProducts, ProductPickGrid } from '../../../components/admin/ProductPicker';

type Product = { id: number; name: string; price: number; featured: boolean; featured_position: number | null; product_images: { url: string }[] };

export default function MediaAdminPage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [savedMsg, setSavedMsg] = useState('');
  const [savedMsgSection, setSavedMsgSection] = useState<'category' | 'featured' | 'about' | 'new_collection' | 'hero' | ''>('');
  const [aboutImage, setAboutImage] = useState<string | null>(null);
  const [uploadingAbout, setUploadingAbout] = useState(false);
  const [heroImage, setHeroImage] = useState<string | null>(null);
  const [uploadingHero, setUploadingHero] = useState(false);
  const [marqueeText, setMarqueeText] = useState('New Collection · Handmade in Nigeria · Made to Order');
  const [heroError, setHeroError] = useState('');
  const [featuredError, setFeaturedError] = useState('');
  // featuredOrder stores product ids in display order, persisted via featured_position
  const [featuredOrder, setFeaturedOrder] = useState<number[]>([]);
  const [newCollectionTitle, setNewCollectionTitle] = useState('New Collection');
  const [newCollectionIds, setNewCollectionIds] = useState<number[]>([]);
  const [newCollectionError, setNewCollectionError] = useState('');
  const [newCollectionSearch, setNewCollectionSearch] = useState('');

  const fetchData = useCallback(async () => {
    const [{ data: prods }, { data: setting }, { data: ncTitle }, { data: ncIds }, { data: marquee }, { data: hero }] = await Promise.all([
      supabaseAuth.from('products').select('id, name, price, featured, featured_position, product_images(url)').eq('available', true).order('name'),
      supabaseAuth.from('site_settings').select('value').eq('key', 'about_image_url').single(),
      supabaseAuth.from('site_settings').select('value').eq('key', 'new_collection_title').single(),
      supabaseAuth.from('site_settings').select('value').eq('key', 'new_collection_product_ids').single(),
      supabaseAuth.from('site_settings').select('value').eq('key', 'marquee_text').single(),
      supabaseAuth.from('site_settings').select('value').eq('key', 'hero_image_url').single(),
    ]);
    const loadedProducts = prods || [];
    setProducts(loadedProducts);
    setFeaturedOrder(
      loadedProducts
        .filter(p => p.featured)
        .sort((a, b) => (a.featured_position ?? 999) - (b.featured_position ?? 999))
        .map(p => p.id),
    );
    setAboutImage(setting?.value ?? null);
    setNewCollectionTitle(ncTitle?.value ?? 'New Collection');
    setNewCollectionIds(ncIds?.value ? JSON.parse(ncIds.value) : []);
    if (marquee?.value) setMarqueeText(marquee.value);
    setHeroImage(hero?.value ?? null);
  }, []);

  useEffect(() => {
    getSession().then(s => {
      if (!s) { router.push('/admin/login'); return; }
      fetchData();
    });
  }, [router, fetchData]);

  const handleHeroImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingHero(true);

    let urlData: { publicUrl: string };
    try {
      urlData = { publicUrl: (await uploadSizedImage(supabaseAuth, file)).url };
    } catch (uploadError) {
      toast(`Upload failed: ${uploadError instanceof Error ? uploadError.message : 'please try again'}`, 'error');
      setUploadingHero(false);
      return;
    }
    const res = await fetch('/api/admin/site-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'hero_image_url', value: urlData.publicUrl }),
    });

    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Saved to storage but failed to update database: ${error}`, 'error');
      setUploadingHero(false);
      return;
    }

    setHeroImage(urlData.publicUrl);
    setUploadingHero(false);
    setSavedMsg('Saved!');
    setSavedMsgSection('hero');
    setTimeout(() => { setSavedMsg(''); setSavedMsgSection(''); }, 2000);
  };

  const removeHeroImage = async () => {
    const res = await fetch('/api/admin/site-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'hero_image_url', value: null }),
    });
    if (!res.ok) {
      toast('Failed to remove the image. Please try again.', 'error');
      return;
    }
    if (heroImage) {
      await removeImageByUrl(supabaseAuth, heroImage);
    }
    setHeroImage(null);
  };

  const saveMarquee = async () => {
    const res = await fetch('/api/admin/site-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'marquee_text', value: marqueeText.trim() }),
    });
    if (!res.ok) {
      setHeroError('Save failed. Please try again.');
      setTimeout(() => setHeroError(''), 3000);
      return;
    }
    setSavedMsg('Saved!');
    setSavedMsgSection('hero');
    setTimeout(() => { setSavedMsg(''); setSavedMsgSection(''); }, 2000);
  };

  const handleAboutImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAbout(true);

    let publicUrl: string;
    try {
      publicUrl = (await uploadSizedImage(supabaseAuth, file)).url;
    } catch (uploadError) {
      toast(`Upload failed: ${uploadError instanceof Error ? uploadError.message : 'please try again'}`, 'error');
      setUploadingAbout(false);
      return;
    }

    const res = await fetch('/api/admin/site-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'about_image_url', value: publicUrl }),
    });

    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Saved to storage but failed to update database: ${error}`, 'error');
      setUploadingAbout(false);
      return;
    }

    setAboutImage(publicUrl);
    setUploadingAbout(false);
    setSavedMsg('Saved!');
    setSavedMsgSection('about');
    setTimeout(() => { setSavedMsg(''); setSavedMsgSection(''); }, 2000);
  };

  const removeAboutImage = async () => {
    // Clear the DB reference first — if this fails, the file stays and the
    // About page keeps working. Storage cleanup only happens after.
    const res = await fetch('/api/admin/site-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'about_image_url', value: null }),
    });
    if (!res.ok) {
      toast('Failed to remove the image. Please try again.', 'error');
      return;
    }
    if (aboutImage) {
      const removeError = await removeImageByUrl(supabaseAuth, aboutImage);
      if (removeError) console.error('Storage delete error:', removeError);
    }
    setAboutImage(null);
  };

  const toggleFeatured = async (productId: number, current: boolean) => {
    const featured = products.filter(p => p.featured).length;
    if (!current && featured >= 8) {
      setFeaturedError('Maximum 8 featured products. Remove one first.');
      setTimeout(() => setFeaturedError(''), 3000);
      return;
    }
    const res = await fetch('/api/admin/products', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [productId], featured: !current }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      setFeaturedError(`Save failed: ${error}`);
      setTimeout(() => setFeaturedError(''), 3000);
      return;
    }
    setProducts(prev => prev.map(p => p.id === productId ? { ...p, featured: !current } : p));
    const newOrder = !current
      ? [...featuredOrder, productId]
      : featuredOrder.filter(id => id !== productId);
    setFeaturedOrder(newOrder);
    persistFeaturedOrder(newOrder);
    setSavedMsg('Saved!');
    setSavedMsgSection('featured');
    setTimeout(() => { setSavedMsg(''); setSavedMsgSection(''); }, 2000);
  };

  const persistFeaturedOrder = async (order: number[]) => {
    const res = await fetch('/api/admin/products', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ featuredPositions: order.map((id, i) => ({ id, position: i })) }),
    });
    if (!res.ok) {
      setFeaturedError('Failed to save the order. Please try again.');
      setTimeout(() => setFeaturedError(''), 3000);
      return false;
    }
    return true;
  };

  const moveFeatured = async (index: number, direction: -1 | 1) => {
    const newOrder = [...featuredOrder];
    const swapIdx = index + direction;
    if (swapIdx < 0 || swapIdx >= newOrder.length) return;
    [newOrder[index], newOrder[swapIdx]] = [newOrder[swapIdx], newOrder[index]];
    const ok = await persistFeaturedOrder(newOrder);
    if (ok) setFeaturedOrder(newOrder);
  };

  const featuredProducts = featuredOrder
    .map(id => products.find(p => p.id === id))
    .filter((p): p is Product => p !== undefined && p.featured);

  const saveNewCollection = async () => {
    const [r1, r2] = await Promise.all([
      fetch('/api/admin/site-settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'new_collection_title', value: newCollectionTitle }) }),
      fetch('/api/admin/site-settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'new_collection_product_ids', value: JSON.stringify(newCollectionIds) }) }),
    ]);
    if (!r1.ok || !r2.ok) {
      setNewCollectionError('Save failed. Please try again.');
      setTimeout(() => setNewCollectionError(''), 3000);
      return;
    }
    setSavedMsg('Saved!');
    setSavedMsgSection('new_collection');
    setTimeout(() => { setSavedMsg(''); setSavedMsgSection(''); }, 2000);
  };

  const toggleNewCollection = (productId: number) => {
    setNewCollectionIds(prev => {
      if (prev.includes(productId)) return prev.filter(id => id !== productId);
      if (prev.length >= 8) {
        setNewCollectionError('Maximum 8 products. Remove one first.');
        setTimeout(() => setNewCollectionError(''), 3000);
        return prev;
      }
      return [...prev, productId];
    });
  };

  const moveNewCollection = (index: number, direction: -1 | 1) => {
    setNewCollectionIds(prev => {
      const next = [...prev];
      const swapIdx = index + direction;
      if (swapIdx < 0 || swapIdx >= next.length) return prev;
      [next[index], next[swapIdx]] = [next[swapIdx], next[index]];
      return next;
    });
  };

  const newCollectionProducts = newCollectionIds.map(id => products.find(p => p.id === id)).filter((p): p is Product => p !== undefined);

  const saved = (section: typeof savedMsgSection) =>
    savedMsg && savedMsgSection === section ? <span role="status" className="adm-good">Saved</span> : null;

  // One image setting: preview, upload/replace and remove.
  const imageSetting = (opts: {
    image: string | null; alt: string; uploading: boolean;
    onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void; onRemove: () => void; hint: string;
  }) => (
    <div className="adm-image-setting">
      <div className="adm-photo-frame">
        {opts.image ? (
          /* eslint-disable-next-line @next/next/no-img-element -- admin preview straight from storage */
          <img src={opts.image} alt={opts.alt} />
        ) : (
          <span className="adm-help">No image</span>
        )}
        {opts.uploading && (
          <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(250,247,244,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <span role="status">Uploading…</span>
          </div>
        )}
      </div>
      <div style={{ flex: '1 1 200px', minWidth: 0 }}>
        <div className="adm-row-actions">
          <label className="adm-btn adm-btn--secondary adm-upload">
            <input type="file" accept="image/*" onChange={opts.onUpload} />
            {opts.image ? 'Replace image' : 'Upload image'}
          </label>
          {opts.image && <button type="button" className="adm-btn adm-btn--danger" onClick={opts.onRemove}>Remove</button>}
        </div>
        <p className="adm-help" style={{ marginTop: '0.75rem' }}>{opts.hint}</p>
      </div>
    </div>
  );

  return (
    <div className="adm-page">
      <PageHeader title="Content" subtitle="Images, text and product picks shown on the homepage and About page." />

      {/* Homepage Hero & Marquee */}
      <section className="adm-card adm-card--pad adm-section" aria-labelledby="content-hero">
        <div className="adm-panel-section-head">
          <h2 id="content-hero" className="adm-section-title" style={{ marginBottom: 0 }}>Homepage hero and marquee</h2>
          {saved('hero')}
        </div>
        <p className="adm-help" style={{ marginBottom: '1rem' }}>
          The large editorial image on the right side of the homepage hero, and the scrolling
          gold text strip underneath it.
        </p>
        {heroError && <p role="alert" className="adm-bad" style={{ marginBottom: '0.75rem' }}>{heroError}</p>}

        {imageSetting({
          image: heroImage, alt: 'Homepage hero', uploading: uploadingHero,
          onUpload: handleHeroImageUpload, onRemove: removeHeroImage,
          hint: 'Recommended: tall portrait image (fills the right half of the hero).',
        })}

        <div style={{ marginTop: '1.25rem' }}>
          <label className="adm-label" htmlFor="content-marquee">Marquee text</label>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input
              id="content-marquee"
              className="adm-input"
              style={{ flex: '1 1 260px', width: 'auto' }}
              value={marqueeText}
              onChange={e => setMarqueeText(e.target.value)}
              placeholder="New Collection · Handmade in Nigeria · Made to Order"
            />
            <button type="button" className="adm-btn adm-btn--primary" onClick={saveMarquee}>Save text</button>
          </div>
          <p className="adm-help" style={{ marginTop: '0.5rem' }}>
            Separate phrases with &quot;·&quot;. The text repeats in a continuous scroll on the homepage.
          </p>
        </div>
      </section>

      {/* New Collection */}
      <section className="adm-card adm-card--pad adm-section" aria-labelledby="content-new">
        <div className="adm-panel-section-head">
          <h2 id="content-new" className="adm-section-title" style={{ marginBottom: 0 }}>First homepage section</h2>
          {saved('new_collection')}
        </div>
        <p className="adm-help" style={{ marginBottom: '1rem' }}>
          The first product section on the homepage (under the hero, labeled &quot;Just Arrived&quot;). Set its title and
          select up to 8 products. Currently selected {newCollectionProducts.length} product{newCollectionProducts.length !== 1 ? 's' : ''}.
          If no products are selected, the section is hidden on the homepage. Changes here are not live until you press Save.
        </p>
        {newCollectionError && <p role="alert" className="adm-bad" style={{ marginBottom: '0.75rem' }}>{newCollectionError}</p>}

        <div style={{ marginBottom: '1.25rem', maxWidth: '420px' }}>
          <label className="adm-label" htmlFor="content-new-title">Section title</label>
          <input id="content-new-title" className="adm-input" value={newCollectionTitle} onChange={e => setNewCollectionTitle(e.target.value)} />
        </div>

        <OrderedProducts label="Currently selected, in order" products={newCollectionProducts} onMove={moveNewCollection} onRemove={toggleNewCollection} />

        <p className="adm-label">Choose products</p>
        <ProductPickGrid
          products={products}
          isSelected={id => newCollectionIds.includes(id)}
          onToggle={toggleNewCollection}
          search={newCollectionSearch}
          onSearch={setNewCollectionSearch}
          searchLabel="Search products for the first homepage section"
        />

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
          <button type="button" className="adm-btn adm-btn--primary" onClick={saveNewCollection}>Save</button>
        </div>
      </section>

      {/* Best Sellers */}
      <section className="adm-card adm-card--pad adm-section" aria-labelledby="content-best">
        <div className="adm-panel-section-head">
          <h2 id="content-best" className="adm-section-title" style={{ marginBottom: 0 }}>Best sellers</h2>
          {saved('featured')}
        </div>
        <p className="adm-help" style={{ marginBottom: '1rem' }}>
          The second product section on the homepage (labeled &quot;Customer Favourites&quot;). Select up to 8 products.
          Currently selected {featuredProducts.length} product{featuredProducts.length !== 1 ? 's' : ''}. Each change here is saved straight away.
        </p>
        {featuredError && <p role="alert" className="adm-bad" style={{ marginBottom: '0.75rem' }}>{featuredError}</p>}

        <OrderedProducts label="Currently featured, in order" products={featuredProducts} onMove={moveFeatured} onRemove={id => toggleFeatured(id, true)} />

        <p className="adm-label">Choose products</p>
        <ProductPickGrid
          products={products}
          isSelected={id => !!products.find(p => p.id === id)?.featured}
          onToggle={id => toggleFeatured(id, !!products.find(p => p.id === id)?.featured)}
        />
      </section>

      {/* About Page Image */}
      <section className="adm-card adm-card--pad adm-section" aria-labelledby="content-about">
        <div className="adm-panel-section-head">
          <h2 id="content-about" className="adm-section-title" style={{ marginBottom: 0 }}>About page image</h2>
          {saved('about')}
        </div>
        <p className="adm-help" style={{ marginBottom: '1rem' }}>
          Shown on the About page (&quot;Our Story&quot;), next to the &quot;The woman behind Bloomingdew&quot; text. Not on the homepage.
        </p>
        {imageSetting({
          image: aboutImage, alt: 'About page', uploading: uploadingAbout,
          onUpload: handleAboutImageUpload, onRemove: removeAboutImage,
          hint: 'Recommended: portrait orientation (4:5 ratio).',
        })}
      </section>
    </div>
  );
}
