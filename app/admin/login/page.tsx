'use client';

import { useState } from 'react';
import { signIn } from '../../../lib/supabase-admin';
import PasswordInput from '../../../components/PasswordInput';

export default function AdminLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const { error } = await signIn(email, password);
    if (error) {
      setError('Invalid email or password.');
      setLoading(false);
    } else {
      // Use window.location for a hard redirect so the middleware
      // picks up the new session cookie on a fresh request
      const params = new URLSearchParams(window.location.search);
      const redirect = params.get('redirect');
      window.location.href = (redirect && redirect.startsWith('/admin')) ? redirect : '/admin';
    }
  };

  return (
    <div className="adm-login">
      <div className="adm-login-card">
        <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
          <h1 className="adm-title" style={{ fontSize: '1.875rem' }}>Bloomingdew</h1>
          <p className="adm-label" style={{ marginTop: '0.375rem', letterSpacing: '0.16em', fontWeight: 400 }}>Admin</p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label className="adm-label" htmlFor="login-email">Email</label>
            <input
              id="login-email"
              className="adm-input"
              type="email" required value={email}
              autoComplete="username" autoCapitalize="none" autoCorrect="off"
              onChange={e => setEmail(e.target.value)}
              placeholder="Email address"
            />
          </div>
          <div>
            <label className="adm-label" htmlFor="login-password">Password</label>
            <PasswordInput id="login-password" style={passwordStyle} autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" />
          </div>

          {error && <p role="alert" className="adm-bad" style={{ textAlign: 'center' }}>{error}</p>}

          <button type="submit" className="adm-btn adm-btn--primary adm-btn--block" disabled={loading} style={{ marginTop: '0.5rem' }}>
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}

// PasswordInput is shared with the storefront and takes a style, not a class:
// these are the .adm-input values.
const passwordStyle: React.CSSProperties = {
  width: '100%', minHeight: '48px', padding: '0 3rem 0 0.75rem',
  backgroundColor: '#FFFFFF', border: '1px solid #E8DDD3', borderRadius: '2px',
  color: '#2C2C2C', fontFamily: 'var(--sans)', fontSize: '16px', fontWeight: 400, outline: 'none',
};
