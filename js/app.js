/* ============================================================
   TOCA — Main JavaScript
   Cart, Filtering, UI Interactions, Multi-Currency
   ============================================================ */

let PRODUCTS = [];
// ZAR only: checkout and payment charge in Rand, and no exchange rates are kept.
let currentCurrency = 'ZAR';

// ── Wishlist state ────────────────────────────────────────────────────────────
// Works for both signed-in customers (JWT) and guests (opaque token).
// Stored as a Set of productIds for O(1) heart-state lookups.
let _wishlistProductIds = new Set();
let _wishlistLoaded = false;

function _getCustomerToken() {
  return typeof getToken === 'function' ? getToken() : (localStorage.getItem('toca_token') || null);
}
function _getOrCreateGuestToken() {
  try {
    let t = localStorage.getItem('toca_wishlist_guest');
    if (!t) { t = crypto.randomUUID(); localStorage.setItem('toca_wishlist_guest', t); }
    return t;
  } catch { return null; }
}
function _isSignedIn() { return !!_getCustomerToken(); }

function _updateWishlistBadges() {
  const count = _wishlistProductIds.size;
  document.querySelectorAll('.wishlist-count, .js-wishlist-count').forEach(el => {
    el.textContent = count > 0 ? count : '';
    el.style.display = count > 0 ? '' : 'none';
  });
  try { localStorage.setItem('toca_wishlist_count', count); } catch {}
}

async function loadWishlistState() {
  const jwt = _getCustomerToken();
  try {
    let productIds = [];
    if (jwt) {
      // Signed-in: a customer can have several named lists. Hearts on product
      // cards reflect "saved anywhere", so we union productIds across lists.
      const res = await fetch('/api/wishlist', { headers: { Authorization: `Bearer ${jwt}` } });
      if (!res.ok) return;
      const lists = await res.json();
      const seen = new Set();
      for (const l of (Array.isArray(lists) ? lists : [])) {
        for (const item of (l.items || [])) if (item.productId) seen.add(item.productId);
      }
      productIds = [...seen];
    } else {
      const guest = _getOrCreateGuestToken();
      if (!guest) return;
      const res = await fetch('/api/wishlist/guest', { headers: { 'x-wishlist-token': guest } });
      if (!res.ok) return;
      const data = await res.json();
      productIds = (data.items || []).map(i => i.productId).filter(Boolean);
    }
    _wishlistProductIds = new Set(productIds);
    _wishlistLoaded = true;
    _updateWishlistBadges();
    _applyHeartStateToDom();
  } catch {}
}

function _applyHeartStateToDom() {
  document.querySelectorAll('.js-wishlist-toggle[data-product-id]').forEach(btn => {
    const saved = _wishlistProductIds.has(btn.dataset.productId);
    btn.classList.toggle('product-card__wishlist--saved', saved);
  });
  // PDP button lives outside .js-wishlist-toggle class but swaps svg fill.
  document.querySelectorAll('.js-pdp-wishlist[data-product-id]').forEach(btn => {
    const saved = _wishlistProductIds.has(btn.dataset.productId);
    btn.classList.toggle('product-card__wishlist--saved', saved);
    const svg = btn.querySelector('svg');
    if (svg) svg.setAttribute('fill', saved ? 'currentColor' : 'none');
  });
}

// Guest→customer wishlist merge now lives in js/api.js's mergeGuestWishlistSafe
// (called from loginCustomer/registerCustomer there, which is the point at which
// we know a fresh JWT is available on the auth pages that don't load this file).

async function toggleWishlist(productId, btn, opts = {}) {
  if (!productId) return;
  const jwt = _getCustomerToken();
  const variantId = opts.variantId || null;
  const wasSaved = _wishlistProductIds.has(productId);
  const willBeSaved = !wasSaved;

  // Optimistic update — mirror across every button for this product.
  if (willBeSaved) _wishlistProductIds.add(productId);
  else _wishlistProductIds.delete(productId);
  _syncHeartButtons(productId, willBeSaved);
  _updateWishlistBadges();

  let ok = false;
  try {
    let res;
    if (jwt) {
      res = willBeSaved
        ? await fetch('/api/wishlist/items', {
            method: 'POST',
            headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId, variantId }),
          })
        : await fetch(`/api/wishlist/items/${productId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${jwt}` },
          });
    } else {
      const guest = _getOrCreateGuestToken();
      if (!guest) throw new Error('No guest token');
      res = willBeSaved
        ? await fetch('/api/wishlist/guest/items', {
            method: 'POST',
            headers: { 'x-wishlist-token': guest, 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId, variantId }),
          })
        : await fetch(`/api/wishlist/guest/items/${productId}`, {
            method: 'DELETE',
            headers: { 'x-wishlist-token': guest },
          });
    }
    // DELETE returns 404 when the item wasn't there — a stale optimistic view;
    // treat as success so we don't bounce back.
    ok = res.ok || (res.status === 404 && !willBeSaved);
  } catch (err) {
    console.error('Wishlist toggle failed:', err);
  }

  if (!ok) {
    // Roll back — the server didn't accept the change.
    if (willBeSaved) _wishlistProductIds.delete(productId);
    else _wishlistProductIds.add(productId);
    _syncHeartButtons(productId, !willBeSaved);
    _updateWishlistBadges();
    if (typeof showToast === 'function') showToast("Couldn't update favourites — please try again");
    return;
  }

  if (typeof showToast === 'function') {
    showToast(willBeSaved ? 'Saved to favourites' : 'Removed from favourites');
  }
}

function _syncHeartButtons(productId, saved) {
  const sel = `.js-wishlist-toggle[data-product-id="${productId}"], .js-pdp-wishlist[data-product-id="${productId}"]`;
  document.querySelectorAll(sel).forEach(b => {
    b.classList.toggle('product-card__wishlist--saved', saved);
    const svg = b.querySelector('svg');
    if (svg && b.classList.contains('js-pdp-wishlist')) svg.setAttribute('fill', saved ? 'currentColor' : 'none');
  });
}

function shareProductCard(btn) {
  const id = btn.dataset.productId;
  const name = btn.dataset.productName;
  const url = window.location.origin + '/product-detail.html?id=' + encodeURIComponent(id);
  const text = name + ' — premium fragrance from TOCA';
  const shareIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';
  const checkIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><polyline points="20 6 9 17 4 12"/></svg>';

  if (navigator.share) {
    navigator.share({ title: text, url: url }).catch(function () {});
  } else {
    navigator.clipboard.writeText(url).then(function () {
      btn.innerHTML = checkIcon;
      btn.classList.add('product-card__share--copied');
      setTimeout(function () {
        btn.innerHTML = shareIcon;
        btn.classList.remove('product-card__share--copied');
      }, 2000);
    });
  }
}

const CURRENCY_SYMBOLS = {
  'ZAR': 'R',
  'USD': '$',
  'EUR': '€',
  'GBP': '£',
  'AUD': 'A$'
};

