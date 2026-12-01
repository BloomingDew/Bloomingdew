import type { CSSProperties } from 'react';

// Shared inline styles for the account area. House rules: nothing under 12px
// (0.75rem), every control at least 44px tall, inputs at 16px so iOS does not
// zoom the page on focus.

export const JOST = "'Jost', sans-serif";
export const PLAYFAIR = "'Playfair Display', serif";

export const fieldLabel: CSSProperties = {
  display: 'block', fontFamily: JOST,
  fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase',
  color: '#5C5450', marginBottom: '0.5rem',
};

export const fieldInput: CSSProperties = {
  width: '100%', padding: '0.75rem 1rem',
  backgroundColor: '#FFFFFF', border: '1px solid #E8DDD3',
  color: '#2C2C2C', fontFamily: JOST,
  fontSize: '1rem', fontWeight: 300, outline: 'none',
  minHeight: '48px', borderRadius: 0,
};

export const card: CSSProperties = {
  border: '1px solid #E8DDD3', padding: 'clamp(1.25rem, 4vw, 2rem)', backgroundColor: '#FFFFFF',
};

export const cardHeading: CSSProperties = {
  fontFamily: PLAYFAIR, fontSize: '1.2rem', fontWeight: 500, color: '#2C2C2C',
};

// Small uppercase caption above a value ("Order #…", "Delivery address").
export const eyebrow: CSSProperties = {
  fontFamily: JOST, fontSize: '0.75rem', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9A8F87',
};

export const bodyText: CSSProperties = {
  fontFamily: JOST, fontSize: '0.9rem', fontWeight: 300, color: '#5C5450', lineHeight: 1.6,
};

const buttonBase: CSSProperties = {
  fontFamily: JOST, fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase',
  minHeight: '48px', padding: '0 1.5rem', cursor: 'pointer', borderRadius: 0,
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
};

export const primaryButton: CSSProperties = {
  ...buttonBase, backgroundColor: '#2C2C2C', color: '#FAF7F4', border: '1px solid #2C2C2C',
};

export const secondaryButton: CSSProperties = {
  ...buttonBase, backgroundColor: 'transparent', color: '#5C5450', border: '1px solid #E8DDD3',
};

export const dangerButton: CSSProperties = {
  ...buttonBase, backgroundColor: '#C0392B', color: '#FFFFFF', border: '1px solid #C0392B',
};

// A text-only action inside a card ("Edit", "Remove"). 44px tall with enough
// side padding that neighbouring actions are not mis-tapped.
export const textButton: CSSProperties = {
  fontFamily: JOST, fontSize: '0.75rem', letterSpacing: '0.08em', textTransform: 'uppercase',
  color: '#5C5450', background: 'none', border: 'none', cursor: 'pointer',
  minHeight: '44px', padding: '0 0.25rem', display: 'inline-flex', alignItems: 'center',
};

export const errorText: CSSProperties = {
  fontFamily: JOST, fontSize: '0.875rem', color: '#C0392B', lineHeight: 1.5,
};

export const successText: CSSProperties = {
  fontFamily: JOST, fontSize: '0.875rem', color: '#2E7D32', lineHeight: 1.5,
};
