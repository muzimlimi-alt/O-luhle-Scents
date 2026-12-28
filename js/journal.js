// Scent Journal — inject published articles into the journal grid.
//
// The two evergreen cards (the Guide and the Discover quiz) are static in
// journal.html. Published editorial articles are prepended before them, newest
// and featured first (the API already orders them). If the fetch fails or there
// are no articles, the page is unchanged.
(function () {
  var grid = document.querySelector('.journal-grid');
  if (!grid) return;

  fetch('/api/journal')
    .then(function (r) { return r.ok ? r.json() : []; })
    .then(function (list) {
      if (!Array.isArray(list) || !list.length) return;
      var frag = document.createDocumentFragment();
      list.forEach(function (a) { frag.appendChild(buildCard(a)); });
      grid.insertBefore(frag, grid.firstChild);
    })
    .catch(function () {});

  function buildCard(a) {
    var href = 'journal-article.html?slug=' + encodeURIComponent(a.slug);

    var card = document.createElement('article');
    card.className = 'journal-card';

    var imageLink = document.createElement('a');
    imageLink.className = 'journal-card__image';
    imageLink.href = href;
    if (a.coverImage) {
      imageLink.classList.add('journal-card__image--photo');
      var img = document.createElement('img');
      img.src = '/images/journal/' + a.coverImage;
      img.alt = a.title || '';
      img.loading = 'lazy';
      imageLink.appendChild(img);
    } else {
      imageLink.setAttribute('aria-hidden', 'true');
      imageLink.textContent = '📖'; // book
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
})();
