/* Live shop: the website reads paintings, prices and sales from the database on every
 * page load, so what Jan changes in /admin shows up as soon as a page is opened or refreshed.
 *
 *  - Gallery pages: each card gets its title, price ("From $…" for prints, "Sold"), size and,
 *    if Jan uploaded a new one, its photo. Deleted or hidden paintings disappear. New paintings
 *    are added to the Original Paintings / Fine Art Prints galleries.
 *  - Product pages: title, description, photo, price, sale price, Sold. Prints get a
 *    Medium -> Size -> Price picker in place of the old Art Storefronts builder.
 *  - New paintings (no copied page) open at /painting/?p=<web address>.
 *  - The wall view (ar-view.js) waits for this and uses the database sizes and photo.
 * If the database can't be reached, the page is left exactly as it was copied.
 */
(function () {
  'use strict';
  var cfg = window.JCA_CONFIG || {};
  var shop = window.JCAShop = { wall: null };
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || /^\/admin\//.test(location.pathname)) {
    shop.ready = Promise.resolve(null);
    return;
  }

  var CONTACT_URL = '/contact/';
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  function get(path) {
    return fetch(cfg.SUPABASE_URL + '/rest/v1/' + path, { headers: { apikey: cfg.SUPABASE_ANON_KEY } })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function money(n) {
    return '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function inches(n) { return String(+Number(n).toFixed(2)); }
  // Art sizes are written height x width (e.g. 15" x 30" for a wide landscape), like the old site.
  function hw(o, unit) { return unit === '"' ? inches(o.height_in) + '" x ' + inches(o.width_in) + '"' : inches(o.height_in) + ' × ' + inches(o.width_in) + ' in'; }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function isNewPhoto(url) { return url && !/^\/_ext\//.test(url); }   // Jan uploaded it in /admin
  function pageUrl(p) { return p.legacy_path || '/painting/?p=' + encodeURIComponent(p.slug); }

  // ---------- prices and sales ----------
  var sales = [];
  function salesFor(p) {
    return sales.filter(function (s) {
      return s.applies_to === 'all' || s.applies_to === p.kind || (s.applies_to === 'painting' && s.painting_id === p.id);
    });
  }
  // {now, was, sale}: the lowest price any running sale gives, and what it was before.
  function priced(p, base) {
    base = Number(base);
    var best = { now: base, was: null, sale: null };
    salesFor(p).forEach(function (s) {
      var v = Number(s.value);
      var n = s.kind === 'percent' ? base * (1 - v / 100) : base - v;
      n = Math.max(0, Math.round(n * 100) / 100);
      if (n < best.now) best = { now: n, was: base, sale: s };
    });
    return best;
  }
  function priceNode(pr, prefix) {
    var wrap = el('span', 'jca-price');
    if (pr.was != null) {
      wrap.appendChild(el('s', 'jca-was', money(pr.was)));
      wrap.appendChild(document.createTextNode(' '));
    }
    wrap.appendChild(el('span', pr.was != null ? 'jca-now jca-on-sale' : 'jca-now', (prefix || '') + money(pr.now)));
    if (pr.sale) wrap.appendChild(el('span', 'jca-sale-tag', pr.sale.name));
    return wrap;
  }
  function variants(p) { return (p.print_variants || []).slice().sort(function (a, b) { return a.sort_order - b.sort_order; }); }
  function cheapest(p) {
    if (p.kind === 'original') return p.price != null ? priced(p, p.price) : null;
    var vs = variants(p);
    if (!vs.length) return null;
    return vs.map(function (v) { return priced(p, v.price); }).sort(function (a, b) { return a.now - b.now; })[0];
  }

  // ---------- gallery cards ----------
  var byLegacy = {}, bySlug = {}, paintings = [];
  function fillCard(card, p) {
    $$('a.product-photo-link, a.product-name-link', card).forEach(function (a) { a.href = pageUrl(p); });
    var name = $('.product-name-link', card); if (name) name.textContent = p.title;
    var img = $('.photo-inner-container img', card);
    if (img) {
      img.alt = img.title = p.title + ' | Jan Christiansen Art';
      if (isNewPhoto(p.image_url) || !img.getAttribute('src')) { img.src = p.image_url; img.setAttribute('data-src', p.image_url); }
    }
    $$('.pre-price-text', card).forEach(function (n) { n.style.display = 'none'; });
    var priceEl = $('.cheapest-price', card);
    if (priceEl) {
      priceEl.textContent = '';
      var c = cheapest(p);
      if (p.status === 'sold') priceEl.appendChild(el('span', 'jca-sold', 'Sold'));
      else if (!c) priceEl.textContent = p.kind === 'print' ? 'Prices coming soon' : 'Price on request';
      else priceEl.appendChild(priceNode(c, p.kind === 'print' && variants(p).length > 1 ? 'From ' : ''));
    }
    var size = $('.product-size', card);
    if (size) size.textContent = p.kind === 'original' && p.width_in ? hw(p, '"') : '';
    card.setAttribute('data-jca', p.id);
  }
  function handleCard(card) {
    if (card.hasAttribute('data-jca') || card.hasAttribute('data-jca-new')) return;
    var p = byLegacy[card.getAttribute('data-product-id')];
    if (!p) { card.remove(); return; }          // deleted or hidden in the admin
    fillCard(card, p);
  }
  function galleries() {
    var cards = $$('.product-container[data-product-id]');
    if (!cards.length) return;
    var template = cards[0].cloneNode(true);
    cards.forEach(handleCard);
    // cards that the gallery filter (filters.js) adds later
    var grids = [];
    cards.forEach(function (c) { if (c.parentElement && grids.indexOf(c.parentElement) < 0) grids.push(c.parentElement); });
    grids.forEach(function (g) {
      new MutationObserver(function (list) {
        list.forEach(function (m) {
          Array.prototype.forEach.call(m.addedNodes, function (n) {
            if (n.nodeType === 1 && n.matches('.product-container[data-product-id]')) handleCard(n);
          });
        });
      }).observe(g, { childList: true });
    });
    // new paintings (added in the admin) go first in their gallery
    var kind = /^\/original-paintings\/$/.test(location.pathname) ? 'original'
             : /^\/fine-art-prints\/$/.test(location.pathname) ? 'print' : null;
    if (!kind || !grids[0]) return;
    paintings.filter(function (p) { return p.kind === kind && !p.legacy_id; }).reverse().forEach(function (p) {
      var card = template.cloneNode(true);
      card.setAttribute('data-product-id', 'new-' + p.id);
      card.setAttribute('data-jca-new', '');
      $$('[data-react-class]', card).forEach(function (n) { n.remove(); });    // favourites button needs the old shop
      var img = $('.photo-inner-container img', card);
      if (img) { img.removeAttribute('id'); img.src = p.image_url || ''; img.setAttribute('data-src', p.image_url || ''); }
      fillCard(card, p);
      grids[0].insertBefore(card, grids[0].firstChild);
    });
  }

  // ---------- product page ----------
  function currentPainting() {
    if (/^\/painting\/?$/.test(location.pathname)) {
      var slug = new URLSearchParams(location.search).get('p');
      return { page: 'template', p: slug ? bySlug[slug] : null };
    }
    var path = location.pathname.replace(/\/?$/, '/');
    if (!/\/(original_art_products|art_print_products)\//.test(path)) return null;
    for (var i = 0; i < paintings.length; i++) if (paintings[i].legacy_path === path) return { page: 'copied', p: paintings[i] };
    return { page: 'copied', p: null };
  }

  function productPage(found) {
    var p = found.p;
    var printForm = $$('form.build-product-form-js.art-print-product').filter(function (f) { return !f.hidden; })[0];
    var origForm = $$('form.build-product-form-js.original-art-product').filter(function (f) { return !f.hidden && f.offsetParent; })[0]
                || $$('form.build-product-form-js.original-art-product').filter(function (f) { return !f.hidden; })[0];
    var form = (p && p.kind === 'print' && printForm) || origForm || printForm;
    if (!form) return;
    // Art Storefronts' cart and checkout don't work here: replace them with our own button below.
    $$('#item_buttons, .item-buttons, .instant-checkout-btn-form, .afterpay-clearpay-message').forEach(function (n) { n.style.display = 'none'; });
    if (printForm) { var tabs = $('#product_builder_tabs', printForm); if (tabs) tabs.style.display = 'none'; }

    var box = el('div', 'jca-buy');
    var anchor = $('.product-summary', form) || $('.item-price-container', form) || form.firstChild;
    anchor.parentNode.insertBefore(box, anchor);
    $$('.item-price-container, .product-summary .total', form).forEach(function (n) { n.style.display = 'none'; });

    if (!p) {
      box.appendChild(el('p', 'jca-unavailable', 'This piece is no longer available.'));
      box.appendChild(contactButton('Ask about similar work'));
      return;
    }

    document.title = p.title + ' | Jan Christiansen Art';
    $$('.product-name h1, ' + (printForm ? '.art-print-product-info h1, ' : '') + '#content_area h1:not(.trust-bar__title)')
      .forEach(function (h) { if (!h.closest('.trust-bar')) h.textContent = p.title; });
    $$('.breadcrumbs li:last-child, .breadcrumbs .current').forEach(function (n) { n.textContent = p.title; });
    $$('.product-short-description').forEach(function (d) {
      d.textContent = '';
      (p.description || '').split(/\n{2,}/).forEach(function (para) {
        var pe = el('p'); para.split('\n').forEach(function (line, i) { if (i) pe.appendChild(el('br')); pe.appendChild(document.createTextNode(line)); });
        d.appendChild(pe);
      });
    });
    if (isNewPhoto(p.image_url) || found.page === 'template') {
      $$('a.fancybox-button, .image-enlarge-container-link-js').forEach(function (a) { a.href = p.image_url || ''; });
      $$('a.fancybox-button img, .image-enlarge-container-link-js img, .product-preview-js img').forEach(function (i) {
        i.src = p.image_url || ''; i.removeAttribute('srcset'); i.alt = p.title;
      });
    }
    var sizeEl = $('.product-size', form);
    if (sizeEl) {
      sizeEl.style.display = p.kind === 'original' && p.width_in ? '' : 'none';
      if (p.width_in) { sizeEl.textContent = ''; var sp = el('p'); sp.appendChild(el('span', 'my-label', 'Size: ')); sp.appendChild(document.createTextNode(hw(p))); sizeEl.appendChild(sp); }
    }

    if (p.kind === 'original') originalBox(box, p);
    else printBox(box, p);
  }

  function contactButton(label) {
    var a = el('a', 'jca-contact btn_theme', label);
    a.href = CONTACT_URL;
    return a;
  }

  function originalBox(box, p) {
    shop.wall = p.width_in ? { sizes: [{ a: +p.width_in, b: +p.height_in, label: hw(p), original: true }] } : null;
    if (p.status === 'sold') {
      box.appendChild(el('p', 'jca-sold-big', 'Sold'));
      box.appendChild(el('p', 'jca-note', 'This original has found a home. Prints may be available, or ask Jan about a commission.'));
      box.appendChild(contactButton('Ask about a commission'));
      return;
    }
    if (p.price == null) { box.appendChild(el('p', 'jca-note', 'Price on request.')); box.appendChild(contactButton('Ask Jan about this painting')); return; }
    var pr = el('p', 'jca-price-line'); pr.appendChild(priceNode(priced(p, p.price))); box.appendChild(pr);
    box.appendChild(contactButton('Ask Jan about buying this'));
    box.appendChild(el('p', 'jca-note', 'Online checkout is coming soon.'));
  }

  function printBox(box, p) {
    var vs = variants(p);
    var seen = {};
    shop.wall = { sizes: vs.filter(function (v) { var k = v.width_in + 'x' + v.height_in; if (seen[k]) return false; return (seen[k] = true); })
      .map(function (v) { return { a: +v.width_in, b: +v.height_in, label: hw(v), original: false }; }) };
    if (!vs.length || p.status !== 'available') {
      box.appendChild(el('p', 'jca-note', p.status === 'available' ? 'Sizes and prices for this print are coming soon.' : 'This print isn\'t available right now.'));
      box.appendChild(contactButton('Ask Jan about this print'));
      return;
    }
    var mediums = [];
    vs.forEach(function (v) { if (mediums.indexOf(v.medium) < 0) mediums.push(v.medium); });
    var mLabel = el('label', 'jca-field'); mLabel.appendChild(el('span', null, 'Medium'));
    var mSel = el('select'); mLabel.appendChild(mSel);
    mediums.forEach(function (m) { var o = el('option', null, m); o.value = m; mSel.appendChild(o); });
    var sLabel = el('label', 'jca-field'); sLabel.appendChild(el('span', null, 'Size'));
    var sSel = el('select'); sLabel.appendChild(sSel);
    var priceLine = el('p', 'jca-price-line');
    function fillSizes() {
      sSel.textContent = '';
      vs.filter(function (v) { return v.medium === mSel.value; }).forEach(function (v) {
        var o = el('option', null, hw(v) + ' — ' + money(priced(p, v.price).now));
        o.value = vs.indexOf(v);
        sSel.appendChild(o);
      });
      showPrice();
    }
    function showPrice() {
      var v = vs[+sSel.value];
      priceLine.textContent = '';
      if (v) priceLine.appendChild(priceNode(priced(p, v.price)));
    }
    mSel.addEventListener('change', fillSizes);
    sSel.addEventListener('change', showPrice);
    if (mediums.length > 1) box.appendChild(mLabel);
    else box.appendChild(el('p', 'jca-medium-only', mediums[0]));
    box.appendChild(sLabel);
    box.appendChild(priceLine);
    box.appendChild(contactButton('Ask Jan about ordering this print'));
    box.appendChild(el('p', 'jca-note', 'Online checkout is coming soon.'));
    fillSizes();
  }

  // ---------- go ----------
  var fields = 'id,slug,kind,title,description,image_url,width_in,height_in,price,status,sort_order,legacy_id,legacy_path,' +
               'print_variants(medium,width_in,height_in,price,sort_order)';
  var loaded = Promise.all([
    get('paintings?select=' + fields + '&order=sort_order.asc'),
    get('discounts?select=id,name,kind,value,applies_to,painting_id&code=is.null').catch(function () { return []; }),
  ]);
  var domReady = new Promise(function (r) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', r); else r();
  });
  shop.ready = Promise.all([loaded, domReady]).then(function (res) {
    paintings = res[0][0].filter(function (p) { return p.status !== 'hidden'; });
    sales = res[0][1];
    paintings.forEach(function (p) { if (p.legacy_id) byLegacy[p.legacy_id] = p; bySlug[p.slug] = p; });
    document.documentElement.classList.add('jca-live');
    galleries();
    var found = currentPainting();
    if (found) productPage(found);
    return shop;
  }).catch(function (e) {
    if (window.console) console.warn('Live shop data unavailable, showing the saved copy:', e.message);
    return null;
  });
})();
