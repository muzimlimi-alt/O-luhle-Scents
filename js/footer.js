/**
 * TOCA — Global Footer
 * Generates the footer HTML from one source of truth (like nav.js does
 * for the header) so every page gets the same footer without duplication.
 * Also injects the legal/info modal and wires up all interactions.
 * This file is included on every page except admin.html.
 */

(function () {
  'use strict';

  // ── SVG icons ──────────────────────────────────────────────────────────────
  var ICON_INSTAGRAM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="22" height="22"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="5"/><circle cx="17.5" cy="6.5" r="1.5" fill="currentColor" stroke="none"/></svg>';
  var ICON_FACEBOOK  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="22" height="22"><path d="M18 2h-3a5 5 0 00-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 011-1h3z"/></svg>';
  var ICON_TIKTOK    = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="22" height="22"><path d="M9 12a4 4 0 104 4V4a5 5 0 005 5"/></svg>';
  var ICON_X         = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="22" height="22"><path d="M4 4h4.5L20 20h-4.5z"/><path d="M4 20l6.6-6.6M13.4 10.6L20 4"/></svg>';
  var ICON_YOUTUBE   = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="22" height="22"><path d="M2.5 17a24 24 0 010-10 2 2 0 011.4-1.4 49.6 49.6 0 0116.2 0A2 2 0 0121.5 7a24 24 0 010 10 2 2 0 01-1.4 1.4 49.6 49.6 0 01-16.2 0A2 2 0 012.5 17"/><path d="M10 15l5-3-5-3z"/></svg>';
  var ICON_PINTEREST = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="22" height="22"><circle cx="12" cy="12" r="10"/><path d="M9.6 20.5l1.9-8"/><path d="M10.3 14.6c.6.6 1.4.9 2.3.9 2.3 0 3.9-2 3.9-4.6 0-2.5-2.1-4.3-4.6-4.3-2.8 0-4.6 2-4.6 4.2 0 .9.3 1.7.9 2.1"/></svg>';
  var ICON_LINKEDIN  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="22" height="22"><path d="M16 8a6 6 0 016 6v7h-4v-7a2 2 0 00-4 0v7h-4v-7a6 6 0 016-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/></svg>';

  // ── Social profiles ────────────────────────────────────────────────────────
  // Edited in the admin (Site Content → Footprint → Social media) as
  // social_<id>_url and social_<id>_handle. A blank link hides that network.
  // Until the card has been saved (no social_* setting exists), the built-in
  // profiles below stand. The server gives search engines the same links
  // (server/src/seo/social.js).
  var SOCIAL_NETWORKS = [
    { id: 'instagram', name: 'Instagram', aria: 'Follow us on Instagram', icon: ICON_INSTAGRAM },
    { id: 'facebook',  name: 'Facebook',  aria: 'Like our Facebook page', icon: ICON_FACEBOOK },
    { id: 'tiktok',    name: 'TikTok',    aria: 'Follow us on TikTok',    icon: ICON_TIKTOK },
    { id: 'x',         name: 'X',         aria: 'Follow us on X',         icon: ICON_X },
    { id: 'youtube',   name: 'YouTube',   aria: 'Watch us on YouTube',    icon: ICON_YOUTUBE },
    { id: 'pinterest', name: 'Pinterest', aria: 'Follow us on Pinterest', icon: ICON_PINTEREST },
    { id: 'linkedin',  name: 'LinkedIn',  aria: 'Follow us on LinkedIn',  icon: ICON_LINKEDIN }
  ];
  var SOCIAL_DEFAULTS = {
    instagram: { url: 'https://www.instagram.com/tocascents', handle: '@tocascents' },
    facebook:  { url: 'https://www.facebook.com/tocascents',  handle: 'TOCA Scents' },
    tiktok:    { url: 'https://www.tiktok.com/@tocascents',   handle: '@tocascents' }
  };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  // settings: the public content settings, or null to use the built-in profiles.
  function socialLinks(settings) {
    var configured = !!settings && Object.keys(settings).some(function (k) { return k.indexOf('social_') === 0; });
    return SOCIAL_NETWORKS.map(function (n) {
      var d = SOCIAL_DEFAULTS[n.id] || {};
      var url = String(configured ? settings['social_' + n.id + '_url'] || '' : d.url || '').trim();
      var handle = String(configured ? settings['social_' + n.id + '_handle'] || '' : d.handle || '').trim();
      return /^https?:\/\/\S+$/i.test(url) ? { network: n, url: url, handle: handle } : null;
    }).filter(Boolean);
  }

  function socialIconsHtml(links) {
    return links.map(function (l) {
      return '<a href="' + escapeHtml(l.url) + '" target="_blank" rel="noopener noreferrer" aria-label="' + l.network.aria + '">' + l.network.icon + '</a>';
    }).join('');
  }

  function socialListHtml(links) {
    return links.map(function (l) {
      return '<a href="' + escapeHtml(l.url) + '" target="_blank" rel="noopener noreferrer" class="legal-social__item" aria-label="' + l.network.name + '">' +
        '<span class="legal-social__icon">' + l.network.icon + '</span>' +
        '<span class="legal-social__label"><strong>' + l.network.name + '</strong>' +
          (l.handle ? '<small>' + escapeHtml(l.handle) + '</small>' : '') + '</span>' +
      '</a>';
    }).join('');
  }

  // Re-render both places once the saved profiles are known.
  function applySocialLinks(links) {
    var icons = document.querySelector('.footer__social');
    if (icons) {
      icons.innerHTML = socialIconsHtml(links);
      icons.style.display = links.length ? '' : 'none';
    }
    var list = document.querySelector('.legal-social');
    if (list) list.innerHTML = socialListHtml(links);
    // No profiles at all: drop the Connect tab and open on the next one.
    var tab = document.getElementById('tab-social');
    var panel = document.getElementById('panel-social');
    if (tab && panel) {
      tab.hidden = !links.length;
      if (!links.length && tab.classList.contains('active')) {
        var next = document.querySelector('.legal-tab:not([hidden])');
        if (next) next.click();
        panel.hidden = true;
      }
    }
  }

  function loadSocialLinks() {
    // content.js shares its settings request on the pages that load it.
    var request = window.TOCA_CONTENT || fetch('/api/admin/settings/public')
      .then(function (res) { return res.ok ? res.json() : null; })
      .catch(function () { return null; });
    request.then(function (settings) {
      if (settings && typeof settings === 'object') applySocialLinks(socialLinks(settings));
    });
  }

  // ── Footer HTML ────────────────────────────────────────────────────────────
  function buildFooter() {
    return '' +
      '<div class="container">' +
        '<div class="footer__grid">' +
          '<div class="footer__brand reveal">' +
            '<div class="footer__brand-name">TOCA</div>' +
            '<p data-content="footer_note">Luxury fragrances from Officina Del Toca. Extrait de parfum crafted for those who appreciate the finer things.</p>' +
            '<div class="footer__social">' + socialIconsHtml(socialLinks(null)) + '</div>' +
          '</div>' +
          '<div class="reveal reveal-delay-1">' +
            '<h4>Shop</h4>' +
            '<div class="footer__links">' +
              '<a href="shop.html" aria-label="Shop everything">Shop All</a><br>' +
              '<a href="shop.html?cat=perfume" aria-label="Shop perfumes">Perfumes</a><br>' +
              '<a href="shop.html?cat=candles" aria-label="Shop scented candles">Scented Candles</a><br>' +
              '<a href="shop.html?cat=bath-salts" aria-label="Shop scented bath salts">Scented Bath Salts</a><br>' +
              '<a href="shop.html?collection=discovery-sets" aria-label="Shop discovery sets">Discovery Sets</a><br>' +
            '</div>' +
          '</div>' +
          '<div class="reveal reveal-delay-2">' +
            '<h4>Discover</h4>' +
            '<div class="footer__links">' +
              '<a href="discover.html" aria-label="Find your scent">Find Your Scent</a><br>' +
              '<a href="guide.html" aria-label="Fragrance Guide">Fragrance Guide</a><br>' +
              '<a href="journal.html" aria-label="Scent Journal">Scent Journal</a><br>' +
              '<a href="shop.html?family=new" aria-label="New arrivals">New Arrivals</a><br>' +
            '</div>' +
          '</div>' +
          '<div class="reveal reveal-delay-3">' +
            '<h4>Support</h4>' +
            '<div class="footer__links">' +
              '<a href="track.html" aria-label="Track Order">Track Order</a><br>' +
              '<a href="quotes.html" aria-label="Request A Quote">Request A Quote</a><br>' +
              '<a href="index.html#contact" aria-label="Contact us">Contact Us</a><br>' +
              '<a href="tel:0761112096" class="footer__contact-link" aria-label="Call us">076 111 2096</a><br>' +
              '<a href="mailto:info@toca.co.za" aria-label="Email us">info@toca.co.za</a><br>' +
            '</div>' +
          '</div>' +
          '<div class="reveal reveal-delay-4">' +
            '<h4>Policies</h4>' +
            '<div class="footer__links">' +
              '<a href="/privacy" aria-label="Privacy Policy">Privacy Policy</a><br>' +
              '<a href="/returns" aria-label="Return & Refund Policy">Return &amp; Refund Policy</a><br>' +
              '<a href="/terms" aria-label="Terms of Service">Terms of Service</a><br>' +
              '<a href="/shipping" aria-label="Shipping & Delivery">Shipping &amp; Delivery</a><br>' +
              '<a href="/cookies" aria-label="Cookie Policy">Cookie Policy</a><br>' +
            '</div>' +
          '</div>' +
        '</div>' +
        // Payment logos row
        '<div class="footer__payments reveal">' +
          '<span class="footer__payments-label">We accept</span>' +
          '<div class="footer__payments-logos">' +
            // Visa
            '<svg class="footer__payment-icon" viewBox="0 0 48 32" aria-label="Visa"><rect width="48" height="32" rx="4" fill="#1A1F71"/>' +
              '<path d="M19.5 21h-2.7l1.7-10.5h2.7L19.5 21zm11.3-10.2c-.5-.2-1.4-.4-2.4-.4-2.6 0-4.5 1.4-4.5 3.4 0 1.5 1.3 2.3 2.4 2.8 1 .5 1.4.8 1.4 1.3 0 .7-.8 1-1.6 1-1.1 0-1.6-.2-2.5-.5l-.3-.2-.4 2.2c.6.3 1.8.5 3 .5 2.8 0 4.6-1.4 4.6-3.5 0-1.2-.7-2.1-2.2-2.8-.9-.5-1.5-.8-1.5-1.3 0-.4.5-.9 1.5-.9.9 0 1.5.2 2 .4l.2.1.3-2.1zm6.8 0h-2c-.6 0-1.1.2-1.4.8L30 21h2.8l.6-1.5h3.4l.3 1.5H40l-2.4-10.5h-2zm-2.3 6.8l1.4-3.9.2-.6.1.6.8 3.9h-2.5zM16 10.5l-2.6 7.2-.3-1.4c-.5-1.6-2-3.4-3.6-4.3l2.4 9h2.8l4.2-10.5H16z" fill="#fff"/>' +
              '<path d="M11.6 10.5H7.3l0 .2c3.3.9 5.5 2.9 6.4 5.4l-.9-4.7c-.2-.6-.7-.8-1.2-.9z" fill="#F9A533"/>' +
            '</svg>' +
            // Mastercard
            '<svg class="footer__payment-icon" viewBox="0 0 48 32" aria-label="Mastercard"><rect width="48" height="32" rx="4" fill="#252525"/>' +
              '<circle cx="19" cy="16" r="8" fill="#EB001B"/><circle cx="29" cy="16" r="8" fill="#F79E1B"/>' +
              '<path d="M24 10.3a8 8 0 010 11.4 8 8 0 010-11.4z" fill="#FF5F00"/>' +
            '</svg>' +
            // PayFast
            '<svg class="footer__payment-icon footer__payment-icon--wide" viewBox="0 0 72 32" aria-label="PayFast"><rect width="72" height="32" rx="4" fill="#00457C"/>' +
              '<text x="36" y="19" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif" font-size="10" font-weight="700">PayFast</text>' +
            '</svg>' +
            // EFT
            '<svg class="footer__payment-icon" viewBox="0 0 48 32" aria-label="EFT"><rect width="48" height="32" rx="4" fill="#2D6B4A"/>' +
              '<text x="24" y="19" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif" font-size="11" font-weight="700">EFT</text>' +
            '</svg>' +
          '</div>' +
        '</div>' +
        '<div class="footer__bottom reveal">' +
          '<span>&copy; ' + new Date().getFullYear() + ' TOCA (Pty) Ltd. All rights reserved.</span>' +
          '<span class="footer__bottom-links">' +
            '<button class="js-open-cookies" aria-label="Manage cookie preferences">Cookie Preferences</button>' +
            '<span class="footer__dot" aria-hidden="true">&middot;</span>' +
            '<span class="footer__credit">Site by <a href="https://culchar.co.za" target="_blank" rel="noopener noreferrer">Cul.Char</a></span>' +
          '</span>' +
        '</div>' +
      '</div>';
  }

  // ── Inject footer into DOM ─────────────────────────────────────────────────
  function injectFooter() {
    var footer = document.querySelector('footer.footer');
    if (!footer) return;
    // Replace whatever static HTML was in the footer
    footer.innerHTML = buildFooter();
    // The footer's blocks are .reveal: hidden until js/app.js fades them in
    // (it watches content as it's added). Pages that don't load app.js
    // (sign-in, unsubscribe) would keep the footer invisible, so show it
    // outright there.
    if (typeof window.initScrollReveal !== 'function') {
      footer.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('visible'); });
    }
  }

  // ── Modal HTML ─────────────────────────────────────────────────────────────
  var MODAL_HTML = '' +
