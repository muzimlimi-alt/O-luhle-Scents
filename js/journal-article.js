// Scent Journal — article detail renderer.
//
// The server (seo/pages.js) already fills the title, byline, cover and body
// into the initial HTML for published articles, so crawlers and no-JS visitors
// get the full story. This script hydrates the same elements client-side (and
// handles the not-found / error states), so the page also works if it was
// served without the SEO pass.
(function () {
  var params = new URLSearchParams(window.location.search);
  var key = (params.get('slug') || params.get('id') || '').trim();

  var bodyEl = document.querySelector('[data-article="body"]');
  var tagEl = document.querySelector('[data-article="tag"]');
  var titleEl = document.querySelector('[data-article="title"]');
  var bylineEl = document.querySelector('[data-article="byline"]');
  var coverEl = document.querySelector('[data-article="cover"]');
  if (!bodyEl) return;

  if (!key) { showMessage('No article was specified.'); return; }

  fetch('/api/journal/' + encodeURIComponent(key))
    .then(function (r) {
      if (r.status === 404 || r.status === 410) return null;
      if (!r.ok) throw new Error('load failed');
      return r.json();
    })
    .then(function (a) {
      if (!a) { showMessage('This story may have been moved or unpublished.', 'Story not found'); return; }
      render(a);
    })
    .catch(function () {
      // The server may already have rendered the content. Only surface an error
      // if the body is still empty.
      var hasContent = bodyEl.textContent.trim() || bodyEl.querySelector('*');
      if (!hasContent) showMessage('We could not load this story. Please try again.', 'Something went wrong');
    });

  function byline(a) {
    var parts = [];
    if (a.authorName) parts.push('By ' + a.authorName);
    if (a.publishedAt) parts.push(new Date(a.publishedAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' }));
    if (a.readMinutes) parts.push(a.readMinutes + ' min read');
    return parts.join(' · '); // middle dot
  }

  function render(a) {
    var heading = a.metaTitle || a.title || '';
    document.title = /\|\s*TOCA\s*$/.test(heading) ? heading : heading + ' | TOCA';
    if (titleEl) titleEl.textContent = a.title || '';
    if (tagEl) tagEl.textContent = a.tag || '';
    if (bylineEl) bylineEl.textContent = byline(a);
    if (coverEl) {
      coverEl.innerHTML = '';
      if (a.coverImage) {
        var img = document.createElement('img');
        img.src = '/images/journal/' + a.coverImage;
        img.alt = a.title || '';
        coverEl.appendChild(img);
      }
    }
    // bodyHtml is sanitized server-side before storage.
    bodyEl.innerHTML = a.bodyHtml || '<p>This story is coming soon.</p>';
    renderProducts(a.featuredProducts);
  }

  var FAMILY_LABELS = {
    PERFUME: 'Perfume', CANDLE: 'Candle', BATH_SALT: 'Bath Salts',
    GIFT_SET: 'Gift Set', HOME_FRAGRANCE: 'Home Fragrance', ACCESSORY: 'Accessory',
  };

  // "Featured in this story": the products the editor chose, in their order.
  // The API only returns live products to visitors.
  function renderProducts(products) {
    var section = document.querySelector('[data-article="products"]');
    var list = section && section.querySelector('.article-products__grid');
    if (!list) return;
    list.innerHTML = '';
    if (!Array.isArray(products) || !products.length) { section.hidden = true; return; }

    products.forEach(function (p) {
      var li = document.createElement('li');
      var link = document.createElement('a');
      link.className = 'article-product';
      link.href = 'product-detail.html?id=' + encodeURIComponent(p.id);

      var frame = document.createElement('span');
      frame.className = 'article-product__img';
      var src = p.primaryImage
        ? 'images/products/' + encodeURIComponent(p.primaryImage)
        : (typeof getPlaceholderImage === 'function' ? getPlaceholderImage(p.name, p.family) : '');
      if (src) {
        var img = document.createElement('img');
        img.src = src;
        img.alt = '';
        img.loading = 'lazy';
        frame.appendChild(img);
      }
      link.appendChild(frame);

      if (FAMILY_LABELS[p.family]) {
        var fam = document.createElement('span');
        fam.className = 'article-product__family';
        fam.textContent = FAMILY_LABELS[p.family];
        link.appendChild(fam);
      }
      var name = document.createElement('span');
      name.className = 'article-product__name';
      name.textContent = p.name || '';
      link.appendChild(name);

      li.appendChild(link);
      list.appendChild(li);
    });
    section.hidden = false;
  }

  function showMessage(message, heading) {
    document.title = (heading || 'Not found') + ' | TOCA';
    if (tagEl) tagEl.textContent = '';
    if (titleEl) titleEl.textContent = heading || 'Story not found';
    if (bylineEl) bylineEl.textContent = '';
    if (coverEl) coverEl.innerHTML = '';
    renderProducts(null);
    bodyEl.innerHTML = '<div class="article-state"><p>' + message +
      '</p><p><a href="journal.html">Browse The Scent Journal &rarr;</a></p></div>';
  }
})();
