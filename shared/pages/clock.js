/* Cranko Deck - páginas de relógio (neon, flip, analógico, minimal, matrix, mundo) */
(function () {
  'use strict';
  const XD = window.XD; const h = XD.h;

  function analog(opt) {
    opt = opt || {};
    const ticks = Array.from({ length: 60 }, (_, i) => { const a = (i * 6 * Math.PI) / 180; const big = i % 5 === 0; const r1 = big ? 84 : 89; return '<line x1="' + (100 + Math.sin(a) * r1).toFixed(2) + '" y1="' + (100 - Math.cos(a) * r1).toFixed(2) + '" x2="' + (100 + Math.sin(a) * 94).toFixed(2) + '" y2="' + (100 - Math.cos(a) * 94).toFixed(2) + '" class="' + (big ? 'tk big' : 'tk') + '"/>'; }).join('');
    const nums = opt.numerals === false ? '' : Array.from({ length: 12 }, (_, i) => { const n = i + 1; const a = (n * 30 * Math.PI) / 180; return '<text x="' + (100 + Math.sin(a) * 70).toFixed(1) + '" y="' + (100 - Math.cos(a) * 70 + 5).toFixed(1) + '" class="nm">' + n + '</text>'; }).join('');
    const el = h('div', 'an');
    el.innerHTML = '<svg viewBox="0 0 200 200"><circle class="face" cx="100" cy="100" r="97"/>' + ticks + nums + '<text class="brand" x="100" y="136">CRANKO</text>' +
      '<line class="hh" x1="100" y1="106" x2="100" y2="56"/><line class="mh" x1="100" y1="108" x2="100" y2="34"/><g class="sh"><line x1="100" y1="116" x2="100" y2="24"/><circle cx="100" cy="100" r="4"/></g><circle class="cap" cx="100" cy="100" r="3.2"/></svg>';
    const hh = el.querySelector('.hh'); const mh = el.querySelector('.mh'); const sh = el.querySelector('.sh');
    return {
      el,
      update(p, smooth) {
        const s = p.sNum + (smooth ? p.ms / 1000 : 0); const m = p.mNum + s / 60; const hr = (p.hNum % 12) + m / 60;
        hh.setAttribute('transform', 'rotate(' + hr * 30 + ' 100 100)'); mh.setAttribute('transform', 'rotate(' + m * 6 + ' 100 100)'); sh.setAttribute('transform', 'rotate(' + s * 6 + ' 100 100)');
      }
    };
  }

  function flipCard() {
    const el = h('div', 'fc', '<div class="top"><span>0</span></div><div class="bot"><span>0</span></div><div class="ft"><span>0</span></div><div class="fb"><span>0</span></div>');
    const q = (s) => el.querySelector(s); let cur = '0';
    return {
      el,
      set(v) {
        if (v === cur) return;
        const old = cur; cur = v;
        q('.top span').textContent = v; q('.ft span').textContent = old; q('.fb span').textContent = v; q('.bot span').textContent = old;
        el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
        clearTimeout(el._t); el._t = setTimeout(() => { q('.bot span').textContent = v; el.classList.remove('go'); }, 620);
      },
      init(v) { cur = v; el.querySelectorAll('span').forEach((s) => { s.textContent = v; }); }
    };
  }

  function greeting(hr) { return hr < 5 ? 'Boa madrugada' : hr < 12 ? 'Bom dia' : hr < 18 ? 'Boa tarde' : 'Boa noite'; }

  XD.registerPage('clock', {
    mount(root, page, ctx) {
      const o = page.opts || {}; const tpl = o.template || 'neon'; const h24 = o.h24 !== false;
      root.classList.add('ck', 'ck-' + tpl);
      root.style.setProperty('--ck', o.color || '#22D3EE');
      const loops = [];
      const P = () => XD.clockParts(o.tz, h24);

      if (tpl === 'neon') {
        root.innerHTML = '<div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div><div class="grain"></div><div class="mid"><div class="time"><span class="hm"></span>' + (o.seconds !== false ? '<span class="ss"></span>' : '') + '</div>' + (o.date !== false ? '<div class="date"></div>' : '') + (o.seconds !== false ? '<div class="sbar"><i></i></div>' : '') + '</div>';
        const hm = root.querySelector('.hm'); const ss = root.querySelector('.ss'); const dt = root.querySelector('.date'); const bar = root.querySelector('.sbar i');
        loops.push(XD.loop(() => {
          const p = P(); const v = p.hh + '<i>:</i>' + p.mm;
          if (hm.dataset.v !== v) { hm.dataset.v = v; hm.innerHTML = v; }
          if (ss) ss.textContent = p.ss; if (dt) dt.textContent = p.date + (p.ampm ? ' · ' + p.ampm : '');
          if (bar) bar.style.width = ((p.sNum + p.ms / 1000) / 60) * 100 + '%';
        }, 100));
      } else if (tpl === 'flip') {
        const mk = () => { const a = flipCard(); const b = flipCard(); const w = h('div', 'pair'); w.append(a.el, b.el); return { w, set(s) { a.set(s[0]); b.set(s[1]); }, init(s) { a.init(s[0]); b.init(s[1]); } }; };
        const H = mk(); const M = mk(); const S = o.seconds !== false ? mk() : null;
        root.innerHTML = '<div class="row"></div>' + (o.date !== false ? '<div class="date"></div>' : '');
        const row = root.querySelector('.row');
        row.append(H.w, h('div', 'colon', '<i></i><i></i>'), M.w); if (S) row.append(h('div', 'colon', '<i></i><i></i>'), S.w);
        const dt = root.querySelector('.date'); let first = true;
        loops.push(XD.loop(() => {
          const p = P();
          if (first) { H.init(p.hh); M.init(p.mm); S && S.init(p.ss); first = false; }
          H.set(p.hh); M.set(p.mm); S && S.set(p.ss); if (dt) dt.textContent = p.date;
        }, 200));
      } else if (tpl === 'analog') {
        const a = analog();
        root.innerHTML = '<div class="halo"></div>'; root.appendChild(a.el);
        const info = h('div', 'ainfo'); root.appendChild(info);
        let lastF = 0;
        loops.push(XD.loop((t) => { if (t - lastF < 33) return; lastF = t; const p = P(); a.update(p, o.seconds !== false); if (o.date !== false) info.innerHTML = '<b>' + p.hh + ':' + p.mm + '</b><span>' + p.date + '</span>'; }));
      } else if (tpl === 'minimal') {
        root.innerHTML = '<div class="left"><div class="hello"></div><div class="time"></div><div class="date"></div></div><div class="bars"><div class="pb"><label>Dia</label><div><i class="pd"></i></div><b class="vd"></b></div><div class="pb"><label>Semana</label><div><i class="pw"></i></div><b class="vw"></b></div><div class="pb"><label>Ano</label><div><i class="py"></i></div><b class="vy"></b></div></div>';
        const q = (s) => root.querySelector(s);
        loops.push(XD.loop(() => {
          const p = P(); const d = p.dt;
          const dayP = (p.hNum * 3600 + p.mNum * 60 + p.sNum) / 86400; const weekP = (((d.getDay() + 6) % 7) + dayP) / 7;
          const y0 = new Date(d.getFullYear(), 0, 0); const doy = Math.floor((d - y0) / 86400000); const yearP = (doy - 1 + dayP) / ((d.getFullYear() % 4 === 0) ? 366 : 365);
          q('.hello').textContent = greeting(p.hNum); q('.time').textContent = p.hh + ':' + p.mm + (o.seconds !== false ? ':' + p.ss : ''); q('.date').textContent = p.date;
          q('.pd').style.width = dayP * 100 + '%'; q('.pw').style.width = weekP * 100 + '%'; q('.py').style.width = yearP * 100 + '%';
          q('.vd').textContent = Math.round(dayP * 100) + '%'; q('.vw').textContent = Math.round(weekP * 100) + '%'; q('.vy').textContent = Math.round(yearP * 100) + '%';
        }, 250));
      } else if (tpl === 'matrix') {
        root.innerHTML = '<canvas></canvas><div class="mid"><div class="time"></div><div class="date"></div></div>';
        const fx = XD.fx.matrix(root.querySelector('canvas'), o.color); loops.push(fx);
        const t = root.querySelector('.time'); const dt = root.querySelector('.date');
        loops.push(XD.loop(() => { const p = P(); t.textContent = p.hh + ':' + p.mm + (o.seconds !== false ? ':' + p.ss : ''); dt.textContent = o.date !== false ? p.date : ''; }, 200));
      } else { // world
        const zones = (o.zones && o.zones.length ? o.zones : ['America/Sao_Paulo', 'America/New_York', 'Europe/London', 'Asia/Tokyo']).slice(0, 4);
        root.innerHTML = '<div class="wgrid"></div>';
        const grid = root.querySelector('.wgrid'); grid.dataset.n = zones.length;
        const cells = zones.map((z) => { const a = analog({ numerals: false }); const c = h('div', 'wc'); const meta = h('div', 'wm'); c.append(a.el, meta); grid.appendChild(c); return { z, a, meta, c }; });
        loops.push(XD.loop(() => cells.forEach((k) => { const p = XD.clockParts(k.z, h24); k.a.update(p, true); const night = p.hNum < 6 || p.hNum >= 19; k.c.classList.toggle('night', night); k.meta.innerHTML = '<span class="city">' + XD.txt(XD.tzName(k.z)) + '</span><b>' + p.hh + ':' + p.mm + '</b><span class="wd">' + (night ? '🌙 ' : '☀️ ') + XD.txt(p.weekday.split('-')[0]) + '</span>'; }), 100));
      }
      return { destroy() { loops.forEach((l) => l.stop && l.stop()); } };
    }
  });
})();
