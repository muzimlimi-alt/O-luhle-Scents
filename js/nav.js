/* ============================================================
   TOCA — Shared Navigation (every storefront page)
   Generates the header navbar and mobile menu from one source
   of truth. Replaces the per-page hardcoded nav HTML.

   Pages opt in via <header class="header" data-nav="standard">
   (or just <header class="header"> which defaults to standard).
   Checkout/success pages use data-nav="checkout" or "minimal"
   to keep their focused layouts untouched.

   Runs before header.js (which adds search/account icons into
   the .nav-icons container this script creates) and before
   app.js (which wires the hamburger click handler).
   ============================================================ */
(function () {
  'use strict';

  var CART_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/></svg>';

  var NAV_LINKS = [
    { href: 'index.html', label: 'Home', match: ['index.html', '/'] },
    {
      href: 'shop.html', label: 'Shop', match: ['shop.html'],
      dropdown: [
        { href: 'shop.html', label: 'All Products' },
        { href: 'shop.html?cat=perfume', label: 'Perfumes' },
        { href: 'shop.html?cat=candles', label: 'Scented Candles' },
        { href: 'shop.html?cat=bath-salts', label: 'Bath Salts' },
        { href: 'shop.html?family=gift_set', label: 'Gift Sets' },
        { divider: true },
        { href: 'sale.html', label: 'Sale' },
        { href: 'shop.html?sort=favourites', label: 'Favourites' },
        { href: 'shop.html?family=new', label: 'New Arrivals' },
      ]
    },
    { href: 'sale.html', label: 'Sale', match: ['sale.html'] },
    {
      // Editorial/content grouped under Journal so the top bar stays short.
      // Discover lives here (it's a content experience, not a category), which
      // frees a top-level slot and keeps the centred logo room to breathe.
      href: 'journal.html', label: 'Journal',
      match: ['journal.html', 'journal-article.html', 'guide.html', 'discover.html'],
      dropdown: [
        { href: 'journal.html', label: 'The Scent Journal' },
        { href: 'discover.html', label: 'Discover Your Scent' },
        { href: 'guide.html', label: 'Fragrance Guide' },
      ]
    },
    { href: 'quotes.html', label: 'Professional', match: ['quotes.html'] },
    { href: 'track.html', label: 'Track Order', match: ['track.html'] },
  ];

  var MOBILE_LINKS = [
    { href: 'index.html', label: 'Home' },
    { href: 'shop.html', label: 'Shop All' },
    { href: 'shop.html?cat=perfume', label: 'Perfumes' },
    { href: 'shop.html?cat=candles', label: 'Scented Candles' },
    { href: 'shop.html?cat=bath-salts', label: 'Bath Salts' },
    { href: 'shop.html?family=gift_set', label: 'Gift Sets' },
    { href: 'sale.html', label: 'Sale' },
    { href: 'discover.html', label: 'Discover Your Scent' },
    { href: 'journal.html', label: 'Scent Journal' },
    { href: 'guide.html', label: 'Fragrance Guide' },
    { href: 'quotes.html', label: 'Professional' },
    { href: 'track.html', label: 'Track Order' },
    { href: 'cart.html', label: 'Cart' },
  ];

  function currentPage() {
    var p = window.location.pathname;
    var base = p.substring(p.lastIndexOf('/') + 1) || 'index.html';
    return base;
  }

  function isActive(link) {
    var page = currentPage();
    if (link.match) return link.match.some(function (m) { return m === page; });
    return link.href === page;
  }

  function buildDesktopLinks() {
    var page = currentPage();
    return NAV_LINKS.map(function (link) {
      var active = isActive(link) ? ' class="active"' : '';
      if (link.dropdown) {
        var items = link.dropdown.map(function (item) {
          if (item.divider) return '<li class="nav-dropdown__divider"></li>';
          return '<li><a href="' + item.href + '">' + item.label + '</a></li>';
        }).join('');
        return '<div class="nav-dropdown-wrap">' +
          '<a href="' + link.href + '"' + active + '>' + link.label + ' <svg class="nav-dropdown__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><path d="M6 9l6 6 6-6"/></svg></a>' +
          '<ul class="nav-dropdown">' + items + '</ul>' +
          '</div>';
      }
      return '<a href="' + link.href + '"' + active + '>' + link.label + '</a>';
    }).join('');
  }

  function buildMobileMenu() {
    var page = currentPage();
    var links = MOBILE_LINKS.map(function (link) {
      var active = link.href === page ? ' class="active"' : '';
      return '<a href="' + link.href + '"' + active + '>' + link.label + '</a>';
    }).join('');

    return '<div class="mobile-menu">' +
      links +
      '<div class="mobile-menu__footer">' +
        '<p style="margin-bottom:8px;">Contact: 076 111 2096</p>' +
        '<p>info@toca.co.za</p>' +
      '</div>' +
    '</div>';
  }

  function buildNavbar() {
    return '<nav class="navbar">' +
      '<div class="navbar__left">' +
        '<div class="hamburger" aria-label="Menu"><span></span><span></span><span></span></div>' +
        '<div class="nav-links">' + buildDesktopLinks() + '</div>' +
      '</div>' +
      '<a href="index.html" class="navbar__logo">TOCA</a>' +
      '<div class="navbar__right">' +
        '<div class="nav-icons">' +
          '<a href="#" class="nav-icon js-open-cart" aria-label="Cart">' +
            CART_SVG +
            '<span class="nav-icon__badge cart-count" style="display:none">0</span>' +
          '</a>' +
        '</div>' +
      '</div>' +
    '</nav>';
  }

  function init() {
    var header = document.querySelector('header.header');
    if (!header) return;

    var navType = (header.getAttribute('data-nav') || 'standard').toLowerCase();
    if (navType === 'checkout' || navType === 'minimal') return;

    // Preserve special attributes
    var isHeroNav = header.hasAttribute('data-hero-nav');

    // Replace header content
    header.innerHTML = buildNavbar();

    // Restore hero-nav attribute (used by index.html for transparent-over-hero behaviour)
    if (isHeroNav) header.setAttribute('data-hero-nav', '');

    // Insert mobile menu after header
    var existing = document.querySelector('.mobile-menu');
    if (existing) existing.remove();
    header.insertAdjacentHTML('afterend', buildMobileMenu());

    // The storefront sells in ZAR only. Clear any currency a visitor picked
    // back when the header had a selector, so prices aren't shown as "$1 299".
    try { localStorage.removeItem('toca_currency'); } catch (e) { /* private browsing */ }

    // Announcement bar — show active campaign or sale promotion
    loadAnnouncementBar(header);
  }

  function loadAnnouncementBar(header) {
    if (sessionStorage.getItem('toca_announcement_dismissed')) return;
    fetch('/api/promotions/sale?limit=1').then(function (r) {
      if (!r.ok) return;
      return r.json();
    }).then(function (data) {
      if (!data || !data.products || !data.products.length) return;
      var bar = document.createElement('div');
      bar.className = 'announcement-bar';
      bar.setAttribute('role', 'status');
      bar.innerHTML = '<span>Limited Time Offer — <a href="sale.html">Shop the Sale</a></span>' +
        '<button class="announcement-bar__close" aria-label="Dismiss">&times;</button>';
      header.parentNode.insertBefore(bar, header);
      bar.querySelector('.announcement-bar__close').addEventListener('click', function () {
        bar.remove();
        sessionStorage.setItem('toca_announcement_dismissed', '1');
      });
    }).catch(function () { /* silent — no bar shown */ });
  }

  // Run synchronously if DOM is ready, otherwise on DOMContentLoaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());
