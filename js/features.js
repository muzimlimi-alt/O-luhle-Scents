/**
 * TOCA — Storefront Features
 * Recently viewed, cart nudge, share product, back-in-stock, mood
 * section, bundle display, scent profile and discovery set banner.
 *
 * Loaded on every page; each feature self-activates if its DOM hook exists.
 */

(function () {
  'use strict';

  var esc = function (s) { return String(s ?? '').replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var FREE_DELIVERY_THRESHOLD = 1500;
  var RECENTLY_VIEWED_KEY = 'toca_recently_viewed';
  var MAX_RECENTLY_VIEWED = 12;

  /* ================================================================
     1. RECENTLY VIEWED
     ================================================================ */
  function getRecentlyViewed() {
    try { return JSON.parse(localStorage.getItem(RECENTLY_VIEWED_KEY) || '[]'); }
    catch { return []; }
  }

  function saveRecentlyViewed(items) {
    try { localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(items.slice(0, MAX_RECENTLY_VIEWED))); }
    catch { /* quota */ }
  }

  /**
   * Track a product view. Called from product-detail.js after product loads.
   * Stores: { id, name, image, price, currency }
   */
  window.trackRecentlyViewed = function (product) {
    if (!product || !product.id) return;
    var items = getRecentlyViewed().filter(function (p) { return p.id !== product.id; });
    items.unshift({
      id: product.id,
      name: product.name,
      image: product.primaryImage ? 'images/products/' + product.primaryImage : '',
      price: product.variants && product.variants[0] ? product.variants[0].price : 0,
      currency: product.variants && product.variants[0] ? (product.variants[0].currency || 'ZAR') : 'ZAR'
    });
    saveRecentlyViewed(items);
  };

  /** Render recently viewed section if container exists. Excludes current product. */
  function renderRecentlyViewed() {
    var container = document.getElementById('recently-viewed-products');
    if (!container) return;
    var items = getRecentlyViewed();
    // On product detail page, exclude current product
    var params = new URLSearchParams(window.location.search);
    var currentId = params.get('id');
    if (currentId) items = items.filter(function (p) { return p.id !== currentId; });
    if (items.length === 0) return;

    container.innerHTML = items.map(function (p) {
      var imgSrc = p.image || 'images/placeholder.jpg';
      return '<a href="product-detail.html?id=' + encodeURIComponent(p.id) + '" class="recently-viewed__item">' +
        '<img class="recently-viewed__img" src="' + esc(imgSrc) + '" alt="' + esc(p.name) + '" loading="lazy">' +
        '<span class="recently-viewed__name">' + esc(p.name) + '</span>' +
        '<span class="recently-viewed__price">From ' + esc(p.currency) + ' ' + Number(p.price).toLocaleString() + '</span>' +
      '</a>';
    }).join('');

    // Show the section
    var section = container.closest('.recently-viewed');
    if (section) section.hidden = false;
  }

  /* ================================================================
     2. CART NUDGE — FREE DELIVERY PROGRESS
     ================================================================ */
  function renderCartNudge() {
    // Render in cart panel and on cart page
    var targets = document.querySelectorAll('.js-cart-nudge');
    if (!targets.length) return;

    var cart = [];
    try { cart = JSON.parse(localStorage.getItem('toca_cart') || '[]'); } catch {}
    var subtotal = cart.reduce(function (sum, item) { return sum + (Number(item.price) * (item.qty || 1)); }, 0);
    var remaining = Math.max(0, FREE_DELIVERY_THRESHOLD - subtotal);
    var pct = Math.min(100, Math.round((subtotal / FREE_DELIVERY_THRESHOLD) * 100));
    var isComplete = remaining <= 0;

    var html = '<div class="cart-nudge' + (isComplete ? ' cart-nudge--complete' : '') + '">' +
      '<p class="cart-nudge__text">' +
      (isComplete
        ? 'You qualify for <strong>free delivery</strong>'
        : 'You\'re <strong>R' + remaining.toLocaleString() + '</strong> away from free delivery') +
      '</p>' +
      '<div class="cart-nudge__bar"><div class="cart-nudge__fill" style="width:' + pct + '%"></div></div>' +
    '</div>';

    targets.forEach(function (el) { el.innerHTML = html; });
  }

  // Re-render on cart change
  window.addEventListener('cartUpdated', renderCartNudge);

  /* ================================================================
     3. SHARE PRODUCT
     ================================================================ */
  window.initShareProduct = function (product) {
    var btn = document.getElementById('shareProductBtn');
    if (!btn || !product) return;

    var url = window.location.origin + '/product-detail.html?id=' + encodeURIComponent(product.id);
    var text = product.name + ' — premium fragrance from TOCA';
    var shareIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="20" height="20"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';
    var checkIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="20" height="20"><polyline points="20 6 9 17 4 12"/></svg>';

    btn.addEventListener('click', function () {
      if (navigator.share) {
        navigator.share({ title: text, url: url }).catch(function () {});
      } else {
        navigator.clipboard.writeText(url).then(function () {
          btn.innerHTML = checkIcon;
          btn.style.borderColor = 'var(--color-gold)';
          btn.style.color = 'var(--color-gold)';
          setTimeout(function () {
            btn.innerHTML = shareIcon;
            btn.style.borderColor = '';
            btn.style.color = '';
          }, 2000);
        });
      }
    });

    btn.style.display = 'inline-flex';
  };

  /* ================================================================
     4. SCENT NOTES — VISUAL UPGRADE
     ================================================================ */
  /**
   * Replace the basic scent pyramid with visual note chips and meters.
   * Called from product-detail.js after product loads.
   */
  window.renderScentVisual = function (product) {
    var pyramid = document.querySelector('.scent-pyramid');
    if (!pyramid) return;

    var parseNotes = function (data) {
      if (!data) return [];
      try {
        var parsed = JSON.parse(data);
        return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
      } catch { return data.split(',').map(function (s) { return s.trim(); }).filter(Boolean); }
    };

    var topNotes = parseNotes(product.topNotes);
    var heartNotes = parseNotes(product.heartNotes);
    var baseNotes = parseNotes(product.baseNotes);

    if (!topNotes.length && !heartNotes.length && !baseNotes.length) {
      pyramid.style.display = 'none';
      return;
    }

    // Build visual HTML inside the existing <details>
    var noteIcons = {
      top: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>',
      heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54z"/></svg>',
      base: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M17 22v-2"/><path d="M9 18H4a1 1 0 0 1 0-2h1c.6 0 1-.4 1-1v0c0-.6-.4-1-1-1 0 0-1.1-2 0-4 1-1.8 3-2 3-2"/><path d="M12 22V10"/><path d="M12 10c2-2 4-3.5 4-6 0-1.7-1.3-3-3-3h-2C9.3 1 8 2.3 8 4c0 2.5 2 4 4 6z"/><path d="M15 18h5a1 1 0 0 0 0-2h-1c-.6 0-1-.4-1-1v0c0-.6.4-1 1-1 0 0 1.1-2 0-4-1-1.8-3-2-3-2"/><path d="M7 22v-2"/></svg>'
    };

    var buildLayer = function (notes, type, label, timing) {
      if (!notes.length) return '';
      return '<div class="scent-visual__layer">' +
        '<div class="scent-visual__header">' +
          '<span class="scent-visual__icon scent-visual__icon--' + type + '">' +
            noteIcons[type] +
          '</span>' +
          '<span class="scent-visual__label scent-visual__label--' + type + '">' + label +
            '<span class="scent-visual__timing">' + timing + '</span>' +
          '</span>' +
        '</div>' +
        '<div class="scent-visual__notes">' +
          notes.map(function (n) { return '<span class="scent-note-chip scent-note-chip--' + type + '">' + esc(n) + '</span>'; }).join('') +
        '</div>' +
      '</div>';
    };

    var html = '<div class="scent-visual">' +
      buildLayer(topNotes, 'top', 'Top Notes', '— first 15 minutes') +
      buildLayer(heartNotes, 'heart', 'Heart Notes', '— the body, 1–4 hours') +
      buildLayer(baseNotes, 'base', 'Base Notes', '— the lasting impression') +
    '</div>';

    // Replace the content inside the existing details > .pyramid-grid
    var grid = pyramid.querySelector('.pyramid-grid');
    if (grid) grid.innerHTML = html;
    pyramid.style.display = 'block';
  };

  /* ================================================================
     5. BACK-IN-STOCK ALERTS
     ================================================================ */
  /**
   * Show "Notify me" form for a sold-out variant.
   * Called from product-detail.js when user selects a sold-out size.
   */
  window.showNotifyMe = function (productId, variantId) {
    var container = document.getElementById('notify-me-container');
    if (!container) return;

    // Pre-fill email if signed in
    var email = '';
    try {
      var jwt = localStorage.getItem('toca_token');
      if (jwt) {
        var payload = JSON.parse(atob(jwt.split('.')[1]));
        email = payload.email || '';
      }
    } catch {}

    container.innerHTML =
      '<p style="font-size:0.82rem;color:var(--color-text-light);margin-bottom:8px;">This size is currently sold out. Enter your email and we\'ll let you know when it\'s back.</p>' +
      '<div class="notify-me">' +
        '<input type="email" class="notify-me__input" placeholder="Your email address" value="' + esc(email) + '">' +
        '<button type="button" class="notify-me__btn js-notify-submit">Notify Me</button>' +
      '</div>' +
      '<div class="js-notify-msg"></div>';

    container.style.display = 'block';

    container.querySelector('.js-notify-submit').addEventListener('click', async function () {
      var input = container.querySelector('.notify-me__input');
      var emailVal = input.value.trim();
      var msgEl = container.querySelector('.js-notify-msg');

      if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
        msgEl.innerHTML = '<p style="color:#c33;font-size:0.78rem;margin-top:8px;">Please enter a valid email address.</p>';
        return;
      }

      this.disabled = true;
      this.textContent = 'Saving...';

      try {
        var headers = { 'Content-Type': 'application/json' };
        var token = localStorage.getItem('toca_token');
        if (token) headers['Authorization'] = 'Bearer ' + token;

        var res = await fetch('/api/back-in-stock', {
          method: 'POST',
          headers: headers,
          body: JSON.stringify({ email: emailVal, productId: productId, variantId: variantId })
        });

        if (res.ok) {
          container.innerHTML = '<p class="notify-me__success">✓ We\'ll email you at <strong>' + esc(emailVal) + '</strong> when this size is back in stock.</p>';
        } else {
          var err = await res.json().catch(function () { return {}; });
          msgEl.innerHTML = '<p style="color:#c33;font-size:0.78rem;margin-top:8px;">' + esc(err.error || 'Something went wrong. Please try again.') + '</p>';
          this.disabled = false;
          this.textContent = 'Notify Me';
        }
      } catch {
        msgEl.innerHTML = '<p style="color:#c33;font-size:0.78rem;margin-top:8px;">Network error. Please try again.</p>';
        this.disabled = false;
        this.textContent = 'Notify Me';
      }
    });
  };

  window.hideNotifyMe = function () {
    var container = document.getElementById('notify-me-container');
    if (container) { container.innerHTML = ''; container.style.display = 'none'; }
  };

  /* ================================================================
     6. SHOP BY MOOD / OCCASION — HOMEPAGE
     ================================================================ */
  async function renderMoodSection() {
    var container = document.getElementById('mood-grid');
    if (!container) return;

    // Mood collections: fetch collections tagged as "mood"
    // Fallback to hardcoded moods that map to scent families
    var moods = [
      { name: 'Quiet Luxury', desc: 'Understated elegance for the refined spirit', href: 'shop.html?scentFamily=Woody', gradient: 'linear-gradient(135deg, #2d2520, #1a1612)' },
      { name: 'Evening Out', desc: 'Bold, captivating scents for memorable nights', href: 'shop.html?scentFamily=Oriental', gradient: 'linear-gradient(135deg, #1a1a2e, #16213e)' },
      { name: 'Fresh & Everyday', desc: 'Light, invigorating fragrances for any occasion', href: 'shop.html?scentFamily=Fresh,Citrus', gradient: 'linear-gradient(135deg, #1a2e1a, #1e3a1e)' }
    ];

    try {
      var res = await fetch('/api/collections');
      if (res.ok) {
        var collections = await res.json();
        var featured = collections.filter(function (c) { return c.isActive && c.featuredOnHomepage; });
        if (featured.length === 0) {
          featured = collections.filter(function (c) { return c.isActive && c.image; }).slice(0, 3);
        }
        if (featured.length >= 1) {
          moods = featured.slice(0, 6).map(function (c) {
            return {
              name: c.name,
              desc: c.homepageTagline || c.description || '',
              href: 'shop.html?collection=' + encodeURIComponent(c.slug || c.id),
              image: c.image ? '/images/collections/' + c.image : null,
              gradient: 'linear-gradient(135deg, #2d2520, #1a1612)'
            };
          });
        }
      }
    } catch {}

    container.innerHTML = moods.map(function (m) {
      var bgStyle = m.image
        ? 'background-image:url(' + esc(m.image) + ');background-size:cover;background-position:center;'
        : 'background:' + m.gradient + ';';
      return '<a href="' + esc(m.href) + '" class="mood-card reveal">' +
        '<div class="mood-card__bg" style="' + bgStyle + '"></div>' +
        '<div class="mood-card__overlay"></div>' +
        '<div class="mood-card__content">' +
          '<h3 class="mood-card__name">' + esc(m.name) + '</h3>' +
          '<p class="mood-card__desc">' + esc(m.desc) + '</p>' +
          '<span class="mood-card__link">Shop the edit →</span>' +
        '</div>' +
      '</a>';
    }).join('');

    var section = container.closest('.mood-section');
    if (section) section.hidden = false;
    if (typeof window.initScrollReveal === 'function') window.initScrollReveal();
  }

  /* ================================================================
     7. BUNDLE / GIFT SET DISPLAY
     ================================================================ */
  window.renderBundleContents = async function (productId) {
    var container = document.getElementById('bundle-contents');
    if (!container) return;

    try {
      var res = await fetch('/api/bundles/' + encodeURIComponent(productId) + '?currency=ZAR');
      if (!res.ok) return;
      var data = await res.json();
      if (!data.items || !data.items.length) return;

      var money = function (n) { return 'R' + Number(n || 0).toLocaleString('en-ZA', { maximumFractionDigits: 2 }); };
      var count = data.items.reduce(function (sum, i) { return sum + i.quantity; }, 0);

      container.innerHTML =
        '<section class="bundle-contents" aria-labelledby="bundle-contents-title">' +
          '<h2 class="bundle-contents__title" id="bundle-contents-title">What\'s inside · ' + count + ' item' + (count === 1 ? '' : 's') + '</h2>' +
          '<ul class="bundle-contents__list">' +
          data.items.map(function (item) {
            var img = item.product.primaryImage ? 'images/products/' + item.product.primaryImage : 'images/placeholder.jpg';
            var size = item.variant ? (item.variant.size || (item.variant.volume ? item.variant.volume + item.variant.uom : '')) : '';
            var name = esc(item.product.name);
            // Only link to products a visitor can open.
            var title = item.product.linkable
              ? '<a class="bundle-item__name" href="product-detail.html?id=' + encodeURIComponent(item.product.id) + '">' + name + '</a>'
              : '<span class="bundle-item__name">' + name + '</span>';
            return '<li class="bundle-item">' +
              '<img class="bundle-item__img" src="' + esc(img) + '" alt="" loading="lazy">' +
              '<div class="bundle-item__info">' + title +
                (size ? '<span class="bundle-item__detail">' + esc(size) + (item.variant ? ' · ' + money(item.variant.price) + ' on its own' : '') + '</span>' : '') +
              '</div>' +
              (item.quantity > 1 ? '<span class="bundle-item__qty" aria-label="Quantity ' + item.quantity + '">×' + item.quantity + '</span>' : '') +
            '</li>';
          }).join('') +
          '</ul>' +
          (data.contentsValue > 0
            ? '<p class="bundle-contents__value">Bought separately <s>' + money(data.contentsValue) + '</s>' +
                (data.saving > 0 ? ' · <strong>you save ' + money(data.saving) + '</strong>' : '') + '</p>'
            : '') +
          (data.inStock ? '' : '<p class="bundle-contents__stock">Currently out of stock</p>') +
        '</section>';

      container.style.display = 'block';
    } catch {}
  };

  /* ================================================================
     8. DISCOVERY SET BANNER
     ================================================================ */
  window.renderDiscoveryBanner = function (product) {
    var container = document.getElementById('discovery-banner');
    if (!container || !product || product.family !== 'GIFT_SET' || !/discovery/i.test(product.type || '')) return;

    container.innerHTML =
      '<div class="discovery-banner">' +
        '<div class="discovery-banner__icon">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="24" height="24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>' +
        '</div>' +
        '<div class="discovery-banner__text">' +
          '<h3>Discovery Set</h3>' +
          '<p>Try before you commit. This set includes sample vials of our finest fragrances — perfect for finding your signature scent.</p>' +
        '</div>' +
      '</div>';
    container.style.display = 'block';
  };

  /* ================================================================
     INIT — run on every page
     ================================================================ */
  function init() {
    renderRecentlyViewed();
    renderCartNudge();
    renderMoodSection();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());
