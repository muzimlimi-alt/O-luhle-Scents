import { getProduct, validateCart } from './api.js';

const FAMILY_TYPE = { PERFUME: 'Extrait de Parfum', CANDLE: 'Scented Candle', BATH_SALT: 'Bath Salts', HOME_FRAGRANCE: 'Home Fragrance', GIFT_SET: 'Gift Set', ACCESSORY: 'Accessory' };

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function productImage(product) {
    if (product.primaryImage) return `images/products/${product.primaryImage}`;
    return typeof getPlaceholderImage === 'function' ? getPlaceholderImage(product.name, product.family) : '';
}

// Rows depend on the product family: perfumes show concentration/longevity,
// candles and bath salts show their attribute values instead.
function renderSpecs(product, typeLabel) {
    const container = document.getElementById('product-specs');
    if (!container) return;
    const present = (v) => v != null && String(v).trim() !== '' && v !== 'N/A';
    const rows = [['Type', typeLabel]];
    if (product.family === 'PERFUME' || !product.family) {
        if (present(product.oilConcentration)) rows.push(['Concentration', `${product.oilConcentration} oil`]);
        if (present(product.longevity)) rows.push(['Longevity', product.longevity]);
    }
    if (present(product.scentFamily)) rows.push(['Scent family', product.scentFamily]);
    if (present(product.characteristic)) rows.push(['Character', product.characteristic]);
    [...(product.attributeValues || [])]
        .sort((a, b) => (a.definition?.displayOrder ?? 0) - (b.definition?.displayOrder ?? 0))
        .forEach((a) => {
            if (!a.definition || !present(a.value)) return;
            const unit = a.definition.unit ? ` ${a.definition.unit}` : '';
            rows.push([a.definition.label, `${a.value}${unit}`]);
        });
    if (present(product.ingredients)) rows.push(['Ingredients', product.ingredients]);
    if (present(product.usageInstructions)) rows.push(['How to use', product.usageInstructions]);
    if (present(product.careInstructions)) rows.push(['Care', product.careInstructions]);
    if (present(product.safetyWarnings)) rows.push(['Safety', product.safetyWarnings]);

    container.innerHTML = rows.map(([label, value]) => `
        <div style="color: var(--color-gold); font-weight: 500; text-transform: uppercase; letter-spacing: 0.05em; font-size: 0.7rem; padding-top: 2px;">${esc(label)}</div>
        <div>${esc(value)}</div>`).join('');
}

