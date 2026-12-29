/**
 * TOCA — Site Content Hydration
 * Pulls editable marketing copy from GET /api/admin/settings/public and
 * overlays it onto the hardcoded markup via data-content attributes.
 * Fails soft: if the request fails or a key is missing, the hardcoded
 * copy already in the HTML stays exactly as-is.
 *
 * Loaded on every page with editable copy (homepage, shop, sale, discover,
 * guide, journal, track). Also applies the homepage show/hide switches.
 */

(function () {
  'use strict';

  // Hero background media (hero_media_url) can be a photo or a short video —
  // only one of the two hidden elements ever gets revealed, based on file
  // extension. Never configured => both stay hidden and the CSS gradient
  // fallback on .hero shows through untouched.
  function hydrateHeroMedia(url) {
    if (!url) return;

    const isVideo = /\.(mp4|webm|mov)(\?.*)?$/i.test(url);
    const img = document.querySelector('.hero__media-img');
    const video = document.querySelector('.hero__media-video');

    if (isVideo && video) {
      video.src = url;
      video.preload = 'auto';
      video.removeAttribute('hidden');

      // Respect reduced motion: leave the video paused on its first frame
      // (a static "poster") instead of autoplaying the loop.
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduceMotion) {
        video.play().catch(function () {
          // Autoplay can be blocked despite muted+playsinline in rare cases —
          // the paused first frame is still a perfectly fine static hero.
        });
      }
    } else if (img) {
      img.src = url;
      img.removeAttribute('hidden');
    }
  }

  // Collection card photos (collection_1_image_url, etc.) — each card has a
  // real <img class="category-card__photo"> sitting above its gradient
  // .category-card__bg (same layering idea as the hero's img/video over its
  // gradient). Unset/empty => the <img> never gets a src, stays at
  // opacity: 0 (its default CSS state), gradient shows through untouched.
  // A bad/broken URL fails the same way via the 'error' listener, so a
  // mistyped or deleted upload never leaves a blank hole or a broken-image
  // icon on the storefront — it just quietly falls back to the gradient.
  function hydrateCollectionImages(c) {
    for (let i = 1; i <= 3; i++) {
      const url = c['collection_' + i + '_image_url'];
      if (!url) continue;
      const img = document.querySelector('[data-collection-photo="' + i + '"]');
      if (!img) continue;
      img.addEventListener('load', function () { img.classList.add('is-loaded'); });
      img.addEventListener('error', function () { img.removeAttribute('src'); });
      img.src = url;
    }
  }

  // Scent Journal pinned-card photos (journal_guide_image_url,
  // journal_quiz_image_url). Same fail-soft rule as the collection photos:
  // the <img> only fades in once it has actually loaded, so an unset or
  // broken URL leaves the card's TOCA placeholder showing.
  function hydrateJournalImages(c) {
    document.querySelectorAll('[data-journal-photo]').forEach(function (img) {
      const url = c['journal_' + img.dataset.journalPhoto + '_image_url'];
      if (!url) return;
      img.addEventListener('load', function () { img.classList.add('is-loaded'); });
      img.addEventListener('error', function () { img.remove(); });
      img.src = url;
    });
  }

  // Campaign hero override — when an active campaign (or an admin preview)
  // exists, replace the hero copy, CTA and background image. The hero's
  // default content stays in the HTML so a missing campaign degrades cleanly.
  async function loadCampaign() {
    try {
      // Admin preview: ?campaignPreview=<id> with a valid admin token
      var previewId = new URLSearchParams(window.location.search).get('campaignPreview');
      var url, headers = {};
      if (previewId) {
        var token;
        try { token = localStorage.getItem('toca_admin_token'); } catch (e) { /* private mode */ }
        if (!token) return null; // can't preview without auth
        url = '/api/campaigns/preview/' + encodeURIComponent(previewId);
        headers['Authorization'] = 'Bearer ' + token;
      } else {
        url = '/api/campaigns/active';
      }
      var res = await fetch(url, { headers: headers });
      if (!res.ok) return null;
      var campaign = await res.json();
      if (!campaign) return null;

      // Apply campaign to hero
      var tagline = document.querySelector('.hero__tagline');
      var title = document.querySelector('.hero__title');
      var subtitle = document.querySelector('.hero__subtitle');
      var primaryCta = document.querySelector('.hero__cta .btn--primary');
      var secondaryCta = document.querySelector('.hero__cta .btn--outline');

      if (campaign.eyebrow && tagline) tagline.textContent = campaign.eyebrow;
      if (campaign.heading && title) {
        title.textContent = campaign.heading;
        title.innerHTML = title.textContent; // strip the <em> structure
      }
      if (campaign.subheading && subtitle) subtitle.textContent = campaign.subheading;
      if (campaign.ctaLabel && primaryCta) {
        primaryCta.textContent = campaign.ctaLabel;
        if (campaign.ctaHref) primaryCta.setAttribute('href', campaign.ctaHref);
      }
      // Hide the secondary CTA during a campaign
      if (secondaryCta) secondaryCta.style.display = 'none';

      // Campaign hero image — pick mobile or desktop based on viewport
      var isMobile = window.matchMedia('(max-width: 768px)').matches;
      var imageUrl = (isMobile && campaign.mobileImage) || campaign.desktopImage;
      if (imageUrl) {
        hydrateHeroMedia(imageUrl);
      }

      return campaign;
    } catch (err) {
      console.warn('[content] campaign load failed', err);
      return null;
    }
  }

  // ── Section show/hide ────────────────────────────────────────────────
  // Any element with data-section="<id>" is hidden when the admin switches
  // show_<id> off in Site Content. The last known switches are remembered,
  // so a hidden section doesn't flash in before the settings arrive.
  var VISIBILITY_KEY = 'toca_section_visibility';

  function applySectionVisibility(hiddenIds) {
    document.querySelectorAll('[data-section]').forEach(function (el) {
      el.classList.toggle('is-section-off', hiddenIds.indexOf(el.dataset.section) !== -1);
    });
  }

  try {
    applySectionVisibility(JSON.parse(localStorage.getItem(VISIBILITY_KEY) || '[]'));
  } catch (e) { /* storage blocked or corrupt — everything stays visible */ }

  function hiddenSections(c) {
    return Object.keys(c)
      .filter(function (k) { return k.indexOf('show_') === 0 && c[k] === 'false'; })
      .map(function (k) { return k.slice(5); });
  }

  // ── Section order ────────────────────────────────────────────────────
  // The admin can rearrange the homepage sections (Homepage Builder):
  // homepage_section_order lists data-section ids, comma-separated.
  // Sections it doesn't name follow in their page order; the hero and
  // footer aren't sections and never move. The last order is remembered,
  // like the switches, so the page doesn't reshuffle once settings arrive.
  var ORDER_KEY = 'toca_section_order';
  var pageOrder = null; // data-section ids as written in the HTML
  var customTones = false;

  function parseOrder(v) {
    return String(v || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function sectionNodes() {
    return Array.prototype.slice.call(document.querySelectorAll('[data-section]'));
  }

  function applySectionOrder(order) {
    var nodes = sectionNodes();
    if (!pageOrder) pageOrder = nodes.map(function (n) { return n.dataset.section; });
    if (nodes.length < 2) return;
    var parent = nodes[0].parentNode;
    if (nodes.some(function (n) { return n.parentNode !== parent; })) return;

    function rank(id) {
      var i = order.indexOf(id);
      return i === -1 ? order.length + pageOrder.indexOf(id) : i;
    }
    var sorted = nodes.slice().sort(function (a, b) { return rank(a.dataset.section) - rank(b.dataset.section); });

    if (sorted.some(function (n, i) { return n !== nodes[i]; })) {
      var marker = document.createComment('');
      parent.insertBefore(marker, nodes[0]);
      sorted.forEach(function (n) { parent.insertBefore(n, marker); });
      parent.removeChild(marker);
    }

    customTones = sorted.some(function (n, i) { return n.dataset.section !== pageOrder[i]; });
    applySectionTones();
  }

  // The sections' light backgrounds are chosen to alternate in the built-in
  // order. Once the admin rearranges them, alternate by position instead so
  // two same-tone sections never run together. The newsletter keeps its
  // dark band and doesn't count; hidden sections are skipped.
  function applySectionTones() {
    var i = 0;
    sectionNodes().forEach(function (el) {
      if (!customTones || el.dataset.section === 'newsletter') { el.style.backgroundColor = ''; return; }
      if (el.hidden || el.classList.contains('is-section-off')) return;
      el.style.backgroundColor = i++ % 2 === 0 ? 'var(--color-surface)' : 'var(--color-bg)';
    });
  }

  try {
    applySectionOrder(JSON.parse(localStorage.getItem(ORDER_KEY) || '[]'));
  } catch (e) { /* storage blocked or corrupt — the page order stands */ }

  // Sections show and hide themselves as their data loads (New Arrivals,
  // Shop by Mood), which changes who sits next to whom.
  if (window.MutationObserver) {
    var toneObserver = new MutationObserver(function () { if (customTones) applySectionTones(); });
    sectionNodes().forEach(function (el) {
      toneObserver.observe(el, { attributes: true, attributeFilter: ['hidden', 'class'] });
    });
  }

  // ── Shared content request ───────────────────────────────────────────
  // One request per page. Other scripts can await window.TOCA_CONTENT (the
  // shop banner does), and pages that render markup later can call
  // window.tocaApplyContent(root) to fill in their data-content slots.
  var contentPromise = fetch('/api/admin/settings/public')
    .then(function (res) { return res.ok ? res.json() : {}; })
    .catch(function () { return {}; });
  window.TOCA_CONTENT = contentPromise;

  function applyContent(c, root) {
    root.querySelectorAll('[data-content]').forEach(function (el) {
      var v = c[el.dataset.content];
      if (v == null || v === '') return;
      el.textContent = v;
    });

    root.querySelectorAll('[data-content-html]').forEach(function (el) {
      var v = c[el.dataset.contentHtml];
      if (v) el.innerHTML = v; // server-sanitised fields only
    });

    root.querySelectorAll('[data-content-href]').forEach(function (el) {
      var v = c[el.dataset.contentHref];
      if (v) el.setAttribute('href', v);
    });

    // Admin-settable <video>/<source>/<img> src. When the setting is empty
    // the element keeps the hardcoded src (used as the fallback clip).
    root.querySelectorAll('[data-content-src]').forEach(function (el) {
      var v = c[el.dataset.contentSrc];
      if (!v) return;
      el.setAttribute('src', v);
      // Reload the parent <video> so the new source takes effect.
      var vid = el.tagName === 'SOURCE' ? el.parentNode : (el.tagName === 'VIDEO' ? el : null);
      if (vid && typeof vid.load === 'function') vid.load();
    });
  }

  window.tocaApplyContent = function (root) {
    return contentPromise.then(function (c) { applyContent(c, root || document); });
  };

  async function loadContent() {
    try {
      // The campaign only matters on pages with the homepage hero.
      var campaignPromise = document.querySelector('.hero') ? loadCampaign() : Promise.resolve(null);

      var c = await contentPromise;

      var hidden = hiddenSections(c);
      applySectionVisibility(hidden);
      try { localStorage.setItem(VISIBILITY_KEY, JSON.stringify(hidden)); } catch (e) { /* ignore */ }

      var order = parseOrder(c.homepage_section_order);
      applySectionOrder(order);
      try { localStorage.setItem(ORDER_KEY, JSON.stringify(order)); } catch (e) { /* ignore */ }

      applyContent(c, document);

      // Campaign overrides the hero if one is active — await it after
      // settings so campaign copy wins over data-content defaults.
      var campaign = await campaignPromise;

      // Only apply default hero media if no campaign provided its own
      if (!campaign || (!campaign.desktopImage && !campaign.mobileImage)) {
        hydrateHeroMedia(c.hero_media_url);
      }

      hydrateCollectionImages(c);
      hydrateJournalImages(c);
      // The announcement bar is handled by js/header.js on every page.
    } catch (err) {
      console.warn('[content] using static copy', err);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loadContent);
  else loadContent();
}());
