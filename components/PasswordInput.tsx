'use client';

import { useState } from 'react';
import React from 'react';

/**
 * The one password rule, used by both sign-up and password reset. They used
 * to disagree (6 at sign-up, 8 at reset), so a customer could create a
 * password the reset form would then refuse.
 */
export const PASSWORD_MIN_LENGTH = 8;

interface PasswordInputProps {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  required?: boolean;
  style?: React.CSSProperties;
  /** Ties the field to its <label htmlFor>. */
  id?: string;
  /** "current-password" on sign-in, "new-password" on sign-up and reset. */
  autoComplete?: string;
  minLength?: number;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

export default function PasswordInput({
  value, onChange, placeholder = '••••••••', required, style, id, autoComplete, minLength,
  'aria-describedby': describedBy, 'aria-invalid': invalid,
}: PasswordInputProps) {
  const [show, setShow] = useState(false);

  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        autoComplete={autoComplete}
        minLength={minLength}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        // Passwords are typed exactly: no capitalisation or autocorrect.
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        style={{ ...style, width: '100%', paddingRight: '3rem' }}
      />
      <button
        type="button"
        onClick={() => setShow(prev => !prev)}
        style={{
          // A 44px target flush with the right edge of the field.
          position: 'absolute', right: 0, top: '50%', transform: 'translateY(-50%)',
          width: '44px', height: '44px',
          background: 'none', border: 'none', cursor: 'pointer',
          padding: 0, color: '#9A8F87', display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
      >
        {show ? (
          // Eye-off
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
            <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
            <line x1="1" y1="1" x2="23" y2="23"/>
          </svg>
        ) : (
          // Eye
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
        )}
      </button>
    </div>
  );
}
