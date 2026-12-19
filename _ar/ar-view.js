/* "View on your wall" for painting product pages.
 *  - Room view: the wall exactly as seen standing 10 ft back, painting at true scale
 *    next to a sofa and a 5'9" person, on any screen (laptop or phone).
 *  - Phone AR: places the painting on a real wall at its real size
 *    (Android: WebXR, iPhone/iPad: Quick Look). Needs HTTPS on the phone.
 */
(function () {
  'use strict';

  var VIEW_DISTANCE_IN = 120;      // viewer stands 10 ft from the wall
  var CEILING_IN = 108;            // 9 ft ceiling
  var EYE_IN = 60;                 // eye height
  var SOFA = { w: 84, h: 34 };     // typical 3-seat sofa
  var PERSON_H = 69;               // 5'9"
  var IN_TO_M = 0.0254;
  var MV_SRC = '/_ar/model-viewer.min.js?v=961b0ed-1797721557';
  var BUILD = '961b0ed-1797721557';               // replaced with a version by tools/publish-test-site.sh
  var USE_AR = true;               // phone AR (Quick Look / WebXR) as a second button next to the camera view
  var ROOM_TIP = 'Tap “View in your room” to see the painting on your own wall through your camera.';
  var AR_TIP = '“View in your room” uses your camera with a distance slider. “View in AR” places it on your wall at real size. Pick the size here first; walk back to see it from further away.';

  // ---------- read the page ----------
  function readSizes() {
    var live = window.JCAShop && window.JCAShop.wall;    // sizes from the database (_shop/shop.js)
    if (live && live.sizes && live.sizes.length) return live.sizes;
    var origIds = {};
    document.querySelectorAll('form[data-productable-type="original_art_product"]').forEach(function (f) {
      origIds[f.getAttribute('data-product-id')] = true;
    });
    var seen = {}, sizes = [];
    document.querySelectorAll('select.wall-size-option-js').forEach(function (sel) {
      var isOrig = !!origIds[sel.getAttribute('data-product-id')];
      Array.prototype.forEach.call(sel.options, function (o) {
        var m = /^\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*$/i.exec(o.value);
        if (!m) return;
        var lo = Math.min(+m[1], +m[2]), hi = Math.max(+m[1], +m[2]);
        var key = (isOrig ? 'o' : 'p') + lo + 'x' + hi;
        if (seen[key]) return;
        seen[key] = true;
        sizes.push({ a: +m[1], b: +m[2], label: (+m[1]) + ' × ' + (+m[2]) + ' in', original: isOrig });
      });
    });
    // originals first (the actual painting), then prints small → large
    sizes.sort(function (x, y) { return (y.original - x.original) || (x.a * x.b - y.a * y.b); });
    return sizes;
  }

  function readImage() {
    var a = document.querySelector('.image-enlarge-container-link-js') ||
            document.querySelector('.pgwSlideshow li a[href]') ||
            document.querySelector('a.fancybox-button[href$=".jpg"]');
    if (a) return a.getAttribute('href');
    var img = document.querySelector('.product-preview-js img');
    return img ? img.getAttribute('src') : null;
  }

  function readTitle() {
    var h = document.querySelector('.product-name h1, h1');
    return h ? h.textContent.trim() : 'Painting';
  }

  // Orient the listed size to the image: the longer side follows the image's longer side.
  function dims(size, aspect) {
    var big = Math.max(size.a, size.b), small = Math.min(size.a, size.b);
    return aspect >= 1 ? { w: big, h: small } : { w: small, h: big };
  }

  // ---------- room view (2D, exact for a wall facing the viewer) ----------
  function drawRoom(canvas, img, d, wallColor, distFt) {
    var dpr = window.devicePixelRatio || 1;
    var cssW = canvas.clientWidth, cssH = canvas.clientHeight;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // A wall parallel to the viewer projects with uniform scale: everything on it
    // shrinks in proportion to distance. At 10 ft the floor-to-ceiling wall (plus a
    // strip of floor) fills the frame; closer zooms in, further shows more room.
    distFt = distFt || 10;
    var ppi = (cssH * 0.9) / CEILING_IN * (10 / distFt);   // px per inch on the wall
    var wallW = cssW / ppi;                       // inches of wall visible
    var cx = cssW / 2;
    var MID_IN = 48;                              // wall height at the centre of the view
    var Y = function (inch) { return cssH / 2 - (inch - MID_IN) * ppi; };
    var floorY = Y(0), ceilY = Y(CEILING_IN);

    // ceiling, wall, floor
    ctx.fillStyle = '#f7f6f3'; ctx.fillRect(0, 0, cssW, cssH);
    ctx.fillStyle = wallColor; ctx.fillRect(0, Math.max(0, ceilY), cssW, Math.min(cssH, floorY) - Math.max(0, ceilY));
    if (ceilY > 0) { ctx.fillStyle = 'rgba(0,0,0,.10)'; ctx.fillRect(0, ceilY - 1, cssW, 2); }
    if (floorY < cssH) {
      var g = ctx.createLinearGradient(0, floorY, 0, cssH);
      g.addColorStop(0, '#b89a7a'); g.addColorStop(1, '#9c7f61');
      ctx.fillStyle = g; ctx.fillRect(0, floorY, cssW, cssH - floorY);
    }
    ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.fillRect(0, floorY - 4 * ppi, cssW, 4 * ppi); // baseboard

    // sofa for scale (cropped by the frame on narrow phone screens); dropped if the
    // painting is too tall to hang above it under a 9 ft ceiling
    var showSofa = d.h <= CEILING_IN - 4 - (SOFA.h + 8);
    if (showSofa) {
      var sx = cx - SOFA.w / 2 * ppi;
      ctx.fillStyle = '#6f7b84';
      roundRect(ctx, sx, Y(SOFA.h), SOFA.w * ppi, (SOFA.h - 6) * ppi, 4 * ppi); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = Math.max(1, 0.4 * ppi);
      for (var k = 1; k < 3; k++) { var seam = sx + SOFA.w * k / 3 * ppi; ctx.beginPath(); ctx.moveTo(seam, Y(SOFA.h - 2)); ctx.lineTo(seam, Y(8)); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(sx + 4 * ppi, Y(18)); ctx.lineTo(sx + (SOFA.w - 4) * ppi, Y(18)); ctx.stroke();
      ctx.fillStyle = '#5d6870';
      roundRect(ctx, sx - 2 * ppi, Y(24), 8 * ppi, 18 * ppi, 3 * ppi); ctx.fill();
      roundRect(ctx, sx + (SOFA.w - 6) * ppi, Y(24), 8 * ppi, 18 * ppi, 3 * ppi); ctx.fill();
      ctx.fillStyle = '#4b545a';
      ctx.fillRect(sx + 4 * ppi, Y(6), 3 * ppi, 6 * ppi);
      ctx.fillRect(sx + (SOFA.w - 7) * ppi, Y(6), 3 * ppi, 6 * ppi);
    }

    // painting: center at 57" (gallery standard), at least 8" above the sofa
    var minBottom = showSofa ? SOFA.h + 8 : 12;
    var centre = Math.max(57, minBottom + d.h / 2);
    if (centre + d.h / 2 > CEILING_IN - 4) centre = Math.max(d.h / 2 + 2, CEILING_IN - 4 - d.h / 2);
    var pw = d.w * ppi, ph = d.h * ppi, px = cx - pw / 2, py = Y(centre + d.h / 2);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = Math.max(4, 1.5 * ppi);
    ctx.shadowOffsetX = 0.4 * ppi; ctx.shadowOffsetY = 0.8 * ppi;
    ctx.fillStyle = '#222'; ctx.fillRect(px, py, pw, ph);
    ctx.restore();
    var sr = coverRect(img, d.w / d.h);
    ctx.drawImage(img, sr[0], sr[1], sr[2], sr[3], px, py, pw, ph);

    // person for scale, at the side if there is room
    var personX = cx + Math.max(pw / 2, showSofa ? SOFA.w / 2 * ppi : 0) + 18 * ppi;
    if (personX + 12 * ppi < cssW) drawPerson(ctx, personX, floorY, PERSON_H * ppi);

    // dimension labels
    ctx.fillStyle = 'rgba(0,0,0,.65)';
    ctx.font = '600 ' + Math.max(11, Math.min(14, cssW / 50)) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    if (pw < 140 || ph < 90) {             // small on screen: one combined label
      ctx.fillText(fmt(d.w) + ' × ' + fmt(d.h), cx, Math.max(14, py - 8));
    } else {
      ctx.fillText(fmt(d.w) + ' wide', cx, Math.max(14, py - 8));
      ctx.save(); ctx.translate(px - 8, py + ph / 2); ctx.rotate(-Math.PI / 2);
      ctx.fillText(fmt(d.h) + ' high', 0, 0); ctx.restore();
    }
  }

  // Source rectangle that crops the photo to the target proportions (no stretching).
  function coverRect(img, targetAspect) {
    var iw = img.naturalWidth, ih = img.naturalHeight, ia = iw / ih;
    if (ia > targetAspect) { var w = ih * targetAspect; return [(iw - w) / 2, 0, w, ih]; }
    var h = iw / targetAspect; return [0, (ih - h) / 2, iw, h];
  }

  function fmt(inches) {
    var r = Math.round(inches * 10) / 10, whole = Math.round(inches);
    var ft = whole >= 24 ? ' (' + Math.floor(whole / 12) + "' " + (whole % 12) + '")' : '';
    return r + ' in' + ft;
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function drawPerson(ctx, x, floorY, h) {
    var u = h / 69; // 1 inch
    ctx.fillStyle = 'rgba(60,60,60,.55)';
    ctx.beginPath(); ctx.arc(x, floorY - 64.5 * u, 4.5 * u, 0, Math.PI * 2); ctx.fill();
    roundRect(ctx, x - 7.5 * u, floorY - 59 * u, 15 * u, 27 * u, 4 * u); ctx.fill();
    roundRect(ctx, x - 6.5 * u, floorY - 34 * u, 6 * u, 34 * u, 2 * u); ctx.fill();
    roundRect(ctx, x + 0.5 * u, floorY - 34 * u, 6 * u, 34 * u, 2 * u); ctx.fill();
  }

  // ---------- AR model (a canvas of the right size, built in the browser) ----------
  function buildGLB(texBytes, mime, wM, hM, depthM) {
    var hw = wM / 2, hh = hM / 2, z0 = 0, z1 = depthM; // back on the wall (z=0), face at +z
    // front face (textured)
    var fp = [-hw, -hh, z1, hw, -hh, z1, hw, hh, z1, -hw, hh, z1];
    var fn = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
    var fu = [0, 1, 1, 1, 1, 0, 0, 0];
    var fi = [0, 1, 2, 0, 2, 3];
    // four sides (canvas edge colour)
    var sp = [], sn = [], si = [];
    function quad(a, b, c, d, n) {
      var base = sp.length / 3;
      sp.push.apply(sp, a.concat(b, c, d));
      for (var k = 0; k < 4; k++) sn.push.apply(sn, n);
      si.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    quad([-hw, -hh, z0], [hw, -hh, z0], [hw, -hh, z1], [-hw, -hh, z1], [0, -1, 0]);
    quad([hw, hh, z0], [-hw, hh, z0], [-hw, hh, z1], [hw, hh, z1], [0, 1, 0]);
    quad([hw, -hh, z0], [hw, hh, z0], [hw, hh, z1], [hw, -hh, z1], [1, 0, 0]);
    quad([-hw, hh, z0], [-hw, -hh, z0], [-hw, -hh, z1], [-hw, hh, z1], [-1, 0, 0]);

    var parts = [], offset = 0, views = [], accessors = [];
    function add(typed, target) {
      var bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
      var pad = (4 - (bytes.length % 4)) % 4;
      views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target: target });
      parts.push(bytes); if (pad) parts.push(new Uint8Array(pad));
      offset += bytes.length + pad;
      return views.length - 1;
    }
    function acc(arr, type, comp, target, minmax) {
      var typed = comp === 5126 ? new Float32Array(arr) : new Uint16Array(arr);
      var a = { bufferView: add(typed, target), componentType: comp, count: arr.length / ({ VEC3: 3, VEC2: 2, SCALAR: 1 })[type], type: type };
      if (minmax) { a.min = minmax[0]; a.max = minmax[1]; }
      accessors.push(a); return accessors.length - 1;
    }
    var f = Math.fround;
    var mm = [[f(-hw), f(-hh), f(z0)], [f(hw), f(hh), f(z1)]];
    var fP = acc(fp, 'VEC3', 5126, 34962, [[f(-hw), f(-hh), f(z1)], [f(hw), f(hh), f(z1)]]), fN = acc(fn, 'VEC3', 5126, 34962),
        fU = acc(fu, 'VEC2', 5126, 34962), fI = acc(fi, 'SCALAR', 5123, 34963);
    var sP = acc(sp, 'VEC3', 5126, 34962, mm), sN = acc(sn, 'VEC3', 5126, 34962),
        sI = acc(si, 'SCALAR', 5123, 34963);
    var imgView = add(texBytes);

    var json = {
      asset: { version: '2.0', generator: 'janchristiansenart-ar' },
      scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'Painting' }],
      meshes: [{ primitives: [
        { attributes: { POSITION: fP, NORMAL: fN, TEXCOORD_0: fU }, indices: fI, material: 0 },
        { attributes: { POSITION: sP, NORMAL: sN }, indices: sI, material: 1 }
      ] }],
      materials: [
        { name: 'Art', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.85 } },
        { name: 'Edge', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.12, 0.12, 0.12, 1], metallicFactor: 0, roughnessFactor: 0.9 } }
      ],
      textures: [{ source: 0, sampler: 0 }],
      samplers: [{ magFilter: 9729, minFilter: 9987 }],
      images: [{ bufferView: imgView, mimeType: mime }],
      accessors: accessors, bufferViews: views,
      buffers: [{ byteLength: offset }]
    };
    var jsonBytes = new TextEncoder().encode(JSON.stringify(json));
    var jPad = (4 - (jsonBytes.length % 4)) % 4;
    var jLen = jsonBytes.length + jPad;
    var total = 12 + 8 + jLen + 8 + offset;
    var out = new Uint8Array(total), dv = new DataView(out.buffer), p = 0;
    dv.setUint32(p, 0x46546C67, true); dv.setUint32(p + 4, 2, true); dv.setUint32(p + 8, total, true); p += 12;
    dv.setUint32(p, jLen, true); dv.setUint32(p + 4, 0x4E4F534A, true); p += 8;
    out.set(jsonBytes, p); for (var i = 0; i < jPad; i++) out[p + jsonBytes.length + i] = 0x20; p += jLen;
    dv.setUint32(p, offset, true); dv.setUint32(p + 4, 0x004E4942, true); p += 8;
    parts.forEach(function (b) { out.set(b, p); p += b.length; });
    return new Blob([out], { type: 'model/gltf-binary' });
  }

  // Re-encode the photo at a sensible size (keeps AR fast and Quick Look happy).
  function textureBytes(img, targetAspect) {
    var sr = coverRect(img, targetAspect);
    var max = 2048, s = Math.min(1, max / Math.max(sr[2], sr[3]));
    var c = document.createElement('canvas');
    c.width = Math.round(sr[2] * s); c.height = Math.round(sr[3] * s);
    c.getContext('2d').drawImage(img, sr[0], sr[1], sr[2], sr[3], 0, 0, c.width, c.height);
    return new Promise(function (res, rej) {
      c.toBlob(function (b) {
        if (!b) return rej(new Error('encode failed'));
        b.arrayBuffer().then(function (ab) { res(new Uint8Array(ab)); }, rej);
      }, 'image/jpeg', 0.9);
    });
  }

  var mvLoading = null;
  function loadModelViewer() {
    if (window.customElements && customElements.get('model-viewer')) return Promise.resolve();
    if (!mvLoading) mvLoading = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.type = 'module'; s.src = MV_SRC; s.onload = res;
      s.onerror = function () { s.remove(); rej(new Error('model-viewer failed to load')); };
      document.head.appendChild(s);
    }).then(function () { return customElements.whenDefined('model-viewer'); })
      .catch(function (e) { mvLoading = null; throw e; });   // allow a retry
    return mvLoading;
  }

  function isMobile() {
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]);
  }

  var WALLS = [
    ['#f2efe9', 'Warm white'], ['#ffffff', 'White'], ['#d9d4c7', 'Greige'],
    ['#8a9a8e', 'Sage green'], ['#2f3a45', 'Navy']
  ];

  // ---------- UI ----------
  function init() {
    var sizes = readSizes(), src = readImage();
    if (!sizes.length || !src) return;
    var after = document.querySelector('.image-enlarge-container-js');          // print pages
    var before = !after && document.querySelector('.product-buttons');         // original pages
    if (!after && !before) return;

    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'arv-open';
    btn.innerHTML = '<span aria-hidden="true">▣</span> View on your wall';
    if (after) after.parentNode.insertBefore(btn, after.nextSibling);
    else before.parentNode.insertBefore(btn, before);

    // Default to a print size on print pages, the original on original pages.
    var onPrintPage = /art_print_products/.test(location.pathname);
    var current = 0;
    if (onPrintPage) {
      // the print matching the original's size, else the middle print size
      var prints = [], orig = null;
      sizes.forEach(function (s, i) { if (s.original) orig = orig || s; else prints.push(i); });
      var same = orig && prints.filter(function (i) { var s = sizes[i]; return s.a * s.b === orig.a * orig.b; })[0];
      if (prints.length) current = same != null ? same : prints[Math.floor((prints.length - 1) / 2)];
    }

    var img = new Image(), imgState = 'loading';
    img.onload = function () { imgState = 'ok'; if (modal && modal.classList.contains('open')) { render(); prepareAR(); } };
    img.onerror = function () { imgState = 'error'; if (modal && modal.classList.contains('open')) render(); };
    img.src = src;

    var modal, panel, canvas, sel, arBtn, note, wall = WALLS[0][0];
    // AR state: one prepared <model-viewer> for the selected size
    var mv = null, glbUrl = null, usdzUrl = null, arReadyFor = -1, prepToken = 0;
    var iOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var mobile = isMobile();

    function build() {
      modal = document.createElement('div');
      modal.className = 'arv-modal'; modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-label', 'View on your wall');
      modal.innerHTML =
        '<div class="arv-panel">' +
          '<div class="arv-head"><div><strong class="arv-title"></strong>' +
          '<div class="arv-sub">As seen standing 10 ft back</div></div>' +
          '<button type="button" class="arv-close" aria-label="Close">×</button></div>' +
          '<canvas class="arv-canvas" role="img"></canvas>' +
          '<div class="arv-controls">' +
            '<label>Size <select class="arv-size"></select></label>' +
            '<span class="arv-walls" role="group" aria-label="Wall colour"></span>' +
            '<label class="arv-distlbl">Distance <input type="range" class="arv-dist" min="3" max="20" step="0.5" value="10" aria-label="Distance from the wall in feet"> <output class="arv-dist-out">10 ft</output></label>' +
            '<button type="button" class="arv-cam" aria-pressed="false">View in your room</button>' +
            '<button type="button" class="arv-ar" hidden>View in AR</button>' +
          '</div>' +
          '<div class="arv-consent" role="group" aria-label="Camera permission" hidden>' +
            '<p><strong>Use your camera?</strong> To show the painting in your room, this needs your camera. ' +
            'Nothing is recorded or uploaded — it all stays on your device.</p>' +
            '<button type="button" class="arv-allow">Allow camera</button>' +
            '<button type="button" class="arv-deny">Not now</button>' +
          '</div>' +
          '<div class="arv-camctl" hidden>' +
            '<button type="button" class="arv-flip" hidden>Switch camera</button>' +
            '<button type="button" class="arv-snap">Save photo</button>' +
          '</div>' +
          '<p class="arv-note" aria-live="polite"></p>' +
          (BUILD !== 'dev' ? '<p class="arv-ver">Version ' + BUILD + '</p>' : '') +
        '</div>';
      document.body.appendChild(modal);
      panel = modal.querySelector('.arv-panel');
      modal.querySelector('.arv-title').textContent = readTitle();
      canvas = modal.querySelector('.arv-canvas');
      sel = modal.querySelector('.arv-size');
      arBtn = modal.querySelector('.arv-ar');
      note = modal.querySelector('.arv-note');
      sizes.forEach(function (s, i) {
        var o = document.createElement('option'); o.value = i;
        o.textContent = s.label + (s.original ? ' — original' : ' — print');
        sel.appendChild(o);
      });
      sel.value = current;
      var walls = modal.querySelector('.arv-walls');
      WALLS.forEach(function (w, i) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'arv-swatch'; b.style.background = w[0];
        b.setAttribute('aria-label', w[1] + ' wall'); b.title = w[1];
        b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
        b.addEventListener('click', function () {
          wall = w[0];
          walls.querySelectorAll('.arv-swatch').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
          render();
        });
        walls.appendChild(b);
      });
      sel.addEventListener('change', function () { current = +sel.value; render(); prepareAR(); });
      modal.querySelector('.arv-close').addEventListener('click', close);
      modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
      modal.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { close(); return; }
        if (e.key !== 'Tab') return;                       // keep focus inside the dialog
        var f = Array.prototype.filter.call(
          panel.querySelectorAll('button, select'), function (el) { return !el.hidden && !el.disabled; });
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      });
      window.addEventListener('resize', function () { if (modal.classList.contains('open')) render(); });
      arBtn.addEventListener('click', launchAR);
      setupCamera();
      note.textContent = ROOM_TIP;
    }

    function aspect() { return img.naturalWidth / img.naturalHeight || 1; }

    function render() {
      if (imgState === 'error') {
        canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
        note.textContent = 'Sorry, the painting image couldn’t be loaded.';
        return;
      }
      if (imgState !== 'ok') return;
      var d = dims(sizes[current], aspect());
      if (cam.on) { drawCamera(d); return; }
      drawRoom(canvas, img, d, wall, cam.distFt);
      canvas.setAttribute('aria-label', readTitle() + ', ' + fmt(d.w) + ' by ' + fmt(d.h) + ', on a wall seen from ' + cam.distFt + ' feet');
    }

    function disposeAR() {
      prepToken++;
      arReadyFor = -1;
      if (mv) { mv.remove(); mv = null; }
      if (glbUrl) { URL.revokeObjectURL(glbUrl); glbUrl = null; }
      if (usdzUrl) { URL.revokeObjectURL(usdzUrl); usdzUrl = null; }
    }

    // model-viewer works out whether AR is possible a moment after the model loads
    // (it asks the browser asynchronously), so wait briefly instead of reading it once.
    function arAvailable(el) {
      return new Promise(function (res) {
        var tries = 0;
        (function check() {
          if (el.canActivateAR) return res(true);
          if (++tries > 20 || !el.isConnected) return res(false);
          setTimeout(check, 100);
        })();
      });
    }

    // AR is prepared in the background; the single "View in your room" button uses it
    // when it is ready and falls back to the live camera view otherwise.
    function setAR(state) {
      arBtn.hidden = state !== 'ready';
      arBtn.disabled = state !== 'ready';
      if (state === 'ready') note.textContent = AR_TIP;
    }

    // Build the AR model ahead of time, so the AR button can start AR straight
    // from the tap (browsers only allow AR to start during a user gesture).
    function prepareAR() {
      if (!USE_AR || !mobile || imgState !== 'ok') return;
      if (arReadyFor === current && mv) return;
      disposeAR();
      var token = prepToken, d = dims(sizes[current], aspect());
      setAR('busy', '');
      withTimeout(Promise.all([loadModelViewer(), textureBytes(img, d.w / d.h)]).then(function (r) {
        if (token !== prepToken) return;
        glbUrl = URL.createObjectURL(buildGLB(r[1], 'image/jpeg', d.w * IN_TO_M, d.h * IN_TO_M, 1.5 * IN_TO_M));
        mv = document.createElement('model-viewer');
        mv.className = 'arv-mv';
        mv.setAttribute('loading', 'eager');
        mv.setAttribute('ar', '');
        mv.setAttribute('ar-modes', 'webxr quick-look');
        mv.setAttribute('ar-placement', 'wall');
        mv.setAttribute('ar-scale', 'fixed');  // always the real size of the chosen print; no pinch
        mv.setAttribute('alt', readTitle());
        var el = mv;
        var loaded = new Promise(function (res, rej) {
          el.addEventListener('load', res, { once: true });
          el.addEventListener('error', function () { rej(new Error('model error')); }, { once: true });
        });
        el.addEventListener('ar-status', function (e) {
          var s = e.detail && e.detail.status;
          if (s === 'session-started') el.classList.add('arv-mv-live');
          if (s === 'not-presenting') el.classList.remove('arv-mv-live');
          if (s === 'failed') { el.classList.remove('arv-mv-live'); note.textContent = 'AR couldn’t start on this device. Try Chrome on Android or Safari on iPhone.'; }
        });
        el.src = glbUrl;
        panel.appendChild(el);
        return loaded.then(function () { return arAvailable(el); }).then(function (ok) {
          // iPhone/iPad: make the Quick Look file now. Making it on the tap can take
          // long enough that Safari stops treating it as a tap, and nothing opens.
          if (!ok || !iOS || token !== prepToken) return token;
          return el.prepareUSDZ().then(function (url) {
            if (token !== prepToken) { URL.revokeObjectURL(url); return token; }
            usdzUrl = el.__usdzUrl = url;
            return token;
          });
        });
      }), 45000).then(function (t) {
        if (t !== prepToken || !mv) return;
        if (!mv.canActivateAR) {
          setAR('off', location.protocol !== 'https:'
            ? 'AR needs the site on a secure (https) address. It will work once the site is published.'
            : 'This device or browser doesn’t support AR. Try Chrome on Android or Safari on iPhone.');
          return;
        }
        arReadyFor = current;
        setAR('ready', 'Tap “View in your room” and point your phone at a wall. The painting appears at its real size.');
      }).catch(function () {
        if (token !== prepToken) return;
        disposeAR();
        setAR('off', 'Couldn’t prepare AR on this device.');
      });
    }

    function launchAR() {
      if (!mv || arReadyFor !== current) return;
      mv.activateAR();        // called synchronously inside the tap
    }

    // ---------- live camera (laptop webcam or phone camera) ----------
    // Shows the camera feed with the painting on top. Scale comes from the
    // distance to the wall (default 10 ft) and a typical camera field of view,
    // so it is an estimate; the painting can be dragged into place.
    var CAM_HFOV = 65 * Math.PI / 180;        // typical laptop/phone camera, across its long side
    var cam = { on: false, stream: null, video: null, facing: mobile ? 'environment' : 'user',
                distFt: 10, pos: { x: 0.5, y: 0.45 }, raf: 0, drag: null, devices: 0 };
    var camBtn, camCtl, distIn, distOut, flipBtn, snapBtn, walls, subEl;

    function setupCamera() {
      camBtn = modal.querySelector('.arv-cam');
      camCtl = modal.querySelector('.arv-camctl');
      distIn = modal.querySelector('.arv-dist');
      distOut = modal.querySelector('.arv-dist-out');
      flipBtn = modal.querySelector('.arv-flip');
      snapBtn = modal.querySelector('.arv-snap');
      walls = modal.querySelector('.arv-walls');
      subEl = modal.querySelector('.arv-sub');
      distIn.addEventListener('input', function () {
        cam.distFt = +distIn.value; distOut.textContent = cam.distFt + ' ft';
        subEl.textContent = subText();
        if (!cam.on) render();
      });
      var hasCamera = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
      if (!hasCamera && !mobile) {
        camBtn.hidden = true;                         // no camera API (or not https)
        return;
      }
      // One "View in your room" button: ask permission once, then use real AR on
      // phones that support it, and the live camera view everywhere else.
      var consent = modal.querySelector('.arv-consent');
      var askedOk = false;
      function goRoom() {
        if (hasCamera) { startCamera(); return; }
        note.textContent = 'This browser can’t use the camera here. Try Safari on iPhone or Chrome on Android.';
      }
      camBtn.addEventListener('click', function () {
        if (cam.on) { stopCamera(); return; }
        if (askedOk) { goRoom(); return; }
        consent.hidden = false;
        consent.querySelector('.arv-allow').focus();
      });
      consent.querySelector('.arv-allow').addEventListener('click', function () {
        askedOk = true; consent.hidden = true;
        goRoom();                                     // still inside the tap, as AR requires
      });
      consent.querySelector('.arv-deny').addEventListener('click', function () {
        consent.hidden = true; camBtn.focus();
      });
      if (!hasCamera) return;
      flipBtn.addEventListener('click', function () {
        cam.facing = cam.facing === 'user' ? 'environment' : 'user';
        startCamera();
      });
      snapBtn.addEventListener('click', savePhoto);
      // drag the painting around on the camera image
      canvas.addEventListener('pointerdown', function (e) {
        if (!cam.on) return;
        cam.drag = { id: e.pointerId };
        canvas.setPointerCapture(e.pointerId);
        movePainting(e);
      });
      canvas.addEventListener('pointermove', function (e) { if (cam.drag && cam.drag.id === e.pointerId) movePainting(e); });
      ['pointerup', 'pointercancel'].forEach(function (t) {
        canvas.addEventListener(t, function () { cam.drag = null; });
      });
    }

    function subText() {
      return cam.on ? 'Live camera · drag the painting to move it' : 'As seen standing ' + cam.distFt + ' ft back';
    }

    function movePainting(e) {
      var r = canvas.getBoundingClientRect();
      cam.pos.x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      cam.pos.y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    }

    function startCamera() {
      stopStream();
      camBtn.disabled = true; camBtn.textContent = 'Starting camera…';
      navigator.mediaDevices.getUserMedia({
        video: { facingMode: cam.facing, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false
      }).then(function (stream) {
        if (!modal.classList.contains('open')) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
        cam.stream = stream;
        if (!cam.video) {
          cam.video = document.createElement('video');
          cam.video.setAttribute('playsinline', ''); cam.video.setAttribute('muted', ''); cam.video.muted = true;
          // iPhone Safari may give a black picture from a video that isn't in the page, so keep it in, invisibly
          cam.video.className = 'arv-video';
          panel.appendChild(cam.video);
        }
        cam.video.srcObject = stream;
        return cam.video.play().then(function () {
          cam.on = true;
          camBtn.textContent = 'Back to room view';
          camBtn.setAttribute('aria-pressed', 'true');
          camCtl.hidden = false; walls.hidden = true;
          canvas.classList.add('arv-live');
          subEl.textContent = subText();
          note.textContent = 'Point the camera at your wall and set how far away it is. Sizes are an estimate.';
          return navigator.mediaDevices.enumerateDevices().then(function (list) {
            cam.devices = list.filter(function (d) { return d.kind === 'videoinput'; }).length;
            flipBtn.hidden = cam.devices < 2;
          }, function () {});
        }).then(loop);
      }).catch(function (err) {
        cam.on = false;
        camBtn.textContent = 'View in your room';
        note.textContent = err && err.name === 'NotAllowedError'
          ? 'Camera access was blocked. Allow the camera for this site in your browser settings, then try again.'
          : err && err.name === 'NotFoundError'
            ? 'No camera was found on this device.'
            : 'The camera couldn’t be started.';
      }).then(function () { camBtn.disabled = false; });
    }

    function loop() {
      cancelAnimationFrame(cam.raf);
      var tick = function () {
        if (!cam.on) return;
        render();
        cam.raf = requestAnimationFrame(tick);
      };
      tick();
    }

    function stopStream() {
      cancelAnimationFrame(cam.raf);
      if (cam.stream) cam.stream.getTracks().forEach(function (t) { t.stop(); });
      cam.stream = null;
      if (cam.video) cam.video.srcObject = null;
    }

    function stopCamera() {
      var was = cam.on;
      cam.on = false;
      stopStream();
      if (!camBtn) return;
      camBtn.textContent = 'View in your room';
      camBtn.setAttribute('aria-pressed', 'false');
      camCtl.hidden = true; walls.hidden = false;
      canvas.classList.remove('arv-live');
      subEl.textContent = subText();
      if (was && modal.classList.contains('open')) { note.textContent = ROOM_TIP; render(); prepareAR(); }
    }

    function drawCamera(d) {
      var v = cam.video;
      var dpr = window.devicePixelRatio || 1;
      var cssW = canvas.clientWidth, cssH = canvas.clientHeight;
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
      }
      var ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#111'; ctx.fillRect(0, 0, cssW, cssH);
      if (!v || !v.videoWidth) return;

      // camera image, cropped to fill the frame
      var va = v.videoWidth / v.videoHeight, ca = cssW / cssH, dw, dh;
      if (va > ca) { dh = cssH; dw = cssH * va; } else { dw = cssW; dh = cssW / va; }
      var dx = (cssW - dw) / 2, dy = (cssH - dh) / 2;
      ctx.drawImage(v, dx, dy, dw, dh);

      // the camera's long side covers 2·d·tan(fov/2) inches of wall at distance d
      // (phones held upright give a tall image, so use whichever side is longer)
      var longPx = v.videoWidth >= v.videoHeight ? dw : dh;
      var ppi = longPx / (2 * cam.distFt * 12 * Math.tan(CAM_HFOV / 2));
      var pw = d.w * ppi, ph = d.h * ppi;
      var px = cam.pos.x * cssW - pw / 2, py = cam.pos.y * cssH - ph / 2;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = Math.max(4, 1.5 * ppi);
      ctx.shadowOffsetX = 0.4 * ppi; ctx.shadowOffsetY = 0.8 * ppi;
      ctx.fillStyle = '#222'; ctx.fillRect(px, py, pw, ph);
      ctx.restore();
      var sr = coverRect(img, d.w / d.h);
      ctx.drawImage(img, sr[0], sr[1], sr[2], sr[3], px, py, pw, ph);

      // size label on a dark pill so it reads over any background
      var label = fmt(d.w) + ' × ' + fmt(d.h) + ' · ' + cam.distFt + ' ft away';
      ctx.font = '600 13px system-ui, sans-serif';
      var tw = ctx.measureText(label).width, lx = Math.min(Math.max(8, cam.pos.x * cssW - tw / 2 - 8), cssW - tw - 24);
      var ly = Math.max(8, py - 30);
      ctx.fillStyle = 'rgba(0,0,0,.6)'; roundRect(ctx, lx, ly, tw + 16, 22, 11); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(label, lx + 8, ly + 15);
      canvas.setAttribute('aria-label', readTitle() + ', ' + fmt(d.w) + ' by ' + fmt(d.h) + ', shown on the live camera image');
    }

    function savePhoto() {
      if (!cam.on) return;
      canvas.toBlob(function (b) {
        if (!b) return;
        var a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = readTitle().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') + '-on-my-wall.jpg';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      }, 'image/jpeg', 0.92);
    }

    var lastFocus = null;
    function open() {
      if (!modal) build();
      lastFocus = document.activeElement;
      modal.classList.add('open');
      document.documentElement.classList.add('arv-lock');
      render();
      prepareAR();
      modal.querySelector('.arv-close').focus();
    }
    function close() {
      modal.classList.remove('open');
      stopCamera();
      document.documentElement.classList.remove('arv-lock');
      disposeAR();
      if (lastFocus) lastFocus.focus();
    }
    btn.addEventListener('click', open);
  }

  // Wait for the live shop data (if any) so the wall view uses the database's sizes and photo.
  function start() {
    var shop = window.JCAShop;
    if (shop && shop.ready) shop.ready.then(init, init); else init();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
