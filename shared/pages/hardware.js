/* Cranko Deck - monitor de hardware (anéis, barras, gráficos, HUD, compacto) */
(function () {
  'use strict';
  const XD = window.XD; const h = XD.h; const F = XD.fmt;

  // definição das métricas: pct (0-100 para anel/barra), val (texto), sub
  const M = {
    cpu: { label: 'CPU', ic: '⚙', named: true, pct: (d) => d.cpu.load, val: (d) => Math.round(d.cpu.load) + '%', sub: (d) => (d.cpu.cores && d.cpu.cores.length ? d.cpu.cores.length + ' threads' : 'processador') },
    cpuTemp: { label: 'Temp. CPU', ic: '🌡', pct: (d) => d.cpu.temp, val: (d) => (d.cpu.temp == null ? '—' : Math.round(d.cpu.temp) + '°C'), sub: () => 'processador', warn: 85, noData: (d) => d.cpu.temp == null },
    cpuClock: { label: 'Clock CPU', ic: '⏱', pct: (d) => (d.cpu.clock ? (d.cpu.clock / (d.cpu.maxClock || d.cpu.clock * 1.3)) * 100 : null), val: (d) => (d.cpu.clock ? (d.cpu.clock / 1000).toFixed(2).replace('.', ',') + ' GHz' : '—'), sub: () => 'frequência', noData: (d) => !d.cpu.clock },
    ram: { label: 'RAM', ic: '▦', pct: (d) => d.ram.pct, val: (d) => d.ram.pct + '%', sub: (d) => F.gb(d.ram.used) + ' / ' + F.gb(d.ram.total) + ' GB' },
    gpu: { label: 'GPU', ic: '◈', named: true, pct: (d) => d.gpu && d.gpu.load, val: (d) => (d.gpu && d.gpu.load != null ? Math.round(d.gpu.load) + '%' : '—'), sub: (d) => (d.gpu ? 'placa de vídeo' : 'sem GPU'), noData: (d) => !d.gpu || d.gpu.load == null },
    gpuTemp: { label: 'Temp. GPU', ic: '🌡', pct: (d) => d.gpu && d.gpu.temp, val: (d) => (d.gpu && d.gpu.temp != null ? Math.round(d.gpu.temp) + '°C' : '—'), sub: () => 'placa de vídeo', warn: 83, noData: (d) => !d.gpu || d.gpu.temp == null },
    gpuMem: { label: 'VRAM', ic: '▤', pct: (d) => (d.gpu && d.gpu.memTotal ? (d.gpu.memUsed / d.gpu.memTotal) * 100 : null), val: (d) => (d.gpu && d.gpu.memTotal ? Math.round((d.gpu.memUsed / d.gpu.memTotal) * 100) + '%' : '—'), sub: (d) => (d.gpu && d.gpu.memTotal ? Math.round(d.gpu.memUsed) + ' / ' + Math.round(d.gpu.memTotal) + ' MB' : ''), noData: (d) => !d.gpu || !d.gpu.memTotal },
    gpuPower: { label: 'Energia GPU', ic: '⚡', pct: (d) => (d.gpu && d.gpu.power != null ? (d.gpu.power / (d.gpu.powerLimit || 300)) * 100 : null), val: (d) => (d.gpu && d.gpu.power != null ? Math.round(d.gpu.power) + ' W' : '—'), sub: (d) => (d.gpu && d.gpu.powerLimit ? 'limite ' + Math.round(d.gpu.powerLimit) + ' W' : ''), noData: (d) => !d.gpu || d.gpu.power == null },
    gpuClock: { label: 'Clock GPU', ic: '⏱', pct: (d) => (d.gpu && d.gpu.clock ? Math.min(100, (d.gpu.clock / 2800) * 100) : null), val: (d) => (d.gpu && d.gpu.clock ? Math.round(d.gpu.clock) + ' MHz' : '—'), sub: () => 'núcleo', noData: (d) => !d.gpu || !d.gpu.clock },
    // NVIDIA dá a ventoinha em %, AMD em RPM
    gpuFan: { label: 'Ventoinha', ic: '✇', pct: (d) => (!d.gpu ? null : d.gpu.fan != null ? d.gpu.fan : d.gpu.fanRpm ? Math.min(100, (d.gpu.fanRpm / 3500) * 100) : null), val: (d) => (d.gpu && d.gpu.fan != null ? Math.round(d.gpu.fan) + '%' : d.gpu && d.gpu.fanRpm ? Math.round(d.gpu.fanRpm) + ' RPM' : '—'), sub: () => 'GPU', noData: (d) => !d.gpu || (d.gpu.fan == null && !d.gpu.fanRpm) },
    disk: { label: 'Disco', ic: '◉', pct: (d, o) => { const k = pickDisk(d, o); return k ? k.pct : null; }, val: (d, o) => { const k = pickDisk(d, o); return k ? k.pct + '%' : '—'; }, sub: (d, o) => { const k = pickDisk(d, o); return k ? k.name + ' ' + F.gb(k.total - k.free) + '/' + F.gb(k.total) + ' GB' : ''; }, noData: (d, o) => !pickDisk(d, o) },
    netDown: { label: 'Download', ic: '↓', pct: null, val: (d) => F.rate(d.net.down), sub: () => 'rede', net: true },
    netUp: { label: 'Upload', ic: '↑', pct: null, val: (d) => F.rate(d.net.up), sub: () => 'rede', net: true },
    uptime: { label: 'Ligado há', ic: '⏲', pct: null, val: (d) => F.uptime(d.uptime), sub: () => 'tempo ativo', text: true }
  };
  // medidas da placa de vídeo: com "as duas", cada uma aparece duas vezes (uma por placa)
  const GPU_M = { gpu: 1, gpuTemp: 1, gpuMem: 1, gpuPower: 1, gpuClock: 1, gpuFan: 1 };
  function entries(keys, o) {
    const sel = o.gpu === 'both' ? 'both' : Number(o.gpu) === 1 ? 1 : 0; const out = [];
    keys.forEach((k) => {
      if (!GPU_M[k]) out.push({ id: k, k, gi: -1 });
      else if (sel === 'both') out.push({ id: k, k, gi: 0 }, { id: k + '-2', k, gi: 1 });
      else out.push({ id: k + (sel ? '-2' : ''), k, gi: sel });
    });
    return out;
  }
  // os dados com d.gpu trocado pela placa escolhida
  function withGpu(d, gi) { if (gi <= 0) return d; return Object.assign({}, d, { gpu: (d.gpus || [])[gi] || null }); }
  function pickDisk(d, o) { const ds = d.disks || []; if (!ds.length) return null; const want = (o.drive || '').toUpperCase().replace(/[\\:]/g, ''); return ds.find((x) => x.name.toUpperCase().replace(/[\\:]/g, '') === want) || ds[0]; }
  function tone(pct, warn) { if (pct == null) return 'na'; if (warn) return pct >= warn ? 'hot' : pct >= warn - 15 ? 'warm' : 'ok'; return pct >= 90 ? 'hot' : pct >= 70 ? 'warm' : 'ok'; }
  const COLORS = { ok: null, warm: '#FFD60A', hot: '#FF453A', na: '#6b7280' };

  XD.registerPage('hardware', {
    mount(root, page, ctx) {
      const o = page.opts || {}; const tpl = o.template || 'rings';
      const keys = (o.metrics && o.metrics.length ? o.metrics : ['cpu', 'gpu', 'ram', 'gpuTemp', 'netDown', 'netUp']).filter((k) => M[k]);
      root.classList.add('hw', 'hw-' + tpl); root.style.setProperty('--hw', o.accent || '#30D158');
      const list = entries(keys, o); const both = o.gpu === 'both';
      const hist = {}; list.forEach((e) => { hist[e.id] = []; });
      let nodes = {};
      const n = list.length;
      root.dataset.n = n;
      root.innerHTML = '<div class="hw-head"><b>Monitor</b><span class="hw-name"></span><i class="live"></i></div><div class="hw-grid"></div><div class="hw-wait">Coletando dados do PC…</div>';
      const grid = root.querySelector('.hw-grid'); const name = root.querySelector('.hw-name'); const wait = root.querySelector('.hw-wait');
      const R = 42; const C = 2 * Math.PI * R;

      // rótulo com o nome do processador/placa ao lado (CPU e GPU; com as duas placas, em todas as medidas de GPU)
      const lbl = (e) => { const m = M[e.k]; return (m.named || (both && e.gi >= 0)) ? m.label + ' <small class="hw-nm"></small>' : m.label; };
      list.forEach((e) => {
        const k = e.k; const m = M[k]; const c = h('div', 'hw-c k-' + k);
        if (tpl === 'rings') c.innerHTML = '<div class="ring"><svg viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="' + R + '"/><circle class="arc" cx="50" cy="50" r="' + R + '" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + C.toFixed(1) + '"/></svg><div class="rv"><b class="v">—</b><span class="s"></span></div></div><label>' + m.label + '</label>';
        else if (tpl === 'bars') c.innerHTML = '<div class="bl"><span class="ic">' + m.ic + '</span><label>' + m.label + '</label><b class="v">—</b></div><div class="bar"><i></i></div><span class="s"></span>';
        else if (tpl === 'graphs') c.innerHTML = '<div class="gh"><label>' + m.label + '</label><b class="v">—</b></div><div class="gs"></div><span class="s"></span>';
        else if (tpl === 'hud') c.innerHTML = '<div class="hud-t"><span class="ic">' + m.ic + '</span><label>' + m.label + '</label></div><b class="v">—</b><div class="seg">' + '<i></i>'.repeat(20) + '</div><span class="s"></span>';
        else c.innerHTML = '<span class="ic">' + m.ic + '</span><label>' + m.label + '</label><div class="bar"><i></i></div><b class="v">—</b>';
        c.querySelectorAll('label').forEach((x) => { x.innerHTML = lbl(e); });
        grid.appendChild(c); nodes[e.id] = c;
      });

      function render(all) {
        if (!all) return; wait.style.display = 'none';
        name.textContent = all.cpu.short || (all.cpu.name || '').replace(/\(R\)|\(TM\)|CPU|Processor/g, '').replace(/\s+/g, ' ').trim();
        list.forEach((e) => {
          const d = withGpu(all, e.gi); const k = e.k; const m = M[k]; const c = nodes[e.id]; const na = m.noData && m.noData(d, o);
          const nm = c.querySelector('.hw-nm'); if (nm) nm.textContent = k === 'cpu' ? (d.cpu.short || '') : (d.gpu && (d.gpu.short || d.gpu.name)) || '';
          let pct = m.pct ? m.pct(d, o) : null; if (pct != null) pct = Math.max(0, Math.min(100, pct));
          let rawNet = null;
          if (m.net) { const v = k === 'netDown' ? d.net.down : d.net.up; rawNet = v; const a = hist[e.id]; a.push(v); if (a.length > 40) a.shift(); const mx = Math.max.apply(null, a.concat([1024 * 64])); pct = (v / mx) * 100; }
          else if (!m.text && pct != null) { const a = hist[e.id]; a.push(pct); if (a.length > 40) a.shift(); }
          const t = na ? 'na' : tone(pct, m.warn); const col = COLORS[t];
          c.dataset.tone = t; if (col) c.style.setProperty('--tc', col); else c.style.removeProperty('--tc');
          c.querySelector('.v').textContent = na ? '—' : m.val(d, o);
          const s = c.querySelector('.s'); if (s) s.textContent = na ? 'sem dados' : (m.sub(d, o) || '');
          const p = na || pct == null ? 0 : pct;
          if (tpl === 'rings') { const a = c.querySelector('.arc'); a.style.strokeDashoffset = (C * (1 - p / 100)).toFixed(1); if (m.text) { a.style.strokeDashoffset = '0'; a.style.opacity = '.25'; } }
          else if (tpl === 'bars' || tpl === 'compact') { c.querySelector('.bar i').style.width = (m.text ? 100 : p) + '%'; if (m.text) c.querySelector('.bar i').style.opacity = '.25'; }
          else if (tpl === 'graphs') { c.querySelector('.gs').innerHTML = XD.spark(m.text ? [] : hist[e.id], { w: 100, h: 40, color: col || (o.accent || '#30D158'), dot: true }); }
          else if (tpl === 'hud') { const on = Math.round(p / 5); c.querySelectorAll('.seg i').forEach((e, i) => e.classList.toggle('on', i < on)); }
        });
      }
      render(ctx.data.hw);
      const off = ctx.on('hw', render);
      return { destroy() { off(); } };
    }
  });
})();