document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const productId = params.get('id');
    const currency = localStorage.getItem('toca_currency') || 'ZAR';

    if (!productId) {
        window.location.href = 'shop.html';
        return;
    }

    const elements = {
        name: document.querySelector('.product-info__name'),
        brand: document.querySelector('.product-info__brand'),
        price: document.querySelector('.product-info__price'),
        desc: document.querySelector('.product-info__desc'),
        image: document.querySelector('.product-gallery__main img'),
        breadcrumb: document.querySelector('.product-breadcrumb-name'),
        sizeContainer: document.querySelector('.size-options'),
        qtyInput: document.querySelector('.qty-input'),
        addBtn: document.querySelector('.btn-add-cart'),
        relatedGrid: document.getElementById('related-products'),
        noteTop: document.querySelector('#note-top p'),
        noteHeart: document.querySelector('#note-heart p'),
        noteBase: document.querySelector('#note-base p'),
        scentPyramid: document.querySelector('.scent-pyramid')
    };

    let selectedVariant = null;
    let productData = null;
    let productPromo = null;

    try {
        productData = await getProduct(productId);
        // Fetch promotion info for this product
        try {
            const promoRes = await fetch(`/api/promotions/product/${productId}`);
            if (promoRes.ok) productPromo = await promoRes.json();
        } catch (_) { /* promotions table may not exist yet */ }
        renderProduct(productData);
        renderRelated(productData.related);
        renderPairings(productId, currency);
        loadReviews(productId);
        loadJournal(productId);
        initPdpWishlist(productId);

        // === New features ===
        // Track recently viewed
        if (typeof window.trackRecentlyViewed === 'function') {
            window.trackRecentlyViewed(productData);
        }
        // Share buttons
        if (typeof window.initShareProduct === 'function') {
            window.initShareProduct(productData);
        }
        // Visual scent notes upgrade
        if (typeof window.renderScentVisual === 'function') {
            window.renderScentVisual(productData);
        }
        // Discovery set banner & bundle contents (for GIFT_SET products)
        if (typeof window.renderDiscoveryBanner === 'function') {
            window.renderDiscoveryBanner(productData);
        }
        if (typeof window.renderBundleContents === 'function') {
            window.renderBundleContents(productData.id);
        }

        // Trigger reveal animations for the newly rendered content
        if (typeof window.initScrollReveal === 'function') {
            window.initScrollReveal();
        }
    } catch (err) {
        console.error('Failed to load product:', err);
        elements.desc.textContent = 'Error loading product details. Please try again later.';
    }

    function renderProduct(product) {
        injectSEO(product);
        elements.name.textContent = product.name;
        const typeLabel = product.type || FAMILY_TYPE[product.family] || 'Extrait de Parfum';
        elements.brand.textContent = product.brand ? `${product.brand} · ${typeLabel}` : typeLabel;
        elements.desc.textContent = product.description;
        elements.breadcrumb.textContent = product.name;
        elements.image.src = productImage(product);
        elements.image.alt = product.name;

        // Insert product badge if it exists
        const badgeContainer = document.getElementById('detail-badge-container');
        if (badgeContainer) {
            badgeContainer.innerHTML = product.cardBadge 
                ? `<div style="position: absolute; top: 16px; left: 16px; background: #ffffff; color: #000000; font-size: 0.70rem; font-weight: 700; padding: 6px 12px; text-transform: uppercase; letter-spacing: 1px; z-index: 10; border-radius: 2px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);">${product.cardBadge}</div>` 
                : '';
        }

        renderSpecs(product, typeLabel);

        // Render Scent Pyramid (Safe JSON Parsing)
        const parseNotes = (notesData) => {
            if (!notesData) return '—';
            try {
                const parsed = JSON.parse(notesData);
                return Array.isArray(parsed) && parsed.length > 0 ? parsed.join(', ') : '—';
            } catch (e) {
                return notesData || '—';
            }
        };

        const hasNotes = product.topNotes || product.heartNotes || product.baseNotes;
        if (elements.scentPyramid) {
            if (hasNotes) {
                elements.scentPyramid.style.display = 'block';
                if (elements.noteTop) elements.noteTop.textContent = parseNotes(product.topNotes);
                if (elements.noteHeart) elements.noteHeart.textContent = parseNotes(product.heartNotes);
                if (elements.noteBase) elements.noteBase.textContent = parseNotes(product.baseNotes);
            } else {
                elements.scentPyramid.style.display = 'none';
            }
        }

        // Render variants
        elements.sizeContainer.innerHTML = '';
        product.variants.forEach((v, idx) => {
            const btn = document.createElement('button');
            btn.className = `size-option ${idx === 0 ? 'active' : ''}`;
            btn.textContent = v.volume && v.uom ? `${v.volume}${v.uom}` : v.size;
            btn.dataset.variantId = v.id;
            
            const stock = v.inventory?.quantity || 0;
            if (stock <= 0) {
                btn.classList.add('disabled');
                btn.disabled = true;
                btn.title = 'Out of Stock';
            }

            btn.onclick = () => selectVariant(v, btn);
            elements.sizeContainer.appendChild(btn);

            if (idx === 0) selectVariant(v, btn);
        });
    }

    function setMetaTag(attr, key, value) {
        let el = document.querySelector(`meta[${attr}="${key}"]`);
        if (!el) {
            el = document.createElement('meta');
            el.setAttribute(attr, key);
            document.head.appendChild(el);
        }
        el.setAttribute('content', value);
    }

    function setLinkTag(rel, href) {
        let el = document.querySelector(`link[rel="${rel}"]`);
        if (!el) {
            el = document.createElement('link');
            el.setAttribute('rel', rel);
            document.head.appendChild(el);
        }
        el.setAttribute('href', href);
    }

    // Overwrites the static fallback <head> tags with this product's real
    // data — search engines and social link-preview bots that execute JS
    // (Googlebot, most others) see the per-product title/description/image;
    // the static markup already in the HTML covers bots that don't.
    function injectSEO(product) {
        // When the server already rendered this product's metadata and
        // JSON-LD (authoritative prices, stock and promotions — see
        // server/src/seo/pages.js), leave it alone. This client-side path
        // only remains as a fallback for a plain static copy of the page.
        if (document.querySelector('script[type="application/ld+json"][data-ssr]')) return;
        const title = `${product.name} | TOCA`;
        const canonicalUrl = `https://www.toca.co.za/product-detail.html?id=${product.id}`;
        const description = (product.description || `${product.name} — premium extrait de parfum from TOCA.`).slice(0, 300);
        const image = `https://www.toca.co.za/images/products/${product.primaryImage || 'placeholder.jpg'}`;

        document.title = title;
        setMetaTag('name', 'description', description);
        setLinkTag('canonical', canonicalUrl);

        setMetaTag('property', 'og:type', 'product');
        setMetaTag('property', 'og:title', title);
        setMetaTag('property', 'og:description', description);
        setMetaTag('property', 'og:url', canonicalUrl);
        setMetaTag('property', 'og:image', image);

        setMetaTag('name', 'twitter:title', title);
        setMetaTag('name', 'twitter:description', description);
        setMetaTag('name', 'twitter:image', image);

        const prices = (product.variants || []).map(v => Number(v.price)).filter(n => !isNaN(n));
        const inStock = (product.variants || []).some(v => (v.inventory?.quantity || 0) > 0);
        const currency = product.variants?.[0]?.currency || 'ZAR';

        const jsonLd = {
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: product.name,
            description: description,
            image: image,
            sku: String(product.id),
            brand: { '@type': 'Brand', name: product.brand || "TOCA" },
        };
        if (prices.length) {
            jsonLd.offers = {
                '@type': 'AggregateOffer',
                priceCurrency: currency,
                lowPrice: Math.min(...prices).toFixed(2),
                highPrice: Math.max(...prices).toFixed(2),
                offerCount: prices.length,
                availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
                url: canonicalUrl
            };
        }

        let script = document.getElementById('product-jsonld');
        if (!script) {
            script = document.createElement('script');
            script.type = 'application/ld+json';
            script.id = 'product-jsonld';
            document.head.appendChild(script);
        }
        script.textContent = JSON.stringify(jsonLd);
    }

    function selectVariant(variant, btn) {
        selectedVariant = variant;
        document.querySelectorAll('.size-option').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        const originalPrice = parseFloat(variant.price);
        const symbol = variant.currency === 'ZAR' ? 'R' : variant.currency + ' ';
        const fmtPrice = (n) => `${symbol}${Number(n).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

        // Check if promotion applies to this variant
        let promoApplied = false;
        if (productPromo && productPromo.effectivePrice != null && productPromo.effectivePrice < originalPrice) {
            const pct = Math.round(((originalPrice - productPromo.effectivePrice) / originalPrice) * 100);
            elements.price.innerHTML = `<span class="product-info__price--original">${fmtPrice(originalPrice)}</span> ${fmtPrice(productPromo.effectivePrice)} <span class="product-info__sale-badge">${pct}% OFF</span>`;
            promoApplied = true;
        } else {
            elements.price.textContent = `${variant.currency} ${originalPrice.toLocaleString()}`;
        }

        // Show/hide promotion label
        const promoLabel = document.getElementById('pdp-promo-label');
        if (promoLabel) {
            if (promoApplied && productPromo.promotionName) {
                promoLabel.textContent = productPromo.publicLabel || productPromo.promotionName;
                promoLabel.hidden = false;
            } else {
                promoLabel.hidden = true;
            }
        }
        
        const stock = variant.inventory?.quantity || 0;
        if (stock <= 0) {
            elements.addBtn.disabled = true;
            elements.addBtn.textContent = 'Out of Stock';
            // Show back-in-stock alert form
            if (typeof window.showNotifyMe === 'function') {
                window.showNotifyMe(productData.id, variant.id);
            }
        } else {
            elements.addBtn.disabled = false;
            elements.addBtn.textContent = 'Add to Cart';
            // Hide notify-me if previously shown
            if (typeof window.hideNotifyMe === 'function') {
                window.hideNotifyMe();
            }
        }
    }

    // Quantity logic
    document.querySelector('.qty-up').onclick = () => {
        const stock = selectedVariant?.inventory?.quantity || 0;
        let val = parseInt(elements.qtyInput.value);
        if (val < stock) elements.qtyInput.value = val + 1;
    };

    document.querySelector('.qty-down').onclick = () => {
        let val = parseInt(elements.qtyInput.value);
        if (val > 1) elements.qtyInput.value = val - 1;
    };

    // Add to Cart
    elements.addBtn.onclick = async () => {
        if (!selectedVariant) return;

        const originalText = elements.addBtn.textContent;
        elements.addBtn.disabled = true;
        elements.addBtn.textContent = 'Validating Stock...';

        try {
            // Live validation check just-in-time
            const validation = await validateCart([{ 
                variantId: selectedVariant.id, 
                quantity: parseInt(elements.qtyInput.value) 
            }]);

            if (!validation.valid) {
                const result = validation.results[0];
                if (result.availableQuantity <= 0) {
                    showToast('Apologies, this item just sold out.', 'error');
                    selectedVariant.inventory.quantity = 0;
                    selectVariant(selectedVariant, document.querySelector(`.size-option[data-variant-id="${selectedVariant.id}"]`));
                } else {
                    showToast(`Only ${result.availableQuantity} units remain. Adjusting your selection.`, 'warning');
                    elements.qtyInput.value = result.availableQuantity;
                }
                // Reset button if validation fails
                elements.addBtn.textContent = originalText;
                elements.addBtn.disabled = false;
                return;
            }

            const qty = parseInt(elements.qtyInput.value);
            const cart = JSON.parse(localStorage.getItem('toca_cart') || '[]');
            const existing = cart.find(item => item.variantId === selectedVariant.id);

            if (existing) {
                existing.qty = (Number(existing.qty) || 0) + qty;
            } else {
                cart.push({
                    id: productData.id,
                    variantId: selectedVariant.id,
                    name: productData.name,
                    size: selectedVariant.size,
                    price: Number(selectedVariant.price) || 0,
                    qty: qty,
                    image: productData.primaryImage ? `products/${productData.primaryImage}` : '',
                    currency: localStorage.getItem('toca_currency') || 'ZAR'
                });
            }

            localStorage.setItem('toca_cart', JSON.stringify(cart));
            window.dispatchEvent(new CustomEvent('cartUpdated', { detail: { cart } }));
            
            // Visual feedback
            showToast(`${productData.name} added to cart.`, 'success');
            elements.addBtn.textContent = 'Added!';
            elements.addBtn.classList.add('btn--success');
            setTimeout(() => {
                elements.addBtn.textContent = originalText;
                elements.addBtn.classList.remove('btn--success');
                elements.addBtn.disabled = false;
            }, 2000);

        } catch (err) {
            console.error('Add to cart failed:', err);
            showToast('An error occurred while validating stock. Please try again.', 'error');
            elements.addBtn.textContent = originalText;
            elements.addBtn.disabled = false;
        }
    };

    // "Complete the Scent Experience": curated and same-scent-family products
    // from other categories. Cards come from app.js's renderProducts, so they
    // show sizes, sold-out state and add to the same cart.
    async function renderPairings(id, cur) {
        const section = document.getElementById('scent-experience');
        if (!section || typeof window.renderProducts !== 'function') return;
        try {
            const res = await fetch(`/api/products/${encodeURIComponent(id)}/pairings?currency=${encodeURIComponent(cur)}`);
            if (!res.ok) return;
            const { products = [] } = await res.json();
            if (!products.length) return;
            window.renderProducts('pairing-products', products);
            section.hidden = false;
        } catch (err) {
            console.warn('[product] pairings unavailable', err);
        }
    }

    function renderRelated(related) {
        if (!related || related.length === 0) return;
        elements.relatedGrid.innerHTML = related.map(p => `
            <div class="col-6 col-md-4">
              <div class="product-card reveal">
                <a href="product-detail.html?id=${p.id}" class="product-card__image">
                    <img src="${productImage(p)}" alt="${p.name}" loading="lazy" decoding="async">
                </a>
                <div class="product-card__info">
                    <h3 class="product-card__name"><a href="product-detail.html?id=${p.id}">${p.name}</a></h3>
                    <p class="product-card__price">${p.currency} ${parseFloat(p.price).toLocaleString()}</p>
                </div>
              </div>
            </div>
        `).join('');
    }

    // From the Journal: published articles that feature this product (the
    // editor picks them in the admin). Up to three, newest first. The section
    // stays hidden when there are none or the request fails.
    async function loadJournal(pid) {
        const section = document.getElementById('pdp-journal');
        const grid = section && section.querySelector('.pdp-journal__grid');
        if (!grid) return;
        try {
            const res = await fetch(`/api/journal?product=${encodeURIComponent(pid)}&limit=3`);
            if (!res.ok) return;
            const articles = await res.json();
            if (!Array.isArray(articles) || !articles.length) return;

            grid.innerHTML = '';
            articles.forEach((a) => {
                const href = 'journal-article.html?slug=' + encodeURIComponent(a.slug);
                const card = document.createElement('a');
                card.className = 'pdp-journal__card';
                card.href = href;

                const media = document.createElement('span');
                media.className = 'pdp-journal__media';
                const mark = document.createElement('span');
                mark.className = 'pdp-journal__mark';
                mark.textContent = 'TOCA';
                media.appendChild(mark);
                if (a.coverImage) {
                    const img = document.createElement('img');
                    img.src = '/images/journal/' + encodeURIComponent(a.coverImage);
                    img.alt = '';
                    img.loading = 'lazy';
                    img.addEventListener('error', () => img.remove());
                    media.appendChild(img);
                }
                card.appendChild(media);

                const body = document.createElement('span');
                body.className = 'pdp-journal__body';
                const meta = [a.tag, a.readMinutes ? a.readMinutes + ' min read' : null].filter(Boolean).join(' · ');
                if (meta) {
                    const tag = document.createElement('span');
                    tag.className = 'pdp-journal__tag';
                    tag.textContent = meta;
                    body.appendChild(tag);
                }
                const title = document.createElement('span');
                title.className = 'pdp-journal__title';
                title.textContent = a.title || '';
                body.appendChild(title);
                if (a.excerpt) {
                    const ex = document.createElement('span');
                    ex.className = 'pdp-journal__excerpt';
                    ex.textContent = a.excerpt;
                    body.appendChild(ex);
                }
                const more = document.createElement('span');
                more.className = 'pdp-journal__more';
                more.textContent = 'Read the story →';
                more.setAttribute('aria-hidden', 'true');
                body.appendChild(more);
                card.appendChild(body);

                grid.appendChild(card);
            });
            section.hidden = false;
        } catch (err) {
            console.warn('[product] journal unavailable', err);
        }
    }

    function stars(rating, max) {
        max = max || 5;
        var html = '';
        for (var i = 1; i <= max; i++) {
            html += i <= Math.round(rating)
                ? '<span style="color:var(--color-gold);">&#9733;</span>'
                : '<span style="color:var(--color-border);">&#9733;</span>';
        }
        return html;
    }

    async function loadReviews(pid) {
        var section = document.getElementById('reviews-section');
        if (!section) return;
        try {
            var [summaryRes, listRes] = await Promise.all([
                fetch('/api/reviews/product/' + pid + '/summary'),
                fetch('/api/reviews/product/' + pid),
            ]);
            var summary = await summaryRes.json();
            var reviews = await listRes.json();

            if (summary.count === 0) {
                section.querySelector('.reviews-empty').style.display = 'block';
                section.querySelector('.reviews-summary').style.display = 'none';
                section.querySelector('.reviews-list').innerHTML = '';
                section.hidden = false;
                initReviewForm(pid);
                return;
            }

            section.querySelector('.reviews-empty').style.display = 'none';
            var sumEl = section.querySelector('.reviews-summary');
            sumEl.style.display = 'flex';
            sumEl.querySelector('.reviews-summary__avg').textContent = summary.average;
            sumEl.querySelector('.reviews-summary__stars').innerHTML = stars(summary.average);
            sumEl.querySelector('.reviews-summary__count').textContent = summary.count + ' review' + (summary.count !== 1 ? 's' : '');

            var barWrap = sumEl.querySelector('.reviews-summary__bars');
            barWrap.innerHTML = '';
            for (var r = 5; r >= 1; r--) {
                var pct = summary.count ? Math.round((summary.distribution[r] / summary.count) * 100) : 0;
                barWrap.innerHTML += '<div class="reviews-bar"><span class="reviews-bar__label">' + r + '</span>' +
                    '<div class="reviews-bar__track"><div class="reviews-bar__fill" style="width:' + pct + '%"></div></div>' +
                    '<span class="reviews-bar__count">' + summary.distribution[r] + '</span></div>';
            }

            var listEl = section.querySelector('.reviews-list');
            listEl.innerHTML = reviews.map(function (rev) {
                var name = (rev.customer && rev.customer.name) || 'Anonymous';
                var date = new Date(rev.createdAt).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });
                return '<div class="review-card">' +
                    '<div class="review-card__header">' +
                        '<span class="review-card__stars">' + stars(rev.rating) + '</span>' +
                        '<span class="review-card__date">' + date + '</span>' +
                    '</div>' +
                    (rev.title ? '<h4 class="review-card__title">' + rev.title + '</h4>' : '') +
                    (rev.body ? '<p class="review-card__body">' + rev.body + '</p>' : '') +
                    '<p class="review-card__author">' + name + '</p>' +
                '</div>';
            }).join('');

            section.hidden = false;

            // Review form logic
            initReviewForm(pid);
        } catch (err) {
            console.warn('[product] reviews unavailable', err);
        }
    }

    async function initReviewForm(productId) {
        var formSection = document.getElementById('review-form-section');
        var signinPrompt = document.getElementById('review-signin-prompt');
        if (!formSection || !signinPrompt) return;

        var token = localStorage.getItem('toca_token');
        function showSigninPrompt() {
            var link = signinPrompt.querySelector('a');
            if (link) {
                link.href = 'account-login.html?redirect=' +
                    encodeURIComponent(location.pathname + location.search + '#reviews-section');
            }
            signinPrompt.style.display = 'block';
            formSection.style.display = 'none';
        }
        if (!token) { showSigninPrompt(); return; }

        try {
            // Delivered purchases of this product the customer hasn't reviewed yet.
            var eligibleRes = await fetch('/api/reviews/reviewable?productId=' + encodeURIComponent(productId), {
                headers: { 'Authorization': 'Bearer ' + token }
            });
            if (eligibleRes.status === 401) { showSigninPrompt(); return; }
            if (!eligibleRes.ok) return;
            var unreviewedItems = await eligibleRes.json();

            if (!unreviewedItems.length) {
                // Not bought, not delivered yet, or already reviewed
                signinPrompt.style.display = 'none';
                formSection.style.display = 'none';
                return;
            }

            // Show the review form
            signinPrompt.style.display = 'none';
            formSection.style.display = 'block';

            // Star rating interaction
            var starContainer = document.getElementById('review-star-select');
            var ratingInput = document.getElementById('review-rating');
            var selectedRating = 0;

            function highlightStars(n) {
                var spans = starContainer.querySelectorAll('[data-star]');
                for (var s = 0; s < spans.length; s++) {
                    spans[s].style.color = (s + 1) <= n ? 'var(--color-gold)' : 'var(--color-border)';
                }
            }

            starContainer.addEventListener('mouseover', function(e) {
                var star = e.target.closest('[data-star]');
                if (star) highlightStars(parseInt(star.dataset.star));
            });
            starContainer.addEventListener('mouseout', function() {
                highlightStars(selectedRating);
            });
            starContainer.addEventListener('click', function(e) {
                var star = e.target.closest('[data-star]');
                if (star) {
                    selectedRating = parseInt(star.dataset.star);
                    ratingInput.value = selectedRating;
                    highlightStars(selectedRating);
                    star.setAttribute('aria-checked', 'true');
                }
            });
            starContainer.addEventListener('keydown', function(e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    var star = e.target.closest('[data-star]');
                    if (star) {
                        selectedRating = parseInt(star.dataset.star);
                        ratingInput.value = selectedRating;
                        highlightStars(selectedRating);
                    }
                }
            });

            // Form submission
            var form = document.getElementById('review-form');
            var submitBtn = document.getElementById('review-submit-btn');
            var errorEl = document.getElementById('review-error');
            var successEl = document.getElementById('review-success');

            form.addEventListener('submit', async function(e) {
                e.preventDefault();
                errorEl.style.display = 'none';

                var rating = parseInt(ratingInput.value);
                if (!rating || rating < 1 || rating > 5) {
                    errorEl.textContent = 'Please select a star rating.';
                    errorEl.style.display = 'block';
                    return;
                }

                var shareBox = document.getElementById('review-share-testimonial');
                var share = !!(shareBox && shareBox.checked);
                if (share && document.getElementById('review-body').value.trim().length < 10) {
                    errorEl.textContent = 'Write a few words in your review to share it as a testimonial.';
                    errorEl.style.display = 'block';
                    return;
                }

                submitBtn.disabled = true;
                submitBtn.textContent = 'Submitting…';

                try {
                    var payload = {
                        shareAsTestimonial: share,
                        productId: productId,
                        orderItemId: unreviewedItems[0].orderItemId,
                        rating: rating,
                        title: document.getElementById('review-title').value.trim() || null,
                        body: document.getElementById('review-body').value.trim() || null,
                    };

                    var res = await fetch('/api/reviews', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': 'Bearer ' + token,
                        },
                        body: JSON.stringify(payload),
                    });

                    if (!res.ok) {
                        var err = await res.json();
                        throw new Error(err.error || 'Failed to submit review');
                    }

                    // Success
                    submitBtn.style.display = 'none';
                    if (share) {
                        successEl.textContent = 'Thank you! Your review and testimonial will appear once approved.';
                        shareBox.disabled = true;
                    }
                    successEl.style.display = 'block';
                    document.getElementById('review-title').disabled = true;
                    document.getElementById('review-body').disabled = true;
                    starContainer.style.pointerEvents = 'none';
                } catch (err) {
                    errorEl.textContent = err.message;
                    errorEl.style.display = 'block';
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Submit Review';
                }
            });

        } catch (err) {
            console.warn('[product] review form init failed', err);
        }
    }

    function initPdpWishlist(pid) {
        const btn = document.querySelector('.js-pdp-wishlist');
        if (!btn) return;
        btn.dataset.productId = pid;
        const saved = typeof _wishlistProductIds !== 'undefined' && _wishlistProductIds.has(pid);
        btn.classList.toggle('product-card__wishlist--saved', saved);
        const svg = btn.querySelector('svg');
        if (svg) svg.setAttribute('fill', saved ? 'currentColor' : 'none');
        btn.addEventListener('click', async () => {
            if (typeof toggleWishlist !== 'function') {
                if (typeof showToast === 'function') showToast('Favourites unavailable — please reload the page');
                return;
            }
            // Attach the currently selected variant — the backend's uniqueness
            // constraint is (wishlistId, productId, variantId), so each size
            // can be saved on its own. Without a chosen variant we still save
            // the product (variantId null) so the heart still works in the
            // period between page load and first variant click.
            const variantId = selectedVariant?.id || null;
            await toggleWishlist(pid, btn, { variantId });
        });
    }
});
