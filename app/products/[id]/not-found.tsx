import Link from 'next/link';

export default function ProductNotFound() {
  return (
    <div style={{ textAlign: 'center', padding: 'var(--section-y) var(--gutter)' }}>
      <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.8rem', marginBottom: '1rem' }}>Piece not found</h1>
      <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.9rem', color: '#5C5450', marginBottom: '1.5rem' }}>
        This piece is no longer available, or the link is out of date.
      </p>
      <Link href="/shop" className="tap" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', letterSpacing: '0.12em', textTransform: 'uppercase', borderBottom: '1px solid #2C2C2C' }}>
        Back to Shop
      </Link>
    </div>
  );
}
