/* Gallery filter for the static clone.
 *
 * The real shop asks its server for matching products on every filter click,
 * and loads pages 2, 3 ... from the server as you scroll. The clone has no
 * server, so this script:
 *   - puts every product from the gallery's saved pages on one page,
 *   - takes over the filter form and shows/hides cards using the results saved
 *     by tools/crawl-filters.pl in /_filters/<gallery>.json.
 * Within one group (e.g. Medium) any ticked value matches; across groups all must.
 */
(function () {
  'use strict';
  // same version tag as this script (?v=... added by the publish script), so the data refreshes with it
  var ver = ((document.currentScript && document.currentScript.src) || '').split('?')[1] || '';

  var form = Array.prototype.find.call(document.forms, function (f) {
    return /\/products$/.test(f.getAttribute('action') || '') && f.querySelector('.filter-checkbox');
  });
  if (!form) return;

  var key = new URL(form.action).pathname.replace(/^\/|\/products$/g, '');
  var grid = document.querySelector('#category_0') ||
             (document.querySelector('.product-container[data-product-id]') || {}).parentElement;
  if (!grid) return;

  var data = null;
  var countEl = form.querySelector('.filter-count');
  var empty = document.createElement('p');
  empty.className = 'jcf-empty';
  empty.hidden = true;
  empty.textContent = 'No products match these filters. Try changing the filter settings.';
  grid.parentNode.insertBefore(empty, grid.nextSibling);

  function cardsIn(root) {
    return Array.prototype.slice.call(root.querySelectorAll('.product-container[data-product-id]'));
  }

  // Bring the cards from the saved pages 2, 3 ... onto this page, in order.
  function loadAllPages() {
    var pag = document.querySelector('.infinite-pagination');
    var seen = {}, urls = [];
    if (pag) {
      Array.prototype.forEach.call(pag.querySelectorAll('a[href]'), function (a) {
        var u = a.getAttribute('href');
        if (!seen[u] && /\/products-\d+\/?$/.test(u)) { seen[u] = 1; urls.push(u); }
      });
      urls.sort(function (a, b) { return +a.match(/(\d+)\/?$/)[1] - +b.match(/(\d+)\/?$/)[1]; });
      pag.parentNode.removeChild(pag);           // also stops the shop's scroll-to-load
    }
    var have = {};
    cardsIn(grid).forEach(function (c) { have[c.getAttribute('data-product-id')] = 1; });
    return urls.reduce(function (p, u) {
      return p.then(function () {
        return fetch(u).then(function (r) { return r.ok ? r.text() : ''; }).then(function (html) {
          if (!html) return;
          var doc = new DOMParser().parseFromString(html, 'text/html');
          cardsIn(doc).forEach(function (c) {
            var id = c.getAttribute('data-product-id');
            if (have[id]) return;
            have[id] = 1;
            grid.appendChild(document.importNode(c, true));
          });
        }).catch(function () {});
      });
    }, Promise.resolve()).then(function () {
      // the shop's React buttons (favourite etc.) on the added cards
      try { window.ReactRailsUJS && window.ReactRailsUJS.mountComponents(grid); } catch (e) {}
    });
  }

  function selected() {
    var groups = {};
    Array.prototype.forEach.call(form.querySelectorAll('.filter-checkbox:checked'), function (i) {
      if (!i.value) return;
      (groups[i.name] = groups[i.name] || []).push(i.value);
    });
    return groups;
  }

  function apply() {
    var groups = selected(), names = Object.keys(groups), n = 0, shown = 0;
    names.forEach(function (k) { n += groups[k].length; });
    if (countEl) countEl.textContent = n;
    Array.prototype.forEach.call(form.querySelectorAll('.filter-label'), function (l) {
      var i = l.querySelector('.filter-checkbox');
      l.classList.toggle('jcf-on', !!(i && i.checked));
    });
    cardsIn(grid).forEach(function (c) {
      var id = String(c.getAttribute('data-product-id'));
      var ok = names.every(function (name) {
        var byValue = (data && data.filters[name]) || {};
        return groups[name].some(function (v) { return (byValue[v] || []).map(String).indexOf(id) !== -1; });
      });
      c.style.display = ok ? '' : 'none';
      if (ok) shown++;
    });
    empty.hidden = shown > 0;
  }

  // Take the form over before any of the shop's own handlers (which call its
  // server): listen on window in the capture phase, which runs first of all.
  function inForm(e) { return e.target && e.target.closest && e.target.closest('form') === form; }
  function stop(e) { e.stopImmediatePropagation(); e.stopPropagation(); }
  window.addEventListener('submit', function (e) {
    if (e.target !== form) return;
    e.preventDefault(); stop(e); apply();
  }, true);
  window.addEventListener('change', function (e) {
    if (!inForm(e) || !e.target.classList.contains('filter-checkbox')) return;
    stop(e); apply();
  }, true);
  window.addEventListener('click', function (e) {
    if (!inForm(e) || !e.target.closest('.filter-btn-clear')) return;
    e.preventDefault(); stop(e);
    Array.prototype.forEach.call(form.querySelectorAll('.filter-checkbox'), function (i) { i.checked = false; });
    apply();
  }, true);

  Promise.all([
    fetch('/_filters/' + key + '.json' + (ver ? '?' + ver : '')).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
    loadAllPages()
  ]).then(function (res) {
    data = res[0];
    if (!data) form.setAttribute('data-jcf', 'no-data');
    apply();
  });
})();
