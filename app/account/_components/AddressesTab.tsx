'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import PhoneInput from '../../../components/PhoneInput';
import { JOST, PLAYFAIR, card, eyebrow, errorText, fieldInput, fieldLabel, primaryButton, secondaryButton, textButton } from './styles';

export type Address = {
  id: string;
  label: string | null;
  first_name: string | null;
  last_name: string | null;
  address: string | null;
  apartment: string | null;
  city: string | null;
  postcode: string | null;
  country: string | null;
  phone: string | null;
  is_default: boolean;
};

type AddressForm = {
  label: string; first_name: string; last_name: string; address: string;
  apartment: string; city: string; postcode: string; country: string; phone: string;
};

const EMPTY_FORM: AddressForm = { label: 'Home', first_name: '', last_name: '', address: '', apartment: '', city: '', postcode: '', country: 'Nigeria', phone: '' };
const LABELS = ['Home', 'Work', 'Other'];
// The same list the checkout offers, so a saved address can prefill it.
const COUNTRIES = ['Nigeria', 'United Kingdom', 'United States', 'Canada', 'Australia', 'France', 'Germany', 'Ghana', 'Other'];

const toForm = (a: Address): AddressForm => ({
  label: a.label || 'Home', first_name: a.first_name || '', last_name: a.last_name || '', address: a.address || '',
  apartment: a.apartment || '', city: a.city || '', postcode: a.postcode || '', country: a.country || 'Nigeria', phone: a.phone || '',
});

