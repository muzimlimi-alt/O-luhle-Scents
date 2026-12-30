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
        { href: 'sale.html', label: 'Sale', saleOnly: true },
        { href: 'shop.html?sort=favourites', label: 'Favourites' },
        { href: 'shop.html?family=new', label: 'New Arrivals' },
      ]
    },
    // saleOnly: hidden until a live sale is confirmed (see loadSaleState), so
    // customers are never sent to an empty "no items on sale" page.
    { href: 'sale.html', label: 'Sale', match: ['sale.html'], saleOnly: true },
    {
      // Editorial + discovery content grouped under "Discover" so the top bar
      // stays short. These are content experiences, not categories, which frees
      // a top-level slot and keeps the centred logo room to breathe. The parent
      // opens the Scent Journal; the quiz/guide sit under it. Inner quiz item is
      // "Scent Quiz" (not "Discover Your Scent") to avoid "Discover > Discover".
      href: 'journal.html', label: 'Discover',
      match: ['journal.html', 'journal-article.html', 'guide.html', 'discover.html'],
      dropdown: [
        { href: 'journal.html', label: 'The Scent Journal' },
        { href: 'discover.html', label: 'Scent Quiz' },
        { href: 'guide.html', label: 'Fragrance Guide' },
      ]
    },
    { href: 'quotes.html', label: 'For Business', match: ['quotes.html'] },
    // Track Order is a customer service, not a browse category, so it lives as a
    // small utility link beside the icons (see buildNavbar), not in the main nav.
  ];

  var MOBILE_LINKS = [
    { href: 'index.html', label: 'Home' },
    { href: 'shop.html', label: 'Shop All' },
    { href: 'shop.html?cat=perfume', label: 'Perfumes' },
    { href: 'shop.html?cat=candles', label: 'Scented Candles' },
    { href: 'shop.html?cat=bath-salts', label: 'Bath Salts' },
    { href: 'shop.html?family=gift_set', label: 'Gift Sets' },
    { href: 'sale.html', label: 'Sale', saleOnly: true },
    { href: 'discover.html', label: 'Scent Quiz' },
    { href: 'journal.html', label: 'The Scent Journal' },
    { href: 'guide.html', label: 'Fragrance Guide' },
    { href: 'quotes.html', label: 'For Business' },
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

  // Whether this session has already confirmed a live sale, so saleOnly links
  // can render visible straight away (no flash-in) on later pages. The first
  // page of a session starts hidden and loadSaleState() reveals it if active.
  function saleKnownActive() {
    try { return sessionStorage.getItem('toca_has_sale') === '1'; } catch (e) { return false; }
  }

  // Extra attributes for a saleOnly link: a hook class to toggle, plus `hidden`
  // until a sale is known active this session.
  function saleOnlyAttrs(link) {
    if (!link.saleOnly) return { cls: '', hidden: '' };
    return { cls: 'js-sale-link', hidden: saleKnownActive() ? '' : ' hidden' };
  }

  function buildDesktopLinks() {
    var page = currentPage();
    return NAV_LINKS.map(function (link) {
      var classes = isActive(link) ? ['active'] : [];
      if (link.dropdown) {
        var items = link.dropdown.map(function (item) {
          if (item.divider) return '<li class="nav-dropdown__divider"></li>';
          var sa = saleOnlyAttrs(item);
          var liCls = sa.cls ? ' class="' + sa.cls + '"' : '';
          return '<li' + liCls + sa.hidden + '><a href="' + item.href + '">' + item.label + '</a></li>';
        }).join('');
        var dropCls = classes.length ? ' class="' + classes.join(' ') + '"' : '';
        return '<div class="nav-dropdown-wrap">' +
          '<a href="' + link.href + '"' + dropCls + '>' + link.label + ' <svg class="nav-dropdown__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><path d="M6 9l6 6 6-6"/></svg></a>' +
          '<ul class="nav-dropdown">' + items + '</ul>' +
          '</div>';
      }
      var sa = saleOnlyAttrs(link);
      if (sa.cls) classes.push(sa.cls);
      var clsAttr = classes.length ? ' class="' + classes.join(' ') + '"' : '';
      return '<a href="' + link.href + '"' + clsAttr + sa.hidden + '>' + link.label + '</a>';
    }).join('');
  }

  function buildMobileMenu() {
    var page = currentPage();
    var links = MOBILE_LINKS.map(function (link) {
      var classes = link.href === page ? ['active'] : [];
      var sa = saleOnlyAttrs(link);
      if (sa.cls) classes.push(sa.cls);
      var clsAttr = classes.length ? ' class="' + classes.join(' ') + '"' : '';
      return '<a href="' + link.href + '"' + clsAttr + sa.hidden + '>' + link.label + '</a>';
    }).join('');

    // role=dialog + aria-modal so screen readers know this is a modal nav.
    // The close button is always visible at the top of the drawer so the menu
    // is escapable even when the link list overflows the viewport.
    return '<div class="mobile-menu" id="mobileMenu" role="dialog" aria-modal="true" aria-label="Site navigation" aria-hidden="true">' +
      '<button type="button" class="mobile-menu__close" aria-label="Close menu">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
      '</button>' +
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
        '<button type="button" class="hamburger" aria-label="Open menu" aria-expanded="false" aria-controls="mobileMenu"><span></span><span></span><span></span></button>' +
        '<div class="nav-links">' + buildDesktopLinks() + '</div>' +
      '</div>' +
      '<a href="index.html" class="navbar__logo">TOCA</a>' +
      '<div class="navbar__right">' +
        '<a href="track.html" class="nav-utility' + (currentPage() === 'track.html' ? ' active' : '') + '">Track order</a>' +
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

    // Toggle the "Sale" nav link (the announcement bar is owned by js/header.js).
    loadSaleState();
  }

  // Show or hide every saleOnly link (top-level, Shop dropdown, mobile menu).
  function applySaleLinks(hasSale) {
    var els = document.querySelectorAll('.js-sale-link');
    for (var i = 0; i < els.length; i++) els[i].hidden = !hasSale;
  }

  // Shared, memoised sale lookup: one request per page serves BOTH the "Sale"
  // nav link (here) and the announcement bar (js/header.js), so the sale API is
  // never hit twice and the two scripts agree on a single answer.
  window.tocaSaleState = function () {
    if (!window.__tocaSalePromise) {
      window.__tocaSalePromise = fetch('/api/promotions/sale?limit=1').then(function (r) {
        return r.ok ? r.json() : null;
      }).then(function (data) {
        var hasSale = !!(data && data.products && data.products.length);
        try { sessionStorage.setItem('toca_has_sale', hasSale ? '1' : '0'); } catch (e) { /* private browsing */ }
        return hasSale;
      }).catch(function () {
        // Offline/error — fall back to whatever we last knew this session.
        return sessionStorage.getItem('toca_has_sale') === '1';
      });
    }
    return window.__tocaSalePromise;
  };

  // The "Sale" nav link only exists while at least one product is on sale, so
  // customers are never sent to an empty sale page. The announcement bar is
  // owned entirely by js/header.js (which decides owner-announcement vs sale
  // priority), so nav.js no longer inserts a bar of its own.
  function loadSaleState() {
    window.tocaSaleState().then(applySaleLinks);
  }

  // Run synchronously if DOM is ready, otherwise on DOMContentLoaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());
