/**
 * TOCA — Testimonials Spotlight & Submission Form
 * Loads approved testimonials from GET /api/testimonials and powers the
 * "Share Your Experience" form (POST /api/testimonials). Signed-in customers
 * can also star-rate products they've received in the same form; those go in
 * with the testimonial as verified product reviews.
 */
import { apiFetch, getToken, getUser } from './api.js';

const ICONS = {
  success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
  error:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
};

const state = { items: [], activeIndex: 0, timer: null };
const AUTOPLAY_MS = 5000;
const TRANSITION_MS = 320;
const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function monogram(name) {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

function renderActive() {
  const item = state.items[state.activeIndex];
  if (!item) return;
  document.getElementById('testimonialsQuote').textContent = item.quote;
  document.getElementById('testimonialsName').textContent = item.name;
  document.getElementById('testimonialsRole').textContent = item.designation || '';
  const imageEl = document.getElementById('testimonialsImage');
  imageEl.innerHTML = item.imagePath
    ? `<img src="${item.imagePath}" alt="${item.name}" loading="lazy" decoding="async">`
    : `<div class="testimonials-spotlight__monogram">${monogram(item.name)}</div>`;

  document.querySelectorAll('.testimonials-spotlight__dot').forEach((dot, i) => {
    const active = i === state.activeIndex;
    dot.classList.toggle('is-active', active);
    dot.setAttribute('aria-selected', String(active));
  });
}

function goTo(index, animate = true) {
  const n = state.items.length;
  if (!n) return;
  state.activeIndex = ((index % n) + n) % n;

  const frame = document.getElementById('testimonialsFrame');
  if (!animate || !frame || prefersReducedMotion) { renderActive(); return; }

  frame.classList.add('testimonials-spotlight__frame--hidden');
  setTimeout(() => {
    renderActive();
    frame.classList.remove('testimonials-spotlight__frame--hidden');
  }, TRANSITION_MS);
}

function renderDots() {
  const dotsWrap = document.getElementById('testimonialsDots');
  if (!dotsWrap) return;
  dotsWrap.innerHTML = state.items.map((_, i) =>
    `<button type="button" class="testimonials-spotlight__dot" role="tab" aria-label="Go to testimonial ${i + 1}" data-index="${i}"></button>`
  ).join('');
  dotsWrap.querySelectorAll('.testimonials-spotlight__dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      goTo(Number(dot.dataset.index));
      resetAutoplay();
    });
  });
}

function resetAutoplay() {
  clearInterval(state.timer);
  if (state.items.length > 1) {
    state.timer = setInterval(() => goTo(state.activeIndex + 1), AUTOPLAY_MS);
  }
}

async function loadTestimonials() {
  const wrap = document.getElementById('testimonialsSpotlight');
  if (!wrap) return; // guard — not on this page

  try {
    state.items = await apiFetch('/api/testimonials');
  } catch (err) {
    console.error('Failed to load testimonials:', err);
    state.items = [];
  }

  if (!state.items.length) { wrap.style.display = 'none'; return; }

  wrap.style.display = '';
  const prevBtn = document.getElementById('testimonialsPrev');
  const nextBtn = document.getElementById('testimonialsNext');
  const dotsWrap = document.getElementById('testimonialsDots');
  const hasMultiple = state.items.length > 1;
  prevBtn.style.display = hasMultiple ? '' : 'none';
  nextBtn.style.display = hasMultiple ? '' : 'none';
  dotsWrap.style.display = hasMultiple ? '' : 'none';
  renderDots();
  goTo(0, false);
  resetAutoplay();
}

document.getElementById('testimonialsPrev')?.addEventListener('click', () => { goTo(state.activeIndex - 1); resetAutoplay(); });
document.getElementById('testimonialsNext')?.addEventListener('click', () => { goTo(state.activeIndex + 1); resetAutoplay(); });

// Pause the auto-slide while a visitor is reading/interacting with it
const spotlightEl = document.getElementById('testimonialsSpotlight');
spotlightEl?.addEventListener('mouseenter', () => clearInterval(state.timer));
spotlightEl?.addEventListener('mouseleave', () => resetAutoplay());

