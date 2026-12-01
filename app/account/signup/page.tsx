'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useUser } from '../../../context/UserContext';
import PasswordInput, { PASSWORD_MIN_LENGTH } from '../../../components/PasswordInput';

export default function SignupPage() {
  const { signUp } = useUser();
  const router = useRouter();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password !== form.confirm) { setError('Passwords do not match.'); return; }
    // One rule for sign-up and reset (see PASSWORD_MIN_LENGTH).
    if (form.password.length < PASSWORD_MIN_LENGTH) { setError(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`); return; }
    setLoading(true);
    setError('');
    setInfo('');
    const { error, info: infoMessage } = await signUp(form.email, form.password, form.firstName, form.lastName);
    if (error) {
      setError(error);
      setLoading(false);
      return;
    }

    // No marketing pixel call here: the pixel is not loaded on account pages
    // (see isPixelExcludedPath in lib/tiktok.ts).

    if (infoMessage) {
      // Account created but email confirmation is required — success, not an error.
      setInfo(infoMessage);
      setLoading(false);
    } else {
      router.push('/account?welcome=1');
    }
  };

  return (
    <div style={{ maxWidth: '440px', margin: '0 auto', padding: 'clamp(3rem, 9vw, 6rem) var(--gutter) var(--section-y)' }}>
      <div style={{ textAlign: 'center', marginBottom: '3rem' }}>
        <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: '2rem', fontWeight: 500, color: '#2C2C2C', marginBottom: '0.5rem' }}>
          Create Account
        </h1>
        <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#9A8F87' }}>
          Join Bloomingdew
        </p>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
        <div className="form-row">
          <div>
            <label htmlFor="signup-first-name" style={labelStyle}>First Name</label>
            <input id="signup-first-name" required autoComplete="given-name" style={inputStyle} value={form.firstName} onChange={e => setForm({ ...form, firstName: e.target.value })} placeholder="Jane" />
          </div>
          <div>
            <label htmlFor="signup-last-name" style={labelStyle}>Last Name</label>
            <input id="signup-last-name" required autoComplete="family-name" style={inputStyle} value={form.lastName} onChange={e => setForm({ ...form, lastName: e.target.value })} placeholder="Doe" />
          </div>
        </div>
        <div>
          <label htmlFor="signup-email" style={labelStyle}>Email</label>
          <input id="signup-email" required type="email" autoComplete="email" inputMode="email" autoCapitalize="none" style={inputStyle} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="your@email.com" />
        </div>
        <div>
          <label htmlFor="signup-password" style={labelStyle}>Password</label>
          <PasswordInput id="signup-password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} required style={inputStyle} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`} />
        </div>
        <div>
          <label htmlFor="signup-confirm-password" style={labelStyle}>Confirm Password</label>
          <PasswordInput id="signup-confirm-password" autoComplete="new-password" required style={inputStyle} value={form.confirm} onChange={e => setForm({ ...form, confirm: e.target.value })} placeholder="••••••••" />
        </div>

        {error && <p role="alert" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#C0392B', textAlign: 'center' }}>{error}</p>}
        {info && <p role="status" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', color: '#2E7D32', textAlign: 'center' }}>{info}</p>}

        <button type="submit" disabled={loading} style={{
          minHeight: '54px', backgroundColor: '#2C2C2C', color: '#FAF7F4',
          fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
          letterSpacing: '0.18em', textTransform: 'uppercase',
          border: 'none', cursor: 'pointer', opacity: loading ? 0.7 : 1, marginTop: '0.5rem',
        }}>
          {loading ? 'Creating account...' : 'Create Account'}
        </button>
        <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', fontWeight: 300, color: '#9A8F87', textAlign: 'center', lineHeight: 1.6 }}>
          By creating an account you agree to our{' '}
          <Link href="/terms" style={{ color: '#2C2C2C', textDecoration: 'underline', textUnderlineOffset: '3px' }}>Terms</Link> and{' '}
          <Link href="/privacy" style={{ color: '#2C2C2C', textDecoration: 'underline', textUnderlineOffset: '3px' }}>Privacy Policy</Link>.
        </p>
      </form>

      <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#9A8F87', textAlign: 'center', marginTop: '2rem' }}>
        Already have an account?{' '}
        <Link href="/account/login" style={{ color: '#2C2C2C', borderBottom: '1px solid #2C2C2C' }}>
          Sign in
        </Link>
      </p>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: 'block', fontFamily: "'Jost', sans-serif",
  fontSize: '0.72rem', letterSpacing: '0.12em', textTransform: 'uppercase',
  color: '#9A8F87', marginBottom: '0.5rem',
};
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '0.85rem 1rem',
  backgroundColor: '#FFFFFF', border: '1px solid #E8DDD3',
  color: '#2C2C2C', fontFamily: "'Jost', sans-serif",
  fontSize: '0.88rem', fontWeight: 300, outline: 'none',
  minHeight: '48px', borderRadius: 0,
};