// One form for both adding and editing. Only one is ever open at a time, so
// the field ids stay unique.
function AddressFormCard({ title, initial, saving, error, onSave, onCancel }: {
  title: string;
  initial: AddressForm;
  saving: boolean;
  error: string;
  onSave: (form: AddressForm) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<AddressForm>(initial);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const set = (patch: Partial<AddressForm>) => setForm(prev => ({ ...prev, ...patch }));
  // A saved address from elsewhere keeps its own label and country.
  const labels = LABELS.includes(form.label) ? LABELS : [form.label, ...LABELS];
  const countries = COUNTRIES.includes(form.country) ? COUNTRIES : [form.country, ...COUNTRIES];

  // The form replaces what was tapped, so move focus (and the screen reader)
  // to it. The heading rather than a field: no keyboard springs open on a phone.
  useEffect(() => { headingRef.current?.focus(); }, []);

  return (
    <form
      onSubmit={e => { e.preventDefault(); onSave(form); }}
      style={{ ...card, gridColumn: '1 / -1' }}
    >
      <h3 ref={headingRef} tabIndex={-1} style={{ fontFamily: PLAYFAIR, fontSize: '1.1rem', fontWeight: 500, color: '#2C2C2C', marginBottom: '1.5rem', outline: 'none' }}>{title}</h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div>
          <label htmlFor="address-label" style={fieldLabel}>Label</label>
          <select id="address-label" style={fieldInput} value={form.label} onChange={e => set({ label: e.target.value })}>
            {labels.map(l => <option key={l}>{l}</option>)}
          </select>
        </div>
        <div className="form-row">
          <div>
            <label htmlFor="address-first-name" style={fieldLabel}>First Name</label>
            <input id="address-first-name" autoComplete="given-name" style={fieldInput} value={form.first_name} onChange={e => set({ first_name: e.target.value })} />
          </div>
          <div>
            <label htmlFor="address-last-name" style={fieldLabel}>Last Name</label>
            <input id="address-last-name" autoComplete="family-name" style={fieldInput} value={form.last_name} onChange={e => set({ last_name: e.target.value })} />
          </div>
        </div>
        <div>
          <label htmlFor="address-line" style={fieldLabel}>Address</label>
          <input id="address-line" required autoComplete="address-line1" style={fieldInput} value={form.address} onChange={e => set({ address: e.target.value })} placeholder="123 Example Street" />
        </div>
        <div>
          <label htmlFor="address-apartment" style={fieldLabel}>Apartment / Suite (optional)</label>
          <input id="address-apartment" autoComplete="address-line2" style={fieldInput} value={form.apartment} onChange={e => set({ apartment: e.target.value })} />
        </div>
        <div className="form-row">
          <div>
            <label htmlFor="address-city" style={fieldLabel}>City</label>
            <input id="address-city" required autoComplete="address-level2" style={fieldInput} value={form.city} onChange={e => set({ city: e.target.value })} placeholder="Lagos" />
          </div>
          <div>
            <label htmlFor="address-postcode" style={fieldLabel}>Postal Code</label>
            <input id="address-postcode" autoComplete="postal-code" autoCapitalize="characters" style={fieldInput} value={form.postcode} onChange={e => set({ postcode: e.target.value })} placeholder="100001" />
          </div>
        </div>
        <div>
          <label htmlFor="address-country" style={fieldLabel}>Country</label>
          <select id="address-country" autoComplete="country-name" style={fieldInput} value={form.country} onChange={e => set({ country: e.target.value })}>
            {countries.map(c => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="address-phone" style={fieldLabel}>Phone</label>
          <PhoneInput id="address-phone" value={form.phone} onChange={phone => set({ phone })} inputStyle={fieldInput} />
        </div>
        {error && <p role="alert" style={errorText}>{error}</p>}
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="submit" disabled={saving || !form.address.trim() || !form.city.trim()} style={{ ...primaryButton, flex: '1 1 160px' }}>
            {saving ? 'Saving...' : 'Save Address'}
          </button>
          <button type="button" onClick={onCancel} disabled={saving} style={secondaryButton}>Cancel</button>
        </div>
      </div>
    </form>
  );
}

export default function AddressesTab({ userId, addresses, setAddresses, loadError }: {
  userId: string;
  addresses: Address[];
  setAddresses: React.Dispatch<React.SetStateAction<Address[]>>;
  loadError: string;
}) {
  // 'new', an address id, or nothing open. One form at a time.
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // An error from Remove / Set as default, shown on the card it belongs to.
  const [cardError, setCardError] = useState<{ id: string; message: string } | null>(null);

  const open = (target: string | null) => {
    setEditing(target);
    setFormError('');
    setConfirmRemove(null);
    setCardError(null);
  };

  const save = async (form: AddressForm) => {
    setSaving(true);
    setFormError('');
    if (editing === 'new') {
      const { data, error } = await supabase.from('addresses')
        .insert({ ...form, user_id: userId, is_default: addresses.length === 0 })
        .select().single();
      if (error) setFormError(`We could not save this address. ${error.message}`);
      else {
        if (data) setAddresses(prev => [...prev, data as Address]);
        setEditing(null);
      }
    } else if (editing) {
      // user_id in the filter is belt and braces: row-level security already
      // limits the update to the customer's own rows.
      const { data, error } = await supabase.from('addresses')
        .update(form).eq('id', editing).eq('user_id', userId)
        .select().maybeSingle();
      if (error) setFormError(`We could not save your changes. ${error.message}`);
      else if (!data) setFormError('This address no longer exists. Close this form and add it again.');
      else {
        setAddresses(prev => prev.map(a => (a.id === editing ? (data as Address) : a)));
        setEditing(null);
      }
    }
    setSaving(false);
  };

  const remove = async (id: string) => {
    setBusyId(id);
    setCardError(null);
    const { error } = await supabase.from('addresses').delete().eq('id', id).eq('user_id', userId);
    setBusyId(null);
    if (error) { setCardError({ id, message: `We could not remove this address. ${error.message}` }); return; }
    setConfirmRemove(null);
    setAddresses(prev => prev.filter(a => a.id !== id));
  };

  const setDefault = async (id: string) => {
    setBusyId(id);
    setCardError(null);
    const failed = (message: string) => { setBusyId(null); setCardError({ id, message: `We could not change your default address. ${message}` }); };
    const { error: clearError } = await supabase.from('addresses').update({ is_default: false }).eq('user_id', userId);
    if (clearError) return failed(clearError.message);
    const { error: setError } = await supabase.from('addresses').update({ is_default: true }).eq('id', id).eq('user_id', userId);
    if (setError) return failed(setError.message);
    setBusyId(null);
    setAddresses(prev => prev.map(a => ({ ...a, is_default: a.id === id })));
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', gap: '1rem' }}>
        <p style={{ fontFamily: JOST, fontSize: '0.9rem', fontWeight: 300, color: '#5C5450' }}>
          {addresses.length} saved address{addresses.length !== 1 ? 'es' : ''}
        </p>
        {editing !== 'new' && (
          <button type="button" onClick={() => open('new')} style={{ ...primaryButton, minHeight: '44px', padding: '0 1.2rem', flexShrink: 0 }}>
            + Add Address
          </button>
        )}
      </div>

      {loadError && <p role="alert" style={{ ...errorText, marginBottom: '1rem' }}>{loadError}</p>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))', gap: '1rem' }}>
        {editing === 'new' && (
          <AddressFormCard title="New Address" initial={EMPTY_FORM} saving={saving} error={formError} onSave={save} onCancel={() => open(null)} />
        )}

        {addresses.map(addr => {
          const name = addr.label || 'saved';
          if (editing === addr.id) {
            // Edited in place, so the form opens where the customer tapped.
            return (
              <AddressFormCard key={addr.id} title={`Edit ${name} address`} initial={toForm(addr)} saving={saving} error={formError} onSave={save} onCancel={() => open(null)} />
            );
          }
          const busy = busyId === addr.id;
          return (
            <div key={addr.id} style={{ border: `1px solid ${addr.is_default ? '#C9A882' : '#E8DDD3'}`, padding: '1.25rem 1.25rem 0.75rem', backgroundColor: '#FFFFFF', display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <p className="wrap-anywhere" style={eyebrow}>{addr.label}</p>
                {addr.is_default && (
                  // Darker than the gold border: gold on white is too faint to read at this size.
                  <span style={{ fontFamily: JOST, fontSize: '0.75rem', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#5C5450', flexShrink: 0 }}>Default</span>
                )}
              </div>
              <p className="wrap-anywhere" style={{ fontFamily: JOST, fontSize: '0.95rem', color: '#2C2C2C', marginBottom: '0.25rem' }}>{addr.first_name} {addr.last_name}</p>
              <p className="wrap-anywhere" style={{ fontFamily: JOST, fontSize: '0.9rem', fontWeight: 300, color: '#5C5450', lineHeight: 1.6 }}>
                {addr.address}
                {addr.apartment && <>, {addr.apartment}</>}
                <br />
                {[addr.city, addr.postcode].filter(Boolean).join(' ')}{addr.country ? `, ${addr.country}` : ''}
                {addr.phone && <><br />{addr.phone}</>}
              </p>

              {cardError?.id === addr.id && <p role="alert" style={{ ...errorText, marginTop: '0.75rem' }}>{cardError.message}</p>}

              {confirmRemove === addr.id ? (
                <div role="group" aria-label={`Remove ${name} address?`} style={{ marginTop: 'auto', paddingTop: '0.75rem' }}>
                  <p style={{ fontFamily: JOST, fontSize: '0.9rem', color: '#2C2C2C' }}>Remove this address?</p>
                  <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
                    <button type="button" disabled={busy} onClick={() => remove(addr.id)} style={{ ...textButton, color: '#C0392B' }}>
                      {busy ? 'Removing...' : 'Yes, remove'}
                    </button>
                    <button type="button" disabled={busy} onClick={() => { setConfirmRemove(null); setCardError(null); }} style={textButton}>
                      Keep
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', columnGap: '1.25rem', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '0.5rem' }}>
                  <button type="button" aria-label={`Edit ${name} address`} disabled={busy} onClick={() => open(addr.id)} style={textButton}>
                    Edit
                  </button>
                  {!addr.is_default && (
                    <button type="button" aria-label={`Set ${name} address as default`} disabled={busy} onClick={() => setDefault(addr.id)} style={textButton}>
                      Set as default
                    </button>
                  )}
                  <button type="button" aria-label={`Remove ${name} address`} disabled={busy} onClick={() => { setConfirmRemove(addr.id); setCardError(null); }} style={{ ...textButton, color: '#C0392B' }}>
                    Remove
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {addresses.length === 0 && editing !== 'new' && !loadError && (
          <p style={{ fontFamily: JOST, fontSize: '0.9rem', fontWeight: 300, color: '#5C5450', gridColumn: '1 / -1' }}>
            No saved addresses yet. Add one here and checkout will fill it in for you.
          </p>
        )}
      </div>
    </div>
  );
}
