/* Cranko Deck Mini - lógica da janela flutuante (reutiliza 100% das ações e páginas do Hub) */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const inv = (ch, p) => window.api.invoke(ch, p);

  const gridEl = $('m-grid');
  const viewEl = $('m-view');
  const emptyEl = $('m-empty');
  const pagesEl = $('m-pages');
  const backBtn = $('m-back');
  const pinBtn = $('m-pin');
  const densBtn = $('m-density');
  const closeBtn = $('m-close');

  let cfg = null;
  let pageIdx = 0;
  let backStack = [];
  let mounted = null;
  let ctx = null;
  let onTop = true;
  let density = 'compact';
  let toastT = 0;
  const toggled = new Set();

  function toast(msg, err) {
    const t = $('m-toast');
    t.textContent = msg;
    t.className = 'show' + (err ? ' err' : '');
    clearTimeout(toastT);
    toastT = setTimeout(() => { t.className = ''; }, 2000);
  }

  function paintControls() {
    pinBtn.classList.toggle('on', onTop);
    pinBtn.title = onTop ? 'Sempre no topo: ativado (clique para desativar)' : 'Sempre no topo: desativado (clique para ativar)';
    document.body.dataset.density = density;
    densBtn.classList.toggle('on', density === 'spacious');
    densBtn.title = density === 'compact'
      ? 'Disposição: Compacta (clique para alternar para Espaçada)'
      : 'Disposição: Espaçada (clique para alternar para Compacta)';
  }

  function applyTheme() {
    if (!cfg || !cfg.settings) return;
    const s = cfg.settings;
    const root = document.documentElement;
    root.dataset.style = s.iconStyle || 'glossy';
    root.dataset.shape = s.iconShape || 'squircle';
    root.dataset.labels = s.showLabels || 'auto';
    root.dataset.label = s.labelSize || 'md';
    document.body.dataset.bg = s.background || 'dark';
    root.style.setProperty('--accent', s.accent || '#0A84FF');
  }

  function updateResponsiveCols() {
    const w = gridEl.clientWidth || window.innerWidth;
    const pad = density === 'spacious' ? 24 : 14;
    const gap = density === 'spacious' ? 11 : 6;
    const minTile = density === 'spacious' ? 96 : 68;
    const avail = Math.max(120, w - pad);
    const cols = Math.max(1, Math.min(10, Math.floor((avail + gap) / (minTile + gap))));
    document.documentElement.style.setProperty('--mini-cols', String(cols));
  }

  const isHidden = (i) => !!(cfg && cfg.pages[i] && cfg.pages[i].hidden);
  const visibleIndices = () => (cfg ? cfg.pages.map((_, i) => i).filter((i) => !isHidden(i)) : []);

  function unmount() {
    if (mounted) {
      try { mounted.destroy(); } catch (_) { /* */ }
      mounted = null;
    }
  }

  function applyToggle(tile, b, on) {
    tile.classList.toggle('tg-on', on);
    tile.style.setProperty('--c', on ? (b.color2 || '#30D158') : b.color);
    const lb = tile.querySelector('.lb');
    if (lb) lb.textContent = (on && b.label2) ? b.label2 : b.label;
  }

  function renderTabs() {
    pagesEl.textContent = '';
    if (!cfg) return;
    const vis = visibleIndices();
    const curPage = cfg.pages[pageIdx];
    backBtn.classList.toggle('hidden', !(curPage && curPage.hidden));
    if (vis.length <= 1 && !(curPage && curPage.hidden)) return;
    for (const i of vis) {
      const p = cfg.pages[i];
      const b = document.createElement('button');
      b.className = 'mp-tab' + (i === pageIdx ? ' on' : '');
      b.textContent = p.name || ('Página ' + (i + 1));
      b.onclick = () => { backStack = []; pageIdx = i; render(); };
      pagesEl.appendChild(b);
    }
    const activeTab = pagesEl.querySelector('.mp-tab.on');
    if (activeTab) activeTab.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  function render() {
    if (!cfg || !cfg.pages.length) return;
    applyTheme();
    if (pageIdx >= cfg.pages.length) pageIdx = 0;
    const page = cfg.pages[pageIdx];
    unmount();
    renderTabs();

    if (page.type === 'buttons') {
      viewEl.classList.add('hidden');
      gridEl.textContent = '';
      const btns = Array.isArray(page.buttons) ? page.buttons : [];
      let count = 0;
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        if (!b) continue;
        count++;
        const cell = document.createElement('div');
        cell.className = 'mini-cell';
        const tile = XD.makeTile(b);
        tile.dataset.i = String(i);
        if (b.toggle) {
          tile.dataset.tg = '1';
          applyToggle(tile, b, toggled.has(page.id + ':' + i));
        }
        cell.appendChild(tile);
        gridEl.appendChild(cell);
      }
      gridEl.classList.toggle('hidden', count === 0);
      emptyEl.classList.toggle('hidden', count > 0);
      updateResponsiveCols();
    } else {
      gridEl.classList.add('hidden');
      emptyEl.classList.add('hidden');
      viewEl.classList.remove('hidden');
      viewEl.textContent = '';
      mounted = XD.mountPage(viewEl, page, ctx);
    }
  }

  // ---- confirmação e PIN ----
  let pendingConfirm = null;
  $('m-confirm-no').onclick = () => { pendingConfirm = null; $('m-confirm').classList.add('hidden'); };
  $('m-confirm-yes').onclick = () => {
    const p = pendingConfirm;
    pendingConfirm = null;
    $('m-confirm').classList.add('hidden');
    if (p) send(p.tile, p.page, p.idx, {});
  };

  function askPin(msg) {
    return new Promise((resolve) => {
      const box = $('m-pin-ov');
      let v = '';
      box.classList.remove('hidden');
      $('m-pin-msg').textContent = msg || 'Digite o PIN';
      const dots = () => { $('m-pin-dots').textContent = v ? '●'.repeat(v.length) : '—'; };
      dots();
      const close = (r) => { box.classList.add('hidden'); box.onclick = null; resolve(r); };
      box.onclick = (e) => {
        const k = e.target.closest('[data-k]');
        if (!k) return;
        const x = k.dataset.k;
        if (x === 'x') return close(null);
        if (x === 'b') v = v.slice(0, -1);
        else if (x === 'ok') return v.length >= 4 ? close(v) : undefined;
        else if (v.length < 8) v += x;
        dots();
      };
    });
  }

  function press(tile) {
    const page = cfg.pages[pageIdx];
    const idx = Number(tile.dataset.i);
    const b = page && page.buttons && page.buttons[idx];
    if (!b) return;
    if (b.action && b.action.type === 'page') {
      const target = cfg.pages.findIndex((p) => p.id === b.action.page);
      if (target >= 0) {
        if (cfg.pages[target].hidden) backStack.push(pageIdx);
        pageIdx = target;
        render();
      } else {
        toast('Página não encontrada', true);
      }
      return;
    }
    if (b.confirm) {
      pendingConfirm = { tile, page: page.id, idx };
      $('m-confirm-title').textContent = (b.label || 'Executar') + '?';
      $('m-confirm').classList.remove('hidden');
      return;
    }
    send(tile, page.id, idx, {});
  }

  async function send(tile, pageId, idx, o) {
    o = o || {};
    const page = cfg.pages.find((p) => p.id === pageId);
    const b = page && page.buttons && page.buttons[idx];
    try {
      let pin = o.pin || '';
      if (b && b.protect && !pin) {
        pin = await askPin();
        if (!pin) return;
      }
      const r = await inv('mini:press', { page: pageId, index: idx, long: !!o.long, pin });
      tile.classList.remove('ok', 'err');
      void tile.offsetWidth;
      if (r && r.needPin) {
        const p2 = await askPin(r.wrong ? 'PIN incorreto, tente de novo' : 'Digite o PIN');
        if (p2) return send(tile, pageId, idx, Object.assign({}, o, { pin: p2 }));
        return;
      }
      if (r && r.ok) {
        tile.classList.add('ok');
        if (b && b.toggle && !o.long) {
          const k = pageId + ':' + idx;
          const on = !toggled.has(k);
          if (on) toggled.add(k); else toggled.delete(k);
          applyToggle(tile, b, on);
        }
      } else {
        tile.classList.add('err');
        toast((r && r.error) || 'Não foi possível executar', true);
      }
    } catch (e) {
      tile.classList.add('err');
      toast('Falha ao executar', true);
    }
  }

  // ---- clique e toque longo nos botões ----
  let down = null;
  gridEl.addEventListener('pointerdown', (e) => {
    const tile = e.target.closest('.tile');
    if (!tile) return;
    tile.classList.add('down');
    down = { tile, id: e.pointerId, longFired: false, timer: 0 };
    const pg = cfg && cfg.pages[pageIdx];
    const b = pg && pg.buttons && pg.buttons[Number(tile.dataset.i)];
    if (b && b.long) {
      const me = down;
      me.timer = setTimeout(() => {
        if (down === me) {
          me.longFired = true;
          tile.classList.remove('down');
          send(tile, pg.id, Number(tile.dataset.i), { long: true });
        }
      }, 550);
    }
  });
  const release = (e, cancel) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down;
    down = null;
    clearTimeout(d.timer);
    d.tile.classList.remove('down');
    if (cancel || d.longFired) return;
    const over = document.elementFromPoint(e.clientX, e.clientY);
    if (over && d.tile.contains(over)) press(d.tile);
  };
  window.addEventListener('pointerup', (e) => release(e, false));
  window.addEventListener('pointercancel', (e) => release(e, true));

  // ---- controles da barra ----
  backBtn.onclick = () => {
    const to = backStack.length ? backStack.pop() : (visibleIndices()[0] || 0);
    pageIdx = to;
    render();
  };
  pinBtn.onclick = async () => {
    const r = await inv('mini:toggle-ontop');
    if (r && typeof r.onTop === 'boolean') {
      onTop = r.onTop;
      paintControls();
      toast(onTop ? 'Sempre no topo ativado' : 'Sempre no topo desativado');
    }
  };
  densBtn.onclick = async () => {
    const next = density === 'compact' ? 'spacious' : 'compact';
    const r = await inv('mini:set-density', next);
    if (r && r.density) {
      density = r.density;
      paintControls();
      updateResponsiveCols();
      toast(density === 'compact' ? 'Disposição compacta' : 'Disposição espaçada');
    }
  };
  closeBtn.onclick = () => inv('mini:close');

  // roda do mouse nas abas rola horizontalmente
  pagesEl.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > 0) { pagesEl.scrollLeft += e.deltaY; e.preventDefault(); }
  }, { passive: false });

  // redimensionamento livre: recalcula colunas automaticamente
  const ro = new ResizeObserver(() => updateResponsiveCols());
  ro.observe(gridEl);
  window.addEventListener('resize', updateResponsiveCols);

  function applyConfig(c) {
    if (!c || !c.settings || !Array.isArray(c.pages)) return;
    const was = cfg && cfg.pages[pageIdx];
    if (was) {
      const j = c.pages.findIndex((p) => p.id === was.id);
      pageIdx = j >= 0 ? j : Math.max(0, Math.min(pageIdx, c.pages.length - 1));
    }
    cfg = c;
    if (c.mini) {
      onTop = c.mini.onTop !== false;
      density = c.mini.density === 'spacious' ? 'spacious' : 'compact';
      paintControls();
    }
    if (!ctx) {
      ctx = XD.makeCtx(c.settings, c.social || [], {});
      ctx.cmd = (name, arg) => inv('mini:cmd', { name, arg });
    } else {
      ctx.settings = c.settings;
      ctx.accounts = c.social || [];
    }
    render();
  }

  async function loadData() {
    try {
      const dt = await inv('data:get');
      if (ctx && dt) {
        ['weather', 'social', 'hw', 'quotes', 'media', 'discord'].forEach((k) => {
          if (dt[k] != null) ctx.data[k] = dt[k];
        });
      }
    } catch (_) { /* */ }
  }

  // escuta sincronização ao vivo do processo principal
  window.api.on('mini:config', (c) => applyConfig(c));
  window.api.on('mini:state', (st) => {
    if (!st) return;
    if (typeof st.onTop === 'boolean') onTop = st.onTop;
    if (st.density) density = st.density === 'spacious' ? 'spacious' : 'compact';
    paintControls();
    updateResponsiveCols();
  });
  window.api.on('mini:data', (msg) => {
    if (ctx && msg && msg.k) {
      try { ctx.emit(msg.k, msg.d); } catch (_) { /* */ }
    }
  });

  (async function init() {
    const c = await inv('mini:config');
    applyConfig(c);
    await loadData();
    if (cfg && cfg.pages[pageIdx] && cfg.pages[pageIdx].type !== 'buttons') render();
  })();
})();
