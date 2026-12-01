'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { getSession } from '../../../lib/supabase-admin';
import { toast } from '../../../components/Toast';
import { PageHeader, EmptyState, Notice, SkeletonRows } from '../../../components/admin/ui';

type Discount = {
  id: string;
  code: string;
  type: 'percent' | 'fixed';
  value: number;
  min_subtotal: number;
  starts_at: string | null;
  expires_at: string | null;
  max_uses: number | null;
  use_count: number;
  active: boolean;
  created_at: string;
};

const emptyForm = {
  code: '', type: 'percent' as 'percent' | 'fixed', value: '',
  min_subtotal: '', starts_at: '', expires_at: '', max_uses: '',
};

export default function DiscountsPage() {
  const router = useRouter();
  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const [loadError, setLoadError] = useState('');

  const fetchDiscounts = useCallback(async () => {
    const res = await fetch('/api/admin/discounts').catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (res && res.ok) {
      setDiscounts(data.discounts || []);
      setLoadError('');
    } else {
      // Say so rather than show "no codes yet" when the list simply didn't load.
      setLoadError(`Could not load discount codes${data.error ? `: ${data.error}` : '.'}`);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    getSession().then(s => {
      if (!s) { router.push('/admin/login'); return; }
      fetchDiscounts();
    });
  }, [router, fetchDiscounts]);

  const createDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await fetch('/api/admin/discounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: form.code,
        type: form.type,
        value: Number(form.value),
        min_subtotal: form.min_subtotal ? Number(form.min_subtotal) : 0,
        starts_at: form.starts_at ? new Date(form.starts_at).toISOString() : null,
        expires_at: form.expires_at ? new Date(form.expires_at).toISOString() : null,
        max_uses: form.max_uses ? Number(form.max_uses) : null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { toast(data.error || 'Could not create the code.', 'error'); return; }
    setForm(emptyForm);
    setDiscounts(prev => [data.discount, ...prev]);
  };

  const toggleActive = async (d: Discount) => {
    const res = await fetch('/api/admin/discounts', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: d.id, active: !d.active }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast(data.error || 'Could not update the code.', 'error'); return; }
    setDiscounts(prev => prev.map(x => x.id === d.id ? data.discount : x));
  };

  const deleteDiscount = async (d: Discount) => {
    if (!confirm(`Delete code ${d.code}? This cannot be undone.`)) return;
    const res = await fetch('/api/admin/discounts', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: d.id }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast(data.error || 'Could not delete the code.', 'error'); return; }
    setDiscounts(prev => prev.filter(x => x.id !== d.id));
  };

  const fmtWindow = (d: Discount) => {
    const fmt = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    if (!d.starts_at && !d.expires_at) return 'Always';
    if (d.starts_at && d.expires_at) return `${fmt(d.starts_at)} – ${fmt(d.expires_at)}`;
    if (d.starts_at) return `From ${fmt(d.starts_at)}`;
    return `Until ${fmt(d.expires_at!)}`;
  };

  return (
    <div className="adm-page">
      <PageHeader title="Discount codes" subtitle="Promotional codes customers can apply at checkout." />

      <section className="adm-card adm-card--pad adm-section" aria-labelledby="new-code">
        <h2 id="new-code" className="adm-section-title">New code</h2>
        <form onSubmit={createDiscount}>
          <div className="adm-form-grid" style={{ marginBottom: '1rem' }}>
            <div>
              <label className="adm-label" htmlFor="dc-code">Code *</label>
              <input id="dc-code" required className="adm-input" value={form.code} autoCapitalize="characters" autoCorrect="off"
                onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="WELCOME10" />
            </div>
            <div>
              <label className="adm-label" htmlFor="dc-type">Type *</label>
              <select id="dc-type" className="adm-select" value={form.type}
                onChange={e => setForm({ ...form, type: e.target.value as 'percent' | 'fixed' })}>
                <option value="percent">Percent off</option>
                <option value="fixed">Fixed amount (USD)</option>
              </select>
            </div>
            <div>
              <label className="adm-label" htmlFor="dc-value">{form.type === 'percent' ? 'Percent *' : 'Amount (USD) *'}</label>
              <input id="dc-value" required type="number" inputMode="decimal" min="0.01" step="0.01" max={form.type === 'percent' ? 100 : undefined}
                className="adm-input" value={form.value}
                onChange={e => setForm({ ...form, value: e.target.value })}
                placeholder={form.type === 'percent' ? '10' : '10.00'} />
            </div>
            <div>
              <label className="adm-label" htmlFor="dc-min">Minimum subtotal (USD)</label>
              <input id="dc-min" type="number" inputMode="decimal" min="0" step="0.01" className="adm-input" value={form.min_subtotal}
                onChange={e => setForm({ ...form, min_subtotal: e.target.value })} placeholder="0" />
            </div>
            <div>
              <label className="adm-label" htmlFor="dc-starts">Starts (optional)</label>
              <input id="dc-starts" type="datetime-local" className="adm-input" value={form.starts_at}
                onChange={e => setForm({ ...form, starts_at: e.target.value })} />
            </div>
            <div>
              <label className="adm-label" htmlFor="dc-expires">Expires (optional)</label>
              <input id="dc-expires" type="datetime-local" className="adm-input" value={form.expires_at}
                onChange={e => setForm({ ...form, expires_at: e.target.value })} />
            </div>
            <div>
              <label className="adm-label" htmlFor="dc-max">Maximum uses (optional)</label>
              <input id="dc-max" type="number" inputMode="numeric" min="1" step="1" className="adm-input" value={form.max_uses}
                onChange={e => setForm({ ...form, max_uses: e.target.value })} placeholder="Unlimited" />
            </div>
          </div>
          <button type="submit" className="adm-btn adm-btn--primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create code'}
          </button>
        </form>
      </section>

      {loadError ? (
        <Notice tone="error" action={<button type="button" className="adm-btn adm-btn--secondary" onClick={fetchDiscounts}>Try again</button>}>
          {loadError}
        </Notice>
      ) : (
        <div className="adm-table-wrap">
          {loading ? <SkeletonRows rows={4} /> : discounts.length === 0 ? (
            <EmptyState title="No discount codes yet">Create your first code above.</EmptyState>
          ) : (
            <table className="adm-table adm-table--static adm-table--stack adm-table--stack-lg">
              <thead>
                <tr>
                  <th>Code</th>
                  <th style={{ width: '9%' }}>Discount</th>
                  <th style={{ width: '12%' }}>Min subtotal</th>
                  <th style={{ width: '20%' }}>When</th>
                  <th style={{ width: '13%' }}>Uses</th>
                  <th style={{ width: '104px' }}>Status</th>
                  <th style={{ width: '212px' }}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {discounts.map(d => (
                  <tr key={d.id} data-dim={!d.active}>
                    <td className="adm-td-main"><span className="adm-wrap" style={{ fontWeight: 600, letterSpacing: '0.06em' }}>{d.code}</span></td>
                    <td data-label="Discount" className="adm-num">{d.type === 'percent' ? `${Number(d.value)}%` : `$${Number(d.value).toFixed(2)}`}</td>
                    <td data-label="Min subtotal" className="adm-num">{Number(d.min_subtotal) > 0 ? `$${Number(d.min_subtotal).toFixed(2)}` : 'None'}</td>
                    <td data-label="When">{fmtWindow(d)}</td>
                    <td data-label="Uses" className="adm-num">{d.use_count} of {d.max_uses ?? 'unlimited'}</td>
                    <td><span className="adm-pill" data-tone={d.active ? 'good' : 'waiting'}>{d.active ? 'Active' : 'Inactive'}</span></td>
                    <td className="adm-td-actions">
                      <span className="adm-row-actions">
                        <button type="button" className="adm-btn adm-btn--secondary" onClick={() => toggleActive(d)}>
                          {d.active ? 'Deactivate' : 'Activate'}
                        </button>
                        <button type="button" className="adm-btn adm-btn--danger" onClick={() => deleteDiscount(d)} aria-label={`Delete code ${d.code}`}>Delete</button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
