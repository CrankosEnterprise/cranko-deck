/* Cranko Deck - base das páginas animadas (PC e celular) */
(function () {
  'use strict';
  const XD = (window.XD = window.XD || {});
  XD.pages = {};

  // ---------- DOM ----------
  XD.h = function (tag, cls, html) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (html != null) el.innerHTML = html;
    return el;
  };
  XD.txt = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- formatação (pt-BR) ----------
  const nf = new Intl.NumberFormat('pt-BR');
  XD.fmt = {
    num: (n) => nf.format(Math.round(n)),
    pad: (n) => String(n).padStart(2, '0'),
    compact(n) {
      n = Math.abs(n) < 1 ? 0 : n;
      if (n >= 1e9) return (n / 1e9).toFixed(1).replace('.', ',') + ' bi';
      if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace('.', ',') + ' mi';
      if (n >= 1e4) return (n / 1e3).toFixed(1).replace('.', ',') + ' mil';
      return nf.format(Math.round(n));
    },
    signed(n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + nf.format(Math.abs(Math.round(n))); },
    bytes(n) { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return n.toFixed(n >= 100 || i === 0 ? 0 : 1).replace('.', ',') + ' ' + u[i]; },
    rate(n) { return XD.fmt.bytes(n).replace(' ', ' ') + '/s'; },
    gb(n) { return (n / 1073741824).toFixed(1).replace('.', ','); },
    temp(n, units) { return n == null ? '—' : Math.round(n) + '°' + (units === 'f' ? 'F' : ''); },
    uptime(s) { const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); const m = Math.floor((s % 3600) / 60); return (d ? d + 'd ' : '') + h + 'h ' + XD.fmt.pad(m) + 'm'; }
  };

  // ---------- relógio ----------
  const fcache = {};
  XD.clockParts = function (tz, h24) {
    const key = (tz || '') + '|' + (h24 !== false);
    let f = fcache[key];
    if (!f) {
      const base = { hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
      const o = h24 !== false ? Object.assign({ hourCycle: 'h23' }, base) : Object.assign({ hour12: true }, base);
      try { f = new Intl.DateTimeFormat('pt-BR', Object.assign({ timeZone: tz || undefined }, o)); } catch (_) { f = new Intl.DateTimeFormat('pt-BR', o); }
      fcache[key] = f;
    }
    const p = {};
    f.formatToParts(new Date()).forEach((x) => { p[x.type] = x.value; });
    const hh = p.hour; const mm = p.minute; const ss = p.second;
    let d24; try { d24 = new Date(new Date().toLocaleString('en-US', { timeZone: tz || undefined })); } catch (_) { d24 = new Date(); }
    return {
      hh, mm, ss, hNum: d24.getHours(), mNum: Number(mm), sNum: Number(ss), ms: Date.now() % 1000,
      weekday: p.weekday, day: p.day, month: p.month, year: p.year, ampm: p.dayPeriod ? String(p.dayPeriod).toUpperCase() : '', date: p.weekday.charAt(0).toUpperCase() + p.weekday.slice(1) + ', ' + p.day + ' de ' + p.month, dt: d24
    };
  };
  XD.tzName = (tz) => (tz ? tz.split('/').pop().replace(/_/g, ' ') : 'Local');

  // ---------- loop com limpeza ----------
  XD.loop = function (fn, ms) {
    let stopped = false; let id = 0;
    if (ms) { id = setInterval(() => { if (!stopped && !document.hidden) fn(); }, ms); fn(); return { stop() { stopped = true; clearInterval(id); } }; }
    let last = 0;
    const tick = (t) => { if (stopped) return; id = requestAnimationFrame(tick); if (document.hidden) return; fn(t, t - last); last = t; };
    id = requestAnimationFrame(tick);
    return { stop() { stopped = true; cancelAnimationFrame(id); } };
  };

  // ---------- odômetro (dígitos que rolam) ----------
  XD.odometer = function (host) {
    host.classList.add('odo');
    let key = null; let cols = [];
    function build(str) {
      host.textContent = ''; cols = [];
      for (const ch of str) {
        if (/\d/.test(ch)) {
          const w = XD.h('span', 'odo-d'); const c = XD.h('span', 'odo-c');
          for (let i = 0; i < 10; i++) c.appendChild(XD.h('span', '', String(i)));
          w.appendChild(c); host.appendChild(w); cols.push(c);
        } else host.appendChild(XD.h('span', 'odo-s', ch));
      }
    }
    return {
      set(n) {
        const str = XD.fmt.num(n); const k = str.replace(/\d/g, '0');
        if (k !== key) { build(str); key = k; cols.forEach((c) => { c.style.transition = 'none'; c.style.transform = 'translateY(0)'; }); void host.offsetWidth; }
        let i = 0;
        for (const ch of str) if (/\d/.test(ch)) { const c = cols[i++]; c.style.transition = 'transform 1.2s cubic-bezier(.16,.9,.2,1)'; c.style.transform = 'translateY(-' + (Number(ch) * 10) + '%)'; }
      }
    };
  };

  // ---------- gráfico de linha curto (SVG) ----------
  XD.spark = function (values, o) {
    o = o || {}; const w = o.w || 100; const hgt = o.h || 32; const color = o.color || '#fff';
    const v = (values || []).filter((x) => Number.isFinite(x));
    if (v.length < 2) return '<svg viewBox="0 0 ' + w + ' ' + hgt + '" preserveAspectRatio="none"><line x1="0" y1="' + hgt / 2 + '" x2="' + w + '" y2="' + hgt / 2 + '" stroke="' + color + '" stroke-opacity=".35" stroke-width="1.5" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/></svg>';
    const min = Math.min.apply(null, v); const max = Math.max.apply(null, v); const span = max - min || 1;
    const pad = 3;
    const pts = v.map((x, i) => [(i / (v.length - 1)) * w, hgt - pad - ((x - min) / span) * (hgt - pad * 2)]);
    let d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
    for (let i = 1; i < pts.length; i++) { const p = pts[i - 1]; const q = pts[i]; const cx = ((p[0] + q[0]) / 2).toFixed(1); d += ' C' + cx + ' ' + p[1].toFixed(1) + ' ' + cx + ' ' + q[1].toFixed(1) + ' ' + q[0].toFixed(1) + ' ' + q[1].toFixed(1); }
    const id = 'g' + Math.random().toString(36).slice(2, 7);
    const last = pts[pts.length - 1];
    return '<svg viewBox="0 0 ' + w + ' ' + hgt + '" preserveAspectRatio="none"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + color + '" stop-opacity=".45"/><stop offset="1" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs>' +
      (o.fill === false ? '' : '<path d="' + d + ' L' + w + ' ' + hgt + ' L0 ' + hgt + ' Z" fill="url(#' + id + ')" class="sp-area"/>') +
      '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="sp-line" vector-effect="non-scaling-stroke"/>' +
      (o.dot === false ? '' : '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="2.6" fill="#fff" class="sp-dot" vector-effect="non-scaling-stroke"/>') + '</svg>';
  };

  // ---------- ícones de clima animados (arte própria) ----------
  const CLOUD = '<path class="wx-cloud" d="M18 46A10 10 0 0 1 18 26A13 13 0 0 1 43 24A11 11 0 0 1 46 46Z"/>';
  const BOLT = '<path class="wx-bolt" d="M34 38l-7 10h5l-3 9 9-12h-5l3-7z"/>';
  XD.wxIcon = function (kind, isDay) {
    const day = isDay !== false;
    let inner = '';
    const sun = '<g class="wx-sun"><g class="wx-rays">' + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => '<line x1="32" y1="6" x2="32" y2="13" transform="rotate(' + a + ' 32 32)"/>').join('') + '</g><circle cx="32" cy="32" r="11"/></g>';
    const moon = '<g class="wx-moon"><path d="M40 12a20 20 0 1 0 12 30A17 17 0 0 1 40 12z"/><circle class="wx-star" cx="16" cy="14" r="1.6"/><circle class="wx-star s2" cx="50" cy="12" r="1.2"/><circle class="wx-star s3" cx="10" cy="34" r="1.2"/></g>';
    switch (kind) {
      case 'clear': inner = day ? sun : moon; break;
      case 'partly': inner = (day ? '<g transform="translate(-10 -8) scale(.8)">' + sun + '</g>' : '<g transform="translate(-6 -6) scale(.75)">' + moon + '</g>') + '<g transform="translate(6 4)">' + CLOUD + '</g>'; break;
      case 'cloudy': inner = '<g transform="translate(-6 -6) scale(.8)" opacity=".6">' + CLOUD + '</g>' + CLOUD; break;
      case 'fog': inner = CLOUD + '<g class="wx-fog"><line x1="14" y1="50" x2="50" y2="50"/><line x1="20" y1="56" x2="54" y2="56"/></g>'; break;
      case 'drizzle': inner = CLOUD + '<g class="wx-drops small"><line class="d1" x1="26" y1="50" x2="24" y2="55"/><line class="d2" x1="36" y1="50" x2="34" y2="55"/></g>'; break;
      case 'rain': inner = CLOUD + '<g class="wx-drops"><line class="d1" x1="24" y1="50" x2="21" y2="58"/><line class="d2" x1="33" y1="50" x2="30" y2="58"/><line class="d3" x1="42" y1="50" x2="39" y2="58"/></g>'; break;
      case 'snow': inner = CLOUD + '<g class="wx-flakes"><circle class="f1" cx="24" cy="52" r="2"/><circle class="f2" cx="33" cy="54" r="2"/><circle class="f3" cx="42" cy="52" r="2"/></g>'; break;
      case 'storm': inner = '<g class="storm">' + CLOUD + '</g>' + BOLT; break;
      default: inner = CLOUD;
    }
    return '<svg class="wx-ic k-' + kind + '" viewBox="0 0 64 64" aria-hidden="true">' + inner + '</svg>';
  };

  // ---------- contexto e montagem ----------
  XD.makeCtx = function (settings, accounts, data) {
    const subs = {};
    return {
      settings: settings || {}, accounts: accounts || [], data: data || {},
      cmd() { return Promise.resolve({ ok: false }); },
      on(ev, fn) { (subs[ev] = subs[ev] || new Set()).add(fn); return () => subs[ev] && subs[ev].delete(fn); },
      emit(ev, payload) { this.data[ev] = payload; (subs[ev] || []).forEach((fn) => { try { fn(payload); } catch (_) { /* */ } }); }
    };
  };
  XD.registerPage = function (type, impl) { XD.pages[type] = impl; };
  XD.mountPage = function (root, page, ctx) {
    root.textContent = '';
    const box = XD.h('div', 'pgc');
    const el = XD.h('div', 'pg pg-' + page.type);
    el.style.setProperty('--ac', (page.opts && (page.opts.color || page.opts.accent)) || (ctx.settings && ctx.settings.accent) || '#0A84FF');
    box.appendChild(el); root.appendChild(box);
    const impl = XD.pages[page.type];
    if (!impl) { el.textContent = 'Página desconhecida'; return { destroy() {} }; }
    const inst = impl.mount(el, page, ctx) || {};
    return { el, destroy() { try { inst.destroy && inst.destroy(); } catch (_) { /* */ } root.textContent = ''; } };
  };
  XD.PAGE_LABELS = { buttons: 'Botões', clock: 'Relógio', weather: 'Clima agora', forecast: 'Previsão da semana', hardware: 'Monitor de hardware', social: 'Redes sociais', widgets: 'Widgets', nowplaying: 'Tocando agora', audio: 'Visualizador de áudio', discord: 'Discord', video: 'Vídeo do YouTube', speaker: 'Caixa de som' };
})();
