'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSession, supabaseAuth } from '../../../lib/supabase-admin';
import { toast } from '../../../components/Toast';
import { useAdminCounts } from '../../../components/admin/AdminShell';
import { PageHeader } from '../../../components/admin/ui';

// Destination-based tax rates (percent per shipping country). Must mirror the
// checkout's country dropdown.
const TAX_COUNTRIES = ['Nigeria', 'United Kingdom', 'United States', 'Canada', 'Australia', 'France', 'Germany', 'Ghana', 'Other'];

// Shop settings that used to sit on the dashboard: the low-stock alert level
// and the tax rates. Same keys, same endpoint, same rules as before.
export default function AdminSettingsPage() {
  const router = useRouter();
  const { counts, refresh } = useAdminCounts();

  // null until the admin types: the saved value from the server shows meanwhile.
  const [thresholdDraft, setThresholdDraft] = useState<string | null>(null);
  const lowStockThreshold = thresholdDraft ?? (counts ? String(counts.lowStockThreshold) : '3');
  const [thresholdSaved, setThresholdSaved] = useState(false);

  const [taxRates, setTaxRates] = useState<Record<string, string>>({});
  const [taxSaved, setTaxSaved] = useState(false);
  const [taxError, setTaxError] = useState('');

  useEffect(() => {
    getSession().then(async session => {
      if (!session) { router.push('/admin/login'); return; }
      try {
        const { data } = await supabaseAuth
          .from('site_settings').select('value').eq('key', 'tax_rates').maybeSingle();
        if (data?.value) {
          const parsed = JSON.parse(data.value);
          const asStrings: Record<string, string> = {};
          for (const [country, rate] of Object.entries(parsed)) asStrings[country] = String(rate);
          setTaxRates(asStrings);
        }
      } catch {
        // Tax card just starts empty.
      }
    });
  }, [router]);

  const saveThreshold = async () => {
    const res = await fetch('/api/admin/site-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'low_stock_threshold', value: lowStockThreshold }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      toast(`Failed to save: ${error}`, 'error');
      return;
    }
    setThresholdSaved(true);
    setTimeout(() => setThresholdSaved(false), 2000);
    // The stock numbers on Today and in the menu follow the new level.
    refresh();
  };

  const saveTaxRates = async () => {
    setTaxError('');
    const clean: Record<string, number> = {};
    for (const [country, value] of Object.entries(taxRates)) {
      if (value === '' || value === null) continue;
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0 || n > 50) {
        setTaxError(`"${value}" isn't a valid percentage for ${country} (0–50).`);
        return;
      }
      if (n > 0) clean[country] = n;
    }
    const res = await fetch('/api/admin/site-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'tax_rates', value: JSON.stringify(clean) }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: 'Unknown error' }));
      setTaxError(error || 'Save failed.');
      return;
    }
    setTaxSaved(true);
    setTimeout(() => setTaxSaved(false), 2000);
  };

  const saved = <span role="status" style={{ color: 'var(--adm-green)', fontWeight: 500 }}>Saved</span>;

  return (
    <div className="adm-page adm-page--narrow">
      <PageHeader title="Settings" subtitle="Stock alerts and tax rates." />

      <section className="adm-card adm-card--pad adm-section" aria-labelledby="settings-stock">
        <h2 id="settings-stock" className="adm-section-title">Low-stock alert</h2>
        <p className="adm-help" style={{ marginBottom: '1rem' }}>
          Ready-to-wear sizes at or below this number show up on Today as running low.
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <label htmlFor="low-stock-threshold">Alert me when a size has</label>
          <input
            id="low-stock-threshold"
            className="adm-input adm-input--num"
            style={{ width: '5rem' }}
            type="number" inputMode="numeric" min={0} max={1000}
            value={lowStockThreshold}
            onChange={e => setThresholdDraft(e.target.value)}
          />
          <span>or fewer left</span>
          <button type="button" className="adm-btn adm-btn--primary" onClick={saveThreshold}>Save</button>
          {thresholdSaved && saved}
        </div>
      </section>

      <section className="adm-card adm-card--pad adm-section" aria-labelledby="settings-tax">
        <h2 id="settings-tax" className="adm-section-title">Tax rates</h2>
        <p className="adm-help" style={{ marginBottom: '1rem' }}>
          Charged at checkout based on the customer&apos;s shipping country, on top of the
          (discounted) subtotal. Leave a country empty or 0 to charge no tax there.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))', gap: '0.5rem 1.5rem', marginBottom: '1rem' }}>
          {TAX_COUNTRIES.map(country => (
            <div key={country} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <label htmlFor={`tax-${country}`} style={{ flex: 1, minWidth: 0 }}>{country}</label>
              <input
                id={`tax-${country}`}
                className="adm-input adm-input--num"
                style={{ width: '5.5rem' }}
                type="number" inputMode="decimal" min={0} max={50} step={0.5}
                value={taxRates[country] ?? ''}
                onChange={e => setTaxRates(prev => ({ ...prev, [country]: e.target.value }))}
                placeholder="0"
              />
              <span aria-hidden="true">%</span>
            </div>
          ))}
        </div>
        {taxError && <p role="alert" style={{ color: 'var(--adm-red)', marginBottom: '0.75rem' }}>{taxError}</p>}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button type="button" className="adm-btn adm-btn--primary" onClick={saveTaxRates}>Save tax rates</button>
          {taxSaved && saved}
        </div>
      </section>
    </div>
  );
}
