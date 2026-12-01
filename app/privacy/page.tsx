import Link from 'next/link';
import { pageMetadata } from '../../lib/seo';

// ─────────────────────────────────────────────────────────────────────────────
// DRAFT — NEEDS THE OWNER'S REVIEW (AND IDEALLY A LAWYER'S) BEFORE IT IS RELIED ON.
//
// This page was written from what the code actually does on 30 November 2026.
// It describes behaviour; it is not legal advice and makes no claim of
// compliance with any particular law. Before treating it as final, the owner
// should confirm at least:
//   - the legal name and address of the business (the "who we are" section
//     only says what the site itself says: Bloomingdew, Lagos, Nigeria);
//   - how long order, enquiry and abandoned-checkout records are really kept
//     (the code never deletes them, and the text says so plainly);
//   - that the list of service providers matches the live accounts. It was
//     taken from the code: Supabase, Vercel, Square, Paystack, Resend, TikTok.
//     Stripe routes also exist in the repository but the checkout does not use
//     them, so Stripe is not listed; add it if that changes;
//   - which data-protection laws apply to the customers actually served
//     (Nigeria, UK, EU, US), and whether a named contact is required.
// If the code changes what is collected or who receives it, update this page.
// ─────────────────────────────────────────────────────────────────────────────

export const metadata = pageMetadata({
  title: 'Privacy Policy',
  description: 'What personal information Bloomingdew collects when you browse, order or get in touch, why, who processes it for us, and the choices you have.',
  path: '/privacy',
});

const LAST_UPDATED = '30 November 2026';

