import Link from 'next/link';
import { pageMetadata } from '../../lib/seo';
import { STOCKED_SIZES } from '../../lib/sizes';

// ─────────────────────────────────────────────────────────────────────────────
// DRAFT — NEEDS THE OWNER'S REVIEW (AND IDEALLY A LAWYER'S) BEFORE IT IS RELIED ON.
//
// Written on 30 November 2026 from how the shop actually behaves in code and
// from the existing Refund, Return & Exchange Policy, which this page defers
// to and must never contradict. It deliberately does NOT state:
//   - the legal name or registration details of the business;
//   - a governing law or a court/jurisdiction clause;
//   - any limit of liability.
// Those are legal decisions for the owner. Add them (with advice) before
// treating this as the final terms. Figures that can change (the made-to-order
// uplift, lead times, couriers) are described the way the rest of the site
// already describes them; keep the pages in step.
// ─────────────────────────────────────────────────────────────────────────────

export const metadata = pageMetadata({
  title: 'Terms',
  description: 'The terms that apply when you use the Bloomingdew website and place an order: pricing and currency, made-to-order pieces, payment, delivery and returns.',
  path: '/terms',
});

const LAST_UPDATED = '30 November 2026';

export default function TermsPage() {
  const sizeRange = `${STOCKED_SIZES[0]}–${STOCKED_SIZES[STOCKED_SIZES.length - 1]}`;

  return (
    <article className="prose">
      <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.28em', textTransform: 'uppercase', color: '#C9A882', marginBottom: '1rem' }}>
        Bloomingdew
      </p>
      <h1>Terms</h1>
      <p style={{ fontSize: '0.8rem', color: '#9A8F87' }}>Last updated: {LAST_UPDATED}</p>

      <p style={{ marginTop: '1.5rem' }}>
        These terms apply when you use www.bloomingdew.com and when you order from us. They sit alongside our{' '}
        <Link href="/refund-policy">Refund, Return &amp; Exchange Policy</Link> and our{' '}
        <Link href="/privacy">Privacy Policy</Link>. If anything here seems to differ from the Refund, Return
        &amp; Exchange Policy, that policy is the one that applies to returns and refunds.
      </p>

      <h2>1. About us</h2>
      <p>
        Bloomingdew is a clothing studio in Lagos, Nigeria. Our pieces are made by hand. You can reach us at{' '}
        <a href="mailto:info@bloomingdew.com">info@bloomingdew.com</a> or through the{' '}
        <Link href="/contact">contact page</Link>.
      </p>

      <h2>2. Our pieces</h2>
      <p>
        We photograph and describe every piece as accurately as we can. Because each one is handmade, small
        variations in colour, finish and measurement are normal, and colours can look different from one screen to
        another. If fit, fabric or colour matters to your decision, please ask us before you order.
      </p>
      <p>
        Ready-to-wear pieces are offered in sizes {sizeRange}. Stock is limited, and a piece in your bag is held
        for a short time only; it is not yours until payment is complete.
      </p>

      <h2>3. Made to order and custom pieces</h2>
      <p>
        Sizes outside {sizeRange} are made to order, at an additional cost over the shop price that is shown to
        you before you add the piece to your bag. Pieces made to your own measurements, and fully custom designs,
        begin with an enquiry: we agree the details and the price with you before anything is made.
      </p>
      <p>
        Made-to-order and custom pieces are cut for you. The production and delivery times we give are estimates.
        You are responsible for the accuracy of any measurements you supply. As set out in the Refund, Return
        &amp; Exchange Policy, these pieces are final sale and cannot be cancelled once production or material
        procurement has begun.
      </p>

      <h2>4. Prices and currency</h2>
      <p>
        Our prices are set in US dollars. For convenience the site can show prices in other currencies, converted
        at a rate we update periodically and rounded. The amount shown at checkout is the amount we ask your
        payment provider to charge. Your bank or card issuer may apply its own exchange rate or fees, which we do
        not control.
      </p>
      <p>
        Any tax that applies to your delivery country, and any discount code you use, is shown at checkout before
        you pay. Customs duties or import taxes charged by your country on delivery, if any, are your
        responsibility.
      </p>
      <p>
        If a piece is listed at an obviously incorrect price by mistake, we may cancel that order and refund what
        you paid.
      </p>

      <h2>5. Ordering and payment</h2>
      <p>
        Your order is placed when your payment is taken, and we will email a confirmation to the address you gave.
        Payments are processed by Square and Paystack; your card or bank details go directly to them and are not
        stored by us. If we cannot fulfil an order, for example because a piece sold out at the same moment, we
        will tell you and refund you.
      </p>

      <h2>6. Delivery</h2>
      <p>
        We deliver within Nigeria and internationally using courier partners, and send you tracking details when
        your order is dispatched. Delivery times vary by destination and are estimates. Please check that your
        address and phone number are correct; we cannot be responsible for delays or losses caused by incorrect
        details. See the <Link href="/order-guide">Order Guide</Link> for more.
      </p>

      <h2>7. Returns and refunds</h2>
      <p>
        All purchases are final sale. If your order arrives incorrect, damaged in transit or with a manufacturing
        defect, contact us within 48 hours of delivery with your order number and photographs, and we will put it
        right as described in the{' '}
        <Link href="/refund-policy">Refund, Return &amp; Exchange Policy</Link>. Nothing in these terms takes away
        rights you have under the law that applies to you.
      </p>

      <h2>8. Your account</h2>
      <p>
        You can order without an account. If you create one, keep your password to yourself and tell us if you
        think someone else has used your account. You can ask us to close your account at any time.
      </p>

      <h2>9. Using this website</h2>
      <p>
        The photographs, designs and text on this site belong to Bloomingdew. Please do not copy them for
        commercial use without asking us first, and please do not misuse the site, for example by trying to
        interfere with it or by submitting forms automatically.
      </p>

      <h2>10. Changes</h2>
      <p>
        We may update these terms from time to time. The version on this page when you place an order is the one
        that applies to that order.
      </p>
    </article>
  );
}
