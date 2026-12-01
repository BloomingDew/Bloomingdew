'use client';

import { useEffect, useRef, useState } from 'react';
import { useUser } from '../../../context/UserContext';
import PasswordInput from '../../../components/PasswordInput';
import { bodyText, cardHeading, dangerButton, errorText, fieldInput, fieldLabel, secondaryButton } from './styles';

// `onLeaving(true)` tells the page a sign-out is about to happen on purpose, so
// it does not bounce the customer to the sign-in screen on the way out.
export default function DeleteAccount({ onLeaving }: { onLeaving: (leaving: boolean) => void }) {
  const { user, deleteAccount } = useUser();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const emailRef = useRef<HTMLInputElement>(null);

  // The button that opened the form is gone once it is open, so put focus on
  // the first thing to fill in rather than dropping it.
  useEffect(() => { if (open) emailRef.current?.focus(); }, [open]);

  const accountEmail = user?.email || '';
  const emailMatches = !!accountEmail && email.trim().toLowerCase() === accountEmail.toLowerCase();
  const ready = emailMatches && password.length > 0 && !deleting;

  const close = () => { setOpen(false); setEmail(''); setPassword(''); setError(''); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setError('');
    setDeleting(true);
    onLeaving(true);
    const { error: failure } = await deleteAccount(password, email.trim());
    if (failure) {
      onLeaving(false);
      setDeleting(false);
      setError(failure);
      return;
    }
    // A full page load, not a router push, so nothing of the old account
    // lingers in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign('/');
  };

  return (
    <section aria-labelledby="delete-account-heading" style={{ marginTop: '3rem', paddingTop: '2rem', borderTop: '1px solid #E8DDD3' }}>
      <h2 id="delete-account-heading" style={{ ...cardHeading, marginBottom: '0.75rem' }}>Delete account</h2>
      <p style={{ ...bodyText, marginBottom: '0.5rem' }}>
        Deleting your account removes your profile, saved addresses and wishlist, and you will no longer be able to sign in.
      </p>
      <p style={{ ...bodyText, marginBottom: '0.5rem' }}>
        Your past orders are kept by Bloomingdew for its records, but they will no longer be linked to an account, so you will not see them here again.
      </p>
      <p style={{ ...bodyText, color: '#2C2C2C', fontWeight: 400, marginBottom: '1.25rem' }}>This cannot be undone.</p>

      {!open ? (
        <button type="button" aria-expanded={false} onClick={() => setOpen(true)} style={{ ...secondaryButton, color: '#C0392B' }}>
          Delete my account
        </button>
      ) : (
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label htmlFor="delete-email" style={fieldLabel}>Type your email to confirm</label>
            <input
              ref={emailRef} id="delete-email" type="email" inputMode="email" required
              autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              aria-describedby="delete-email-hint"
              style={fieldInput} value={email} onChange={e => setEmail(e.target.value)}
            />
            <p id="delete-email-hint" className="wrap-anywhere" style={{ ...bodyText, fontSize: '0.8rem', marginTop: '0.4rem' }}>
              Your account email is {accountEmail}.
            </p>
          </div>
          <div>
            <label htmlFor="delete-password" style={fieldLabel}>Current password</label>
            <PasswordInput id="delete-password" autoComplete="current-password" required style={fieldInput} value={password} onChange={e => setPassword(e.target.value)} placeholder="" />
          </div>
          {error && <p role="alert" style={errorText}>{error}</p>}
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="submit" disabled={!ready} style={{ ...dangerButton, flex: '1 1 200px' }}>
              {deleting ? 'Deleting...' : 'Permanently delete account'}
            </button>
            <button type="button" onClick={close} disabled={deleting} style={secondaryButton}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
