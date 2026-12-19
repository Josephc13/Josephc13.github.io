/* Admin page: sign in, list paintings, add/edit/delete them, set print sizes and prices. */
(function () {
  'use strict';
  var store = window.JCAStore;
  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  var paintings = [];
  var filterKind = 'all';
  var editing = null;        // painting being edited ({} for new)
  var dirty = false;
  var busy = false;

  // ---------- helpers ----------
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] === true) n.setAttribute(k, '');
      else if (attrs[k] != null && attrs[k] !== false) n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function money(n) { return '$' + Number(n).toFixed(2).replace(/\.00$/, ''); }
  function inches(n) { return String(+Number(n).toFixed(2)); }
  function slugify(s) {
    return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);
  }
  function num(v) { if (v === '' || v == null) return null; var n = Number(v); return isFinite(n) ? n : NaN; }
  var toastTimer;
  function toast(msg, bad) {
    var t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, bad ? 6000 : 3000);
  }
  function showError(id, msg) { var e = $(id); e.textContent = msg || ''; e.hidden = !msg; }
  var section = 'paintings';
  function show(view) {
    ['login', 'password', 'denied'].forEach(function (v) { $('#view-' + v).hidden = v !== view; });
    var inside = view === 'list';
    $('#sections').hidden = !inside;
    $('#view-list').hidden = !(inside && section === 'paintings');
    $('#view-discounts').hidden = !(inside && section === 'discounts');
    $('#loading').hidden = !!view;
  }
  function imgSrc(url) { return url || ''; }
  function pathFor(kind) {
    return kind === 'original'
      ? '/warehouse-originals-limited-editions-standard-products/original_art_products/'
      : '/warehouse-open-edition-prints/art_print_products/';
  }

  // ---------- sign in ----------
  async function start() {
    if (store.demo) $('#demo-banner').hidden = false;
    // Links in invite / password-reset emails land here with type=invite|recovery in the URL.
    var needsPassword = /type=(invite|recovery)/.test(location.hash + location.search);
    store.onAuthChange(function (event) {
      if (event === 'PASSWORD_RECOVERY') show('password');
      if (event === 'SIGNED_OUT') { $('#who').hidden = true; show('login'); }
    });
    try {
      var user = await store.currentUser();
      if (!user) return show('login');
      if (needsPassword) return show('password');
      await enter(user);
    } catch (e) {
      show('login');
      showError('#login-error', 'Could not reach the database: ' + e.message);
    }
  }

  async function enter(user) {
    $('#who-email').textContent = user.email || '';
    $('#who').hidden = false;
    if (!(await store.isAdmin())) return show('denied');
    show('list');
    await reload();
  }

  $('#login-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var f = ev.target, btn = $('button[type=submit]', f);
    showError('#login-error', '');
    if (!f.email.value.trim() || !f.password.value) return showError('#login-error', 'Enter your email and password.');
    btn.disabled = true;
    try { await enter(await store.signIn(f.email.value.trim(), f.password.value)); f.password.value = ''; }
    catch (e) { showError('#login-error', e.message); }
    finally { btn.disabled = false; }
  });

  $('#forgot').addEventListener('click', async function () {
    var email = $('#login-form').email.value.trim();
    if (!email) return showError('#login-error', 'Type your email above first, then click "Forgot your password?" again.');
    try { await store.sendPasswordReset(email); showError('#login-error', ''); toast('If that email has an account, a reset link is on its way.'); }
    catch (e) { showError('#login-error', e.message); }
  });

  $('#password-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var f = ev.target;
    if (f.password.value.length < 8) return showError('#password-error', 'Use at least 8 characters.');
    if (f.password.value !== f.again.value) return showError('#password-error', "The two passwords don't match.");
    try {
      await store.setPassword(f.password.value);
      history.replaceState(null, '', location.pathname);
      toast('Password saved.');
      await enter(await store.currentUser());
    } catch (e) { showError('#password-error', e.message); }
  });

  $('#sign-out').addEventListener('click', async function () { await store.signOut(); $('#who').hidden = true; show('login'); });
  if (store.resetDemo) $('#demo-reset').addEventListener('click', function () {
    if (confirm('Throw away all demo changes and start again?')) { store.resetDemo(); reload(); }
  });

  // ---------- list ----------
  async function reload() {
    try { paintings = await store.listPaintings(); renderList(); }
    catch (e) { $('#list').replaceChildren(el('p', { class: 'empty', text: 'Could not load paintings: ' + e.message })); }
  }

  function priceSummary(p) {
    if (p.kind === 'original') return p.price != null ? { text: money(p.price) } : { text: 'No price', missing: true };
    var v = (p.print_variants || []).filter(function (x) { return x.active; });
    if (!v.length) return { text: 'No sizes or prices yet', missing: true };
    var prices = v.map(function (x) { return Number(x.price); });
    var lo = Math.min.apply(null, prices), hi = Math.max.apply(null, prices);
    return { text: v.length + (v.length === 1 ? ' size, ' : ' sizes, ') + (lo === hi ? money(lo) : money(lo) + '–' + money(hi)) };
  }

  function renderList() {
    var q = $('#search').value.trim().toLowerCase();
    var shown = paintings.filter(function (p) {
      return (filterKind === 'all' || p.kind === filterKind) && (!q || p.title.toLowerCase().indexOf(q) >= 0);
    });
    var needPrices = paintings.filter(function (p) { return priceSummary(p).missing; }).length;
    $('#summary').textContent = paintings.length + ' paintings' +
      (needPrices ? ' · ' + needPrices + ' still need prices' : '') +
      (shown.length !== paintings.length ? ' · showing ' + shown.length : '');
    var list = $('#list');
    if (!shown.length) {
      list.replaceChildren(el('p', { class: 'empty', text: paintings.length ? 'Nothing matches.' : 'No paintings yet. Click "+ Add a painting".' }));
      return;
    }
    list.replaceChildren.apply(list, shown.map(function (p) {
      var s = priceSummary(p);
      var sub = (p.kind === 'original' ? 'Original' : 'Print') +
        (p.kind === 'original' && p.width_in ? ' · ' + inches(p.height_in) + ' × ' + inches(p.width_in) + ' in (h × w)' : '');
      return el('button', { type: 'button', class: 'item', onclick: function () { openEditor(p); } }, [
        p.image_url ? el('img', { src: imgSrc(p.image_url), alt: '', loading: 'lazy' }) : el('span', { class: 'noimg' }),
        el('span', {}, [el('span', { class: 't', text: p.title }), el('br'), el('span', { class: 'sub', text: sub })]),
        el('span', { class: 'price' + (s.missing ? ' missing' : ''), text: s.text }),
        el('span', { class: 'badge ' + p.status, text: { available: 'For sale', sold: 'Sold', hidden: 'Hidden' }[p.status] }),
      ]);
    }));
  }

  $$('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () {
      filterKind = b.dataset.kind;
      $$('.tabs button').forEach(function (x) { x.setAttribute('aria-selected', String(x === b)); });
      renderList();
    });
  });
  $('#search').addEventListener('input', renderList);
  $('#new-painting').addEventListener('click', function () {
    openEditor({ kind: filterKind === 'print' ? 'print' : 'original', status: 'available', title: '', slug: '', description: '' });
  });

  // ---------- editor ----------
  var dlg = $('#editor'), form = $('#editor-form');
  var slugTouched = false;

  function setPhoto(url) {
    form.dataset.imageUrl = url || '';
    $('#photo-preview').replaceChildren(url ? el('img', { src: imgSrc(url), alt: 'Photo of the painting' }) : el('span', { text: 'No photo yet' }));
  }

  function kindChanged() {
    var k = form.kind.value;
    $('#original-fields').hidden = k !== 'original';
    $('#print-fields').hidden = k !== 'print';
    $('#slug-prefix').textContent = '…' + pathFor(k).split('/').slice(-2).join('/');
  }

  async function openEditor(p) {
    editing = p;
    dirty = false; slugTouched = !!p.id;
    showError('#editor-error', '');
    $('#editor-title').textContent = p.id ? p.title : 'Add a painting';
    $('#delete-painting').hidden = !p.id;
    $('#photo-status').textContent = '';
    $('#photo-file').value = '';
    form.kind.value = p.kind; form.status.value = p.status || 'available';
    form.title.value = p.title || ''; form.slug.value = p.slug || ''; form.description.value = p.description || '';
    form.width_in.value = p.width_in != null ? inches(p.width_in) : '';
    form.height_in.value = p.height_in != null ? inches(p.height_in) : '';
    form.price.value = p.price != null ? Number(p.price).toFixed(2) : '';
    $$('[aria-invalid]', form).forEach(function (i) { i.removeAttribute('aria-invalid'); });
    setPhoto(p.image_url);
    var link = $('#customer-link');
    link.hidden = !p.legacy_path;
    $('#customer-link-note').hidden = !p.id || !!p.legacy_path;
    if (p.legacy_path) link.href = p.legacy_path;
    kindChanged();
    fillCopyFrom();
    $('#variants-body').replaceChildren();
    if (p.id && p.kind === 'print') {
      try { (await store.getVariants(p.id)).forEach(addVariantRow); }
      catch (e) { showError('#editor-error', 'Could not load sizes: ' + e.message); }
    }
    updateNoVariants();
    if (!dlg.open) dlg.showModal();
    (p.id ? form.title : form.title).focus();
  }

  function fillCopyFrom() {
    var sel = $('#copy-from');
    sel.replaceChildren(el('option', { value: '', text: 'choose a print…' }));
    paintings.filter(function (x) { return x.kind === 'print' && x.id !== editing.id && (x.print_variants || []).length; })
      .forEach(function (x) { sel.appendChild(el('option', { value: x.id, text: x.title + ' (' + x.print_variants.length + ')' })); });
    sel.disabled = sel.options.length === 1;
  }

  function addVariantRow(v) {
    v = v || { medium: '', width_in: '', height_in: '', price: '', active: true };
    var tr = el('tr', {}, [
      el('td', {}, [el('input', { name: 'v-medium', list: 'mediums', value: v.medium, 'aria-label': 'Medium', placeholder: 'e.g. Canvas Gallery Wrap', maxlength: 80 })]),
      el('td', {}, [el('input', { name: 'v-width', type: 'number', min: '0.1', step: '0.01', inputmode: 'decimal', value: v.width_in !== '' ? inches(v.width_in) : '', 'aria-label': 'Width in inches' })]),
      el('td', {}, [el('input', { name: 'v-height', type: 'number', min: '0.1', step: '0.01', inputmode: 'decimal', value: v.height_in !== '' ? inches(v.height_in) : '', 'aria-label': 'Height in inches' })]),
      el('td', {}, [el('input', { name: 'v-price', type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: v.price !== '' ? Number(v.price).toFixed(2) : '', 'aria-label': 'Price in dollars' })]),
      el('td', {}, [el('input', { name: 'v-active', type: 'checkbox', checked: !!v.active, 'aria-label': 'For sale' })]),
      el('td', {}, [el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove this size', text: '×',
        onclick: function () { tr.remove(); dirty = true; updateNoVariants(); } })]),
    ]);
    if (v.id) tr.dataset.id = v.id;
    $('#variants-body').appendChild(tr);
    updateNoVariants();
    return tr;
  }
  function updateNoVariants() { $('#no-variants').hidden = $('#variants-body').children.length > 0; }

  $('#add-variant').addEventListener('click', function () { dirty = true; $('input', addVariantRow()).focus(); });
  $('#copy-from').addEventListener('change', async function () {
    var id = this.value; this.value = '';
    if (!id) return;
    var rows = $('#variants-body').children.length;
    if (rows && !confirm('Replace the ' + rows + ' size(s) here with the ones from that print?')) return;
    try {
      var vs = await store.getVariants(id);
      $('#variants-body').replaceChildren();
      vs.forEach(function (v) { addVariantRow({ medium: v.medium, width_in: v.width_in, height_in: v.height_in, price: v.price, active: v.active }); });
      dirty = true;
      toast('Copied ' + vs.length + ' sizes. Check the prices, then Save.');
    } catch (e) { showError('#editor-error', e.message); }
  });

  form.kind.addEventListener('change', kindChanged);
  form.title.addEventListener('input', function () { if (!slugTouched) form.slug.value = slugify(form.title.value); });
  form.slug.addEventListener('input', function () { slugTouched = true; });
  form.addEventListener('input', function () { dirty = true; });

  $('#photo-file').addEventListener('change', async function () {
    var file = this.files[0];
    if (!file) return;
    var status = $('#photo-status');
    status.textContent = 'Uploading…';
    try {
      setPhoto(await store.uploadPhoto(file, form.slug.value || slugify(form.title.value)));
      dirty = true;
      status.textContent = 'Uploaded. Click Save to keep it.';
    } catch (e) { status.textContent = ''; showError('#editor-error', e.message); }
    this.value = '';
  });

  function closeEditor() {
    if (dirty && !confirm('Close without saving your changes?')) return;
    dirty = false;
    dlg.close();
  }
  $$('[data-close]', dlg).forEach(function (b) { b.addEventListener('click', closeEditor); });
  dlg.addEventListener('cancel', function (ev) { ev.preventDefault(); closeEditor(); });

  // Read and check the form. Returns {painting, variants} or throws with every problem listed.
  function readForm() {
    var problems = [];
    $$('[aria-invalid]', form).forEach(function (i) { i.removeAttribute('aria-invalid'); });
    function bad(input, msg) { input.setAttribute('aria-invalid', 'true'); problems.push(msg); }
    var p = {
      id: editing.id, kind: form.kind.value, status: form.status.value,
      title: form.title.value.trim(), slug: form.slug.value.trim(), description: form.description.value.trim(),
      image_url: form.dataset.imageUrl || null,
      sort_order: editing.sort_order != null ? editing.sort_order : paintings.length,
    };
    if (!p.title) bad(form.title, 'Give the painting a title.');
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug)) bad(form.slug, 'The web address can only use lowercase letters, numbers and single dashes.');
    var variants = [];
    if (p.kind === 'original') {
      p.width_in = num(form.width_in.value); p.height_in = num(form.height_in.value); p.price = num(form.price.value);
      if (p.width_in !== null && !(p.width_in > 0)) bad(form.width_in, 'Width must be more than 0.');
      if (p.height_in !== null && !(p.height_in > 0)) bad(form.height_in, 'Height must be more than 0.');
      if ((p.width_in === null) !== (p.height_in === null)) bad(p.width_in === null ? form.width_in : form.height_in, 'Fill in both width and height, or neither.');
      if (p.price !== null && !(p.price >= 0)) bad(form.price, 'Price must be a number, 0 or more.');
      if (p.price === null && p.status === 'available') bad(form.price, 'An original that is for sale needs a price.');
    } else {
      p.width_in = null; p.height_in = null; p.price = null;
      var seen = {};
      $$('#variants-body tr').forEach(function (tr, i) {
        var n = 'Size ' + (i + 1) + ': ';
        var v = {
          id: tr.dataset.id || null,
          medium: $('[name=v-medium]', tr).value.trim(),
          width_in: num($('[name=v-width]', tr).value), height_in: num($('[name=v-height]', tr).value),
          price: num($('[name=v-price]', tr).value), active: $('[name=v-active]', tr).checked,
        };
        if (!v.medium) bad($('[name=v-medium]', tr), n + 'choose a medium.');
        if (!(v.width_in > 0)) bad($('[name=v-width]', tr), n + 'width must be more than 0.');
        if (!(v.height_in > 0)) bad($('[name=v-height]', tr), n + 'height must be more than 0.');
        if (v.price === null || !(v.price >= 0)) bad($('[name=v-price]', tr), n + 'enter a price.');
        var key = v.medium.toLowerCase() + '|' + v.width_in + '|' + v.height_in;
        if (v.medium && seen[key]) bad($('[name=v-medium]', tr), n + 'same medium and size as size ' + seen[key] + '.');
        seen[key] = i + 1;
        variants.push(v);
      });
    }
    if (problems.length) throw new Error(problems.join('\n'));
    return { painting: p, variants: variants };
  }

  form.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    if (busy) return;
    showError('#editor-error', '');
    var data;
    try { data = readForm(); } catch (e) { return showError('#editor-error', e.message); }
    if (editing.id && editing.kind === 'print' && data.painting.kind === 'original' &&
        (editing.print_variants || []).length && !confirm('Changing this print to an original deletes its print sizes. Continue?')) return;
    busy = true; $('#save-painting').disabled = true;
    try {
      var saved = await store.savePainting(data.painting);
      editing.id = saved.id;
      if (saved.kind === 'print') await store.saveVariants(saved.id, data.variants);
      else if (editing.kind === 'print') await store.saveVariants(saved.id, []);
      dirty = false;
      dlg.close();
      toast('Saved "' + saved.title + '".');
      await reload();
    } catch (e) {
      showError('#editor-error', 'Not saved: ' + e.message);
    } finally { busy = false; $('#save-painting').disabled = false; }
  });

  $('#delete-painting').addEventListener('click', async function () {
    if (!editing.id) return;
    if (!confirm('Delete "' + editing.title + '" for good? This can\'t be undone. (To take it off the website but keep it, set Status to Hidden instead.)')) return;
    try {
      await store.deletePainting(editing.id);
      dirty = false; dlg.close();
      toast('Deleted "' + editing.title + '".');
      await reload();
    } catch (e) { showError('#editor-error', 'Not deleted: ' + e.message); }
  });

  window.addEventListener('beforeunload', function (ev) { if (dirty && dlg.open) { ev.preventDefault(); ev.returnValue = ''; } });

  // ---------- sections ----------
  $$('#sections button').forEach(function (b) {
    b.addEventListener('click', function () {
      section = b.dataset.section;
      $$('#sections button').forEach(function (x) { x.toggleAttribute('aria-current', x === b); if (x === b) x.setAttribute('aria-current', 'page'); });
      show('list');
      if (section === 'discounts') loadDiscounts();
    });
  });

  // ---------- discounts ----------
  var discounts = [];
  var editingDiscount = null;
  var dDlg = $('#discount-editor'), dForm = $('#discount-form');
  var dDirty = false;

  function discountState(d) {
    var now = Date.now();
    if (!d.active) return 'off';
    if (d.starts_at && new Date(d.starts_at).getTime() > now) return 'scheduled';
    if (d.ends_at && new Date(d.ends_at).getTime() <= now) return 'ended';
    if (d.code && d.max_uses && d.uses >= d.max_uses) return 'ended';
    return 'running';
  }
  var STATE_LABEL = { running: 'Running', scheduled: 'Scheduled', ended: 'Ended', off: 'Off' };
  function amountText(d) {
    var amt = d.kind === 'percent' ? (+d.value) + '% off' : money(d.value) + ' off';
    var what = { all: 'everything', original: 'original paintings', print: 'prints' }[d.applies_to];
    if (d.applies_to === 'painting') {
      var p = paintings.find(function (x) { return x.id === d.painting_id; });
      what = p ? '"' + p.title + '"' + (p.kind === 'print' ? ' (print)' : '') : 'one painting';
    }
    return amt + ' ' + what;
  }
  function dateText(iso) {
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  async function loadDiscounts() {
    try {
      if (!paintings.length) paintings = await store.listPaintings();
      discounts = await store.listDiscounts();
      renderDiscounts();
    } catch (e) {
      $('#discount-list').replaceChildren(el('p', { class: 'empty', text: 'Could not load discounts: ' + e.message }));
    }
  }

  function renderDiscounts() {
    var list = $('#discount-list');
    if (!discounts.length) {
      list.replaceChildren(el('p', { class: 'empty', text: 'No discounts yet. Click "+ Add a discount".' }));
      return;
    }
    list.replaceChildren.apply(list, discounts.map(function (d) {
      var st = discountState(d);
      var when = [];
      if (d.starts_at) when.push('from ' + dateText(d.starts_at));
      if (d.ends_at) when.push('until ' + dateText(d.ends_at));
      var rules = [];
      if (d.code) {
        rules.push(d.once_per_customer ? 'one per customer' : 'no per-customer limit');
        rules.push('used ' + d.uses + (d.max_uses ? ' of ' + d.max_uses : '') + (d.uses === 1 ? ' time' : ' times'));
        if (d.min_order) rules.push('min. order ' + money(d.min_order));
      } else rules.push('shown on the website');
      return el('button', { type: 'button', class: 'item ditem', onclick: function () { openDiscount(d); } }, [
        el('span', {}, [
          el('span', { class: 't', text: d.name }), ' ',
          d.code ? el('span', { class: 'code', text: d.code }) : null,
          el('br'),
          el('span', { class: 'sub', text: amountText(d) + (when.length ? ' · ' + when.join(' ') : '') }),
          el('br'),
          el('span', { class: 'sub', text: rules.join(' · ') }),
        ]),
        el('span', {}),
        el('span', { class: 'badge ' + st, text: STATE_LABEL[st] }),
      ]);
    }));
  }

  // <input type=datetime-local> works in local time; the database stores UTC.
  function toLocalInput(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  function fromLocalInput(v) { return v ? new Date(v).toISOString() : null; }

  function modeChanged() {
    var code = dForm.querySelector('[name=mode]:checked').value === 'code';
    $('#code-fields').hidden = !code;
  }
  function appliesChanged() { $('#painting-pick').hidden = dForm.applies_to.value !== 'painting'; }

  function openDiscount(d) {
    editingDiscount = d;
    dDirty = false;
    showError('#discount-error', '');
    $$('[aria-invalid]', dForm).forEach(function (i) { i.removeAttribute('aria-invalid'); });
    $('#discount-title').textContent = d.id ? d.name : 'Add a discount';
    $('#delete-discount').hidden = !d.id;
    dForm.name.value = d.name || '';
    dForm.querySelector('[name=mode][value=' + (d.id && !d.code ? 'sale' : d.code ? 'code' : 'sale') + ']').checked = true;
    dForm.code.value = d.code || '';
    dForm.once_per_customer.checked = d.once_per_customer !== false;
    dForm.max_uses.value = d.max_uses || '';
    dForm.min_order.value = d.min_order != null ? Number(d.min_order).toFixed(2) : '';
    dForm.kind.value = d.kind || 'percent';
    dForm.value.value = d.value != null ? +d.value : '';
    dForm.applies_to.value = d.applies_to || 'all';
    var sel = dForm.painting_id;
    sel.replaceChildren(el('option', { value: '', text: 'choose…' }));
    paintings.forEach(function (p) {
      sel.appendChild(el('option', { value: p.id, text: p.title + (p.kind === 'print' ? ' (print)' : ' (original)') }));
    });
    sel.value = d.painting_id || '';
    dForm.starts_at.value = toLocalInput(d.starts_at);
    dForm.ends_at.value = toLocalInput(d.ends_at);
    dForm.active.checked = d.active !== false;
    $('#discount-uses').textContent = d.id && d.code ? 'Used ' + d.uses + (d.uses === 1 ? ' time so far.' : ' times so far.') : '';
    modeChanged(); appliesChanged();
    if (!dDlg.open) dDlg.showModal();
    dForm.name.focus();
  }

  $('#new-discount').addEventListener('click', function () { openDiscount({}); });
  $$('[name=mode]', dForm).forEach(function (r) { r.addEventListener('change', modeChanged); });
  dForm.applies_to.addEventListener('change', appliesChanged);
  dForm.addEventListener('input', function () { dDirty = true; });
  dForm.code.addEventListener('input', function () {
    var pos = this.selectionStart;
    this.value = this.value.toUpperCase().replace(/\s+/g, '');
    this.setSelectionRange(pos, pos);
  });
  $('#gen-code').addEventListener('click', function () {
    var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', c = '';
    var bytes = crypto.getRandomValues(new Uint8Array(8));
    bytes.forEach(function (b) { c += abc[b % abc.length]; });
    dForm.code.value = 'JAN-' + c;
    dDirty = true;
  });

  function closeDiscount() {
    if (dDirty && !confirm('Close without saving your changes?')) return;
    dDirty = false; dDlg.close();
  }
  $$('[data-close]', dDlg).forEach(function (b) { b.addEventListener('click', closeDiscount); });
  dDlg.addEventListener('cancel', function (ev) { ev.preventDefault(); closeDiscount(); });

  function readDiscount() {
    var problems = [];
    $$('[aria-invalid]', dForm).forEach(function (i) { i.removeAttribute('aria-invalid'); });
    function bad(input, msg) { input.setAttribute('aria-invalid', 'true'); problems.push(msg); }
    var isCode = dForm.querySelector('[name=mode]:checked').value === 'code';
    var d = {
      id: editingDiscount.id,
      name: dForm.name.value.trim(),
      code: isCode ? dForm.code.value.trim().toUpperCase() : null,
      kind: dForm.kind.value,
      value: num(dForm.value.value),
      applies_to: dForm.applies_to.value,
      painting_id: dForm.applies_to.value === 'painting' ? (dForm.painting_id.value || null) : null,
      starts_at: fromLocalInput(dForm.starts_at.value),
      ends_at: fromLocalInput(dForm.ends_at.value),
      active: dForm.active.checked,
      once_per_customer: isCode ? dForm.once_per_customer.checked : true,
      max_uses: isCode ? num(dForm.max_uses.value) : null,
      min_order: isCode ? num(dForm.min_order.value) : null,
    };
    if (!d.name) bad(dForm.name, 'Give the discount a name.');
    if (isCode && !/^[A-Z0-9_-]{3,30}$/.test(d.code || '')) bad(dForm.code, 'The code needs 3–30 letters, numbers or dashes.');
    if (!(d.value > 0)) bad(dForm.value, 'Enter an amount more than 0.');
    else if (d.kind === 'percent' && d.value > 100) bad(dForm.value, 'A percentage can be at most 100.');
    if (d.applies_to === 'painting' && !d.painting_id) bad(dForm.painting_id, 'Choose which painting it applies to.');
    if (d.starts_at && d.ends_at && d.ends_at <= d.starts_at) bad(dForm.ends_at, 'The end has to be after the start.');
    if (d.max_uses !== null && !(d.max_uses >= 1 && Number.isInteger(d.max_uses))) bad(dForm.max_uses, 'Total uses must be a whole number, 1 or more.');
    if (d.min_order !== null && !(d.min_order >= 0)) bad(dForm.min_order, 'Minimum order must be 0 or more.');
    if (problems.length) throw new Error(problems.join('\n'));
    return d;
  }

  dForm.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    if (busy) return;
    showError('#discount-error', '');
    var d;
    try { d = readDiscount(); } catch (e) { return showError('#discount-error', e.message); }
    busy = true; $('#save-discount').disabled = true;
    try {
      var saved = await store.saveDiscount(d);
      dDirty = false; dDlg.close();
      toast('Saved "' + saved.name + '".');
      await loadDiscounts();
    } catch (e) { showError('#discount-error', 'Not saved: ' + e.message); }
    finally { busy = false; $('#save-discount').disabled = false; }
  });

  $('#delete-discount').addEventListener('click', async function () {
    var d = editingDiscount;
    if (!d.id) return;
    var msg = 'Delete "' + d.name + '" for good?' + (d.uses ? ' Its record of ' + d.uses + ' use(s) is deleted too, so customers could use the code again if you re-create it.' : '') +
              ' To stop it but keep its history, untick "On" instead.';
    if (!confirm(msg)) return;
    try { await store.deleteDiscount(d.id); dDirty = false; dDlg.close(); toast('Deleted "' + d.name + '".'); await loadDiscounts(); }
    catch (e) { showError('#discount-error', 'Not deleted: ' + e.message); }
  });

  start();
})();
