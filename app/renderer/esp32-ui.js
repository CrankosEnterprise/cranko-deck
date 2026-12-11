/* Cranko Deck - aba "Placa ESP32": editor das páginas da CYD 2.8", simulador fiel (320x240) e envio para a placa */
(function () {
  'use strict';
  const U = window.XDUI; const h = U.h; const inv = U.inv; const toast = U.toast; const X = window.XESP; const SPEC = X.SPEC;
  const $ = (id) => document.getElementById(id);

  const TYPES = {
    buttons: ['Botões', 'Atalhos, programas, sites e comandos', 'grid', '#0A84FF'],
    apps: ['Apps', 'Seus programas com o ícone de verdade', 'rocket', '#30D158'],
    clock: ['Relógio', 'Hora grande, data e clima', 'clock', '#22D3EE'],
    weather: ['Clima', 'Agora, próximas horas ou dias', 'cloud', '#5AC8FA'],
    hardware: ['Monitor de hardware', 'CPU, GPU, RAM, temperaturas e rede', 'cpu', '#30D158'],
    storage: ['Armazenamento', 'Atividade de cada disco: % de uso, leitura e escrita', 'drive', '#FFD60A'],
    media: ['Tocando agora', 'Capa, música e controles', 'music', '#1DB954'],
    discord: ['Discord', 'Mudo e surdo com um toque', 'chat', '#5865F2'],
    mixer: ['Mixer de volume', 'Volume de cada app com barras', 'sliders', '#FF9F0A'],
    net: ['Rede', 'Teste de velocidade: download, upload e ping', 'wifi', '#22D3EE']
  };
  const STATES = [['', 'Nenhum'], ['media.playing', 'Música tocando'], ['discord.mute', 'Discord: mudo'], ['discord.deaf', 'Discord: surdo'], ['obs.recording', 'OBS gravando'], ['obs.streaming', 'OBS ao vivo']];
  const STATUS_ITEMS = [['time', 'Hora'], ['date', 'Data'], ['page', 'Nome da página'], ['cpu', 'Uso da CPU'], ['ram', 'Uso da RAM'], ['weather', 'Clima'], ['link', 'Conexão'], ['none', 'Nada']];
  const HW = [['cpu', 'CPU'], ['gpu', 'GPU'], ['ram', 'RAM'], ['vram', 'VRAM'], ['cpuTemp', 'Temp. CPU'], ['gpuTemp', 'Temp. GPU'], ['netDown', 'Download'], ['netUp', 'Upload']];
  const GESTURES = [['up', 'Deslizar para cima'], ['down', 'Deslizar para baixo'], ['double', 'Toque duplo (no fundo)']];

  const E = { esp: null, page: 0, sel: -1, tab: 'page', mode: 'edit', zoom: 'fit', dev: null, L: null, assets: null, st: null, ports: [], timers: [], iconTab: 'glyph', navSeq: 0, coverKey: '', packSize: 0, auto: localStorage.getItem('esp.autoApply') === '1', offline: false, applying: false };
  const uid = (p) => p + Math.random().toString(36).slice(2, 9);
  const cur = () => E.esp.pages[E.page];
  const btn = () => { const p = cur(); return p && p.buttons && E.sel >= 0 ? p.buttons[E.sel] : null; };
  const sigOf = (o) => X.fnv1a(new TextEncoder().encode(JSON.stringify(o))).toString(16);

  // ---------- salvar / reconstruir ----------
  let saveT = 0; let buildT = 0; let autoT = 0;
  function save() {
    clearTimeout(saveT); saveT = setTimeout(flush, 300);
    clearTimeout(buildT); buildT = setTimeout(rebuild, 90);
    if (E.auto) { clearTimeout(autoT); autoT = setTimeout(() => { if (E.st && E.st.link.status === 'connected') apply(true); }, 1600); }
  }
  async function flush() { if (!saveT) return; clearTimeout(saveT); saveT = 0; await inv('esp:save', E.esp); }
  // grava e recarrega do disco (mudanças de estrutura: grade, páginas)
  async function saveReload() { clearTimeout(saveT); saveT = 0; E.esp = await inv('esp:save', E.esp); if (E.page >= E.esp.pages.length) E.page = 0; rebuild(); draw(); }

  let fontsP = null;
  function simFonts() {
    if (!fontsP) fontsP = X.assetgen.fonts().then((f) => { const p = X.buildPack(f, []); return { fonts: X.parsePack(p).fonts, bytes: p.length }; });
    return fontsP;
  }
  let building = 0;
  async function rebuild() {
    const n = ++building; if (!E.esp) return;
    const L = X.build(E.esp);
    const F = await simFonts(); const icons = new Map(); let bytes = F.bytes;
    for (const r of L.icons) { const ic = await X.assetgen.rasterIcon(r); icons.set(r.id, ic); bytes += 16 + ic.w * ic.h * 3; }
    if (n !== building) return;
    const images = (E.assets && E.assets.images) || new Map();
    E.L = L; E.assets = { fonts: F.fonts, icons, images }; E.packSize = bytes;
    if (E.dev) { E.dev.setConfig(L, E.assets, E.esp); if (E.dev.page !== E.page && L.pages[E.page]) E.dev.page = E.page; E.dev.dirty = true; }
    overlay(); sizeLabel();
  }
  function sizeLabel() { const el = $('esp-size'); if (el) { const kb = Math.round(E.packSize / 1024); el.textContent = 'Memória de ícones e fontes: ' + kb + ' KB de ' + (SPEC.PACK_MAX / 1024) + ' KB'; el.style.color = E.packSize > SPEC.PACK_MAX ? '#FF453A' : ''; } }

  // ---------- aplicar na placa ----------
  async function apply(silent) {
    if (E.applying) return; E.applying = true;
    try {
      await flush();
      const L = X.build(E.esp); const fonts = await X.assetgen.fonts(); const icons = [];
      for (const r of L.icons) icons.push(await X.assetgen.rasterIcon(r));
      const pack = X.buildPack(fonts, icons);
      if (pack.length > SPEC.PACK_MAX) { toast('Ícones demais: ' + Math.round(pack.length / 1024) + ' KB (máx. ' + SPEC.PACK_MAX / 1024 + ' KB). Use ícones menores ou menos páginas.', true); return; }
      const r = await inv('esp:apply', { layout: L, pack, sig: sigOf(E.esp) });
      if (!r.ok) toast(r.error || 'Não consegui aplicar', true);
      else if (!silent) toast(r.sent ? 'Aplicado na placa ✓' : 'Salvo. Vai para a placa assim que ela conectar.');
    } finally { E.applying = false; pollState(); }
  }

  // ---------- simulador ----------
  let actx = null;
  function clickSound() {
    if ((E.esp.board || {}).click === false) return;
    try { actx = actx || new AudioContext(); const o = actx.createOscillator(); const g = actx.createGain(); o.frequency.value = 2400; g.gain.value = 0.04 * ((E.esp.board.volume || 40) / 40); o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.012); } catch (_) { /* */ }
  }
  function mountDevice(canvas) {
    if (E.dev) E.dev.destroy();
    E.dev = new X.Device(canvas, {
      press: async (page, i, long) => {
        if (E.mode === 'edit') return;
        const r = await inv('esp:press', { page, i, long }); if (!r.ok && E.dev) E.dev.showToast(r.error || 'Falhou', true);
      },
      cmd: async (n, a) => { if (E.mode === 'edit') return; const r = await inv('esp:cmd', { n, a }); if (r && r.ok === false && r.error && E.dev) E.dev.showToast(r.error, true); },
      gesture: async (g) => { if (E.mode === 'edit') return; const r = await inv('esp:gesture', { g }); if (r && r.ok === false && r.error && E.dev) E.dev.showToast(r.error, true); },
      pageView: (id) => { const i = E.esp.pages.findIndex((p) => p.id === id); if (i >= 0 && i !== E.page) { E.page = i; E.sel = -1; drawTop(); drawInspector(); overlay(); } },
      click: clickSound
    });
    E.dev.setOffline(E.offline);
    if (E.L) E.dev.setConfig(E.L, E.assets, E.esp);
    E.dev.page = E.page;
  }
  async function pollVals() {
    try {
      const r = await inv('esp:vals'); if (!E.dev || !r) return;
      E.dev.setVals(r.vals);
      if (r.nav && r.nav.seq !== E.navSeq) { const first = E.navSeq === 0; E.navSeq = r.nav.seq; if (!first && E.mode === 'use') E.dev.gotoId(r.nav.id); }
      if (r.cover && r.cover !== E.coverKey && E.assets) {
        E.coverKey = r.cover; const c = await inv('esp:cover');
        if (c) { const bin = atob(c.b64); const px = new Uint16Array(c.w * c.h); for (let i = 0; i < px.length; i++) px[i] = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8); E.assets.images.set(c.key, { w: c.w, h: c.h, px }); E.dev.dirty = true; }
      }
    } catch (_) { /* */ }
  }
  async function pollState() {
    try { E.st = await inv('esp:state'); drawConn(); if (E.tab === 'conn') drawConnTab(true); } catch (_) { /* */ }
  }

  // camada de seleção por cima da tela (modo edição)
  function scale() { const cv = $('esp-cv'); return cv ? cv.clientWidth / SPEC.W : 1; }
  function overlay() {
    const ov = $('esp-ov'); if (!ov) return; ov.textContent = '';
    if (E.mode !== 'edit' || !E.dev || E.dev.saver || E.offline) return;
    const p = cur(); if (!p || E.dev.page !== E.page) return;
    const k = scale(); const boxes = X.slotBoxes(E.esp, p);
    boxes.forEach((b, i) => {
      const el = h('div', { class: 'slot' + (i === E.sel ? ' sel' : '') + (p.buttons[i] ? '' : ' empty'), style: { left: b.x * k + 'px', top: b.y * k + 'px', width: b.w * k + 'px', height: b.h * k + 'px' }, title: p.buttons[i] ? (p.buttons[i].label || 'Botão') : 'Criar botão' });
      el.addEventListener('click', () => selectSlot(i));
      el.draggable = !!p.buttons[i];
      el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/esp', String(i)); });
      el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop'); });
      el.addEventListener('dragleave', () => el.classList.remove('drop'));
      el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop'); onDrop(e, i); });
      ov.append(el);
    });
  }
  function newButton() { return { id: uid('b'), label: 'Novo', showLabel: true, color: E.L ? E.L.accent : '#0A84FF', icon: { type: 'glyph', value: 'star' }, action: { type: 'none' }, confirm: false, style: { tile: 'auto' } }; }
  function selectSlot(i) {
    const p = cur(); if (!p.buttons[i]) { p.buttons[i] = newButton(); save(); }
    E.sel = i; E.tab = 'page'; E.iconTab = p.buttons[i].icon.type; drawInspector(); overlay();
  }
  async function onDrop(e, to) {
    const p = cur();
    if (e.dataTransfer.files && e.dataTransfer.files.length) {
      const path = window.api.pathForFile(e.dataTransfer.files[0]); const info = path ? await inv('app:describe', path) : null;
      if (!info) return toast('Não consegui ler esse arquivo', true);
      let idx = to; if (p.buttons[idx]) idx = p.buttons.findIndex((b) => !b); if (idx < 0) return toast('A página está cheia', true);
      p.buttons[idx] = appButton(info); E.sel = idx; save(); drawInspector(); overlay(); return;
    }
    const from = Number(e.dataTransfer.getData('text/esp')); if (!Number.isInteger(from) || from === to) return;
    const t = p.buttons[from]; p.buttons[from] = p.buttons[to]; p.buttons[to] = t; E.sel = to; save(); drawInspector(); overlay();
  }
  function appButton(info) { return Object.assign(newButton(), { label: info.name.slice(0, 20), color: '#2C2F36', icon: info.icon ? { type: 'image', value: info.icon } : { type: 'glyph', value: 'rocket' }, action: { type: 'app', path: info.path, args: '' } }); }

  // ---------- telas ----------
  U.stopEsp = function () { E.timers.forEach(clearInterval); E.timers = []; if (E.dev) { E.dev.destroy(); E.dev = null; } window.removeEventListener('resize', fit); };
  U.renderEsp32 = async function (v) {
    v.textContent = '';
    try { await flush(); E.esp = await inv('esp:get'); } catch (e) { v.textContent = 'Erro: ' + e.message; return; }
    if (E.page >= E.esp.pages.length) { E.page = 0; E.sel = -1; }
    v.append(
      h('div', { class: 'esp-head' },
        h('div', { class: 'grow' }, h('h1', { class: 'h1', text: 'Placa ESP32' }), h('p', { class: 'sub', style: { margin: 0 }, text: 'CYD 2.8" (320×240). O simulador mostra exatamente os pixels da placa: no modo Usar, ele funciona como um deck de verdade.' })),
        h('div', { class: 'esp-conn', id: 'esp-conn' })),
      h('div', { class: 'esp-top', id: 'esp-top' }),
      h('div', { class: 'esp-main' },
        h('div', { class: 'esp-stage' },
          h('div', { class: 'esp-tools', id: 'esp-tools' }),
          h('div', { class: 'cyd', id: 'esp-cyd' }, h('span', { class: 'led', id: 'esp-led' }), h('div', { class: 'bezel' }, h('canvas', { id: 'esp-cv', width: SPEC.W, height: SPEC.H }), h('div', { class: 'ov', id: 'esp-ov' }))),
          h('div', { class: 'esp-hint', id: 'esp-hint' }), h('div', { class: 'esp-size', id: 'esp-size' })),
        h('aside', { class: 'inspector', id: 'esp-insp' })));
    mountDevice($('esp-cv'));
    draw(); fit(); window.addEventListener('resize', fit);
    await rebuild();
    E.timers.push(setInterval(pollVals, 1000), setInterval(pollState, 1200), setInterval(ledTick, 500));
    pollVals(); pollState();
  };
  function draw() { drawTop(); drawTools(); drawInspector(); drawConn(); }
  function fit() {
    const cv = $('esp-cv'); const stage = cv && cv.closest('.esp-stage'); if (!stage) return;
    const avail = stage.clientWidth - 70; let z = E.zoom === 'fit' ? Math.max(1, Math.min(3, Math.floor(avail / SPEC.W * 4) / 4)) : Number(E.zoom);
    cv.style.width = SPEC.W * z + 'px'; cv.style.height = SPEC.H * z + 'px';
    const ov = $('esp-ov'); if (ov) { ov.style.width = cv.style.width; ov.style.height = cv.style.height; }
    overlay();
  }
  function ledTick() {
    const led = $('esp-led'); if (!led || !E.st) return; const s = E.st.link.status;
    led.className = 'led' + (s === 'connected' ? ' on' : (s === 'connecting' ? ' blue' : ''));
  }

  function drawTop() {
    const top = $('esp-top'); if (!top) return; top.textContent = '';
    E.esp.pages.forEach((p, i) => top.append(h('button', { class: 'pchip' + (i === E.page ? ' on' : '') + (p.hidden ? ' hid' : ''), title: TYPES[p.type][0] + (p.hidden ? ' · pasta (fora do deslize)' : ''), onclick: () => goPage(i) }, h('span', { html: XD.glyphSvg(TYPES[p.type][2]) }), p.name)));
    top.append(h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm', text: '+ Página', onclick: addPage }),
      h('button', { class: 'btn sm', text: '+ Do celular', title: 'Copiar uma página do painel do celular', onclick: importPhone }),
      h('button', { class: 'btn sm', text: '◀', title: 'Mover para a esquerda', onclick: () => movePage(-1) }), h('button', { class: 'btn sm', text: '▶', title: 'Mover para a direita', onclick: () => movePage(1) }),
      h('button', { class: 'btn sm', text: 'Duplicar', onclick: dupPage }),
      h('button', { class: 'btn sm danger', text: 'Excluir', onclick: delPage }));
  }
  function goPage(i) { E.page = i; E.sel = -1; if (E.dev) { E.dev.saver = false; E.dev.go(i, i > E.dev.page ? 1 : -1); } drawTop(); drawInspector(); setTimeout(overlay, 260); }

  function drawTools() {
    const t = $('esp-tools'); if (!t) return; t.textContent = '';
    t.append(
      h('div', { class: 'seg' }, [['edit', 'Editar'], ['use', 'Usar (deck virtual)']].map(([id, l]) => h('button', { class: E.mode === id ? 'on' : '', text: l, onclick: () => { E.mode = id; drawTools(); overlay(); } }))),
      h('div', { class: 'seg' }, [['fit', 'Ajustar'], ['1', '1×'], ['2', '2×']].map(([id, l]) => h('button', { class: String(E.zoom) === id ? 'on' : '', text: l, onclick: () => { E.zoom = id; drawTools(); fit(); } }))),
      h('button', { class: 'btn sm' + (E.offline ? ' primary' : ''), text: E.offline ? 'Sem PC ✓' : 'Simular sem PC', title: 'Como a placa fica quando o PC está desligado', onclick: () => { E.offline = !E.offline; E.dev.setOffline(E.offline); drawTools(); overlay(); } }),
      h('button', { class: 'btn sm', text: 'Descanso', title: 'Mostra a tela de descanso (toque para sair)', onclick: () => { E.dev.startSaverNow(); overlay(); } }));
    const hint = $('esp-hint');
    if (hint) hint.textContent = E.mode === 'edit' ? 'Clique num botão para editar · arraste para trocar de lugar · solte um programa (.exe) num espaço vazio.' : 'Toque = ação no PC · segure = toque longo · arraste para o lado = trocar página · para cima/baixo e toque duplo = gestos.';
  }

  function drawConn() {
    const box = $('esp-conn'); if (!box || !E.st) return; box.textContent = '';
    const L = E.st.link; const ap = L.applied; const pending = !ap || ap.sig !== sigOf(E.esp);
    const map = { off: ['bad', 'Placa desligada', 'Ative em Conexão'], searching: ['pulse', 'Procurando a placa', 'Conecte a CYD no cabo USB'], waiting: ['pulse', 'Aguardando a placa', 'Pelo cabo USB ou pelo Wi‑Fi'], connecting: ['pulse', 'Conectando…', L.port || ''], nofw: ['warn', 'Placa sem o firmware', (L.noFwPorts || []).join(', ') + ': grave o firmware em Conexão'], connected: ['ok', 'Placa conectada', (L.via === 'wifi' ? 'Wi‑Fi ' : 'Cabo USB ') + (L.port || '') + (L.board && L.board.fw ? ' · firmware v' + L.board.fw : '')] };
    const [tone, title, sub] = map[L.status] || map.searching;
    box.append(h('span', { class: 'dot ' + tone }), h('div', { class: 'what' }, h('b', { text: title }), h('small', { text: sub })));
    if (L.progress) box.append(h('div', {}, h('small', { text: L.progress.what }), h('div', { class: 'esp-prog' }, h('i', { style: { width: Math.round(L.progress.done * 100 / Math.max(1, L.progress.total)) + '%' } }))));
    if (pending) box.append(h('span', { class: 'pend', text: 'Alterações não aplicadas' }));
    box.append(h('button', { class: 'btn primary', text: E.applying ? 'Aplicando…' : 'Aplicar na placa', disabled: E.applying, onclick: () => apply(false) }));
  }

  // ---------- inspetor ----------
  function drawInspector() {
    const box = $('esp-insp'); if (!box) return; box.textContent = '';
    U.S.actx = { pages: E.esp.pages, cur: E.page, save, rerender: drawInspector, touch: save };
    const tabs = [['page', btn() ? 'Botão' : 'Página'], ['look', 'Visual'], ['board', 'Placa'], ['more', 'Gestos e perfis'], ['conn', 'Conexão']];
    box.append(h('div', { class: 'esp-tabs' }, tabs.map(([id, l]) => h('button', { class: E.tab === id ? 'on' : '', text: l, onclick: () => { E.tab = id; drawInspector(); } }))));
    const body = h('div', { id: 'esp-tab' }); box.append(body);
    ({ page: () => (btn() ? buttonTab(body) : pageTab(body)), look: () => lookTab(body), board: () => boardTab(body), more: () => moreTab(body), conn: () => drawConnTab(false) })[E.tab]();
  }
  const F = (label, ...kids) => U.field(label, ...kids);
  function row(label, desc, ctl) { return h('div', { class: 'esp-row' }, h('span', {}, label, desc && h('span', { class: 'd', text: desc })), ctl); }
  function sel(list, value, onPick) { const s = h('select', {}, list.map(([id, l]) => h('option', { value: id, text: l, selected: String(value) === String(id) }))); s.addEventListener('change', () => onPick(s.value)); return s; }
  function seg(list, value, onPick) { return h('div', { class: 'seg' }, list.map(([id, l]) => h('button', { class: String(value) === String(id) ? 'on' : '', text: l, onclick: () => onPick(id) }))); }
  function num(value, min, max, onSet, step) { const i = h('input', { type: 'number', min, max, step: step || 1, value }); i.addEventListener('change', () => { const n = Math.max(min, Math.min(max, Math.round(Number(i.value)))); if (Number.isFinite(n)) { i.value = n; onSet(n); } }); return i; }
  function range(value, min, max, onSet) { const i = h('input', { type: 'range', min, max, value }); i.addEventListener('input', () => onSet(Number(i.value))); return i; }
  function color(value, onSet, allowEmpty) {
    const wrap = h('div', { class: 'inline', style: { display: 'flex', gap: '6px', alignItems: 'center' } });
    const c = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#0A84FF', style: { width: '34px', height: '26px', padding: 0, border: 0, background: 'none' } });
    c.addEventListener('input', () => onSet(c.value.toUpperCase()));
    wrap.append(c); if (allowEmpty) wrap.append(h('button', { class: 'btn sm', text: value ? 'Padrão' : 'Padrão ✓', onclick: () => { onSet(''); drawInspector(); } }));
    return wrap;
  }

  // página selecionada
  function pageTab(body) {
    const p = cur(); const o = p.opts || (p.opts = {});
    const name = h('input', { type: 'text', value: p.name, maxlength: 24 }); name.addEventListener('input', () => { p.name = name.value; save(); drawTopSoon(); });
    body.append(F('Nome da página', name), h('div', { class: 'mini', style: { marginTop: '-8px', marginBottom: '10px' }, text: TYPES[p.type][0] + ' · ' + TYPES[p.type][1] }));
    body.append(row('Pasta', 'Fica fora do deslize; abra por um botão "Ir para página"', U.sw(!!p.hidden, (v) => { p.hidden = v; save(); drawTop(); })));
    body.append(row('Fundo próprio', null, color(p.bg, (c) => { p.bg = c; save(); }, true)));
    const set = (k, v, reload) => { o[k] = v; if (reload) saveReload(); else save(); };
    switch (p.type) {
      case 'buttons':
        body.append(h('div', { class: 'esp-sec', text: 'Grade desta página' }),
          row('Colunas', '0 = usa a grade geral', num(o.cols || 0, 0, 5, (n) => set('cols', n, true))),
          row('Linhas', '0 = usa a grade geral', num(o.rows || 0, 0, 4, (n) => set('rows', n, true))),
          h('div', { class: 'esp-note', text: 'Clique num botão da tela para editar. Botões que abrem outra página trocam na hora, sem passar pelo PC.' }));
        break;
      case 'apps':
        body.append(h('div', { class: 'esp-sec', text: 'Programas' }),
          row('Colunas', null, num(o.cols || 4, 1, 5, (n) => set('cols', n, true))), row('Linhas', null, num(o.rows || 2, 1, 4, (n) => set('rows', n, true))),
          h('button', { class: 'btn', style: { width: '100%' }, text: '+ Adicionar programa…', onclick: async () => { const r = await inv('pick:app'); if (!r) return; const i = p.buttons.findIndex((b) => !b); if (i < 0) return toast('A página está cheia', true); p.buttons[i] = appButton(r); save(); toast(r.name + ' adicionado'); drawInspector(); } }),
          h('div', { class: 'mini', text: 'O ícone real do programa vai para a memória da placa. Também dá para arrastar um .exe ou atalho para um espaço vazio.' }));
        break;
      case 'clock':
        body.append(h('div', { class: 'esp-sec', text: 'Relógio' }),
          F('Modelo', seg([['big', 'Grande'], ['minimal', 'Minimal'], ['weather', 'Com clima']], o.template || 'big', (v) => { set('template', v); drawInspector(); })),
          row('24 horas', null, U.sw(o.h24 !== false, (v) => set('h24', v))), row('Segundos', null, U.sw(!!o.seconds, (v) => set('seconds', v))),
          row('Data', null, U.sw(o.date !== false, (v) => set('date', v))), row('Cor da hora', null, color(o.color, (c) => set('color', c), true)));
        break;
      case 'weather':
        body.append(h('div', { class: 'esp-sec', text: 'Clima' }), F('Faixa de baixo', seg([['hourly', 'Próximas horas'], ['daily', 'Próximos dias']], o.mode || 'hourly', (v) => { set('mode', v); drawInspector(); })),
          h('div', { class: 'mini', text: 'A cidade é a mesma do painel do celular (Botões › página de clima).' }));
        break;
      case 'hardware': {
        const m = o.metrics || (o.metrics = ['cpu', 'gpu', 'ram', 'cpuTemp']);
        body.append(h('div', { class: 'esp-sec', text: 'Monitor de hardware' }), F('Modelo', seg([['bars', 'Barras'], ['graphs', 'Gráficos'], ['big', 'Números']], o.template || 'bars', (v) => { set('template', v); drawInspector(); })),
          F('Medidas (' + (o.template === 'graphs' ? 'até 4' : o.template === 'big' ? 'até 3' : 'até 6') + ')', h('div', { class: 'swatches' }, HW.map(([id, l]) => h('button', { class: 'btn sm' + (m.includes(id) ? ' primary' : ''), text: l, onclick: () => { const k = m.indexOf(id); if (k >= 0) { if (m.length > 1) m.splice(k, 1); } else if (m.length < 6) m.push(id); save(); drawInspector(); } })))),
          row('Uma cor só (destaque)', null, U.sw(!!o.mono, (v) => set('mono', v))));
        break;
      }
      case 'storage': {
        const max = (o.template || 'bars') === 'bars' ? 6 : 4;
        const list = h('div', { class: 'esp-list' }, h('div', { class: 'mini', text: 'Procurando os discos do PC…' }));
        body.append(h('div', { class: 'esp-sec', text: 'Armazenamento' }),
          F('Modelo', seg([['bars', 'Barras'], ['graphs', 'Gráficos'], ['big', 'Números']], o.template || 'bars', (v) => { set('template', v); if (v !== 'bars' && o.drives && o.drives.length > 4) o.drives = o.drives.slice(0, 4); drawInspector(); })),
          F('Unidades (até ' + max + ', na ordem em que aparecem)', list),
          row('Uma cor só (destaque)', null, U.sw(!!o.mono, (v) => set('mono', v))),
          h('div', { class: 'mini', text: 'Igual ao Gerenciador de Tarefas: a % é o tempo em que o disco está ocupado lendo ou gravando (fica vermelho acima de 90%), e embaixo vem a velocidade de leitura (L) e de escrita (E). Unidades no mesmo disco físico mostram a mesma atividade. Pendrives e HDs externos aparecem quando estão ligados.' }));
        inv('esp:disks').then((ds) => {
          ds = ds || []; const d = o.drives || (o.drives = []);
          if (!d.length && ds.length) { ds.slice(0, max).forEach((x) => d.push(x.letter)); save(); }
          const known = ds.map((x) => x.letter); const all = known.concat(d.filter((L) => !known.includes(L)));
          list.textContent = '';
          if (!all.length) { list.append(h('div', { class: 'mini', text: 'Nenhum disco encontrado.' })); return; }
          all.forEach((L) => {
            const x = ds.find((k) => k.letter === L); const on = d.includes(L);
            const info = x ? X.driveKind(x) + ' · ' + X.size(x.total) : 'desconectada';
            list.append(h('div', { class: 'it' },
              h('button', { class: 'btn sm' + (on ? ' primary' : ''), style: { minWidth: '150px', textAlign: 'left' }, text: (on ? (d.indexOf(L) + 1) + '. ' : '') + L + ':' + (x && x.label ? ' ' + x.label : ''), onclick: () => {
                const k = d.indexOf(L); if (k >= 0) { if (d.length > 1) d.splice(k, 1); } else if (d.length < max) d.push(L); else return toast('Cabem até ' + max + ' unidades neste modelo', true);
                save(); drawInspector();
              } }),
              h('span', { class: 'mini', style: { flex: '1' }, text: info })));
          });
        }).catch((e) => { list.textContent = 'Não deu para listar os discos: ' + ((e && e.message) || e); });
        break;
      }
      case 'mixer':
        body.append(h('div', { class: 'esp-sec', text: 'Mixer de volume' }), row('Colunas', 'A 1ª é o volume geral', num(o.count || 5, 2, 6, (n) => set('count', n))),
          F('Apps fixos (nome do .exe, um por linha)', (() => { const ta = h('textarea', { value: (o.apps || []).join('\n'), placeholder: 'spotify\ndiscord\nchrome' }); ta.addEventListener('input', () => { o.apps = ta.value.split(/\s*\n\s*/).map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 6); save(); }); return ta; })()),
          h('div', { class: 'mini', text: 'Os outros aparecem conforme tocam som. Arraste a barra para mudar o volume; toque no ícone para mutar.' }),
          E.st && E.st.mixerError ? h('div', { class: 'esp-note warn', text: 'O mixer não conseguiu falar com o áudio do Windows: ' + E.st.mixerError }) : null);
        break;
      case 'net': {
        const run = h('button', { class: 'btn sm primary', text: 'Testar agora', onclick: async () => {
          run.disabled = true; run.textContent = 'Testando… (uns 20 s)';
          const r = await inv('esp:cmd', { n: 'net:test' }); run.disabled = false; run.textContent = 'Testar agora';
          if (r && r.ok && r.result) { const f = (v) => X.speedN(v, o.unit !== 'bytes').join(' '); toast('Download ' + f(r.result.down) + ' · Upload ' + f(r.result.up) + ' · Ping ' + r.result.ping + ' ms'); } else if (r && r.error) toast(r.error, true);
        } });
        body.append(h('div', { class: 'esp-sec', text: 'Teste de velocidade' }),
          F('Unidade', seg([['bits', 'Mb/s (megabits)'], ['bytes', 'MB/s (megabytes)']], o.unit || 'bits', (v) => { set('unit', v); drawInspector(); })),
          F('Testar sozinho', seg([[0, 'Só ao tocar'], [30, '30 min'], [60, '1 h'], [180, '3 h']], o.auto || 0, (v) => { set('auto', v); drawInspector(); })),
          run,
          h('div', { class: 'mini', text: 'Igual ao fast.com/Speedtest: baixa e envia dados de teste por uns 10 s cada (servidores da Cloudflare) e mostra o máximo que sua internet entrega. Na placa, toque em "Testar velocidade"; tocar de novo cancela. Cada teste gasta algumas centenas de MB da internet, por isso o automático vem desligado e só roda com a placa conectada. A Cloudflare limita muitos testes seguidos: se aparecer "Servidor limitou", espere até o horário indicado.' }));
        break;
      }
      case 'media': body.append(h('div', { class: 'esp-note', text: 'Mostra o que toca no Windows (YouTube, Spotify, players). A capa vai pela conexão em tempo real.' })); break;
      case 'discord': body.append(h('div', { class: 'esp-note', text: 'Usa a mesma conexão do Discord configurada em Ajustes › Discord.' })); break;
      default:
    }
  }
  let topT = 0; function drawTopSoon() { clearTimeout(topT); topT = setTimeout(drawTop, 400); }

  // botão selecionado
  function buttonTab(body) {
    const p = cur(); const b = btn(); b.style = b.style || { tile: 'auto' };
    body.append(h('div', { class: 'inline', style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' } },
      h('b', { style: { flex: 1 }, text: 'Botão ' + (E.sel + 1) }),
      h('button', { class: 'btn sm', text: 'Página', title: 'Voltar às opções da página', onclick: () => { E.sel = -1; drawInspector(); overlay(); } }),
      h('button', { class: 'btn sm danger', text: 'Remover', onclick: () => { p.buttons[E.sel] = null; E.sel = -1; save(); drawInspector(); overlay(); } })));
    const name = h('input', { type: 'text', value: b.label, maxlength: 40, placeholder: 'Nome do botão' }); name.addEventListener('input', () => { b.label = name.value; save(); });
    body.append(F('Nome', h('div', { class: 'inline' }, name, U.sw(b.showLabel !== false, (v) => { b.showLabel = v; save(); }))));
    // ícone
    const tabs = seg([['glyph', 'Símbolos'], ['emoji', 'Emoji'], ['image', 'Imagem']], E.iconTab, (id) => { E.iconTab = id; drawInspector(); });
    const ib = h('div', { style: { marginTop: '8px' } });
    if (E.iconTab === 'glyph') ib.append(h('div', { class: 'glyph-grid' }, XD.GLYPH_LIST.map((g) => h('button', { class: 'gchip' + (b.icon.type === 'glyph' && b.icon.value === g ? ' on' : ''), title: XD.GLYPHS[g].l, html: XD.glyphSvg(g), onclick: () => { b.icon = { type: 'glyph', value: g }; save(); drawInspector(); } }))));
    else if (E.iconTab === 'emoji') { const em = h('input', { type: 'text', value: b.icon.type === 'emoji' ? b.icon.value : '', placeholder: 'Digite ou cole um emoji', maxlength: 8 }); em.addEventListener('input', () => { if (em.value) { b.icon = { type: 'emoji', value: em.value }; save(); } }); ib.append(em, h('div', { class: 'emoji-grid' }, U.EMOJIS.map((e) => h('button', { text: e, onclick: () => { b.icon = { type: 'emoji', value: e }; em.value = e; save(); } })))); }
    else {
      const bar = h('div', { class: 'inline', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } }, b.icon.type === 'image' ? h('img', { class: 'imgprev', src: b.icon.value }) : null,
        h('button', { class: 'btn sm', text: 'Escolher imagem…', onclick: async () => { const d = await U.pickImage(); if (d) { b.icon = { type: 'image', value: d }; save(); drawInspector(); } } }));
      if (b.action.type === 'app' && b.action.path) bar.append(h('button', { class: 'btn sm', text: 'Ícone do programa', onclick: async () => { const r = await inv('app:describe', b.action.path); if (r && r.icon) { b.icon = { type: 'image', value: r.icon }; save(); drawInspector(); } else toast('Não consegui extrair o ícone', true); } }));
      if (b.action.type === 'url' && b.action.url) bar.append(h('button', { class: 'btn sm', text: 'Ícone do site', onclick: async () => { const d = await inv('icon:favicon', b.action.url); if (d) { b.icon = { type: 'image', value: d }; save(); drawInspector(); } else toast('Site sem ícone (ou sem internet)', true); } }));
      ib.append(bar);
    }
    body.append(F('Ícone', tabs, ib));
    body.append(F('Cor do botão', U.swatches(b.color, (c) => { b.color = c; save(); drawInspector(); })));
    // visual do botão
    body.append(h('div', { class: 'esp-sec', text: 'Visual deste botão' }),
      row('Estilo', null, sel([['auto', 'Do tema'], ['solid', 'Sólido'], ['gradient', 'Degradê'], ['outline', 'Contorno']], b.style.tile || 'auto', (v) => { b.style.tile = v; save(); })),
      row('Tamanho do ícone', null, sel([['', 'Do tema'], ['sm', 'Pequeno'], ['md', 'Médio'], ['lg', 'Grande']], b.style.iconSize || '', (v) => { b.style.iconSize = v; save(); })),
      row('Tamanho do nome', null, sel([['', 'Do tema'], ['sm', 'Pequeno'], ['md', 'Médio'], ['lg', 'Grande']], b.style.labelSize || '', (v) => { b.style.labelSize = v; save(); })),
      row('Cor do texto', null, color(b.style.textColor, (c) => { b.style.textColor = c; save(); }, true)),
      row('Cor do símbolo', null, color(b.style.iconColor, (c) => { b.style.iconColor = c; save(); }, true)));
    // ação
    body.append(h('div', { class: 'esp-sec', text: 'Ação' }));
    const s = sel(U.ACTIONS, b.action.type, (t) => { U.initAction(b.action, t); save(); drawInspector(); });
    body.append(F('Ao tocar', s)); U.actionFields(b).forEach((f) => body.append(f));
    if (b.action.type !== 'none' && b.action.type !== 'page') {
      body.append(row('Pedir confirmação na tela', 'Bom para desligar/reiniciar', U.sw(!!b.confirm, (v) => { b.confirm = v; save(); })));
      body.append(row('Alternar (liga/desliga)', 'Muda de cor a cada toque', U.sw(!!b.toggle, (v) => { b.toggle = v; save(); drawInspector(); })));
    }
    if (b.action.type !== 'none') {
      b.action2 = b.action2 || { type: 'none' };
      body.append(F('Ao segurar (toque longo)', sel([['none', 'Nenhuma']].concat(U.SIMPLE.filter(([id]) => id !== 'none')), b.action2.type, (t) => { U.initAction(b.action2, t); save(); drawInspector(); })));
      if (b.action2.type !== 'none') U.actionFields(b, b.action2).forEach((f) => body.append(f));
    }
    // estado vindo do PC
    body.append(h('div', { class: 'esp-sec', text: 'Botão com estado' }),
      F('Muda conforme o PC', sel(STATES, b.stateFrom || '', (v) => { b.stateFrom = v; save(); drawInspector(); })));
    if (b.stateFrom || b.toggle) {
      const l2 = h('input', { type: 'text', value: b.label2 || '', placeholder: 'Nome quando ativo (ex.: Mutado)' }); l2.addEventListener('input', () => { b.label2 = l2.value; save(); });
      body.append(F('Quando ativo', l2, U.swatches(b.color2 || '#30D158', (c) => { b.color2 = c; save(); drawInspector(); })),
        F('Símbolo quando ativo', sel([['', 'O mesmo']].concat(XD.GLYPH_LIST.map((g) => [g, XD.GLYPHS[g].l])), b.icon2 || '', (v) => { b.icon2 = v; save(); })));
    }
    if (b.action.type !== 'none' && b.action.type !== 'page') body.append(h('button', { class: 'btn', style: { width: '100%', marginTop: '6px' }, text: 'Testar agora no PC', onclick: async () => { const r = await inv('action:test', b.action); toast(r.ok ? 'Executado ✓' : r.error, !r.ok); } }));
    if (b.protect) body.append(h('div', { class: 'esp-note warn', text: 'Este botão pede PIN no celular. Na placa ele não funciona (não há teclado).' }));
  }

  // visual geral
  function lookTab(body) {
    const e = E.esp; const st = e.style; const ss = e.status;
    body.append(h('div', { class: 'esp-sec', text: 'Tema' }), h('div', { class: 'esp-themes' }, Object.keys(SPEC.THEMES).map((k) => {
      const t = SPEC.THEMES[k];
      return h('button', { class: 'esp-theme' + (e.theme === k ? ' on' : ''), onclick: () => { e.theme = k; save(); drawInspector(); } },
        h('div', { class: 'pv', style: { background: t.bg } }, [t.accent, t.ok, t.warn].map((c) => h('i', { style: { background: t.tile === 'outline' ? 'transparent' : c, boxShadow: t.tile === 'outline' ? 'inset 0 0 0 1.5px ' + c : 'none' } }))), t.name);
    })));
    body.append(h('div', { class: 'esp-sec', text: 'Ajustes finos' }),
      row('Cor de destaque', null, color(st.accent, (c) => { st.accent = c; save(); }, true)),
      row('Fundo', null, color(st.bg, (c) => { st.bg = c; st.bg2 = c; save(); }, true)),
      row('Texto', null, color(st.text, (c) => { st.text = c; save(); }, true)),
      row('Estilo dos botões', null, sel([['auto', 'Do tema'], ['solid', 'Sólido'], ['gradient', 'Degradê'], ['outline', 'Contorno']], st.tile, (v) => { st.tile = v; save(); })),
      row('Cantos', st.radius < 0 ? 'Do tema' : st.radius + ' px', range(st.radius < 0 ? SPEC.THEMES[e.theme].radius : st.radius, 0, 24, (n) => { st.radius = n; save(); })),
      h('div', { style: { textAlign: 'right', marginTop: '-4px', marginBottom: '6px' } }, h('button', { class: 'btn sm', text: 'Cantos do tema', onclick: () => { st.radius = -1; save(); drawInspector(); } })),
      row('Tamanho dos ícones', null, seg([['sm', 'P'], ['md', 'M'], ['lg', 'G']], st.iconSize, (v) => { st.iconSize = v; save(); drawInspector(); })),
      row('Tamanho dos nomes', null, seg([['sm', 'P'], ['md', 'M'], ['lg', 'G']], st.labelSize, (v) => { st.labelSize = v; save(); drawInspector(); })),
      row('Mostrar nomes', null, U.sw(st.labels !== false, (v) => { st.labels = v; save(); })),
      row('Pontinhos das páginas', null, U.sw(st.dots !== false, (v) => { st.dots = v; save(); overlaySoon(); })));
    body.append(h('div', { class: 'esp-sec', text: 'Grade geral' }),
      row('Colunas', null, num(e.grid.cols, 1, 5, (n) => { e.grid.cols = n; saveReload(); })),
      row('Linhas', null, num(e.grid.rows, 1, 4, (n) => { e.grid.rows = n; saveReload(); })));
    body.append(h('div', { class: 'esp-sec', text: 'Barra de status (topo)' }),
      row('Mostrar', null, U.sw(ss.on !== false, (v) => { ss.on = v; save(); overlaySoon(); })),
      row('Esquerda', null, sel(STATUS_ITEMS, ss.left, (v) => { ss.left = v; save(); })),
      row('Centro', null, sel(STATUS_ITEMS, ss.center, (v) => { ss.center = v; save(); })),
      row('Direita', null, sel(STATUS_ITEMS, ss.right, (v) => { ss.right = v; save(); })));
    body.append(h('div', { class: 'esp-sec', text: 'Troca de página' }), F('Transição', seg([['slide', 'Deslizar'], ['fade', 'Esmaecer'], ['none', 'Nenhuma']], e.transition, (v) => { e.transition = v; save(); drawInspector(); })));
  }
  let ovT = 0; function overlaySoon() { clearTimeout(ovT); ovT = setTimeout(overlay, 200); }

  // ajustes da placa
  function boardTab(body) {
    const b = E.esp.board; const n = b.night; const sv = E.esp.saver;
    body.append(h('div', { class: 'esp-sec', text: 'Tela' }),
      row('Brilho', b.brightness + '%', range(b.brightness, 5, 100, (v) => { b.brightness = v; save(); })),
      row('Brilho automático', 'Usa o sensor de luz (LDR) da placa', U.sw(b.ldr, (v) => { b.ldr = v; save(); })),
      row('Girar 180°', 'Se a placa ficar de ponta-cabeça no suporte', U.sw(!!b.rotate, (v) => { b.rotate = v; save(); })));
    body.append(h('div', { class: 'esp-sec', text: 'Modo noturno' }),
      row('Escurecer à noite', null, U.sw(n.on, (v) => { n.on = v; save(); drawInspector(); })));
    if (n.on) body.append(row('Das', null, num(n.from, 0, 23, (v) => { n.from = v; save(); })), row('Até', null, num(n.to, 0, 23, (v) => { n.to = v; save(); })), row('Brilho à noite', n.level + '%', range(n.level, 1, 100, (v) => { n.level = v; save(); })));
    body.append(h('div', { class: 'esp-sec', text: 'Tela de descanso' }),
      row('Ligar', null, U.sw(sv.on, (v) => { sv.on = v; save(); drawInspector(); })));
    if (sv.on) body.append(row('Depois de (min)', null, num(sv.after, 1, 240, (v) => { sv.after = v; save(); })), F('Modo', seg([['clock', 'Relógio flutuante'], ['dim', 'Escuro'], ['off', 'Tela apagada']], sv.mode, (v) => { sv.mode = v; save(); drawInspector(); })));
    body.append(h('div', { class: 'esp-sec', text: 'Extras da placa' }),
      row('LED RGB de status', 'Verde = conectada, azul = Wi‑Fi, vermelho = sem PC', U.sw(b.led, (v) => { b.led = v; save(); })),
      row('Clique ao tocar', 'Pelo alto-falante da placa', U.sw(b.click, (v) => { b.click = v; save(); drawInspector(); })));
    if (b.click) body.append(row('Volume do clique', b.volume + '%', range(b.volume, 0, 100, (v) => { b.volume = v; save(); })));
    body.append(h('div', { class: 'esp-sec', text: 'Sem o PC' }),
      row('Modo offline', 'PC desligado: relógio (internet) e clima direto pelo Wi‑Fi da placa', U.sw(E.esp.offline.on, (v) => { E.esp.offline.on = v; save(); })));
  }

  // gestos e perfis por app
  function moreTab(body) {
    const e = E.esp;
    body.append(h('div', { class: 'esp-sec', text: 'Gestos na tela' }), h('div', { class: 'mini', style: { marginTop: '-4px', marginBottom: '8px' }, text: 'Deslizar para o lado sempre troca de página.' }));
    GESTURES.forEach(([g, label]) => {
      const a = e.gestures[g] || (e.gestures[g] = { type: 'none' });
      body.append(F(label, sel(U.ACTIONS, a.type, (t) => { U.initAction(a, t); save(); drawInspector(); })));
      U.actionFields({ label: '', action: a }, a).forEach((f) => body.append(f));
    });
    body.append(h('div', { class: 'esp-sec', text: 'Perfil por app em foco' }), h('div', { class: 'mini', style: { marginTop: '-4px', marginBottom: '8px' }, text: 'Abriu o programa no PC, a placa vai sozinha para a página escolhida.' }));
    const list = h('div', { class: 'esp-list' });
    e.profiles.forEach((pr, i) => {
      const exe = h('input', { type: 'text', value: pr.exe, placeholder: 'photoshop.exe' }); exe.addEventListener('input', () => { pr.exe = exe.value.trim().toLowerCase(); save(); });
      list.append(h('div', { class: 'it' }, exe, sel(e.pages.map((p) => [p.id, p.name]), pr.page, (v) => { pr.page = v; save(); }), h('button', { class: 'btn sm danger', text: '✕', onclick: () => { e.profiles.splice(i, 1); save(); drawInspector(); } })));
    });
    body.append(list, h('div', { class: 'inline', style: { display: 'flex', gap: '6px' } },
      h('button', { class: 'btn sm', text: '+ Escolher programa…', onclick: async () => { const r = await inv('pick:app'); if (!r) return; const exe = String(r.target || r.path).split(/[\\/]/).pop().toLowerCase(); e.profiles.push({ exe, page: cur().id }); save(); drawInspector(); } }),
      h('button', { class: 'btn sm', text: '+ Digitar', onclick: () => { e.profiles.push({ exe: '', page: cur().id }); drawInspector(); } })),
      row('Voltar ao sair do app', null, U.sw(e.profileBack, (v) => { e.profileBack = v; save(); })));
  }

  // conexão, firmware e Wi-Fi
  let ssidDraft = null; let passDraft = '';
  async function drawConnTab(refresh) {
    const body = $('esp-tab'); if (!body || E.tab !== 'conn') return;
    if (refresh && body.contains(document.activeElement)) return;     // não atrapalha quem está digitando
    if (!refresh) { try { E.ports = await inv('esp:ports'); } catch (_) { E.ports = []; } }
    body.textContent = '';
    const e = E.esp; const st = E.st || { link: { logs: [] }, flasher: { state: {} } }; const L = st.link; const fl = st.flasher;
    body.append(row('Usar a placa', null, U.sw(e.enabled, (v) => { e.enabled = v; save(); })),
      row('Conexão', null, sel([['auto', 'Cabo e Wi‑Fi'], ['serial', 'Só cabo USB'], ['wifi', 'Só Wi‑Fi']], e.transport, (v) => { e.transport = v; save(); })),
      row('Porta', null, sel([['', 'Automática']].concat(E.ports.map((p) => [p.path, p.path + (p.esp ? ' · ESP32' : '') + (p.manufacturer ? ' (' + p.manufacturer + ')' : '')])), e.port, (v) => { e.port = v; save(); })));
    if (!E.ports.some((p) => p.esp)) body.append(h('div', { class: 'esp-note', text: 'Nenhuma placa no USB agora. Se a COM não aparecer ao conectar a CYD, instale o driver CH340 da WCH.' }));
    body.append(h('div', { class: 'inline', style: { display: 'flex', gap: '6px', flexWrap: 'wrap', margin: '6px 0 4px' } },
      h('button', { class: 'btn sm primary', text: 'Aplicar', onclick: () => apply(false) }),
      h('button', { class: 'btn sm', text: 'Reenviar tudo', disabled: L.status !== 'connected', onclick: async () => { const r = await inv('esp:resync'); toast(r.ok ? 'Reenviado ✓' : r.error, !r.ok); } }),
      h('button', { class: 'btn sm', text: 'Calibrar toque', disabled: L.status !== 'connected', onclick: () => { inv('esp:calibrate'); toast('Toque nos alvos que aparecem na placa'); } }),
      h('button', { class: 'btn sm', text: 'Reiniciar placa', disabled: L.status !== 'connected', onclick: () => inv('esp:reboot') })));
    // firmware
    body.append(h('div', { class: 'esp-sec', text: 'Firmware' }));
    if (!fl.firmware) body.append(h('div', { class: 'esp-note warn', text: 'O firmware ainda não foi compilado. No projeto, rode: npm run fw:build (precisa do PlatformIO).' }));
    else body.append(h('div', { class: 'mini', style: { marginBottom: '8px' }, text: 'Firmware v' + fl.firmware.version + (fl.firmware.built ? ' · ' + new Date(fl.firmware.built).toLocaleDateString('pt-BR') : '') + (L.board && L.board.fw ? ' · na placa: v' + L.board.fw : '') }));
    if (!fl.esptool) body.append(row('esptool (gravador oficial)', 'Não encontrado', h('button', { class: 'btn sm', text: 'Baixar', onclick: async () => { toast('Baixando esptool…'); const r = await inv('esp:esptool'); toast(r.ok ? 'esptool pronto' : 'Falhou: ' + r.error, !r.ok); pollState(); } })));
    const fs = fl.state || {};
    body.append(h('button', { class: 'btn', style: { width: '100%' }, text: fs.running ? fs.msg || 'Gravando…' : 'Instalar / atualizar firmware', disabled: !!fs.running || !fl.firmware || !fl.esptool, onclick: async () => {
      const port = e.port || (E.ports.find((p) => p.esp) || {}).path; if (!port) return toast('Conecte a placa no USB (ou escolha a porta)', true);
      toast('Gravando em ' + port + '…'); const r = await inv('esp:flash', { port }); toast(r.ok ? 'Firmware gravado ✓' : r.error, !r.ok); pollState();
    } }));
    if (fs.running || fs.msg) body.append(h('div', { class: 'esp-prog', style: { width: '100%', margin: '8px 0 4px' } }, h('i', { style: { width: (fs.pct || 0) + '%' } })), h('div', { class: 'mini', text: fs.msg || '' }));
    // Wi-Fi
    body.append(h('div', { class: 'esp-sec', text: 'Wi‑Fi (reserva)' }),
      row('Ligar Wi‑Fi', 'O PC espera a placa na porta ' + e.wifi.tcpPort, U.sw(e.wifi.on, (v) => { e.wifi.on = v; save(); })));
    const ssid = h('input', { type: 'text', value: ssidDraft != null ? ssidDraft : e.wifi.ssid, placeholder: 'Nome da rede' }); ssid.addEventListener('input', () => { ssidDraft = ssid.value; });
    const pass = h('input', { type: 'password', value: passDraft, placeholder: st.wifiPass ? '•••••• (salva)' : 'Senha' }); pass.addEventListener('input', () => { passDraft = pass.value; });
    body.append(F('Rede', ssid), F('Senha', pass), h('button', { class: 'btn sm', text: 'Enviar para a placa (pelo cabo)', onclick: async () => {
      const r = await inv('esp:wifi', { ssid: ssid.value, pass: pass.value ? pass.value : null }); toast(r.ok ? 'Wi‑Fi enviado. A placa vai procurar o PC na rede.' : r.error, !r.ok); if (r.ok) { passDraft = ''; ssidDraft = null; E.esp = await inv('esp:get'); }
    } }), h('div', { class: 'mini', text: 'A senha fica no cofre do Windows e só vai para a placa pelo cabo. Libere a porta no firewall se o Windows perguntar.' }));
    // diagnóstico
    body.append(h('div', { class: 'esp-sec', text: 'Diagnóstico' }), h('div', { class: 'esp-log', text: (L.logs || []).map((x) => new Date(x.t).toLocaleTimeString('pt-BR') + '  ' + x.s).join('\n') || 'Sem mensagens.' }),
      h('div', { class: 'inline', style: { display: 'flex', gap: '6px', marginTop: '8px' } },
        h('button', { class: 'btn sm', text: 'Exportar config', onclick: () => inv('esp:export') }),
        h('button', { class: 'btn sm', text: 'Importar config', onclick: async () => { const r = await inv('esp:import'); if (r.ok) { E.esp = r.esp; E.page = 0; E.sel = -1; rebuild(); draw(); toast('Configuração importada'); } else if (r.error) toast(r.error, true); } }),
        h('label', { class: 'inline', style: { display: 'flex', gap: '6px', alignItems: 'center', marginLeft: 'auto', fontSize: '12px' } }, 'Aplicar sozinho', U.sw(E.auto, (v) => { E.auto = v; localStorage.setItem('esp.autoApply', v ? '1' : '0'); }))));
  }

  // ---------- páginas ----------
  function picker() {
    return new Promise((resolve) => {
      const root = document.getElementById('modal-root'); const close = (v) => { root.textContent = ''; resolve(v); };
      root.append(h('div', { class: 'scrim', onmousedown: (ev) => { if (ev.target.classList.contains('scrim')) close(null); } },
        h('div', { class: 'modal wide' }, h('h4', { text: 'Nova página na placa' }),
          h('div', { class: 'picker' }, Object.keys(TYPES).map((id) => h('button', { class: 'pick', onclick: () => close(id) },
            h('span', { class: 'nav-badge', style: { background: 'linear-gradient(180deg,' + TYPES[id][3] + 'f0,' + TYPES[id][3] + 'b0)' }, html: XD.glyphSvg(TYPES[id][2]) }),
            h('span', { class: 'pk' }, h('b', { text: TYPES[id][0] }), h('small', { text: TYPES[id][1] }))))),
          h('div', { class: 'acts' }, h('button', { class: 'btn', text: 'Cancelar', onclick: () => close(null) })))));
    });
  }
  async function addPage() {
    if (E.esp.pages.length >= SPEC.PAGE_MAX) return toast('Máximo de ' + SPEC.PAGE_MAX + ' páginas', true);
    const type = await picker(); if (!type) return;
    const p = { id: uid('e'), name: TYPES[type][0].split(' ')[0], type, hidden: false, bg: '', opts: {} };
    if (type === 'buttons' || type === 'apps') p.buttons = [];
    E.esp.pages.push(p); E.page = E.esp.pages.length - 1; E.sel = -1; await saveReload(); goPage(E.page);
  }
  async function importPhone() {
    const cfg = await inv('config:get'); const ok = ['buttons', 'clock', 'weather', 'forecast', 'hardware', 'nowplaying', 'discord'];
    const list = cfg.pages.filter((p) => ok.includes(p.type)); if (!list.length) return toast('Nenhuma página do celular pode ir para a placa', true);
    const id = await new Promise((resolve) => {
      const root = document.getElementById('modal-root'); const close = (v) => { root.textContent = ''; resolve(v); };
      root.append(h('div', { class: 'scrim', onmousedown: (ev) => { if (ev.target.classList.contains('scrim')) close(null); } },
        h('div', { class: 'modal' }, h('h4', { text: 'Copiar página do celular' }), h('p', { text: 'A tela da placa é menor: os botões que não couberem ficam de fora.' }),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', margin: '10px 0' } }, list.map((p) => h('button', { class: 'btn', text: p.name, onclick: () => close(p.id) }))),
          h('div', { class: 'acts' }, h('button', { class: 'btn', text: 'Cancelar', onclick: () => close(null) })))));
    });
    if (!id) return;
    await flush(); const r = await inv('esp:import-phone', { id }); if (!r.ok) return toast(r.error, true);
    E.esp = r.esp; E.page = E.esp.pages.findIndex((p) => p.id === r.id); E.sel = -1; await rebuild(); draw(); goPage(E.page); toast('Página copiada');
  }
  async function movePage(d) { const j = E.page + d; if (j < 0 || j >= E.esp.pages.length) return; const [p] = E.esp.pages.splice(E.page, 1); E.esp.pages.splice(j, 0, p); E.page = j; await saveReload(); goPage(j); }
  async function dupPage() {
    if (E.esp.pages.length >= SPEC.PAGE_MAX) return toast('Máximo de ' + SPEC.PAGE_MAX + ' páginas', true);
    const c = JSON.parse(JSON.stringify(cur())); c.id = uid('e'); c.name = (c.name + ' 2').slice(0, 24); (c.buttons || []).forEach((b) => { if (b) b.id = uid('b'); });
    E.esp.pages.splice(E.page + 1, 0, c); await saveReload(); goPage(E.page + 1);
  }
  async function delPage() {
    if (E.esp.pages.length <= 1) return toast('Mantenha pelo menos uma página', true);
    const ok = await U.modal({ title: 'Excluir “' + cur().name + '”?', text: 'A página sai da placa.', okText: 'Excluir', danger: true }); if (!ok) return;
    E.esp.pages.splice(E.page, 1); E.page = Math.max(0, E.page - 1); E.sel = -1; await saveReload(); goPage(E.page);
  }
})();