// ── Product ratings inside the testimonial form ──────────────────────────
// Matches the server's per-testimonial limit.
const MAX_RATED_PRODUCTS = 10;

function buildRateRow(product) {
  const li = document.createElement('li');
  li.className = 'testimonial-rate__item';
  li.dataset.orderItem = product.orderItemId;
  li.dataset.rating = '0';

  const thumb = document.createElement('div');
  thumb.className = 'testimonial-rate__thumb';
  if (product.primaryImage) {
    const img = document.createElement('img');
    img.src = `images/products/${encodeURIComponent(product.primaryImage)}`;
    img.alt = '';
    img.loading = 'lazy';
    img.onerror = () => img.remove();
    thumb.appendChild(img);
  }

  const main = document.createElement('div');
  main.className = 'testimonial-rate__main';
  const name = document.createElement('span');
  name.className = 'testimonial-rate__name';
  name.textContent = product.productName;

  const stars = document.createElement('div');
  stars.className = 'testimonial-rate__stars';
  stars.setAttribute('role', 'group');
  stars.setAttribute('aria-label', `Rate ${product.productName}`);
  for (let n = 1; n <= 5; n++) {
    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'testimonial-rate__star';
    star.dataset.star = String(n);
    star.setAttribute('aria-label', `${n} out of 5`);
    star.setAttribute('aria-pressed', 'false');
    star.textContent = '\u2605';
    stars.appendChild(star);
  }

  const line = document.createElement('input');
  line.type = 'text';
  line.className = 'testimonial-rate__line';
  line.maxLength = 200;
  line.placeholder = 'Sum it up in a line (optional)';
  line.setAttribute('aria-label', `Your headline for ${product.productName}`);
  line.hidden = true;

  const paint = (n) => stars.querySelectorAll('.testimonial-rate__star').forEach((s) => {
    s.classList.toggle('is-on', Number(s.dataset.star) <= n);
  });
  stars.addEventListener('click', (e) => {
    const star = e.target.closest('.testimonial-rate__star');
    if (!star) return;
    // Tapping the current rating again clears it, so a product can be un-rated.
    const n = Number(star.dataset.star) === Number(li.dataset.rating) ? 0 : Number(star.dataset.star);
    li.dataset.rating = String(n);
    stars.querySelectorAll('.testimonial-rate__star').forEach((s) => {
      s.setAttribute('aria-pressed', String(Number(s.dataset.star) === n));
    });
    paint(n);
    line.hidden = n === 0;
  });
  stars.addEventListener('mouseover', (e) => {
    const star = e.target.closest('.testimonial-rate__star');
    if (star) paint(Number(star.dataset.star));
  });
  stars.addEventListener('mouseleave', () => paint(Number(li.dataset.rating)));

  main.append(name, stars, line);
  li.append(thumb, main);
  return li;
}

