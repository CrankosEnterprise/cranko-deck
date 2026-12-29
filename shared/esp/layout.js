/* Cranko Deck ESP32 - monta cada página da placa como lista de desenho + áreas de toque.
   Roda no processo principal (para enviar à placa) e na interface (simulador). Saída:
     { pages:[{id,name,type,hidden,items,hits}], saver:{items}, offline:{items}, icons:[pedidos], accent, theme }
   Ícones são pedidos ({k:'g'|'e'|'m'|'w', v, c, s}) e viram bitmaps no pacote enviado à placa.
   Imagem que preenche o botão: {k:'m', v, c(fundo), w, h, r(cantos), sc(altura do escurecido para o nome)}. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./spec'));
  else root.XESP = Object.assign(root.XESP || {}, factory(root.XESP.SPEC));
})(typeof self !== 'undefined' ? self : this, function (SPEC) {
  'use strict';
  const W = SPEC.W; const H = SPEC.H;
  const LH = [13, 15, 18, 20, 25, 35, 49, 68];   // altura de linha aproximada de cada fonte (caixa do texto)
  const WX_KINDS = ['clear', 'clear-n', 'partly', 'partly-n', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm'];

  // ---------- cores ----------
  function parse(c) { const n = parseInt(String(c || '#000000').slice(1), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function toHex(r, g, b) { const f = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'); return ('#' + f(r) + f(g) + f(b)).toUpperCase(); }
  function shade(c, k) { const [r, g, b] = parse(c); return k >= 0 ? toHex(r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k) : toHex(r * (1 + k), g * (1 + k), b * (1 + k)); }
  function lum(c) { const [r, g, b] = parse(c); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }
  function hexOk(c) { return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c); }

  // ---------- registro de ícones ----------
  function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); }
  function Icons() { this.byKey = new Map(); this.list = []; }
  Icons.prototype.id = function (req) {
    const key = req.k + '|' + (req.k === 'm' ? fnv(req.v) + ':' + req.v.length : req.v) + '|' + (req.c || '') + '|' + (req.w ? req.w + 'x' + req.h + 'r' + req.r + 'n' + req.sc : req.s);
    let id = this.byKey.get(key);
    if (!id) { id = this.list.length + 1; this.byKey.set(key, id); this.list.push(Object.assign({ id, key }, req)); }
    return id;
  };

  // ---------- tema efetivo ----------
  function themeOf(esp) {
    const base = SPEC.THEMES[esp.theme] || SPEC.THEMES.dark; const st = esp.style || {};
    const t = Object.assign({}, base);
    if (hexOk(st.accent)) t.accent = st.accent;
    if (hexOk(st.bg)) { t.bg = st.bg; t.bg2 = st.bg2 && hexOk(st.bg2) ? st.bg2 : st.bg; }
    if (hexOk(st.text)) t.text = st.text;
    if (st.tile && st.tile !== 'auto') t.tile = st.tile;
    if (Number.isFinite(st.radius) && st.radius >= 0) t.radius = st.radius;
    return t;
  }

  // ---------- áreas ----------
  function frameArea(esp, dots) {
    const top = esp.status && esp.status.on !== false ? SPEC.STATUS_H : 0;
    const bot = dots ? SPEC.DOTS_H + 6 : 0;
    return { x: SPEC.PAD, y: top + SPEC.PAD, w: W - 2 * SPEC.PAD, h: H - top - SPEC.PAD - Math.max(SPEC.PAD, bot) };
  }
  function cells(a, cols, rows, gap) {
    const out = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x0 = Math.floor(c * (a.w + gap) / cols); const x1 = Math.floor((c + 1) * (a.w + gap) / cols) - gap;
      const y0 = Math.floor(r * (a.h + gap) / rows); const y1 = Math.floor((r + 1) * (a.h + gap) / rows) - gap;
      out.push({ x: a.x + x0, y: a.y + y0, w: x1 - x0, h: y1 - y0 });
    }
    return out;
  }

  // ---------- peças comuns ----------
  function background(t, page) {
    const c = hexOk(page && page.bg) ? page.bg : t.bg; const c2 = hexOk(page && page.bg) ? page.bg : t.bg2;
    return { k: 'r', x: 0, y: 0, w: W, h: H, c, c2 };
  }
  function statusBar(esp, t, page) {
    const s = esp.status || {}; if (s.on === false) return [];
    const it = [{ k: 'r', x: 0, y: 0, w: W, h: SPEC.STATUS_H, c: t.status }];
    const part = (what) => ({ time: '{time.hm}', page: page.name, cpu: 'CPU {hw.cpu.t}', ram: 'RAM {hw.ram.t}', link: '{link.kind}', weather: '{wx.temp.t} {wx.place}', date: '{time.date}', none: '' })[what] || '';
    it.push({ k: 't', x: 6, y: 0, w: 96, h: SPEC.STATUS_H, f: 1, c: t.text, al: 0, v: part(s.left || 'time') });
    it.push({ k: 't', x: 100, y: 0, w: 120, h: SPEC.STATUS_H, f: 1, c: t.muted, al: 1, v: part(s.center || 'page'), nif: 'alert' });
    it.push({ k: 't', x: 100, y: 0, w: 120, h: SPEC.STATUS_H, f: 1, c: t.warn, al: 1, v: '{alert}', if: 'alert' });
    const right = s.right || 'cpu';
    it.push({ k: 't', x: W - 6 - 96, y: 0, w: 96 - (right === 'link' ? 0 : 34), h: SPEC.STATUS_H, f: 1, c: t.text, al: 2, v: right === 'link' ? '' : part(right) });
    it.push({ k: 't', x: W - 6 - 30, y: 0, w: 30, h: SPEC.STATUS_H, f: 0, c: t.accent, al: 2, v: '{link.kind}' });
    return it;
  }
  function dotsBar(t, idx, n) {
    if (n < 2 || idx < 0) return [];
    const d = 5; const gap = 5; const tw = n * d + (n - 1) * gap; const x0 = (W - tw) >> 1; const y = H - SPEC.DOTS_H - 2;
    const it = [];
    for (let i = 0; i < n; i++) it.push({ k: 'r', x: x0 + i * (d + gap), y, w: d, h: d, r: 3, c: i === idx ? t.accent : t.muted, a: i === idx ? 255 : 110 });
    return it;
  }
  function textColorOn(c) { return lum(c) > 0.72 ? '#14161B' : '#FFFFFF'; }

  // botão / atalho
  function tile(ctx, b, box, i, page, opts) {
    const { t, icons, esp } = ctx; const st = esp.style || {};
    const items = []; const bs = b.style || {};
    const r = Math.min(bs.radius >= 0 ? bs.radius : opts.radius >= 0 ? opts.radius : t.radius, box.w >> 1, box.h >> 1);
    const col = hexOk(b.color) ? b.color : t.accent;
    const tileStyle = (b.style && b.style.tile && b.style.tile !== 'auto') ? b.style.tile : t.tile;
    const fillOf = (cc) => {
      if (tileStyle === 'outline') return { c: t.surface, bw: Math.max(1, t.border || 2), bc: cc };
      if (tileStyle === 'gradient') return { c: shade(cc, 0.16), c2: shade(cc, -0.22) };
      return { c: cc };
    };
    const base = Object.assign({ k: 'r', x: box.x, y: box.y, w: box.w, h: box.h, r }, fillOf(col));
    const stateKey = b.stateFrom ? 'st.' + b.id : (b.toggle ? 'tg.' + b.id : '');
    if (stateKey) { const c2 = hexOk(b.color2) ? b.color2 : t.ok; const f2 = fillOf(c2); base.s = stateKey; base.alt = { c: f2.c, c2: f2.c2 || f2.c, bc: f2.bc }; if (!f2.c2) base.alt.c2 = f2.c; }
    const showLabel = (opts.labels !== false) && st.labels !== false && b.showLabel !== false && !!b.label;
    const lf = SPEC.LABEL_FONT[(b.style && b.style.labelSize) || st.labelSize || opts.labelSize || 'md'] ?? 1;
    const lh = showLabel ? LH[lf] : 0;
    const scale = SPEC.ICON_SCALE[(b.style && b.style.iconSize) || st.iconSize || opts.iconSize || 'md'] || 58;
    const ih = box.h - lh - (showLabel ? 4 : 0);
    let s = Math.floor(Math.min(box.w, ih) * scale / 100); if (s < 10) s = 10; if (s > 96) s = 96;
    const glyphColor = tileStyle === 'outline' ? col : (hexOk(b.style && b.style.iconColor) ? b.style.iconColor : textColorOn(col));
    const ic = b.icon || { type: 'glyph', value: 'grid' };
    const req = ic.type === 'image' ? { k: 'm', v: ic.value, s } : ic.type === 'emoji' ? { k: 'e', v: ic.value, s } : { k: 'g', v: ic.value || 'grid', c: glyphColor, s };
    const ix = box.x + ((box.w - s) >> 1); const iy = box.y + (showLabel ? 3 + ((ih - s) >> 1) : ((box.h - s) >> 1));
    // imagem no botão inteiro: os cantos e o fundo já vão desenhados no bitmap, então a placa só o copia
    const fill = ic.type === 'image' && (bs.fill === 'on' || (bs.fill !== 'off' && !!opts.fill));
    if (fill) {
      const full = { k: 'i', x: box.x, y: box.y, id: icons.id({ k: 'm', v: ic.value, c: col, w: box.w, h: box.h, r, sc: showLabel ? lh + 12 : 0 }) };
      if (stateKey && b.icon2) {   // ativo com outro símbolo: volta ao botão comum
        items.push(Object.assign(base, { if: stateKey }), Object.assign(full, { nif: stateKey }), { k: 'i', x: ix, y: iy, id: icons.id({ k: 'g', v: b.icon2, c: glyphColor, s }), if: stateKey });
      } else {
        items.push(full);
        if (stateKey) items.push({ k: 'r', x: box.x, y: box.y, w: box.w, h: box.h, r, c: '#000000', o: 1, bw: 3, bc: hexOk(b.color2) ? b.color2 : t.ok, if: stateKey });
      }
    } else {
      items.push(base);
      const icItem = { k: 'i', x: ix, y: iy, id: icons.id(req) };
      if (b.icon2 && stateKey) icItem.s = stateKey, icItem.alt = { id: icons.id({ k: 'g', v: b.icon2, c: glyphColor, s }) };
      items.push(icItem);
    }
    if (showLabel) {
      const lc = fill ? (hexOk(bs.textColor) ? bs.textColor : '#FFFFFF') : tileStyle === 'outline' ? t.text : (hexOk(b.style && b.style.textColor) ? b.style.textColor : textColorOn(col));
      const li = { k: 't', x: box.x + 3, y: box.y + box.h - lh - 2, w: box.w - 6, h: lh, f: lf, c: lc, al: 1, v: b.label };
      if (stateKey && b.label2) { li.s = stateKey; li.alt = { v: b.label2 }; }
      items.push(li);
    }
    let hit;
    const a = b.action || { type: 'none' };
    if (a.type === 'page') hit = { t: 'page', p: a.page };
    else hit = { t: 'press', i };
    Object.assign(hit, { x: box.x, y: box.y, w: box.w, h: box.h, r });
    if (b.confirm && a.type !== 'page') hit.cf = b.label || 'Executar ação';
    if (b.toggle && !b.stateFrom) hit.tg = 'tg.' + b.id;
    if (b.action2 && b.action2.type && b.action2.type !== 'none') hit.lg = 1;
    if (a.type === 'none' && !hit.lg) hit = null;
    return { items, hit };
  }

  // ---------- pastas ----------
  // pasta = página oculta de botões ou apps. Volta para a página que tem o botão que a abre
  // (a primeira visível que tiver; senão qualquer uma), ou para a primeira página visível.
  function folderParent(esp, page) {
    const pages = esp.pages || []; let any = '';
    for (const p of pages) {
      if (p === page || !(p.buttons || []).some((b) => b && b.action && b.action.type === 'page' && b.action.page === page.id)) continue;
      if (!p.hidden) return p.id; if (!any) any = p.id;
    }
    if (any) return any;
    const v = pages.find((p) => !p.hidden && p !== page); return v ? v.id : '';
  }
  const FOLDER_H = 24;
  function hasFolderBar(page) { return !!page && page.hidden && (page.type === 'buttons' || page.type === 'apps') && (page.opts || {}).back !== false; }
  // área dos botões de uma pasta: a faixa de cima fica para o "Voltar"
  function folderArea(page, area) { return hasFolderBar(page) ? { x: area.x, y: area.y + FOLDER_H + SPEC.GAP, w: area.w, h: area.h - FOLDER_H - SPEC.GAP } : area; }
  function folderBar(ctx, page, area) {
    const { t, icons, esp } = ctx; const items = []; const hits = [];
    const parent = folderParent(esp, page); const r = Math.min(t.radius, 12); const bw = 84; const s = 14;
    items.push({ k: 'r', x: area.x, y: area.y, w: bw, h: FOLDER_H, r, c: t.surface });
    items.push({ k: 'i', x: area.x + 8, y: area.y + ((FOLDER_H - s) >> 1), id: icons.id({ k: 'g', v: 'back', c: t.text, s }) });
    items.push({ k: 't', x: area.x + 26, y: area.y, w: bw - 30, h: FOLDER_H, f: 1, c: t.text, al: 0, v: 'Voltar' });
    // o nome só aparece aqui se a barra de status ainda não mostra o nome da página
    const st = esp.status || {}; const shown = st.on !== false && [st.left || 'time', st.center || 'page', st.right || 'cpu'].includes('page');
    if (!shown) items.push({ k: 't', x: area.x + bw + 8, y: area.y, w: area.w - bw - 10, h: FOLDER_H, f: 2, c: t.muted, al: 2, v: page.name });
    if (parent) hits.push({ t: 'page', p: parent, x: area.x, y: area.y, w: bw, h: FOLDER_H, r });
    return { items, hits };
  }

  // ---------- páginas ----------
  function pageButtons(ctx, page, area0) {
    const o = page.opts || {}; const g = ctx.esp.grid || { cols: 4, rows: 3 };
    const apps = page.type === 'apps';
    const cols = o.cols || (apps ? 4 : g.cols); const rows = o.rows || (apps ? 2 : g.rows);
    const area = folderArea(page, area0);
    const boxes = cells(area, cols, rows, SPEC.GAP); const items = []; const hits = [];
    if (hasFolderBar(page)) { const fb = folderBar(ctx, page, area0); items.push(...fb.items); hits.push(...fb.hits); }
    const list = page.buttons || [];
    boxes.forEach((box, i) => {
      const b = list[i]; if (!b) return;
      const r = tile(ctx, b, box, i, page, apps ? { iconSize: 'lg', labelSize: 'sm', fill: o.fill, radius: o.radius, labels: o.labels } : {});
      items.push(...r.items); if (r.hit) hits.push(r.hit);
    });
    return { items, hits };
  }

  function pageClock(ctx, page, a) {
    const { t } = ctx; const o = page.opts || {}; const col = hexOk(o.color) ? o.color : t.text;
    const tmpl = o.template || 'big'; const items = [];
    const hm = o.h24 === false ? '{time.hm12}' : '{time.hm}';
    const cy = a.y + (a.h >> 1);
    if (tmpl === 'minimal') {
      items.push({ k: 't', x: a.x + 8, y: a.y + a.h - 60, w: a.w - 16, h: 56, f: 6, c: col, al: 0, v: o.seconds ? (o.h24 === false ? '{time.hms12}' : '{time.hms}') : hm });
      items.push({ k: 't', x: a.x + 10, y: a.y + a.h - 82, w: a.w - 20, h: 20, f: 2, c: t.muted, al: 0, v: '{time.date}' });
      if (o.h24 === false) items.push({ k: 't', x: a.x + 8, y: a.y + a.h - 60, w: a.w - 16, h: 56, f: 3, c: t.muted, al: 2, v: '{time.ampm}' });
    } else if (tmpl === 'weather') {
      items.push({ k: 't', x: a.x, y: a.y + 4, w: a.w, h: 56, f: 6, c: col, al: 1, v: hm });
      items.push({ k: 't', x: a.x, y: a.y + 60, w: a.w, h: 20, f: 2, c: t.muted, al: 1, v: '{time.date}' });
      const W_ = { if: 'wx.temp.t' };
      items.push(Object.assign({ k: 'r', x: a.x + 10, y: a.y + a.h - 66, w: a.w - 20, h: 58, r: 14, c: t.surface }, W_));
      items.push(Object.assign(wxIcon(ctx, a.x + 22, a.y + a.h - 61, 48, 'wx.kind'), W_));
      items.push(Object.assign({ k: 't', x: a.x + 78, y: a.y + a.h - 64, w: 90, h: 54, f: 5, c: t.text, al: 0, v: '{wx.temp.t}' }, W_));
      items.push(Object.assign({ k: 't', x: a.x + 160, y: a.y + a.h - 62, w: a.w - 180, h: 24, f: 1, c: t.text, al: 2, v: '{wx.desc}' }, W_));
      items.push(Object.assign({ k: 't', x: a.x + 160, y: a.y + a.h - 38, w: a.w - 180, h: 24, f: 0, c: t.muted, al: 2, v: '{wx.mm.t}' }, W_));
    } else {
      const big = o.seconds ? 6 : 7;
      items.push({ k: 't', x: a.x, y: cy - 52, w: a.w, h: 72, f: big, c: col, al: 1, v: o.seconds ? (o.h24 === false ? '{time.hms12}' : '{time.hms}') : hm });
      if (o.h24 === false) items.push({ k: 't', x: a.x, y: cy + 16, w: a.w, h: 20, f: 3, c: t.accent, al: 1, v: '{time.ampm}' });
      if (o.date !== false) {
        items.push({ k: 't', x: a.x, y: cy + 22 + (o.h24 === false ? 16 : 0), w: a.w, h: 22, f: 3, c: t.text, al: 1, v: '{time.dow}' });
        items.push({ k: 't', x: a.x, y: cy + 44 + (o.h24 === false ? 16 : 0), w: a.w, h: 18, f: 2, c: t.muted, al: 1, v: '{time.dm}' });
      }
    }
    return { items, hits: [] };
  }

  function wxIcon(ctx, x, y, s, key) {
    const map = {}; for (const k of WX_KINDS) map[k] = ctx.icons.id({ k: 'w', v: k, s });
    return { k: 'i', x, y, v: key, map };
  }
  function pageWeather(ctx, page, a) {
    const { t } = ctx; const o = page.opts || {}; const items = [];
    items.push(wxIcon(ctx, a.x + 10, a.y + 4, 56, 'wx.kind'));
    items.push({ k: 't', x: a.x + 76, y: a.y + 2, w: 120, h: 50, f: 6, c: t.text, al: 0, v: '{wx.temp.t}' });
    items.push({ k: 't', x: a.x + 190, y: a.y + 4, w: a.w - 190, h: 18, f: 2, c: t.text, al: 2, v: '{wx.place}' });
    items.push({ k: 't', x: a.x + 160, y: a.y + 22, w: a.w - 160, h: 16, f: 1, c: t.muted, al: 2, v: '{wx.desc}' });
    items.push({ k: 't', x: a.x + 160, y: a.y + 38, w: a.w - 160, h: 16, f: 1, c: t.muted, al: 2, v: '{wx.mm.t}' });
    items.push({ k: 't', x: a.x + 76, y: a.y + 50, w: a.w - 76, h: 16, f: 0, c: t.muted, al: 0, v: '{wx.extra.t}' });
    const by = a.y + 74; const bh = a.h - 74; const n = o.mode === 'daily' ? 4 : 5;
    const boxes = cells({ x: a.x, y: by, w: a.w, h: bh }, n, 1, 5);
    boxes.forEach((b, i) => {
      const p = o.mode === 'daily' ? 'wx.d' + i : 'wx.h' + i;
      items.push({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 10, c: t.surface });
      items.push({ k: 't', x: b.x, y: b.y + 3, w: b.w, h: 16, f: 1, c: t.muted, al: 1, v: '{' + p + '.lbl}' });
      const s = Math.min(32, b.h - 44);
      items.push(wxIcon(ctx, b.x + ((b.w - s) >> 1), b.y + 20 + Math.max(0, (b.h - 42 - s) >> 1), s, p + '.kind'));
      items.push({ k: 't', x: b.x, y: b.y + b.h - 20, w: b.w, h: 18, f: o.mode === 'daily' ? 1 : 2, c: t.text, al: 1, v: '{' + p + '.t}' });
    });
    return { items, hits: [] };
  }

  const HW_LABEL = { cpu: 'CPU', gpu: 'GPU', ram: 'RAM', vram: 'VRAM', cpuTemp: 'Temp. CPU', gpuTemp: 'Temp. GPU', netDown: 'Download', netUp: 'Upload',
    cpuClk: 'Clock CPU', gpuClk: 'Clock GPU', gpuPower: 'Consumo GPU', gpuFan: 'Ventoinha GPU', ramGb: 'RAM usada', cores: 'Núcleos', uptime: 'Ligado há' };
  const HW_COLOR = { cpu: '#0A84FF', gpu: '#30D158', ram: '#BF5AF2', vram: '#64D2FF', cpuTemp: '#FF9F0A', gpuTemp: '#FF375F', netDown: '#22D3EE', netUp: '#5E5CE6',
    cpuClk: '#5AC8FA', gpuClk: '#34C759', gpuPower: '#FFD60A', gpuFan: '#8E8EF5', ramGb: '#DA8FFF', cores: '#0A84FF', uptime: '#A2A9B8' };
  // largura aproximada do rótulo (fonte 1, 12 px) para o nome do processador/placa vir logo depois
  const HW_LW = { cpu: 30, gpu: 30, ram: 32, vram: 38, cpuTemp: 66, gpuTemp: 66, netDown: 66, netUp: 50, cpuClk: 64, gpuClk: 64, gpuPower: 86, gpuFan: 94, ramGb: 66, cores: 54, uptime: 62 };
  const HW_GPU = { gpu: 1, gpuTemp: 1, vram: 1, gpuClk: 1, gpuPower: 1, gpuFan: 1 };
  const HW_NOBAR = { uptime: 1 };   // não é porcentagem de nada: sem barra nem gráfico
  // uso de cada núcleo: 8 barrinhas em pé (as que o processador não tem ficam escondidas)
  function coreBars(x, y, w, h, c, bg) {
    const n = 8; const gap = w >= 120 ? 4 : 2; const bw = Math.max(3, Math.floor((w - gap * (n - 1)) / n)); const items = [];
    for (let i = 0; i < n; i++) items.push({ k: 'b', x: x + i * (bw + gap), y, w: bw, h, r: Math.min(3, bw >> 1), c, bg, v: 'hw.core.' + i + '.p', vert: 1, if: 'hw.core.' + i + '.on' });
    return items;
  }
  // linhas da página: cada medida de placa de vídeo vira uma (principal ou segunda) ou duas ("as duas", uma em cada barra).
  // O nome aparece ao lado de CPU e GPU (na RAM, o usado de total e a velocidade dos pentes); com as duas placas, também nas outras medidas de GPU, para saber qual é qual.
  function hwRows(o, ms) {
    const sel = o.gpu === 'both' ? 'both' : Number(o.gpu) === 1 ? 1 : 0; const rows = [];
    ms.forEach((m) => {
      if (!HW_GPU[m]) { const nm = m === 'cpu' || m === 'ram' ? 'hw.' + m : null; rows.push({ m, k: m, name: nm && nm + '.name', clk: nm, alt: false }); return; }
      const one = (i) => ({ m, k: i ? m + '2' : m, name: m === 'gpu' || sel === 'both' ? (i ? 'hw.gpu2.name' : 'hw.gpu.name') : null, clk: m === 'gpu' ? (i ? 'hw.gpu2' : 'hw.gpu') : null, alt: !!i });
      if (sel === 'both') rows.push(one(0), one(1)); else rows.push(one(sel));
    });
    return rows;
  }
  function pageHardware(ctx, page, a) {
    const { t } = ctx; const o = page.opts || {}; const items = [];
    const ms = (Array.isArray(o.metrics) && o.metrics.length ? o.metrics : ['cpu', 'gpu', 'ram', 'cpuTemp']).filter((m) => HW_LABEL[m]);
    const rows = hwRows(o, ms);
    const tmpl = o.template || 'bars';
    // a segunda placa usa um tom mais claro da mesma cor
    const colOf = (r) => { const c = o.mono ? t.accent : HW_COLOR[r.m]; return r.alt ? shade(c, 0.4) : c; };
    if (tmpl === 'graphs') {
      const list = rows.slice(0, 4); const g = list.length <= 2 ? [list.length, 1] : [2, 2];
      cells(a, g[0], g[1], 6).forEach((b, i) => {
        const r = list[i]; if (!r) return;
        items.push({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 10, c: t.surface });
        if (r.m === 'cores') items.push(...coreBars(b.x + 8, b.y + 32, b.w - 16, b.h - 38, colOf(r), t.bg));
        else if (!HW_NOBAR[r.m]) items.push({ k: 'g', x: b.x + 4, y: b.y + 30, w: b.w - 8, h: b.h - 34, c: colOf(r), v: 'hw.' + r.k + '.h', fa: 60 });
        items.push({ k: 't', x: b.x + 8, y: b.y + 4, w: b.w - 16, h: 14, f: 0, c: t.muted, al: 0, v: HW_LABEL[r.m] });
        if (r.name) items.push({ k: 't', x: b.x + 8, y: b.y + 17, w: Math.max(20, b.w - 80), h: 12, f: 0, c: t.text, al: 0, v: '{' + r.name + '}' });
        // clock numa linha própria, por cima do topo do gráfico (a caixa é estreita demais para ir junto do nome)
        if (r.clk) items.push({ k: 't', x: b.x + 8, y: b.y + 30, w: b.w - 16, h: 12, f: 0, c: t.muted, al: 0, v: '{' + r.clk + '.clk}' });
        items.push({ k: 't', x: b.x + 8, y: b.y + 4, w: b.w - 16, h: 26, f: 4, c: t.text, al: 2, v: '{hw.' + r.k + '.t}' });
      });
    } else if (tmpl === 'big') {
      const list = rows.slice(0, 3);
      cells(a, list.length, 1, 6).forEach((b, i) => {
        const r = list[i]; const k = r.k;
        items.push({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 12, c: t.surface });
        items.push({ k: 't', x: b.x, y: b.y + 14, w: b.w, h: 18, f: 2, c: t.muted, al: 1, v: HW_LABEL[r.m] });
        if (r.name) items.push({ k: 't', x: b.x + 4, y: b.y + 33, w: b.w - 8, h: 14, f: 0, c: t.text, al: 1, v: '{' + r.name + '}' });
        if (r.clk) items.push({ k: 't', x: b.x + 4, y: b.y + 47, w: b.w - 8, h: 14, f: 0, c: t.muted, al: 1, v: '{' + r.clk + '.clk}' });
        if (r.m === 'cores') { items.push(...coreBars(b.x + 12, b.y + 52, b.w - 24, b.h - 66, colOf(r), t.bg)); return; }
        items.push({ k: 't', x: b.x + 2, y: b.y + (b.h >> 1) - 22, w: b.w - 4, h: 44, f: list.length > 2 ? 5 : 6, c: colOf(r), al: 1, v: '{hw.' + k + '.n}' });
        items.push({ k: 't', x: b.x, y: b.y + (b.h >> 1) + 22, w: b.w, h: 18, f: 2, c: t.muted, al: 1, v: '{hw.' + k + '.u}' });
        if (!HW_NOBAR[r.m]) items.push({ k: 'b', x: b.x + 12, y: b.y + b.h - 18, w: b.w - 24, h: 6, r: 3, c: colOf(r), bg: t.bg, v: 'hw.' + k + '.p' });
      });
    } else {
      const list = rows.slice(0, 6); const rh = Math.floor(a.h / list.length);
      list.forEach((r, i) => {
        const y = a.y + i * rh; const lw = HW_LW[r.m] || 60;
        items.push({ k: 't', x: a.x + 4, y, w: 110, h: rh - 8, f: 1, c: t.muted, al: 0, v: HW_LABEL[r.m] });
        // nome depois do rótulo, sem invadir o valor à direita (o firmware corta com "…" se não couber)
        if (r.name) items.push({ k: 't', x: a.x + 8 + lw, y, w: a.w - lw - 84, h: rh - 8, f: 1, c: t.text, al: 0, v: '{' + r.name + '}' + (r.clk ? '{' + r.clk + '.clks}' : '') });
        if (r.m === 'cores') { items.push(...coreBars(a.x + 8 + lw + 8, y + 2, a.w - lw - 24, rh - 8, colOf(r), t.surface)); return; }
        items.push({ k: 't', x: a.x + 110, y, w: a.w - 114, h: rh - 8, f: rh > 34 ? 4 : 3, c: t.text, al: 2, v: '{hw.' + r.k + '.t}' });
        if (!HW_NOBAR[r.m]) items.push({ k: 'b', x: a.x + 4, y: y + rh - 9, w: a.w - 8, h: 6, r: 3, c: colOf(r), bg: t.surface, v: 'hw.' + r.k + '.p' });
      });
    }
    return { items, hits: [] };
  }

  // Armazenamento: atividade de cada unidade do PC (dk.<letra>.*): tempo ativo %, leitura e escrita por segundo
  const DK_COLOR = ['#FFD60A', '#0A84FF', '#30D158', '#BF5AF2', '#FF9F0A', '#64D2FF'];
  function pageStorage(ctx, page, a) {
    const { t } = ctx; const o = page.opts || {}; const items = []; const tmpl = o.template || 'bars';
    const drives = (Array.isArray(o.drives) && o.drives.length ? o.drives : ['C']).slice(0, tmpl === 'bars' ? 6 : 4);
    const colOf = (i) => (o.mono ? t.accent : DK_COLOR[i % DK_COLOR.length]);
    const hot = (p) => ({ s: p + '.full', alt: { c: t.bad } });
    const name = (p, L, box, f, c, al) => [
      Object.assign({ k: 't', f, c, al, v: '{' + p + '.name}', if: p + '.on' }, box),
      Object.assign({ k: 't', f, c: t.muted, al, v: L + ': desconectada', nif: p + '.on' }, box)];
    // leitura à esquerda, escrita à direita
    const rw = (p, x, y, w, f, long) => [
      { k: 't', x, y, w: w >> 1, h: 15, f, c: t.muted, al: 0, v: (long ? 'Leitura ' : 'L ') + '{' + p + '.rd}', if: p + '.on' },
      { k: 't', x: x + (w >> 1), y, w: w - (w >> 1), h: 15, f, c: t.muted, al: 2, v: (long ? 'Escrita ' : 'E ') + '{' + p + '.wr}', if: p + '.on' }];
    const grid = (n) => (n <= 2 ? [n, 1] : n === 3 && tmpl === 'big' ? [3, 1] : [2, 2]);
    if (tmpl === 'graphs' || tmpl === 'big') {
      const g = grid(drives.length); const small = g[1] > 1 || g[0] > 2;
      cells(a, g[0], g[1], 6).forEach((b, i) => {
        const L = drives[i]; if (!L) return; const p = 'dk.' + L; const c = colOf(i);
        items.push({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: tmpl === 'big' ? 12 : 10, c: t.surface });
        if (tmpl === 'graphs') {
          items.push({ k: 'g', x: b.x + 4, y: b.y + 30, w: b.w - 8, h: b.h - 50, c, v: p + '.h', fa: 60 });
          items.push(...name(p, L, { x: b.x + 8, y: b.y + 6, w: b.w - 70, h: 16 }, small ? 0 : 1, t.muted, 0));
          items.push(Object.assign({ k: 't', x: b.x + b.w - 64, y: b.y + 4, w: 56, h: 26, f: 4, c: t.text, al: 2, v: '{' + p + '.pct}' }, hot(p)));
          items.push(...rw(p, b.x + 8, b.y + b.h - 18, b.w - 16, 0, !small));
          return;
        }
        if (g[1] > 1) {
          items.push(...name(p, L, { x: b.x + 6, y: b.y + 6, w: b.w - 12, h: 16 }, 1, t.text, 1));
          items.push(Object.assign({ k: 't', x: b.x + 2, y: b.y + 22, w: b.w - 4, h: 35, f: 5, c, al: 1, v: '{' + p + '.pct}' }, hot(p)));
          items.push(Object.assign({ k: 'b', x: b.x + 10, y: b.y + 61, w: b.w - 20, h: 6, r: 3, c, bg: t.bg, v: p + '.p' }, hot(p)));
          items.push(...rw(p, b.x + 8, b.y + 74, b.w - 16, 0, false));
          return;
        }
        items.push(...name(p, L, { x: b.x + 6, y: b.y + 8, w: b.w - 12, h: 18 }, small ? 1 : 2, t.text, 1));
        items.push({ k: 't', x: b.x + 6, y: b.y + 30, w: b.w - 12, h: 28, f: 0, ml: 2, c: t.muted, al: 1, v: '{' + p + '.sub}', if: p + '.on' });
        items.push(Object.assign({ k: 't', x: b.x + 2, y: b.y + (b.h >> 1) - 22, w: b.w - 4, h: 49, f: small ? 5 : 6, c, al: 1, v: '{' + p + '.pct}' }, hot(p)));
        items.push({ k: 't', x: b.x, y: b.y + (b.h >> 1) + 22, w: b.w, h: 16, f: 0, c: t.muted, al: 1, v: 'tempo ativo', if: p + '.on' });
        items.push(Object.assign({ k: 'b', x: b.x + 12, y: b.y + b.h - 44, w: b.w - 24, h: 6, r: 3, c, bg: t.bg, v: p + '.p' }, hot(p)));
        items.push({ k: 't', x: b.x + 4, y: b.y + b.h - 34, w: b.w - 8, h: 15, f: small ? 0 : 1, c: t.text, al: 1, v: (small ? 'L ' : 'Leitura ') + '{' + p + '.rd}', if: p + '.on' });
        items.push({ k: 't', x: b.x + 4, y: b.y + b.h - 18, w: b.w - 8, h: 15, f: small ? 0 : 1, c: t.text, al: 1, v: (small ? 'E ' : 'Escrita ') + '{' + p + '.wr}', if: p + '.on' });
      });
      return { items, hits: [] };
    }
    const n = drives.length; const rh = Math.floor(a.h / n);
    drives.forEach((L, i) => {
      const p = 'dk.' + L; const c = colOf(i); const y = a.y + i * rh;
      if (rh >= 46) {
        const y0 = y + Math.max(0, (rh - 48) >> 1);
        items.push(...name(p, L, { x: a.x + 2, y: y0, w: a.w - 64, h: 20 }, 2, t.text, 0));
        items.push(Object.assign({ k: 't', x: a.x + a.w - 62, y: y0, w: 60, h: 20, f: 3, c, al: 2, v: '{' + p + '.pct}' }, hot(p)));
        items.push(Object.assign({ k: 'b', x: a.x + 2, y: y0 + 22, w: a.w - 4, h: 8, r: 4, c, bg: t.surface, v: p + '.p' }, hot(p)));
        items.push({ k: 't', x: a.x + 2, y: y0 + 33, w: a.w - 178, h: 14, f: 0, c: t.muted, al: 0, v: '{' + p + '.sub}', if: p + '.on' });
        items.push({ k: 't', x: a.x + a.w - 176, y: y0 + 33, w: 174, h: 14, f: 0, c: t.muted, al: 2, v: '{' + p + '.rw}', if: p + '.on' });
      } else {
        items.push(...name(p, L, { x: a.x + 2, y, w: 110, h: rh - 9 }, 1, t.text, 0));
        items.push({ k: 't', x: a.x + 114, y, w: a.w - 162, h: rh - 9, f: 0, c: t.muted, al: 2, v: '{' + p + '.rw}', if: p + '.on' });
        items.push(Object.assign({ k: 't', x: a.x + a.w - 46, y, w: 44, h: rh - 9, f: 1, c, al: 2, v: '{' + p + '.pct}' }, hot(p)));
        items.push(Object.assign({ k: 'b', x: a.x + 2, y: y + rh - 9, w: a.w - 4, h: 6, r: 3, c, bg: t.surface, v: p + '.p' }, hot(p)));
      }
    });
    return { items, hits: [] };
  }

  function roundBtn(ctx, box, glyph, glyph2, stateKey, cmd, color) {
    const { t, icons } = ctx; const s = Math.min(box.w, box.h) - 14;
    const items = [{ k: 'r', x: box.x, y: box.y, w: box.w, h: box.h, r: 12, c: color || t.surface }];
    const ic = { k: 'i', x: box.x + ((box.w - s) >> 1), y: box.y + ((box.h - s) >> 1), id: icons.id({ k: 'g', v: glyph, c: t.text, s }) };
    if (glyph2) { ic.s = stateKey; ic.alt = { id: icons.id({ k: 'g', v: glyph2, c: t.text, s }) }; }
    items.push(ic);
    return { items, hit: Object.assign({ t: 'cmd', n: cmd }, box, { r: 12 }) };
  }
  function pageMedia(ctx, page, a) {
    const { t, icons } = ctx; const items = []; const hits = []; const C = SPEC.COVER;
    items.push({ k: 'r', x: a.x, y: a.y, w: C, h: C, r: 10, c: t.surface });
    items.push({ k: 'i', x: a.x + ((C - 40) >> 1), y: a.y + ((C - 40) >> 1), id: icons.id({ k: 'g', v: 'music', c: t.muted, s: 40 }) });
    items.push({ k: 'img', x: a.x, y: a.y, w: C, h: C, r: 10, v: 'media.cover' });
    const tx = a.x + C + 10; const tw = a.w - C - 10;
    items.push({ k: 't', x: tx, y: a.y, w: tw, h: 42, f: 3, ml: 2, c: t.text, al: 0, v: '{media.title}' });
    items.push({ k: 't', x: tx, y: a.y + 44, w: tw, h: 18, f: 2, c: t.muted, al: 0, v: '{media.artist}' });
    items.push({ k: 't', x: tx, y: a.y + 64, w: tw, h: 16, f: 0, c: t.accent, al: 0, v: '{media.app}' });
    const py = a.y + C + 8;
    items.push({ k: 'b', x: a.x, y: py, w: a.w, h: 4, r: 2, c: t.accent, bg: t.surface, v: 'media.prog' });
    items.push({ k: 't', x: a.x, y: py + 6, w: 60, h: 14, f: 0, c: t.muted, al: 0, v: '{media.pos.t}' });
    items.push({ k: 't', x: a.x + a.w - 60, y: py + 6, w: 60, h: 14, f: 0, c: t.muted, al: 2, v: '{media.dur.t}' });
    const by = py + 22; const bh = a.y + a.h - by; const bw = 72; const gx = a.x + ((a.w - 3 * bw - 2 * 14) >> 1);
    [['prev', null, 'media:prev'], ['play', 'pause', 'media:playpause'], ['next', null, 'media:next']].forEach(([g, g2, cmd], i) => {
      const r = roundBtn(ctx, { x: gx + i * (bw + 14), y: by, w: bw, h: bh }, g, g2, 'media.playing', cmd, i === 1 ? t.accent : null);
      items.push(...r.items); hits.push(r.hit);
    });
    return { items, hits };
  }

  // ---------- Spotify (API oficial): 4 seções trocadas pela barra de baixo; o PC guarda a seção aberta ----------
  // Cada item/área de uma seção só aparece com sp.v.<seção>; as chaves por item (sp.pl.0.on etc.) já vêm com a seção embutida.
  const SP_GREEN = '#1DB954'; const SP_DARK = '#173D27'; const SP_LIGHT = '#1ED760';
  const SP_VIEWS = [['np', 'Tocando'], ['ly', 'Letra'], ['pl', 'Playlists'], ['q', 'Fila'], ['dev', 'Tocar em']];
  const SP_PL = 6; const SP_Q = 4; const SP_DEV = 3; const SP_LY = 7; const SP_LYN = 4;
  function pageSpotify(ctx, page, a) {
    const { t, icons } = ctx; const items = []; const hits = [];
    const NH = 36; const CH = a.h - NH - 4; const ny = a.y + a.h - NH;
    const V = (v) => (v.includes('.') ? v : 'sp.v.' + v);   // seção ('np') ou uma chave inteira ('sp.ly.plain')
    const add = (v, it) => { if (v && !it.if) it.if = V(v); items.push(it); return it; };
    const ic = (v, x, y, s, glyph, c, alt) => {
      const it = { k: 'i', x, y, id: icons.id({ k: 'g', v: glyph, c, s }) };
      if (alt) { it.s = alt[0]; it.alt = { id: icons.id({ k: 'g', v: alt[1], c: alt[2], s }) }; }
      return add(v, it);
    };
    const cmd = (v, n, arg, box, cond) => { const hh = Object.assign({ t: 'cmd', n }, box, { r: 10 }); if (arg !== undefined) hh.a = arg; hh.if = cond || V(v); hits.push(hh); };
    // botão quadrado com um ícone no meio
    const iconBtn = (v, box, glyph, c, alt, n, arg, bg) => {
      add(v, { k: 'r', x: box.x, y: box.y, w: box.w, h: box.h, r: 10, c: bg || t.surface });
      const s = Math.min(22, Math.min(box.w, box.h) - 16);
      ic(v, box.x + ((box.w - s) >> 1), box.y + ((box.h - s) >> 1), s, glyph, c, alt);
      if (n) cmd(v, n, arg, box);
    };
    // setas para paginar (coluna da direita)
    const arrows = (v, x, y, h, n, pageKey) => {
      const bh = pageKey ? (h - 24) >> 1 : (h - 4) >> 1;
      iconBtn(v, { x, y, w: 40, h: bh }, 'up', t.text, null, n, -1);
      if (pageKey) add(v, { k: 't', x, y: y + bh, w: 40, h: 24, f: 0, c: t.muted, al: 1, v: '{' + pageKey + '}' });
      iconBtn(v, { x, y: y + h - bh, w: 40, h: bh }, 'down', t.text, null, n, 1);
    };

    // --- Tocando ---
    const C = 72;
    add('np', { k: 'r', x: a.x, y: a.y, w: C, h: C, r: 10, c: t.surface });
    ic('np', a.x + 18, a.y + 18, 36, 'music', t.muted);
    add('np', { k: 'img', x: a.x, y: a.y, w: C, h: C, r: 10, v: 'sp.cover' });
    const tx = a.x + C + 10; const tw = a.w - C - 10 - 46;
    add('np', { k: 't', x: tx, y: a.y, w: tw, h: 13, f: 0, c: SP_GREEN, al: 0, v: '{sp.ctx}' });
    add('np', { k: 't', x: tx, y: a.y + 14, w: tw, h: 40, f: 3, ml: 2, c: t.text, al: 0, v: '{sp.title}' });
    add('np', { k: 't', x: tx, y: a.y + 55, w: tw, h: 16, f: 1, c: t.muted, al: 0, v: '{sp.artist}' });
    iconBtn('np', { x: a.x + a.w - 40, y: a.y, w: 40, h: 40 }, 'hearto', t.muted, ['sp.liked', 'heart', SP_GREEN], 'sp:like');
    const py = a.y + C + 8;
    add('np', { k: 't', x: a.x, y: py, w: 30, h: 14, f: 0, c: t.muted, al: 0, v: '{sp.pos.t}' });
    add('np', { k: 'b', x: a.x + 32, y: py + 5, w: a.w - 64, h: 4, r: 2, c: SP_GREEN, bg: t.surface, v: 'sp.prog' });
    add('np', { k: 't', x: a.x + a.w - 30, y: py, w: 30, h: 14, f: 0, c: t.muted, al: 2, v: '{sp.dur.t}' });
    const bh = Math.min(56, CH - (py + 20 - a.y)); const by = a.y + CH - bh;
    const ws = [44, 56, 72, 56, 44]; const tot = ws.reduce((s, w) => s + w, 0) + 4 * 6; let bx = a.x + ((a.w - tot) >> 1);
    const ctl = [
      ['shuffle', t.muted, ['sp.shuffle', 'shuffle', SP_GREEN], 'sp:shuffle'],
      ['prev', t.text, null, 'sp:prev'],
      ['play', '#0E0F13', ['sp.playing', 'pause', '#0E0F13'], 'sp:playpause', SP_GREEN],
      ['next', t.text, null, 'sp:next'],
      ['repeat', t.muted, ['sp.rep', 'repeat', SP_GREEN], 'sp:repeat']
    ];
    ctl.forEach(([g, c, alt, n, bg], i) => {
      const box = { x: bx, y: by, w: ws[i], h: bh };
      iconBtn('np', box, g, c, alt, n, undefined, bg);
      if (g === 'repeat') add('np', { k: 't', x: box.x + box.w - 15, y: box.y + 6, w: 10, h: 13, f: 0, c: SP_GREEN, al: 1, v: '1', if: 'sp.np.rep1' });
      bx += ws[i] + 6;
    });

    const gw = a.w - 46;
    // --- Letra (LRCLIB): sincronizada = linha atual em destaque, anterior e próximas esmaecidas; simples = texto com páginas ---
    add('ly', { k: 't', x: a.x, y: a.y, w: a.w, h: 14, f: 0, c: SP_GREEN, al: 1, v: '{sp.ly.head}' });
    const sy = a.y + 16;
    add(null, { k: 't', x: a.x, y: sy, w: a.w, h: 18, f: 1, c: t.muted, al: 1, v: '{sp.ly.p}', if: 'sp.ly.sync' });
    add(null, { k: 't', x: a.x, y: sy + 20, w: a.w, h: 44, f: 3, ml: 2, c: t.text, al: 1, v: '{sp.ly.c}', if: 'sp.ly.sync' });
    const nh = Math.floor((CH - 16 - 66) / SP_LYN);
    for (let i = 0; i < SP_LYN; i++) add(null, { k: 't', x: a.x, y: sy + 66 + i * nh, w: a.w, h: nh, f: 1, c: t.muted, al: 1, v: '{sp.ly.n' + i + '}', if: 'sp.ly.sync' });
    const lyh = Math.floor((CH - 16) / SP_LY);
    for (let i = 0; i < SP_LY; i++) add(null, { k: 't', x: a.x, y: sy + i * lyh, w: gw, h: lyh, f: 1, c: t.text, al: 0, v: '{sp.ly.l' + i + '}', if: 'sp.ly.plain' });
    add(null, { k: 't', x: a.x, y: a.y + (CH >> 1) - 10, w: a.w, h: 20, f: 1, c: t.muted, al: 1, v: '{sp.ly.msg}', if: 'sp.ly.msg' });
    arrows('sp.ly.plain', a.x + a.w - 40, sy, CH - 16, 'sp:lypage', 'sp.ly.page');

    // --- Playlists (3 x 2, com páginas) ---
    cells({ x: a.x, y: a.y, w: gw, h: CH }, 3, 2, 6).forEach((b, i) => {
      const p = 'sp.pl.' + i; const S = Math.min(58, b.w, b.h - 18); const cx = b.x + ((b.w - S) >> 1);
      add(null, { k: 'r', x: cx - 3, y: b.y, w: S + 6, h: S + 6, r: 11, c: SP_GREEN, if: p + '.cur' });
      add(null, { k: 'r', x: cx, y: b.y + 3, w: S, h: S, r: 8, c: t.surface, if: p + '.on' });
      add(null, { k: 'i', x: cx + ((S - 26) >> 1), y: b.y + 3 + ((S - 26) >> 1), id: icons.id({ k: 'g', v: 'music', c: t.muted, s: 26 }), if: p + '.on' });
      add(null, { k: 'img', x: cx, y: b.y + 3, w: S, h: S, r: 8, v: p + '.img', if: p + '.on' });
      add(null, { k: 't', x: b.x, y: b.y + S + 7, w: b.w, h: 13, f: 0, c: t.text, al: 1, v: '{' + p + '.name}', if: p + '.on', s: p + '.cur', alt: { c: SP_LIGHT } });
      cmd('pl', 'sp:pl', i, b, p + '.on');
    });
    add('pl', { k: 't', x: a.x, y: a.y + (CH >> 1) - 10, w: gw, h: 20, f: 1, c: t.muted, al: 1, v: '{sp.pl.msg}', if: 'sp.pl.msg' });
    arrows('pl', a.x + a.w - 40, a.y, CH, 'sp:plpage', 'sp.pl.page');

    // --- Fila / Recentes ---
    cells({ x: a.x, y: a.y, w: a.w, h: 26 }, 2, 1, 4).forEach((b, i) => {
      const k = i ? 'rec' : 'q';
      add('q', { k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 8, c: t.surface, s: 'sp.qt.' + k, alt: { c: t.text } });
      add('q', { k: 't', x: b.x, y: b.y, w: b.w, h: b.h, f: 1, c: t.text, al: 1, v: i ? 'Recentes' : 'Fila', s: 'sp.qt.' + k, alt: { c: t.bg } });
      cmd('q', 'sp:qtab', k, b);
    });
    const ly = a.y + 32; const lh = CH - 32;
    cells({ x: a.x, y: ly, w: gw, h: lh }, 1, SP_Q, 2).forEach((b, i) => {
      const p = 'sp.q.' + i;
      add(null, { k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 8, c: t.surface, if: p + '.on' });
      add(null, { k: 'i', x: b.x + 6, y: b.y + ((b.h - 16) >> 1), id: icons.id({ k: 'g', v: 'music', c: t.muted, s: 16 }), if: p + '.on' });
      add(null, { k: 't', x: b.x + 28, y: b.y + 1, w: b.w - 32, h: 15, f: 1, c: t.text, al: 0, v: '{' + p + '.t}', if: p + '.on' });
      add(null, { k: 't', x: b.x + 28, y: b.y + 16, w: b.w - 32, h: 13, f: 0, c: t.muted, al: 0, v: '{' + p + '.s}', if: p + '.on' });
      cmd('q', 'sp:q', i, b, p + '.on');
    });
    add('q', { k: 't', x: a.x, y: ly + (lh >> 1) - 10, w: gw, h: 20, f: 1, c: t.muted, al: 1, v: '{sp.q.msg}', if: 'sp.q.msg' });
    arrows('q', a.x + a.w - 40, ly, lh, 'sp:qpage', null);

    // --- Tocar em (aparelhos) e volume ---
    add('dev', { k: 't', x: a.x + 2, y: a.y, w: a.w - 4, h: 18, f: 2, c: t.text, al: 0, v: 'Tocar em' });
    for (let i = 0; i < SP_DEV; i++) {
      const p = 'sp.d.' + i; const b = { x: a.x, y: a.y + 20 + i * 36, w: a.w, h: 32 };
      add(null, { k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 8, c: t.surface, s: p + '.cur', alt: { c: SP_DARK }, if: p + '.on' });
      add(null, { k: 'r', x: b.x + 9, y: b.y + 12, w: 8, h: 8, r: 4, c: t.muted, s: p + '.cur', alt: { c: SP_GREEN }, if: p + '.on' });
      add(null, { k: 't', x: b.x + 24, y: b.y, w: b.w - 120, h: b.h, f: 1, c: t.text, al: 0, v: '{' + p + '.name}', s: p + '.cur', alt: { c: SP_LIGHT }, if: p + '.on' });
      add(null, { k: 't', x: b.x + b.w - 96, y: b.y, w: 88, h: b.h, f: 0, c: t.muted, al: 2, v: '{' + p + '.kind}', if: p + '.on' });
      cmd('dev', 'sp:dev', i, b, p + '.on');
    }
    add('dev', { k: 't', x: a.x, y: a.y + 20 + 36, w: a.w, h: 20, f: 1, c: t.muted, al: 1, v: '{sp.d.msg}', if: 'sp.d.msg' });
    const vy = a.y + CH - 32;
    add('dev', { k: 'r', x: a.x, y: vy, w: 40, h: 32, r: 8, c: t.surface });
    add('dev', { k: 't', x: a.x, y: vy, w: 40, h: 32, f: 4, c: t.text, al: 1, v: '−' });
    cmd('dev', 'sp:vol', -1, { x: a.x, y: vy, w: 40, h: 32 });
    add('dev', { k: 'b', x: a.x + 48, y: vy + 12, w: a.w - 48 - 84, h: 8, r: 4, c: SP_GREEN, bg: t.surface, v: 'sp.vol.p' });
    add('dev', { k: 't', x: a.x + a.w - 80, y: vy, w: 34, h: 32, f: 0, c: t.muted, al: 2, v: '{sp.vol.t}' });
    add('dev', { k: 'r', x: a.x + a.w - 40, y: vy, w: 40, h: 32, r: 8, c: t.surface });
    add('dev', { k: 't', x: a.x + a.w - 40, y: vy, w: 40, h: 32, f: 4, c: t.text, al: 1, v: '+' });
    cmd('dev', 'sp:vol', 1, { x: a.x + a.w - 40, y: vy, w: 40, h: 32 });

    // --- barra das seções ---
    cells({ x: a.x, y: ny, w: a.w, h: NH }, SP_VIEWS.length, 1, 5).forEach((b, i) => {
      const [v, label] = SP_VIEWS[i];
      items.push({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 10, c: t.surface, s: V(v), alt: { c: SP_DARK } });
      items.push({ k: 't', x: b.x, y: b.y, w: b.w, h: b.h, f: 1, c: t.text, al: 1, v: label, s: V(v), alt: { c: SP_LIGHT } });
      hits.push({ t: 'cmd', n: 'sp:view', a: v, x: b.x, y: b.y, w: b.w, h: b.h, r: 10 });
    });
    return { items, hits };
  }

  function pageDiscord(ctx, page, a) {
    const { t, icons } = ctx; const items = []; const hits = []; const acc = '#5865F2';
    items.push({ k: 'i', x: a.x + 4, y: a.y + 2, id: icons.id({ k: 'g', v: 'discord', c: acc, s: 26 }) });
    items.push({ k: 't', x: a.x + 38, y: a.y, w: 150, h: 30, f: 4, c: t.text, al: 0, v: 'Discord' });
    items.push({ k: 't', x: a.x + 150, y: a.y, w: a.w - 154, h: 16, f: 1, c: t.muted, al: 2, v: '{dc.status.t}' });
    items.push({ k: 't', x: a.x + 150, y: a.y + 15, w: a.w - 154, h: 16, f: 1, c: t.accent, al: 2, v: '{dc.channel}' });
    const boxes = cells({ x: a.x, y: a.y + 38, w: a.w, h: a.h - 38 }, 2, 1, 10);
    [['mic', 'micoff', 'dc.mute', 'discord:mute', 'Microfone', 'Mudo'], ['headphones', 'mute', 'dc.deaf', 'discord:deafen', 'Áudio', 'Surdo']].forEach(([g, g2, key, cmd, l1, l2], i) => {
      const b = boxes[i]; const s = Math.min(56, b.h - 44);
      items.push({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 16, c: t.surface, s: key, alt: { c: t.bad } });
      items.push({ k: 'i', x: b.x + ((b.w - s) >> 1), y: b.y + 12, id: icons.id({ k: 'g', v: g, c: t.text, s }), s: key, alt: { id: icons.id({ k: 'g', v: g2, c: '#FFFFFF', s }) } });
      items.push({ k: 't', x: b.x, y: b.y + b.h - 28, w: b.w, h: 22, f: 3, c: t.text, al: 1, v: l1, s: key, alt: { v: l2, c: '#FFFFFF' } });
      hits.push({ t: 'cmd', n: cmd, x: b.x, y: b.y, w: b.w, h: b.h, r: 16 });
    });
    return { items, hits };
  }

  function pageMixer(ctx, page, a) {
    const { t, icons } = ctx; const o = page.opts || {}; const n = Math.max(2, Math.min(6, o.count || 5));
    const items = []; const hits = [];
    cells(a, n, 1, 6).forEach((b, i) => {
      const p = 'mx.' + i;
      const tw = Math.min(30, b.w - 16); const tx = b.x + ((b.w - tw) >> 1); const ty = b.y + 18; const th = b.h - 18 - 40;
      items.push({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 10, c: t.surface, if: p + '.on' });
      items.push({ k: 't', x: b.x, y: b.y + 1, w: b.w, h: 16, f: 1, c: t.text, al: 1, v: '{' + p + '.vol.t}', if: p + '.on' });
      items.push({ k: 'b', x: tx, y: ty, w: tw, h: th, r: tw >> 1, c: t.accent, bg: t.bg, v: p + '.p', vert: 1, if: p + '.on', s: p + '.mute', alt: { c: t.muted } });
      const s = 18;
      items.push({ k: 'i', x: b.x + ((b.w - s) >> 1), y: b.y + b.h - 38, id: icons.id({ k: 'g', v: 'volup', c: t.text, s }), if: p + '.on', s: p + '.mute', alt: { id: icons.id({ k: 'g', v: 'mute', c: t.bad, s }) } });
      items.push({ k: 't', x: b.x + 2, y: b.y + b.h - 18, w: b.w - 4, h: 16, f: 0, c: t.muted, al: 1, v: '{' + p + '.name}', if: p + '.on' });
      hits.push({ t: 'sl', n: 'mixer:set', i, x: b.x, y: ty, w: b.w, h: th, vert: 1, v: p + '.p', if: p + '.on' });
      hits.push({ t: 'cmd', n: 'mixer:mute', a: i, x: b.x, y: b.y + b.h - 40, w: b.w, h: 40, r: 10, if: p + '.on' });
    });
    items.push({ k: 't', x: a.x, y: a.y, w: a.w, h: a.h, f: 2, c: t.muted, al: 1, v: 'Nenhum app tocando som', nif: 'mx.0.on' });
    return { items, hits };
  }

  // Rede: teste de velocidade da internet (download, upload e ping), como fast.com / Speedtest
  function pageNet(ctx, page, a) {
    const { t } = ctx; const items = []; const hits = [];
    const bh = 36; const ch = a.h - bh - 30;
    const cols = [['down', '↓ Download', HW_COLOR.netDown], ['up', '↑ Upload', HW_COLOR.netUp]];
    cells({ x: a.x, y: a.y, w: a.w, h: ch }, 2, 1, 6).forEach((b, i) => {
      const [k, label, col] = cols[i]; const p = 'nt.' + k; const oy = b.y + Math.max(0, (b.h - 92) >> 1);
      items.push({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 12, c: t.surface });
      items.push({ k: 't', x: b.x, y: oy, w: b.w, h: 18, f: 2, c: col, al: 1, v: label });
      items.push({ k: 't', x: b.x + 2, y: oy + 22, w: b.w - 4, h: 44, f: 6, c: t.text, al: 1, v: '{' + p + '.n}', s: p + '.on', alt: { c: col } });
      items.push({ k: 't', x: b.x, y: oy + 68, w: b.w, h: 20, f: 3, c: t.muted, al: 1, v: '{' + p + '.u}' });
    });
    const sy = a.y + ch + 4;
    items.push({ k: 'b', x: a.x, y: sy, w: a.w, h: 4, r: 2, c: t.accent, bg: t.surface, v: 'nt.prog', if: 'nt.run' });
    items.push({ k: 't', x: a.x + 2, y: sy + 6, w: 110, h: 18, f: 1, c: t.text, al: 0, v: '{nt.ping.t}' });
    items.push({ k: 't', x: a.x + 110, y: sy + 6, w: a.w - 112, h: 18, f: 1, c: t.muted, al: 2, v: '{nt.state}' });
    const by = a.y + a.h - bh;
    items.push({ k: 'r', x: a.x, y: by, w: a.w, h: bh, r: 10, c: t.accent, s: 'nt.run', alt: { c: t.surface } });
    items.push({ k: 't', x: a.x, y: by, w: a.w, h: bh, f: 3, c: '#FFFFFF', al: 1, v: 'Testar velocidade', s: 'nt.run', alt: { v: 'Parar teste', c: t.text } });
    hits.push({ t: 'cmd', n: 'net:test', x: a.x, y: by, w: a.w, h: bh, r: 10 });
    return { items, hits };
  }

  // Baterias: aparelhos sem fio (bt.<i>.*), um cartão por aparelho. O ícone vem do tipo (bt.<i>.k);
  // sem leitura de bateria (ou desligado), o cartão mostra só o nome e o estado.
  const BT_SLOTS = 4; const BT_KINDS = { headset: 'headphones', gamepad: 'gamepad', mouse: 'mouse', keyboard: 'keyboard', other: 'battery' };
  function pageBattery(ctx, page, a) {
    const { t, icons } = ctx; const items = [];
    const rh = Math.floor((a.h + 6) / BT_SLOTS) - 6; const s = Math.min(30, rh - 14);
    for (let i = 0; i < BT_SLOTS; i++) {
      const p = 'bt.' + i; const y = a.y + i * (rh + 6); const on = { if: p + '.on' };
      const off = { s: p + '.conn' };   // apagado quando desligado; aceso (alt) quando ligado
      items.push(Object.assign({ k: 'r', x: a.x, y, w: a.w, h: rh, r: 10, c: t.surface }, on));
      const map = {}; const mapOn = {};
      for (const k in BT_KINDS) { map[k] = icons.id({ k: 'g', v: BT_KINDS[k], c: t.muted, s }); mapOn[k] = icons.id({ k: 'g', v: BT_KINDS[k], c: t.text, s }); }
      // dois ícones sobrepostos, um para cada estado (o item com mapa não troca de cor por s/alt)
      items.push(Object.assign({ k: 'i', x: a.x + 10, y: y + ((rh - s) >> 1), v: p + '.k', map, nif: p + '.conn' }));
      items.push(Object.assign({ k: 'i', x: a.x + 10, y: y + ((rh - s) >> 1), v: p + '.k', map: mapOn, if: p + '.conn' }));
      const tx = a.x + 18 + s; const tw = a.w - (tx - a.x) - 70;
      const ty = y + Math.max(2, (rh - 34) >> 1);
      items.push(Object.assign({ k: 't', x: tx, y: ty, w: tw, h: 18, f: 2, c: t.muted, al: 0, v: '{' + p + '.name}', alt: { c: t.text } }, off, on));
      items.push(Object.assign({ k: 't', x: tx, y: ty + 18, w: tw + 60, h: 14, f: 0, c: t.muted, al: 0, v: '{' + p + '.st}', s: p + '.chg', alt: { c: t.ok } }, on));
      // porcentagem e barra só quando o aparelho informa bateria; vermelho quando está baixa
      const hasB = { if: p + '.has' };
      items.push(Object.assign({ k: 't', x: a.x + a.w - 70, y: ty - 2, w: 62, h: 22, f: 4, c: t.text, al: 2, v: '{' + p + '.pct}', s: p + '.low', alt: { c: t.bad } }, hasB));
      items.push(Object.assign({ k: 'b', x: a.x + a.w - 70, y: ty + 22, w: 62, h: 6, r: 3, c: t.ok, bg: t.bg, v: p + '.p', s: p + '.low', alt: { c: t.bad } }, hasB));
    }
    items.push({ k: 't', x: a.x, y: a.y + (a.h >> 1) - 10, w: a.w, h: 20, f: 1, c: t.muted, al: 1, v: '{bt.msg}', if: 'bt.msg' });
    return { items, hits: [] };
  }

  // ---------- Painel: vários widgets numa tela só ----------
  const DASH_SLOTS = { quad: 4, left: 3, top: 3, cols3: 3, six: 6 };
  const DASH_DEFAULT = ['clock', 'weather', 'cpu', 'media', 'ram', 'gpu'];
  // widgets em uso (só os espaços que o modelo mostra)
  function dashWidgets(page) {
    const o = (page && page.opts) || {}; const n = DASH_SLOTS[o.layout] || 4;
    const sl = Array.isArray(o.slots) ? o.slots : DASH_DEFAULT;
    const out = []; for (let i = 0; i < n; i++) out.push(sl[i] || DASH_DEFAULT[i] || 'none');
    return out;
  }
  function dashBoxes(layout, a) {
    const g = 6;
    if (layout === 'left') { const c = cells(a, 2, 1, g); return [c[0]].concat(cells(c[1], 1, 2, g)); }
    if (layout === 'top') { const c = cells(a, 1, 2, g); return [c[0]].concat(cells(c[1], 2, 1, g)); }
    if (layout === 'cols3') return cells(a, 3, 1, g);
    if (layout === 'six') return cells(a, 3, 2, g);
    return cells(a, 2, 2, g);
  }
  const DASH_SHORT = { cpu: 'CPU', gpu: 'GPU', ram: 'RAM', vram: 'VRAM', cpuTemp: 'CPU', gpuTemp: 'GPU', netDown: '↓', netUp: '↑', cpuClk: 'CPU', gpuClk: 'GPU', gpuPower: 'GPU', gpuFan: 'Fan', ramGb: 'RAM', uptime: 'Ligado' };
  // tela que o toque no widget abre (se existir)
  const DASH_LINK = { clock: 'clock', weather: 'weather', cpu: 'hardware', gpu: 'hardware', ram: 'hardware', vram: 'hardware', cpuTemp: 'hardware', gpuTemp: 'hardware', netDown: 'hardware', netUp: 'hardware', cpuClk: 'hardware', gpuClk: 'hardware', gpuPower: 'hardware', gpuFan: 'hardware', ramGb: 'hardware', uptime: 'hardware' };

  function dashMetric(ctx, m, b) {
    const { t } = ctx; const items = []; const c = HW_COLOR[m]; const p = 'hw.' + m;
    const wide = b.w >= 120; const f = b.h >= 90 && b.w >= 96 ? 6 : 5; const lh = LH[f];
    items.push({ k: 't', x: b.x + 8, y: b.y + 5, w: b.w - 16, h: 16, f: 1, c: t.muted, al: 0, v: wide ? HW_LABEL[m] : DASH_SHORT[m] + ' {' + p + '.u}' });
    if (wide) items.push({ k: 't', x: b.x + 8, y: b.y + 5, w: b.w - 16, h: 16, f: 1, c: t.muted, al: 2, v: '{' + p + '.u}' });
    const ny = b.y + 20;
    items.push({ k: 't', x: b.x + 6, y: ny, w: b.w - 12, h: lh, f, c, al: wide ? 0 : 1, v: '{' + p + '.n}' });
    const gy = ny + lh + 2; const gh = b.y + b.h - 6 - gy;
    if (HW_NOBAR[m]) return items;
    if (gh >= 26) items.push({ k: 'g', x: b.x + 6, y: gy, w: b.w - 12, h: gh, c, v: p + '.h', fa: 60 });
    else items.push({ k: 'b', x: b.x + 8, y: b.y + b.h - 12, w: b.w - 16, h: 6, r: 3, c, bg: t.bg, v: p + '.p' });
    return items;
  }
  function dashClock(ctx, b) {
    const { t } = ctx; const items = [];
    const f = b.w >= 150 && b.h >= 110 ? 7 : (b.w >= 110 ? 6 : 5); const lh = LH[f];
    const tall = b.h >= 110; const total = lh + (tall ? 40 : 18); const y = b.y + ((b.h - total) >> 1);
    items.push({ k: 't', x: b.x + 2, y, w: b.w - 4, h: lh, f, c: t.text, al: 1, v: '{time.hm}' });
    if (tall) {
      items.push({ k: 't', x: b.x + 4, y: y + lh + 2, w: b.w - 8, h: 20, f: 3, c: t.accent, al: 1, v: '{time.dow}' });
      items.push({ k: 't', x: b.x + 4, y: y + lh + 22, w: b.w - 8, h: 18, f: 1, c: t.muted, al: 1, v: '{time.dm}' });
    } else items.push({ k: 't', x: b.x + 4, y: y + lh, w: b.w - 8, h: 18, f: 1, c: t.muted, al: 1, v: '{time.date}' });
    return items;
  }
  function dashWeather(ctx, b) {
    const { t } = ctx; const W_ = { if: 'wx.temp.t' }; const items = [];
    items.push({ k: 't', x: b.x + 4, y: b.y, w: b.w - 8, h: b.h, f: 1, c: t.muted, al: 1, v: 'Sem clima', nif: 'wx.temp.t' });
    if (b.h >= 150) {   // alto: tudo empilhado no centro
      const s = Math.min(64, b.w - 40); const y = b.y + ((b.h - (s + 49 + 36)) >> 1);
      items.push(Object.assign(wxIcon(ctx, b.x + ((b.w - s) >> 1), y, s, 'wx.kind'), W_));
      items.push(Object.assign({ k: 't', x: b.x + 2, y: y + s, w: b.w - 4, h: 49, f: 6, c: t.text, al: 1, v: '{wx.temp.t}' }, W_));
      items.push(Object.assign({ k: 't', x: b.x + 4, y: y + s + 49, w: b.w - 8, h: 18, f: 2, c: t.text, al: 1, v: '{wx.desc}' }, W_));
      items.push(Object.assign({ k: 't', x: b.x + 4, y: y + s + 67, w: b.w - 8, h: 16, f: 0, c: t.muted, al: 1, v: '{wx.mm.t}' }, W_));
      return items;
    }
    const s = Math.max(20, Math.min(48, b.h - 44, (b.w >> 1) - 8));
    const tf = b.w >= 130 ? 5 : 4;
    items.push(Object.assign(wxIcon(ctx, b.x + 8, b.y + 8, s, 'wx.kind'), W_));
    items.push(Object.assign({ k: 't', x: b.x + s + 12, y: b.y + 6, w: b.w - s - 18, h: Math.max(s, LH[tf]), f: tf, c: t.text, al: 2, v: '{wx.temp.t}' }, W_));
    items.push(Object.assign({ k: 't', x: b.x + 8, y: b.y + b.h - 34, w: b.w - 16, h: 16, f: 1, c: t.text, al: 0, v: '{wx.desc}' }, W_));
    items.push(Object.assign({ k: 't', x: b.x + 8, y: b.y + b.h - 18, w: b.w - 16, h: 14, f: 0, c: t.muted, al: 0, v: b.w >= 130 ? '{wx.mm.t}' : '{wx.place}' }, W_));
    return items;
  }
  function dashMedia(ctx, b) {
    const { t, icons } = ctx; const items = []; const C = SPEC.COVER;
    const cover = (x, y) => {
      items.push({ k: 'r', x, y, w: C, h: C, r: 10, c: t.bg });
      items.push({ k: 'i', x: x + ((C - 36) >> 1), y: y + ((C - 36) >> 1), id: icons.id({ k: 'g', v: 'music', c: t.muted, s: 36 }) });
      items.push({ k: 'img', x, y, w: C, h: C, r: 10, v: 'media.cover' });
    };
    const bar = { k: 'b', x: b.x + 8, y: b.y + b.h - 10, w: b.w - 16, h: 4, r: 2, c: t.accent, bg: t.bg, v: 'media.prog' };
    if (b.h >= C + 70) {   // alto: capa em cima
      const x = b.x + ((b.w - C) >> 1); const y = b.y + 8; cover(x, y);
      items.push({ k: 't', x: b.x + 6, y: y + C + 6, w: b.w - 12, h: 36, f: 2, ml: 2, c: t.text, al: 1, v: '{media.title}' });
      items.push({ k: 't', x: b.x + 6, y: y + C + 42, w: b.w - 12, h: 16, f: 1, c: t.muted, al: 1, v: '{media.artist}' });
      items.push(bar); return items;
    }
    if (b.w >= 200 && b.h >= C + 12) {   // largo: capa à esquerda
      const y = b.y + ((b.h - C) >> 1); cover(b.x + 6, y); const tx = b.x + C + 14; const tw = b.w - C - 22;
      items.push({ k: 't', x: tx, y: y, w: tw, h: 40, f: 3, ml: 2, c: t.text, al: 0, v: '{media.title}' });
      items.push({ k: 't', x: tx, y: y + 42, w: tw, h: 18, f: 1, c: t.muted, al: 0, v: '{media.artist}' });
      items.push({ k: 'b', x: tx, y: y + C - 8, w: tw, h: 4, r: 2, c: t.accent, bg: t.bg, v: 'media.prog' });
      return items;
    }
    const s = 18;
    items.push({ k: 'i', x: b.x + 8, y: b.y + 7, id: icons.id({ k: 'g', v: 'play', c: t.accent, s }), s: 'media.playing', alt: { id: icons.id({ k: 'g', v: 'pause', c: t.accent, s }) } });
    items.push({ k: 't', x: b.x + 30, y: b.y + 6, w: b.w - 36, h: 20, f: 0, c: t.muted, al: 0, v: '{media.app}' });
    items.push({ k: 't', x: b.x + 8, y: b.y + 28, w: b.w - 16, h: 36, f: b.w >= 130 ? 2 : 1, ml: 2, c: t.text, al: 0, v: '{media.title}' });
    if (b.h >= 84) items.push({ k: 't', x: b.x + 8, y: b.y + 64, w: b.w - 16, h: 15, f: 0, c: t.muted, al: 0, v: '{media.artist}' });
    items.push(bar);
    return items;
  }
  function dashDiscord(ctx, b, r) {
    const { t, icons } = ctx; const items = []; const key = 'dc.mute';
    const s = Math.max(16, Math.min(48, b.h - 44, b.w - 24));
    items.push({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r, c: t.surface, s: key, alt: { c: t.bad } });
    items.push({ k: 'i', x: b.x + ((b.w - s) >> 1), y: b.y + ((b.h - s - 22) >> 1), id: icons.id({ k: 'g', v: 'mic', c: t.text, s }), s: key, alt: { id: icons.id({ k: 'g', v: 'micoff', c: '#FFFFFF', s }) } });
    items.push({ k: 't', x: b.x + 4, y: b.y + b.h - 26, w: b.w - 8, h: 20, f: 2, c: t.text, al: 1, v: 'Microfone', s: key, alt: { v: 'Mudo', c: '#FFFFFF' } });
    items.push({ k: 'i', x: b.x + b.w - 22, y: b.y + 6, id: icons.id({ k: 'g', v: 'discord', c: '#5865F2', s: 16 }) });
    return items;
  }
  function pageDash(ctx, page, a) {
    const { t, esp } = ctx; const o = page.opts || {}; const items = []; const hits = [];
    const ws = dashWidgets(page); const boxes = dashBoxes(o.layout || 'quad', a); const r = Math.min(Math.max(t.radius, 8), 14);
    const pageOf = (type) => { const p = (esp.pages || []).find((x) => x.type === type && x !== page); return p ? p.id : ''; };
    boxes.forEach((b, i) => {
      const w = ws[i]; if (!w || w === 'none') return;
      if (w !== 'discord') items.push({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r, c: t.surface });
      if (w === 'clock') items.push(...dashClock(ctx, b));
      else if (w === 'weather') items.push(...dashWeather(ctx, b));
      else if (w === 'media') items.push(...dashMedia(ctx, b));
      else if (w === 'discord') items.push(...dashDiscord(ctx, b, r));
      else if (HW_COLOR[w]) items.push(...dashMetric(ctx, w, b));
      const box = { x: b.x, y: b.y, w: b.w, h: b.h, r };
      // música e Discord agem direto; os outros abrem a página completa, se ela existir
      if (w === 'media') hits.push(Object.assign({ t: 'cmd', n: 'media:playpause' }, box));
      else if (w === 'discord') hits.push(Object.assign({ t: 'cmd', n: 'discord:mute' }, box));
      else if (o.links !== false && DASH_LINK[w]) { const id = pageOf(DASH_LINK[w]); if (id) hits.push(Object.assign({ t: 'page', p: id }, box)); }
    });
    return { items, hits };
  }

  // ---------- nota ----------
  // o texto é um valor ao vivo (note.<id>.t): mudou no app, muda na placa sem precisar aplicar
  const NOTE_FONT = { sm: 1, md: 2, lg: 4, xl: 5 };
  function pageNotes(ctx, page, a) {
    const { t } = ctx; const o = page.opts || {}; const items = []; const k = 'note.' + page.id;
    const card = hexOk(o.color) ? o.color : t.surface; const own = hexOk(o.color);
    const ink = own ? textColorOn(card) : t.text; const soft = own ? textColorOn(card) : t.muted;
    const f = NOTE_FONT[o.size] == null ? 2 : NOTE_FONT[o.size]; const center = o.align === 'center'; const al = center ? 1 : 0;
    const P = 10; const x = a.x + P; const w = a.w - 2 * P; const HH = 32;
    items.push({ k: 'r', x: a.x, y: a.y, w: a.w, h: a.h, r: Math.min(Math.max(t.radius, 8), 14), c: card });
    items.push({ k: 't', x, y: a.y + 6, w, h: 20, f: 3, c: ink, al, v: '{' + k + '.h}', if: k + '.h' });
    items.push({ k: 'r', x, y: a.y + 28, w, h: 1, c: soft, a: 90, if: k + '.h' });
    const body = (y, h, cond) => items.push(Object.assign({ k: 't', x, y, w, h, f, c: ink, al, ml: Math.max(1, Math.floor(h / LH[f])), vt: center ? 0 : 1, v: '{' + k + '.t}' }, cond));
    body(a.y + P, a.h - 2 * P, { nif: k + '.h' });
    body(a.y + HH + 2, a.h - HH - 2 - P, { if: k + '.h' });
    items.push({ k: 't', x, y: a.y, w, h: a.h, f: 1, c: soft, al: 1, v: 'Escreva a nota no app do PC', nif: k + '.on' });
    return { items, hits: [] };
  }

  // ---------- menu de páginas ----------
  // símbolo e cor de cada tipo de página (menu da placa e editor do app)
  const PAGE_LOOK = {
    buttons: ['grid', '#0A84FF'], apps: ['rocket', '#30D158'], clock: ['clock', '#22D3EE'], weather: ['cloud', '#5AC8FA'], hardware: ['cpu', '#30D158'], storage: ['drive', '#FFD60A'],
    media: ['music', '#1DB954'], spotify: ['spotify', '#1DB954'], discord: ['discord', '#5865F2'], mixer: ['sliders', '#FF9F0A'], net: ['wifi', '#22D3EE'], battery: ['battery', '#30D158'],
    dash: ['layers', '#BF5AF2'], notes: ['text', '#FFD60A']
  };
  // é uma página comum e oculta, a última da lista: a placa abre e fecha como qualquer outra
  function menuPage(ctx, all) {
    const { esp } = ctx; const items = []; const hits = []; const n = all.length;
    const cols = n <= 4 ? 2 : n <= 9 ? 3 : 4; const rows = Math.ceil(n / cols);
    const named = Object.assign({}, ctx, { esp: Object.assign({}, esp, { style: Object.assign({}, esp.style, { labels: true }) }) });   // aqui o nome sempre aparece
    const list = all.filter((p) => !p.hidden).concat(all.filter((p) => p.hidden));
    cells(frameArea(esp, false), cols, rows, SPEC.GAP).forEach((box, i) => {
      const p = list[i]; if (!p) return; const look = p.hidden ? ['folder', '#FFD60A'] : PAGE_LOOK[p.type] || PAGE_LOOK.buttons;
      const r = tile(named, { id: 'mn' + i, label: p.name || 'Página', color: look[1], icon: { type: 'glyph', value: look[0] }, action: { type: 'page', page: p.id } }, box, i, null, { labels: true, labelSize: cols > 3 ? 'sm' : 'md', iconSize: 'md' });
      items.push(...r.items); if (r.hit) hits.push(Object.assign(r.hit, { p: p.id }));
      items.push({ k: 'r', x: box.x, y: box.y, w: box.w, h: box.h, r: r.hit.r, c: ctx.t.text, o: 1, bw: 3, bc: ctx.t.text, if: 'cur.' + p.id });   // de onde veio
    });
    return { items, hits };
  }

  // ---------- tela de descanso e modo sem PC ----------
  // relógio analógico: centro (cx,cy), raio R. o = { col (ponteiros), sec (cor do ponteiro de segundos, ou nada),
  // dial 'full' (aro + 12 marcadores) | 'dots' (4 pontos), face (fundo do mostrador, opcional), ring, tick, mv (dx/dy) }
  function analogClock(cx, cy, R, o) {
    const items = []; const add = (it) => items.push(Object.assign(it, o.mv || {}));
    const D = 2 * R + 1;
    if (o.face) add({ k: 'r', x: cx - R, y: cy - R, w: D, h: D, r: R + 1, c: o.face });
    if (o.dial === 'full') {
      add({ k: 'r', x: cx - R, y: cy - R, w: D, h: D, r: R + 1, c: o.ring, o: 1, bw: 2, bc: o.ring });
      for (let i = 0; i < 12; i++) {
        const big = i % 3 === 0;
        add({ k: 'h', x: cx, y: cy, an: i * 30, l0: R - (big ? Math.round(R * 0.2) : Math.round(R * 0.12)) - 4, l1: R - 6, w: big ? 3 : 2, c: big ? o.col : o.tick });
      }
    } else if (o.dial === 'dots') {
      for (let i = 0; i < 4; i++) add({ k: 'h', x: cx, y: cy, an: i * 90, l0: R - 4, l1: R - 4, w: Math.max(4, Math.round(R / 14)), c: o.tick });
    }
    add({ k: 'h', x: cx, y: cy, v: 'time.ah', l0: -Math.round(R * 0.1), l1: Math.round(R * 0.5), w: Math.max(4, Math.round(R / 12)), c: o.col });
    add({ k: 'h', x: cx, y: cy, v: 'time.am', l0: -Math.round(R * 0.1), l1: Math.round(R * 0.8), w: Math.max(3, Math.round(R / 18)), c: o.col });
    if (o.sec) add({ k: 'h', x: cx, y: cy, v: 'time.as', l0: -Math.round(R * 0.2), l1: Math.round(R * 0.86), w: 2, c: o.sec });
    const dot = Math.max(3, Math.round(R / 16));
    add({ k: 'r', x: cx - dot, y: cy - dot, w: 2 * dot + 1, h: 2 * dot + 1, r: dot + 1, c: o.sec || o.col });
    return items;
  }
  function saverColor(t, sv) {
    if (sv.color === 'white') return '#FFFFFF';
    if (sv.color === 'soft') return '#8B90A0';
    if (sv.color === 'custom' && hexOk(sv.custom)) return sv.custom;
    return t.accent;
  }
  // linha de baixo da tela de descanso: data e/ou temperatura (a temperatura só aparece quando existe)
  function infoLine(x, y, w, h, f, c, date, temp, mv) {
    const it = (v, cond) => Object.assign({ k: 't', x, y, w, h, f, c, al: 1, v }, cond, mv);
    if (date && temp) return [it('{time.date}  ·  {wx.temp.t}', { if: 'wx.temp.t' }), it('{time.date}', { nif: 'wx.temp.t' })];
    if (date) return [it('{time.date}', {})];
    if (temp) return [it('{wx.temp.t}', { if: 'wx.temp.t' })];
    return [];
  }
  function saverPage(ctx) {
    const { t, esp } = ctx; const sv = esp.saver || {}; const items = [{ k: 'r', x: 0, y: 0, w: W, h: H, c: '#000000' }];
    if (sv.mode === 'dim') { items.push({ k: 't', x: W - 130, y: H - 30, w: 120, h: 24, f: 3, c: '#3A3D46', al: 2, v: sv.h24 === false ? '{time.hm12}' : '{time.hm}' }); return { items, hits: [] }; }
    if (sv.mode === 'off') return { items, hits: [] };
    const col = saverColor(t, sv); const muted = '#8B90A0';
    const date = sv.date !== false; const temp = !!sv.temp; const info = date || temp;
    const still = sv.move === 'off' || sv.move === false; const bounce = sv.move === 'bounce';
    const analog = sv.clock === 'analog' || sv.clock === 'minimal';
    if (analog) {
      // o relógio analógico é grande: anda metade do digital para não sair da tela
      // quicando, ele fica menor (senão mal teria para onde andar) e usa o deslocamento inteiro
      const mv = bounce ? { dx: 'ss.dx', dy: 'ss.dy' } : still ? {} : { dx: 'ss.hx', dy: 'ss.hy' };
      const R = bounce ? (info ? 54 : 62) : (info ? 80 : 92); const total = 2 * R + 1 + (info ? 30 : 0); const cy = ((H - total) >> 1) + R;
      const classic = sv.clock === 'analog';
      items.push.apply(items, analogClock(W >> 1, cy, R, { col, sec: classic ? (sv.color === 'accent' || !sv.color ? '#FF453A' : t.accent) : null, dial: classic ? 'full' : 'dots', ring: '#2A2D36', tick: '#4A4E5A', mv }));
      items.push.apply(items, infoLine(0, cy + R + 10, W, 20, 2, muted, date, temp, mv));
      return { items, hits: [], col };
    }
    const mv = still ? {} : { dx: 'ss.dx', dy: 'ss.dy' };
    const secs = sv.clock === 'seconds'; const h12 = sv.h24 === false;
    const th = secs ? 54 : 72; const total = th + (h12 ? 22 : 0) + (info ? 26 : 0); let y = (H - total) >> 1;
    const v = secs ? (h12 ? '{time.hms12}' : '{time.hms}') : (h12 ? '{time.hm12}' : '{time.hm}');
    items.push(Object.assign({ k: 't', x: 0, y, w: W, h: th, f: secs ? 6 : 7, c: col, al: 1, v }, mv)); y += th;
    if (h12) { items.push(Object.assign({ k: 't', x: 0, y, w: W, h: 20, f: 3, c: col, al: 1, v: '{time.ampm}' }, mv)); y += 22; }
    if (info) items.push.apply(items, infoLine(0, y + 4, W, 20, 2, muted, date, temp, mv));
    return { items, hits: [], col };   // col = cor do relógio: é a que muda a cada batida
  }

  function offlinePage(ctx) {
    const { t, esp, icons } = ctx; const off = esp.offline || {}; const items = [background(t)]; const hits = [];
    const wxOn = off.on !== false; const analog = off.clock === 'analog'; const fc = wxOn && off.forecast !== false;
    const since = off.since !== false; const wake = off.wake !== false;
    const FOOT = 186;   // rodapé: há quanto tempo o PC está desligado + botão Ligar o PC
    const dial = (cx, cy, R, cond) => analogClock(cx, cy, R, { col: t.text, sec: t.accent, dial: 'full', face: t.surface, ring: shade(t.surface, lum(t.surface) > 0.5 ? -0.12 : 0.12), tick: t.muted }).map((it) => Object.assign(it, cond));
    // sem clima (desligado ou ainda sem dados): relógio grande no centro
    const big = (cond) => {
      const out = [];
      if (analog) {
        const R = 66; const cy = ((FOOT - (2 * R + 1) - 26) >> 1) + R;
        out.push.apply(out, dial(W >> 1, cy, R, cond));
        out.push(Object.assign({ k: 't', x: 0, y: cy + R + 6, w: W, h: 20, f: 2, c: t.muted, al: 1, v: '{time.dow}, {time.dm}' }, cond));
      } else {
        const y = (FOOT - 100) >> 1;
        out.push(Object.assign({ k: 't', x: 0, y, w: W, h: 72, f: 7, c: t.text, al: 1, v: '{time.hm}' }, cond));
        out.push(Object.assign({ k: 't', x: 0, y: y + 74, w: W, h: 22, f: 3, c: t.muted, al: 1, v: '{time.dow}, {time.dm}' }, cond));
      }
      return out;
    };
    if (!wxOn) items.push.apply(items, big({}));
    else {
      items.push.apply(items, big({ nif: 'wx.temp.t' }));
      const W_ = { if: 'wx.temp.t' };
      const HH = 96; const y0 = fc ? 8 : (FOOT - HH) >> 1;
      // relógio à esquerda
      if (analog) {
        const R = 44; const cx = 12 + R; const cy = y0 + (HH >> 1);
        items.push.apply(items, dial(cx, cy, R, W_));
        items.push(Object.assign({ k: 't', x: cx + R + 10, y: cy - 24, w: 178 - (cx + R + 10), h: 26, f: 4, c: t.text, al: 0, v: '{time.hm}' }, W_));
        items.push(Object.assign({ k: 't', x: cx + R + 10, y: cy + 4, w: 178 - (cx + R + 10), h: 16, f: 0, c: t.muted, al: 0, v: '{time.date}' }, W_));
      } else {
        items.push(Object.assign({ k: 't', x: 10, y: y0 + 2, w: 170, h: 68, f: 7, c: t.text, al: 0, v: '{time.hm}' }, W_));
        items.push(Object.assign({ k: 't', x: 12, y: y0 + 70, w: 166, h: 20, f: 2, c: t.muted, al: 0, v: '{time.date}' }, W_));
      }
      // clima agora à direita
      const bx = 182; const bw = W - 8 - bx;
      items.push(Object.assign({ k: 'r', x: bx, y: y0, w: bw, h: HH, r: 12, c: t.surface }, W_));
      items.push(Object.assign(wxIcon(ctx, bx + 4, y0 + 2, 48, 'wx.kind'), W_));
      items.push(Object.assign({ k: 't', x: bx + 52, y: y0 + 6, w: bw - 60, h: 40, f: 5, c: t.text, al: 2, v: '{wx.temp.t}' }, W_));
      items.push(Object.assign({ k: 't', x: bx + 8, y: y0 + 52, w: bw - 16, h: 14, f: 0, c: t.text, al: 0, v: '{wx.desc}' }, W_));
      items.push(Object.assign({ k: 't', x: bx + 8, y: y0 + 66, w: bw - 16, h: 14, f: 0, c: t.muted, al: 0, v: '{wx.mm.t}' }, W_));
      items.push(Object.assign({ k: 't', x: bx + 8, y: y0 + 80, w: bw - 16, h: 14, f: 0, c: t.muted, al: 0, v: '{wx.hw.t}' }, W_));
      // próximos 3 dias
      if (fc) {
        cells({ x: 8, y: y0 + HH + 8, w: W - 16, h: 70 }, 3, 1, 6).forEach((b, i) => {
          const p = 'wx.d' + (i + 1);
          items.push(Object.assign({ k: 'r', x: b.x, y: b.y, w: b.w, h: b.h, r: 10, c: t.surface }, W_));
          items.push(Object.assign({ k: 't', x: b.x, y: b.y + 4, w: b.w, h: 16, f: 1, c: t.muted, al: 1, v: '{' + p + '.lbl}' }, W_));
          items.push(Object.assign(wxIcon(ctx, b.x + 8, b.y + 28, 32, p + '.kind'), W_));
          items.push(Object.assign({ k: 't', x: b.x + 42, y: b.y + 30, w: b.w - 48, h: 28, f: 2, c: t.text, al: 1, v: '{' + p + '.t}' }, W_));
        });
      }
    }
    // rodapé
    const fy = FOOT + 6; const bw = 138; const bh = 40;
    if (wake) {
      const bx = W - 8 - bw; const s = 20;
      items.push({ k: 'r', x: bx, y: fy, w: bw, h: bh, r: 12, c: t.accent });
      items.push({ k: 'i', x: bx + 10, y: fy + ((bh - s) >> 1), id: icons.id({ k: 'g', v: 'power', c: '#FFFFFF', s }) });
      items.push({ k: 't', x: bx + 34, y: fy, w: bw - 38, h: bh, f: 3, c: '#FFFFFF', al: 0, v: 'Ligar o PC' });
      hits.push({ t: 'cmd', n: 'pc:wake', x: bx, y: fy, w: bw, h: bh, r: 12 });
    }
    const tw = wake ? W - 8 - bw - 8 - 10 : W - 20; const tx = 10; const al = wake ? 0 : 1;
    if (since) {
      items.push({ k: 't', x: tx, y: fy, w: tw, h: 20, f: 1, c: t.text, al, v: '{off.since}' });
      items.push({ k: 't', x: tx, y: fy + 20, w: tw, h: 18, f: 0, c: t.muted, al, v: '{off.msg}' });
    } else items.push({ k: 't', x: tx, y: fy + 10, w: tw, h: 20, f: 0, c: t.muted, al, v: '{off.msg}' });
    return { items, hits };
  }

  const BUILDERS = { buttons: pageButtons, apps: pageButtons, clock: pageClock, weather: pageWeather, hardware: pageHardware, storage: pageStorage, media: pageMedia, spotify: pageSpotify, discord: pageDiscord, mixer: pageMixer, net: pageNet, battery: pageBattery, dash: pageDash, notes: pageNotes };

  function build(esp) {
    const icons = new Icons(); const t = themeOf(esp); const ctx = { esp, t, icons };
    const all = (esp.pages || []).slice(0, SPEC.PAGE_MAX);
    const visible = all.filter((p) => !p.hidden);
    const dotsOn = (esp.style || {}).dots !== false && visible.length > 1;
    const menuOn = all.length > 1; const tap = menuOn && (esp.status || {}).on !== false && (esp.menu || {}).tap !== false;
    // toque na barra do topo: abre o menu; no menu, volta
    const bar = (to) => ({ t: 'page', p: to, x: 0, y: 0, w: W, h: SPEC.STATUS_H + 4, r: 0 });
    // puxador na barra: mostra que ela abre alguma coisa
    const grip = tap ? [{ k: 'r', x: (W >> 1) - 14, y: SPEC.STATUS_H + 1, w: 28, h: 3, r: 2, c: t.muted, a: 170 }] : [];
    const pages = all.map((p) => {
      const idx = visible.indexOf(p);
      const area = frameArea(esp, dotsOn && idx >= 0);
      const fn = BUILDERS[p.type] || pageButtons;
      const r = fn(ctx, p, area);
      const items = [background(t, p)].concat(r.items, statusBar(esp, t, p), grip, dotsOn ? dotsBar(t, idx, visible.length) : []);
      return { id: p.id, name: p.name, type: p.type, hidden: !!p.hidden, items, hits: tap ? r.hits.concat(bar(SPEC.MENU_ID)) : r.hits };
    });
    if (menuOn) {
      const m = { id: SPEC.MENU_ID, name: 'Páginas', type: 'menu', hidden: true }; const r = menuPage(ctx, all);
      pages.push(Object.assign(m, { items: [background(t)].concat(r.items, statusBar(esp, t, m), grip), hits: tap ? r.hits.concat(bar('@back')) : r.hits }));
    }
    return { pages, saver: saverPage(ctx), offline: offlinePage(ctx), icons: icons.list, accent: t.accent, theme: t };
  }

  // posição de cada espaço de botão de uma página (para o editor clicar e selecionar)
  function slotBoxes(esp, page) {
    if (!page || (page.type !== 'buttons' && page.type !== 'apps')) return [];
    const visible = (esp.pages || []).filter((p) => !p.hidden);
    const dotsOn = (esp.style || {}).dots !== false && visible.length > 1 && !page.hidden;
    const o = page.opts || {}; const g = esp.grid || { cols: 4, rows: 3 }; const apps = page.type === 'apps';
    return cells(folderArea(page, frameArea(esp, dotsOn)), o.cols || (apps ? 4 : g.cols), o.rows || (apps ? 2 : g.rows), SPEC.GAP);
  }

  return { SP: { PL: SP_PL, Q: SP_Q, DEV: SP_DEV, LY: SP_LY, LYN: SP_LYN }, build, themeOf, cells, slotBoxes, folderParent, dashBoxes, dashWidgets, DASH_SLOTS, PAGE_LOOK, WX_KINDS, LH, shade, lum, HW_LABEL };
});
