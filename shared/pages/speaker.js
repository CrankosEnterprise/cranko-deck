/* Cranko Deck - página "Caixa de som": alto-falantes vibrando, frequências e batidas com o som do PC */
(function () {
  'use strict';
  const XD = window.XD; const B = window.XDAudioBands;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  XD.registerPage('speaker', {
    mount(root, page, ctx) {
      const o = page.opts || {}; const tpl = o.template || 'duo'; const accent = o.accent || '#22D3EE';
      const preview = location.protocol === 'file:';                       // no programa do PC mostra uma animação de exemplo
      root.classList.add('sp');
      root.innerHTML = '<canvas class="sp-c"></canvas><div class="sp-note"></div>';
      const cv = root.querySelector('canvas'); const note = root.querySelector('.sp-note'); const g = cv.getContext('2d');
      let W = 0; let H = 0; let dpr = 1; let raf = 0; let alive = true; let t0 = performance.now();
      const N = 40; const gain = 0.55 + (o.sensitivity || 6) * 0.12;
      let bars = new Array(N).fill(0); let pk = new Array(N).fill(0);
      const sp = [{ bass: 0, mid: 0, hi: 0, ex: 0 }, { bass: 0, mid: 0, hi: 0, ex: 0 }];
      let avg = 0.1; let lastBeat = 0; let flash = 0; const rips = []; let ssebands = null; let sseAt = 0; let noteAt = 0; let noteTxt = '';

      function resize() { dpr = Math.min(2, window.devicePixelRatio || 1); W = root.clientWidth; H = root.clientHeight; cv.width = Math.max(1, W * dpr); cv.height = Math.max(1, H * dpr); }
      resize(); const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null; if (ro) ro.observe(root);
      const off = ctx.on('audio', (f) => { if (f && f.b && f.b.length) { ssebands = f.b; sseAt = Date.now(); } });

      const rng = (arr, a, b) => { let s = 0; let c = 0; for (let i = a; i <= b && i < arr.length; i++) { s += arr[i]; c++; } return c ? s / c / 255 : 0; };
      // pega o nível de graves/médios/agudos de uma lista de barras (0-255, de grave a agudo)
      const fromBands = (b) => { const n = b.length; return [rng(b, 0, Math.floor(n * 0.2)), rng(b, Math.floor(n * 0.2), Math.floor(n * 0.6)), rng(b, Math.floor(n * 0.6), n - 1)]; };

      function sample(time) {
        const P = window.XDPCM; const st = P && P.state ? P.state() : null;
        let b = null; let l = null; let r = null; let src = 'none';
        if (!preview && st && st.active) {
          const lv = P.levels();
          if (lv) { b = B.bands(lv.m, N, lv.rate); l = fromBands(B.bands(lv.l, 24, lv.rate)); r = fromBands(B.bands(lv.r, 24, lv.rate)); src = 'phone'; }
        }
        if (!b && !preview && ssebands && Date.now() - sseAt < 800) { b = ssebands; src = 'pc'; }
        if (!b && preview) {                                                // exemplo animado no programa do PC
          const kick = Math.pow(Math.max(0, Math.sin(time * 5.2)), 6); b = new Array(N);
          for (let i = 0; i < N; i++) b[i] = clamp(255 * (0.18 + 0.5 * Math.pow(1 - i / N, 1.5) * (0.4 + kick) + 0.15 * Math.sin(time * 3 + i * 0.7) * Math.sin(time * 1.3 + i)), 0, 255);
          src = 'demo';
        }
        if (!b) return { src };
        const n = b.length; const out = new Array(N);
        for (let i = 0; i < N; i++) { const x = (i / (N - 1)) * (n - 1); const a = Math.floor(x); const c = Math.min(n - 1, a + 1); out[i] = (b[a] + (b[c] - b[a]) * (x - a)) / 255; }
        const m = fromBands(out); return { src, bars: out, l: l || m, r: r || m };
      }

      // diagnóstico: toque 3 vezes seguidas na tela para ver/ocultar (buffer, quedas, atraso de chegada)
      let diag = false; let taps = []; root.addEventListener('click', () => { const n = Date.now(); taps = taps.filter((t) => n - t < 1000); taps.push(n); if (taps.length >= 3) { taps = []; diag = !diag; noteTxt = null; } });
      function note_(txt) { if (txt !== noteTxt) { noteTxt = txt; note.textContent = txt; } note.style.opacity = txt ? '1' : '0'; }
      function status(src) {
        const P = window.XDPCM; const st = P && P.state ? P.state() : null; const on = !!(ctx.settings && ctx.settings.speakerOn);
        if (diag && P && P.state) { const d = P.state(); return note_('buf ' + d.buffer.toFixed(2) + 's · alvo ' + d.target.toFixed(2) + 's · quedas ' + d.underruns + ' · descartes ' + d.drops + ' · fluxo ' + d.supply + '% · chegada ' + d.rps + '/s · maior pausa ' + d.maxGap + 'ms · ' + d.sampleRate + 'Hz'); }
        if (!preview && on && P && P.supported && !P.supported()) return note_('Este navegador não toca o som. Abra o painel no Chrome.');
        if (preview) return note_('Exemplo animado — no celular ele reage ao som do PC');
        if (!on) return note_('Caixa de som desligada. Ligue em Painel › Caixa de som, no programa do PC.');
        if (st && st.wanted && !st.unlocked) return note_('Toque na tela para ativar o som');
        if (st && st.active) { if (!noteAt) noteAt = Date.now(); return note_(Date.now() - noteAt < 3500 ? 'Som do PC tocando neste celular' : ''); }
        noteAt = 0; return note_(src === 'none' ? 'Toque algo no computador' : '');
      }

      const hue = (i, l) => (o.rainbow ? 'hsl(' + Math.round((i / N) * 300) + ',90%,' + (l || 58) + '%)' : accent);

      // um alto-falante: caixa, tweeter e woofer com o cone "saltando" no ritmo
      function speaker(cx, cy, cw, ch, s, time, seed) {
        const jit = s.ex * cw * 0.012;
        const jx = Math.sin(time * 61 + seed) * jit; const jy = Math.cos(time * 53 + seed) * jit;
        g.save(); g.translate(cx + jx, cy + jy);
        // brilho em volta da caixa
        g.shadowColor = accent; g.shadowBlur = cw * (0.05 + 0.25 * s.ex); g.fillStyle = '#0c0c10';
        rr(-cw / 2, -ch / 2, cw, ch, cw * 0.09); g.fill(); g.shadowBlur = 0;
        const bg = g.createLinearGradient(0, -ch / 2, 0, ch / 2); bg.addColorStop(0, '#202028'); bg.addColorStop(1, '#0d0d12');
        g.fillStyle = bg; rr(-cw / 2, -ch / 2, cw, ch, cw * 0.09); g.fill();
        g.lineWidth = Math.max(1, cw * 0.012); g.strokeStyle = 'rgba(255,255,255,.08)'; g.stroke();
        // tweeter (agudos)
        const tr = cw * 0.105; const ty = -ch * 0.3;
        cone(0, ty, tr, s.hi, 0.12, 0.5);
        // woofer (graves)
        const wr = Math.min(cw * 0.36, ch * 0.27); const wy = ch * 0.12;
        for (const r of rips) { const p = (performance.now() - r.t) / 650; if (p > 1) continue; g.strokeStyle = 'rgba(255,255,255,' + (0.5 * (1 - p)).toFixed(3) + ')'; g.lineWidth = wr * 0.05 * (1 - p) + 1; g.beginPath(); g.arc(0, wy, wr * (1.05 + p * 0.9), 0, 6.2832); g.stroke(); }
        cone(0, wy, wr, s.bass, 0.2, 1);
        g.restore();
      }
      function cone(x, y, r, lv, amp, glow) {
        const k = 1 + lv * amp;                                              // o cone avança com o volume
        g.save(); g.translate(x, y);
        g.fillStyle = '#050507'; g.beginPath(); g.arc(0, 0, r * 1.08, 0, 6.2832); g.fill();                    // moldura
        g.strokeStyle = '#2b2b33'; g.lineWidth = r * 0.12; g.beginPath(); g.arc(0, 0, r * 0.98, 0, 6.2832); g.stroke();   // borracha
        const rg = g.createRadialGradient(-r * 0.25 * k, -r * 0.3 * k, r * 0.05, 0, 0, r * 0.9 * k);
        rg.addColorStop(0, '#6d6d78'); rg.addColorStop(0.55, '#2a2a31'); rg.addColorStop(1, '#101014');
        g.fillStyle = rg; g.beginPath(); g.arc(0, 0, r * 0.86 * k, 0, 6.2832); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = Math.max(1, r * 0.02);
        for (let q = 1; q <= 3; q++) { g.beginPath(); g.arc(0, 0, r * 0.86 * k * (q / 4 + 0.15), 0, 6.2832); g.stroke(); }
        // tampa central com a cor de destaque
        g.shadowColor = accent; g.shadowBlur = r * (0.2 + 0.9 * lv) * glow;
        const dg = g.createRadialGradient(-r * 0.06, -r * 0.08, 1, 0, 0, r * 0.32 * k); dg.addColorStop(0, '#ffffff'); dg.addColorStop(0.35, accent); dg.addColorStop(1, '#0b0b0f');
        g.fillStyle = dg; g.beginPath(); g.arc(0, 0, r * (0.3 + 0.07 * lv) * k, 0, 6.2832); g.fill();
        g.restore();
      }
      function rr(x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

      function drawBars(x, y, w, h, mirror, alpha) {
        const bw = w / N;
        for (let i = 0; i < N; i++) {
          const v = bars[i]; const bh = Math.max(2, v * h);
          g.globalAlpha = alpha; g.fillStyle = hue(i);
          g.fillRect(x + i * bw + bw * 0.14, y - bh, bw * 0.72, bh);
          if (mirror) { g.globalAlpha = alpha * 0.25; g.fillRect(x + i * bw + bw * 0.14, y, bw * 0.72, bh * 0.5); }
          g.globalAlpha = 1;
          if (pk[i] > 0.02) { g.fillStyle = '#fff'; g.globalAlpha = 0.8; g.fillRect(x + i * bw + bw * 0.14, y - pk[i] * h - 3, bw * 0.72, 2); g.globalAlpha = 1; }
        }
      }

      function frame(now) {
        if (!alive) return; raf = requestAnimationFrame(frame);
        const time = (now - t0) / 1000;
        const s = sample(time); status(s.src);
        if (s.bars) {
          for (let i = 0; i < N; i++) { const tv = clamp(s.bars[i] * gain, 0, 1); bars[i] += (tv - bars[i]) * (tv > bars[i] ? 0.6 : 0.18); pk[i] = Math.max(pk[i] - 0.008, bars[i]); }
          const bs = [s.l, s.r];
          for (let k = 0; k < 2; k++) { const v = bs[k]; sp[k].bass += (clamp(v[0] * gain, 0, 1) - sp[k].bass) * 0.55; sp[k].mid = v[1]; sp[k].hi += (clamp(v[2] * gain * 1.6, 0, 1) - sp[k].hi) * 0.5; sp[k].ex = sp[k].ex * 0.8 + sp[k].bass * 0.2; }
        } else { for (let i = 0; i < N; i++) { bars[i] *= 0.9; pk[i] = Math.max(0, pk[i] - 0.01); } for (const q of sp) { q.bass *= 0.9; q.hi *= 0.9; q.ex *= 0.9; } }
        // batida: o grave passou bem acima da média recente
        const e = (sp[0].bass + sp[1].bass) / 2; avg += (e - avg) * 0.02;
        if (e > avg * 1.35 + 0.07 && now - lastBeat > 200) { lastBeat = now; flash = 1; rips.push({ t: now }); if (rips.length > 4) rips.shift(); }
        flash *= 0.9;

        g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
        const bgc = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.7);
        bgc.addColorStop(0, 'rgba(' + hexRgb(accent) + ',' + (0.08 + 0.22 * flash + 0.1 * e).toFixed(3) + ')'); bgc.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = bgc; g.fillRect(0, 0, W, H);

        if (tpl === 'club') {
          drawBars(W * 0.04, H * 0.62, W * 0.92, H * 0.5, true, 0.95);
          const rr2 = Math.min(W, H) * (0.11 + 0.05 * e);
          g.save(); g.translate(W / 2, H * 0.3); cone(0, 0, rr2, e, 0.25, 1); g.restore();
        } else if (tpl === 'single') {
          const cx = W / 2; const cy = H / 2; const R = Math.min(W, H) * 0.3;
          for (let i = 0; i < N * 2; i++) { const v = bars[i % N]; const a = (i / (N * 2)) * 6.2832 - 1.5708; const len = R * 0.12 + v * R * 0.6; g.strokeStyle = hue(i % N); g.lineWidth = Math.max(2, R * 0.035); g.lineCap = 'round'; g.beginPath(); g.moveTo(cx + Math.cos(a) * R * 1.15, cy + Math.sin(a) * R * 1.15); g.lineTo(cx + Math.cos(a) * (R * 1.15 + len), cy + Math.sin(a) * (R * 1.15 + len)); g.stroke(); }
          g.save(); g.translate(cx, cy); for (const r of rips) { const p = (now - r.t) / 650; if (p > 1) continue; g.strokeStyle = 'rgba(255,255,255,' + (0.5 * (1 - p)).toFixed(3) + ')'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, R * (1 + p * 0.6), 0, 6.2832); g.stroke(); } cone(0, 0, R, e, 0.16, 1); g.restore();
        } else {
          drawBars(W * 0.03, H * 0.985, W * 0.94, H * 0.22, false, 0.35);
          const land = W >= H * 1.1;
          const ch = land ? H * 0.86 : H * 0.42; const cw = land ? Math.min(W * 0.36, ch * 0.74) : Math.min(W * 0.8, ch * 0.9);
          const pos = land ? [[W * 0.27, H * 0.5], [W * 0.73, H * 0.5]] : [[W * 0.5, H * 0.26], [W * 0.5, H * 0.74]];
          speaker(pos[0][0], pos[0][1], cw, ch, sp[0], time, 1); speaker(pos[1][0], pos[1][1], cw, ch, sp[1], time, 7);
        }
      }
      function hexRgb(h) { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return '34,211,238'; const n = parseInt(m[1], 16); return ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255); }
      raf = requestAnimationFrame(frame);
      return { destroy() { alive = false; cancelAnimationFrame(raf); off && off(); if (ro) ro.disconnect(); } };
    }
  });
})();
