/* Cranko Deck - painel do celular */
(function () {
  'use strict';
  const TOKEN = document.querySelector('meta[name=xd-token]').content;
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  let cfg = null; let pageIdx = 0; let bootId = null; let wake = null; let toastTimer = 0;
  const view = $('view'); let mounted = null; let ctx = null; let resizeT = 0;

  async function api(path, body) {
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'x-deck-token': TOKEN, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    if (r.status === 401) { location.reload(); throw new Error('token'); }
    return r.json();
  }

  function toast(msg, err) {
    const t = $('toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 2200);
  }
  const buzz = (p) => { if (cfg && cfg.settings.haptics && navigator.vibrate) { try { navigator.vibrate(p); } catch (_) { /* */ } } };

  function applyTheme() {
    const s = cfg.settings; const root = document.documentElement;
    root.dataset.style = s.iconStyle; root.dataset.shape = s.iconShape; root.dataset.labels = s.showLabels; root.dataset.label = s.labelSize; document.body.dataset.bg = s.background;
    root.style.setProperty('--accent', s.accent);
    // adaptação automática: se a tela está em pé e a grade é deitada (ou o contrário), troca colunas por linhas
    let cols = s.cols; let rows = s.rows;
    if (s.adaptive !== false && cols !== rows) { const portrait = innerHeight > innerWidth * 1.02; if ((cols > rows) === portrait) { cols = s.rows; rows = s.cols; } }
    root.style.setProperty('--cols', cols); root.style.setProperty('--rows', rows);
    return { cols, rows };
  }

  const isHidden = (i) => !!(cfg && cfg.pages[i] && cfg.pages[i].hidden);
  const visible = () => cfg.pages.map((p, i) => i).filter((i) => !isHidden(i));
  let backStack = [];
  // trava da página: fixa a tela atual (sem deslizar nem troca automática) até destravar
  let lockedId = null;
  try { lockedId = localStorage.getItem('xd-lock') || null; } catch (_) { /* */ }
  function setLock(id) {
    lockedId = id || null;
    try { if (lockedId) localStorage.setItem('xd-lock', lockedId); else localStorage.removeItem('xd-lock'); } catch (_) { /* */ }
    paintLock();
  }
  function paintLock() {
    const b = $('lock'); if (!b || !cfg) return;
    const page = cfg.pages[pageIdx];
    const locked = !!(page && lockedId && page.id === lockedId);
    b.classList.toggle('on', locked);
    b.classList.toggle('hidden', !page || page.hidden || visible().length < 2);
    b.setAttribute('aria-label', locked ? 'Destravar página' : 'Travar nesta página');
    b.innerHTML = locked
      ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2" fill="currentColor" fill-opacity=".25"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'
      : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-1.8"/></svg>';
  }
  const isLocked = () => !!(cfg && lockedId && cfg.pages[pageIdx] && cfg.pages[pageIdx].id === lockedId);
  function toggleLock() {
    if (!cfg || isHidden(pageIdx)) return;
    if (isLocked()) { setLock(null); toast('🔓 Troca de página liberada'); }
    else { setLock(cfg.pages[pageIdx].id); toast('🔒 Página travada. Segure num espaço vazio ou toque no cadeado para soltar'); }
    buzz([15, 40, 15]);
  }
  const toggled = new Set();   // botões "alternar" ligados (só no celular)

  function unmount() { if (mounted) { mounted.destroy(); mounted = null; } }

  let pageSince = Date.now(); let lastTouch = Date.now(); let busy = false;

  function render(dir, fx) {
    if (!cfg) return;
    pageSince = Date.now();
    const dims = applyTheme(); nightCheck();
    if (pageIdx >= cfg.pages.length) pageIdx = 0;
    const page = cfg.pages[pageIdx];
    const n = cfg.settings.cols * cfg.settings.rows;
    unmount();
    const vis = visible();
    document.body.classList.toggle('multi', vis.length > 1);
    $('dots').innerHTML = vis.length > 1 && !page.hidden ? vis.map((i) => '<i class="' + (i === pageIdx ? 'on' : '') + '"></i>').join('') : '';
    $('back').classList.toggle('hidden', !page.hidden);
    if (lockedId && !cfg.pages.some((p) => p.id === lockedId)) setLock(null);
    paintLock();
    const target = page.type === 'buttons' ? stage : view;
    stage.classList.toggle('hidden', page.type !== 'buttons'); view.classList.toggle('hidden', page.type === 'buttons');
    document.body.dataset.ptype = page.type;
    if (page.type === 'buttons') {
      stage.textContent = '';
      for (let i = 0; i < n; i++) {
        const cell = document.createElement('div'); cell.className = 'cell';
        const b = page.buttons[i];
        if (b) { const tile = XD.makeTile(b); tile.dataset.i = i; if (b.toggle) { tile.dataset.tg = '1'; applyToggle(tile, b, toggled.has(page.id + ':' + i)); } cell.appendChild(tile); }
        stage.appendChild(cell);
      }
    } else {
      mounted = XD.mountPage(view, page, ctx);
    }
    [stage, view].forEach((e) => { e.classList.remove('in-left', 'in-right', 'fxo-fade', 'fxo-zoom', 'fxo-slide', 'fxi-fade', 'fxi-zoom', 'fxi-slide'); });
    void target.offsetWidth;
    if (fx) target.classList.add('fxi-' + fx);
    else if (dir) target.classList.add(dir > 0 ? 'in-left' : 'in-right');
    void dims;
  }

  // troca de página: deslizando (toque) ou com efeito suave (troca automática)
  function goPage(i, dir, fx) {
    if (!cfg || busy || i < 0 || i >= cfg.pages.length || i === pageIdx) return;
    if (lockedId && cfg.pages[i].id !== lockedId) { if (fx) return; lockedId = null; try { localStorage.removeItem('xd-lock'); } catch (_) { /* */ } }
    buzz(8);
    if (!fx) { pageIdx = i; render(dir); return; }
    busy = true;
    const cur = cfg.pages[pageIdx].type === 'buttons' ? stage : view;
    cur.classList.add('fxo-' + fx);
    setTimeout(() => { pageIdx = i; render(dir, fx); busy = false; }, fx === 'slide' ? 260 : 420);
  }

  $('lock').onclick = () => toggleLock();
  $('back').onclick = () => { const to = backStack.length ? backStack.pop() : visible()[0]; goPage(to, -1); };

  // desligar o painel: contagem, depois tela preta (o PC fecha o navegador e apaga a tela pelo USB)
  let byeT = 0;
  function stopBye() { clearInterval(byeT); byeT = 0; $('bye').classList.add('hidden'); $('bye').classList.remove('black'); }
  function startBye(sec) {
    clearInterval(byeT); const box = $('bye'); box.classList.remove('hidden', 'black'); let left = Math.max(1, sec);
    $('bye-n').textContent = left;
    byeT = setInterval(() => {
      left -= 1;
      if (left > 0) { $('bye-n').textContent = left; return; }
      clearInterval(byeT); byeT = 0; box.classList.add('black');
    }, 1000);
    buzz([30, 60, 30]);
  }
  $('bye').addEventListener('pointerup', () => { if ($('bye').classList.contains('black')) stopBye(); });   // sem USB: toque para voltar

  // modo noturno: escurece o painel no horário escolhido
  function nightCheck() {
    if (!cfg) return; const s = cfg.settings; let on = false;
    if (s.nightOn) { const h = new Date().getHours(); on = s.nightFrom <= s.nightTo ? (h >= s.nightFrom && h < s.nightTo) : (h >= s.nightFrom || h < s.nightTo); }
    document.body.classList.toggle('night', on); document.documentElement.style.setProperty('--nightdim', s.nightDim / 100);
  }
  setInterval(nightCheck, 30000);

  // ---- troca automática entre páginas ----
  function nextEligible() {
    const n = cfg.pages.length;
    for (let k = 1; k < n; k++) { const j = (pageIdx + k) % n; if (cfg.pages[j].auto && !cfg.pages[j].hidden && !cfg.pages[j].hideInAuto) return j; }
    return -1;
  }
  setInterval(() => {
    if (!cfg || busy || document.hidden || !cfg.settings.autoRotate || visible().length < 2 || cfg.pages[pageIdx].hidden || isLocked()) return;
    if (!$('confirm').classList.contains('hidden') || (down && !down.done)) return;
    const s = cfg.settings; const cur = cfg.pages[pageIdx]; const now = Date.now();
    const idle = now - lastTouch;
    if (cur.auto) {
      if (idle < s.rotatePauseSec * 1000) return;
      if (now - pageSince < (cur.secs || s.rotateSec) * 1000) return;
      const j = nextEligible(); if (j >= 0) goPage(j, 1, s.rotateFx);
    } else if (s.rotateIdleSec > 0 && idle >= s.rotateIdleSec * 1000) {
      // parado numa página de botões: volta para a rotação
      const j = cfg.pages.findIndex((p) => p.auto && !p.hidden && !p.hideInAuto); if (j >= 0) goPage(j, 1, s.rotateFx);
    }
  }, 500);

  // ---- volume da caixa de som: arrastar para cima/baixo em qualquer parte, ou pela barra do canto ----
  let vol = 100; let volAt = 0; let volHide = 0; let volSaveT = 0;
  const volEl = $('volbar');
  const spkOn = () => !!(cfg && cfg.settings.speakerOn && window.XDPCM);
  const volAllowed = () => spkOn() && (cfg.pages[pageIdx] && cfg.pages[pageIdx].type === 'speaker' || cfg.settings.speakerSwipeAll !== false);
  function paintVol(show) {
    volEl.style.setProperty('--v', vol + '%'); volEl.querySelector('.vp').textContent = vol + '%';
    if (show) { volEl.classList.add('act'); clearTimeout(volHide); volHide = setTimeout(() => { if (!volDrag) volEl.classList.remove('act'); }, 1500); }
  }
  function setVol(v, persist) {
    vol = Math.max(0, Math.min(100, Math.round(Number(v) || 0))); volAt = Date.now();
    if (window.XDPCM) window.XDPCM.setVolume(vol);
    paintVol(true); if (persist) saveVol();
  }
  function saveVol() { clearTimeout(volSaveT); volSaveT = setTimeout(() => { api('/api/cmd', { name: 'speaker:volume', arg: vol }).catch(() => { /* */ }); }, 350); }   // o PC guarda o volume escolhido aqui
  let volDrag = false;
  const fromY = (y) => { const r = volEl.querySelector('.vt').getBoundingClientRect(); return r.height ? ((r.bottom - y) / r.height) * 100 : vol; };
  volEl.addEventListener('pointerdown', (e) => { volDrag = true; try { volEl.setPointerCapture(e.pointerId); } catch (_) { /* */ } lastTouch = Date.now(); setVol(fromY(e.clientY), false); e.preventDefault(); });
  volEl.addEventListener('pointermove', (e) => { if (volDrag) { lastTouch = Date.now(); setVol(fromY(e.clientY), false); } });
  const volEnd = () => { if (!volDrag) return; volDrag = false; saveVol(); paintVol(true); };
  volEl.addEventListener('pointerup', volEnd); volEl.addEventListener('pointercancel', volEnd);

  // ---- toque / deslize ----
  let down = null;
  document.addEventListener('pointerdown', (e) => {
    lastTouch = Date.now();
    if (e.target.closest('#confirm') || e.target.closest('#splash') || e.target.closest('#pin') || e.target.closest('#bye') || e.target.closest('#back') || e.target.closest('#lock') || e.target.closest('#volbar') || e.target.closest('#cambadge')) return;
    const tile = e.target.closest('.tile');
    down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, t: Date.now(), tile, moved: false, id: e.pointerId, longFired: false };
    if (tile) {
      tile.classList.add('down'); buzz(6);
      const pg = cfg.pages[pageIdx]; const bb = pg && pg.buttons && pg.buttons[Number(tile.dataset.i)];
      if (bb && bb.long) { const me = down; me.timer = setTimeout(() => { if (down === me && !me.moved) { me.longFired = true; tile.classList.remove('down'); buzz([20, 30, 20]); send(tile, pg.id, Number(tile.dataset.i), { long: true }); } }, 550); }
    } else if (!e.target.closest('.tr') && !e.target.closest('.np-ctl, .dc-b, .vd-snd')) {
      // segurar ~0,7 s num espaço vazio trava/destrava a página
      const me = down; me.timer = setTimeout(() => { if (down === me && !me.moved) { me.longFired = true; toggleLock(); } }, 700);
    }
  });
  document.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id) return;
    lastTouch = Date.now();
    down.lx = e.clientX; down.ly = e.clientY;
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 14) {
      down.moved = true; if (down.tile) down.tile.classList.remove('down');
      if (Math.abs(e.clientY - down.y) > Math.abs(e.clientX - down.x) * 1.2 && volAllowed()) down.vol = { y0: e.clientY, v0: vol };   // arrasto na vertical = volume
    }
    if (down.vol) setVol(Math.round(down.vol.v0 + ((down.vol.y0 - e.clientY) / Math.max(160, innerHeight * 0.7)) * 100), false);
  });
  // Se o navegador cancelar o gesto (pointercancel), ainda tratamos como deslize com a última posição conhecida.
  const finish = (e, cancel) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down; down = null; clearTimeout(d.timer);
    lastTouch = Date.now();
    if (d.vol) { saveVol(); return; }
    if (d.longFired) return;
    if (d.tile) d.tile.classList.remove('down');
    const x = cancel ? d.lx : e.clientX; const y = cancel ? d.ly : e.clientY;
    const dx = x - d.x; const dy = y - d.y;
    if (d.moved || Math.abs(dx) > 14) {
      const dist = Math.abs(dx); const fast = Date.now() - d.t < 350 && dist > 32;
      if ((dist > Math.max(50, innerWidth * 0.1) || fast) && dist > Math.abs(dy) * 1.2) {
        const dir = dx < 0 ? 1 : -1; const vis = cfg ? visible() : [];
        if (vis.length > 1 && !isHidden(pageIdx) && !isLocked()) { const at = vis.indexOf(pageIdx); goPage(vis[(at + dir + vis.length) % vis.length], dir); }   // dá a volta: última → primeira
      }
      return;
    }
    if (cancel) return;
    if (d.tile) press(d.tile);
  };
  document.addEventListener('pointerup', (e) => finish(e, false));
  document.addEventListener('pointercancel', (e) => finish(e, true));
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  let pendingConfirm = null;
  function applyToggle(tile, b, on) {
    tile.classList.toggle('tg-on', on);
    if (on) tile.style.setProperty('--c', b.color2 || '#30D158'); else tile.style.setProperty('--c', b.color);
    const lb = tile.querySelector('.lb'); if (lb) lb.textContent = (on && b.label2) ? b.label2 : b.label;
  }

  // teclado de PIN
  function askPin(msg) {
    return new Promise((resolve) => {
      const box = $('pin'); let v = ''; box.classList.remove('hidden'); $('pin-msg').textContent = msg || 'Digite o PIN';
      const dots = () => { $('pin-dots').textContent = v ? '●'.repeat(v.length) : '—'; }; dots();
      const close = (r) => { box.classList.add('hidden'); box.onclick = null; resolve(r); };
      box.onclick = (e) => {
        const k = e.target.closest('[data-k]'); if (!k) return; const x = k.dataset.k; buzz(6);
        if (x === 'x') return close(null);
        if (x === 'b') v = v.slice(0, -1); else if (x === 'ok') return v.length >= 4 ? close(v) : undefined; else if (v.length < 8) v += x;
        dots();
      };
    });
  }

  function press(tile) {
    const page = cfg.pages[pageIdx]; const idx = Number(tile.dataset.i); const b = page.buttons[idx];
    if (!b) return;
    if (b.action && b.action.type === 'page') {
      const target = cfg.pages.findIndex((p) => p.id === b.action.page);
      if (target >= 0) { if (cfg.pages[target].hidden) backStack.push(pageIdx); goPage(target, target > pageIdx ? 1 : -1); } else toast('Página não encontrada', true);
      return;
    }
    if (b.confirm) { pendingConfirm = { tile, page: page.id, idx }; $('confirm-title').textContent = (b.label || 'Executar') + '?'; $('confirm').classList.remove('hidden'); return; }
    send(tile, page.id, idx, {});
  }
  $('confirm-no').onclick = () => { pendingConfirm = null; $('confirm').classList.add('hidden'); };
  $('confirm-yes').onclick = () => { const p = pendingConfirm; pendingConfirm = null; $('confirm').classList.add('hidden'); if (p) send(p.tile, p.page, p.idx, {}); };

  async function send(tile, pageId, idx, o) {
    o = o || {};
    const page = cfg.pages.find((p) => p.id === pageId); const b = page && page.buttons[idx];
    try {
      let pin = o.pin;
      if (b && b.protect && !pin) { pin = await askPin(); if (!pin) return; }
      const r = await api('/api/press', { page: pageId, index: idx, long: !!o.long, pin: pin || '' });
      tile.classList.remove('ok', 'err'); void tile.offsetWidth;
      if (r && r.needPin) { const p2 = await askPin(r.wrong ? 'PIN incorreto, tente de novo' : 'Digite o PIN'); if (p2) return send(tile, pageId, idx, Object.assign({}, o, { pin: p2 })); return; }
      if (r && r.ok) {
        tile.classList.add('ok'); buzz(14);
        if (b && b.toggle && !o.long) { const k = pageId + ':' + idx; const on = !toggled.has(k); if (on) toggled.add(k); else toggled.delete(k); applyToggle(tile, b, on); }
      } else { tile.classList.add('err'); buzz([30, 40, 30]); toast((r && r.error) || 'Não foi possível executar', true); }
    } catch (_) { tile.classList.add('err'); toast('Sem conexão com o PC', true); }
  }

  // ---- configuração / eventos ----
  async function loadConfig() {
    const c = await api('/api/config');
    if (!c || !c.settings || !Array.isArray(c.pages)) throw new Error('resposta que não é do Cranko Deck');   // outro programa respondendo na mesma porta
    if (bootId && c.bootId !== bootId) { location.reload(); return; }
    // segue a página que estava na tela: se ela mudou de lugar, acompanha; se foi excluída, mostra a anterior
    const was = cfg && cfg.pages[pageIdx];
    if (was) { const j = c.pages.findIndex((p) => p.id === was.id); pageIdx = j >= 0 ? j : Math.max(0, Math.min(pageIdx - 1, c.pages.length - 1)); }
    bootId = c.bootId; cfg = c;
    if (!ctx) { ctx = XD.makeCtx(c.settings, c.social, {}); ctx.cmd = (name, arg) => api('/api/cmd', { name, arg }); } else { ctx.settings = c.settings; ctx.accounts = c.social; }
    applySpeaker();
    // Captura de webcam via USB agora usa o app nativo Cranko Cam (Camera2); evita conflito de câmera com o Chrome
    if (window.XDCAM && !cfg.settings.webcamNativeUsb) window.XDCAM.apply(cfg.settings, TOKEN, (name, arg) => api('/api/cmd', { name, arg }));
    else if (window.XDCAM) window.XDCAM.stop(false);
    await loadData();
    render();
  }
  // caixa de som: o PC manda o áudio e o celular toca (o primeiro toque na tela libera o som no Android)
  function applySpeaker() {
    document.body.classList.toggle('spk', !!(window.XDPCM && cfg && cfg.settings.speakerOn));
    if (!window.XDPCM || !cfg) return;
    window.XDPCM.setLatency(cfg.settings.speakerLatency || 'normal');
    if (Date.now() - volAt > 4000) { vol = cfg.settings.speakerVolume == null ? 100 : cfg.settings.speakerVolume; window.XDPCM.setVolume(vol); paintVol(false); }   // o que o usuário acabou de arrastar não é desfeito por uma recarga
    if (cfg.settings.speakerOn) { window.XDPCM.start('/api/pcm?t=' + encodeURIComponent(TOKEN)); window.XDPCM.unlock(); } else window.XDPCM.stop();
  }
  document.addEventListener('pointerup', () => { if (window.XDPCM) window.XDPCM.unlock(); }, { passive: true });

  async function loadData() {
    try { const dt = await api('/api/data'); ['weather', 'social', 'hw', 'quotes', 'media', 'discord'].forEach((k) => { if (dt[k] != null) ctx.data[k] = dt[k]; }); } catch (_) { /* */ }
  }

  let lostTimer = 0;
  let disconnected = false;
  async function releaseWake() {
    if (!wake) return;
    try { await wake.release(); } catch (_) { /* */ }
    wake = null;
  }
  function enterPowerSaveIdle() {
    lostTimer = 0;
    disconnected = true;
    clearInterval(byeT); byeT = 0;
    releaseWake();
    try { if (window.XDPCM) window.XDPCM.stop(); } catch (_) { /* */ }
    try { if (window.XDCAM) window.XDCAM.stop(false); } catch (_) { /* */ }
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen(); } catch (_) { /* */ }
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (_) { /* */ }
    $('conn').classList.add('hidden');
    const box = $('bye');
    box.classList.remove('hidden');
    box.classList.add('black');
    try { window.close(); } catch (_) { /* */ }
  }

  function connect() {
    const es = new EventSource('/api/events?t=' + encodeURIComponent(TOKEN));
    es.onopen = () => {
      clearTimeout(lostTimer); lostTimer = 0;
      if (disconnected) { disconnected = false; stopBye(); keepAwake(); }
      $('conn').classList.add('hidden');
      loadConfig().catch(() => { /* */ });
    };
    es.onerror = () => {
      if (disconnected) return;
      $('conn').classList.remove('hidden');
      if (cfg && cfg.settings.autoManagePhone !== false && !lostTimer) {
        lostTimer = setTimeout(enterPowerSaveIdle, 12000);
      }
    };
    es.addEventListener('bye', (ev) => { try { startBye(JSON.parse(ev.data).sec || 5); } catch (_) { startBye(5); } });
    es.addEventListener('byecancel', () => stopBye());
    es.addEventListener('config', () => { loadConfig().catch(() => { /* */ }); });
    ['hw', 'weather', 'social', 'quotes', 'media', 'discord', 'audio'].forEach((k) => es.addEventListener(k, (ev) => { try { if (ctx) ctx.emit(k, JSON.parse(ev.data)); } catch (_) { /* */ } }));
  }

  // ---- tela cheia / manter ligado ----
  async function keepAwake() {
    if (disconnected) return;
    try { if (navigator.wakeLock && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch (_) { /* */ }
  }
  document.addEventListener('visibilitychange', keepAwake);
  // girou a tela / mudou o tamanho: reorganiza sozinho
  addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (cfg) { render(); api('/api/hello', { w: innerWidth, h: innerHeight, dpr: window.devicePixelRatio || 1, ua: navigator.userAgent }).catch(() => { /* */ }); } }, 250); });

  async function start() {
    $('splash').classList.add('gone');
    try { const el = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' }); } catch (_) { /* */ }
    try { if (screen.orientation && screen.orientation.lock && cfg && cfg.settings.orientation !== 'auto') await screen.orientation.lock(cfg.settings.orientation === 'portrait' ? 'portrait' : 'landscape'); } catch (_) { /* */ }
    keepAwake();
  }
  $('splash').addEventListener('pointerup', start);

  (async function init() {
    // não desiste: enquanto o PC não responde direito, mostra o motivo e tenta de novo a cada 2 s
    for (let i = 0; !cfg; i++) {
      try { await loadConfig(); } catch (e) {
        $('splash-msg').textContent = i < 3 ? 'Aguardando o PC…' : 'Não achei o Cranko Deck no PC (porta ' + (location.port || '80') + '). Confira se o programa está aberto no PC e o cabo conectado. Tentando de novo…';
        await new Promise((ok) => setTimeout(ok, 2000));
      }
    }
    $('splash-msg').textContent = 'Toque na tela para iniciar';
    connect();
    try { await api('/api/hello', { w: innerWidth, h: innerHeight, dpr: window.devicePixelRatio || 1, ua: navigator.userAgent }); } catch (_) { /* */ }
  })();
})();
