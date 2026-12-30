/* ============================================================
   TOCA — Shared header utilities (every storefront page)
   Search overlay with live suggestions, account link, the
   admin-managed announcement bar and the footer note.
   Self-contained: works with or without js/app.js on the page.
   ============================================================ */
(function () {
  'use strict';

  const ICON_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/></svg>';
  const ICON_ACCOUNT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>';
  const ICON_HEART = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  function isSignedIn() {
    try { return !!JSON.parse(localStorage.getItem('toca_user') || 'null'); } catch { return false; }
  }

  function priceLabel(product) {
    const prices = (product.variants || []).map((v) => Number(v.price)).filter(Number.isFinite);
    if (!prices.length) return '';
    const min = Math.min(...prices);
    return 'From ' + (typeof window.formatPrice === 'function' ? window.formatPrice(min) : 'R' + Math.round(min).toLocaleString());
  }

  function productImage(product) {
    if (product.primaryImage) return 'images/products/' + encodeURIComponent(product.primaryImage);
    return typeof window.getPlaceholderImage === 'function' ? window.getPlaceholderImage(product.name, product.family) : '';
  }

  // --- Header icons ----------------------------------------------------------
  function injectHeaderIcons() {
    const icons = document.querySelector('.nav-icons');
    if (!icons || icons.querySelector('.js-open-search')) return;
    const cart = icons.querySelector('.js-open-cart, a[href="cart.html"]');
    // Checkout's focused "Secure Checkout" header has no cart link; keep it free of distractions.
    if (!cart) return;

    const search = document.createElement('button');
    search.type = 'button';
    search.className = 'nav-icon nav-icon--button js-open-search';
    search.setAttribute('aria-label', 'Search');
    search.innerHTML = ICON_SEARCH;

    const signedIn = isSignedIn();
    const account = document.createElement('a');
    account.className = 'nav-icon nav-icon--account';
    account.href = signedIn ? 'account.html' : 'account-login.html';
    account.setAttribute('aria-label', signedIn ? 'My account' : 'Sign in');
    account.innerHTML = ICON_ACCOUNT;

    const wishlist = document.createElement('a');
    wishlist.className = 'nav-icon js-wishlist-nav';
    wishlist.href = signedIn ? 'account.html#wishlist' : 'account.html#wishlist';
    wishlist.setAttribute('aria-label', 'My Favourites');
    const savedCount = (() => { try { return parseInt(localStorage.getItem('toca_wishlist_count') || '0', 10) || 0; } catch { return 0; } })();
    wishlist.innerHTML = ICON_HEART + `<span class="nav-icon__badge wishlist-count" style="display:${savedCount > 0 ? '' : 'none'}">${savedCount > 0 ? savedCount : ''}</span>`;

    icons.insertBefore(search, cart || null);
    icons.insertBefore(account, cart || null);
    icons.insertBefore(wishlist, cart || null);

    const mobileMenu = document.querySelector('.mobile-menu');
    if (mobileMenu && !mobileMenu.querySelector('.js-mobile-account')) {
      const link = document.createElement('a');
      link.href = account.href;
      link.className = 'js-mobile-account';
      link.textContent = signedIn ? 'My Account' : 'Sign In';
      const cartLink = mobileMenu.querySelector('a[href="cart.html"]');
      mobileMenu.insertBefore(link, cartLink || mobileMenu.querySelector('.mobile-menu__footer'));
    }
  }

  // --- Search overlay --------------------------------------------------------
  let overlay = null;
  let lastFocus = null;
  let searchSeq = 0;
  let searchTimer = null;

  function buildOverlay() {
    overlay = document.createElement('div');
    overlay.className = 'search-overlay';
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="search-overlay__backdrop js-close-search"></div>
      <div class="search-overlay__panel" role="dialog" aria-modal="true" aria-label="Search TOCA">
        <form class="search-overlay__form" action="shop.html" role="search">
          ${ICON_SEARCH}
          <input type="search" name="q" class="search-overlay__input" placeholder="Search perfumes, candles, bath salts or a scent note" autocomplete="off" aria-label="Search products" maxlength="100">
          <button type="button" class="search-overlay__close js-close-search" aria-label="Close search">&times;</button>
        </form>
        <div class="search-overlay__results" aria-live="polite"></div>
      </div>`;
    document.body.appendChild(overlay);

    const input = overlay.querySelector('.search-overlay__input');
    input.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => suggest(input.value.trim()), 250);
    });
    overlay.querySelector('form').addEventListener('submit', (e) => {
      const term = input.value.trim();
      if (!term) { e.preventDefault(); return; }
      if (typeof window.tocaShopSearch === 'function') {
        e.preventDefault();
        closeSearch();
        window.tocaShopSearch(term);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    overlay.addEventListener('click', (e) => {
      if (e.target.closest('.js-close-search')) closeSearch();
    });
  }

  function openSearch() {
    if (!overlay) buildOverlay();
    lastFocus = document.activeElement;
    overlay.hidden = false;
    document.documentElement.classList.add('search-open');
    const input = overlay.querySelector('.search-overlay__input');
    const current = new URLSearchParams(window.location.search).get('q');
    if (current && !input.value) input.value = current;
    requestAnimationFrame(() => { overlay.classList.add('is-open'); input.focus(); input.select(); });
    if (input.value.trim()) suggest(input.value.trim());
  }

  function closeSearch() {
    if (!overlay || overlay.hidden) return;
    overlay.classList.remove('is-open');
    overlay.hidden = true;
    document.documentElement.classList.remove('search-open');
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  async function suggest(term) {
    const results = overlay.querySelector('.search-overlay__results');
    const seq = ++searchSeq;
    if (term.length < 2) { results.innerHTML = ''; return; }
    results.classList.add('is-loading');
    let data;
    try {
      const currency = localStorage.getItem('toca_currency') || 'ZAR';
      const res = await fetch('/api/products?' + new URLSearchParams({ search: term, limit: 6, currency }));
      data = res.ok ? await res.json() : { products: [], total: 0 };
    } catch {
      data = { products: [], total: 0 };
    }
    if (seq !== searchSeq) return;
    results.classList.remove('is-loading');
    const products = data.products || [];
    const total = data.total ?? products.length;
    const all = 'shop.html?' + new URLSearchParams({ q: term });

    if (!products.length) {
      results.innerHTML = `<p class="search-overlay__empty">No matches for “${esc(term)}”. Try a scent note such as rose, oud or vanilla.</p>`;
      return;
    }
    results.innerHTML = `
      <ul class="search-overlay__list">
        ${products.map((p) => `
          <li>
            <a class="search-result" href="product-detail.html?id=${encodeURIComponent(p.id)}">
              <img class="search-result__img" src="${esc(productImage(p))}" alt="" loading="lazy">
              <span class="search-result__text">
                <span class="search-result__type">${esc(p.type || '')}</span>
                <span class="search-result__name">${esc(p.name)}</span>
              </span>
              <span class="search-result__price">${esc(priceLabel(p))}</span>
            </a>
          </li>`).join('')}
      </ul>
      <a class="search-overlay__all" href="${all}">View all ${total} ${total === 1 ? 'result' : 'results'}</a>`;
  }

  // --- Announcement bar + footer note ---------------------------------------
  // Hide the single announcement bar and pull the header back up flush.
  function hideAnnouncement(header) {
    const bar = document.querySelector('.js-announcement-bar');
    if (bar) bar.hidden = true;
    if (header) header.classList.remove('has-announcement');
  }

  // Measure the rendered announcement-bar height and expose it on the header
  // AND on :root as `--announcement-h`, so css can offset the header by the
  // exact bar height AND page banners (not descendants of .header) can clear
  // the sticky bar too. Re-measures on resize, since the bar text can wrap
  // at narrower widths.
  let _announcementResizeBound = false;
  function setAnnouncementH(header, h) {
    const root = document.documentElement;
    if (h > 0) {
      header.style.setProperty('--announcement-h', h + 'px');
      root.style.setProperty('--announcement-h', h + 'px');
    } else {
      header.style.removeProperty('--announcement-h');
      root.style.removeProperty('--announcement-h');
    }
  }
  function syncAnnouncementOffset(header, bar) {
    if (!header) return;
    if (!bar || bar.hidden) { setAnnouncementH(header, 0); return; }
    setAnnouncementH(header, Math.ceil(bar.getBoundingClientRect().height));
    if (!_announcementResizeBound) {
      _announcementResizeBound = true;
      let t = 0;
      window.addEventListener('resize', () => {
        cancelAnimationFrame(t);
        t = requestAnimationFrame(() => {
          setAnnouncementH(header, Math.ceil(bar.getBoundingClientRect().height));
        });
      }, { passive: true });
    }
  }

  // Render into the one shared .js-announcement-bar slot (create it if the page
  // has none). opts: { html, dismissible }. A dismissible bar (the sale bar)
  // gets a close button that remembers the choice for the session.
  function renderAnnouncement(header, opts) {
    let bar = document.querySelector('.js-announcement-bar');
    if (!bar) {
      if (!header) return;
      bar = document.createElement('div');
      header.parentNode.insertBefore(bar, header);
    }
    bar.className = 'announcement-bar announcement-bar--fixed js-announcement-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML = opts.dismissible
      ? opts.html + '<button class="announcement-bar__close" aria-label="Dismiss">&times;</button>'
      : opts.html;
    bar.hidden = false;
    if (header) header.classList.add('has-announcement');
    syncAnnouncementOffset(header, bar);
    if (opts.dismissible) {
      const close = bar.querySelector('.announcement-bar__close');
      if (close) close.addEventListener('click', () => {
        bar.hidden = true;
        if (header) {
          header.classList.remove('has-announcement');
          setAnnouncementH(header, 0);
        }
        try { sessionStorage.setItem('toca_announcement_dismissed', '1'); } catch { /* private browsing */ }
      });
    }
  }

  async function hydrateSiteContent() {
    let content;
    try {
      const res = await fetch('/api/admin/settings/public');
      if (!res.ok) return;
      content = await res.json();
    } catch {
      return;
    }

    // --- Announcement bar: ONE slot, ONE bar, never two stacked. ------------
    // The store owner's explicit announcement (set in the admin) always wins;
    // only when there is none do we fall back to the automatic "sale is live"
    // bar. js/nav.js no longer inserts a bar of its own, so the two can never
    // stack and the header's has-announcement offset only ever clears one bar.
    const header = document.querySelector('.header');
    const adminShow = content.announcement_active === 'true' && !!content.announcement_message;

    if (adminShow) {
      const href = (content.announcement_href || '').trim();
      const safeHref = /^(https?:\/\/|\/|[a-z0-9-]+\.html|#)/i.test(href) ? href : '';
      const adminHtml = safeHref
        ? `<a href="${esc(safeHref)}">${esc(content.announcement_message)}</a>`
        : esc(content.announcement_message);
      renderAnnouncement(header, { html: adminHtml, dismissible: false });
    } else {
      const saleState = typeof window.tocaSaleState === 'function'
        ? window.tocaSaleState()
        : Promise.resolve(false);
      saleState.then((hasSale) => {
        let dismissed = false;
        try { dismissed = sessionStorage.getItem('toca_announcement_dismissed') === '1'; } catch { /* private browsing */ }
        if (hasSale && !dismissed) {
          renderAnnouncement(header, {
            html: '<span>Limited Time Offer — <a href="sale.html">Shop the Sale</a></span>',
            dismissible: true,
          });
        } else {
          hideAnnouncement(header);
        }
      });
    }

    if (content.footer_note) {
      document.querySelectorAll('[data-content="footer_note"]').forEach((el) => { el.textContent = content.footer_note; });
    }

    // Site identity — override <title> and favicon from admin settings
    const siteTitle = (content.site_title || '').trim();
    const siteTagline = (content.site_tagline || '').trim();
    if (siteTitle) {
      const current = document.title;
      const pipeIdx = current.indexOf('|');
      if (pipeIdx > -1) {
        // "Cart | TOCA" → "Cart | <siteTitle>"
        const pageLabel = current.substring(0, pipeIdx).trim();
        document.title = pageLabel + ' | ' + siteTitle;
      } else if (current.includes(siteTitle) || /toca/i.test(current)) {
        // Homepage: "TOCA | Luxury Fragrances" → "<siteTitle> | <tagline>"
        document.title = siteTitle + (siteTagline ? ' | ' + siteTagline : '');
      }
    }

    const metaDesc = (content.site_meta_description || '').trim();
    if (metaDesc) {
      let meta = document.querySelector('meta[name="description"]');
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute('name', 'description');
        document.head.appendChild(meta);
      }
      if (!meta.getAttribute('content')) meta.setAttribute('content', metaDesc);
    }

    // The server writes the admin-set favicon into every page it sends
    // (marked data-site-icon); this only fills in when it didn't, so a
    // briefly-cached settings response can't swap in a stale icon.
    const faviconUrl = (content.site_favicon_url || '').trim();
    if (faviconUrl && !document.querySelector('link[rel="icon"][data-site-icon]')) {
      let link = document.querySelector('link[rel="icon"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = faviconUrl;
      link.type = /\.svg/i.test(faviconUrl) ? 'image/svg+xml'
        : /\.png/i.test(faviconUrl) ? 'image/png'
        : /\.ico/i.test(faviconUrl) ? 'image/x-icon'
        : 'image/png';
    }

    const ogUrl = (content.site_og_image_url || '').trim();
    if (ogUrl) {
      let ogMeta = document.querySelector('meta[property="og:image"]');
      if (!ogMeta) {
        ogMeta = document.createElement('meta');
        ogMeta.setAttribute('property', 'og:image');
        document.head.appendChild(ogMeta);
      }
      ogMeta.setAttribute('content', ogUrl);
    }
  }

  function updateAccountPrompts() {
    let user = null;
    try { user = JSON.parse(localStorage.getItem('toca_user') || 'null'); } catch { user = null; }
    if (!user) return;
    const who = user.name || user.email || 'your account';
    document.querySelectorAll('[data-account-prompt]').forEach((el) => {
      el.innerHTML = `Signed in as ${esc(who)}. <a href="account.html">View your account</a>`;
    });
  }

  function init() {
    injectHeaderIcons();
    updateAccountPrompts();
    hydrateSiteContent();
    document.addEventListener('click', (e) => {
      if (e.target.closest('.js-open-search')) { e.preventDefault(); openSearch(); }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeSearch();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}());