// Shows the rating list to a signed-in customer with delivered, unreviewed
// products; a sign-in nudge to everyone else.
async function loadRateableProducts() {
  const block = document.getElementById('testimonialRate');
  const signin = document.getElementById('testimonialRateSignin');
  const list = document.getElementById('testimonialRateList');
  if (!block || !signin || !list) return;
  block.hidden = true;
  signin.hidden = true;
  list.replaceChildren();

  const token = getToken();
  if (!token) { signin.hidden = false; return; }

  let products = [];
  try {
    // Plain fetch, not apiFetch: an expired session here should quietly fall
    // back to the sign-in nudge, not raise an "Authentication Required" toast.
    const res = await fetch('/api/reviews/reviewable', { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) { signin.hidden = false; return; }
    if (!res.ok) return;
    products = await res.json();
  } catch {
    return;
  }

  const nameInput = document.getElementById('testimonialName');
  if (nameInput && !nameInput.value) nameInput.value = getUser()?.name || '';

  if (!products.length) return;
  list.replaceChildren(...products.slice(0, MAX_RATED_PRODUCTS).map(buildRateRow));
  block.hidden = false;
}

function collectRatings() {
  return [...document.querySelectorAll('#testimonialRateList .testimonial-rate__item')]
    .filter((li) => Number(li.dataset.rating) > 0)
    .map((li) => ({
      orderItemId: li.dataset.orderItem,
      rating: Number(li.dataset.rating),
      title: li.querySelector('.testimonial-rate__line')?.value.trim() || undefined,
    }));
}

// ── Submission modal ─────────────────────────────────────────────────────
const testimonialOverlay = document.querySelector('.js-testimonial-overlay');
let closeTestimonialModal = () => {};

if (testimonialOverlay) {
  const closeBtn = testimonialOverlay.querySelector('.js-testimonial-close');
  const openBtn = document.getElementById('testimonialsToggleForm');

  const openTestimonialModal = () => {
    testimonialOverlay.hidden = false;
    document.body.style.overflow = 'hidden';
    // Clear any leftover feedback/errors from a previous visit
    document.querySelectorAll('#testimonialForm .testimonial-form__error').forEach(el => el.textContent = '');
    const feedback = document.getElementById('testimonialFeedback');
    feedback.hidden = true;
    feedback.className = 'newsletter__feedback';
    document.getElementById('testimonialName')?.focus();
    loadRateableProducts();
  };

  closeTestimonialModal = () => {
    testimonialOverlay.hidden = true;
    document.body.style.overflow = '';
    openBtn?.focus();
  };

  openBtn?.addEventListener('click', openTestimonialModal);
  closeBtn?.addEventListener('click', closeTestimonialModal);

  // Close via overlay backdrop click
  testimonialOverlay.addEventListener('click', (e) => {
    if (e.target === testimonialOverlay) closeTestimonialModal();
  });

  // Close via Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !testimonialOverlay.hidden) closeTestimonialModal();
  });

  // The modal's "Sign in" link brings customers back here to finish.
  if (window.location.hash === '#share-experience') {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    openTestimonialModal();
  }
}

document.getElementById('testimonialForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  document.querySelectorAll('#testimonialForm .testimonial-form__error').forEach(el => el.textContent = '');

  const name = document.getElementById('testimonialName').value.trim();
  const quote = document.getElementById('testimonialQuote').value.trim();
  const consent = document.getElementById('testimonialConsent').checked;
  const feedback = document.getElementById('testimonialFeedback');

  let firstInvalid = null;
  const invalid = (id, errId, message) => {
    document.getElementById(errId).textContent = message;
    if (!firstInvalid) firstInvalid = document.getElementById(id);
  };
  if (!name) invalid('testimonialName', 'errTestimonialName', 'Please enter your name.');
  if (!quote || quote.length < 10) invalid('testimonialQuote', 'errTestimonialQuote', 'Please share at least a few words about your experience.');
  if (!consent) invalid('testimonialConsent', 'errTestimonialConsent', "Please confirm you're okay with this being shown publicly.");
  if (firstInvalid) { firstInvalid.focus(); return; }

  const btn = document.getElementById('testimonialSubmitBtn');
  btn.disabled = true;
  const originalText = btn.textContent;
  btn.textContent = 'Submitting…';
  feedback.hidden = true;

  try {
    const body = new FormData();
    body.append('name', name);
    body.append('designation', document.getElementById('testimonialDesignation').value.trim());
    body.append('quote', quote);
    const photo = document.getElementById('testimonialPhoto').files[0];
    if (photo) body.append('photo', photo);
    const ratings = collectRatings();
    if (ratings.length) body.append('reviews', JSON.stringify(ratings));

    const result = await apiFetch('/api/testimonials', { method: 'POST', body });
    e.target.reset();
    // Those products are reviewed now; the list reloads fresh on next open.
    document.getElementById('testimonialRate').hidden = true;
    feedback.className = 'newsletter__feedback newsletter__feedback--success';
    feedback.innerHTML = ICONS.success + `<span>${result.message || 'Thank you! Your testimonial has been submitted for review.'}</span>`;
    feedback.hidden = false;
    setTimeout(closeTestimonialModal, 2200);
  } catch (err) {
    feedback.className = 'newsletter__feedback newsletter__feedback--error';
    feedback.innerHTML = ICONS.error + `<span>${err.message || 'Could not submit your testimonial. Please try again later.'}</span>`;
    feedback.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
});

loadTestimonials();
