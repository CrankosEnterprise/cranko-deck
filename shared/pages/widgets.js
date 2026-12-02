/* Cranko Deck - página de widgets (14 tipos, 4 tamanhos) */
(function () {
  'use strict';
  const XD = window.XD; const h = XD.h; const T = XD.txt; const F = XD.fmt;

  XD.WIDGET_LABELS = { clock: 'Relógio', date: 'Data', weather: 'Clima', cpu: 'CPU', gpu: 'GPU', ram: 'RAM', net: 'Rede', followers: 'Seguidores', countdown: 'Contagem regressiva', timer: 'Cronômetro / Pomodoro', text: 'Texto', calendar: 'Calendário', battery: 'Bateria do celular', quote: 'Frases', disk: 'Disco', cpuTemp: 'Temp. da CPU', gpuTemp: 'Temp. da GPU', uptime: 'Tempo ligado', quotes: 'Cotações (dólar, euro, bitcoin)', todo: 'Lista de tarefas' };

  function ring(pct, color) {
    const R = 40; const C = 2 * Math.PI * R; const p = Math.max(0, Math.min(100, pct || 0));
    return '<svg class="wr" viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="' + R + '"/><circle class="arc" cx="50" cy="50" r="' + R + '" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + (C * (1 - p / 100)).toFixed(1) + '"' + (color ? ' style="stroke:' + color + '"' : '') + '/></svg>';
  }

  const TYPES = {
    quotes: (w, o, ctx) => ({ html: '<div class="w-k">Cotações</div><div class="w-qt"></div>', on: 'quotes', upd(el, q) { q = q || ctx.data.quotes; const box = el.querySelector('.w-qt'); if (!q || !q.items || !q.items.length) { box.textContent = 'carregando…'; return; }
      box.innerHTML = q.items.map((i) => '<div class="qr"><span>' + T(i.label) + '</span><b>R$ ' + i.price.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: i.id === 'BTC' ? 0 : 2 }) + '</b><i class="' + (i.pct >= 0 ? 'up' : 'dn') + '">' + (i.pct >= 0 ? '▲' : '▼') + ' ' + Math.abs(i.pct).toFixed(2).replace('.', ',') + '%</i></div>').join(''); } }),
    todo: (w, o) => { const L = o.list && o.list.length ? o.list : ['Primeira tarefa', 'Segunda tarefa']; const key = 'xd-todo-' + w.id; let done = {}; try { done = JSON.parse(localStorage.getItem(key) || '{}'); } catch (_) { /* */ }
      return { html: '<div class="w-k">' + T(o.label || 'Tarefas') + '</div><div class="w-td"></div>', init(el) { const box = el.querySelector('.w-td'); const draw = () => { box.innerHTML = L.map((t, i) => '<div class="tr' + (done[i] ? ' ok' : '') + '" data-i="' + i + '"><span class="ck">' + (done[i] ? '✓' : '') + '</span>' + T(t) + '</div>').join(''); }; draw();
        const fn = (e) => { const r = e.target.closest('.tr'); if (!r) return; e.stopPropagation(); const i = r.dataset.i; done[i] = !done[i]; try { localStorage.setItem(key, JSON.stringify(done)); } catch (_) { /* */ } draw(); };
        el.addEventListener('click', fn); return () => el.removeEventListener('click', fn); } }; },
    clock: (w, o, ctx) => ({ html: '<div class="w-t"></div><div class="w-s"></div>', tick(el) { const p = XD.clockParts(o.tz, true); el.querySelector('.w-t').textContent = p.hh + ':' + p.mm; el.querySelector('.w-s').textContent = o.label || (o.tz ? XD.tzName(o.tz) : p.ss + 's'); }, every: 1000 }),
    date: () => ({ html: '<div class="w-k"></div><div class="w-n"></div><div class="w-s"></div>', tick(el) { const d = new Date(); el.querySelector('.w-k').textContent = XD.DAYS_LONG[d.getDay()].replace('-feira', ''); el.querySelector('.w-n').textContent = d.getDate(); el.querySelector('.w-s').textContent = XD.MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }, every: 30000 }),
    weather: (w, o, ctx) => ({ html: '<div class="w-ic"></div><div class="w-t"></div><div class="w-s"></div>', on: 'weather', upd(el, wx) { wx = wx || ctx.data.weather; if (!wx || !wx.ok) { el.querySelector('.w-t').textContent = '—'; el.querySelector('.w-s').textContent = 'sem clima'; return; } el.querySelector('.w-ic').innerHTML = XD.wxIcon(XD.kind(wx.now.code), wx.now.isDay); el.querySelector('.w-t').textContent = Math.round(wx.now.temp) + '°'; el.querySelector('.w-s').textContent = XD.describe(wx.now.code); } }),
    cpu: () => hw('CPU', (d) => d.cpu.load, (d) => Math.round(d.cpu.load) + '%', (d) => (d.cpu.temp != null ? Math.round(d.cpu.temp) + '°C' : '')),
    gpu: () => hw('GPU', (d) => d.gpu && d.gpu.load, (d) => (d.gpu && d.gpu.load != null ? Math.round(d.gpu.load) + '%' : '—'), (d) => (d.gpu && d.gpu.temp != null ? Math.round(d.gpu.temp) + '°C' : '')),
    cpuTemp: () => hw('Temp. CPU', (d) => d.cpu.temp, (d) => (d.cpu.temp != null ? Math.round(d.cpu.temp) + '°' : '—'), () => 'CPU'),
    gpuTemp: () => hw('Temp. GPU', (d) => d.gpu && d.gpu.temp, (d) => (d.gpu && d.gpu.temp != null ? Math.round(d.gpu.temp) + '°' : '—'), () => 'GPU'),
    disk: (w, o) => hw('Disco', (d) => (d.disks && d.disks[0] ? d.disks[0].pct : null), (d) => (d.disks && d.disks[0] ? d.disks[0].pct + '%' : '—'), (d) => (d.disks && d.disks[0] ? d.disks[0].name : '')),
    uptime: () => ({ html: '<div class="w-k">Ligado há</div><div class="w-t"></div><div class="w-s">PC</div>', on: 'hw', upd(el, d) { d = d || this.ctx.data.hw; if (!d) return; el.querySelector('.w-t').textContent = F.uptime(d.uptime); } }),
    ram: () => hw('RAM', (d) => d.ram.pct, (d) => d.ram.pct + '%', (d) => F.gb(d.ram.used) + ' GB'),
    net: (w, o, ctx) => ({ html: '<div class="w-nt"><span>↓</span><b class="dn"></b></div><div class="w-nt"><span>↑</span><b class="up"></b></div>', on: 'hw', upd(el, d) { d = d || ctx.data.hw; if (!d) return; el.querySelector('.dn').textContent = F.rate(d.net.down); el.querySelector('.up').textContent = F.rate(d.net.up); } }),
    followers: (w, o, ctx) => ({ html: '<div class="w-fl"></div><div class="w-n"><span class="odo-host"></span></div><div class="w-s"></div>', on: 'social', upd(el, s) { s = s || ctx.data.social; const a = s && s.accounts.find((x) => x.id === o.accountId) || (s && s.accounts[0]); const host = el.querySelector('.odo-host'); if (!a) { host.textContent = '—'; el.querySelector('.w-s').textContent = 'sem conta'; return; } el.style.setProperty('--wc', a.color || ''); el.querySelector('.w-fl').textContent = o.label || a.label; if (a.count == null) host.textContent = '—'; else { if (!host._od) host._od = XD.odometer(host); host._od.set(a.count); } el.querySelector('.w-s').textContent = a.delta24 != null ? (a.delta24 >= 0 ? '▲ ' : '▼ ') + F.signed(a.delta24) + ' em 24h' : ''; } }),
    countdown: (w, o) => ({ html: '<div class="w-k"></div><div class="w-n"></div><div class="w-s"></div>', tick(el) { el.querySelector('.w-k').textContent = o.label || 'Contagem'; if (!o.target) { el.querySelector('.w-n').textContent = '—'; el.querySelector('.w-s').textContent = 'defina a data'; return; } const ms = new Date(o.target.length === 10 ? o.target + 'T00:00:00' : o.target) - new Date(); if (ms <= 0) { el.querySelector('.w-n').textContent = '🎉'; el.querySelector('.w-s').textContent = 'chegou!'; return; } const d = Math.floor(ms / 86400000); const hh = Math.floor((ms % 86400000) / 3600000); const mm = Math.floor((ms % 3600000) / 60000); el.querySelector('.w-n').textContent = d > 0 ? d : F.pad(hh) + ':' + F.pad(mm); el.querySelector('.w-s').textContent = d > 0 ? (d === 1 ? 'dia · ' : 'dias · ') + hh + 'h ' + F.pad(mm) + 'm' : 'horas : min'; }, every: 15000 }),
    timer: (w, o) => {
      let run = false; let end = 0; let left = (o.minutes || 25) * 60; let mode = 'down';
      return { html: '<div class="w-k"></div><div class="w-t"></div><div class="w-s">toque para iniciar</div>', tap(el) { if (run) { run = false; left = Math.max(0, Math.round((end - Date.now()) / 1000)); } else { run = true; end = Date.now() + left * 1000; } this.tick(el); },
        tick(el) { const s = run ? Math.max(0, Math.round((end - Date.now()) / 1000)) : left; el.querySelector('.w-k').textContent = o.label || 'Foco'; el.querySelector('.w-t').textContent = F.pad(Math.floor(s / 60)) + ':' + F.pad(s % 60); el.querySelector('.w-s').textContent = s === 0 ? 'fim! toque p/ reiniciar' : run ? 'rodando · toque p/ pausar' : 'toque para iniciar'; if (s === 0 && run) { run = false; left = (o.minutes || 25) * 60; try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (_) { /* */ } } el.classList.toggle('active', run); }, every: 500 };
    },
    text: (w, o) => ({ html: '<div class="w-tx">' + T(o.text || 'Seu texto aqui') + '</div>' }),
    calendar: () => ({ html: '<div class="w-cal"></div>', tick(el) { const d = new Date(); const y = d.getFullYear(); const m = d.getMonth(); const first = new Date(y, m, 1).getDay(); const n = new Date(y, m + 1, 0).getDate(); let g = '<div class="cm">' + XD.MONTHS[m] + '</div>' + XD.DAYS.map((x) => '<i class="ch">' + x[0] + '</i>').join(''); for (let i = 0; i < first; i++) g += '<i></i>'; for (let i = 1; i <= n; i++) g += '<i class="' + (i === d.getDate() ? 'today' : '') + '">' + i + '</i>'; el.querySelector('.w-cal').innerHTML = g; }, every: 60000 }),
    battery: () => ({ html: '<div class="w-ic bat"></div><div class="w-t"></div><div class="w-s"></div>', init(el) { if (!navigator.getBattery) { el.querySelector('.w-t').textContent = '—'; el.querySelector('.w-s').textContent = 'indisponível'; return () => {}; } let b = null; const up = () => { if (!b) return; const p = Math.round(b.level * 100); el.querySelector('.w-ic').innerHTML = ring(p, p < 20 && !b.charging ? '#FF453A' : '#30D158'); el.querySelector('.w-t').textContent = p + '%'; el.querySelector('.w-s').textContent = b.charging ? '⚡ carregando' : 'celular'; }; navigator.getBattery().then((x) => { b = x; up(); x.addEventListener('levelchange', up); x.addEventListener('chargingchange', up); }).catch(() => {}); return () => { if (b) { b.removeEventListener('levelchange', up); b.removeEventListener('chargingchange', up); } }; } }),
    quote: (w, o) => { const L = o.list && o.list.length ? o.list : ['Faça o simples, bem feito.', 'Um passo de cada vez.', 'Foco no que importa.']; let i = 0; return { html: '<div class="w-q"></div>', tick(el) { const q = el.querySelector('.w-q'); q.style.opacity = 0; setTimeout(() => { q.textContent = L[i++ % L.length]; q.style.opacity = 1; }, 250); }, every: 9000 }; }
  };
  function hw(label, pct, val, sub) {
    return { html: '<div class="w-rg"></div><div class="w-rv"><b></b><span></span></div><div class="w-k">' + label + '</div>', on: 'hw', upd(el, d) { if (!d) { const c = this.ctx.data.hw; if (!c) return; d = c; } const p = pct(d); el.querySelector('.w-rg').innerHTML = ring(p); el.querySelector('.w-rv b').textContent = val(d); el.querySelector('.w-rv span').textContent = sub(d); } };
  }

  XD.registerPage('widgets', {
    mount(root, page, ctx) {
      const o = page.opts || {}; const list = o.widgets || [];
      root.classList.add('wd');
      root.innerHTML = '<div class="wd-grid"></div>';
      const grid = root.querySelector('.wd-grid'); const offs = []; const timers = [];
      grid.dataset.n = list.length;
      if (o.cols) { grid.dataset.cols = o.cols; grid.style.setProperty('--wcols', o.cols); grid.style.setProperty('--wcolsp', Math.min(o.cols, 3)); }
      if (!list.length) grid.innerHTML = '<div class="so-empty"><div class="big">🧩</div><b>Sem widgets</b><span>Adicione widgets na edição desta página.</span></div>';
      list.forEach((w, idx) => {
        const mk = TYPES[w.type]; if (!mk) return;
        const impl = mk(w, w.o || {}, ctx); impl.ctx = ctx;
        const el = h('div', 'wg wg-' + w.type + ' sz-' + w.size, impl.html);
        if (w.o && w.o.color) el.style.setProperty('--wc', w.o.color);
        el.dataset.idx = idx; grid.appendChild(el);
        if (impl.tick) { impl.tick(el); if (impl.every) timers.push(setInterval(() => { if (!document.hidden) impl.tick(el); }, impl.every)); }
        if (impl.on) { const up = (d) => impl.upd(el, d); up(ctx.data[impl.on]); offs.push(ctx.on(impl.on, up)); }
        if (impl.init) { const cleanup = impl.init(el); if (cleanup) offs.push(cleanup); }
        if (impl.tap) el.addEventListener('click', () => impl.tap(el));
      });
      return { destroy() { offs.forEach((f) => f()); timers.forEach(clearInterval); } };
    }
  });
})();
