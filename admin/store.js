/* Data layer for the admin page. Two backends with the same functions:
 *  - Supabase (real database), used when config.js has a URL and key
 *  - Demo, kept in this browser's localStorage, used otherwise or with ?demo=1
 */
(function () {
  'use strict';
  var cfg = window.JCA_CONFIG || {};
  var demo = /[?&]demo=1\b/.test(location.search) || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY;
  var BUCKET = 'paintings';
  var MAX_PHOTO_BYTES = 15 * 1024 * 1024;

  function fail(error) { if (error) throw new Error(error.message || String(error)); }
  function checkPhoto(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Photos must be JPG, PNG or WebP.');
    if (file.size > MAX_PHOTO_BYTES) throw new Error('That photo is over 15 MB. Please use a smaller one.');
  }
  function photoPath(slug, file) {
    var ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
    return (slug || 'painting') + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
  }
  var PAINTING_FIELDS = ['slug', 'kind', 'title', 'description', 'image_url', 'width_in', 'height_in',
                         'price', 'status', 'sort_order'];
  function pick(p) {
    var o = {};
    PAINTING_FIELDS.forEach(function (k) { if (k in p) o[k] = p[k]; });
    return o;
  }

  var DISCOUNT_FIELDS = ['name', 'code', 'kind', 'value', 'applies_to', 'painting_id', 'min_order', 'starts_at',
                         'ends_at', 'max_uses', 'once_per_customer', 'active'];
  function pickDiscount(d) {
    var o = {};
    DISCOUNT_FIELDS.forEach(function (k) { if (k in d) o[k] = d[k]; });
    return o;
  }

  // ---------------- Supabase ----------------
  function supabaseStore() {
    var sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    return {
      demo: false,
      async currentUser() {
        var r = await sb.auth.getSession(); fail(r.error);
        return r.data.session ? r.data.session.user : null;
      },
      async signIn(email, password) {
        var r = await sb.auth.signInWithPassword({ email: email, password: password });
        if (r.error) throw new Error(/invalid/i.test(r.error.message) ? 'Wrong email or password.' : r.error.message);
        return r.data.user;
      },
      async signOut() { await sb.auth.signOut(); },
      async sendPasswordReset(email) {
        var r = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
        fail(r.error);
      },
      async setPassword(password) { var r = await sb.auth.updateUser({ password: password }); fail(r.error); },
      onAuthChange(cb) { sb.auth.onAuthStateChange(function (event) { cb(event); }); },
      async isAdmin() {
        var r = await sb.rpc('is_admin'); fail(r.error);
        return r.data === true;
      },
      async listPaintings() {
        var r = await sb.from('paintings').select('*, print_variants(id, price, active)')
          .order('kind').order('sort_order').order('title');
        fail(r.error);
        return r.data;
      },
      async getVariants(paintingId) {
        var r = await sb.from('print_variants').select('*').eq('painting_id', paintingId)
          .order('sort_order').order('medium').order('width_in');
        fail(r.error);
        return r.data;
      },
      async savePainting(p) {
        var row = pick(p), r;
        if (p.id) r = await sb.from('paintings').update(row).eq('id', p.id).select().single();
        else r = await sb.from('paintings').insert(row).select().single();
        if (r.error && r.error.code === '23505') throw new Error('Another painting already uses the web address "' + p.slug + '".');
        fail(r.error);
        return r.data;
      },
      async deletePainting(id) { var r = await sb.from('paintings').delete().eq('id', id); fail(r.error); },
      // Replace a print's sizes with `rows` in one database step (all or nothing).
      async saveVariants(paintingId, rows) {
        var r = await sb.rpc('save_print_variants', {
          p_painting_id: paintingId,
          p_rows: rows.map(function (v) {
            return { id: v.id || null, medium: v.medium, width_in: v.width_in, height_in: v.height_in,
                     price: v.price, active: v.active };
          }),
        });
        if (r.error && r.error.code === '23505') throw new Error('The same medium and size is listed twice.');
        fail(r.error);
      },
      async listDiscounts() {
        var r = await sb.from('discounts').select('*, discount_redemptions(count)').order('created_at', { ascending: false });
        fail(r.error);
        return r.data.map(function (d) {
          d.uses = (d.discount_redemptions && d.discount_redemptions[0] && d.discount_redemptions[0].count) || 0;
          delete d.discount_redemptions;
          return d;
        });
      },
      async saveDiscount(d) {
        var row = pickDiscount(d), r;
        if (d.id) r = await sb.from('discounts').update(row).eq('id', d.id).select().single();
        else r = await sb.from('discounts').insert(row).select().single();
        if (r.error && r.error.code === '23505') throw new Error('Another discount already uses the code "' + d.code + '".');
        fail(r.error);
        return r.data;
      },
      async deleteDiscount(id) { var r = await sb.from('discounts').delete().eq('id', id); fail(r.error); },
      async uploadPhoto(file, slug) {
        checkPhoto(file);
        var path = photoPath(slug, file);
        var r = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: '31536000' });
        fail(r.error);
        return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
      },
    };
  }

  // ---------------- Demo (this browser only) ----------------
  function demoStore() {
    var KEY = 'jca-admin-demo-v1';
    var data = null;
    function uid() { return 'demo-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
    function save() { localStorage.setItem(KEY, JSON.stringify(data)); }
    async function load() {
      if (data) return data;
      var saved = localStorage.getItem(KEY);
      if (saved) return (data = JSON.parse(saved));
      var res = await fetch('demo-catalog.json');
      var list = res.ok ? await res.json() : [];
      data = { paintings: list.map(function (p, i) {
        return Object.assign({ id: uid(), status: 'available', sort_order: i, width_in: null, height_in: null, price: null },
                             pick(p), { legacy_path: p.legacy_path || null });
      }), variants: [] };
      save();
      return data;
    }
    var user = sessionStorage.getItem('jca-demo-user');
    return {
      demo: true,
      async currentUser() { return user ? { email: user } : null; },
      async signIn(email) { user = email || 'jan@example.com'; sessionStorage.setItem('jca-demo-user', user); return { email: user }; },
      async signOut() { user = null; sessionStorage.removeItem('jca-demo-user'); },
      async sendPasswordReset() {},
      async setPassword() {},
      onAuthChange() {},
      async isAdmin() { return true; },
      async listPaintings() {
        var d = await load();
        return d.paintings.slice().sort(function (a, b) {
          return a.kind.localeCompare(b.kind) || a.sort_order - b.sort_order || a.title.localeCompare(b.title);
        }).map(function (p) {
          return Object.assign({}, p, { print_variants: d.variants.filter(function (v) { return v.painting_id === p.id; }) });
        });
      },
      async getVariants(paintingId) {
        var d = await load();
        return d.variants.filter(function (v) { return v.painting_id === paintingId; })
          .sort(function (a, b) { return a.sort_order - b.sort_order; })
          .map(function (v) { return Object.assign({}, v); });
      },
      async savePainting(p) {
        var d = await load();
        if (d.paintings.some(function (x) { return x.slug === p.slug && x.id !== p.id; }))
          throw new Error('Another painting already uses the web address "' + p.slug + '".');
        var row = pick(p);
        if (p.id) {
          var cur = d.paintings.find(function (x) { return x.id === p.id; });
          Object.assign(cur, row);
          save();
          return Object.assign({}, cur);
        }
        row.id = uid();
        d.paintings.push(row);
        save();
        return Object.assign({}, row);
      },
      async deletePainting(id) {
        var d = await load();
        d.paintings = d.paintings.filter(function (x) { return x.id !== id; });
        d.variants = d.variants.filter(function (v) { return v.painting_id !== id; });
        save();
      },
      async saveVariants(paintingId, rows) {
        var d = await load();
        var seen = {};
        rows.forEach(function (v) {
          var k = v.medium + '|' + v.width_in + '|' + v.height_in;
          if (seen[k]) throw new Error('"' + v.medium + ' ' + v.width_in + ' × ' + v.height_in + '" is listed twice.');
          seen[k] = true;
        });
        d.variants = d.variants.filter(function (v) { return v.painting_id !== paintingId; }).concat(rows.map(function (v, i) {
          return { id: v.id || uid(), painting_id: paintingId, medium: v.medium, width_in: v.width_in,
                   height_in: v.height_in, price: v.price, active: v.active, sort_order: i };
        }));
        save();
      },
      async listDiscounts() {
        var d = await load();
        return (d.discounts || []).map(function (x) { return Object.assign({ uses: 0 }, x); });
      },
      async saveDiscount(x) {
        var d = await load();
        d.discounts = d.discounts || [];
        if (x.code && d.discounts.some(function (o) { return o.code === x.code && o.id !== x.id; }))
          throw new Error('Another discount already uses the code "' + x.code + '".');
        var row = pickDiscount(x);
        if (x.id) Object.assign(d.discounts.find(function (o) { return o.id === x.id; }), row);
        else { row.id = uid(); row.created_at = new Date().toISOString(); d.discounts.unshift(row); }
        save();
        return row;
      },
      async deleteDiscount(id) {
        var d = await load();
        d.discounts = (d.discounts || []).filter(function (o) { return o.id !== id; });
        save();
      },
      async uploadPhoto(file) {
        checkPhoto(file);
        if (file.size > 2 * 1024 * 1024) throw new Error('Demo mode keeps photos in this browser, so they must be under 2 MB.');
        return await new Promise(function (resolve, reject) {
          var r = new FileReader();
          r.onload = function () { resolve(r.result); };
          r.onerror = function () { reject(new Error('Could not read that photo.')); };
          r.readAsDataURL(file);
        });
      },
      resetDemo() { localStorage.removeItem(KEY); data = null; },
    };
  }

  window.JCAStore = demo ? demoStore() : supabaseStore();
})();