'<div class="legal-overlay js-legal-overlay" role="dialog" aria-modal="true" aria-labelledby="legal-modal-title" hidden>' +
'  <div class="legal-modal">' +
'    <button class="legal-modal__close js-legal-close" aria-label="Close">' +
'      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20">' +
'        <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>' +
'      </svg>' +
'    </button>' +
'' +
'    <nav class="legal-modal__nav" role="tablist" aria-label="Information sections">' +
'      <button class="legal-tab active" role="tab" aria-selected="true"  data-tab="social"  id="tab-social">Connect</button>' +
'      <button class="legal-tab"        role="tab" aria-selected="false" data-tab="refund"  id="tab-refund">Refund Policy</button>' +
'      <button class="legal-tab"        role="tab" aria-selected="false" data-tab="privacy" id="tab-privacy">Privacy Policy</button>' +
'      <button class="legal-tab"        role="tab" aria-selected="false" data-tab="terms"   id="tab-terms">Terms of Service</button>' +
'      <button class="legal-tab"        role="tab" aria-selected="false" data-tab="contact" id="tab-contact">Contact</button>' +
'    </nav>' +
'' +
'    <div class="legal-modal__body">' +
'' +
'      <section class="legal-panel active" id="panel-social" role="tabpanel" aria-labelledby="tab-social">' +
'        <h2 class="legal-panel__title" id="legal-modal-title">Follow Us</h2>' +
'        <p class="legal-panel__lead">Stay in the world of TOCA — new arrivals, stories, and exclusive offers.</p>' +
'        <div class="legal-social">' + socialListHtml(socialLinks(null)) + '</div>' +
'      </section>' +
'' +
'      <section class="legal-panel" id="panel-refund" role="tabpanel" aria-labelledby="tab-refund" hidden>' +
'        <h2 class="legal-panel__title">Refund Policy</h2>' +
'        <p>We want you to love your fragrance. If something isn\'t right, here\'s how we handle returns.</p>' +
'        <h3>Returns</h3>' +
'        <p>We accept returns within <strong>14 days</strong> of delivery, provided the product is <strong>unopened and in its original, sealed packaging</strong>. Due to the nature of fragrance products, we cannot accept returns on opened or used bottles for hygiene reasons.</p>' +
'        <h3>Exchanges</h3>' +
'        <p>If you received a damaged or incorrect item, we will exchange it at no additional cost. Please contact us within <strong>7 days</strong> of receiving your order with photographic evidence of the issue.</p>' +
'        <h3>How to Return</h3>' +
'        <ol>' +
'          <li>Email us at <a href="mailto:returns@toca.co.za">returns@toca.co.za</a> with your order number and reason for return.</li>' +
'          <li>We will issue a return authorisation and shipping instructions.</li>' +
'          <li>Pack the item securely in its original packaging.</li>' +
'          <li>Return shipping costs are the customer\'s responsibility, except in cases of our error.</li>' +
'        </ol>' +
'        <h3>Refunds</h3>' +
'        <p>Once your return is received and inspected, we will notify you by email. Approved refunds are processed within <strong>5–10 business days</strong> to your original payment method.</p>' +
'        <p class="legal-note">Gift cards and sale items are final sale and cannot be returned.</p>' +
'        <p style="margin-top:20px;padding-top:16px;border-top:1px solid var(--color-border-light);font-size:0.8rem;">' +
'          <a href="/returns" style="color:var(--color-gold-dark);">Read the full Return &amp; Refund Policy ›</a>' +
'        </p>' +
'      </section>' +
'' +
'      <section class="legal-panel" id="panel-privacy" role="tabpanel" aria-labelledby="tab-privacy" hidden>' +
'        <h2 class="legal-panel__title">Privacy Policy</h2>' +
'        <p>TOCA ("we", "us") is committed to protecting your personal information in accordance with the <strong>Protection of Personal Information Act (POPIA)</strong> of South Africa.</p>' +
'        <h3>What We Collect</h3>' +
'        <p>When you place an order or browse our site, we may collect: your name, email address, phone number, delivery address, payment details (processed securely by our payment provider), and browsing behaviour on our site.</p>' +
'        <h3>How We Use Your Information</h3>' +
'        <ul>' +
'          <li>To process and fulfil your orders</li>' +
'          <li>To communicate with you about your order status</li>' +
'          <li>To send you fragrance guides, new arrivals, and exclusive offers (with your consent)</li>' +
'          <li>To improve our website and customer experience</li>' +
'        </ul>' +
'        <h3>Sharing Your Information</h3>' +
'        <p>We do not sell your personal data. We share information only with service providers necessary to operate our business (e.g. payment gateways, courier services), under strict confidentiality agreements.</p>' +
'        <h3>Your Rights</h3>' +
'        <p>You have the right to access, correct, or request deletion of your personal information at any time. Contact us at <a href="mailto:privacy@toca.co.za">privacy@toca.co.za</a>.</p>' +
'        <h3>Cookies</h3>' +
'        <p>We use essential cookies to maintain your shopping cart and session. No third-party tracking cookies are set without your consent.</p>' +
'        <p style="margin-top:20px;padding-top:16px;border-top:1px solid var(--color-border-light);font-size:0.8rem;">' +
'          <a href="/privacy" style="color:var(--color-gold-dark);">Read the full Privacy Policy ›</a>' +
'        </p>' +
'      </section>' +
'' +
'      <section class="legal-panel" id="panel-terms" role="tabpanel" aria-labelledby="tab-terms" hidden>' +
'        <h2 class="legal-panel__title">Terms of Service</h2>' +
'        <h3>Introduction</h3>' +
'        <p>By using this website and placing orders, you agree to these Terms of Service. TOCA is a South African retailer of premium fragrances ("the Site").</p>' +
'        <h3>Who May Order</h3>' +
'        <p>Orders may be placed by individuals of legal age in their country of residence. By placing an order you confirm that you are authorised to use the payment method provided.</p>' +
'        <h3>Pricing</h3>' +
'        <p>All prices are displayed in South African Rand (ZAR) and include VAT. We reserve the right to correct pricing errors and will notify you before processing your order if a discrepancy is found.</p>' +
'        <h3>Order Confirmation</h3>' +
'        <p>An order is confirmed once payment is successfully processed and you receive a confirmation email. This email constitutes your receipt of purchase.</p>' +
'        <h3>Shipping</h3>' +
'        <p>We ship nationwide across South Africa. Estimated delivery times and shipping fees are shown at checkout. Delivery timelines are estimates and may vary due to courier delays.</p>' +
'        <h3>Payment</h3>' +
'        <p>We accept major credit and debit cards, EFT, and other methods displayed at checkout, processed securely via PayFast.</p>' +
'        <h3>Limitation of Liability</h3>' +
'        <p>To the extent permitted by law, TOCA is not liable for indirect or consequential damages arising from the use of our products or website.</p>' +
'        <h3>Governing Law</h3>' +
'        <p>These terms are governed by the laws of the Republic of South Africa.</p>' +
'        <p style="margin-top:20px;padding-top:16px;border-top:1px solid var(--color-border-light);font-size:0.8rem;">' +
'          <a href="/terms" style="color:var(--color-gold-dark);">Read the full Terms of Service ›</a>' +
'        </p>' +
'      </section>' +
'' +
'      <section class="legal-panel" id="panel-contact" role="tabpanel" aria-labelledby="tab-contact" hidden>' +
'        <h2 class="legal-panel__title">Contact Us</h2>' +
'        <p class="legal-panel__lead">We\'re here to help. Reach us through any of the channels below.</p>' +
'        <div class="legal-contact-grid">' +
'          <div class="legal-contact-item">' +
'            <span class="legal-contact-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="20" height="20"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.89 9.1a19.79 19.79 0 01-3.07-8.67A2 2 0 012.81 0h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L7 7.91a16 16 0 006.06 6.06l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 14.92v2z"/></svg></span>' +
'            <div><strong>Phone</strong><a href="tel:0761112096">076 111 2096</a></div>' +
'          </div>' +
'          <div class="legal-contact-item">' +
'            <span class="legal-contact-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="20" height="20"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg></span>' +
'            <div><strong>Email</strong><a href="mailto:info@toca.co.za">info@toca.co.za</a></div>' +
'          </div>' +
'          <div class="legal-contact-item">' +
'            <span class="legal-contact-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="20" height="20"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg></span>' +
'            <div><strong>Location</strong><span>South Africa — Nationwide Shipping</span></div>' +
'          </div>' +
'          <div class="legal-contact-item">' +
'            <span class="legal-contact-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="20" height="20"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></span>' +
'            <div><strong>Response Time</strong><span>Within 24 hours on business days</span></div>' +
'          </div>' +
'        </div>' +
'        <p style="margin-top:28px;font-size:0.82rem;color:var(--color-text-light);">For returns and refund queries, please email <a href="mailto:returns@toca.co.za">returns@toca.co.za</a> with your order number.</p>' +
'      </section>' +
'' +
'    </div>' +
'  </div>' +
'</div>';

  // ── Inject modal into DOM ──────────────────────────────────────────────────
  function initModal() {
    var frag = document.createRange().createContextualFragment(MODAL_HTML);
    document.body.appendChild(frag);

    var overlay  = document.querySelector('.js-legal-overlay');
    var closeBtn = document.querySelector('.js-legal-close');
    var tabs     = document.querySelectorAll('.legal-tab');
    var panels   = document.querySelectorAll('.legal-panel');

    document.addEventListener('click', function (e) {
      var trigger = e.target.closest('.js-open-legal');
      if (trigger) {
        e.preventDefault();
        openModal(trigger.dataset.legalTab);
      }
    });

    closeBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !overlay.hidden) closeModal();
    });

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var target = this.dataset.tab;
        tabs.forEach(function (t) { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
        panels.forEach(function (p) { p.classList.remove('active'); p.hidden = true; });
        this.classList.add('active');
        this.setAttribute('aria-selected', 'true');
        var panel = document.getElementById('panel-' + target);
        if (panel) { panel.classList.add('active'); panel.hidden = false; }
      });
    });

    function openModal(startTab) {
      overlay.hidden = false;
      document.body.style.overflow = 'hidden';
      var requestedTab = startTab && document.querySelector('.legal-tab[data-tab="' + startTab + '"]:not([hidden])');
      var firstTab = document.querySelector('.legal-tab:not([hidden])');
      if (requestedTab) { requestedTab.click(); requestedTab.focus(); }
      else if (firstTab) { firstTab.focus(); }
    }

    function closeModal() {
      overlay.hidden = true;
      document.body.style.overflow = '';
    }
  }

  // ── Init ───────────────────────────────────────────────────────────────────
  function init() {
    injectFooter();
    initModal();
    loadSocialLinks();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());
