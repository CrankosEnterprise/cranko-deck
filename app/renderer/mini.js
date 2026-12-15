/* Cranko Deck Mini - janela flutuante sincronizada em tempo real com o mesmo Hub do celular e do PC */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const inv = (ch, p) => window.api.invoke(ch, p);

  const gridEl = $('m-grid');
  const viewEl = $('m-view');
  const emptyEl = $('m-empty');
  const pagesEl = $('m-pages');
  const backBtn = $('m-back');
  const homeBtn = $('m-home');
  const editBtn = $('m-edit');
  const editBanner = $('m-edit-banner');
  const pinBtn = $('m-pin');
  const densBtn = $('m-density');
  const closeBtn = $('m-close');

  const COLORS = ['#0A84FF', '#30D158', '#FF9F0A', '#FF375F', '#BF5AF2', '#22D3EE', '#FF453A', '#5E5CE6', '#3A3A3C'];
  const QUICK_GLYPHS = ['grid', 'globe', 'play', 'music', 'mic', 'camera', 'folder', 'terminal', 'bolt', 'heart', 'star', 'sliders', 'monitor', 'discord', 'youtube', 'spotify', 'obs', 'lock', 'power', 'bulb', 'home'];

  let cfg = null;
  let pageIdx = 0;
  let pageSince = Date.now();
  let backStack = [];
  let mounted = null;
  let ctx = null;
  let onTop = true;
  let density = 'compact';
  let editMode = false;
  let toastT = 0;
  let dragFrom = -1;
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
    editBtn.classList.toggle('on', editMode);
    document.body.classList.toggle('editing', editMode);
    editBanner.classList.toggle('hidden', !editMode);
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
    const pad = density === 'spacious' ? 26 : 18;
    const gap = density === 'spacious' ? 13 : 8;
    const minTile = density === 'spacious' ? 102 : 78;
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

  async function saveHubPages() {
    if (!cfg || !Array.isArray(cfg.pages)) return;
    const r = await inv('config:save', cfg.pages);
    if (r && Array.isArray(r.pages)) cfg.pages = r.pages;
    render();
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
      b.onclick = () => { backStack = []; pageIdx = i; pageSince = Date.now(); render(); };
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
        cell.dataset.i = String(i);
        const tile = XD.makeTile(b);
        tile.dataset.i = String(i);
        if (b.toggle) {
          tile.dataset.tg = '1';
          applyToggle(tile, b, toggled.has(page.id + ':' + i));
        }
        if (editMode) {
          cell.draggable = true;
          cell.addEventListener('dragstart', (e) => {
            dragFrom = i;
            cell.classList.add('dragging');
            try { e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.effectAllowed = 'move'; } catch (_) { /* */ }
          });
          cell.addEventListener('dragend', () => {
            dragFrom = -1;
            cell.classList.remove('dragging');
            gridEl.querySelectorAll('.mini-cell.drop').forEach((el) => el.classList.remove('drop'));
          });
          cell.addEventListener('dragover', (e) => {
            if (dragFrom >= 0 && dragFrom !== i) { e.preventDefault(); cell.classList.add('drop'); }
          });
          cell.addEventListener('dragleave', () => cell.classList.remove('drop'));
          cell.addEventListener('drop', async (e) => {
            e.preventDefault();
            cell.classList.remove('drop');
            if (dragFrom < 0 || dragFrom === i) return;
            const tmp = page.buttons[dragFrom];
            page.buttons[dragFrom] = page.buttons[i];
            page.buttons[i] = tmp;
            dragFrom = -1;
            await saveHubPages();
            toast('Ordem sincronizada');
          });
        }
        cell.appendChild(tile);
        gridEl.appendChild(cell);
      }

      if (editMode) {
        const addCell = document.createElement('div');
        addCell.className = 'mini-cell';
        const addBtn = document.createElement('button');
        addBtn.className = 'mini-add-tile';
        addBtn.innerHTML = '<b>+</b><span>Novo</span>';
        addBtn.onclick = () => openButtonEditor(-1);
        addCell.appendChild(addBtn);
        gridEl.appendChild(addCell);
      }

      const showGrid = count > 0 || editMode;
      gridEl.classList.toggle('hidden', !showGrid);
      emptyEl.classList.toggle('hidden', showGrid);
      updateResponsiveCols();
    } else {
      gridEl.classList.add('hidden');
      emptyEl.classList.add('hidden');
      viewEl.classList.remove('hidden');
      viewEl.textContent = '';
      mounted = XD.mountPage(viewEl, page, ctx);
    }
  }

  // ---- editor rápido de botão (cria/edita/exclui no mesmo Hub compartilhado com o celular) ----
  let edIdx = -1;
  let edColor = COLORS[0];
  let edGlyph = 'grid';
  let edOriginal = null;

  function actionValueFrom(a) {
    if (!a) return '';
    if (a.type === 'url') return a.url || '';
    if (a.type === 'app') return a.path || '';
    if (a.type === 'hotkey') return a.keys || '';
    if (a.type === 'media') return a.key || 'playpause';
    if (a.type === 'text') return a.text || '';
    if (a.type === 'command') return a.command || '';
    return '';
  }

  function updateActionFieldUi(type) {
    const wrap = $('m-ed-val-wrap');
    const lbl = $('m-ed-val-lbl');
    const inp = $('m-ed-val');
    const meta = {
      url: ['Endereço (URL)', 'https://...'],
      app: ['Caminho do programa', 'C:\\Caminho\\programa.exe'],
      hotkey: ['Atalho de teclado', 'Ctrl+Shift+M'],
      media: ['Tecla (playpause, next, prev, mute, volup, voldown)', 'playpause'],
      text: ['Texto a digitar', 'Texto...'],
      command: ['Comando', 'calc']
    }[type];
    if (!meta) { wrap.classList.add('hidden'); return; }
    wrap.classList.remove('hidden');
    lbl.textContent = meta[0];
    inp.placeholder = meta[1];
  }

  function renderEditorPickers() {
    const sw = $('m-ed-colors');
    sw.textContent = '';
    for (const c of COLORS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'm-sw' + (c.toLowerCase() === edColor.toLowerCase() ? ' on' : '');
      b.style.background = c;
      b.onclick = () => { edColor = c; renderEditorPickers(); };
      sw.appendChild(b);
    }
    const gl = $('m-ed-glyphs');
    gl.textContent = '';
    const available = QUICK_GLYPHS.filter((g) => XD.GLYPHS && XD.GLYPHS[g]);
    for (const g of available) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'm-glbtn' + (g === edGlyph && !$('m-ed-emoji').value.trim() ? ' on' : '');
      b.title = g;
      b.innerHTML = XD.glyphSvg(g);
      b.onclick = () => { edGlyph = g; $('m-ed-emoji').value = ''; renderEditorPickers(); };
      gl.appendChild(b);
    }
  }

  function openButtonEditor(idx) {
    const page = cfg && cfg.pages[pageIdx];
    if (!page || page.type !== 'buttons') return;
    edIdx = idx;
    const isNew = idx < 0;
    const b = isNew ? null : page.buttons[idx];
    edOriginal = b ? JSON.parse(JSON.stringify(b)) : null;

    $('m-ed-head').textContent = isNew ? 'Novo botão' : 'Editar botão';
    $('m-ed-label').value = b ? (b.label || '') : '';
    edColor = (b && b.color) || COLORS[0];
    edGlyph = (b && b.icon && b.icon.type === 'glyph' && b.icon.value) || 'grid';
    $('m-ed-emoji').value = (b && b.icon && b.icon.type === 'emoji') ? (b.icon.value || '') : '';

    const aType = (b && b.action && ['url', 'app', 'hotkey', 'media', 'text', 'command', 'none'].includes(b.action.type)) ? b.action.type : (isNew ? 'url' : 'none');
    $('m-ed-type').value = aType;
    $('m-ed-val').value = actionValueFrom(b && b.action);
    updateActionFieldUi(aType);
    $('m-ed-del').classList.toggle('hidden', isNew);
    renderEditorPickers();
    $('m-editor').classList.remove('hidden');
    $('m-ed-label').focus();
  }

  $('m-ed-type').onchange = () => updateActionFieldUi($('m-ed-type').value);
  $('m-ed-cancel').onclick = () => $('m-editor').classList.add('hidden');
  $('m-ed-del').onclick = async () => {
    const page = cfg && cfg.pages[pageIdx];
    if (!page || edIdx < 0) return;
    page.buttons[edIdx] = null;
    $('m-editor').classList.add('hidden');
    await saveHubPages();
    toast('Botão excluído (sincronizado)');
  };
  $('m-ed-save').onclick = async () => {
    const page = cfg && cfg.pages[pageIdx];
    if (!page || page.type !== 'buttons') return;
    const label = $('m-ed-label').value.trim() || 'Botão';
    const emoji = $('m-ed-emoji').value.trim();
    const prevIcon = edOriginal && edOriginal.icon;
    const icon = emoji
      ? { type: 'emoji', value: emoji }
      : (prevIcon && prevIcon.type === 'image' && edGlyph === 'grid')
        ? prevIcon
        : { type: 'glyph', value: edGlyph };

    const t = $('m-ed-type').value;
    const val = $('m-ed-val').value.trim();
    let action = edOriginal && edOriginal.action ? edOriginal.action : { type: 'none' };
    if (t === 'url') action = { type: 'url', url: val };
    else if (t === 'app') action = { type: 'app', path: val, args: (edOriginal && edOriginal.action && edOriginal.action.args) || '' };
    else if (t === 'hotkey') action = { type: 'hotkey', keys: val };
    else if (t === 'media') action = { type: 'media', key: val || 'playpause' };
    else if (t === 'text') action = { type: 'text', text: val, enter: !!(edOriginal && edOriginal.action && edOriginal.action.enter) };
    else if (t === 'command') action = { type: 'command', command: val };
    else if (t === 'none' && (!edOriginal || !edOriginal.action || ['url', 'app', 'hotkey', 'media', 'text', 'command', 'none'].includes(edOriginal.action.type))) action = { type: 'none' };

    const nextBtn = Object.assign({
      id: (edOriginal && edOriginal.id) || ('b' + Math.random().toString(36).slice(2, 9)),
      showLabel: true
    }, edOriginal || {}, { label, color: edColor, icon, action });

    if (!Array.isArray(page.buttons)) page.buttons = [];
    if (edIdx >= 0) {
      page.buttons[edIdx] = nextBtn;
    } else {
      const free = page.buttons.findIndex((x) => !x);
      if (free >= 0) page.buttons[free] = nextBtn;
      else page.buttons.push(nextBtn);
    }
    $('m-editor').classList.add('hidden');
    await saveHubPages();
    toast(edIdx >= 0 ? 'Botão atualizado' : 'Botão criado');
  };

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
    const idx = Number(tile.dataset.i);
    if (editMode) { openButtonEditor(idx); return; }
    const page = cfg.pages[pageIdx];
    const b = page && page.buttons && page.buttons[idx];
    if (!b) return;
    if (b.action && b.action.type === 'page') {
      const target = cfg.pages.findIndex((p) => p.id === b.action.page);
      if (target >= 0) {
        if (cfg.pages[target].hidden) backStack.push(pageIdx);
        pageIdx = target;
        pageSince = Date.now();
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
    if (editMode) return;
    tile.classList.add('down');
    down = { tile, id: e.pointerId, longFired: false, timer: 0 };
    const pg = cfg && cfg.pages[pageIdx];
    const b = pg && pg.buttons && pg.buttons[Number(tile.dataset.i)];
    if (b && b.action2 && b.action2.type !== 'none') {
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
  gridEl.addEventListener('click', (e) => {
    if (!editMode) return;
    const tile = e.target.closest('.tile');
    if (tile) openButtonEditor(Number(tile.dataset.i));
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

  function goHomeButtons() {
    if (!cfg || !cfg.pages.length) return;
    const vis = visibleIndices();
    const firstBtn = vis.find((i) => cfg.pages[i] && cfg.pages[i].type === 'buttons');
    const target = firstBtn != null ? firstBtn : (vis[0] || 0);
    backStack = [];
    pageIdx = target;
    pageSince = Date.now();
    render();
  }

  // ---- controles da barra ----
  backBtn.onclick = () => {
    const to = backStack.length ? backStack.pop() : (visibleIndices()[0] || 0);
    pageIdx = to;
    pageSince = Date.now();
    render();
  };
  homeBtn.onclick = () => goHomeButtons();
  editBtn.onclick = () => {
    editMode = !editMode;
    paintControls();
    render();
  };
  $('m-edit-done').onclick = () => {
    editMode = false;
    paintControls();
    render();
  };
  $('m-empty-add').onclick = () => {
    editMode = true;
    paintControls();
    render();
    openButtonEditor(-1);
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

  pagesEl.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > 0) { pagesEl.scrollLeft += e.deltaY; e.preventDefault(); }
  }, { passive: false });

  const ro = new ResizeObserver(() => updateResponsiveCols());
  ro.observe(gridEl);
  window.addEventListener('resize', updateResponsiveCols);

  // barra superior dinâmica e retrátil (área superior ampliada + sem recolher enquanto o mouse estiver sobre a barra)
  const barEl = $('m-bar');
  let barHideT = 0;
  let barHovered = false;
  let lastMouseY = 999;

  function showBar() {
    clearTimeout(barHideT);
    barHideT = 0;
    document.body.classList.add('bar-open');
  }
  function scheduleHideBar(delay) {
    if (editMode || barHovered) return;
    clearTimeout(barHideT);
    barHideT = setTimeout(() => {
      barHideT = 0;
      const stillOver = barHovered || (barEl && barEl.matches(':hover')) || lastMouseY <= 60;
      if (!editMode && !stillOver) document.body.classList.remove('bar-open');
    }, delay == null ? 850 : delay);
  }
  if (barEl) {
    const keepBar = () => { barHovered = true; showBar(); };
    barEl.addEventListener('mouseenter', keepBar);
    barEl.addEventListener('pointerenter', keepBar);
    barEl.addEventListener('mousemove', keepBar, { passive: true });
    barEl.addEventListener('mouseleave', (e) => {
      barHovered = false;
      lastMouseY = e.clientY;
      if (e.clientY > 60) scheduleHideBar(850);
    });
  }
  document.addEventListener('mousemove', (e) => {
    lastMouseY = e.clientY;
    if (e.clientY <= 38) {
      showBar();
    } else if (document.body.classList.contains('bar-open')) {
      if (barHovered || e.clientY <= 60) showBar();
      else if (!barHideT) scheduleHideBar(850);
    }
  }, { passive: true });
  document.addEventListener('mouseleave', () => {
    barHovered = false;
    lastMouseY = 999;
    scheduleHideBar(650);
  });
  window.addEventListener('blur', () => {
    barHovered = false;
    lastMouseY = 999;
    scheduleHideBar(650);
  });

  function applyConfig(c) {
    if (!c || !c.settings || !Array.isArray(c.pages)) return;
    const wasAuto = !!(cfg && cfg.settings && cfg.settings.autoRotate);
    const was = cfg && cfg.pages[pageIdx];
    if (was) {
      const j = c.pages.findIndex((p) => p.id === was.id);
      pageIdx = j >= 0 ? j : Math.max(0, Math.min(pageIdx, c.pages.length - 1));
    }
    cfg = c;
    if (!wasAuto && c.settings.autoRotate) pageSince = Date.now();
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

  // rotação automática contínua entre páginas visíveis (reutiliza settings.autoRotate e settings.rotateSec do Hub)
  setInterval(() => {
    if (!cfg || !cfg.settings || !cfg.settings.autoRotate || editMode) return;
    if (!$('m-confirm').classList.contains('hidden') || !$('m-pin-ov').classList.contains('hidden') || !$('m-editor').classList.contains('hidden')) return;
    const cur = cfg.pages[pageIdx];
    if (!cur || cur.hidden) return;
    const rotPages = visibleIndices().filter((i) => !(cfg.pages[i] && cfg.pages[i].hideInAuto));
    if (!rotPages.length) return;
    if (rotPages.length === 1 && rotPages[0] === pageIdx) return;
    const sec = Math.max(3, Number((cur.secs && cur.secs > 0 ? cur.secs : cfg.settings.rotateSec) || 15));
    if (Date.now() - pageSince < sec * 1000) return;
    const at = rotPages.indexOf(pageIdx);
    pageIdx = at >= 0 ? rotPages[(at + 1) % rotPages.length] : rotPages[0];
    pageSince = Date.now();
    render();
  }, 500);

  (async function init() {
    const c = await inv('mini:config');
    applyConfig(c);
    await loadData();
    if (cfg && cfg.pages[pageIdx] && cfg.pages[pageIdx].type !== 'buttons') render();
  })();
})();
