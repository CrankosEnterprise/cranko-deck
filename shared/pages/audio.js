/* Cranko Deck - visualizador de áudio (barras, espelho, anel, onda) */
(function () {
  'use strict';
  const XD = window.XD;

  XD.registerPage('audio', {
    mount(root, page, ctx) {
      const o = page.opts || {}; const tpl = o.template || 'bars';
      root.classList.add('au');
      root.innerHTML = '<canvas class="au-c"></canvas><div class="au-note">Toque algo no computador para ver o visualizador</div>';
      const cv = root.querySelector('canvas'); const note = root.querySelector('.au-note'); const g = cv.getContext('2d');
      const N = tpl === 'ring' ? 64 : 40; let W = 0; let H = 0; let dpr = 1;
      let target = new Array(N).fill(0); const val = new Array(N).fill(0); const peak = new Array(N).fill(0); const pv = new Array(N).fill(0);
      let lastFrame = 0; let raf = 0; let alive = true; let t = 0; let bass = 0;
      const gain = 0.55 + (o.sensitivity || 6) * 0.12;
      const accent = o.accent || '#22D3EE';

      function resize() { dpr = Math.min(2, window.devicePixelRatio || 1); W = root.clientWidth; H = root.clientHeight; cv.width = Math.max(1, W * dpr); cv.height = Math.max(1, H * dpr); }
      resize(); const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null; if (ro) ro.observe(root);

      function onFrame(f) {
        const b = f && f.b; if (!b || !b.length) return; lastFrame = Date.now();
        const out = new Array(N);
        for (let i = 0; i < N; i++) { const x = (i / (N - 1)) * (b.length - 1); const a = Math.floor(x); const c = Math.min(b.length - 1, a + 1); out[i] = (b[a] + (b[c] - b[a]) * (x - a)) / 255; }
        target = out;
      }
      const off = ctx.on('audio', onFrame);

      const col = (i, l) => (o.rainbow ? 'hsl(' + Math.round((i / N) * 300) + ',90%,' + (l || 58) + '%)' : accent);
      function grad(x0, y0, x1, y1) { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, accent); gr.addColorStop(1, '#ffffff'); return gr; }
      function rr(x, y, w, hh, r) { r = Math.min(r, w / 2, hh / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + hh, r); g.arcTo(x + w, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

      function step() {
        if (!alive) return; raf = requestAnimationFrame(step); t += 0.016;
        const live = Date.now() - lastFrame < 1500;
        note.style.opacity = live ? '0' : '.7';
        let sumB = 0;
        for (let i = 0; i < N; i++) {
          let tv = live ? Math.min(1, Math.pow(target[i] * gain, 1.25)) : 0.06 + 0.05 * (1 + Math.sin(t * 1.6 + i * 0.45));
          val[i] = tv > val[i] ? val[i] + (tv - val[i]) * 0.65 : val[i] + (tv - val[i]) * 0.14;
          if (val[i] >= peak[i]) { peak[i] = val[i]; pv[i] = 0; } else { pv[i] += 0.0016; peak[i] = Math.max(val[i], peak[i] - pv[i]); }
          if (i < 6) sumB += val[i];
        }
        bass += ((sumB / 6) - bass) * 0.3;
        g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
        const u = Math.min(W, H) / 100;
        if (tpl === 'bars') drawBars(u); else if (tpl === 'mirror') drawMirror(u); else if (tpl === 'ring') drawRing(u); else drawWave(u);
      }
      function drawBars(u) {
        const padX = W * 0.05; const bw = (W - padX * 2) / N; const base = H * 0.88; const maxH = H * 0.76;
        for (let i = 0; i < N; i++) {
          const x = padX + i * bw; const hh = Math.max(u * 0.8, val[i] * maxH);
          g.fillStyle = o.rainbow ? col(i) : grad(0, base, 0, base - maxH); g.shadowColor = o.rainbow ? col(i) : accent; g.shadowBlur = u * 1.6;
          rr(x + bw * 0.14, base - hh, bw * 0.72, hh, bw * 0.3); g.fill();
          g.shadowBlur = 0;
          if (o.peaks !== false) { g.fillStyle = 'rgba(255,255,255,.85)'; rr(x + bw * 0.14, base - peak[i] * maxH - u * 1.6, bw * 0.72, u * 0.9, u * 0.4); g.fill(); }
        }
      }
      function drawMirror(u) {
        const padX = W * 0.05; const bw = (W - padX * 2) / N; const mid = H / 2; const maxH = H * 0.42;
        for (let i = 0; i < N; i++) {
          const x = padX + i * bw; const hh = Math.max(u * 0.5, val[i] * maxH);
          g.fillStyle = o.rainbow ? col(i) : accent; g.shadowColor = g.fillStyle; g.shadowBlur = u * 1.4;
          rr(x + bw * 0.16, mid - hh, bw * 0.68, hh * 2, bw * 0.34); g.fill(); g.shadowBlur = 0;
        }
      }
      function drawRing(u) {
        const cx = W / 2; const cy = H / 2; const r0 = Math.min(W, H) * (0.2 + bass * 0.05); const maxL = Math.min(W, H) * 0.26;
        g.lineCap = 'round'; g.lineWidth = Math.max(2, (2 * Math.PI * r0 / N) * 0.5);
        for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2 + t * 0.15; const k = Math.max(0.03, val[i]) * maxL;
          g.strokeStyle = col(i); g.shadowColor = g.strokeStyle; g.shadowBlur = u * 1.2;
          g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * (r0 + k), cy + Math.sin(a) * (r0 + k)); g.stroke();
        }
        g.shadowBlur = 0; g.beginPath(); g.arc(cx, cy, r0 * (0.78 + bass * 0.12), 0, Math.PI * 2); g.fillStyle = accent + '33'; g.fill();
        g.lineWidth = u * 0.5; g.strokeStyle = accent; g.stroke();
      }
      function drawWave(u) {
        const base = H * 0.82; const maxH = H * 0.62; const dx = W / (N - 1);
        const path = (mirror) => { g.beginPath(); g.moveTo(0, base); for (let i = 0; i < N; i++) { const x = i * dx; const y = base - val[i] * maxH; if (i === 0) g.lineTo(x, y); else { const px = (i - 1) * dx; const py = base - val[i - 1] * maxH; g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); } } g.lineTo(W, base - val[N - 1] * maxH); g.lineTo(W, base); g.closePath(); };
        path(); const gr = g.createLinearGradient(0, base - maxH, 0, base); gr.addColorStop(0, accent); gr.addColorStop(1, accent + '00'); g.fillStyle = gr; g.fill();
        g.lineWidth = u * 0.8; g.strokeStyle = o.rainbow ? grad(0, 0, W, 0) : '#fff'; g.shadowColor = accent; g.shadowBlur = u * 1.6;
        g.beginPath(); for (let i = 0; i < N; i++) { const x = i * dx; const y = base - val[i] * maxH; if (i === 0) g.moveTo(x, y); else { const px = (i - 1) * dx; const py = base - val[i - 1] * maxH; g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); } } g.stroke(); g.shadowBlur = 0;
      }
      raf = requestAnimationFrame(step);
      return { destroy() { alive = false; cancelAnimationFrame(raf); off(); if (ro) ro.disconnect(); } };
    }
  });
})();
