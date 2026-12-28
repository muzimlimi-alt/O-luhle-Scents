// Scent Journal — inject published articles into the journal grid, then build
// the type filter.
//
// The two evergreen cards (the Guide and the Discover quiz) are static in
// journal.html. Published editorial articles are prepended before them, newest
// and featured first (the API already orders them). If the fetch fails or there
// are no articles, the page is unchanged.
//
// Type filter: one button per type that has at least one card on the page,
// in the admin's Article types order (GET /api/journal/topics). It only
// appears when there are two or more types. ?type=<slug> in the address
// selects a type, so a filtered view can be shared.
(function () {
  var grid = document.querySelector('.journal-grid');
  if (!grid) return;

  var filterWrap = document.querySelector('.journal-filter');
  var filterList = filterWrap && filterWrap.querySelector('.journal-filter__list');
  var statusEl = document.querySelector('[data-journal-status]');

  var articlesReq = fetch('/api/journal')
    .then(function (r) { return r.ok ? r.json() : []; })
    .catch(function () { return []; });
  var topicsReq = fetch('/api/journal/topics')
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) { return d && Array.isArray(d.topics) ? d.topics : []; })
    .catch(function () { return []; });

  Promise.all([articlesReq, topicsReq]).then(function (results) {
    var list = results[0];
    if (Array.isArray(list) && list.length) {
      var frag = document.createDocumentFragment();
      list.forEach(function (a) { frag.appendChild(buildCard(a)); });
      grid.insertBefore(frag, grid.firstChild);
    }
    buildFilter(results[1]);
  });

  // "Wear & Care" -> "wear-and-care", for ?type= in the address bar.
  function slug(text) {
    return String(text || '').toLowerCase().replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  function buildFilter(order) {
    if (!filterWrap || !filterList) return;
    var cards = Array.prototype.slice.call(grid.querySelectorAll('.journal-card'));
    var counts = {};
    cards.forEach(function (c) {
      var t = c.getAttribute('data-topic');
      if (t) counts[t] = (counts[t] || 0) + 1;
    });
    var present = Object.keys(counts);
    if (present.length < 2) return; // nothing to choose between

    var ordered = order.filter(function (t) { return counts[t]; });
    present.filter(function (t) { return ordered.indexOf(t) === -1; }).sort()
      .forEach(function (t) { ordered.push(t); });

    var buttons = [];
    function addButton(label, topic, count) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'journal-filter__chip';
      b.setAttribute('aria-pressed', 'false');
      b.dataset.topic = topic;
      b.appendChild(document.createTextNode(label));
      var n = document.createElement('span');
      n.className = 'journal-filter__count';
      n.textContent = count;
      n.setAttribute('aria-hidden', 'true');
      b.appendChild(n);
      b.setAttribute('aria-label', label + ', ' + count + (count === 1 ? ' story' : ' stories'));
      b.addEventListener('click', function () { apply(topic, true); });
      filterList.appendChild(b);
      buttons.push(b);
    }
    addButton('All', '', cards.length);
    ordered.forEach(function (t) { addButton(t, t, counts[t]); });
    filterWrap.hidden = false;

    function apply(topic, fromClick) {
      var shown = 0;
      cards.forEach(function (c) {
        var match = !topic || c.getAttribute('data-topic') === topic;
        c.hidden = !match;
        if (match) shown++;
      });
      buttons.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.topic === topic)); });

      var url = new URL(window.location.href);
      if (topic) url.searchParams.set('type', slug(topic)); else url.searchParams.delete('type');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);

      if (fromClick && statusEl) {
        statusEl.textContent = topic
          ? 'Showing ' + shown + (shown === 1 ? ' story' : ' stories') + ' in ' + topic + '.'
          : 'Showing all ' + shown + ' stories.';
      }
    }

    var wanted = new URLSearchParams(window.location.search).get('type');
    var initial = '';
    if (wanted) {
      ordered.forEach(function (t) { if (slug(t) === wanted) initial = t; });
    }
    apply(initial, false);
  }

  function buildCard(a) {
    var href = 'journal-article.html?slug=' + encodeURIComponent(a.slug);

    var card = document.createElement('article');
    card.className = 'journal-card';
    if (a.tag) card.setAttribute('data-topic', a.tag);

    var imageLink = document.createElement('a');
    imageLink.className = 'journal-card__image';
    imageLink.href = href;
    // The title link below is the accessible link; this one is a mouse target.
    imageLink.tabIndex = -1;
    imageLink.setAttribute('aria-hidden', 'true');
    // TOCA placeholder always sits underneath, so a missing or broken cover
    // photo shows the brand mark instead of an empty box.
    imageLink.appendChild(buildMark());
    if (a.coverImage) {
      var img = document.createElement('img');
      img.src = '/images/journal/' + a.coverImage;
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('error', function () { img.remove(); });
      imageLink.appendChild(img);
    }
    card.appendChild(imageLink);

    var body = document.createElement('div');
    body.className = 'journal-card__body';

    if (a.tag || a.readMinutes) {
      var tag = document.createElement('span');
      tag.className = 'journal-card__tag';
      var bits = [];
      if (a.tag) bits.push(a.tag);
      if (a.readMinutes) bits.push(a.readMinutes + ' min read');
      tag.textContent = bits.join(' · ');
      body.appendChild(tag);
    }

    var h2 = document.createElement('h2');
    h2.className = 'journal-card__title';
    var titleLink = document.createElement('a');
    titleLink.href = href;
    titleLink.textContent = a.title || 'Untitled';
    h2.appendChild(titleLink);
    body.appendChild(h2);

    if (a.excerpt) {
      var p = document.createElement('p');
      p.className = 'journal-card__excerpt';
      p.textContent = a.excerpt;
      body.appendChild(p);
    }

    var readLink = document.createElement('a');
    readLink.className = 'journal-card__link';
    readLink.href = href;
    readLink.textContent = 'Read the Story →';
    body.appendChild(readLink);

    card.appendChild(body);
    return card;
  }

  function buildMark() {
    var mark = document.createElement('span');
    mark.className = 'journal-card__mark';
    var word = document.createElement('span');
    word.className = 'journal-card__mark-word';
    word.textContent = 'TOCA';
    var rule = document.createElement('span');
    rule.className = 'journal-card__mark-rule';
    var label = document.createElement('span');
    label.className = 'journal-card__mark-label';
    label.textContent = 'The Journal';
    mark.appendChild(word);
    mark.appendChild(rule);
    mark.appendChild(label);
    return mark;
  }
})();