function formatPrice(amount) {
  const symbol = CURRENCY_SYMBOLS[currentCurrency] || 'R';
  return `${symbol}${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

async function fetchProducts(params = {}) {
  try {
    params.currency = currentCurrency;
    // The API pages at 10 by default; the storefront shows the whole catalogue.
    if (params.limit == null) params.limit = 200;
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`/api/products${qs ? '?' + qs : ''}`);
    if (!res.ok) throw new Error('Failed to fetch products');
    const data = await res.json();
    return data.products;
  } catch (err) {
    console.error('[fetchProducts] Error:', err);
    return [];
  }
}

async function enrichWithPromotions(products) {
  if (!products.length) return products;
  try {
    const ids = products.map(p => p.id);
    const res = await fetch('/api/promotions/bulk-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productIds: ids }),
    });
    if (!res.ok) return products;
    const map = await res.json();
    for (const p of products) {
      const promo = map[p.id];
      if (promo && promo.effectivePrice != null) {
        const cheapest = [...(p.variants || [])].sort((a, b) => Number(a.price) - Number(b.price))[0];
        const original = cheapest ? Number(cheapest.price) : 0;
        if (promo.effectivePrice < original) {
          p._promoPrice = promo.effectivePrice;
          p._promoPercent = Math.round(((original - promo.effectivePrice) / original) * 100);
          p._promoName = promo.promotionName || '';
          p._promoEnds = promo.endsAt || null;
        }
      }
    }
  } catch (e) {
    console.warn('[enrichWithPromotions]', e.message);
  }
  return products;
}

async function fetchCategories() {
  try {
    const res = await fetch('/api/categories');
    if (!res.ok) throw new Error('Failed to fetch categories');
    return await res.json();
  } catch (err) {
    console.error('[fetchCategories] Error:', err);
    return [];
  }
}

// Placeholder image generator
function getPlaceholderImage(name, family) {
  const initials = (name || 'OS').split(' ').map(w => w[0]).join('').substring(0, 2);
  const tagline = family === 'CANDLE' ? 'SCENTED CANDLE'
    : family === 'BATH_SALT' ? 'BATH SALTS'
    : family === 'HOME_FRAGRANCE' ? 'HOME FRAGRANCE'
    : 'EXTRAIT DE PARFUM';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="520" viewBox="0 0 400 520">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f2ede7"/><stop offset="100%" stop-color="#e8e0d4"/></linearGradient></defs>
    <rect width="400" height="520" fill="url(#bg)"/>
    <text x="200" y="220" text-anchor="middle" font-family="Georgia, serif" font-size="48" fill="#b89b6a" opacity="0.5">${initials}</text>
    <text x="200" y="290" text-anchor="middle" font-family="Georgia, serif" font-size="14" fill="#b89b6a" opacity="0.4" letter-spacing="4">${tagline}</text>
  </svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// --- Cart State ---
function getSanitizedCart() {
  try {
    const raw = JSON.parse(localStorage.getItem('toca_cart') || '[]');
    return raw.map(item => ({
      id: item.id || item.productId, // Support both legacy and new naming
      variantId: item.variantId,
      name: item.name || 'Unknown Product',
      size: item.size || 'Standard',
      price: Number(item.price) || 0,
      qty: Number(item.qty || item.quantity) || 1, // Fix 'undefined' qty
      image: item.image || '',
      currency: item.currency || 'ZAR'
    }));
  } catch (e) {
    console.error('[Cart] Sanitization failed:', e);
    return [];
  }
}

let cart = getSanitizedCart();

function saveCart() {
  localStorage.setItem('toca_cart', JSON.stringify(cart));
  window.dispatchEvent(new CustomEvent('cartUpdated', { detail: { cart } }));
  updateCartUI();
}

function addToCart(productId, variantId, qty = 1) {
  const product = PRODUCTS.find(p => p.id === productId);
  if (!product || !variantId) return;
  
  const variant = product.variants?.find(v => v.id === variantId);
  if (!variant) return;
  
  const existing = cart.find(item => item.variantId === variantId);
  const img = product.primaryImage || '';
  const imagePath = img ? `products/${img}` : '';

  if (existing) {
    existing.qty += qty;
  } else {
    const volStr = variant.volume && variant.uom ? variant.volume + variant.uom : '';
    const sizeLabel = volStr && !variant.size.includes(String(variant.volume))
      ? variant.size + ' (' + volStr + ')'
      : volStr || variant.size;
    cart.push({
      id: productId,
      variantId: variantId,
      name: product.name,
      size: sizeLabel,
      price: Number(variant.price),
      qty: qty,
      image: imagePath,
      currency: currentCurrency
    });
  }
  
  saveCart();
  showToast(`${product.name} (${variant.size}) added to cart`, 'success');
  openCartPanel(); // Open drawer for immediate checkout path
}

function removeFromCartByVariant(variantId) {
  cart = cart.filter(item => item.variantId !== variantId);
  saveCart();
}

function updateCartQtyByVariant(variantId, qty) {
  const item = cart.find(i => i.variantId === variantId);
  if (item) {
    item.qty = Math.max(0, qty);
    if (item.qty === 0) removeFromCartByVariant(variantId);
    else saveCart();
  }
}

function getCartTotal() {
  return cart.reduce((sum, item) => sum + (item.price * item.qty), 0);
}

function getCartCount() {
  return cart.reduce((sum, item) => sum + item.qty, 0);
}

function updateCartUI() {
  const counts = document.querySelectorAll('.cart-count');
  const totalQty = getCartCount();
  
  counts.forEach(el => {
    el.textContent = totalQty;
    el.style.display = totalQty > 0 ? 'flex' : 'none';
    
    // Trigger "bump" animation
    el.classList.remove('bump');
    void el.offsetWidth; // Force reflow
    el.classList.add('bump');
  });

  const panelItems = document.querySelector('.cart-panel__items');
  if (panelItems) {
    if (cart.length === 0) {
      panelItems.innerHTML = `<div class="cart-panel__empty"><p>Your next discovery awaits.</p><a href="shop.html" class="btn btn--outline-dark btn--sm">Explore the collection</a></div>`;
    } else {
      panelItems.innerHTML = cart.map(item => `
        <div class="cart-panel-item">
          <a href="product-detail.html?id=${item.id}" class="cart-panel-item__link">
            <div class="cart-panel-item__image">
               <img src="images/${item.image}" alt="${item.name}" loading="lazy" decoding="async" onerror="this.src='${getPlaceholderImage(item.name)}'">
            </div>
            <div class="cart-panel-item__info">
              <div class="cart-panel-item__name">${item.name}</div>
              <div class="cart-panel-item__variant">${item.size} · Qty: ${item.qty}</div>
              <div class="cart-panel-item__bottom">
                <span class="cart-panel-item__price">${formatPrice(item.price * item.qty)}</span>
              </div>
            </div>
          </a>
          <span class="cart-panel-item__remove" onclick="event.stopPropagation();removeFromCartByVariant('${item.variantId}')">Remove</span>
        </div>
      `).join('');
    }
  }

  const panelTotal = document.querySelector('.cart-panel__total-amount');
  if (panelTotal) panelTotal.textContent = formatPrice(getCartTotal());

  renderCartPage();
}

function renderCartPage() {
  const cartBody = document.querySelector('.cart-table-body');
  if (!cartBody) return;

  if (cart.length === 0) {
    cartBody.innerHTML = `<tr><td colspan="5"><div class="shop-empty"><h3>Your next discovery awaits.</h3><p>Your selection is empty for now.</p><a href="shop.html" class="btn btn--outline-dark btn--sm">Explore the collection</a></div></td></tr>`;
    return;
  }

  cartBody.innerHTML = cart.map(item => `
    <tr>
      <td class="cart-table__product">
        <a href="product-detail.html?id=${item.id}" class="cart-table__link">
          <div class="cart-table__image"><img src="images/${item.image}" alt="${item.name}" loading="lazy" decoding="async"></div>
          <div class="cart-table__info">
            <div class="cart-table__name">${item.name}</div>
            <div class="cart-table__size">${item.size}</div>
            <button type="button" class="cart-item__remove" aria-label="Remove ${item.name} from cart" onclick="event.preventDefault();event.stopPropagation();removeFromCartByVariant('${item.variantId}')">Remove</button>
          </div>
        </a>
      </td>
      <td data-label="Price">${formatPrice(item.price)}</td>
      <td data-label="Quantity">
        <div class="quantity-selector">
          <button class="qty-btn" onclick="event.stopPropagation();updateCartQtyByVariant('${item.variantId}', ${item.qty - 1})">−</button>
          <input type="text" class="qty-input" value="${item.qty}" readonly>
          <button class="qty-btn" onclick="event.stopPropagation();updateCartQtyByVariant('${item.variantId}', ${item.qty + 1})">+</button>
        </div>
      </td>
      <td data-label="Total"><strong>${formatPrice(item.price * item.qty)}</strong></td>
    </tr>
  `).join('');

  const subtotalEl = document.querySelector('.cart-subtotal');
  const totalEl = document.querySelector('.cart-total');
  const subtotal = getCartTotal();
  if (subtotalEl) subtotalEl.textContent = formatPrice(subtotal);

  // Apply promo discount if present
  const discountRow = document.getElementById('cart-discount-row');
  const discountAmt = document.getElementById('cart-discount-amount');
  const appliedPromo = JSON.parse(sessionStorage.getItem('toca_promo') || 'null');
  let finalTotal = subtotal;
  if (appliedPromo && discountRow && discountAmt) {
    let disc = 0;
    if (appliedPromo.discountType === 'PERCENTAGE') {
      disc = subtotal * (appliedPromo.discountValue / 100);
      if (appliedPromo.maxDiscount) disc = Math.min(disc, appliedPromo.maxDiscount);
    } else {
      disc = appliedPromo.discountValue || 0;
    }
    disc = Math.min(disc, subtotal);
    if (disc > 0) {
      discountRow.hidden = false;
      discountAmt.textContent = `−${formatPrice(disc)}`;
      finalTotal = subtotal - disc;
    } else {
      discountRow.hidden = true;
    }
  } else if (discountRow) {
    discountRow.hidden = true;
  }
  if (totalEl) totalEl.textContent = formatPrice(finalTotal);
}

// --- Promo Code UI (cart page) ---
function initPromoCode() {
  const applyBtn = document.getElementById('cart-promo-apply');
  const input = document.getElementById('cart-promo-input');
  const status = document.getElementById('cart-promo-status');
  const promoContainer = document.getElementById('cart-promo');
  if (!applyBtn || !input) return;

  // Restore applied promo
  const existing = JSON.parse(sessionStorage.getItem('toca_promo') || 'null');
  if (existing) showApplied(existing);

  applyBtn.addEventListener('click', async () => {
    const code = input.value.trim();
    if (!code) return;
    applyBtn.disabled = true;
    applyBtn.textContent = '...';
    try {
      const res = await fetch('/api/promotions/validate-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotal: getCartTotal() }),
      });
      const data = await res.json();
      if (res.ok && data.valid) {
        sessionStorage.setItem('toca_promo', JSON.stringify(data));
        showApplied(data);
        updateCartUI();
      } else {
        status.hidden = false;
        status.className = 'cart-promo__status cart-promo__status--error';
        status.textContent = data.error || 'Invalid code';
      }
    } catch (_) {
      status.hidden = false;
      status.className = 'cart-promo__status cart-promo__status--error';
      status.textContent = 'Could not validate code';
    }
    applyBtn.disabled = false;
    applyBtn.textContent = 'Apply';
  });

  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') applyBtn.click(); });

  function showApplied(promo) {
    const form = document.getElementById('cart-promo-form');
    if (form) form.hidden = true;
    if (status) status.hidden = true;
    const applied = document.createElement('div');
    applied.className = 'cart-promo__applied';
    const codeText = document.createTextNode((promo.code || 'PROMO') + ' applied');
    const codeSpan = document.createElement('span');
    codeSpan.appendChild(codeText);
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'cart-promo__remove';
    removeBtn.id = 'cart-promo-remove';
    removeBtn.textContent = 'Remove';
    applied.appendChild(codeSpan);
    applied.appendChild(removeBtn);
    // Replace any existing applied display
    const old = promoContainer.querySelector('.cart-promo__applied');
    if (old) old.remove();
    promoContainer.appendChild(applied);
    applied.querySelector('#cart-promo-remove').addEventListener('click', () => {
      sessionStorage.removeItem('toca_promo');
      applied.remove();
      if (form) form.hidden = false;
      input.value = '';
      updateCartUI();
    });
  }
}

// List responses include each size's stock record; a size with no record
// (null) can't be bought. When stock wasn't included at all, assume available.
function isVariantAvailable(v) {
  if (v.inventory === undefined) return true;
  if (!v.inventory) return false;
  return Number(v.inventory.quantity) - Number(v.inventory.reserved || 0) > 0;
}

function variantSizeLabel(v) {
  const volume = Number(v.volume);
  if (volume > 0 && (v.uom === 'ml' || v.uom === 'g')) return `${volume}${v.uom}`;
  return v.size || '';
}

function _parsePriceBuckets(ids) {
  return ids.map(id => {
    const [lo, hi] = id.split('-');
    return { min: Number(lo), max: hi === '' ? null : Number(hi) };
  });
}

function _cheapestInBuckets(variants, buckets) {
  for (const v of variants) {
    const p = Number(v.price);
    if (buckets.some(b => p >= b.min && (b.max == null || p < b.max))) return v;
  }
  return null;
}

function renderProducts(containerId, products, limit) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (products.length === 0) {
    container.innerHTML = `<div class="col-12"><div class="shop-empty">
      <h3>Nothing matches just yet</h3>
      <p>Try widening your price range or choosing a different collection.</p>
      <button type="button" class="btn btn--outline-dark btn--sm js-clear-filters">Clear all filters</button>
    </div></div>`;
    return;
  }

  const activeBuckets = shopState && shopState.price && shopState.price.length
    ? _parsePriceBuckets(shopState.price) : null;
  const items = limit ? products.slice(0, limit) : products;

  const colClass = containerId === 'shop-products' ? 'col-6 col-md-4' : 'col-6 col-md-4 col-lg-3';
  container.innerHTML = items.map(product => {
    const variants = [...(product.variants || [])].sort((a, b) => Number(a.price) - Number(b.price));
    const inStock = variants.filter(isVariantAvailable);
    const soldOut = variants.length > 0 && inStock.length === 0;
    const variant = (activeBuckets && _cheapestInBuckets(variants, activeBuckets))
      || variants[0] || { price: 0, id: null };
    const quickAddVariant = inStock[0];
    const sizes = variants.map(variantSizeLabel).filter(Boolean).join(' · ');
    const badgeHtml = product.cardBadge ? `<div style="position: absolute; top: 12px; left: 12px; background: #ffffff; color: #000000; font-size: 0.65rem; font-weight: 700; padding: 4px 10px; text-transform: uppercase; letter-spacing: 1px; z-index: 2; border-radius: 2px; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">${product.cardBadge}</div>` : '';
    const familyLabel = { CANDLE: 'Scented Candle', BATH_SALT: 'Bath Salts', HOME_FRAGRANCE: 'Home Fragrance', ACCESSORY: 'Accessory', GIFT_SET: 'Gift Set' }[product.family] || 'Extrait de Parfum';
    const brandType = product.type || familyLabel;

    return `
    <div class="${colClass}">
      <div class="product-card reveal${soldOut ? ' product-card--soldout' : ''}">
      ${badgeHtml}
      ${soldOut ? '<span class="product-card__soldout">Sold out</span>' : ''}
      <div class="product-card__image">
        <a href="product-detail.html?id=${product.id}">
          <img src="images/products/${product.primaryImage}" alt="${product.name}" loading="lazy" decoding="async" onerror="this.src='${getPlaceholderImage(product.name, product.family)}'">
        </a>
        <button class="product-card__wishlist js-wishlist-toggle${_wishlistProductIds.has(product.id) ? ' product-card__wishlist--saved' : ''}" data-product-id="${product.id}" aria-label="Save to favourites" title="Save to favourites" onclick="event.preventDefault();toggleWishlist('${product.id}', this)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="18" height="18">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
          </svg>
        </button>
        <button class="product-card__share js-card-share" data-product-id="${product.id}" data-product-name="${product.name}" aria-label="Share" title="Share" onclick="event.preventDefault();shareProductCard(this)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="16" height="16">
            <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
          </svg>
        </button>
        ${quickAddVariant ? `
        <div class="product-card__actions">
          <button class="btn btn--sm" onclick="event.preventDefault();addToCart('${product.id}', '${quickAddVariant.id}')">
            Quick Add
          </button>
        </div>` : ''}
      </div>
      <div class="product-card__info">
        <p class="product-card__brand" style="font-size: 0.70rem; color: var(--color-gold); text-transform: uppercase; margin-bottom: 4px; letter-spacing: 0.05em;">
          ${brandType}
        </p>
        <h4 class="product-card__name"><a href="product-detail.html?id=${product.id}" style="color: inherit; text-decoration: none;">${product.name}</a></h4>
        <div class="product-card__price">${product._promoPrice != null && product._promoPrice < Number(variant.price) ? `<span class="product-card__price--original">${formatPrice(variant.price)}</span> ${formatPrice(product._promoPrice)}` : `From ${formatPrice(variant.price)}`}</div>
        ${product._promoPercent > 0 ? `<div class="product-card__sale-badge">${product._promoPercent}% OFF</div>` : ''}
        ${sizes ? `<div class="product-card__sizes">${sizes}</div>` : ''}
      </div>
      </div>
    </div>`;
  }).join('');
  initScrollReveal();
}

// --- Shop page ---------------------------------------------------------------
// Sidebar filters in the style of a luxury catalogue: collapsible groups of
// tick-boxes (multi-select within a group, AND across groups). The URL is the
// single source of truth, so deep links, the back button and a currency
// switch (which re-runs initShopFilters) all restore the same view.
const SHOP_DEFAULT_TITLE = 'Discover the Art of Scent';
const SHOP_PRICE_LABELS = {
  '0-500': 'Under R500',
  '500-1000': 'R500 – R1,000',
  '1000-2000': 'R1,000 – R2,000',
  '2000-': 'R2,000 and over',
};
// Category entries besides the real categories: views that span every
// category (new arrivals, gifts), opened with shop.html?family=<view>. A
// category named like one of them ("Gift Sets") would be listed twice, so
// the list shows the view only (it holds every gift set, whatever its
// category) and links to that category open the view.
const SHOP_VIEW_OPTIONS = [
  { value: 'view:new', label: 'New Arrivals' },
  { value: 'view:gift_set', label: 'Gift Sets' },
  { value: 'view:gifts', label: 'All Gifts' },
];
const SHOP_VIEWS = SHOP_VIEW_OPTIONS.map((v) => v.value.slice('view:'.length));
// Set when the New Arrivals view had nothing new and shows everything instead.
let shopNewFallback = false;
const viewNamedLike = (category) => SHOP_VIEW_OPTIONS.find((v) => v.label.toLowerCase() === String(category?.name || '').trim().toLowerCase());
let shopState = null;
let shopFacets = null;
let shopRequestSeq = 0;
let shopFacetsSeq = 0;
let shopEventsBound = false;
let shopCategoriesCache = null;
let shopCollectionsCache = null;
const shopCollapsedGroups = new Set();

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function emptyShopFilters() {
  return { badge: [], collection: [], scentFamily: [], price: [], attributes: {}, onSale: false };
}

const splitList = (raw) => (raw || '').split(',').map((v) => v.trim()).filter(Boolean);

function readShopState() {
  const params = new URLSearchParams(window.location.search);
  const state = { cat: params.get('cat') || 'all', sort: params.get('sort') || 'default', q: (params.get('q') || '').trim().slice(0, 100), ...emptyShopFilters() };
  state.badge = splitList(params.get('badge')).map((v) => v.toLowerCase());
  state.collection = splitList(params.get('collection'));
  state.scentFamily = splitList(params.get('scentFamily'));
  state.price = splitList(params.get('price')).filter((id) => SHOP_PRICE_LABELS[id]);
  state.onSale = params.get('onSale') === '1';
  // Listing views: new arrivals (the homepage section's 30-day rule), gift
  // sets only, or every gift (gift sets + products ticked for "Gifted by TOCA").
  const view = (params.get('family') || '').toLowerCase();
  state.family = SHOP_VIEWS.includes(view) ? view : '';
  if (state.family) state.cat = 'all'; // views span every category
  for (const [key, value] of params.entries()) {
    if (key.startsWith('attr_')) {
      const values = splitList(value);
      if (values.length) state.attributes[key.slice(5)] = values;
    }
  }
  return state;
}

function writeShopState({ push = false } = {}) {
  const s = shopState;
  const params = new URLSearchParams();
  if (s.cat !== 'all') params.set('cat', s.cat);
  if (s.family) params.set('family', s.family);
  if (s.badge.length) params.set('badge', s.badge.join(','));
  if (s.collection.length) params.set('collection', s.collection.join(','));
  if (s.scentFamily.length) params.set('scentFamily', s.scentFamily.join(','));
  for (const [key, values] of Object.entries(s.attributes)) {
    if (values.length) params.set(`attr_${key}`, values.join(','));
  }
  if (s.price.length) params.set('price', s.price.join(','));
  if (s.onSale) params.set('onSale', '1');
  if (s.sort !== 'default') params.set('sort', s.sort);
  if (s.q) params.set('q', s.q);
  const qs = params.toString().replace(/%2C/g, ',');
  const url = `${window.location.pathname}${qs ? '?' + qs : ''}`;
  if (url === `${window.location.pathname}${window.location.search}`) return;
  history[push ? 'pushState' : 'replaceState'](null, '', url);
}

function activeShopFilterCount() {
  const s = shopState;
  return (s.q ? 1 : 0) + (s.onSale ? 1 : 0) + s.badge.length + s.collection.length + s.scentFamily.length + s.price.length
    + Object.values(s.attributes).reduce((n, v) => n + v.length, 0);
}

async function getShopCategories() {
  if (!shopCategoriesCache) shopCategoriesCache = await fetchCategories();
  return shopCategoriesCache;
}

async function getShopCollections() {
  if (!shopCollectionsCache) {
    try {
      const res = await fetch('/api/collections');
      shopCollectionsCache = res.ok ? await res.json() : [];
    } catch {
      shopCollectionsCache = [];
    }
  }
  return shopCollectionsCache;
}

// Title, subtitle, breadcrumb and (when exactly one collection with a hero
// image is selected) the banner background follow the current selection.
async function updateShopBanner() {
  const titleEl = document.querySelector('[data-shop-title]');
  const breadcrumbEl = document.querySelector('[data-shop-breadcrumb]');
  const subtitleEl = document.querySelector('[data-shop-subtitle]');
  const banner = document.querySelector('.page-banner');
  if (!titleEl) return;

  // Wording edited in Site Content (Pages → Shop; gifts use the homepage's
  // "Gifted by TOCA" heading and intro). Falls back to the built-in copy.
  const site = window.TOCA_CONTENT ? await window.TOCA_CONTENT : {};
  const defaultHeading = site.shop_heading || SHOP_DEFAULT_TITLE;
  let heading = defaultHeading;
  let description = site.shop_text || '';
  let heroImage = null;
  try {
    if (shopState.family === 'new') {
      heading = site.new_arrivals_heading || 'New Arrivals';
      description = shopNewFallback
        ? 'Nothing new has launched recently, so here is the whole collection, newest first.'
        : site.new_arrivals_text || 'The newest additions to the TOCA collection. Be among the first to discover them.';
    }
    if (shopState.family === 'gift_set') {
      heading = 'Gift Sets';
      description = 'Curated sets, ready to give. See what is inside each one and what it would cost bought separately.';
    }
    if (shopState.family === 'gifts') {
      heading = site.gifts_heading || 'Gifted by TOCA';
      description = site.gifts_text || 'Gift sets and hand-picked pieces, ready to give.';
    }
    if (shopState.cat !== 'all') {
      const cat = (await getShopCategories()).find((c) => c.slug === shopState.cat);
      if (cat) {
        heading = cat.name;
        description = cat.description || '';
        if (cat.image) heroImage = `/images/categories/${encodeURIComponent(cat.image)}`;
      }
    }
    if (shopState.collection.length === 1) {
      const col = (await getShopCollections()).find((c) => c.slug === shopState.collection[0]);
      if (col) {
        heading = col.name;
        description = col.description || description;
        if (col.image) heroImage = `/images/collections/${encodeURIComponent(col.image)}`;
      }
    }
    if (shopState.q) {
      const scope = heading === defaultHeading ? '' : ` in ${heading}`;
      heading = `Results for “${shopState.q}”`;
      description = scope ? `Showing matches${scope}.` : '';
      heroImage = null;
    }
  } catch (err) {
    console.warn('[shop] banner lookup failed', err);
  }

  titleEl.textContent = heading;
  if (breadcrumbEl) breadcrumbEl.textContent = heading === defaultHeading ? 'Shop' : heading;
  if (subtitleEl) {
    subtitleEl.textContent = description;
    subtitleEl.hidden = !description;
  }
  if (banner) {
    banner.classList.toggle('page-banner--hero', !!heroImage);
    banner.style.backgroundImage = heroImage ? `url('${heroImage}')` : '';
  }
  document.title = heading === defaultHeading ? 'Shop | TOCA' : `${heading} | TOCA`;
}

function updateShopNav() {
  document.querySelectorAll('.nav-links a, .mobile-menu a').forEach((a) => {
    const href = a.getAttribute('href') || '';
    if (!href.startsWith('shop.html')) return;
    const params = new URLSearchParams(href.split('?')[1] || '');
    const linkCat = params.get('cat') || 'all';
    const linkView = (params.get('family') || '').toLowerCase();
    a.classList.toggle('active', linkView ? linkView === shopState.family : (!shopState.family && linkCat === shopState.cat));
  });
}

// One collapsible group. `type` is "radio" for Category, "checkbox" otherwise.
function facetGroupHtml({ key, label, type, options, selected }) {
  const collapsed = shopCollapsedGroups.has(key);
  const id = `facet-${key.replace(/[^a-z0-9]+/gi, '-')}`;
  return `
    <div class="shop-facet${collapsed ? ' is-collapsed' : ''}" data-group="${escapeHtml(key)}">
      <button type="button" class="shop-facet__head" aria-expanded="${!collapsed}" aria-controls="${id}">
        <span>${escapeHtml(label)}</span><span class="shop-facet__icon" aria-hidden="true"></span>
      </button>
      <ul class="shop-facet__list" id="${id}" role="${type === 'radio' ? 'radiogroup' : 'group'}" aria-label="${escapeHtml(label)}">
        ${options.map((o) => `
          <li>
            <label class="shop-check">
              <input type="${type}" name="${escapeHtml(key)}" value="${escapeHtml(o.value)}" data-facet-key="${escapeHtml(key)}"${selected.includes(o.value) ? ' checked' : ''}>
              <span class="shop-check__box" aria-hidden="true"></span>
              <span class="shop-check__label">${escapeHtml(o.label)}</span>
            </label>
          </li>`).join('')}
      </ul>
    </div>`;
}

function renderShopSidebar() {
  const container = document.querySelector('.shop-facets');
  if (!container || !shopFacets) return;
  const { facets, categories, collectionOrder } = shopFacets;
  const groups = [];

  // Gift views sit in the Category list as "view:<family>" values.
  groups.push({
    key: 'category', label: 'Category', type: 'radio',
    selected: [shopState.family ? `view:${shopState.family}` : shopState.cat],
    options: [
      { value: 'all', label: 'All products' },
      ...categories.filter((c) => !viewNamedLike(c)).map((c) => ({ value: c.slug, label: c.name })),
      ...SHOP_VIEW_OPTIONS,
    ],
  });

  // The badges the cards in this category show (New, Bestseller, Popular…).
  const badges = facets.badges || [];
  if (badges.length) {
    groups.push({ key: 'badge', label: 'Highlights', type: 'checkbox', selected: shopState.badge,
      options: badges.map((b) => ({ value: b.slug, label: b.name })) });
  }

  groups.push({
    key: 'onSale', label: 'Promotion', type: 'checkbox', selected: shopState.onSale ? ['yes'] : [],
    options: [{ value: 'yes', label: 'On Sale' }],
  });

  const collections = [...(facets.collections || [])].sort((a, b) => {
    const ia = collectionOrder.indexOf(a.slug);
    const ib = collectionOrder.indexOf(b.slug);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  if (collections.length > 1) {
    groups.push({ key: 'collection', label: 'Collection', type: 'checkbox', selected: shopState.collection,
      options: collections.map((c) => ({ value: c.slug, label: c.name })) });
  }

  const scents = facets.scentFamilies || [];
  if (scents.length > 1) {
    groups.push({ key: 'scentFamily', label: 'Scent Family', type: 'checkbox', selected: shopState.scentFamily,
      options: scents.map((v) => ({ value: v, label: v })) });
  }

  if (shopState.cat !== 'all') {
    for (const def of (facets.attributes || [])) {
      if (def.values.length < 2) continue;
      groups.push({ key: `attr:${def.key}`, label: def.label, type: 'checkbox', selected: shopState.attributes[def.key] || [],
        options: def.values.map((v) => ({ value: v, label: v })) });
    }
  }

  const buckets = facets.priceBuckets || [];
  if (buckets.length > 1) {
    groups.push({ key: 'price', label: 'Price', type: 'checkbox', selected: shopState.price,
      options: buckets.map((b) => ({ value: b.id, label: SHOP_PRICE_LABELS[b.id] || b.id })) });
  }

  container.innerHTML = groups.map(facetGroupHtml).join('');
}

// Drops selections that don't exist in the current category (stale links,
// or a category switch from the header).
function pruneShopState() {
  const { facets } = shopFacets;
  const keep = (list, allowed) => list.filter((v) => allowed.includes(v));
  shopState.badge = keep(shopState.badge, (facets.badges || []).map((b) => b.slug));
  shopState.collection = keep(shopState.collection, (facets.collections || []).map((c) => c.slug));
  shopState.scentFamily = keep(shopState.scentFamily, facets.scentFamilies || []);
  shopState.price = keep(shopState.price, (facets.priceBuckets || []).map((b) => b.id));
  const attrs = {};
  if (shopState.cat !== 'all') {
    for (const def of (facets.attributes || [])) {
      const values = keep(shopState.attributes[def.key] || [], def.values);
      if (values.length) attrs[def.key] = values;
    }
  }
  shopState.attributes = attrs;
}

async function loadShopFacets() {
  const seq = ++shopFacetsSeq;
  try {
    const [res, categories, collections] = await Promise.all([
      fetch(`/api/products/facets?${new URLSearchParams({ category: shopState.cat, ...(shopState.q ? { search: shopState.q } : {}) })}`),
      getShopCategories(),
      getShopCollections(),
    ]);
    if (!res.ok) throw new Error('facets fetch failed');
    const facets = await res.json();
    if (seq !== shopFacetsSeq) return false;
    if (!categories.some((c) => c.slug === shopState.cat)) shopState.cat = 'all';
    shopFacets = { facets, categories, collectionOrder: collections.map((c) => c.slug) };
    pruneShopState();
    renderShopSidebar();
    return true;
  } catch (err) {
    console.warn('[shop] facets lookup failed', err);
    return false;
  }
}

function renderActiveFilters() {
  const bar = document.querySelector('.shop-active-filters');
  const s = shopState;
  const chips = [];
  if (shopFacets) {
    const { facets } = shopFacets;
    const colName = (slug) => (facets.collections || []).find((c) => c.slug === slug)?.name || slug;
    const badgeName = (slug) => (facets.badges || []).find((b) => b.slug === slug)?.name || slug;
    if (s.q) chips.push({ key: 'q', value: s.q, label: `”${s.q}”` });
    s.badge.forEach((v) => chips.push({ key: 'badge', value: v, label: badgeName(v) }));
    if (s.onSale) chips.push({ key: 'onSale', value: 'yes', label: 'On Sale' });
    s.collection.forEach((v) => chips.push({ key: 'collection', value: v, label: colName(v) }));
    s.scentFamily.forEach((v) => chips.push({ key: 'scentFamily', value: v, label: v }));
    for (const [key, values] of Object.entries(s.attributes)) values.forEach((v) => chips.push({ key: `attr:${key}`, value: v, label: v }));
    s.price.forEach((v) => chips.push({ key: 'price', value: v, label: SHOP_PRICE_LABELS[v] || v }));
  }
  const count = chips.length;
  const toggleCount = document.querySelector('.shop-filter-toggle__count');
  if (toggleCount) { toggleCount.textContent = count; toggleCount.hidden = !count; }
  if (!bar) return;
  bar.hidden = !count;
  bar.innerHTML = count ? `${chips.map((c) => `
      <button type="button" class="shop-chip" data-facet-key="${escapeHtml(c.key)}" data-facet-value="${escapeHtml(c.value)}" aria-label="Remove filter ${escapeHtml(c.label)}">
        ${escapeHtml(c.label)}<span aria-hidden="true">&times;</span>
      </button>`).join('')}
      <button type="button" class="shop-chip shop-chip--clear js-clear-filters">Clear all</button>` : '';
}

// Sorts that need sales data or launch dates are ordered by the server.
const SERVER_SORTS = ['bestselling', 'newest'];

function sortShopProducts(products) {
  const minPrice = (p) => {
    const prices = (p.variants || []).map((v) => Number(v.price)).filter(Number.isFinite);
    return prices.length ? Math.min(...prices) : 0;
  };
  const sorted = [...products];
  if (SERVER_SORTS.includes(shopState.sort)) return sorted;
  // The gifts and new-arrivals views keep the server's order (gift order,
  // newest first) unless a sort is chosen.
  if (['gifts', 'new'].includes(shopState.family) && !['price-low', 'price-high', 'name'].includes(shopState.sort)) return sorted;
  switch (shopState.sort) {
    case 'price-low': sorted.sort((a, b) => minPrice(a) - minPrice(b)); break;
    case 'price-high': sorted.sort((a, b) => minPrice(b) - minPrice(a)); break;
    case 'name': sorted.sort((a, b) => a.name.localeCompare(b.name)); break;
    default: {
      // "Featured": hand-picked favourites first, then (on All) category order.
      const rank = shopState.cat === 'all' && shopCategoriesCache
        ? new Map(shopCategoriesCache.map((c, i) => [c.id, i]))
        : null;
      sorted.sort((a, b) =>
        (Number(!!b.isFeatured) - Number(!!a.isFeatured))
        || (a.isFeatured && b.isFeatured ? (a.featuredOrder || 0) - (b.featuredOrder || 0) : 0)
        || (rank ? (rank.get(a.categoryId) ?? 99) - (rank.get(b.categoryId) ?? 99) : 0));
    }
  }
  return sorted;
}

async function refreshShopProducts() {
  const grid = document.getElementById('shop-products');
  if (!grid) return;
  const seq = ++shopRequestSeq;
  grid.classList.add('is-loading');
  renderActiveFilters();

  const s = shopState;
  const params = { category: s.cat };
  if (s.family === 'gifts') {
    params.gifts = 'true';
    params.sort = 'gifts'; // the shop's own sorts below take over when chosen
  } else if (s.family === 'new') {
    params.newArrivals = 'true';
    params.sort = 'newest';
  } else if (s.family) {
    params.family = s.family;
  }
  if (SERVER_SORTS.includes(s.sort)) params.sort = s.sort;
  if (s.q) params.search = s.q;
  if (s.badge.length) params.badge = s.badge.join(',');
  if (s.collection.length) params.collection = s.collection.join(',');
  if (s.scentFamily.length) params.scentFamily = s.scentFamily.join(',');
  if (s.price.length) params.priceRanges = s.price.join(',');
  for (const [key, values] of Object.entries(s.attributes)) {
    if (values.length) params[`attr_${key}`] = values.join(',');
  }

  let products = await fetchProducts(params);
  if (seq !== shopRequestSeq) return; // a newer request superseded this one

  // New Arrivals with nothing launched in the last 30 days: show the whole
  // collection newest first rather than an empty page (the menu, footer and
  // hero all link here). With filters chosen, an empty result is real.
  const fallback = s.family === 'new' && !products.length && !activeShopFilterCount();
  if (fallback) {
    const { newArrivals, ...everything } = params;
    products = await fetchProducts(everything);
    if (seq !== shopRequestSeq) return;
  }
  if (fallback !== shopNewFallback) {
    shopNewFallback = fallback;
    updateShopBanner();
  }

  products = await enrichWithPromotions(products);
  if (seq !== shopRequestSeq) return;

  if (shopState.onSale) {
    products = products.filter(p => p._promoPrice != null && p._promoPercent > 0);
  }

  PRODUCTS = products;
  renderProducts('shop-products', sortShopProducts(products));
  grid.classList.remove('is-loading');

  const label = `${products.length} ${products.length === 1 ? 'Product' : 'Products'}`;
  document.querySelectorAll('.results-count').forEach((el) => { el.textContent = label; });
  const apply = document.querySelector('.shop-sidebar__apply');
  if (apply) apply.textContent = `View ${label.toLowerCase()}`;
}

// A link to a category named like a built-in view opens the view.
async function openViewForCategoryAlias() {
  if (shopState.cat === 'all') return;
  const view = viewNamedLike((await getShopCategories()).find((c) => c.slug === shopState.cat));
  if (view) shopState = { ...shopState, cat: 'all', family: view.value.slice('view:'.length) };
}

async function renderShop() {
  const sortSelect = document.getElementById('sort-select');
  if (sortSelect) sortSelect.value = shopState.sort;
  await openViewForCategoryAlias();
  updateShopNav();
  // Facets prune stale selections, so they must settle before products load.
  await loadShopFacets();
  writeShopState();
  await Promise.all([updateShopBanner(), refreshShopProducts()]);
}

// `family` switches to a view (new arrivals or gifts — they span every category).
async function setShopCategory(slug, { scroll = false, family = '' } = {}) {
  const view = SHOP_VIEWS.includes(family) ? family : '';
  shopState = { ...shopState, ...emptyShopFilters(), cat: view ? 'all' : slug, family: view };
  writeShopState({ push: true });
  if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  await renderShop();
}

function toggleShopValue(key, value, on) {
  const s = shopState;
  const apply = (list) => (on ? [...new Set([...list, value])] : list.filter((v) => v !== value));
  if (key === 'q') {
    s.q = on ? value : '';
    writeShopState();
    renderShop();
    return;
  }
  if (key === 'onSale') { s.onSale = on; }
  else if (key === 'badge') s.badge = apply(s.badge);
  else if (key === 'collection') s.collection = apply(s.collection);
  else if (key === 'scentFamily') s.scentFamily = apply(s.scentFamily);
  else if (key === 'price') s.price = apply(s.price);
  else if (key.startsWith('attr:')) {
    const attrKey = key.slice(5);
    const next = apply(s.attributes[attrKey] || []);
    if (next.length) s.attributes[attrKey] = next; else delete s.attributes[attrKey];
  }
  const input = [...document.querySelectorAll('.shop-facets input[data-facet-key]')]
    .find((i) => i.dataset.facetKey === key && i.value === value);
  if (input) input.checked = on;
  writeShopState();
  if (key === 'collection') updateShopBanner();
  refreshShopProducts();
}

function clearShopFilters() {
  const hadSearch = !!shopState.q;
  shopState = { ...shopState, ...emptyShopFilters(), q: '' };
  if (hadSearch) {
    // Search narrows the facet options too, so they need reloading.
    writeShopState();
    renderShop();
    return;
  }
  document.querySelectorAll('.shop-facets input[type="checkbox"]').forEach((i) => { i.checked = false; });
  writeShopState();
  updateShopBanner();
  refreshShopProducts();
}

function setShopDrawer(open) {
  const sidebar = document.querySelector('.shop-sidebar');
  const overlay = document.querySelector('.shop-sidebar-overlay');
  const toggle = document.querySelector('.shop-filter-toggle');
  if (!sidebar) return;
  sidebar.classList.toggle('is-open', open);
  if (overlay) overlay.hidden = !open;
  if (toggle) toggle.setAttribute('aria-expanded', open);
  document.documentElement.classList.toggle('shop-drawer-open', open);
  if (open) sidebar.querySelector('button, input')?.focus();
  else if (toggle && sidebar.contains(document.activeElement)) toggle.focus();
}

function bindShopEvents() {
  if (shopEventsBound) return;
  shopEventsBound = true;

  const facets = document.querySelector('.shop-facets');
  facets?.addEventListener('change', (e) => {
    const input = e.target.closest('input[data-facet-key]');
    if (!input) return;
    if (input.dataset.facetKey === 'category') {
      if (input.value.startsWith('view:')) setShopCategory('all', { family: input.value.slice(5) });
      else setShopCategory(input.value);
    } else toggleShopValue(input.dataset.facetKey, input.value, input.checked);
  });
  facets?.addEventListener('click', (e) => {
    const head = e.target.closest('.shop-facet__head');
    if (!head) return;
    const group = head.closest('.shop-facet');
    const collapsed = group.classList.toggle('is-collapsed');
    head.setAttribute('aria-expanded', !collapsed);
    if (collapsed) shopCollapsedGroups.add(group.dataset.group);
    else shopCollapsedGroups.delete(group.dataset.group);
  });

  document.querySelector('.shop-active-filters')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.shop-chip[data-facet-key]');
    if (chip) toggleShopValue(chip.dataset.facetKey, chip.dataset.facetValue, false);
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('.js-clear-filters')) clearShopFilters();
    if (e.target.closest('.js-open-filters')) setShopDrawer(true);
    if (e.target.closest('.js-close-filters')) setShopDrawer(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.querySelector('.shop-sidebar.is-open')) setShopDrawer(false);
  });
  window.matchMedia('(min-width: 900px)').addEventListener('change', (e) => { if (e.matches) setShopDrawer(false); });

  document.getElementById('sort-select')?.addEventListener('change', (e) => {
    shopState.sort = e.target.value;
    writeShopState();
    refreshShopProducts();
  });

  // Category links in the header switch in place instead of reloading.
  document.querySelectorAll('.nav-links a[href^="shop.html"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      const params = new URLSearchParams(a.getAttribute('href').split('?')[1] || '');
      setShopCategory(params.get('cat') || 'all', { scroll: true, family: (params.get('family') || '').toLowerCase() });
    });
  });

  window.addEventListener('popstate', () => {
    shopState = readShopState();
    renderShop();
  });
}

// Also re-run on currency change; state comes back from the URL.
async function initShopFilters() {
  if (!document.getElementById('shop-products')) return;
  shopState = readShopState();
  bindShopEvents();
  // Lets the header search (js/header.js) search in place on the shop page.
  window.tocaShopSearch = (term) => {
    shopState = { ...shopState, ...emptyShopFilters(), q: term.trim().slice(0, 100) };
    writeShopState({ push: true });
    renderShop();
  };
  await renderShop();
}

function hydrateCategoryPriceHints(products) {
  const map = [
    { el: '[data-content="collection_1_price_hint"]', slug: 'perfume' },
    { el: '[data-content="collection_2_price_hint"]', slug: 'candles' },
    { el: '[data-content="collection_3_price_hint"]', slug: 'bath-salts' },
  ];
  for (const { el, slug } of map) {
    const target = document.querySelector(el);
    if (!target) continue;
    let min = Infinity;
    for (const p of products) {
      if ((p.category?.slug || '').toLowerCase() !== slug) continue;
      for (const v of (p.variants || [])) {
        const n = Number(v.price);
        if (Number.isFinite(n) && n < min) min = n;
      }
    }
    if (min < Infinity) target.textContent = 'From ' + formatPrice(min);
  }
}

// Homepage product sections. "Gifted by TOCA" shows gift sets plus products
// ticked as gifts; until at least GIFTS_MIN are live it shows the Favourites
// instead, so the homepage never has a near-empty grid. "New Arrivals" shows
// what launched in the last 30 days, minus anything "Gifted by TOCA" is
// already showing (a new gift set belongs there), so no product appears
// twice. It's hidden when nothing is left.
const GIFTS_MIN = 3;
const HOME_GRID_MAX = 8;
let featuredSeq = 0;
async function initFeaturedProducts() {
  const seq = ++featuredSeq;
  // Both load at once; extra new arrivals make up for the ones left out.
  const newest = fetchProducts({ newArrivals: 'true', sort: 'newest', limit: HOME_GRID_MAX * 2 });
  const gifted = await loadGiftedSection(seq).catch((err) => {
    console.warn('[home] Gifted by TOCA failed to load', err);
    return [];
  });
  await loadNewArrivals(seq, newest, gifted);
}

// Returns the products it shows ([] when it shows none).
async function loadGiftedSection(seq) {
  const section = document.getElementById('featured');
  const grid = document.getElementById('featured-products');
  if (!grid) return [];
  grid.classList.add('is-loading');

  // Gifts first. While fewer than GIFTS_MIN are live, show the Favourites:
  // only products with a reason to be there (TOCA Pick, Bestseller, Popular),
  // each badged with that reason. If nothing qualifies, fall back to whatever
  // gifts exist, and hide the section only when there's nothing at all.
  const gifts = await fetchProducts({ gifts: 'true', sort: 'gifts', limit: HOME_GRID_MAX });
  let products = gifts;
  let giftMode = gifts.length >= GIFTS_MIN;
  if (!giftMode) {
    const favourites = await fetchProducts({ sort: 'favourites', qualified: 'true', limit: HOME_GRID_MAX });
    if (favourites.length) {
      products = favourites.map((p) => (p.favouriteReason ? { ...p, cardBadge: p.favouriteReason } : p));
    } else {
      giftMode = true;
    }
  }
  if (seq !== featuredSeq) return [];
  if (!products.length) {
    if (section) section.hidden = true;
    return [];
  }
  products = await enrichWithPromotions(products);
  if (seq !== featuredSeq) return [];

  // Heading, intro and button each come in a gifts and a favourites version.
  document.querySelectorAll('#featured [data-featured-mode]').forEach((el) => {
    el.hidden = el.dataset.featuredMode !== (giftMode ? 'gifts' : 'favourites');
  });
  if (section) section.hidden = false;
  renderProducts('featured-products', products);
  grid.classList.remove('is-loading');
  return products;
}

async function loadNewArrivals(seq, newest, gifted) {
  const section = document.getElementById('new-arrivals');
  if (!section) return;
  // "Gifted by TOCA" switched off in Site Content shows nothing to repeat.
  const site = window.TOCA_CONTENT ? await window.TOCA_CONTENT : {};
  const shown = new Set(site.show_gifts === 'false' ? [] : gifted.map((p) => p.id));
  let products = (await newest).filter((p) => !shown.has(p.id)).slice(0, HOME_GRID_MAX);
  if (seq !== featuredSeq) return;
  if (!products.length) { section.hidden = true; return; }
  products = await enrichWithPromotions(products);
  if (seq !== featuredSeq) return;
  section.hidden = false; // before rendering, so the cards' scroll-reveal sees them
  renderProducts('new-arrival-products', products);
}

// Scroll reveal: .reveal elements start hidden (css/style.css) and fade up as
// they scroll into view. initScrollReveal() watches every .reveal on the page;
// a page calls it once its content is drawn (renderProducts, the product page),
// so placeholders never fade in ahead of the data. .reveal content added to
// the page later (the footer, the favourites list) is watched as soon as it
// appears, so it can't stay invisible because its code didn't call this.
// Calling it again is harmless.
let revealWatch = null;

function initScrollReveal() {
  if (!revealWatch) revealWatch = startScrollReveal();
  document.querySelectorAll('.reveal').forEach(revealWatch);
}

function startScrollReveal() {
  if (!('IntersectionObserver' in window)) return (el) => el.classList.add('visible');

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1, rootMargin: '0px 0px -50px 0px' });

  const watch = (el) => { if (!el.classList.contains('visible')) observer.observe(el); };
  new MutationObserver((records) => records.forEach(record => record.addedNodes.forEach(node => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.classList.contains('reveal')) watch(node);
    node.querySelectorAll('.reveal').forEach(watch);
  }))).observe(document.documentElement, { childList: true, subtree: true });
  return watch;
}

revealWatch = startScrollReveal();

// Drives the hero-nav gradient fade on pages with [data-hero-nav] + a .hero:
// the navbar starts fully transparent (over the hero) and interpolates to the
// solid ivory surface as the user scrolls through the first ~200px. Sets
// `--hero-fade` (0 → 1) per rAF frame; CSS does the actual interpolation
// (background opacity, blur, text color). Also keeps the semantic .scrolled
// class in sync so the final-state box-shadow + bumped opacity rules fire.
// No-ops on pages without a .hero or without the [data-hero-nav] opt-in, so
// it's safe to call from every page's DOMContentLoaded.
function initHeaderScrollState() {
  const header = document.querySelector('.header[data-hero-nav]');
  const hero = document.querySelector('.hero');
  if (!header || !hero) return;

  // How many pixels of scroll to reach a fully solid navbar. Tuned short
  // enough that the solid surface is reached well before any hero title
  // would scroll into the nav zone, so text never visibly bleeds through.
  const FADE_DISTANCE = 200;

  let ticking = false;
  const update = () => {
    const y = window.scrollY || window.pageYOffset || 0;
    const t = Math.max(0, Math.min(1, y / FADE_DISTANCE));
    header.style.setProperty('--hero-fade', t.toFixed(3));
    header.classList.toggle('scrolled', t >= 1);
    ticking = false;
  };

  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });

  update();
}

async function handleCurrencyChange(e) {
  const newCurrency = e.target.value;
  currentCurrency = newCurrency;
  localStorage.setItem('toca_currency', newCurrency);
  
  // Reload shop if present
  if (document.getElementById('shop-products')) {
    initShopFilters();
  } else {
    // Reload other globals
    PRODUCTS = await fetchProducts();
    initFeaturedProducts();
    if (document.querySelector('.product-detail')) window.location.reload(); // Refresh detail page values
  }
  
  updateCartPrices();
}

async function updateCartPrices() {
  updateCartUI();
}

// --- Cart Synchronization & Validation ---
async function validateCartBeforeCheckout() {
  if (cart.length === 0) return false;
  
  const checkoutBtn = document.querySelector('a[href="checkout.html"]');
  if (checkoutBtn) {
    checkoutBtn.textContent = 'Validating...';
    checkoutBtn.style.pointerEvents = 'none';
    checkoutBtn.style.opacity = '0.7';
  }

  try {
    const items = cart.map(i => ({ variantId: i.variantId, quantity: i.qty }));
    const res = await fetch('/api/cart/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, currency: currentCurrency })
    });
    
    if (!res.ok) throw new Error('Validation failed');
    const data = await res.json();
    
    if (!data.valid) {
      // Sync cart with latest valid data
      cart = cart.map(item => {
        const result = data.results.find(r => r.variantId === item.variantId);
        if (!result) return null; // Remove if no longer exists
        if (!result.valid) {
          showToast(`Note: ${item.name} stock has changed.`);
          item.qty = result.availableQuantity;
        }
        item.price = result.price; // Update to latest price
        return item.qty > 0 ? item : null;
      }).filter(Boolean);
      
      saveCart();
      showToast('Cart updated with latest stock & prices.');
      return false;
    }
    
    return true;
  } catch (err) {
    console.error('[Cart Validation] Error:', err);
    showToast('Could not validate cart. Please try again.');
    return false;
  } finally {
    if (checkoutBtn) {
      checkoutBtn.textContent = 'Checkout';
      checkoutBtn.style.pointerEvents = 'auto';
      checkoutBtn.style.opacity = '1';
    }
  }
}

// --- Initialization ---
document.addEventListener('DOMContentLoaded', async () => {
  const currencySelect = document.getElementById('js-currency-select');
  if (currencySelect) {
    currencySelect.value = currentCurrency;
    currencySelect.addEventListener('change', handleCurrencyChange);
  }

  initHeaderScrollState();

  // Initial load
  if (document.getElementById('shop-products')) {
    initShopFilters();
  } else {
    PRODUCTS = await enrichWithPromotions(await fetchProducts());
    hydrateCategoryPriceHints(PRODUCTS);
    initFeaturedProducts();
  }
  
  updateCartUI();
  loadWishlistState();
  initPromoCode();

  // Checkout Validation Interceptor
  document.querySelectorAll('a[href="checkout.html"]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const isValid = await validateCartBeforeCheckout();
      if (isValid) window.location.href = 'checkout.html';
    });
  });

  // Common UI Inits
  document.querySelectorAll('.js-open-cart').forEach(el => el.addEventListener('click', (e) => { e.preventDefault(); openCartPanel(); }));
  document.querySelector('.cart-panel__close')?.addEventListener('click', closeCartPanel);
  document.querySelector('.cart-overlay')?.addEventListener('click', closeCartPanel);
  // Mobile menu: hamburger toggles; in-panel close button and link clicks close;
  // Escape closes. Body gets .no-scroll while open so the storefront behind
  // doesn't scroll on touch.
  document.addEventListener('click', (e) => {
    if (e.target.closest('.hamburger')) { toggleMobileMenu(); return; }
    if (e.target.closest('.mobile-menu__close')) { toggleMobileMenu(false); return; }
    if (e.target.closest('.mobile-menu a')) { toggleMobileMenu(false); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.querySelector('.mobile-menu.open')) toggleMobileMenu(false);
  });

  hideLoader();
});

// Global Event Listeners
window.addEventListener('cartUpdated', (e) => {
  console.log('[Cart] State synchronization triggered');
  // Sync local variable with event data or storage
  if (e.detail && e.detail.cart) {
    cart = e.detail.cart;
  } else {
    cart = getSanitizedCart();
  }
  updateCartUI();
});

// Expose for sale.html and other pages that render product grids
window.renderProducts = renderProducts;
window.formatPrice = formatPrice;
window.enrichWithPromotions = enrichWithPromotions;

function hideLoader() { document.querySelector('.page-loader')?.classList.add('hidden'); }
function openCartPanel() { document.querySelector('.cart-panel')?.classList.add('open'); document.querySelector('.cart-overlay')?.classList.add('open'); }
function closeCartPanel() { document.querySelector('.cart-panel')?.classList.remove('open'); document.querySelector('.cart-overlay')?.classList.remove('open'); }
function toggleMobileMenu(force) {
  const menu = document.querySelector('.mobile-menu');
  const ham = document.querySelector('.hamburger');
  if (!menu) return;
  const open = typeof force === 'boolean' ? force : !menu.classList.contains('open');
  menu.classList.toggle('open', open);
  menu.setAttribute('aria-hidden', open ? 'false' : 'true');
  if (ham) {
    ham.classList.toggle('active', open);
    ham.setAttribute('aria-expanded', open ? 'true' : 'false');
    ham.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  document.body.classList.toggle('no-scroll', open);
}
// --- Elite Messaging System ---
const EliteMessaging = {
  container: null,
  icons: {
    success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>`,
    error: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
    warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`
  },

  init() {
    if (!this.container) {
      this.container = document.createElement('div');
      this.container.className = 'toast-container';
      document.body.appendChild(this.container);
    }

    window.addEventListener('toca_message', (e) => {
      const { type, title, message } = e.detail;
      this.show(type, title, message);
    });
  },

  show(type = 'success', title = 'Notification', message = '', duration = 5000) {
    if (!this.container) this.init();

    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    
    toast.innerHTML = `
      <div class="toast__icon">${this.icons[type] || this.icons.info}</div>
      <div class="toast__content">
        <div class="toast__title">${title}</div>
        <div class="toast__message">${message}</div>
      </div>
      <button class="toast__close" aria-label="Dismiss">${this.icons.close}</button>
    `;

    this.container.appendChild(toast);
    
    // Force reflow for animation
    void toast.offsetWidth;
    toast.classList.add('show');

    const removeToast = () => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 500);
    };

    const timer = setTimeout(removeToast, duration);

    toast.querySelector('.toast__close').onclick = () => {
      clearTimeout(timer);
      removeToast();
    };
  }
};

// Initialize Elite Messaging
EliteMessaging.init();

function showToast(message, type = 'success') {
  const titles = {
    'success': 'Action Successful',
    'error': 'Interruption',
    'warning': 'Note',
    'info': 'Information'
  };
  EliteMessaging.show(type, titles[type], message);
}
