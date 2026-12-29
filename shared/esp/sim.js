/* Cranko Deck ESP32 - a placa virtual (simulador). Mesmo comportamento do firmware (firmware/src/ui.cpp):
   toque curto/longo, deslizar para trocar de página, gestos, confirmação, aviso, tela de descanso e modo noturno. */
(function () {
  'use strict';
  const X = window.XESP; const SPEC = X.SPEC; const W = SPEC.W; const H = SPEC.H;

  function Device(canvas, hooks) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.hooks = hooks || {};
    this.F = new X.Frame(W, H); this.F2 = new X.Frame(W, H); this.img = this.ctx.createImageData(W, H);
    this.L = null; this.assets = null; this.esp = {}; this.vals = {}; this.local = { 'link.kind': 'SIM' };
    this.page = 0; this.tr = null; this.toastT = 0; this.toastMsg = ''; this.toastErr = false; this.confirm = null;
    this.idleAt = Date.now(); this.saver = false; this.offline = false; this.down = null; this.lastBgTap = 0; this.dirty = true;
    this.lastSs = 0;
    this._bind();
    this.timer = setInterval(() => this.tick(), 33);
  }
  Device.prototype.destroy = function () { clearInterval(this.timer); this._unbind(); };

  // ---------- dados ----------
  Device.prototype.setConfig = function (L, assets, esp) {
    const curId = this.L && this.L.pages[this.page] && this.L.pages[this.page].id;
    this.L = L; this.assets = assets; this.esp = esp || {};
    let i = curId ? L.pages.findIndex((p) => p.id === curId) : -1; if (i < 0) i = Math.min(this.page, L.pages.length - 1);
    this.page = Math.max(0, i); this.dirty = true;
  };
  Device.prototype.setVals = function (v) { Object.assign(this.vals, v); this.dirty = true; };
  Device.prototype.setOffline = function (on) {
    if (on && !this.offline) { this.offAt = Date.now(); this.offMin = -1; }
    this.offline = !!on; this.local['link.kind'] = on ? '' : 'SIM'; this.local['off.msg'] = on ? 'Sem conexão com o PC' : ''; this.dirty = true;
  };
  Device.prototype.gotoId = function (id) { if (id === SPEC.SLEEP_ID) { this.sleepNow(); return; } const i = this.L ? this.L.pages.findIndex((p) => p.id === id) : -1; if (i >= 0) this.go(i, i > this.page ? 1 : -1); };
  Device.prototype.showToast = function (msg, err) { this.toastMsg = msg; this.toastErr = !!err; this.toastT = Date.now() + 1800; this.dirty = true; };
  Device.prototype.currentId = function () { return this.L && this.L.pages[this.page] ? this.L.pages[this.page].id : ''; };

  Device.prototype.allVals = function () {
    return Object.assign({}, this.vals, X.timeValsOf(new Date()), this.local);
  };
  Device.prototype.visible = function () { return this.L ? this.L.pages.map((p, i) => (p.hidden ? -1 : i)).filter((i) => i >= 0) : []; };

  // ---------- navegação ----------
  Device.prototype.inMenu = function () { return this.currentId() === SPEC.MENU_ID; };
  Device.prototype.goBack = function () {   // sai do menu para a página de antes
    const i = this.L.pages.findIndex((p) => p.id === this.back); this.go(i >= 0 ? i : (this.visible()[0] || 0), -1);
  };
  Device.prototype.go = function (i, dir) {
    if (!this.L || i === this.page || i < 0 || i >= this.L.pages.length) return;
    if (this.L.pages[i].id === SPEC.MENU_ID) { if (this.back) this.local['cur.' + this.back] = 0; this.back = this.currentId(); this.local['cur.' + this.back] = 1; }
    const fx = this.esp.transition || 'slide';
    this.tr = fx === 'none' ? null : { from: this.page, fx, dir: dir || 1, t0: Date.now(), ms: fx === 'fade' ? 220 : 240 };
    this.page = i; this.dirty = true; this.confirm = null;
    if (this.hooks.pageView) this.hooks.pageView(this.L.pages[i].id);
  };
  Device.prototype.step = function (d) {
    if (this.inMenu()) { this.goBack(); return; }
    const vis = this.visible(); let k = vis.indexOf(this.page);
    if (k < 0) { if (vis.length) this.go(vis[0], d); return; }
    k += d; if (k < 0 || k >= vis.length) return;
    this.go(vis[k], d);
  };

  // ---------- desenho ----------
  Device.prototype.screenList = function () {
    if (this.saver && this.L) {
      const S = this.L.saver; const b = this.bnc;
      return b && b.hue >= 0 ? S.items.map((it) => (it.c === S.col ? Object.assign({}, it, { c: SPEC.BOUNCE_COLORS[b.hue] }) : it)) : S.items;
    }
    if (this.offline && this.L) return this.L.offline.items;
    return this.L && this.L.pages[this.page] ? this.L.pages[this.page].items : [];
  };
  // agenda de brilho (igual a schedHit() de firmware/src/core/device.cpp): m = minuto do dia, wd = dia da semana (0 = domingo)
  function schedHit(s, m, wd) {
    const day = (w) => ((s.days == null ? 127 : s.days) >> w) & 1;
    if (s.from === s.to) return !!day(wd);
    if (s.from < s.to) return m >= s.from && m < s.to && !!day(wd);
    if (m >= s.from) return !!day(wd);
    return m < s.to && !!day((wd + 6) % 7);
  }
  Device.schedHit = schedHit;
  Device.prototype.nightAlpha = function () {
    const b = this.esp.board || {}; let level = b.brightness == null ? 100 : b.brightness;
    const sc = b.sched || {}; const d = new Date(); const m = d.getHours() * 60 + d.getMinutes();
    if (sc.on) { const hit = (sc.items || []).find((s) => schedHit(s, m, d.getDay())); if (hit) level = hit.level; }
    const sv = this.esp.saver || {};
    if (this.saver) level = sv.mode === 'off' ? 0 : Math.min(level, sv.level == null ? 100 : sv.level);
    return Math.max(0, Math.min(255, Math.round((100 - level) * 2.3)));
  };
  Device.prototype.render = function () {
    const F = this.F; const v = this.allVals(); const A = this.assets;
    F.ox = 0; F.oy = 0; F.noclip();
    if (!this.L || !A) { F.clear(0x000000); this.blit(); return; }
    const tr = this.tr; const now = Date.now();
    if (tr && !this.saver && !this.offline) {
      const p = Math.min(1, (now - tr.t0) / tr.ms); const e = 1 - (1 - p) * (1 - p);
      const from = this.L.pages[tr.from].items; const to = this.L.pages[this.page].items;
      if (tr.fx === 'fade') {
        const a = Math.round(e * 255);
        X.drawList(F, from, v, A);
        const G = this.F2; G.noclip(); G.ox = 0; G.oy = 0; X.drawList(G, to, v, A);
        for (let k = 0; k < F.px.length; k++) {
          const s = G.px[k]; const d = F.px[k];
          const r = ((X.r8(s) * a + X.r8(d) * (255 - a) + 127) / 255) | 0; const g = ((X.g8(s) * a + X.g8(d) * (255 - a) + 127) / 255) | 0; const b = ((X.b8(s) * a + X.b8(d) * (255 - a) + 127) / 255) | 0;
          F.px[k] = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
        }
      } else {
        const off = Math.round(e * W) * tr.dir;   // a nova página entra pelo lado do gesto
        F.ox = -off; F.clip(0, 0, W, H); X.drawList(F, from, v, A);
        F.ox = tr.dir > 0 ? W - Math.abs(off) : -(W - Math.abs(off));
        X.drawList(F, to, v, A);
        F.ox = 0; F.noclip();
      }
      if (p >= 1) this.tr = null;
    } else X.drawList(F, this.screenList(), v, A);
    if (this.down && this.down.hit && this.down.pressed && !this.saver) X.drawPressed(F, this.down.hit);
    if (this.confirm) X.drawConfirm(F, A, this.confirm.title, X.hex888(this.L.accent));
    if (this.toastT > now) X.drawToast(F, A, this.toastMsg, this.toastErr);
    X.dim(F, this.nightAlpha());
    this.blit();
  };
  Device.prototype.blit = function () {
    const px = this.F.px; const d = this.img.data;
    for (let k = 0; k < px.length; k++) { const p = px[k]; d[k * 4] = X.r8(p); d[k * 4 + 1] = X.g8(p); d[k * 4 + 2] = X.b8(p); d[k * 4 + 3] = 255; }
    this.ctx.putImageData(this.img, 0, 0);
  };
  Device.prototype.tick = function () {
    const now = Date.now(); const sv = this.esp.saver || {};
    const offSaver = (this.esp.offline || {}).saver !== false;
    if (sv.on && !this.saver && (!this.offline || offSaver) && now - this.idleAt > Math.max(1, sv.after || 5) * 60000) { this.saver = true; this.dirty = true; }
    if (this.bouncing()) this.bounce(now); else this.bnc = null;
    if (this.saver && !this.bnc && now - this.lastSs > 30000) {
      this.lastSs = now; const dx = Math.round((Math.random() - 0.5) * 120); const dy = Math.round((Math.random() - 0.5) * 90);
      Object.assign(this.local, { 'ss.dx': dx, 'ss.dy': dy, 'ss.hx': Math.trunc(dx / 2), 'ss.hy': Math.trunc(dy / 2) }); this.dirty = true;
    }
    if (this.offline) { const m = Math.floor((now - (this.offAt || now)) / 60000); if (m !== this.offMin) { this.offMin = m; this.local['off.since'] = X.offSince(m); this.dirty = true; } }
    const sec = Math.floor(now / 1000); if (sec !== this.lastSec) { this.lastSec = sec; this.dirty = true; }
    if (this.tr || (this.toastT && this.toastT + 50 > now)) this.dirty = true;
    if (this.dirty) { this.dirty = false; this.render(); }
  };
  // relógio quicando nas bordas, como o logo do DVD (igual a Device::bounce de firmware/src/core/device.cpp)
  Device.prototype.bouncing = function () { const sv = this.esp.saver || {}; return !!(this.saver && this.L && this.assets && sv.mode === 'clock' && sv.move === 'bounce'); };
  Device.prototype.bounce = function (now) {
    const sv = this.esp.saver; let b = this.bnc;
    if (!b) {
      const r = (n) => Math.round((Math.random() * 2 - 1) * n);
      b = this.bnc = { x: r(40), y: r(30), dx: Math.random() < 0.5 ? -1 : 1, dy: Math.random() < 0.5 ? -1 : 1, hue: -1, t: now }; this.dirty = true;
    }
    if (!sv.hue) b.hue = -1;
    const step = (sv.speed || 4) * SPEC.BOUNCE_PX * Math.min(100, now - b.t) / 1000; b.t = now;
    const box = X.moveBox(this.L.saver.items, this.allVals(), this.assets); if (!box) return;
    let hit = false;
    const axis = (k, d, lo, hi) => {
      if (hi <= lo) { b[k] = (lo + hi) / 2; return; }   // não cabe: fica parado no meio
      b[k] += b[d] * step;
      if (b[k] <= lo) { b[k] = lo; if (b[d] < 0) { b[d] = 1; hit = true; } } else if (b[k] >= hi) { b[k] = hi; if (b[d] > 0) { b[d] = -1; hit = true; } }
    };
    axis('x', 'dx', -box.x, W - box.x - box.w); axis('y', 'dy', -box.y, H - box.y - box.h);
    if (hit && sv.hue) { b.hue = (b.hue + 1) % SPEC.BOUNCE_COLORS.length; this.dirty = true; }
    const x = Math.floor(b.x + 0.5); const y = Math.floor(b.y + 0.5);
    if (x !== this.local['ss.dx'] || y !== this.local['ss.dy']) { this.local['ss.dx'] = x; this.local['ss.dy'] = y; this.dirty = true; }
  };
  // suspender a tela (gesto): vale mesmo com a tela de descanso automática desligada
  Device.prototype.sleepNow = function () { this.confirm = null; this.saver = true; this.dirty = true; };
  Device.prototype.startSaverNow = function () { if ((this.esp.saver || {}).on !== false) { this.saver = true; this.dirty = true; } };

  // ---------- toque ----------
  Device.prototype.hitAt = function (x, y) {
    if (!this.L) return null; const p = this.L.pages[this.page]; if (!p) return null; const v = this.allVals();
    for (const h of p.hits) {
      if (h.if && !X.truthy(v[h.if])) continue;
      if (x >= h.x && y >= h.y && x < h.x + h.w && y < h.y + h.h) return h;
    }
    return null;
  };
  Device.prototype.click = function () { if ((this.esp.board || {}).click !== false && this.hooks.click) this.hooks.click(); };
  Device.prototype.slide = function (h, x, y) {
    const p = h.vert ? Math.round((h.y + h.h - 1 - y) * 1000 / Math.max(1, h.h - 1)) : Math.round((x - h.x) * 1000 / Math.max(1, h.w - 1));
    const v = Math.max(0, Math.min(1000, p)); this.vals[h.v] = v; this.dirty = true;
    const now = Date.now(); if (!this.down.sent || now - this.down.sent > 90) { this.down.sent = now; if (this.hooks.cmd) this.hooks.cmd(h.n, { i: h.i, v: Math.round(v / 10) }); }
  };
  Device.prototype.onDown = function (x, y) {
    if (this.hold) return;   // prévia: só mostra
    this.idleAt = Date.now();
    if (this.saver) { this.saver = false; this.dirty = true; this.down = { consumed: true }; return; }
    if (this.offline) {   // sem PC: só os botões da própria tela (Ligar o PC)
      const v = this.allVals(); const hit = this.L && (this.L.offline.hits || []).find((h) => (!h.if || X.truthy(v[h.if])) && x >= h.x && y >= h.y && x < h.x + h.w && y < h.y + h.h);
      if (hit) { this.click(); if (this.hooks.cmd) this.hooks.cmd(hit.n, hit.a); }
      this.down = { consumed: true }; return;
    }
    if (this.confirm) {
      const b = X.confirmBox(W, H); const inR = (r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
      if (inR(b.yes)) { const c = this.confirm; this.confirm = null; this.click(); c.yes(); } else if (inR(b.no)) { this.confirm = null; this.click(); }
      this.dirty = true; this.down = { consumed: true }; return;
    }
    const hit = this.hitAt(x, y);
    this.down = { x, y, t: Date.now(), hit, pressed: !!hit && hit.t !== 'sl', moved: false };
    if (hit && hit.t === 'sl') this.slide(hit, x, y);
    this.dirty = true;
    if (hit && hit.lg) this.down.lt = setTimeout(() => { const d = this.down; if (d && d.hit === hit && !d.moved) { d.consumed = true; d.pressed = false; this.click(); this.firePress(hit, true); this.dirty = true; } }, SPEC.LONG_MS);
  };
  Device.prototype.onMove = function (x, y) {
    const d = this.down; if (!d || d.consumed) return;
    if (d.hit && d.hit.t === 'sl') { this.slide(d.hit, x, y); return; }
    if (Math.abs(x - d.x) > 10 || Math.abs(y - d.y) > 10) { d.moved = true; d.pressed = false; this.dirty = true; }
  };
  Device.prototype.onUp = function (x, y) {
    const d = this.down; this.down = null; if (!d) return; clearTimeout(d.lt); this.dirty = true;
    if (d.consumed) return;
    const h = d.hit;
    if (h && h.t === 'sl') { if (this.hooks.cmd) this.hooks.cmd(h.n, { i: h.i, v: Math.round((this.vals[h.v] | 0) / 10) }); return; }
    const dx = x - d.x; const dy = y - d.y;
    if (Math.abs(dx) > SPEC.SWIPE_PX && Math.abs(dx) > Math.abs(dy)) { this.step(dx < 0 ? 1 : -1); return; }
    if (Math.abs(dy) > SPEC.SWIPE_PX && Math.abs(dy) > Math.abs(dx)) { if (this.inMenu()) this.goBack(); else this.gesture(dy < 0 ? 'up' : 'down'); return; }
    if (d.moved) return;
    if (!h) {
      const now = Date.now();
      if (now - this.lastBgTap < SPEC.DOUBLE_MS) { this.lastBgTap = 0; this.gesture('double'); } else this.lastBgTap = now;
      return;
    }
    this.click(); this.tap(h);
  };
  Device.prototype.gesture = function (g) { if (this.hooks.gesture) this.hooks.gesture(g, this.currentId()); };
  Device.prototype.firePress = function (h, long) { if (this.hooks.press) this.hooks.press(this.currentId(), h.i, long); };
  Device.prototype.tap = function (h) {
    if (h.t === 'page' && h.p === '@back') { this.goBack(); return; }
    if (h.t === 'page') { const i = this.L.pages.findIndex((p) => p.id === h.p); if (i >= 0) this.go(i, i > this.page ? 1 : -1); return; }
    if (h.t === 'cmd') { if (this.hooks.cmd) this.hooks.cmd(h.n, h.a); return; }
    if (h.t === 'press') {
      const run = () => { if (h.tg) this.local[h.tg] = this.local[h.tg] ? 0 : 1; this.firePress(h, false); this.dirty = true; };
      if (h.cf) this.confirm = { title: h.cf, yes: run }; else run();
    }
  };

  // eventos do mouse no canvas (escala para 320x240)
  Device.prototype._pt = function (e) { const r = this.cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) * W / r.width), Math.floor((e.clientY - r.top) * H / r.height)]; };
  Device.prototype._bind = function () {
    this._d = (e) => { e.preventDefault(); this.cv.setPointerCapture(e.pointerId); const [x, y] = this._pt(e); this.onDown(x, y); };
    this._m = (e) => { if (!this.down) return; const [x, y] = this._pt(e); this.onMove(x, y); };
    this._u = (e) => { const [x, y] = this._pt(e); this.onUp(x, y); };
    this.cv.addEventListener('pointerdown', this._d); this.cv.addEventListener('pointermove', this._m); this.cv.addEventListener('pointerup', this._u); this.cv.addEventListener('pointercancel', this._u);
  };
  Device.prototype._unbind = function () { this.cv.removeEventListener('pointerdown', this._d); this.cv.removeEventListener('pointermove', this._m); this.cv.removeEventListener('pointerup', this._u); this.cv.removeEventListener('pointercancel', this._u); };

  X.Device = Device;
})();
