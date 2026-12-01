'use client';

import Link from 'next/link';

// Shown when the product could not be loaded (for example the database was
// unreachable). Distinct from not-found: the piece may well exist, so the
// visitor is offered a retry rather than told it is gone.
export default function ProductError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" style={{ textAlign: 'center', padding: 'var(--section-y) var(--gutter)' }}>
      <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.8rem', marginBottom: '1rem' }}>Something went wrong</h1>
      <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.9rem', color: '#5C5450', marginBottom: '1.5rem' }}>
        We couldn&apos;t load this piece. Please try again.
      </p>
      <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center', flexWrap: 'wrap' }}>
        <button type="button" onClick={reset} style={{
          fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.15em',
          textTransform: 'uppercase', padding: '0 2rem', minHeight: '48px',
          backgroundColor: '#2C2C2C', color: '#FAF7F4',
        }}>
          Try Again
        </button>
        <Link href="/shop" style={{
          fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.15em',
          textTransform: 'uppercase', padding: '0 2rem', minHeight: '48px',
          display: 'inline-flex', alignItems: 'center', border: '1px solid #2C2C2C', color: '#2C2C2C',
        }}>
          Back to Shop
        </Link>
      </div>
    </div>
  );
}
