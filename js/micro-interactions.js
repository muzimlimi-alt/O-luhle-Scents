/* ============================================================
   TOCA — Micro-Interactions (JS-driven animations)
   Reusable, accessible, respects prefers-reduced-motion
   ============================================================ */
(function () {
  'use strict';

  var prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var isTouch = window.matchMedia('(hover: none)').matches;

  /* ---------------------------------------------------------
     Letter Roll — split heading text into animated characters
     Triggered on scroll via IntersectionObserver
     Usage: add class "mi-letter-roll" to any heading
     --------------------------------------------------------- */
  function initLetterRoll() {
    if (prefersReduced) return;
    var els = document.querySelectorAll('.mi-letter-roll:not(.mi-letter-roll--init)');
    if (!els.length) return;

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          splitAndAnimate(entry.target);
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.3, rootMargin: '0px 0px -40px 0px' });

    els.forEach(function (el) {
      el.classList.add('mi-letter-roll--init');
      el.setAttribute('aria-label', el.textContent.trim());
      observer.observe(el);
    });
  }

  function splitAndAnimate(el) {
    var text = el.textContent;
    el.textContent = '';
    el.setAttribute('aria-hidden', 'false');

    for (var i = 0; i < text.length; i++) {
      var span = document.createElement('span');
      span.className = 'mi-char' + (text[i] === ' ' ? ' mi-space' : '');
      span.textContent = text[i] === ' ' ? ' ' : text[i];
      span.style.setProperty('--mi-char-delay', (i * 0.03) + 's');
      span.setAttribute('aria-hidden', 'true');
      el.appendChild(span);
    }
  }

  /* ---------------------------------------------------------
     Cursor Ring — gold ring follows pointer over target
     Usage: add class "mi-cursor-ring" to container;
            JS auto-creates the ring dot element
     --------------------------------------------------------- */
  function initCursorRing() {
    if (prefersReduced || isTouch) return;

    document.querySelectorAll('.mi-cursor-ring:not(.mi-cursor-ring--init)').forEach(function (el) {
      el.classList.add('mi-cursor-ring--init');
      var dot = document.createElement('div');
      dot.className = 'mi-cursor-ring__dot';
      el.appendChild(dot);

      el.addEventListener('mousemove', function (e) {
        dot.style.left = e.clientX + 'px';
        dot.style.top = e.clientY + 'px';
      });
    });
  }

  /* ---------------------------------------------------------
     Selection Hop — bounce animation when item becomes active
     Usage: call TOCA.microHop(element) when selecting a tab
            or filter chip, or add mi-hop + mi-hop--active
     --------------------------------------------------------- */
  function hop(el) {
    if (prefersReduced || !el) return;
    el.classList.remove('mi-hop--active');
    void el.offsetWidth;
    el.classList.add('mi-hop--active');
  }

  /* ---------------------------------------------------------
     Button to Send — shrink + checkmark on form submit
     Usage: add class "mi-send" to submit button;
            call TOCA.microSend(btn) on success,
            call TOCA.microSendReset(btn) to restore
     --------------------------------------------------------- */
  function sendSuccess(btn) {
    if (!btn) return;
    btn.classList.remove('mi-send--sending');
    btn.classList.add('mi-send--sent');
    setTimeout(function () { sendReset(btn); }, 2000);
  }

  function sendReset(btn) {
    if (!btn) return;
    btn.classList.remove('mi-send--sending', 'mi-send--sent');
  }

  /* ---------------------------------------------------------
     Stagger reveal — enhance IntersectionObserver for grids
     Usage: add "mi-stagger reveal" to a container whose
            children should stagger-appear on scroll
     --------------------------------------------------------- */
  function initStagger() {
    if (prefersReduced) return;
    var els = document.querySelectorAll('.mi-stagger:not(.mi-stagger--init)');
    if (!els.length) return;

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -30px 0px' });

    els.forEach(function (el) {
      el.classList.add('mi-stagger--init');
      observer.observe(el);
    });
  }

  /* ---------------------------------------------------------
     Init on DOM ready + expose API for dynamic content
     --------------------------------------------------------- */
  /* ---------------------------------------------------------
     Plus-to-Cross for <details> accordions
     Replace static "+" text with animated icon span
     --------------------------------------------------------- */
  function initAccordions() {
    document.querySelectorAll('details summary').forEach(function (sum) {
      var plusSpan = sum.querySelector('[data-accord-icon], .mi-accord-icon');
      if (plusSpan) return;
      var spans = sum.querySelectorAll('span');
      for (var i = 0; i < spans.length; i++) {
        if (spans[i].textContent.trim() === '+') {
          spans[i].classList.add('mi-accord-icon');
          break;
        }
      }
    });
  }

  /* ---------------------------------------------------------
     Stagger Reveal for product grids
     Auto-applies to known grid containers
     --------------------------------------------------------- */
  function initStaggerGrids() {
    if (prefersReduced) return;
    var selectors = [
      '#featured-products',
      '#shop-products',
      '#sale-products',
      '.journal-grid'
    ];
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.05, rootMargin: '0px 0px -20px 0px' });

    selectors.forEach(function (sel) {
      var el = document.querySelector(sel);
      if (el && !el.classList.contains('mi-stagger-grid')) {
        el.classList.add('mi-stagger-grid');
        observer.observe(el);
      }
    });
  }

  /* ---------------------------------------------------------
     Newsletter Button-to-Send integration
     Hooks into the existing newsletter success flow
     --------------------------------------------------------- */
  function initNewsletterSend() {
    var btn = document.getElementById('newsletter-btn');
    if (!btn || btn._miSendInit) return;
    btn._miSendInit = true;
    var origHandler = btn.onclick;
    var feedbackEl = document.querySelector('.newsletter__feedback');
    if (!feedbackEl) return;

    var mo = new MutationObserver(function () {
      if (!feedbackEl.hidden && feedbackEl.classList.contains('newsletter__feedback--success')) {
        btn.classList.add('mi-send--sent');
        setTimeout(function () { btn.classList.remove('mi-send--sent'); }, 2200);
      }
    });
    mo.observe(feedbackEl, { attributes: true, attributeFilter: ['hidden', 'class'] });
  }

  /* ---------------------------------------------------------
     Deferred Letter Roll — wait for content hydration on
     data-content headings, then split and animate
     --------------------------------------------------------- */
  function initDeferredLetterRoll() {
    if (prefersReduced) return;
    // Map: parent container selector → heading selector inside it
    var heroMap = [
      { parent: '.hero',           sel: '.hero__title' },
      { parent: '.discover-hero',  sel: '.discover-hero h1' },
      { parent: '.journal-hero',   sel: '.journal-hero h1' },
      { parent: '.sale-hero',      sel: '.sale-hero h1' },
      { parent: '.tracking-hero',  sel: '.tracking-hero h1' },
      { parent: '.guide-hero',     sel: '.guide-hero__title' },
      { parent: '.policy-hero',    sel: '.policy-hero h1' }
    ];

    function applyLetterRoll(sel) {
      var el = document.querySelector(sel);
      if (el && el.textContent.trim() && !el.classList.contains('mi-letter-roll--init')) {
        el.classList.add('mi-letter-roll');
        initLetterRoll();
        return true;
      }
      return false;
    }

    heroMap.forEach(function (item) {
      if (!document.querySelector(item.parent)) return;
      var el = document.querySelector(item.sel);
      if (el && el.textContent.trim() && !el.classList.contains('mi-letter-roll--init')) {
        if (window.TOCA_CONTENT) {
          window.TOCA_CONTENT.then(function () {
            setTimeout(function () { applyLetterRoll(item.sel); }, 100);
          });
        } else {
          applyLetterRoll(item.sel);
        }
      } else if (!el) {
        // Heading rendered later (e.g. policy page fetches content async)
        var attempts = 0;
        var check = setInterval(function () {
          if (applyLetterRoll(item.sel) || ++attempts > 15) clearInterval(check);
        }, 300);
      }
    });
  }

  /* ---------------------------------------------------------
     Hero label brackets — add mi-visible to trigger the
     closing brackets animation on hero labels
     --------------------------------------------------------- */
  function initHeroLabels() {
    var selectors = '.journal-hero__label, .discover-hero__label, .sale-hero__label, .policy-hero__label, .article-hero__tag, .article-products__label, .section-label';

    function observeLabels() {
      var labels = document.querySelectorAll(selectors);
      if (!labels.length) return;
      if (prefersReduced) {
        labels.forEach(function (l) { l.classList.add('mi-visible'); });
        return;
      }
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('mi-visible');
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.5 });
      labels.forEach(function (l) {
        if (!l.classList.contains('mi-visible')) observer.observe(l);
      });
    }

    observeLabels();
    // Re-check after a delay for dynamically rendered labels (policy, article pages)
    setTimeout(observeLabels, 2000);
  }

  function init() {
    initLetterRoll();
    initCursorRing();
    initStagger();
    initAccordions();
    initStaggerGrids();
    initNewsletterSend();
    initDeferredLetterRoll();
    initHeroLabels();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* ---------------------------------------------------------
     Global styled dialogs — drop-in replacements for
     confirm() and alert() across the entire storefront
     --------------------------------------------------------- */
  var _dialogEl = null;

  function ensureDialog() {
    if (_dialogEl) return _dialogEl;
    var overlay = document.createElement('div');
    overlay.id = 'toca-dialog';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = 'display:none;position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.45);align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML =
      '<div style="background:var(--color-bg,#faf8f5);border-radius:6px;max-width:420px;width:100%;padding:24px;box-shadow:0 10px 40px rgba(0,0,0,0.15);">' +
        '<h3 id="toca-dialog-title" style="margin:0 0 8px;font-family:var(--font-display,Georgia);font-size:1.1rem;letter-spacing:0.03em;color:var(--color-text,#2d2926);"></h3>' +
        '<p id="toca-dialog-desc" style="margin:0 0 20px;color:var(--color-text-light,#6b6560);font-size:0.85rem;line-height:1.6;font-family:var(--font-body,sans-serif);"></p>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end;">' +
          '<button id="toca-dialog-cancel" style="display:none;padding:8px 20px;font-size:0.72rem;font-weight:500;text-transform:uppercase;letter-spacing:0.12em;border:1px solid var(--color-dark,#1a1a1a);background:transparent;color:var(--color-dark,#1a1a1a);border-radius:2px;cursor:pointer;font-family:var(--font-body,sans-serif);">Cancel</button>' +
          '<button id="toca-dialog-confirm" style="padding:8px 20px;font-size:0.72rem;font-weight:500;text-transform:uppercase;letter-spacing:0.12em;border:1px solid var(--color-gold,#b89b6a);background:var(--color-gold,#b89b6a);color:#fff;border-radius:2px;cursor:pointer;font-family:var(--font-body,sans-serif);">OK</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    _dialogEl = overlay;
    return overlay;
  }

  function tocaDialog(opts) {
    var title = opts.title || '';
    var desc = opts.desc || opts.message || '';
    var confirmLabel = opts.confirmLabel || 'OK';
    var cancelLabel = opts.cancelLabel || 'Cancel';
    var showCancel = opts.showCancel !== false && opts.mode !== 'alert';
    var danger = opts.danger || false;

    return new Promise(function (resolve) {
      var overlay = ensureDialog();
      var titleEl = document.getElementById('toca-dialog-title');
      var descEl = document.getElementById('toca-dialog-desc');
      var cancelBtn = document.getElementById('toca-dialog-cancel');
      var confirmBtn = document.getElementById('toca-dialog-confirm');

      titleEl.textContent = title;
      descEl.textContent = desc;
      confirmBtn.textContent = confirmLabel;
      cancelBtn.textContent = cancelLabel;
      cancelBtn.style.display = showCancel ? '' : 'none';

      if (danger) {
        confirmBtn.style.background = '#c0392b';
        confirmBtn.style.borderColor = '#c0392b';
      } else {
        confirmBtn.style.background = '';
        confirmBtn.style.borderColor = '';
      }

      overlay.style.display = 'flex';
      confirmBtn.focus();

      function close(value) {
        overlay.style.display = 'none';
        cancelBtn.removeEventListener('click', onCancel);
        confirmBtn.removeEventListener('click', onConfirm);
        overlay.removeEventListener('click', onOverlay);
        document.removeEventListener('keydown', onKey);
        resolve(value);
      }
      function onCancel() { close(false); }
      function onConfirm() { close(true); }
      function onOverlay(e) { if (e.target === overlay) onCancel(); }
      function onKey(e) {
        if (e.key === 'Escape') onCancel();
        if (e.key === 'Enter') { e.preventDefault(); onConfirm(); }
      }

      cancelBtn.addEventListener('click', onCancel);
      confirmBtn.addEventListener('click', onConfirm);
      overlay.addEventListener('click', onOverlay);
      document.addEventListener('keydown', onKey);
    });
  }

  function tocaConfirm(message, opts) {
    return tocaDialog(Object.assign({ title: 'Confirm', desc: message, confirmLabel: 'OK', showCancel: true }, opts || {}));
  }

  function tocaAlert(message, opts) {
    return tocaDialog(Object.assign({ title: '', desc: message, confirmLabel: 'OK', mode: 'alert', showCancel: false }, opts || {}));
  }

  window.TOCA = window.TOCA || {};
  window.TOCA.microInit = init;
  window.TOCA.microHop = hop;
  window.TOCA.microSend = sendSuccess;
  window.TOCA.microSendReset = sendReset;
  window.TOCA.confirm = tocaConfirm;
  window.TOCA.alert = tocaAlert;
  window.TOCA.dialog = tocaDialog;
})();
