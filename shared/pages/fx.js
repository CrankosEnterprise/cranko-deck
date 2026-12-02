/* Cranko Deck - efeitos animados em canvas (céu do clima, chuva de código) */
(function () {
  'use strict';
  const XD = (window.XD = window.XD || {});
  XD.fx = {};

  const PAL = {
    clear: { d: ['#1f6fd1', '#6bb8ff', '#c4e8ff'], n: ['#04061a', '#0e1639', '#24306b'] },
    partly: { d: ['#3a79c8', '#7fb5e8', '#cfe5f6'], n: ['#070c24', '#162049', '#2c3a74'] },
    cloudy: { d: ['#55667a', '#8191a2', '#b3bfca'], n: ['#10141c', '#212836', '#36404f'] },
    fog: { d: ['#8a97a3', '#a9b4bd', '#c8d0d6'], n: ['#1a1f26', '#2b323b', '#444c57'] },
    drizzle: { d: ['#415165', '#5c7087', '#8296ab'], n: ['#0b1019', '#16202d', '#27364a'] },
    rain: { d: ['#34445a', '#4a5f77', '#6f8498'], n: ['#090e17', '#131c29', '#22314a'] },
    snow: { d: ['#7f93a8', '#a9bccd', '#dbe6ef'], n: ['#161d2a', '#28344a', '#46586d'] },
    storm: { d: ['#232833', '#363e4d', '#566070'], n: ['#05070b', '#10151f', '#1f2739'] }
  };
  const rnd = (a, b) => a + Math.random() * (b - a);

  function fit(canvas, maxDpr) {
    const p = canvas.parentElement; const r = p.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr || 1.5);
    const w = Math.max(2, Math.round(r.width * dpr)); const h = Math.max(2, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; return true; }
    return false;
  }

  // céu animado conforme o clima
  XD.fx.sky = function (canvas, kind, isDay) {
    const c = canvas.getContext('2d');
    let W = 0; let H = 0; let K = kind; let D = isDay !== false;
    let clouds = []; let drops = []; let flakes = []; let stars = []; let ripples = []; let bands = [];
    let flash = 0; let bolt = null; let nextBolt = 0; let shoot = null; let rot = 0;
    const ro = new ResizeObserver(() => { if (fit(canvas)) { W = canvas.width; H = canvas.height; build(); } });
    ro.observe(canvas.parentElement);
    function build() {
      const m = Math.min(W, H);
      const nCloud = { clear: 0, partly: 4, cloudy: 9, fog: 4, drizzle: 7, rain: 8, snow: 6, storm: 9 }[K] || 0;
      clouds = Array.from({ length: nCloud }, () => ({ x: rnd(-0.2, 1.1) * W, y: rnd(0.02, K === 'partly' ? 0.45 : 0.4) * H, s: rnd(0.55, 1.25) * m * 0.34, v: rnd(0.012, 0.05) * W / 60 * (K === 'storm' ? 1.8 : 1), a: rnd(0.5, 0.95) * (D ? 1 : 0.55) }));
      const nRain = { drizzle: 60, rain: 170, storm: 260 }[K] || 0;
      drops = Array.from({ length: Math.round(nRain * Math.min(2, W / 900 + 0.5)) }, () => ({ x: rnd(0, 1.2) * W, y: rnd(0, H), l: rnd(0.025, 0.06) * H * (K === 'drizzle' ? 0.6 : 1), v: rnd(0.9, 1.5) * H / 55 * (K === 'storm' ? 1.3 : 1) }));
      flakes = K === 'snow' ? Array.from({ length: 130 }, () => ({ x: rnd(0, W), y: rnd(0, H), r: rnd(0.0025, 0.009) * m, v: rnd(0.15, 0.5) * H / 160, p: rnd(0, 6.28), a: rnd(0.5, 1) })) : [];
      stars = !D && (K === 'clear' || K === 'partly') ? Array.from({ length: 90 }, () => ({ x: rnd(0, W), y: rnd(0, H * 0.75), r: rnd(0.0008, 0.0035) * m, p: rnd(0, 6.28), s: rnd(0.6, 2.4) })) : [];
      bands = K === 'fog' ? Array.from({ length: 5 }, (_, i) => ({ y: (0.2 + i * 0.17) * H, h: 0.18 * H, x: rnd(0, W), v: rnd(0.2, 0.6) * (i % 2 ? 1 : -1) * W / 700 })) : [];
      ripples = [];
    }
    function cloud(cl) {
      const g = c.createRadialGradient(cl.x, cl.y, 0, cl.x, cl.y, cl.s);
      const base = D ? (K === 'storm' || K === 'rain' ? '120,130,145' : '255,255,255') : '150,160,190';
      g.addColorStop(0, 'rgba(' + base + ',' + cl.a * 0.9 + ')'); g.addColorStop(1, 'rgba(' + base + ',0)');
      c.fillStyle = g;
      [[0, 0, 1], [-0.55, 0.12, 0.75], [0.6, 0.1, 0.8], [0.25, -0.18, 0.7], [-0.25, -0.12, 0.6]].forEach((p) => { c.beginPath(); c.arc(cl.x + p[0] * cl.s, cl.y + p[1] * cl.s, cl.s * p[2] * 0.7, 0, 6.2832); c.fill(); });
    }
    let last = 0;
    const loop = XD.loop((t) => {
      if (!W) { if (fit(canvas)) { W = canvas.width; H = canvas.height; build(); } else return; }
      if (t - last < 30) return; last = t;
      const pal = (PAL[K] || PAL.clear)[D ? 'd' : 'n'];
      const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, pal[0]); g.addColorStop(0.55, pal[1]); g.addColorStop(1, pal[2]);
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      const m = Math.min(W, H);
      if (D && (K === 'clear' || K === 'partly')) { // sol
        const sx = W * 0.8; const sy = H * 0.26; rot += 0.0025;
        const gl = c.createRadialGradient(sx, sy, 0, sx, sy, m * 0.7); gl.addColorStop(0, 'rgba(255,244,200,.95)'); gl.addColorStop(0.12, 'rgba(255,226,140,.6)'); gl.addColorStop(1, 'rgba(255,200,90,0)');
        c.fillStyle = gl; c.fillRect(0, 0, W, H);
        c.save(); c.translate(sx, sy); c.rotate(rot);
        for (let i = 0; i < 14; i++) { c.rotate(6.2832 / 14); c.fillStyle = 'rgba(255,240,190,' + (0.05 + 0.04 * Math.sin(t / 900 + i)) + ')'; c.beginPath(); c.moveTo(0, 0); c.lineTo(m * 1.2, -m * 0.045); c.lineTo(m * 1.2, m * 0.045); c.closePath(); c.fill(); }
        c.restore();
        c.fillStyle = '#fff6d6'; c.beginPath(); c.arc(sx, sy, m * 0.07, 0, 6.2832); c.fill();
      }
      if (!D && (K === 'clear' || K === 'partly')) { // lua e estrelas
        stars.forEach((s) => { c.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t / 1000 * s.s + s.p)); c.fillStyle = '#fff'; c.beginPath(); c.arc(s.x, s.y, Math.max(0.6, s.r), 0, 6.2832); c.fill(); });
        c.globalAlpha = 1;
        const mx = W * 0.8; const my = H * 0.27; const mg = c.createRadialGradient(mx, my, 0, mx, my, m * 0.45); mg.addColorStop(0, 'rgba(210,225,255,.55)'); mg.addColorStop(1, 'rgba(210,225,255,0)');
        c.fillStyle = mg; c.fillRect(0, 0, W, H);
        c.fillStyle = '#eef3ff'; c.beginPath(); c.arc(mx, my, m * 0.06, 0, 6.2832); c.fill();
        c.fillStyle = pal[0]; c.beginPath(); c.arc(mx + m * 0.025, my - m * 0.012, m * 0.055, 0, 6.2832); c.fill();
        if (!shoot && Math.random() < 0.004) shoot = { x: rnd(0.1, 0.7) * W, y: rnd(0, 0.3) * H, life: 1 };
        if (shoot) { c.strokeStyle = 'rgba(255,255,255,' + shoot.life + ')'; c.lineWidth = 2; c.beginPath(); c.moveTo(shoot.x, shoot.y); c.lineTo(shoot.x - m * 0.12, shoot.y - m * 0.05); c.stroke(); shoot.x += m * 0.03; shoot.y += m * 0.012; shoot.life -= 0.04; if (shoot.life <= 0) shoot = null; }
      }
      clouds.forEach((cl) => { cl.x += cl.v; if (cl.x - cl.s * 1.4 > W) cl.x = -cl.s * 1.4; cloud(cl); });
      bands.forEach((b) => { b.x += b.v; const gg = c.createLinearGradient(0, b.y, 0, b.y + b.h); gg.addColorStop(0, 'rgba(255,255,255,0)'); gg.addColorStop(0.5, 'rgba(235,240,245,' + (D ? 0.35 : 0.18) + ')'); gg.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gg; c.fillRect(0, b.y, W, b.h); const sh = ((b.x % W) + W) % W; c.fillStyle = 'rgba(255,255,255,.04)'; c.fillRect(sh - W, b.y, W, b.h); c.fillRect(sh, b.y, W, b.h); });
      if (drops.length) {
        c.strokeStyle = D ? 'rgba(200,225,255,.55)' : 'rgba(170,200,255,.5)'; c.lineWidth = Math.max(1, m * 0.0016); c.beginPath();
        drops.forEach((d) => { c.moveTo(d.x, d.y); c.lineTo(d.x - d.l * 0.25, d.y + d.l); d.y += d.v; d.x -= d.v * 0.22; if (d.y > H) { if (Math.random() < 0.3 && ripples.length < 40) ripples.push({ x: d.x, y: H - rnd(0, H * 0.06), r: 1, a: 0.5 }); d.y = -d.l; d.x = rnd(0, 1.2) * W; } });
        c.stroke();
        ripples = ripples.filter((r) => r.a > 0.02);
        ripples.forEach((r) => { c.strokeStyle = 'rgba(210,230,255,' + r.a + ')'; c.beginPath(); c.ellipse(r.x, r.y, r.r * 2.2, r.r * 0.7, 0, 0, 6.2832); c.stroke(); r.r += m * 0.004; r.a -= 0.025; });
      }
      if (flakes.length) { c.fillStyle = '#fff'; flakes.forEach((f) => { c.globalAlpha = f.a; c.beginPath(); c.arc(f.x + Math.sin(t / 900 + f.p) * f.r * 3, f.y, f.r, 0, 6.2832); c.fill(); f.y += f.v; if (f.y > H + 10) { f.y = -10; f.x = rnd(0, W); } }); c.globalAlpha = 1; }
      if (K === 'storm') {
        if (t > nextBolt) { nextBolt = t + rnd(2800, 7000); flash = 1; const x0 = rnd(0.2, 0.8) * W; bolt = { pts: [[x0, 0]], life: 1 }; let x = x0; let y = 0; while (y < H * 0.75) { y += rnd(0.05, 0.1) * H; x += rnd(-0.06, 0.06) * W; bolt.pts.push([x, y]); } }
        if (bolt) { c.strokeStyle = 'rgba(255,255,255,' + bolt.life + ')'; c.lineWidth = Math.max(2, m * 0.006); c.shadowColor = '#bcd6ff'; c.shadowBlur = 25; c.beginPath(); bolt.pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke(); c.shadowBlur = 0; bolt.life -= 0.06; if (bolt.life <= 0) bolt = null; }
        if (flash > 0.02) { c.fillStyle = 'rgba(255,255,255,' + flash * 0.45 + ')'; c.fillRect(0, 0, W, H); flash *= 0.86; }
      }
      const v = c.createRadialGradient(W / 2, H / 2, m * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.35)'); c.fillStyle = v; c.fillRect(0, 0, W, H);
    });
    return { stop() { loop.stop(); ro.disconnect(); }, set(k, d) { K = k; D = d !== false; if (W) build(); } };
  };

  // chuva de código (relógio Matrix)
  XD.fx.matrix = function (canvas, color) {
    const c = canvas.getContext('2d'); let W = 0; let H = 0; let cols = []; let fs = 16;
    const glyphs = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789CRANKO';
    const ro = new ResizeObserver(() => { if (fit(canvas, 1)) { W = canvas.width; H = canvas.height; fs = Math.max(12, Math.round(Math.min(W, H) / 38)); cols = Array.from({ length: Math.ceil(W / fs) }, () => rnd(-H / fs, 0)); c.fillStyle = '#000'; c.fillRect(0, 0, W, H); } });
    ro.observe(canvas.parentElement);
    let last = 0;
    const loop = XD.loop((t) => {
      if (!W) { if (fit(canvas, 1)) { W = canvas.width; H = canvas.height; fs = Math.max(12, Math.round(Math.min(W, H) / 38)); cols = Array.from({ length: Math.ceil(W / fs) }, () => rnd(-H / fs, 0)); } else return; }
      if (t - last < 50) return; last = t;
      c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(0, 0, W, H);
      c.font = fs + 'px monospace';
      cols.forEach((y, i) => {
        const ch = glyphs[(Math.random() * glyphs.length) | 0];
        c.fillStyle = '#e8fff0'; c.fillText(ch, i * fs, y * fs);
        c.fillStyle = color || '#22d3ee'; c.globalAlpha = 0.7; c.fillText(glyphs[(Math.random() * glyphs.length) | 0], i * fs, (y - 1) * fs); c.globalAlpha = 1;
        cols[i] = y * fs > H && Math.random() > 0.975 ? 0 : y + 1;
      });
    });
    return { stop() { loop.stop(); ro.disconnect(); } };
  };
})();