export default function PrivacyPage() {
  return (
    <article className="prose">
      <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.28em', textTransform: 'uppercase', color: '#C9A882', marginBottom: '1rem' }}>
        Bloomingdew
      </p>
      <h1>Privacy Policy</h1>
      <p style={{ fontSize: '0.8rem', color: '#9A8F87' }}>Last updated: {LAST_UPDATED}</p>

      <p style={{ marginTop: '1.5rem' }}>
        This page explains, in plain terms, what information this website collects about you, what we use it for,
        and which companies handle it on our behalf. We collect what we need to make and deliver your order and to
        answer you when you write to us. We do not sell your information.
      </p>

      <h2>Who we are</h2>
      <p>
        Bloomingdew is a clothing studio based in Lagos, Nigeria. This policy covers www.bloomingdew.com. For
        anything about your information, email{' '}
        <a href="mailto:info@bloomingdew.com">info@bloomingdew.com</a>.
      </p>

      <h2>What we collect, and why</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">What</th>
              <th scope="col">Why</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">You place an order</th>
              <td>Name, email, phone number, delivery address, the pieces, sizes and colours ordered, the amount paid and a payment reference.</td>
              <td>To make, send and support your order, email you a confirmation and dispatch notice, and keep business records.</td>
            </tr>
            <tr>
              <th scope="row">You pay</th>
              <td>Your card or bank details are entered directly with our payment provider. They never reach our servers and we do not store them.</td>
              <td>To take payment.</td>
            </tr>
            <tr>
              <th scope="row">You start checkout but do not finish</th>
              <td>The email address and first name you entered, and what was in your bag.</td>
              <td>So we can see that an order was left unfinished, and may get in touch about it.</td>
            </tr>
            <tr>
              <th scope="row">You create an account</th>
              <td>Name, email and a password (stored by our login provider in hashed form; we cannot see it). Optionally a phone number, birthday and saved addresses. Your order history and wishlist are linked to the account.</td>
              <td>To let you sign in, see your orders and check out faster.</td>
            </tr>
            <tr>
              <th scope="row">You send an enquiry</th>
              <td>Name, email and your message. For made-to-order and custom requests also the occasion, any budget you mention, and the body measurements you choose to give.</td>
              <td>To reply, quote and make the piece.</td>
            </tr>
            <tr>
              <th scope="row">You join the newsletter</th>
              <td>Your email address.</td>
              <td>To tell you about new collections. Ask us at any time and we will remove you.</td>
            </tr>
            <tr>
              <th scope="row">You browse</th>
              <td>Your approximate country (from your IP address, provided by our host), used once to pick a currency. Anonymous page-view and page-speed statistics. Your IP address is also used briefly to limit abuse of our forms.</td>
              <td>To show prices in a sensible currency, keep the site fast and keep it secure.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 id="cookies">Cookies and storage on your device</h2>
      <p>The site keeps a small number of things in your browser:</p>
      <ul>
        <li><strong>Currency</strong> (cookies <code>bd_currency</code> and <code>bd_currency_src</code>, one year): the currency you chose or that we detected.</li>
        <li><strong>Your bag and wishlist</strong> (browser storage): so they are still there when you come back. A random identifier (<code>bd_session_id</code>) holds stock for the pieces in your bag for a short time.</li>
        <li><strong>Sign-in</strong> (browser storage): keeps you signed in to your account.</li>
        <li><strong>Your cookie choice</strong> (cookie <code>bd_consent</code>, six months): remembers whether you accepted or declined marketing tracking.</li>
      </ul>
      <p>
        These are needed for the shop to work and are always on. One thing is optional:
      </p>
      <ul>
        <li>
          <strong>TikTok pixel.</strong> If, and only if, you choose Accept in the cookie notice, we load a TikTok
          script that records which pages you view and whether you add to your bag or buy, so we can tell which of
          our adverts work. It sets its own cookies. When you complete an order after accepting, our server also
          sends TikTok a record of the purchase with your email address and phone number in hashed (scrambled)
          form, your IP address and your browser type, so the sale can be matched to an advert. If you decline,
          none of this happens. The pixel is never loaded on sign-in or account pages.
        </li>
      </ul>
      <p>
        You can change your mind at any time using <strong>Cookie settings</strong> at the bottom of every page.
        If your browser sends a Global Privacy Control signal, we treat that as a decline and do not show the notice.
      </p>

      <h2>Who handles your information for us</h2>
      <p>We use these companies to run the shop. Each receives only what it needs for its job.</p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Company</th>
              <th scope="col">What it does for us</th>
            </tr>
          </thead>
          <tbody>
            <tr><th scope="row">Supabase</th><td>Stores our database (orders, accounts, enquiries, wishlists), product photos, and handles sign-in.</td></tr>
            <tr><th scope="row">Vercel</th><td>Hosts the website and provides cookie-free visit and page-speed statistics.</td></tr>
            <tr><th scope="row">Square</th><td>Takes card payments.</td></tr>
            <tr><th scope="row">Paystack</th><td>Takes payments where the Paystack option is offered at checkout.</td></tr>
            <tr><th scope="row">Resend</th><td>Sends our emails: order confirmations, dispatch notices, welcome emails and replies to enquiries.</td></tr>
            <tr><th scope="row">TikTok</th><td>Advert measurement, only if you accept it (see above).</td></tr>
            <tr><th scope="row">DHL and GIG (couriers)</th><td>Deliver your order. They receive your name, address and phone number.</td></tr>
          </tbody>
        </table>
      </div>
      <p>
        Some of these companies store or process information outside Nigeria and outside your own country.
        We do not sell or rent your information, and we do not share it with anyone else unless the law requires it.
      </p>

      <h2>How long we keep it</h2>
      <p>
        Order records are kept for as long as we need them for customer service, accounting and tax.
        Account details are kept until you ask us to close your account. Enquiries, newsletter sign-ups and
        records of unfinished checkouts are kept until you ask us to delete them or we no longer need them.
        We do not currently delete these automatically, so if you would like something removed, please ask.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>See or correct your details in <Link href="/account">your account</Link>, or ask us for a copy of what we hold.</li>
        <li>Ask us to delete your account, your enquiry, or your newsletter sign-up.</li>
        <li>Accept or decline marketing tracking at any time through Cookie settings.</li>
      </ul>
      <p>
        Email <a href="mailto:info@bloomingdew.com">info@bloomingdew.com</a> and we will respond as soon as we can.
        We may need to keep some order information where the law requires us to. Depending on where you live, you
        may have further rights under your local data-protection law, including the right to complain to your
        data-protection authority.
      </p>

      <h2>Children</h2>
      <p>This shop is intended for adults. We do not knowingly collect information from children.</p>

      <h2>Changes to this policy</h2>
      <p>
        If we change what we collect or who we share it with, we will update this page and the date at the top.
        See also our <Link href="/terms">Terms</Link> and <Link href="/refund-policy">Refund, Return &amp; Exchange Policy</Link>.
      </p>
    </article>
  );
}
