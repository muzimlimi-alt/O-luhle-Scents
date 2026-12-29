/* ============================================================
   TOCA — Customer sign-in background (every account auth page)
   A landscape photo, set in the admin at Settings → Store Identity
   → "Customer sign-in", shown behind the centred auth card with a
   darkening overlay so the form stays readable.

   Two public 'store' settings (read before anyone is logged in):
     account_login_bg_url  — uploaded image path ('' = plain backdrop)
     account_login_bg_dim  — how much the photo is darkened: light|medium|strong

   Mirrors the admin login background (admin-dashboard utils/loginBackground.js)
   so the two behave identically. Self-contained; no dependency on other JS.
   ============================================================ */
(function () {
  'use strict';

  // Keep in step with admin-dashboard/src/utils/loginBackground.js.
  var DIM = { light: 0.35, medium: 0.55, strong: 0.75 };
  var DEFAULT_DIM = 'medium';
  function shadeFor(dim) { return DIM[dim] != null ? DIM[dim] : DIM[DEFAULT_DIM]; }

  // Only an uploaded file on this site (/images/...) or an https address is
  // used; anything else falls back to the plain backdrop.
  function isUsable(url) {
    return typeof url === 'string' && (/^\/(?!\/)/.test(url) || /^https:\/\//i.test(url));
  }

  // The background can be a still image or a short looping video.
  function isVideo(url) {
    return /\.(mp4|webm|mov)(\?|#|$)/i.test(url);
  }

  // With a background in place, the full navbar (built by nav.js) should go
  // transparent-over-photo like the landing page's hero nav, then flip to the
  // solid surface once the background section scrolls up under it. These pages
  // have no `.hero`, so we drive it here instead of js/app.js.
  function enableHeroNav(section) {
    var header = document.querySelector('.header');
    if (!header || header.hasAttribute('data-hero-nav')) return;
    header.setAttribute('data-hero-nav', '');
    if (!('IntersectionObserver' in window)) return;
    var headerBottom = Math.round(header.getBoundingClientRect().bottom) || 72;
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { header.classList.toggle('scrolled', !e.isIntersecting); });
    }, { rootMargin: '-' + headerBottom + 'px 0px 0px 0px', threshold: 0 });
    obs.observe(section);
  }

  function apply(url, dim) {
    var section = document.querySelector('.account-page--auth');
    if (!section) return;
    section.style.setProperty('--auth-bg-shade', String(shadeFor(dim)));

    if (isVideo(url)) {
      if (section.querySelector('.auth-bg-video')) return; // already applied
      var v = document.createElement('video');
      v.className = 'auth-bg-video';
      v.src = url;
      v.loop = true;
      v.muted = true;            // required for autoplay
      v.setAttribute('muted', '');
      v.setAttribute('playsinline', '');
      v.setAttribute('aria-hidden', 'true');
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduce) {
        v.preload = 'metadata';  // show a still first frame, don't autoplay motion
      } else {
        v.autoplay = true;
        v.addEventListener('canplay', function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); }, { once: true });
      }
      section.insertBefore(v, section.firstChild);
      section.classList.add('has-auth-bg');
      enableHeroNav(section);
      return;
    }

    // Still image — preload so the photo never flashes in half-drawn.
    var img = new Image();
    img.onload = function () {
      section.style.setProperty('--auth-bg-url', 'url("' + url + '")');
      section.classList.add('has-auth-bg');
      enableHeroNav(section);
    };
    img.src = url;
  }

  function init() {
    if (!document.querySelector('.account-page--auth')) return; // not an auth page
    fetch('/api/admin/settings/public')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) {
        if (!s) return;
        var url = s.account_login_bg_url;
        if (isUsable(url)) apply(url, s.account_login_bg_dim);
      })
      .catch(function () { /* offline/error — keep the plain backdrop */ });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
