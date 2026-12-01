'use client';

import { useState } from 'react';
import { useUser } from '../../../context/UserContext';
import PasswordInput, { PASSWORD_MIN_LENGTH } from '../../../components/PasswordInput';
import { bodyText, card, cardHeading, errorText, fieldInput, fieldLabel, primaryButton, successText } from './styles';

const EMPTY = { current: '', next: '', confirm: '' };

export default function PasswordCard() {
  const { changePassword } = useUser();
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const set = (patch: Partial<typeof EMPTY>) => { setForm(prev => ({ ...prev, ...patch })); setDone(false); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setDone(false);
    if (!form.current) { setError('Enter your current password.'); return; }
    if (form.next.length < PASSWORD_MIN_LENGTH) { setError(`Your new password must be at least ${PASSWORD_MIN_LENGTH} characters.`); return; }
    if (form.next !== form.confirm) { setError('The new passwords do not match.'); return; }
    if (form.next === form.current) { setError('Your new password is the same as your current one.'); return; }
    setSaving(true);
    const { error: failure } = await changePassword(form.current, form.next);
    setSaving(false);
    if (failure) { setError(failure); return; }
    setForm(EMPTY);
    setDone(true);
  };

  return (
    <form onSubmit={submit} style={card} aria-labelledby="password-heading">
      <h2 id="password-heading" style={{ ...cardHeading, marginBottom: '0.5rem' }}>Password</h2>
      <p style={{ ...bodyText, marginBottom: '1.5rem' }}>Change the password you use to sign in.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div>
          <label htmlFor="password-current" style={fieldLabel}>Current password</label>
          <PasswordInput id="password-current" autoComplete="current-password" required style={fieldInput} value={form.current} onChange={e => set({ current: e.target.value })} placeholder="" />
        </div>
        <div>
          <label htmlFor="password-new" style={fieldLabel}>New password</label>
          <PasswordInput id="password-new" autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} aria-describedby="password-new-hint" style={fieldInput} value={form.next} onChange={e => set({ next: e.target.value })} placeholder="" />
          <p id="password-new-hint" style={{ ...bodyText, fontSize: '0.8rem', marginTop: '0.4rem' }}>At least {PASSWORD_MIN_LENGTH} characters.</p>
        </div>
        <div>
          <label htmlFor="password-confirm" style={fieldLabel}>Confirm new password</label>
          <PasswordInput id="password-confirm" autoComplete="new-password" required style={fieldInput} value={form.confirm} onChange={e => set({ confirm: e.target.value })} placeholder="" />
        </div>
        {error && <p role="alert" style={errorText}>{error}</p>}
        {done && <p role="status" style={successText}>Your password has been changed.</p>}
        <button type="submit" disabled={saving} style={primaryButton}>
          {saving ? 'Changing...' : 'Change password'}
        </button>
      </div>
    </form>
  );
}
