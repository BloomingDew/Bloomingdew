'use client';

import { useState } from 'react';
import { useFormToken, honeypotProps } from '../../lib/useFormToken';

export default function ContactPage() {
  const formToken = useFormToken();
  const [honeypot, setHoneypot] = useState('');
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', subject: '', message: '' });
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/enquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formToken, website: honeypot, type: 'contact', first_name: form.firstName, last_name: form.lastName, email: form.email, subject: form.subject, message: form.message }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Something went wrong. Please try again or email info@bloomingdew.com.');
        return;
      }
      setSent(true);
    } catch {
      setError('Could not reach the server. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      {/* Hero */}
      <section style={{
        padding: 'clamp(3.5rem, 8vw, 6rem) var(--gutter) clamp(3rem, 7vw, 5rem)', textAlign: 'center',
        borderBottom: '1px solid #E8DDD3',
      }}>
        <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.28em', textTransform: 'uppercase', color: '#C9A882', marginBottom: '1rem' }}>
          We&apos;d love to hear from you
        </p>
        <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: 'clamp(2rem, 4vw, 3.2rem)', fontWeight: 500, color: '#2C2C2C', marginBottom: '1rem' }}>
          Get in Touch
        </h1>
        <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.95rem', fontWeight: 300, color: '#9A8F87', maxWidth: '460px', margin: '0 auto', lineHeight: 1.8 }}>
          Questions about an order, a custom piece, or just want to say hello — we&apos;re here.
        </p>
      </section>

      <div style={{ maxWidth: '1100px', margin: '0 auto', padding: 'clamp(3rem, 7vw, 5rem) var(--gutter) var(--section-y)', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.6fr)', gap: 'clamp(3rem, 7vw, 6rem)', alignItems: 'start' }} className="contact-grid">

        {/* Left — contact info */}
        <div>
          <h2 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.4rem', fontWeight: 500, color: '#2C2C2C', marginBottom: '2rem' }}>
            Contact Information
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* Every entry here is a real, working channel: the same email,
                WhatsApp number and Instagram handle used elsewhere on the
                site. (The Instagram entry used to be a dead "#" link to the
                wrong handle.) */}
            {[
              { label: 'Email', value: 'info@bloomingdew.com', href: 'mailto:info@bloomingdew.com', external: false },
              { label: 'WhatsApp', value: 'Message us on WhatsApp', href: 'https://wa.me/2349062013707', external: true },
              { label: 'Instagram', value: '@bloomingdeww', href: 'https://www.instagram.com/bloomingdeww/', external: true },
              { label: 'Response Time', value: 'We aim to reply within 48 hours', href: null, external: false },
            ].map(({ label, value, href, external }) => (
              <div key={label}>
                <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.15em', textTransform: 'uppercase', color: '#C9A882', marginBottom: '0.1rem' }}>
                  {label}
                </p>
                {href ? (
                  <a
                    href={href}
                    className="tap wrap-anywhere"
                    {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                    style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.95rem', fontWeight: 300, color: '#2C2C2C', textDecoration: 'underline', textUnderlineOffset: '4px' }}
                  >
                    {value}{external && <span className="sr-only"> (opens in a new tab)</span>}
                  </a>
                ) : (
                  <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.92rem', fontWeight: 300, color: '#2C2C2C' }}>{value}</p>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Right — form */}
        <div>
          <h2 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.4rem', fontWeight: 500, color: '#2C2C2C', marginBottom: '2rem' }}>
            Send a Message
          </h2>
          {sent ? (
            <div role="status" style={{ padding: '2rem', backgroundColor: '#FAF7F4', border: '1px solid #E8DDD3', textAlign: 'center' }}>
              <p style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.2rem', color: '#2C2C2C', marginBottom: '0.5rem' }}>Message sent.</p>
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#9A8F87' }}>We&apos;ll be in touch within 48 hours.</p>
            </div>
          ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
            <input {...honeypotProps} value={honeypot} onChange={e => setHoneypot(e.target.value)} />
            <div className="form-row">
              <div>
                <label htmlFor="contact-first-name" style={labelStyle}>First Name</label>
                <input id="contact-first-name" required style={inputStyle} type="text" placeholder="Jane" value={form.firstName} onChange={e => setForm({...form, firstName: e.target.value})} />
              </div>
              <div>
                <label htmlFor="contact-last-name" style={labelStyle}>Last Name</label>
                <input id="contact-last-name" style={inputStyle} type="text" placeholder="Doe" value={form.lastName} onChange={e => setForm({...form, lastName: e.target.value})} />
              </div>
            </div>
            <div>
              <label htmlFor="contact-email" style={labelStyle}>Email</label>
              <input id="contact-email" required style={inputStyle} type="email" autoComplete="email" inputMode="email" placeholder="jane@example.com" value={form.email} onChange={e => setForm({...form, email: e.target.value})} />
            </div>
            <div>
              <label htmlFor="contact-subject" style={labelStyle}>Subject</label>
              <select id="contact-subject" style={inputStyle} value={form.subject} onChange={e => setForm({...form, subject: e.target.value})}>
                <option value="">Select a subject</option>
                <option>Order Enquiry</option>
                <option>Custom Order</option>
                <option>Returns & Exchanges</option>
                <option>General Question</option>
                <option>Other</option>
              </select>
            </div>
            <div>
              <label htmlFor="contact-message" style={labelStyle}>Message</label>
              <textarea id="contact-message" required style={{ ...inputStyle, minHeight: '140px', resize: 'vertical' }} placeholder="How can we help?" value={form.message} onChange={e => setForm({...form, message: e.target.value})} />
            </div>
            {error && (
              <p role="alert" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#C0392B' }}>
                {error}
              </p>
            )}
            <button type="submit" disabled={loading} style={{
              padding: '1.1rem', backgroundColor: '#2C2C2C', color: '#FAF7F4',
              fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
              letterSpacing: '0.18em', textTransform: 'uppercase',
              border: 'none', cursor: 'pointer', marginTop: '0.5rem', opacity: loading ? 0.7 : 1,
            }}>
              {loading ? 'Sending...' : 'Send Message'}
            </button>
          </form>
          )}
        </div>
      </div>

      <style>{`
        @media (max-width: 768px) {
          .contact-grid { grid-template-columns: minmax(0, 1fr) !important; }
        }
      `}</style>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: 'block', fontFamily: "'Jost', sans-serif",
  fontSize: '0.72rem', letterSpacing: '0.12em',
  textTransform: 'uppercase', color: '#9A8F87', marginBottom: '0.5rem',
};

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '0.85rem 1rem',
  backgroundColor: '#FFFFFF', border: '1px solid #E8DDD3',
  color: '#2C2C2C', fontFamily: "'Jost', sans-serif",
  fontSize: '0.88rem', fontWeight: 300, outline: 'none',
  appearance: 'none',
};
