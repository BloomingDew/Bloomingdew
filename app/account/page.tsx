'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useUser } from '../../context/UserContext';
import { supabase } from '../../lib/supabase';
import PhoneInput from '../../components/PhoneInput';
import OrdersTab, { ORDER_COLUMNS, type Order } from './_components/OrdersTab';
import AddressesTab, { type Address } from './_components/AddressesTab';
import PasswordCard from './_components/PasswordCard';
import DeleteAccount from './_components/DeleteAccount';
import { fieldLabel, fieldInput, primaryButton, secondaryButton, errorText, successText } from './_components/styles';

function AccountPageInner() {
  const { user, profile, loading, signOut, updateProfile } = useUser();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<'orders' | 'profile' | 'addresses'>('orders');
  // null until the first load finishes, so "No orders yet" never flashes.
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [ordersError, setOrdersError] = useState('');
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressesError, setAddressesError] = useState('');
  // Set while an account deletion signs the customer out on purpose.
  const leavingRef = useRef(false);
  const [editProfile, setEditProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({ first_name: '', last_name: '', phone: '', birthday: '' });
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [showWelcome, setShowWelcome] = useState(false);
  const [saveProfileError, setSaveProfileError] = useState('');

  useEffect(() => {
    if (!loading && !user && !leavingRef.current) router.push('/account/login');
  }, [user, loading]);

  useEffect(() => {
    if (searchParams.get('welcome')) setShowWelcome(true);
  }, [searchParams]);

  useEffect(() => {
    if (profile) setProfileForm({ first_name: profile.first_name || '', last_name: profile.last_name || '', phone: profile.phone || '', birthday: profile.birthday || '' });
  }, [profile]);

  useEffect(() => {
    if (!user) return;
    supabase.from('orders').select(ORDER_COLUMNS).eq('user_id', user.id).order('created_at', { ascending: false })
      .then(({ data, error }) => {
        setOrdersError(error ? 'We could not load your orders. Please refresh the page to try again.' : '');
        setOrders((data as Order[] | null) || []);
      });
    supabase.from('addresses').select('*').eq('user_id', user.id).order('is_default', { ascending: false })
      .then(({ data, error }) => {
        setAddressesError(error ? 'We could not load your saved addresses. Please refresh the page to try again.' : '');
        setAddresses((data as Address[] | null) || []);
      });
  }, [user]);

  const handleSaveProfile = async () => {
    setSaving(true);
    setSaveProfileError('');
    const { error } = await updateProfile(profileForm);
    if (!error) { setSaveMsg('Your details have been saved.'); setTimeout(() => setSaveMsg(''), 4000); setEditProfile(false); }
    else { setSaveProfileError(error); }
    setSaving(false);
  };

  // While the auth state resolves, show a light skeleton instead of a blank flash.
  // (Unauthenticated users are redirected away by the effect above.)
  if (loading || !user) return (
    <div aria-busy="true" aria-label="Loading your account" style={{ maxWidth: '1000px', margin: '0 auto', padding: 'clamp(2.5rem, 6vw, 4rem) var(--gutter) var(--section-y)' }}>
      <div className="skeleton" style={{ height: '32px', width: '40%', marginBottom: '2rem' }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {[80, 100, 100, 60].map((w, i) => (
          <div key={i} className="skeleton" style={{ height: '18px', width: `${w}%` }} />
        ))}
      </div>
    </div>
  );

  return (
    <div style={{ maxWidth: '1000px', margin: '0 auto', padding: 'clamp(2.5rem, 6vw, 4rem) var(--gutter) var(--section-y)' }}>

      {showWelcome && (
        <div role="status" style={{ backgroundColor: '#E8F5E9', border: '1px solid #A5D6A7', padding: '0.25rem 0.25rem 0.25rem 1.25rem', marginBottom: '2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
          <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', color: '#2E7D32' }}>
            Welcome to Bloomingdew{profile?.first_name ? `, ${profile.first_name}` : ''}! Your account has been created.
          </p>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setShowWelcome(false)} style={{ color: '#2E7D32', fontSize: '1rem' }}><span aria-hidden="true">✕</span></button>
        </div>
      )}

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '3rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: 'clamp(1.8rem, 4vw, 2.5rem)', fontWeight: 500, color: '#2C2C2C', marginBottom: '0.4rem' }}>
            My Account
          </h1>
          <p className="wrap-anywhere" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.9rem', fontWeight: 300, color: '#5C5450' }}>
            {`${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() || 'Welcome back'}
          </p>
        </div>
        <button type="button" onClick={() => { signOut(); router.push('/'); }} style={{
          fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.12em',
          textTransform: 'uppercase', color: '#5C5450', background: 'none',
          border: '1px solid #E8DDD3', padding: '0 1.2rem', minHeight: '44px', cursor: 'pointer',
        }}>
          Sign Out
        </button>
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="Account sections" style={{ display: 'flex', borderBottom: '1px solid #E8DDD3', marginBottom: '2rem', gap: '0', overflowX: 'auto', scrollbarWidth: 'none' }}>
        {(['orders', 'profile', 'addresses'] as const).map(t => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} style={{
            fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.12em',
            textTransform: 'uppercase', padding: '0 clamp(0.9rem, 3vw, 1.5rem)', minHeight: '48px', background: 'none', flexShrink: 0,
            border: 'none', borderBottom: `2px solid ${tab === t ? '#2C2C2C' : 'transparent'}`,
            color: tab === t ? '#2C2C2C' : '#5C5450', cursor: 'pointer',
          }}>
            {t === 'orders' ? 'Orders' : t === 'profile' ? 'Profile' : 'Addresses'}
          </button>
        ))}
      </div>

      {/* Orders */}
      {tab === 'orders' && <OrdersTab orders={orders} error={ordersError} />}

      {/* Profile */}
      {tab === 'profile' && (
        <div style={{ maxWidth: '500px' }}>
          {!editProfile ? (
            <div style={{ border: '1px solid #E8DDD3', padding: 'clamp(1.25rem, 4vw, 2rem)', backgroundColor: '#FFFFFF' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                <h2 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.2rem', fontWeight: 500, color: '#2C2C2C' }}>Personal Details</h2>
                <button type="button" onClick={() => { setSaveMsg(''); setEditProfile(true); }} style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#5C5450', background: 'none', border: '1px solid #E8DDD3', padding: '0 1rem', minHeight: '44px', cursor: 'pointer' }}>
                  Edit
                </button>
              </div>
              {[
                { label: 'Name', value: `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim() || '—' },
                { label: 'Email', value: user?.email || '—' },
                { label: 'Phone', value: profile?.phone || '—' },
                { label: 'Birthday', value: profile?.birthday ? new Date(profile.birthday).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '—' },
              ].map(({ label, value }) => (
                <div key={label} style={{ marginBottom: '1rem', paddingBottom: '1rem', borderBottom: '1px solid #F5F5F5' }}>
                  <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: '#9A8F87', marginBottom: '0.3rem' }}>{label}</p>
                  <p className="wrap-anywhere" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.95rem', color: '#2C2C2C' }}>{value}</p>
                </div>
              ))}
              {saveMsg && <p role="status" style={successText}>{saveMsg}</p>}
            </div>
          ) : (
            <div style={{ border: '1px solid #E8DDD3', padding: 'clamp(1.25rem, 4vw, 2rem)', backgroundColor: '#FFFFFF' }}>
              <h2 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.2rem', fontWeight: 500, color: '#2C2C2C', marginBottom: '1.5rem' }}>Edit Profile</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="form-row">
                  <div>
                    <label htmlFor="account-first-name" style={fieldLabel}>First Name</label>
                    <input id="account-first-name" style={fieldInput} value={profileForm.first_name} onChange={e => setProfileForm({ ...profileForm, first_name: e.target.value })} />
                  </div>
                  <div>
                    <label htmlFor="account-last-name" style={fieldLabel}>Last Name</label>
                    <input id="account-last-name" style={fieldInput} value={profileForm.last_name} onChange={e => setProfileForm({ ...profileForm, last_name: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label htmlFor="account-phone" style={fieldLabel}>Phone</label>
                  <PhoneInput id="account-phone"
                    value={profileForm.phone}
                    onChange={phone => setProfileForm({ ...profileForm, phone })}
                    inputStyle={fieldInput}
                  />
                </div>
                <div>
                  <label htmlFor="account-birthday" style={fieldLabel}>Birthday</label>
                  <input id="account-birthday" type="date" style={fieldInput} value={profileForm.birthday} onChange={e => setProfileForm({ ...profileForm, birthday: e.target.value })} />
                </div>
                {saveProfileError && <p role="alert" style={errorText}>{saveProfileError}</p>}
                <div style={{ display: 'flex', gap: '1rem' }}>
                  <button type="button" onClick={handleSaveProfile} disabled={saving} style={{ ...primaryButton, flex: 1 }}>
                    {saving ? 'Saving...' : 'Save'}
                  </button>
                  <button type="button" onClick={() => { setSaveProfileError(''); setEditProfile(false); }} style={secondaryButton}>
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          <div style={{ marginTop: '1.5rem' }}>
            <PasswordCard />
          </div>

          <DeleteAccount onLeaving={leaving => { leavingRef.current = leaving; }} />
        </div>
      )}

      {/* Addresses */}
      {tab === 'addresses' && (
        <AddressesTab userId={user.id} addresses={addresses} setAddresses={setAddresses} loadError={addressesError} />
      )}
    </div>
  );
}

export default function AccountPage() {
  return (
    <Suspense>
      <AccountPageInner />
    </Suspense>
  );
}
