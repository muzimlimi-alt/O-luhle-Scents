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

  function apply(url, dim) {
    var section = document.querySelector('.account-page--auth');
    if (!section) return;
    // Preload so the photo never flashes in half-drawn behind the form.
    var img = new Image();
    img.onload = function () {
      section.style.setProperty('--auth-bg-url', 'url("' + url + '")');
      section.style.setProperty('--auth-bg-shade', String(shadeFor(dim)));
      section.classList.add('has-auth-bg');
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
