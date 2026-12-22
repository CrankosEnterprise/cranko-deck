/* Cranko Deck ESP32 - gera, na interface do PC (canvas), as fontes e os ícones da placa.
   O mesmo resultado vai para o simulador e para o pacote gravado na placa, então os dois ficam iguais. */
(function () {
  'use strict';
  const X = window.XESP; const SPEC = X.SPEC;
  const FAMILY = 'CDMont';

  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  // ---------- fontes ----------
  let fontsP = null;
  function loadFaces() {
    return Promise.all([500, 700].map((w) => document.fonts.load(w + ' 20px ' + FAMILY, 'Aá0'))).catch(() => { /* usa o que houver */ });
  }
  function genFont(spec) {
    const size = spec.size; const font = spec.weight + ' ' + size + 'px ' + FAMILY;
    const N = Math.ceil(size * 2.2) + 8; const c = canvas(N, N); const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.font = font; ctx.textBaseline = 'alphabetic';
    const fm = ctx.measureText('Hg');
    const asc = Math.ceil(fm.fontBoundingBoxAscent || size * 0.97); const desc = Math.ceil(fm.fontBoundingBoxDescent || size * 0.26);
    const ox = Math.floor(size * 0.4); const oy = Math.floor(size * 0.3) + asc;
    const glyphs = [];
    for (const ch of Array.from(spec.chars)) {
      const cp = ch.codePointAt(0); if (cp > 0xFFFF) continue;
      ctx.clearRect(0, 0, N, N); ctx.fillStyle = '#fff'; ctx.font = font; ctx.fillText(ch, ox, oy);
      const adv = Math.max(0, Math.min(255, Math.round(ctx.measureText(ch).width)));
      const d = ctx.getImageData(0, 0, N, N).data;
      let x0 = N; let y0 = N; let x1 = -1; let y1 = -1;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (d[(y * N + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) { glyphs.push({ cp, w: 0, h: 0, xoff: 0, yoff: 0, adv, bits: new Uint8Array(0) }); continue; }
      const w = Math.min(255, x1 - x0 + 1); const h = Math.min(255, y1 - y0 + 1); const stride = (w + 1) >> 1;
      const bits = new Uint8Array(stride * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = d[((y0 + y) * N + x0 + x) * 4 + 3]; const n = Math.round(a * 15 / 255);
        if (n) bits[y * stride + (x >> 1)] |= (x & 1) === 0 ? n << 4 : n;
      }
      glyphs.push({ cp, w, h, xoff: Math.max(-128, Math.min(127, x0 - ox)), yoff: Math.max(-128, Math.min(127, y0 - oy)), adv, bits });
    }
    return { size, asc, desc, glyphs };
  }
  function fonts() {
    if (!fontsP) fontsP = loadFaces().then(() => SPEC.FONTS.map(genFont));
    return fontsP;
  }

  // ---------- ícones ----------
  function toPixels(c) {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const n = c.width * c.height; const out = new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = d[i * 4 + 3]; if (!a) continue;
      const p = ((d[i * 4] >> 3) << 11) | ((d[i * 4 + 1] >> 2) << 5) | (d[i * 4 + 2] >> 3);
      out[i * 3] = p & 255; out[i * 3 + 1] = p >> 8; out[i * 3 + 2] = a;
    }
    return out;
  }
  function drawGlyph(ctx, name, color, s) {
    const g = (window.XD && XD.GLYPHS[name]) || XD.GLYPHS.grid;
    ctx.save(); ctx.scale(s / 24, s / 24);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = color; ctx.fillStyle = color;
    if (g.s) { ctx.lineWidth = 1.9; ctx.stroke(new Path2D(g.s)); }
    if (g.f) { ctx.lineWidth = 1.2; const p = new Path2D(g.f); ctx.fill(p); if (!g.n) ctx.stroke(p); }
    ctx.restore();
  }
  function cloud(ctx, x, y, w, col) {
    ctx.fillStyle = col; ctx.beginPath();
    ctx.arc(x + w * 0.3, y + w * 0.36, w * 0.2, Math.PI * 0.5, Math.PI * 1.5);
    ctx.arc(x + w * 0.5, y + w * 0.22, w * 0.24, Math.PI, Math.PI * 1.85);
    ctx.arc(x + w * 0.74, y + w * 0.38, w * 0.18, Math.PI * 1.4, Math.PI * 0.5);
    ctx.closePath(); ctx.fill();
  }
  function sun(ctx, cx, cy, r, col) {
    ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5, r * 0.22); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8); ctx.lineTo(cx + Math.cos(a) * r * 1.05, cy + Math.sin(a) * r * 1.05); ctx.stroke(); }
  }
  function moon(ctx, cx, cy, r, col) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(cx + r * 0.45, cy - r * 0.35, r * 0.85, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  function drawWeather(ctx, kind, s) {
    const night = /-n$/.test(kind); const k = kind.replace(/-n$/, '');
    const SUN = '#FFC83D'; const MOON = '#F2E3A6'; const CLOUD = '#E6E9EF'; const DARK = '#9AA3B2'; const RAIN = '#5AC8FA';
    const lines = (n, col, dy, slant) => { ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5, s * 0.06); ctx.lineCap = 'round'; for (let i = 0; i < n; i++) { const x = s * (0.32 + i * 0.18); ctx.beginPath(); ctx.moveTo(x, s * dy); ctx.lineTo(x - s * slant, s * (dy + 0.16)); ctx.stroke(); } };
    if (k === 'clear') { if (night) moon(ctx, s / 2, s / 2, s * 0.34, MOON); else sun(ctx, s / 2, s / 2, s * 0.42, SUN); return; }
    if (k === 'partly') { if (night) moon(ctx, s * 0.62, s * 0.32, s * 0.22, MOON); else sun(ctx, s * 0.64, s * 0.32, s * 0.26, SUN); cloud(ctx, 0, s * 0.3, s * 0.9, CLOUD); return; }
    const dark = k === 'storm' || k === 'rain';
    cloud(ctx, s * 0.05, s * 0.12, s * 0.9, dark ? DARK : CLOUD);
    if (k === 'drizzle') lines(3, RAIN, 0.64, 0.03);
    if (k === 'rain') lines(3, RAIN, 0.64, 0.08);
    if (k === 'snow') { ctx.fillStyle = '#FFFFFF'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(s * (0.32 + i * 0.18), s * (0.72 + (i % 2) * 0.08), s * 0.05, 0, Math.PI * 2); ctx.fill(); } }
    if (k === 'fog') { ctx.strokeStyle = CLOUD; ctx.lineWidth = Math.max(1.5, s * 0.06); ctx.lineCap = 'round'; for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.moveTo(s * 0.18, s * (0.7 + i * 0.12)); ctx.lineTo(s * 0.82, s * (0.7 + i * 0.12)); ctx.stroke(); } }
    if (k === 'storm') { ctx.fillStyle = '#FFD60A'; ctx.beginPath(); ctx.moveTo(s * 0.52, s * 0.56); ctx.lineTo(s * 0.38, s * 0.78); ctx.lineTo(s * 0.5, s * 0.78); ctx.lineTo(s * 0.42, s * 0.98); ctx.lineTo(s * 0.64, s * 0.7); ctx.lineTo(s * 0.52, s * 0.7); ctx.lineTo(s * 0.6, s * 0.56); ctx.closePath(); ctx.fill(); }
  }
  function loadImg(src) { return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }); }

  // Analisa a imagem: área sem as margens transparentes, quanto dela é opaca e a cor predominante da borda
  function analyze(im) {
    const k = Math.min(1, 96 / Math.max(im.width, im.height)); const w = Math.max(1, Math.round(im.width * k)); const h = Math.max(1, Math.round(im.height * k));
    const c = canvas(w, h); const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(im, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data; const al = (x, y) => d[(y * w + x) * 4 + 3];
    let x0 = w; let y0 = h; let x1 = -1; let y1 = -1; let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (al(x, y) > 100) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    const bins = new Map(); let tot = 0;
    const add = (x, y) => { const o = (y * w + x) * 4; const key = (d[o] >> 5) << 6 | (d[o + 1] >> 5) << 3 | d[o + 2] >> 5; const b = bins.get(key) || [0, 0, 0, 0]; b[0]++; b[1] += d[o]; b[2] += d[o + 1]; b[3] += d[o + 2]; bins.set(key, b); tot++; };
    // um pouco para dentro da borda, para não pegar o serrilhado nem um contorno fino
    const inset = Math.max(1, Math.round(Math.min(x1 - x0, y1 - y0) * 0.04));
    for (let y = y0; y <= y1; y++) { let a = x0; while (a <= x1 && al(a, y) < 200) a++; let b = x1; while (b >= x0 && al(b, y) < 200) b--; if (b - a > inset * 2) { add(a + inset, y); add(b - inset, y); } }
    for (let x = x0; x <= x1; x++) { let a = y0; while (a <= y1 && al(x, a) < 200) a++; let b = y1; while (b >= y0 && al(x, b) < 200) b--; if (b - a > inset * 2) { add(x, a + inset); add(x, b - inset); } }
    let best = null; for (const b of bins.values()) if (!best || b[0] > best[0]) best = b;
    return { x: x0 / k, y: y0 / k, w: Math.min(im.width, (x1 - x0 + 1) / k), h: Math.min(im.height, (y1 - y0 + 1) / k), solid: n / ((x1 - x0 + 1) * (y1 - y0 + 1)),
      edge: best && best[0] / tot >= 0.4 ? 'rgb(' + [1, 2, 3].map((i) => Math.round(best[i] / best[0])).join(',') + ')' : '' };
  }
  // Imagem no botão inteiro. Ícone quadrado (mesmo com cantos redondos) cobre tudo e os cantos vazios recebem a cor da borda dele;
  // redondo aparece inteiro sobre essa cor; logotipo solto (ou borda de várias cores) aparece inteiro sobre a cor do botão.
  function drawFill(ctx, im, q) {
    const { w, h } = q; const r = Math.min(q.r, w / 2, h / 2);
    ctx.save(); ctx.beginPath(); ctx.roundRect(0, 0, w, h, r); ctx.clip();
    const a = im && analyze(im); const cover = a && a.solid >= 0.9;
    ctx.fillStyle = (a && a.solid >= 0.7 && a.edge) || q.c || '#2C2F36'; ctx.fillRect(0, 0, w, h);
    if (a) {
      const pad = cover ? 0 : a.solid >= 0.7 ? 1 : Math.round(Math.min(w, h) * 0.1);
      const k = (cover ? Math.max : Math.min)((w - pad * 2) / a.w, (h - pad * 2) / a.h); const dw = a.w * k; const dh = a.h * k;
      ctx.drawImage(im, a.x, a.y, a.w, a.h, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }
    if (q.sc) { const y = Math.max(0, h - q.sc); const g = ctx.createLinearGradient(0, y, 0, h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,.6)'); g.addColorStop(1, 'rgba(0,0,0,.8)'); ctx.fillStyle = g; ctx.fillRect(0, y, w, h - y); }
    ctx.restore();
  }

  const cache = new Map();
  async function rasterIcon(req) {
    const hit = cache.get(req.key); if (hit) return Object.assign({ id: req.id }, hit);
    const s = req.s; const cw = req.w || s; const ch = req.h || s; const c = canvas(cw, ch); const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    if (req.k === 'g') drawGlyph(ctx, req.v, req.c || '#FFFFFF', s);
    else if (req.k === 'w') drawWeather(ctx, req.v, s);
    else if (req.k === 'e') { ctx.font = Math.round(s * 0.82) + 'px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(req.v, s / 2, s / 2 + s * 0.04); }
    else if (req.k === 'm' && req.w) drawFill(ctx, await loadImg(req.v), req);
    else if (req.k === 'm') {
      const im = await loadImg(req.v);
      if (im) { const r = Math.min(s / im.width, s / im.height); const w = im.width * r; const h = im.height * r; ctx.drawImage(im, (s - w) / 2, (s - h) / 2, w, h); }
    }
    const v = { w: cw, h: ch, data: toPixels(c) };
    if (cache.size > 600) cache.clear();
    cache.set(req.key, v);
    return Object.assign({ id: req.id }, v);
  }
  async function icons(reqs) { const out = []; for (const r of reqs) out.push(await rasterIcon(r)); return out; }

  // monta tudo: fontes + ícones -> pacote binário + recursos para o rasterizador
  async function assets(layout) {
    const [f, ic] = await Promise.all([fonts(), icons(layout.icons)]);
    const pack = X.buildPack(f, ic);
    const parsed = X.parsePack(pack);
    return { pack, fonts: parsed.fonts, icons: parsed.icons, hash: parsed.hash, size: pack.length };
  }

  X.assetgen = { fonts, rasterIcon, assets };
})();
