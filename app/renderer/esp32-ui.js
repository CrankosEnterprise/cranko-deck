/* Cranko Deck - aba "Placa ESP32": editor das páginas da CYD 2.8", simulador fiel (320x240) e envio para a placa.
   Layout "Estúdio": abas no topo (Páginas, Tema, Placa, Automação, Conexão); em Páginas, lista com miniaturas à esquerda,
   a placa no centro e o editor da página/botão à direita. */
(function () {
  'use strict';
  const U = window.XDUI; const h = U.h; const inv = U.inv; const toast = U.toast; const X = window.XESP; const SPEC = X.SPEC;
  const $ = (id) => document.getElementById(id);
  const G = (n) => XD.glyphSvg(n);

  const TYPES = {
    buttons: ['Botões', 'Atalhos, programas, sites e comandos'],
    apps: ['Apps', 'Seus programas com o ícone de verdade'],
    clock: ['Relógio', 'Hora grande, data e clima'],
    weather: ['Clima', 'Agora, próximas horas ou dias'],
    hardware: ['Hardware', 'CPU, GPU, RAM, temperaturas e rede'],
    storage: ['Armazenamento', 'Atividade de cada disco: % de uso, leitura e escrita'],
    media: ['Tocando agora', 'Capa, música e controles'],
    spotify: ['Spotify', 'Playlists, curtir, fila, aparelhos e volume'],
    discord: ['Discord', 'Mudo e surdo com um toque'],
    mixer: ['Mixer de volume', 'Volume de cada app com barras'],
    net: ['Rede', 'Teste de velocidade: download, upload e ping'],
    battery: ['Baterias', 'Fone, controle e outros aparelhos sem fio'],
    dash: ['Painel', 'Relógio, clima, hardware e música numa tela só'],
    notes: ['Nota', 'Um texto seu fixo na tela']
  };
  for (const k of Object.keys(TYPES)) TYPES[k].push(...X.PAGE_LOOK[k]);   // símbolo e cor (os mesmos do menu da placa)
  const DASH_LAYOUTS = [['quad', '2 × 2', '1fr 1fr', '1fr 1fr', null], ['left', '1 grande + 2', '1fr 1fr', '1fr 1fr', [['1', '1 / 3']]], ['top', 'Faixa + 2', '1fr 1fr', '1fr 1fr', [['1 / 3', '1']]], ['cols3', '3 colunas', '1fr 1fr 1fr', '1fr', null], ['six', '3 × 2', '1fr 1fr 1fr', '1fr 1fr', null]];
  const DASH_WIDGETS = [['none', 'Vazio'], ['clock', 'Relógio'], ['weather', 'Clima'], ['media', 'Tocando agora'], ['discord', 'Discord (microfone)'], ['cpu', 'CPU'], ['gpu', 'GPU'], ['ram', 'RAM'], ['vram', 'VRAM'], ['cpuTemp', 'Temp. CPU'], ['gpuTemp', 'Temp. GPU'], ['netDown', 'Download'], ['netUp', 'Upload'],
    ['cpuClk', 'Clock CPU'], ['gpuClk', 'Clock GPU'], ['gpuPower', 'Consumo GPU'], ['gpuFan', 'Ventoinha GPU'], ['ramGb', 'RAM em GB'], ['uptime', 'Tempo ligado']];
  const VIEWS = [['pages', 'Páginas', 'grid'], ['look', 'Tema', 'eye'], ['board', 'Placa', 'cpu'], ['more', 'Automação', 'bolt'], ['conn', 'Conexão', 'link']];
  const STATES = [['', 'Nenhum'], ['media.playing', 'Música tocando'], ['discord.mute', 'Discord: mudo'], ['discord.deaf', 'Discord: surdo'], ['obs.recording', 'OBS gravando'], ['obs.streaming', 'OBS ao vivo']];
  const STATUS_ITEMS = [['time', 'Hora'], ['date', 'Data'], ['page', 'Nome da página'], ['cpu', 'Uso da CPU'], ['ram', 'Uso da RAM'], ['weather', 'Clima'], ['link', 'Conexão'], ['none', 'Nada']];
  const HW = [['cpu', 'CPU'], ['gpu', 'GPU'], ['ram', 'RAM'], ['vram', 'VRAM'], ['cpuTemp', 'Temp. CPU'], ['gpuTemp', 'Temp. GPU'], ['netDown', 'Download'], ['netUp', 'Upload'],
    ['cpuClk', 'Clock CPU'], ['gpuClk', 'Clock GPU'], ['gpuPower', 'Consumo GPU'], ['gpuFan', 'Ventoinha GPU'], ['ramGb', 'RAM em GB'], ['cores', 'Uso por núcleo'], ['uptime', 'Tempo ligado']];
  const ALERT_METRICS = [['cpuTemp', 'Temp. CPU', '°C', 85], ['gpuTemp', 'Temp. GPU', '°C', 80], ['cpu', 'Uso da CPU', '%', 90], ['gpu', 'Uso da GPU', '%', 95], ['ram', 'Uso da RAM', '%', 90], ['vram', 'Uso da VRAM', '%', 90], ['gpuPower', 'Consumo GPU', 'W', 150]];
  const DAYS = [['D', 'Domingo'], ['S', 'Segunda'], ['T', 'Terça'], ['Q', 'Quarta'], ['Q', 'Quinta'], ['S', 'Sexta'], ['S', 'Sábado']];
  const ALERT_COLORS = ['#FF453A', '#FF9F0A', '#FFD60A', '#30D158', '#0A84FF', '#BF5AF2', '#FFFFFF'];
  const GESTURES = [['up', 'Deslizar para cima'], ['down', 'Deslizar para baixo'], ['double', 'Toque duplo (no fundo)']];
  const ZOOMS = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

  const E = { esp: null, page: 0, sel: -1, view: 'pages', open: {}, mode: 'edit', zoom: 'fit', zcur: 1, dev: null, L: null, assets: null, st: null, ports: [], timers: [], iconTab: 'glyph', navSeq: 0, coverKey: '', packSize: 0, auto: localStorage.getItem('esp.autoApply') === '1', offline: false, applying: false, cyd: null, ro: null, thumbs: [] };
  const uid = (p) => p + Math.random().toString(36).slice(2, 9);
  const cur = () => E.esp.pages[E.page];
  const btn = () => { const p = cur(); return p && p.buttons && E.sel >= 0 ? p.buttons[E.sel] : null; };
  const sigOf = (o) => X.fnv1a(new TextEncoder().encode(JSON.stringify(o))).toString(16);
  // o que precisa de "Aplicar": o texto das notas vai ao vivo, então fica fora da conta
  const espSig = () => sigOf(Object.assign({}, E.esp, { pages: E.esp.pages.map((p) => (p.type === 'notes' ? Object.assign({}, p, { opts: Object.assign({}, p.opts, { title: '', text: '' }) }) : p)) }));
  const badge = (glyph, color, cls) => h('span', { class: 'nav-badge' + (cls ? ' ' + cls : ''), style: { background: 'linear-gradient(180deg,' + color + 'f0,' + color + 'b0)' }, html: G(glyph) });
  const typeBadge = (type, cls) => badge(TYPES[type][2], TYPES[type][3], cls);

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
    if (svPv) svPv.dev.setConfig(L, E.assets, E.esp);
    if (E.dev) { E.dev.setConfig(L, E.assets, E.esp); if (E.dev.page !== E.page && L.pages[E.page]) E.dev.page = E.page; E.dev.dirty = true; }
    overlay(); sizeLabel(); drawThumbs();
  }
  function sizeLabel() {
    const el = $('esp-size'); if (!el) return; el.textContent = '';
    const kb = Math.round(E.packSize / 1024); const max = SPEC.PACK_MAX / 1024; const over = E.packSize > SPEC.PACK_MAX;
    el.title = 'Memória da placa para ícones e fontes';
    el.append(h('span', { text: 'Memória' }), h('div', { class: 'bar' + (over ? ' over' : '') }, h('i', { style: { width: Math.min(100, Math.round(E.packSize * 100 / SPEC.PACK_MAX)) + '%' } })), h('span', { text: kb + ' / ' + max + ' KB', style: { color: over ? 'var(--red)' : '' } }));
  }

  // ---------- aplicar na placa ----------
  async function apply(silent) {
    if (E.applying) return; E.applying = true; drawConn();
    try {
      await flush();
      const L = X.build(E.esp); const fonts = await X.assetgen.fonts(); const icons = [];
      for (const r of L.icons) icons.push(await X.assetgen.rasterIcon(r));
      const pack = X.buildPack(fonts, icons);
      if (pack.length > SPEC.PACK_MAX) { toast('Ícones demais: ' + Math.round(pack.length / 1024) + ' KB (máx. ' + SPEC.PACK_MAX / 1024 + ' KB). Use ícones menores ou menos páginas.', true); return; }
      const r = await inv('esp:apply', { layout: L, pack, sig: espSig() });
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
      cmd: async (n, a) => {
        if (n === 'pc:wake') { if (E.dev) E.dev.showToast('Na placa, isto liga o PC pela rede'); return; }
        if (E.mode === 'edit') return; const r = await inv('esp:cmd', { n, a }); if (r && r.ok === false && r.error && E.dev) E.dev.showToast(r.error, true); },
      gesture: async (g) => { if (E.mode === 'edit') return; const r = await inv('esp:gesture', { g }); if (r && r.ok === false && r.error && E.dev) E.dev.showToast(r.error, true); },
      pageView: (id) => { const i = E.esp.pages.findIndex((p) => p.id === id); if (i >= 0 && i !== E.page) { E.page = i; E.sel = -1; drawRail(); drawInspector(); } overlay(); },
      click: clickSound
    });
    E.dev.setOffline(E.offline);
    if (E.L) E.dev.setConfig(E.L, E.assets, E.esp);
    E.dev.page = E.page;
  }
  async function pollVals() {
    try {
      const r = await inv('esp:vals'); if (!E.dev || !r) return;
      E.dev.setVals(r.vals); if (!E.thumbVals) { E.thumbVals = true; drawThumbs(); }
      simAlert(r.vals);
      if (r.nav && r.nav.seq !== E.navSeq) { const first = E.navSeq === 0; E.navSeq = r.nav.seq; if (!first && E.mode === 'use') E.dev.gotoId(r.nav.id); }
      // capas (Tocando agora e Spotify): busca só as que o simulador ainda não tem
      for (const key of (r.images || [])) {
        if (!E.assets || E.assets.images.has(key)) continue;
        const c = await inv('esp:image', { key }); if (!c || !E.assets) continue;
        const bin = atob(c.b64); const px = new Uint16Array(c.w * c.h); for (let i = 0; i < px.length; i++) px[i] = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
        E.assets.images.set(c.key, { w: c.w, h: c.h, px }); if (E.assets.images.size > 80) E.assets.images.delete(E.assets.images.keys().next().value);
        E.dev.dirty = true;
      }
    } catch (_) { /* */ }
  }
  // alerta no simulador: aviso + bipes quando a marca muda; o LED da placa virtual pisca na cor do alerta
  function simAlert(v) {
    E.alertLed = Number(v['alert.led']) || 0; const bc = Number(v['alert.beep']) || 0;
    if (E.alertBeep == null) { E.alertBeep = bc; return; }
    if (bc === E.alertBeep) return; E.alertBeep = bc; if (!bc) return;
    if (v.alert && E.dev) E.dev.showToast(v.alert, true);
    try { actx = actx || new AudioContext(); for (let k = 0; k < 3; k++) { const o = actx.createOscillator(); const g = actx.createGain(); o.frequency.value = 1800; g.gain.value = 0.05; o.connect(g); g.connect(actx.destination); const t0 = actx.currentTime + k * 0.26; o.start(t0); o.stop(t0 + 0.12); } } catch (_) { /* */ }
  }
  async function pollState() {
    try { E.st = await inv('esp:state'); drawConn(); if (E.view === 'conn') drawSettings(true); } catch (_) { /* */ }
  }

  // miniaturas das páginas (mesmo desenho da placa, com os valores atuais)
  let thumbF = null; let thumbImg = null;
  function drawThumbs() {
    if (E.view !== 'pages' || !E.L || !E.assets || !E.dev) return;
    const v = E.dev.allVals();
    if (!thumbF) { thumbF = new X.Frame(SPEC.W, SPEC.H); thumbImg = new ImageData(SPEC.W, SPEC.H); }
    E.thumbs.forEach((cv, i) => {
      const P = E.L.pages[i]; if (!cv || !P || !cv.isConnected) return;
      const F = thumbF; F.ox = 0; F.oy = 0; F.noclip(); X.drawList(F, P.items, v, E.assets);
      const px = F.px; const d = thumbImg.data;
      for (let k = 0; k < px.length; k++) { const p = px[k]; d[k * 4] = X.r8(p); d[k * 4 + 1] = X.g8(p); d[k * 4 + 2] = X.b8(p); d[k * 4 + 3] = 255; }
      cv.getContext('2d').putImageData(thumbImg, 0, 0);
    });
  }

  // camada de seleção por cima da tela (modo edição)
  function scale() { const cv = $('esp-cv'); return cv ? cv.clientWidth / SPEC.W : 1; }
  function overlay() {
    const ov = $('esp-ov'); if (!ov) return; ov.textContent = '';
    if (E.view !== 'pages' || E.mode !== 'edit' || !E.dev || E.dev.saver || E.offline) return;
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
    E.sel = i; E.iconTab = p.buttons[i].icon.type; drawInspector(true); overlay();
  }
  async function onDrop(e, to) {
    const p = cur();
    if (e.dataTransfer.files && e.dataTransfer.files.length) {
      const path = window.api.pathForFile(e.dataTransfer.files[0]); const info = path ? await inv('app:describe', path) : null;
      if (!info) return toast('Não consegui ler esse arquivo', true);
      let idx = to; if (p.buttons[idx]) idx = p.buttons.findIndex((b) => !b); if (idx < 0) return toast('A página está cheia', true);
      p.buttons[idx] = appButton(info); E.sel = idx; save(); drawInspector(true); overlay(); return;
    }
    const from = Number(e.dataTransfer.getData('text/esp')); if (!Number.isInteger(from) || from === to) return;
    const t = p.buttons[from]; p.buttons[from] = p.buttons[to]; p.buttons[to] = t; E.sel = to; save(); drawInspector(true); overlay();
  }
  function appButton(info) { return Object.assign(newButton(), { label: info.name.slice(0, 20), color: '#2C2F36', icon: info.icon ? { type: 'image', value: info.icon } : { type: 'glyph', value: 'rocket' }, action: { type: 'app', path: info.path, args: '' } }); }

  // ---------- prévia da tela de descanso (cartão em Placa): outra placa virtual, parada no descanso ----------
  let svPv = null;
  function saverPreview() {
    if (!svPv) {
      const cv = h('canvas', { class: 'esp-vid', width: SPEC.W, height: SPEC.H });
      svPv = { cv, dev: new X.Device(cv, {}) }; svPv.dev.hold = true; svPv.dev.saver = true;
    }
    if (E.dev) svPv.dev.vals = E.dev.vals;   // mesmos valores ao vivo (temperatura)
    if (E.L) svPv.dev.setConfig(E.L, E.assets, E.esp);
    return svPv.cv;
  }
  function saverPreviewStop() { if (svPv) { svPv.dev.destroy(); svPv = null; } }

  // ---------- estrutura da tela ----------
  U.stopEsp = function () {
    E.timers.forEach(clearInterval); E.timers = [];
    if (E.dev) { E.dev.destroy(); E.dev = null; }
    if (E.ro) { E.ro.disconnect(); E.ro = null; }
    if (packRO) { packRO.disconnect(); packRO = null; }
    introSimStop(); saverPreviewStop(); closeMenu(); E.cyd = null; E.thumbs = [];
    const v = $('view'); if (v) v.classList.remove('esp-full');
  };
  U.renderEsp32 = async function (v) {
    v.textContent = '';
    try { await flush(); E.esp = await inv('esp:get'); } catch (e) { v.textContent = 'Erro: ' + e.message; return; }
    if (E.page >= E.esp.pages.length) { E.page = 0; E.sel = -1; }
    v.classList.add('esp-full'); E.thumbVals = false;
    E.cyd = h('div', { class: 'cyd', id: 'esp-cyd' }, h('span', { class: 'led', id: 'esp-led' }), h('div', { class: 'bezel' }, h('canvas', { id: 'esp-cv', width: SPEC.W, height: SPEC.H }), h('div', { class: 'ov', id: 'esp-ov' })));
    v.append(h('div', { class: 'esp1' },
      h('div', { class: 'esp1-head' }, h('h1', { class: 'h1', text: 'Placa ESP32' }), h('div', { class: 'esp1-views', id: 'esp-views' }), h('span', { class: 'spacer' }), h('div', { class: 'esp-conn', id: 'esp-conn' })),
      h('div', { class: 'esp1-body', id: 'esp-body' })));
    mountDevice(E.cyd.querySelector('canvas'));
    drawViews(); drawBody();
    E.ro = new ResizeObserver(() => fit()); E.ro.observe($('esp-body'));
    await rebuild();
    E.timers.push(setInterval(pollVals, 1000), setInterval(pollState, 1200), setInterval(ledTick, 500), setInterval(drawThumbs, 3000));
    pollVals(); pollState(); vidLoad('intro'); vidLoad('susp');
  };
  function setView(id) { if (E.view === id) return; E.view = id; closeMenu(); drawViews(); drawBody(); }
  function drawViews() {
    const box = $('esp-views'); if (!box) return; box.textContent = '';
    box.append(h('div', { class: 'esp-subtabs' }, VIEWS.map(([id, l, g]) => h('button', { class: E.view === id ? 'on' : '', onclick: () => setView(id) }, h('span', { html: G(g) }), l))));
  }
  // monta o corpo conforme a aba; a placa (canvas) é a mesma e só muda de lugar
  function drawBody() {
    const body = $('esp-body'); if (!body) return; body.textContent = ''; E.thumbs = [];
    if (E.view !== 'board') saverPreviewStop();
    if (E.view === 'pages') {
      body.className = 'esp1-body pages';
      body.append(h('aside', { class: 'esp1-rail', id: 'esp-rail' }),
        h('section', { class: 'esp1-stage', id: 'esp-stage' }, E.cyd, h('div', { class: 'esp1-dock', id: 'esp-tools' }), h('div', { class: 'esp-hint', id: 'esp-hint' })),
        h('aside', { class: 'esp1-insp', id: 'esp-insp' }));
    } else if (E.view === 'look') {
      body.className = 'esp1-body set preview';
      body.append(h('div', { class: 'esp1-set', id: 'esp-set' }), h('aside', { class: 'esp1-prev', id: 'esp-stage' }, E.cyd, h('div', { class: 'esp-hint', text: 'Prévia ao vivo · página ' + cur().name })));
    } else {
      body.className = 'esp1-body set';
      body.append(h('div', { class: 'esp1-set', id: 'esp-set' }));
    }
    if (E.dev) E.dev.dirty = true;
    draw(); fit();
  }
  function draw() {
    drawConn();
    if (E.view === 'pages') { drawRail(); drawTools(); drawInspector(); sizeLabel(); drawThumbs(); } else drawSettings(false);
  }
  function fit() {
    const cv = $('esp-cv'); const stage = $('esp-stage'); if (!cv || !stage || !stage.contains(cv)) return;
    const extraH = E.view === 'pages' ? 120 : 60;
    const availW = stage.clientWidth - 64; const availH = stage.clientHeight - extraH;
    const best = Math.max(0.75, Math.min(3, Math.floor(Math.min(availW / SPEC.W, availH / SPEC.H) * 4) / 4));
    const z = E.zoom === 'fit' || E.view !== 'pages' ? best : Number(E.zoom); E.zcur = z;
    cv.style.width = SPEC.W * z + 'px'; cv.style.height = SPEC.H * z + 'px';
    const ov = $('esp-ov'); if (ov) { ov.style.width = cv.style.width; ov.style.height = cv.style.height; }
    if (IN.sim) { IN.sim.style.width = cv.style.width; IN.sim.style.height = cv.style.height; }
    const zl = $('esp-zoom'); if (zl) zl.textContent = E.zoom === 'fit' ? 'Ajustar' : Math.round(z * 100) + '%';
    overlay();
  }
  function ledTick() {
    // o simulador entrou na tela de descanso sozinho: toca o vídeo de descanso como a placa faria
    const sv = !!(E.dev && E.dev.saver);
    if (sv && !E.wasSaver && !IN.sim && E.esp.susp.on && VS.susp.bin && $('esp-cv') && $('esp-cv').isConnected) vidSim('susp', true);   // o descanso fica por baixo e aparece quando o vídeo acabar
    E.wasSaver = sv;
    const led = $('esp-led'); if (!led || !E.st) return; const s = E.st.link.status;
    if (E.alertLed) { const c = '#' + E.alertLed.toString(16).padStart(6, '0'); const on = (E.ledBlink = !E.ledBlink); led.className = 'led'; led.style.background = on ? c : '#333'; led.style.boxShadow = on ? '0 0 6px ' + c : 'none'; return; }
    led.style.background = ''; led.style.boxShadow = '';
    led.className = 'led' + (s === 'connected' ? ' on' : (s === 'connecting' ? ' blue' : ''));
  }

  // ---------- lista de páginas (esquerda) ----------
  function drawRail() {
    const r = $('esp-rail'); if (!r) return; const keep = r.querySelector('.esp1-list'); const top = keep ? keep.scrollTop : 0;
    r.textContent = ''; E.thumbs = [];
    const pages = E.esp.pages;
    const item = (p, i) => {
      const cv = h('canvas', { class: 'thumb', width: SPEC.W, height: SPEC.H }); E.thumbs[i] = cv;
      const el = h('div', { class: 'esp1-pg' + (i === E.page ? ' on' : '') + (p.hidden ? ' hid' : ''), draggable: 'true', title: TYPES[p.type][1], onclick: () => goPage(i) },
        cv, h('div', { class: 'nm' }, h('b', { text: p.name || 'Sem nome' }), h('small', {}, p.hidden ? h('span', { html: G('folder') }) : null, p.hidden ? 'Pasta' : TYPES[p.type][0])));
      el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/esp-page', String(i)); e.dataTransfer.effectAllowed = 'move'; el.classList.add('dragging'); });
      el.addEventListener('dragend', () => el.classList.remove('dragging'));
      el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/esp-page')) { e.preventDefault(); el.classList.add('drop'); } });
      el.addEventListener('dragleave', () => el.classList.remove('drop'));
      el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop'); const from = Number(e.dataTransfer.getData('text/esp-page')); if (Number.isInteger(from)) movePageTo(from, i); });
      return el;
    };
    const vis = []; const hid = []; pages.forEach((p, i) => (p.hidden ? hid : vis).push(item(p, i)));
    const list = h('div', { class: 'esp1-list' }, vis, hid.length ? h('div', { class: 'esp1-div', text: 'Pastas' }) : null, hid);
    r.append(h('div', { class: 'esp1-rh' }, 'Páginas', h('span', { text: pages.length + '/' + SPEC.PAGE_MAX }), h('button', { class: 'esp-ibtn add', title: 'Nova página', html: plusSvg, onclick: addPage })),
      list,
      h('div', { class: 'esp1-rf' }, h('div', { class: 'esp-mem', id: 'esp-size' }), h('button', { class: 'btn sm', title: 'Copiar uma página do painel do celular', onclick: importPhone }, h('span', { html: G('download') }), 'Copiar do celular')));
    list.scrollTop = top; sizeLabel(); drawThumbs();
  }
  let railT = 0; function drawRailSoon() { clearTimeout(railT); railT = setTimeout(drawRail, 400); }
  function goPage(i) { E.page = i; E.sel = -1; if (E.dev) { E.dev.saver = false; E.dev.go(i, i > E.dev.page ? 1 : -1); } const ov = $('esp-ov'); if (ov) ov.textContent = ''; drawRail(); drawInspector(true); setTimeout(overlay, 260); }

  // ---------- ferramentas do simulador (embaixo da placa) ----------
  const plusSvg = '<svg viewBox="0 0 20 20"><path d="M5 10h10M10 5v10"/></svg>'; const minusSvg = '<svg viewBox="0 0 20 20"><path d="M5 10h10"/></svg>';
  function zoomStep(d) {
    const z = E.zcur; let n;
    if (d > 0) n = ZOOMS.find((x) => x > z + 0.01); else n = ZOOMS.slice().reverse().find((x) => x < z - 0.01);
    if (n) { E.zoom = String(n); fit(); }
  }
  function drawTools() {
    const t = $('esp-tools'); if (!t) return; t.textContent = '';
    t.append(
      h('div', { class: 'seg esp-mode' }, [['edit', 'Editar', 'pen'], ['use', 'Usar', 'play']].map(([id, l, g]) => h('button', { class: E.mode === id ? 'on' : '', title: id === 'use' ? 'Usar como um deck virtual' : 'Editar os botões', onclick: () => { E.mode = id; drawTools(); overlay(); } }, h('span', { html: G(g) }), l))),
      h('span', { class: 'sep' }),
      h('button', { class: 'esp-ibtn', title: 'Diminuir zoom', html: minusSvg, onclick: () => zoomStep(-1) }),
      h('button', { class: 'esp-zoom', id: 'esp-zoom', title: 'Ajustar ao espaço', text: E.zoom === 'fit' ? 'Ajustar' : Math.round(E.zcur * 100) + '%', onclick: () => { E.zoom = 'fit'; fit(); } }),
      h('button', { class: 'esp-ibtn', title: 'Aumentar zoom', html: plusSvg, onclick: () => zoomStep(1) }),
      h('span', { class: 'sep' }),
      h('button', { class: 'esp-ibtn' + (E.offline ? ' on' : ''), title: E.offline ? 'Simulando sem PC (clique para voltar)' : 'Simular sem PC: como a placa fica com o PC desligado', html: G('power'), onclick: () => { E.offline = !E.offline; E.dev.setOffline(E.offline); drawTools(); overlay(); } }),
      h('button', { class: 'esp-ibtn', title: 'Mostrar a tela de descanso (toque para sair)', html: G('moon'), onclick: () => { E.dev.startSaverNow(); overlay(); } }));
    const hint = $('esp-hint');
    if (hint) hint.textContent = E.mode === 'edit' ? 'Clique para editar · arraste para trocar · solte um .exe num espaço vazio' : 'Toque = ação no PC · segure = toque longo · deslize = trocar de página';
  }

  // ---------- status da placa + aplicar ----------
  function drawConn() {
    const box = $('esp-conn'); if (!box || !E.st) return; box.textContent = '';
    const L = E.st.link; const ap = L.applied; const pending = !ap || ap.sig !== espSig();
    const fw = L.board && L.board.fw ? ' · firmware v' + L.board.fw : '';
    const map = { off: ['bad', 'Placa desligada', 'Ative em Conexão'], searching: ['pulse', 'Procurando a placa', 'Conecte a CYD no cabo USB'], waiting: ['pulse', 'Aguardando a placa', 'Pelo cabo USB ou pelo Wi‑Fi'], connecting: ['pulse', 'Conectando…', L.port || ''], nofw: ['warn', 'Placa sem o firmware', 'Grave o firmware em Conexão'], connected: ['ok', 'Placa conectada', (L.via === 'wifi' ? 'Wi‑Fi ' : 'Cabo USB ') + (L.port || '') + fw] };
    const [tone, title, sub] = map[L.status] || map.searching;
    const what = h('div', { class: 'what' + (L.status !== 'connected' ? ' link' : ''), title: L.status !== 'connected' ? 'Abrir Conexão' : '', onclick: () => { if (L.status !== 'connected') setView('conn'); } }, h('b', { text: title }), h('small', { text: sub }));
    box.title = title + (sub ? ' · ' + sub : '');
    box.append(h('span', { class: 'dot ' + tone }), what);
    if (L.progress) box.append(h('div', { class: 'progw' }, h('small', { text: L.progress.what }), h('div', { class: 'esp-prog' }, h('i', { style: { width: Math.round(L.progress.done * 100 / Math.max(1, L.progress.total)) + '%' } }))));
    if (pending) box.append(h('span', { class: 'esp-pend', title: 'Há mudanças que ainda não foram para a placa' }, h('i'), 'Não aplicado'));
    box.append(h('button', { class: 'btn primary', disabled: E.applying, onclick: () => apply(false) }, h('span', { html: G('upload') }), E.applying ? 'Aplicando…' : [h('span', { class: 'long', text: 'Aplicar na placa' }), h('span', { class: 'short', text: 'Aplicar' })]));
  }

  // ---------- menu ⋯ ----------
  let menuEl = null; let menuOff = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } if (menuOff) { document.removeEventListener('mousedown', menuOff, true); menuOff = null; } }
  function openMenu(anchor, items) {
    closeMenu(); const r = anchor.getBoundingClientRect();
    menuEl = h('div', { class: 'esp-menu', style: { top: r.bottom + 6 + 'px', right: (window.innerWidth - r.right) + 'px' } },
      items.map((it) => (it === '-' ? h('div', { class: 'sep' }) : h('button', { class: it.danger ? 'danger' : '', disabled: it.disabled, onclick: () => { closeMenu(); it.run(); } }, it.glyph ? h('span', { html: G(it.glyph) }) : null, it.label))));
    document.body.append(menuEl);
    menuOff = (e) => { if (menuEl && !menuEl.contains(e.target) && e.target !== anchor) closeMenu(); };
    setTimeout(() => document.addEventListener('mousedown', menuOff, true), 0);
  }

  // ---------- editor (direita) ----------
  const F = (label, ...kids) => U.field(label, ...kids);
  function row(label, desc, ctl) { return h('div', { class: 'esp-row' }, h('span', {}, label, desc && h('span', { class: 'd', text: desc })), ctl); }
  function sel(list, value, onPick) { const s = h('select', {}, list.map(([id, l]) => h('option', { value: id, text: l, selected: String(value) === String(id) }))); s.addEventListener('change', () => onPick(s.value)); return s; }
  function seg(list, value, onPick) { return h('div', { class: 'seg' }, list.map(([id, l]) => h('button', { class: String(value) === String(id) ? 'on' : '', text: l, onclick: () => onPick(id) }))); }
  function num(value, min, max, onSet, step) { const i = h('input', { type: 'number', min, max, step: step || 1, value }); i.addEventListener('change', () => { const n = Math.max(min, Math.min(max, Math.round(Number(i.value)))); if (Number.isFinite(n)) { i.value = n; onSet(n); } }); return i; }
  function range(value, min, max, onSet, unit) {
    const out = h('b', { text: value + (unit == null ? '%' : unit) }); const i = h('input', { type: 'range', min, max, value });
    i.addEventListener('input', () => { out.textContent = i.value + (unit == null ? '%' : unit); onSet(Number(i.value)); });
    return h('span', { class: 'esp-range' }, i, out);
  }
  function color(value, onSet, allowEmpty) {
    const wrap = h('div', { class: 'inline', style: { display: 'flex', gap: '6px', alignItems: 'center' } });
    const c = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#0A84FF', style: { width: '34px', height: '26px', padding: 0, border: 0, background: 'none' } });
    c.addEventListener('input', () => onSet(c.value.toUpperCase()));
    wrap.append(c); if (allowEmpty) wrap.append(h('button', { class: 'btn sm', text: value ? 'Padrão' : 'Padrão ✓', onclick: () => { onSet(''); drawInspector(); } }));
    return wrap;
  }
  // seção recolhível do editor; o estado aberto/fechado fica guardado enquanto o app está aberto
  function sec(id, title, glyph, build, opts) {
    opts = opts || {}; const open = E.open[id] != null ? E.open[id] : !opts.closed;
    const el = h('div', { class: 'esp-acc' + (open ? ' open' : '') });
    el.append(h('button', { class: 'esp-acc-h', onclick: () => { E.open[id] = !open; drawInspector(); } },
      h('span', { class: 'gi', html: G(glyph) }), h('b', { text: title }), opts.badge ? h('em', { text: opts.badge }) : null,
      !open && opts.sum ? h('span', { class: 'sum', text: opts.sum }) : null, h('span', { class: 'chev' })));
    if (open) { const b = h('div', { class: 'esp-acc-b' }); build(b); el.append(b); }
    return el;
  }
  // modelo com desenho (Barras / Gráficos / Números)
  function tmpl(value, onPick) {
    const art = {
      bars: () => h('span', { class: 'art bars' }, h('i', { style: { width: '70%' } }), h('i', { style: { width: '45%' } }), h('i', { style: { width: '85%' } })),
      graphs: () => h('span', { class: 'art', html: '<svg viewBox="0 0 40 20"><path d="M0 15 L8 9 L15 12 L22 4 L30 10 L40 6" fill="none" stroke="currentColor" stroke-width="2"/></svg>' }),
      big: () => h('span', { class: 'art nums' }, h('b', { text: '47' }), h('b', { text: '61' }))
    };
    return h('div', { class: 'esp-tmpl' }, [['bars', 'Barras'], ['graphs', 'Gráficos'], ['big', 'Números']].map(([id, l]) => h('button', { class: value === id ? 'on' : '', onclick: () => onPick(id) }, art[id](), l)));
  }

  function drawInspector(resetScroll) {
    if (E.view !== 'pages') { drawSettings(false); return; }
    const box = $('esp-insp'); if (!box) return;
    const old = box.querySelector('.scroll'); const top = old && !resetScroll ? old.scrollTop : 0;
    box.textContent = '';
    U.S.actx = { pages: E.esp.pages, cur: E.page, save, rerender: drawInspector, touch: save };
    const scroll = h('div', { class: 'scroll' });
    if (btn()) buttonTab(box, scroll); else pageTab(box, scroll);
    scroll.scrollTop = top;
  }

  // página selecionada
  function pageTab(box, body) {
    const p = cur(); const o = p.opts || (p.opts = {}); const n = E.esp.pages.length;
    const name = h('input', { class: 'esp-name', type: 'text', value: p.name, maxlength: 24, title: 'Nome da página' }); name.addEventListener('input', () => { p.name = name.value; save(); drawRailSoon(); });
    const more = h('button', { class: 'esp-ibtn', title: 'Mais opções da página', html: '<svg viewBox="0 0 20 20"><circle cx="4" cy="10" r="1.7"/><circle cx="10" cy="10" r="1.7"/><circle cx="16" cy="10" r="1.7"/></svg>' });
    more.onclick = () => openMenu(more, [
      { label: 'Duplicar', glyph: 'copy', run: dupPage },
      { label: 'Mover para cima', glyph: 'upload', disabled: E.page === 0, run: () => movePage(-1) },
      { label: 'Mover para baixo', glyph: 'download', disabled: E.page === n - 1, run: () => movePage(1) },
      '-', { label: 'Excluir página', glyph: 'trash', danger: true, run: delPage }]);
    box.append(h('div', { class: 'esp-ihead' }, typeBadge(p.type, 'lg'), h('div', { class: 'grow' }, name, h('small', { text: TYPES[p.type][0] + ' · página ' + (E.page + 1) + ' de ' + n })), more), body);
    const set = (k, v, reload) => { o[k] = v; if (reload) saveReload(); else save(); };
    const tn = TYPES[p.type][2];
    switch (p.type) {
      case 'buttons':
        body.append(sec('p-grid', 'Grade desta página', 'grid', (b) => b.append(
          row('Colunas', '0 = usa a grade geral (Tema)', num(o.cols || 0, 0, 5, (v) => set('cols', v, true))),
          row('Linhas', '0 = usa a grade geral (Tema)', num(o.rows || 0, 0, 4, (v) => set('rows', v, true))),
          h('div', { class: 'mini', text: 'Clique num botão da placa para editar.' }))));
        break;
      case 'apps':
        body.append(sec('p-apps', 'Programas', tn, (b) => b.append(
          row('Colunas', null, num(o.cols || 4, 1, 5, (v) => set('cols', v, true))), row('Linhas', null, num(o.rows || 2, 1, 4, (v) => set('rows', v, true))),
          h('button', { class: 'btn', style: { width: '100%', marginTop: '6px' }, text: '+ Adicionar programa…', onclick: async () => { const r = await inv('pick:app'); if (!r) return; const i = p.buttons.findIndex((x) => !x); if (i < 0) return toast('A página está cheia', true); p.buttons[i] = appButton(r); save(); toast(r.name + ' adicionado'); drawInspector(); } }),
          h('div', { class: 'mini', text: 'Ou arraste um .exe ou atalho para um espaço vazio da placa.' }))),
          sec('p-applook', 'Aparência dos botões', 'eye', (b) => b.append(
            row('Ícone no botão inteiro', 'O ícone do programa ocupa todo o quadrado', U.sw(!!o.fill, (v) => { set('fill', v); drawInspector(); })),
            corners(o, 'Do tema'),
            row('Mostrar os nomes', null, U.sw(o.labels !== false, (v) => set('labels', v))),
            h('div', { class: 'mini', text: 'Vale para a página toda. Cada botão pode ter o próprio ajuste. Símbolos e emojis continuam no tamanho normal.' }))));
        break;
      case 'clock':
        body.append(sec('p-clock', 'Relógio', tn, (b) => b.append(
          F('Modelo', seg([['big', 'Grande'], ['minimal', 'Minimal'], ['weather', 'Com clima']], o.template || 'big', (v) => { set('template', v); drawInspector(); })),
          row('24 horas', null, U.sw(o.h24 !== false, (v) => set('h24', v))), row('Segundos', null, U.sw(!!o.seconds, (v) => set('seconds', v))),
          row('Data', null, U.sw(o.date !== false, (v) => set('date', v))), row('Cor da hora', null, color(o.color, (c) => set('color', c), true)))));
        break;
      case 'weather':
        body.append(sec('p-wx', 'Clima', tn, (b) => b.append(F('Faixa de baixo', seg([['hourly', 'Próximas horas'], ['daily', 'Próximos dias']], o.mode || 'hourly', (v) => { set('mode', v); drawInspector(); })),
          h('div', { class: 'mini', text: 'A cidade é a mesma do painel do celular.' }))));
        break;
      case 'hardware': {
        const m = o.metrics || (o.metrics = ['cpu', 'gpu', 'ram', 'cpuTemp']);
        const max = o.template === 'graphs' ? 4 : o.template === 'big' ? 3 : 6;
        // com "as duas placas", cada medida de GPU ocupa duas barras
        const gsel = o.gpu === 'both' ? 'both' : Number(o.gpu) === 1 ? '1' : '0';
        const used = m.length + (gsel === 'both' ? m.filter((x) => ['gpu', 'gpuTemp', 'vram', 'gpuClk', 'gpuPower', 'gpuFan'].includes(x)).length : 0);
        const gbox = h('div', {}, h('div', { class: 'mini', text: 'Procurando as placas de vídeo…' }));
        body.append(sec('p-tmpl', 'Modelo', 'layers', (b) => b.append(tmpl(o.template || 'bars', (v) => { set('template', v); drawInspector(); }))),
          sec('p-hw', 'Medidas', tn, (b) => b.append(
            h('div', { class: 'chips' }, HW.map(([id, l]) => h('button', { class: 'chip' + (m.includes(id) ? ' on' : ''), text: l, onclick: () => { const k = m.indexOf(id); if (k >= 0) { if (m.length > 1) m.splice(k, 1); } else if (m.length < 6) m.push(id); save(); drawInspector(); } }))),
            used > max ? h('div', { class: 'mini', text: 'Só cabem ' + max + ' neste modelo: as últimas ficam de fora.' }) : '',
            h('div', { class: 'mini', text: 'Nem toda placa informa tudo: sem leitura, a medida mostra "—". Placas AMD não informam a VRAM.' }),
            row('Uma cor só (destaque)', null, U.sw(!!o.mono, (v) => set('mono', v)))), { badge: Math.min(used, max) + ' de ' + max }),
          sec('p-gpu', 'Placa de vídeo', 'layers', (b) => b.append(gbox)));
        U.gpuList().then((gs) => {
          gbox.textContent = '';
          if (gs.length < 2) { gbox.append(h('div', { class: 'mini', text: gs.length ? 'Uma placa encontrada: ' + gs[0].short + '.' : 'Nenhuma placa de vídeo encontrada.' })); return; }
          gbox.append(seg([['0', gs[0].short], ['1', gs[1].short], ['both', 'As duas']], gsel, (v) => { set('gpu', v === 'both' ? 'both' : Number(v)); drawInspector(); }),
            h('div', { class: 'mini', text: 'Com as duas, as medidas de GPU (uso, temperatura, VRAM, clock, consumo e ventoinha) aparecem uma vez para cada placa.' }));
        });
        break;
      }
      case 'storage': {
        const max = (o.template || 'bars') === 'bars' ? 6 : 4;
        const list = h('div', { class: 'esp-list' }, h('div', { class: 'mini', text: 'Procurando os discos do PC…' }));
        body.append(sec('p-tmpl', 'Modelo', 'layers', (b) => b.append(tmpl(o.template || 'bars', (v) => { set('template', v); if (v !== 'bars' && o.drives && o.drives.length > 4) o.drives = o.drives.slice(0, 4); drawInspector(); }))),
          sec('p-disks', 'Unidades', tn, (b) => b.append(list, row('Uma cor só (destaque)', null, U.sw(!!o.mono, (v) => set('mono', v))),
            h('div', { class: 'mini', text: 'A % é o tempo em que o disco está ocupado (igual ao Gerenciador de Tarefas); embaixo vem leitura (L) e escrita (E).' })), { badge: 'até ' + max }));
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
              h('button', { class: 'btn sm' + (on ? ' primary' : ''), style: { minWidth: '130px', textAlign: 'left' }, text: (on ? (d.indexOf(L) + 1) + '. ' : '') + L + ':' + (x && x.label ? ' ' + x.label : ''), onclick: () => {
                const k = d.indexOf(L); if (k >= 0) { if (d.length > 1) d.splice(k, 1); } else if (d.length < max) d.push(L); else return toast('Cabem até ' + max + ' unidades neste modelo', true);
                save(); drawInspector();
              } }),
              h('span', { class: 'mini', style: { flex: '1', marginTop: 0 }, text: info })));
          });
        }).catch((e) => { list.textContent = 'Não deu para listar os discos: ' + ((e && e.message) || e); });
        break;
      }
      case 'notes': {
        const tt = h('input', { type: 'text', value: o.title || '', maxlength: 40, placeholder: 'Opcional' });
        const ta = h('textarea', { value: o.text || '', maxlength: SPEC.NOTE_MAX, rows: 8, placeholder: 'Escreva aqui. Enter pula de linha.', style: { minHeight: '150px' } });
        const cnt = h('div', { class: 'mini' });
        const live = () => {   // aparece na placa virtual enquanto digita; na placa, em cerca de 1 segundo
          o.title = tt.value; o.text = ta.value; cnt.textContent = ta.value.length + ' de ' + SPEC.NOTE_MAX + ' letras'; save();
          const k = 'note.' + p.id; if (E.dev) E.dev.setVals({ [k + '.t']: ta.value, [k + '.h']: tt.value, [k + '.on']: ta.value || tt.value ? 1 : 0 });
        };
        tt.addEventListener('input', live); ta.addEventListener('input', live); cnt.textContent = ta.value.length + ' de ' + SPEC.NOTE_MAX + ' letras';
        body.append(sec('p-note', 'Nota', tn, (b) => b.append(F('Título', tt), F('Texto', ta), cnt,
          h('div', { class: 'mini', text: 'O texto muda na placa sozinho, sem Aplicar. Emojis não aparecem na placa.' }))),
          sec('p-notelook', 'Aparência', 'eye', (b) => b.append(
            F('Tamanho da letra', seg([['sm', 'P'], ['md', 'M'], ['lg', 'G'], ['xl', 'GG']], o.size || 'md', (v) => { set('size', v); drawInspector(); })),
            F('Alinhar', seg([['left', 'À esquerda'], ['center', 'No centro']], o.align || 'left', (v) => { set('align', v); drawInspector(); })),
            row('Cor do papel', o.color ? null : 'Do tema', color(o.color, (c) => set('color', c), true)))));
        break;
      }
      case 'mixer':
        body.append(sec('p-mx', 'Mixer de volume', tn, (b) => b.append(row('Colunas', 'A 1ª é o volume geral', num(o.count || 5, 2, 6, (v) => set('count', v))),
          F('Apps fixos (nome do .exe, um por linha)', (() => { const ta = h('textarea', { value: (o.apps || []).join('\n'), placeholder: 'spotify\ndiscord\nchrome' }); ta.addEventListener('input', () => { o.apps = ta.value.split(/\s*\n\s*/).map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 6); save(); }); return ta; })()),
          h('div', { class: 'mini', text: 'Os outros aparecem conforme tocam som.' }),
          E.st && E.st.mixerError ? h('div', { class: 'esp-note warn', text: 'O mixer não conseguiu falar com o áudio do Windows: ' + E.st.mixerError }) : null)));
        break;
      case 'net': {
        const run = h('button', { class: 'btn sm primary', style: { width: '100%', marginTop: '4px' }, text: 'Testar agora', onclick: async () => {
          run.disabled = true; run.textContent = 'Testando… (uns 20 s)';
          const r = await inv('esp:cmd', { n: 'net:test' }); run.disabled = false; run.textContent = 'Testar agora';
          if (r && r.ok && r.result) { const f = (v) => X.speedN(v, o.unit !== 'bytes').join(' '); toast('Download ' + f(r.result.down) + ' · Upload ' + f(r.result.up) + ' · Ping ' + r.result.ping + ' ms'); } else if (r && r.error) toast(r.error, true);
        } });
        body.append(sec('p-net', 'Teste de velocidade', tn, (b) => b.append(
          F('Unidade', seg([['bits', 'Mb/s'], ['bytes', 'MB/s']], o.unit || 'bits', (v) => { set('unit', v); drawInspector(); })),
          F('Testar sozinho', seg([[0, 'Só ao tocar'], [30, '30 min'], [60, '1 h'], [180, '3 h']], o.auto || 0, (v) => { set('auto', v); drawInspector(); })),
          run,
          h('div', { class: 'mini', text: 'Cada teste gasta algumas centenas de MB (servidores da Cloudflare). Se aparecer "Servidor limitou", espere o horário indicado.' }))));
        break;
      }
      case 'dash': {
        const lay = o.layout || 'quad'; const ws = X.dashWidgets(p);
        const sl = o.slots || (o.slots = ws.slice()); while (sl.length < 6) sl.push('none');
        // miniatura de cada modelo: o 1º espaço (destacado) é o maior quando o modelo tem um
        const mini = (L) => {
          const n = X.DASH_SLOTS[L[0]]; const cells = [];
          for (let i = 0; i < n; i++) { const st = { background: i === 0 ? 'var(--accent)' : 'rgba(255,255,255,.22)', borderRadius: '2px' }; if (i === 0 && L[4]) { st.gridColumn = L[4][0][0]; st.gridRow = L[4][0][1]; } cells.push(h('i', { style: st })); }
          return h('span', { class: 'art', style: { display: 'grid', gridTemplateColumns: L[2], gridTemplateRows: L[3], gap: '3px', padding: '4px' } }, cells);
        };
        body.append(sec('p-dash', 'Modelo', 'layers', (b) => b.append(h('div', { class: 'esp-tmpl' }, DASH_LAYOUTS.map((L) => h('button', { class: lay === L[0] ? 'on' : '', onclick: () => { set('layout', L[0]); drawInspector(); } }, mini(L), L[1]))))),
          sec('p-dash-w', 'O que cada espaço mostra', tn, (b) => {
            ws.forEach((w, i) => b.append(row('Espaço ' + (i + 1), i === 0 && (lay === 'left' || lay === 'top') ? 'O maior' : null, sel(DASH_WIDGETS, sl[i] || 'none', (v) => { sl[i] = v; save(); }))));
            b.append(row('Tocar abre a página completa', 'Relógio, clima e hardware, se a página existir', U.sw(o.links !== false, (v) => set('links', v))),
              h('div', { class: 'mini', text: 'Tocar em "Tocando agora" pausa ou continua a música; no Discord, liga e desliga o microfone.' }));
          }, { badge: ws.length + ' espaços' }));
        break;
      }
      case 'media': body.append(h('div', { class: 'esp-note', style: { margin: '12px 14px 0' }, text: 'Mostra o que toca no Windows (YouTube, Spotify, players).' })); break;
      case 'spotify': body.append(h('div', { class: 'esp-note', style: { margin: '12px 14px 0' }, text: 'Usa a conta do Spotify conectada em Ajustes › Música e Discord. Barra de baixo: Tocando, Playlists, Fila e Tocar em. Controlar a reprodução exige Premium.' })); break;
      case 'discord': body.append(h('div', { class: 'esp-note', style: { margin: '12px 14px 0' }, text: 'Usa a conexão do Discord de Ajustes › Música e Discord.' })); break;
      case 'battery': body.append(h('div', { class: 'esp-note', style: { margin: '12px 14px 0' }, text: 'Mostra os aparelhos sem fio que o app conhece, com o receptor ligado no PC. Hoje: fone MCHOSE V9 PRO e mouse E-YOOSO X-33 (com bateria, de 10 em 10%) e controle 8BitDo Ultimate 2C (só ligado ou desligado: ele não informa bateria). A bateria é lida a cada minuto.' })); break;
      default:
    }
    body.append(sec('p-page', 'Página', 'sliders', (b) => b.append(
      row('Pasta', 'Fica fora do deslize; abre por um botão "Ir para página"', U.sw(!!p.hidden, (v) => { p.hidden = v; save(); drawRail(); drawInspector(); })),
      row('Fundo próprio', null, color(p.bg, (c) => { p.bg = c; save(); }, true)))));
    if (p.hidden) body.append(folderSec(p));
  }
  // opções de pasta: botão Voltar, voltar sozinha e quem abre a pasta
  function openers(p) {
    const out = []; E.esp.pages.forEach((q, i) => (q.buttons || []).forEach((b, k) => { if (q !== p && b && b.action && b.action.type === 'page' && b.action.page === p.id) out.push({ i, k, q, b }); }));
    return out;
  }
  function folderSec(p) {
    const o = p.opts || (p.opts = {}); const grid = p.type === 'buttons' || p.type === 'apps'; const from = openers(p);
    const back = X.folderParent(E.esp, p); const backName = (E.esp.pages.find((q) => q.id === back) || {}).name;
    return sec('p-folder', 'Pasta', 'folder', (b) => {
      if (grid) b.append(
        row('Botão "Voltar" no topo', backName ? 'Volta para ' + backName : null, U.sw(o.back !== false, (v) => { o.back = v; save(); overlay(); })),
        row('Voltar sozinha', 'Depois de usar um botão da pasta', U.sw(!!o.autoBack, (v) => { o.autoBack = v; save(); })));
      else b.append(h('div', { class: 'mini', style: { marginTop: 0 }, text: 'Para sair desta pasta, deslize para o lado.' }));
      if (from.length) b.append(h('div', { class: 'mini', text: 'Abre por: ' + from.map((x) => '"' + (x.b.label || 'botão') + '" em ' + x.q.name).join(', ') }));
      else b.append(h('div', { class: 'esp-note warn', style: { marginTop: '8px' }, text: 'Nenhum botão abre esta pasta ainda.' }),
        h('button', { class: 'btn sm', style: { width: '100%', marginTop: '6px' }, text: '+ Criar botão que abre a pasta', onclick: () => addOpener(p) }));
    }, { sum: from.length ? from.length + ' botão' + (from.length > 1 ? 'ões' : '') : 'sem botão' });
  }
  // põe um botão de pasta no primeiro espaço livre de uma página visível de botões
  async function addOpener(p) {
    const i = E.esp.pages.findIndex((q) => !q.hidden && q.type === 'buttons' && (q.buttons || []).some((b) => !b));
    if (i < 0) return toast('Nenhuma página de botões com espaço livre', true);
    const q = E.esp.pages[i]; const k = q.buttons.findIndex((b) => !b);
    q.buttons[k] = Object.assign(newButton(), { label: p.name.slice(0, 20), color: '#FFD60A', icon: { type: 'glyph', value: 'folder' }, action: { type: 'page', page: p.id } });
    await saveReload(); toast('Botão criado em ' + q.name);
  }
  // cria uma pasta nova e faz o botão abrir ela
  async function newFolderFor(b) {
    if (E.esp.pages.length >= SPEC.PAGE_MAX) return toast('Máximo de ' + SPEC.PAGE_MAX + ' páginas', true);
    const name = (b.label && b.label !== 'Novo' ? b.label : 'Pasta').slice(0, 24);
    const f = { id: uid('e'), name, type: 'buttons', hidden: true, bg: '', opts: { back: true, autoBack: false }, buttons: [] };
    E.esp.pages.push(f); b.action = { type: 'page', page: f.id };
    if (b.icon.type === 'glyph' && b.icon.value === 'star') b.icon = { type: 'glyph', value: 'folder' };
    if (b.label === 'Novo') b.label = name;
    await saveReload(); toast('Pasta "' + name + '" criada');
  }

  // cantos (0 = quadrado). -1 = herda; `inherit` diz de quem
  function corners(o, inherit) {
    const own = o.radius >= 0; const st = E.esp.style; const pg = cur().type === 'apps' ? (cur().opts || {}).radius : -1;
    const from = own ? o.radius : pg >= 0 ? pg : st.radius >= 0 ? st.radius : SPEC.THEMES[E.esp.theme].radius;
    // o máximo é a metade do menor lado do botão (daí em diante já é um círculo)
    const po = cur().opts || {}; const ap = cur().type === 'apps'; const co = po.cols || (ap ? 4 : E.esp.grid.cols); const ro = po.rows || (ap ? 2 : E.esp.grid.rows);
    const max = Math.max(8, Math.min(40, Math.ceil(Math.min(313 / co - 5, 215 / ro - 5) / 2)));
    const rg = range(Math.min(from, max), 0, max, (n) => { o.radius = n; save(); }, ' px');
    if (!own) rg.addEventListener('change', () => drawInspector());   // ao soltar, mostra o botão que volta a herdar
    return row('Cantos', own ? '0 = quadrado' : inherit, h('span', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, rg,
      own ? h('button', { class: 'btn sm', text: inherit, onclick: () => { o.radius = -1; save(); drawInspector(); } }) : null));
  }
  const fills = (b) => b.icon.type === 'image' && ((b.style || {}).fill === 'on' || ((b.style || {}).fill !== 'off' && cur().type === 'apps' && !!(cur().opts || {}).fill));

  // botão selecionado
  function tilePreview(b) {
    const t = h('div', { class: 'esp-tile', style: { background: 'linear-gradient(180deg,' + b.color + ',' + b.color + 'cc)' } });
    if (b.icon.type === 'glyph') t.append(h('span', { class: 'ic', html: G(b.icon.value) }));
    else if (b.icon.type === 'emoji') t.append(h('span', { class: 'em', text: b.icon.value }));
    else t.append(h('img', { src: b.icon.value, class: fills(b) ? 'full' : '' }));
    if (b.showLabel !== false) t.append(h('small', { text: b.label }));
    return t;
  }
  function buttonTab(box, body) {
    const p = cur(); const b = btn(); b.style = b.style || { tile: 'auto' };
    const name = h('input', { class: 'esp-name', type: 'text', value: b.label, maxlength: 40, placeholder: 'Nome do botão' });
    const prev = tilePreview(b);
    name.addEventListener('input', () => { b.label = name.value; save(); const s = prev.querySelector('small'); if (s) s.textContent = b.label; });
    const back = () => { E.sel = -1; drawInspector(true); overlay(); };
    box.append(h('div', { class: 'esp-ihead' }, prev,
      h('div', { class: 'grow' }, name, h('small', {}, 'Botão ' + (E.sel + 1) + ' · ', h('a', { class: 'lnk', text: p.name, title: 'Voltar às opções da página', onclick: back }))),
      h('button', { class: 'esp-ibtn', title: 'Fechar (voltar à página)', html: '<svg viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8"/></svg>', onclick: back })), body);
    // ação
    const actName = (U.ACTIONS.find(([id]) => id === b.action.type) || [0, ''])[1];
    body.append(sec('b-act', 'Ação', 'bolt', (x) => {
      x.append(F('Ao tocar', sel(U.ACTIONS, b.action.type, (t) => { U.initAction(b.action, t); save(); drawInspector(); })));
      U.actionFields(b).forEach((f) => x.append(f));
      if (b.action.type === 'page') {
        const ti = E.esp.pages.findIndex((q) => q.id === b.action.page);
        x.append(h('div', { class: 'esp-btns', style: { marginTop: '6px' } },
          h('button', { class: 'btn sm', onclick: () => newFolderFor(b) }, h('span', { html: G('folder') }), 'Nova pasta'),
          ti >= 0 ? h('button', { class: 'btn sm', text: 'Editar "' + E.esp.pages[ti].name + '"', onclick: () => goPage(ti) }) : null));
      }
      if (b.action.type !== 'none' && b.action.type !== 'page') {
        x.append(row('Pedir confirmação', 'Bom para desligar/reiniciar', U.sw(!!b.confirm, (v) => { b.confirm = v; save(); })),
          row('Liga/desliga', 'Muda de cor a cada toque', U.sw(!!b.toggle, (v) => { b.toggle = v; save(); drawInspector(); })));
      }
      if (b.action.type !== 'none') {
        b.action2 = b.action2 || { type: 'none' };
        x.append(F('Ao segurar (toque longo)', sel([['none', 'Nenhuma']].concat(U.SIMPLE.filter(([id]) => id !== 'none')), b.action2.type, (t) => { U.initAction(b.action2, t); save(); drawInspector(); })));
        if (b.action2.type !== 'none') U.actionFields(b, b.action2).forEach((f) => x.append(f));
      }
    }, { sum: actName }));
    // ícone e cor
    body.append(sec('b-icon', 'Ícone e cor', 'star', (x) => {
      x.append(row('Mostrar o nome', null, U.sw(b.showLabel !== false, (v) => { b.showLabel = v; save(); drawInspector(); })));
      const tabs = seg([['glyph', 'Símbolos'], ['emoji', 'Emoji'], ['image', 'Imagem']], E.iconTab, (id) => { E.iconTab = id; drawInspector(); });
      const ib = h('div', { style: { marginTop: '8px' } });
      if (E.iconTab === 'glyph') ib.append(h('div', { class: 'glyph-grid' }, XD.GLYPH_LIST.map((g) => h('button', { class: 'gchip' + (b.icon.type === 'glyph' && b.icon.value === g ? ' on' : ''), title: XD.GLYPHS[g].l, html: G(g), onclick: () => { b.icon = { type: 'glyph', value: g }; save(); drawInspector(); } }))));
      else if (E.iconTab === 'emoji') { const em = h('input', { type: 'text', value: b.icon.type === 'emoji' ? b.icon.value : '', placeholder: 'Digite ou cole um emoji', maxlength: 8 }); em.addEventListener('input', () => { if (em.value) { b.icon = { type: 'emoji', value: em.value }; save(); } }); ib.append(em, h('div', { class: 'emoji-grid' }, U.EMOJIS.map((e) => h('button', { text: e, onclick: () => { b.icon = { type: 'emoji', value: e }; em.value = e; save(); drawInspector(); } })))); }
      else {
        const bar = h('div', { class: 'inline', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } }, b.icon.type === 'image' ? h('img', { class: 'imgprev', src: b.icon.value }) : null,
          h('button', { class: 'btn sm', text: 'Escolher imagem…', onclick: async () => { const d = await U.pickImage(); if (d) { b.icon = { type: 'image', value: d }; save(); drawInspector(); } } }));
        if (b.action.type === 'app' && b.action.path) bar.append(h('button', { class: 'btn sm', text: 'Ícone do programa', onclick: async () => { const r = await inv('app:describe', b.action.path); if (r && r.icon) { b.icon = { type: 'image', value: r.icon }; save(); drawInspector(); } else toast('Não consegui extrair o ícone', true); } }));
        if (b.action.type === 'url' && b.action.url) bar.append(h('button', { class: 'btn sm', text: 'Ícone do site', onclick: async () => { const d = await inv('icon:favicon', b.action.url); if (d) { b.icon = { type: 'image', value: d }; save(); drawInspector(); } else toast('Site sem ícone (ou sem internet)', true); } }));
        ib.append(bar);
        if (b.icon.type === 'image') ib.append(cur().type === 'apps'
          ? row('Ícone no botão inteiro', null, sel([['', 'Da página'], ['on', 'Sim'], ['off', 'Não']], b.style.fill || '', (v) => { b.style.fill = v; save(); drawInspector(); }))
          : row('Ícone no botão inteiro', null, U.sw(b.style.fill === 'on', (v) => { b.style.fill = v ? 'on' : ''; save(); drawInspector(); })));
      }
      x.append(tabs, ib, F('Cor do botão', U.swatches(b.color, (c) => { b.color = c; save(); drawInspector(); })));
    }));
    // estado vindo do PC
    const stName = b.stateFrom ? (STATES.find(([id]) => id === b.stateFrom) || [0, ''])[1] : (b.toggle ? 'Liga/desliga' : 'Nenhum');
    body.append(sec('b-state', 'Estado', 'refresh', (x) => {
      x.append(F('Muda conforme o PC', sel(STATES, b.stateFrom || '', (v) => { b.stateFrom = v; save(); drawInspector(); })));
      if (b.stateFrom || b.toggle) {
        const l2 = h('input', { type: 'text', value: b.label2 || '', placeholder: 'Nome quando ativo (ex.: Mutado)' }); l2.addEventListener('input', () => { b.label2 = l2.value; save(); });
        x.append(F('Quando ativo', l2, U.swatches(b.color2 || '#30D158', (c) => { b.color2 = c; save(); drawInspector(); })),
          F('Símbolo quando ativo', sel([['', 'O mesmo']].concat(XD.GLYPH_LIST.map((g) => [g, XD.GLYPHS[g].l])), b.icon2 || '', (v) => { b.icon2 = v; save(); })));
      }
    }, { closed: true, sum: stName }));
    // visual do botão
    const st = b.style; const custom = (st.tile && st.tile !== 'auto') || st.iconSize || st.labelSize || st.textColor || st.iconColor || st.radius >= 0;
    body.append(sec('b-style', 'Estilo avançado', 'pen', (x) => x.append(
      row('Estilo', null, sel([['auto', 'Do tema'], ['solid', 'Sólido'], ['gradient', 'Degradê'], ['outline', 'Contorno']], st.tile || 'auto', (v) => { st.tile = v; save(); })),
      corners(st, p.type === 'apps' ? 'Da página' : 'Do tema'),
      row('Tamanho do ícone', null, sel([['', 'Do tema'], ['sm', 'Pequeno'], ['md', 'Médio'], ['lg', 'Grande']], st.iconSize || '', (v) => { st.iconSize = v; save(); })),
      row('Tamanho do nome', null, sel([['', 'Do tema'], ['sm', 'Pequeno'], ['md', 'Médio'], ['lg', 'Grande']], st.labelSize || '', (v) => { st.labelSize = v; save(); })),
      row('Cor do texto', null, color(st.textColor, (c) => { st.textColor = c; save(); }, true)),
      row('Cor do símbolo', null, color(st.iconColor, (c) => { st.iconColor = c; save(); }, true))), { closed: true, sum: custom ? 'Personalizado' : 'Do tema' }));
    if (b.protect) body.append(h('div', { class: 'esp-note warn', style: { margin: '12px 14px 0' }, text: 'Este botão pede PIN no celular. Na placa ele não funciona (não há teclado).' }));
    const canTest = b.action.type !== 'none' && b.action.type !== 'page';
    box.append(h('div', { class: 'esp-foot' },
      h('button', { class: 'btn', disabled: !canTest, onclick: async () => { const r = await inv('action:test', b.action); toast(r.ok ? 'Executado ✓' : r.error, !r.ok); } }, h('span', { html: G('play') }), 'Testar no PC'),
      h('button', { class: 'btn danger', onclick: () => { p.buttons[E.sel] = null; E.sel = -1; save(); drawInspector(true); overlay(); } }, h('span', { html: G('trash') }), 'Remover')));
  }

  // ---------- abas de configuração (tela inteira, em cartões) ----------
  function card(title, glyph, colorHex, ...kids) { return h('section', { class: 'esp-card' }, h('h3', {}, badge(glyph, colorHex), title), ...kids); }
  function drawSettings(refresh) {
    const box = $('esp-set'); if (!box) return;
    if (E.view === 'conn') { drawConnTab(box, refresh); return; }
    if (refresh) return;
    const top = box.scrollTop; box.textContent = '';
    ({ look: lookTab, board: boardTab, more: moreTab })[E.view](box);
    const cols = CARD_COLS[E.view];
    if (cols) for (const c of box.children) { const t = c.querySelector('h3'); const n = t && cols[t.textContent.trim()]; if (n) c.dataset.col = n; }
    packCards(box); box.scrollTop = top;
  }
  // coluna fixa de cada cartão quando cabem 3 colunas (pelo título); mais estreito, o mural encaixa sozinho
  const CARD_COLS = {
    board: { 'Tela': 1, 'Tela de descanso': 1, 'Abertura': 2, 'Agenda de brilho': 2, 'Vídeo de descanso': 2, 'Manutenção': 2, 'Som e LED': 3, 'Sem o PC': 3 }
  };
  // mural dos cartões: cada um ocupa as linhas de 4px que a sua altura pede (ver .esp1-set no CSS);
  // muda sozinho quando um cartão cresce ou a janela muda de largura
  let packRO = null;
  function packCards(box) {
    if (packRO) packRO.disconnect();
    const span = (c) => { const ht = c.getBoundingClientRect().height; if (ht) c.style.gridRowEnd = 'span ' + Math.max(1, Math.ceil((ht + 14) / 4)); };
    const place = () => {
      const n = getComputedStyle(box).gridTemplateColumns.split(' ').filter(Boolean).length;
      for (const c of box.children) c.style.gridColumn = n >= 3 && c.dataset.col ? c.dataset.col : '';
    };
    packRO = new ResizeObserver((ents) => ents.forEach((e) => (e.target === box ? place() : span(e.target))));
    place(); for (const c of box.children) { span(c); packRO.observe(c); }
    packRO.observe(box);
  }

  // visual geral
  function lookTab(box) {
    const e = E.esp; const st = e.style; const ss = e.status;
    box.append(card('Tema', 'eye', '#BF5AF2', h('div', { class: 'esp-themes' }, Object.keys(SPEC.THEMES).map((k) => {
      const t = SPEC.THEMES[k];
      return h('button', { class: 'esp-theme' + (e.theme === k ? ' on' : ''), onclick: () => { e.theme = k; save(); drawSettings(); } },
        h('div', { class: 'pv', style: { background: t.bg } }, [t.accent, t.ok, t.warn].map((c) => h('i', { style: { background: t.tile === 'outline' ? 'transparent' : c, boxShadow: t.tile === 'outline' ? 'inset 0 0 0 1.5px ' + c : 'none' } }))), t.name);
    }))));
    box.append(card('Cores e botões', 'pen', '#FF375F',
      row('Cor de destaque', null, color(st.accent, (c) => { st.accent = c; save(); }, true)),
      row('Fundo', null, color(st.bg, (c) => { st.bg = c; st.bg2 = c; save(); }, true)),
      row('Texto', null, color(st.text, (c) => { st.text = c; save(); }, true)),
      row('Estilo dos botões', null, sel([['auto', 'Do tema'], ['solid', 'Sólido'], ['gradient', 'Degradê'], ['outline', 'Contorno']], st.tile, (v) => { st.tile = v; save(); })),
      row('Cantos', st.radius < 0 ? 'Do tema' : null, h('span', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, range(st.radius < 0 ? SPEC.THEMES[e.theme].radius : st.radius, 0, 24, (n) => { st.radius = n; save(); }, ' px'), st.radius >= 0 ? h('button', { class: 'btn sm', text: 'Do tema', onclick: () => { st.radius = -1; save(); drawSettings(); } }) : null)),
      row('Tamanho dos ícones', null, seg([['sm', 'P'], ['md', 'M'], ['lg', 'G']], st.iconSize, (v) => { st.iconSize = v; save(); drawSettings(); })),
      row('Tamanho dos nomes', null, seg([['sm', 'P'], ['md', 'M'], ['lg', 'G']], st.labelSize, (v) => { st.labelSize = v; save(); drawSettings(); })),
      row('Mostrar nomes', null, U.sw(st.labels !== false, (v) => { st.labels = v; save(); }))));
    box.append(card('Grade e páginas', 'grid', '#0A84FF',
      row('Colunas', 'Grade geral das páginas de botões', num(e.grid.cols, 1, 5, (n) => { e.grid.cols = n; saveReload(); })),
      row('Linhas', null, num(e.grid.rows, 1, 4, (n) => { e.grid.rows = n; saveReload(); })),
      row('Pontinhos das páginas', null, U.sw(st.dots !== false, (v) => { st.dots = v; save(); })),
      F('Transição', seg([['slide', 'Deslizar'], ['fade', 'Esmaecer'], ['none', 'Nenhuma']], e.transition, (v) => { e.transition = v; save(); drawSettings(); }))));
    box.append(card('Barra de status (topo)', 'layers', '#8E8E93',
      row('Mostrar', null, U.sw(ss.on !== false, (v) => { ss.on = v; save(); })),
      row('Esquerda', null, sel(STATUS_ITEMS, ss.left, (v) => { ss.left = v; save(); })),
      row('Centro', null, sel(STATUS_ITEMS, ss.center, (v) => { ss.center = v; save(); })),
      row('Direita', null, sel(STATUS_ITEMS, ss.right, (v) => { ss.right = v; save(); }))));
  }

  // ajustes da placa
  function boardTab(box) {
    const b = E.esp.board; const sv = E.esp.saver; const on = E.st && E.st.link.status === 'connected';
    box.append(card('Tela', 'bulb', '#FFD60A',
      row('Brilho', null, range(b.brightness, 5, 100, (v) => { b.brightness = v; save(); })),
      row('Brilho automático', 'Usa o sensor de luz (LDR) da placa', U.sw(b.ldr, (v) => { b.ldr = v; save(); })),
      row('Girar 180°', 'Se a placa ficar de ponta-cabeça', U.sw(!!b.rotate, (v) => { b.rotate = v; save(); }))));
    box.append(vidCard('intro'));
    box.append(schedCard(b));
    const setSv = (k, redraw) => (v) => { sv[k] = v; save(); if (redraw) drawSettings(); };
    const analog = sv.clock === 'analog' || sv.clock === 'minimal';
    box.append(card('Tela de descanso', 'clock', '#22D3EE',
      row('Ligar', null, U.sw(sv.on, setSv('on', true))),
      sv.on ? [
        h('div', { class: 'esp-svpv' }, saverPreview(), h('div', { class: 'mini', text: sv.mode === 'off' ? 'A tela fica apagada' : 'Prévia ao vivo, já com o brilho do descanso' })),
        row('Depois de (min)', null, num(sv.after, 1, 240, setSv('after'))),
        F('Modo', seg([['clock', 'Relógio'], ['dim', 'Escuro'], ['off', 'Apagada']], sv.mode, setSv('mode', true))),
        ...(sv.mode === 'clock' ? [
          F('Estilo do relógio', seg([['digital', 'Digital'], ['seconds', 'Com segundos'], ['analog', 'Analógico'], ['minimal', 'Minimalista']], sv.clock, setSv('clock', true))),
          analog ? null : F('Formato', seg([['24', '24 horas'], ['12', '12 horas (AM/PM)']], sv.h24 === false ? '12' : '24', (v) => { sv.h24 = v === '24'; save(); })),
          F('Cor do relógio', seg([['accent', 'Tema'], ['white', 'Branco'], ['soft', 'Cinza suave'], ['custom', 'Escolher']], sv.color, setSv('color', true))),
          sv.color === 'custom' ? row('Cor', null, color(sv.custom, setSv('custom'))) : null,
          row('Mostrar a data', null, U.sw(sv.date !== false, setSv('date'))),
          row('Mostrar a temperatura', 'Quando houver clima', U.sw(!!sv.temp, setSv('temp'))),
          F('Movimento', seg([['off', 'Parado'], ['jump', 'A cada 30 s'], ['bounce', 'Quicando (DVD)']], sv.move, setSv('move', true))),
          ...(sv.move === 'bounce' ? [
            row('Velocidade', null, range(sv.speed, 1, SPEC.BOUNCE_MAX, setSv('speed'), '')),
            row('Trocar de cor ao bater', 'Uma cor nova a cada batida na borda', U.sw(!!sv.hue, setSv('hue'))),
            on && E.st.link.board && E.st.link.board.fw < 18 ? h('div', { class: 'esp-note warn', text: 'Precisa do firmware v18: atualize em Conexão. Até lá o relógio só muda de lugar a cada 30 s.' }) : null
          ] : [])
        ] : []),
        sv.mode !== 'off' ? row('Brilho no descanso', null, range(sv.level, 1, 100, setSv('level'))) : null,
        h('div', { class: 'esp-btns' }, h('button', { class: 'btn sm', text: 'Ver na placa virtual', onclick: () => { setView('pages'); if (E.dev) { E.dev.idleAt = Date.now(); E.dev.startSaverNow(); overlay(); } } }))
      ] : null));
    box.append(vidCard('susp'));
    box.append(card('Som e LED', 'volup', '#FF9F0A',
      row('Clique ao tocar', 'Pelo alto-falante da placa', U.sw(b.click, (v) => { b.click = v; save(); drawSettings(); })),
      b.click ? row('Volume do clique', null, range(b.volume, 0, 100, (v) => { b.volume = v; save(); })) : null,
      row('LED RGB de status', 'Verde conectada · azul Wi‑Fi · vermelho sem PC', U.sw(b.led, (v) => { b.led = v; save(); drawSettings(); })),
      b.led ? row('Brilho do LED', on && E.st.link.board && E.st.link.board.fw < 13 ? 'Precisa do firmware v13: atualize em Conexão' : 'Vale também para os alertas', range(b.ledLevel, 1, 100, (v) => { b.ledLevel = v; save(); })) : null));
    const off = E.esp.offline; const setOff = (k, redraw) => (v) => { off[k] = v; save(); if (redraw) drawSettings(); };
    const macIn = h('input', { type: 'text', value: off.mac || '', placeholder: 'AA:BB:CC:DD:EE:FF', maxlength: 17, style: { width: '150px', fontFamily: 'monospace' } });
    macIn.addEventListener('change', () => {
      const v = macIn.value.trim().toUpperCase().replace(/-/g, ':');
      if (v && !/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(v)) { toast('Endereço inválido. Use o formato AA:BB:CC:DD:EE:FF', true); macIn.value = off.mac || ''; return; }
      off.mac = v; macIn.value = v; save();
    });
    const detect = async (quiet) => { const r = await inv('esp:pcMac'); if (r && r.mac) { off.mac = r.mac; macIn.value = r.mac; save(); if (!quiet) toast('Placa de rede encontrada: ' + r.mac); } else if (!quiet) toast('Não achei a placa de rede do PC', true); };
    if (off.wake !== false && !off.mac) detect(true);
    box.append(card('Sem o PC', 'wifi', '#30D158',
      E.esp.wifi.ssid ? null : h('div', { class: 'esp-note warn', style: { marginBottom: '8px' } }, 'A placa não tem Wi-Fi configurado. Sem ele, ela perde a hora quando falta energia e não busca o clima. ', h('a', { class: 'lnk', text: 'Configurar', onclick: () => setView('conn') })),
      row('Clima pela internet', 'PC desligado: a placa busca o clima sozinha pelo Wi‑Fi', U.sw(off.on, setOff('on', true))),
      off.on ? row('Previsão dos próximos 3 dias', null, U.sw(off.forecast !== false, setOff('forecast'))) : null,
      F('Relógio', seg([['digital', 'Digital'], ['analog', 'Analógico']], off.clock, setOff('clock'))),
      row('Há quanto tempo o PC está desligado', null, U.sw(off.since !== false, setOff('since'))),
      row('Tela de descanso também sem o PC', sv.on ? 'Depois de ' + sv.after + ' min sem toque' : 'Ligue a tela de descanso acima', U.sw(off.saver !== false, setOff('saver'))),
      row('Botão "Ligar o PC"', 'Liga o PC pela rede (Wake-on-LAN)', U.sw(off.wake !== false, setOff('wake', true))),
      off.wake !== false ? [
        row('Placa de rede do PC', 'Endereço MAC', h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, macIn, h('button', { class: 'btn sm', text: 'Detectar', onclick: () => detect(false) }))),
        h('div', { class: 'mini', text: 'Para funcionar, ative o Wake-on-LAN na BIOS e nas propriedades da placa de rede do Windows. Em geral só funciona com o PC no cabo de rede, e a placa precisa estar no Wi‑Fi.' })
      ] : null,
      h('div', { class: 'esp-btns' }, h('button', { class: 'btn sm', text: E.offline ? 'Voltar ao normal na placa virtual' : 'Ver na placa virtual', onclick: () => { E.offline = !E.offline; if (E.dev) E.dev.setOffline(E.offline); drawTools(); overlay(); drawSettings(); } }))));
    box.append(card('Manutenção', 'refresh', '#8E8E93',
      h('div', { class: 'esp-btns' },
        h('button', { class: 'btn sm', text: 'Calibrar toque', disabled: !on, onclick: () => { inv('esp:calibrate'); toast('Toque nos alvos que aparecem na placa'); } }),
        h('button', { class: 'btn sm', text: 'Reiniciar placa', disabled: !on, onclick: () => inv('esp:reboot') }),
        h('button', { class: 'btn sm', text: 'Reenviar tudo', disabled: !on, onclick: async () => { const r = await inv('esp:resync'); toast(r.ok ? 'Reenviado ✓' : r.error, !r.ok); } })),
      on ? null : h('div', { class: 'mini', text: 'Disponível com a placa conectada.' })));
  }

  // ---------- vídeos da placa: abertura (ao ligar / PC conectou) e vídeo de descanso (quando a tela de descanso começa) ----------
  // O vídeo é convertido aqui em quadros JPEG 320x240 (o navegador do app decodifica webm/mp4); a placa só desenha os quadros.
  // Os dois dividem o mesmo espaço na placa (SPEC.INTRO_MAX).
  const XI = X.intro;
  const VID = {
    intro: { title: 'Abertura', glyph: 'video', color: '#FF375F', def: 6,
      desc: 'Um vídeo curto que a placa toca ao ligar, no estilo da abertura do Steam Deck. Um toque na tela pula.',
      none: 'Aceita .webm (formato das aberturas do Steam Deck) e .mp4. Use vídeos seus ou que você tenha direito de usar.' },
    susp: { title: 'Vídeo de descanso', glyph: 'moon', color: '#5E5CE6', def: 4,
      desc: 'Toca quando a tela de descanso começa, como o vídeo de suspensão do Steam Deck. Depois vem o descanso escolhido abaixo (ou o vídeo repete). Um toque pula e acorda a placa.',
      none: 'Aceita .webm (os "suspend videos" do Steam Deck Repo) e .mp4. Use vídeos seus ou que você tenha direito de usar.' }
  };
  const VS = { intro: { bin: null, info: null, loaded: false, draft: null, busy: '' }, susp: { bin: null, info: null, loaded: false, draft: null, busy: '' } };
  const IN = { sim: null, simT: 0, playT: 0 };   // prévia e placa virtual
  const other = (k) => (k === 'susp' ? 'intro' : 'susp');
  const budget = (k) => SPEC.INTRO_MAX - (VS[other(k)].bin ? VS[other(k)].bin.length : 0);   // espaço que sobra para este vídeo
  async function vidLoad(k) {
    const S = VS[k]; if (S.loaded) return; S.loaded = true;
    try { const r = await inv('esp:intro-get', { k }); S.bin = r ? new Uint8Array(r) : null; S.info = S.bin ? XI.parse(S.bin) : null; } catch (_) { S.bin = null; S.info = null; }
    if (E.view === 'board') drawSettings();
  }
  const secs = (ms) => (ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' s';
  function vidPick(k) {
    const inp = h('input', { type: 'file', accept: 'video/*,.webm,.mp4,.mov,.mkv' });
    inp.addEventListener('change', () => {
      const file = inp.files && inp.files[0]; if (!file) return;
      const url = URL.createObjectURL(file); const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; v.src = url;
      v.onloadedmetadata = () => {
        const dur = Number.isFinite(v.duration) ? v.duration : 0;
        if (!dur) { URL.revokeObjectURL(url); toast('Não consegui ler a duração desse vídeo', true); return; }
        const S = VS[k]; if (S.draft) URL.revokeObjectURL(S.draft.url);
        S.draft = { name: file.name.slice(0, 80), url, dur, start: 0, end: Math.min(dur, VID[k].def), fps: E.esp[k].fps || 12, fit: E.esp[k].fit || 'cover', w: v.videoWidth, h: v.videoHeight };
        drawSettings();
      };
      v.onerror = () => { URL.revokeObjectURL(url); toast('Esse formato de vídeo não abriu. Tente .webm ou .mp4', true); };
    });
    inp.click();
  }
  function seekTo(v, t) {
    return new Promise((res) => { let done = false; const fin = () => { if (!done) { done = true; v.removeEventListener('seeked', fin); res(); } }; v.addEventListener('seeked', fin); setTimeout(fin, 2000); v.currentTime = t; });
  }
  function drawFit(g, v, fit) {
    const W = SPEC.W; const H = SPEC.H; const vw = v.videoWidth || W; const vh = v.videoHeight || H;
    const k = fit === 'contain' ? Math.min(W / vw, H / vh) : Math.max(W / vw, H / vh);
    const dw = vw * k; const dh = vh * k;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
    g.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }
  async function vidConvert(k) {
    const S = VS[k]; const d = S.draft; if (!d || S.busy) return;
    const len = d.end - d.start; if (len < 0.3) return toast('O trecho precisa ter pelo menos 0,3 s', true);
    const n = Math.max(1, Math.round(len * d.fps)); if (n > 1000) return toast('Trecho longo demais', true);
    const max = budget(k);
    if (max < 32 * 1024) return toast('Sem espaço: ' + (k === 'susp' ? 'a abertura' : 'o vídeo de descanso') + ' já ocupa quase toda a memória. Remova ou encurte ele.', true);
    const step = (msg) => { S.busy = msg; const el = $('esp-vid-busy-' + k); if (el) el.textContent = msg; };
    step('Abrindo o vídeo…'); drawSettings();
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = d.url;
    try {
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('Não consegui abrir o vídeo')); });
      const cv = new OffscreenCanvas(SPEC.W, SPEC.H); const g = cv.getContext('2d');
      const shots = [];
      for (let i = 0; i < n; i++) {
        await seekTo(v, Math.min(d.dur - 0.01, d.start + i / d.fps)); drawFit(g, v, d.fit);
        shots.push(cv.transferToImageBitmap());
        if (i % 4 === 0) step('Lendo quadros ' + (i + 1) + ' de ' + n);
      }
      // a maior qualidade que cabe no espaço que sobra
      const head = 16 + (n + 1) * 4; let frames = null; let total = 0;
      for (const q of [0.82, 0.72, 0.62, 0.52, 0.44, 0.36, 0.3]) {
        step('Compactando (qualidade ' + Math.round(q * 100) + '%)…');
        const out = []; total = head;
        for (const bm of shots) {
          g.drawImage(bm, 0, 0);
          const b = new Uint8Array(await (await cv.convertToBlob({ type: 'image/jpeg', quality: q })).arrayBuffer());
          out.push(b); total += b.length; if (total > max) break;
        }
        if (total <= max) { frames = out; break; }
      }
      shots.forEach((bm) => bm.close());
      if (!frames) {
        const fit = Math.max(0.5, Math.floor(len * max / total * 10) / 10);
        toast('Não coube na placa. Corte o trecho para uns ' + fit.toLocaleString('pt-BR') + ' s ou use menos quadros por segundo.', true); return;
      }
      const bin = XI.build(frames, d.fps);
      step('Salvando…');
      const r = await inv('esp:intro-save', { k, bin }); if (!r.ok) { toast(r.error || 'Não consegui salvar', true); return; }
      S.bin = bin; S.info = XI.parse(bin);
      Object.assign(E.esp[k], { on: true, name: d.name, frames: n, fps: d.fps, fit: d.fit, kb: Math.round(bin.length / 1024) });
      URL.revokeObjectURL(d.url); S.draft = null;
      await flush(); E.esp = await inv('esp:save', E.esp);
      const on = E.st && E.st.link.status === 'connected';
      step('Enviando para a placa…'); await apply(true);
      toast(on ? VID[k].title + ' enviado para a placa ✓' : VID[k].title + ' salvo. Vai para a placa assim que ela conectar.');
    } catch (e) { toast(e.message || 'Falhou', true); } finally { S.busy = ''; v.removeAttribute('src'); v.load(); drawSettings(); }
  }
  async function vidRemove(k) {
    const S = VS[k]; if (S.busy) return;
    const r = await inv('esp:intro-save', { k, bin: null }); if (!r.ok) return toast(r.error || 'Falhou', true);
    S.bin = null; S.info = null; Object.assign(E.esp[k], { name: '', frames: 0, kb: 0 });
    await flush(); E.esp = await inv('esp:save', E.esp); drawSettings(); apply(true);
  }
  // toca os mesmos quadros que vão para a placa, no tempo da placa (atrasou, pula quadro); onEnd no fim
  function vidPlay(k, cv, slot, onEnd) {
    clearTimeout(IN[slot]); const S = VS[k]; if (!S.bin || !S.info || !cv) return;
    const bin = S.bin; const info = S.info; const g = cv.getContext('2d'); const t0 = performance.now(); let last = -1;
    const tickP = async () => {
      if (!cv.isConnected || S.bin !== bin) return;
      const i = Math.floor((performance.now() - t0) * info.fps / 1000);
      if (i >= info.n) { if (onEnd) onEnd(); return; }
      if (i !== last) { last = i; try { const bm = await createImageBitmap(new Blob([XI.frame(bin, info, i)], { type: 'image/jpeg' })); g.drawImage(bm, 0, 0); bm.close(); } catch (_) { /* */ } }
      IN[slot] = setTimeout(tickP, 8);
    };
    tickP();
  }
  // na placa virtual: tela por cima do simulador, um toque pula e o toque não chega na página (como na placa).
  // O de descanso termina na tela de descanso (ou repete, se marcado), como na placa.
  function introSimStop() { clearTimeout(IN.simT); if (IN.sim) { IN.sim.remove(); IN.sim = null; } if (E.dev) E.dev.dirty = true; }
  function vidSim(k, stay) {
    if (!VS[k].bin) return;
    if (!stay) setView('pages');
    const base = $('esp-cv'); const bez = base && base.parentElement; if (!bez) return;
    introSimStop();
    const cv = h('canvas', { class: 'esp-intro-sim', width: SPEC.W, height: SPEC.H, title: 'Toque para pular', style: { width: base.style.width, height: base.style.height } });
    const wake = () => { if (k === 'susp' && E.dev) { E.dev.saver = false; E.dev.idleAt = Date.now(); } };
    cv.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
    cv.addEventListener('pointerup', (e) => { e.preventDefault(); e.stopPropagation(); introSimStop(); wake(); overlay(); });
    bez.append(cv); IN.sim = cv;
    const end = () => {
      if (k === 'susp' && E.esp.susp.loop) { vidPlay(k, cv, 'simT', end); return; }
      introSimStop(); if (k === 'susp' && E.dev && E.esp.saver.on && !E.dev.saver) { E.dev.startSaverNow(); E.wasSaver = true; } overlay();
    };
    vidPlay(k, cv, 'simT', end);
  }
  function vidCard(k) {
    vidLoad(k);
    const V = VID[k]; const S = VS[k]; const it = E.esp[k]; const d = S.draft; const on = E.st && E.st.link.status === 'connected';
    const set = (key, redraw) => (v) => { it[key] = v; save(); if (redraw) drawSettings(); };
    const kids = [h('div', { class: 'mini', style: { marginTop: '-4px', marginBottom: '10px' }, text: V.desc })];
    const space = 'Os dois vídeos (abertura e descanso) dividem ' + Math.round(SPEC.INTRO_MAX / 1024) + ' KB na placa. Para este sobram ' + Math.round(budget(k) / 1024) + ' KB.';
    if (d) {
      const n = Math.max(1, Math.round((d.end - d.start) * d.fps));
      const t = (val, onSet) => { const i = h('input', { type: 'number', min: 0, max: Math.floor(d.dur * 10) / 10, step: 0.1, value: Math.round(val * 10) / 10, style: { width: '80px' } }); i.addEventListener('change', () => { const x = Number(i.value); if (Number.isFinite(x)) onSet(Math.max(0, Math.min(d.dur, x))); drawSettings(); }); return i; };
      const pv = h('video', { class: 'esp-vid', src: d.url, muted: true, autoplay: true, loop: true, style: { objectFit: d.fit === 'contain' ? 'contain' : 'cover' } });
      pv.muted = true; pv.addEventListener('timeupdate', () => { if (pv.currentTime < d.start || pv.currentTime > d.end) pv.currentTime = d.start; });
      kids.push(pv,
        row('Vídeo', d.w + '×' + d.h + ' · ' + secs(d.dur * 1000), h('span', { class: 'mini', text: d.name })),
        row('Começa em (s)', null, t(d.start, (x) => { d.start = Math.min(x, d.end - 0.3); })),
        row('Termina em (s)', 'Trecho de ' + secs((d.end - d.start) * 1000) + ' · ' + n + ' quadros', t(d.end, (x) => { d.end = Math.max(x, d.start + 0.3); })),
        F('Quadros por segundo', seg(SPEC.INTRO_FPS.map((f) => [f, f + ' fps']), d.fps, (v) => { d.fps = Number(v); drawSettings(); })),
        F('Enquadrar', seg([['cover', 'Preencher a tela'], ['contain', 'Vídeo inteiro (faixas pretas)']], d.fit, (v) => { d.fit = v; drawSettings(); })),
        h('div', { class: 'mini', text: space + ' A qualidade é ajustada sozinha para caber.' }),
        S.busy ? h('div', { class: 'esp-note', id: 'esp-vid-busy-' + k, style: { marginTop: '8px' }, text: S.busy }) : null,
        h('div', { class: 'esp-btns' },
          h('button', { class: 'btn sm', disabled: !!S.busy, text: 'Converter e salvar', onclick: () => vidConvert(k) }),
          h('button', { class: 'btn sm', disabled: !!S.busy, text: 'Cancelar', onclick: () => { URL.revokeObjectURL(d.url); S.draft = null; drawSettings(); } })));
      return card(V.title, V.glyph, V.color, ...kids);
    }
    if (S.info) {
      const cv = h('canvas', { class: 'esp-vid', width: SPEC.W, height: SPEC.H, style: { cursor: 'pointer' }, title: 'Tocar a prévia', onclick: () => vidPlay(k, cv, 'playT') });
      setTimeout(() => vidPlay(k, cv, 'playT'), 50);
      kids.push(cv,
        h('div', { class: 'mini', style: { marginBottom: '8px' }, text: (it.name || V.title) + ' · ' + S.info.n + ' quadros · ' + secs(S.info.ms) + ' · ' + Math.round(S.info.size / 1024) + ' KB' }),
        row('Ligar', null, U.sw(it.on, set('on', true))),
        it.on && k === 'intro' ? [row('Ao ligar a placa', null, U.sw(it.boot, set('boot'))),
          row('Quando o PC conectar', 'Ex.: ao ligar o PC com a placa já ligada', U.sw(it.pc, set('pc')))] : null,
        it.on && k === 'susp' ? [F('Depois do vídeo', seg([['saver', 'Tela de descanso'], ['loop', 'Repetir o vídeo']], it.loop ? 'loop' : 'saver', (v) => { it.loop = v === 'loop'; save(); drawSettings(); })),
          E.esp.saver.on ? null : h('div', { class: 'esp-note warn', style: { marginTop: '6px' }, text: 'A tela de descanso está desligada: ligue ela no cartão acima para o vídeo tocar.' })] : null,
        h('div', { class: 'esp-btns' },
          h('button', { class: 'btn sm', text: 'Prévia', onclick: () => vidPlay(k, cv, 'playT') }),
          h('button', { class: 'btn sm', text: 'Ver na placa virtual', onclick: () => vidSim(k) }),
          h('button', { class: 'btn sm', text: 'Tocar na placa', disabled: !on, onclick: async () => { const r = await inv('esp:intro-play', { k }); if (!r.ok) toast(r.error, true); } }),
          h('button', { class: 'btn sm', text: 'Trocar vídeo…', onclick: () => vidPick(k) }),
          h('button', { class: 'btn sm danger', text: 'Remover', onclick: () => vidRemove(k) })),
        h('div', { class: 'mini', text: 'As opções vão para a placa ao Aplicar. "Tocar na placa" usa o que já está gravado nela.' }));
      return card(V.title, V.glyph, V.color, ...kids);
    }
    kids.push(h('div', { class: 'esp-btns' }, h('button', { class: 'btn sm', text: S.loaded ? 'Escolher vídeo…' : 'Carregando…', disabled: !S.loaded, onclick: () => vidPick(k) })),
      h('div', { class: 'mini', text: V.none + ' ' + space }));
    return card(V.title, V.glyph, V.color, ...kids);
  }

  // agenda de brilho: vários horários, cada um com dias e brilho; vale o primeiro da lista que bater
  const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  function timeIn(m, onSet) { const i = h('input', { type: 'time', value: hhmm(m), style: { width: '92px' } }); i.addEventListener('change', () => { const [H, M] = i.value.split(':').map(Number); if (Number.isFinite(H) && Number.isFinite(M)) onSet(H * 60 + M); }); return i; }
  function daysPick(days, onSet) {
    return h('div', { class: 'esp-days' }, DAYS.map(([l, full], i) => h('button', { class: (days >> i) & 1 ? 'on' : '', text: l, title: full, onclick: () => { const v = days ^ (1 << i); if (v) onSet(v); } })),
      h('button', { class: 'pre', text: 'Todos', onclick: () => onSet(127) }), h('button', { class: 'pre', text: 'Seg–Sex', onclick: () => onSet(62) }), h('button', { class: 'pre', text: 'Fim de semana', onclick: () => onSet(65) }));
  }
  function schedCard(b) {
    const sc = b.sched; const items = sc.items; const re = () => { save(); drawSettings(); };
    const list = h('div', { class: 'esp-sched' });
    items.forEach((x, i) => list.append(h('div', { class: 'it' },
      h('div', { class: 'top' }, h('span', { class: 'n', text: String(i + 1) }), 'Das', timeIn(x.from, (v) => { x.from = v; save(); }), 'até', timeIn(x.to, (v) => { x.to = v; save(); }),
        h('span', { class: 'spacer' }), h('button', { class: 'btn sm danger', text: '✕', title: 'Remover', onclick: () => { items.splice(i, 1); re(); } })),
      daysPick(x.days, (v) => { x.days = v; re(); }),
      row('Brilho', null, range(x.level, 1, 100, (v) => { x.level = v; save(); })))));
    if (!items.length) list.append(h('div', { class: 'mini', style: { marginBottom: '8px' }, text: 'Nenhum horário ainda.' }));
    return card('Agenda de brilho', 'moon', '#5E5CE6',
      row('Usar a agenda', 'Fora dos horários vale o brilho da Tela', U.sw(sc.on, (v) => { sc.on = v; if (v && !items.length) items.push({ from: 1320, to: 420, level: 15, days: 127 }); re(); })),
      sc.on ? [list,
        h('div', { class: 'esp-btns' }, h('button', { class: 'btn sm', disabled: items.length >= 6, text: '+ Adicionar horário', onclick: () => { const last = items[items.length - 1]; items.push({ from: last ? last.to : 480, to: last ? (last.to + 240) % 1440 : 1080, level: 60, days: 127 }); re(); } })),
        h('div', { class: 'mini', text: 'Pode ser mais claro ou mais escuro que o normal. Horário que passa da meia-noite (ex.: 22:00 até 07:00) conta para o dia em que começa. Se dois horários baterem, vale o de cima.' })] : null);
  }

  // alertas: medida passou do limite por um tempo -> LED piscando, bipe, aviso na tela e/ou abrir uma página
  function alertsCard(e) {
    const al = e.alerts; const items = al.items; const re = () => { save(); drawSettings(); };
    const list = h('div', { class: 'esp-sched' });
    items.forEach((a, i) => {
      const M = ALERT_METRICS.find((x) => x[0] === a.metric) || ALERT_METRICS[0];
      list.append(h('div', { class: 'it' },
        h('div', { class: 'top' }, h('span', { class: 'n', text: String(i + 1) }),
          sel(ALERT_METRICS.map((x) => [x[0], x[1]]), a.metric, (v) => { const N = ALERT_METRICS.find((x) => x[0] === v); a.metric = v; if (N && N[2] !== M[2]) a.value = N[3]; re(); }),
          h('span', { class: 'spacer' }), h('button', { class: 'btn sm danger', text: '✕', title: 'Remover', onclick: () => { items.splice(i, 1); re(); } })),
        row('Dispara quando', null, h('span', { class: 'esp-cond' }, sel([['>', 'acima de'], ['<', 'abaixo de']], a.op, (v) => { a.op = v; save(); }),
          num(a.value, 0, 1000, (v) => { a.value = v; save(); }), h('span', { class: 'u', text: M[2] }))),
        row('Por pelo menos', 'Segundos seguidos antes de avisar', num(a.secs, 0, 600, (v) => { a.secs = v; save(); })),
        row('Piscar o LED', null, h('span', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
          a.led ? h('span', { class: 'esp-dots' }, ALERT_COLORS.map((c) => h('button', { class: a.color === c ? 'on' : '', style: { background: c }, title: c, onclick: () => { a.color = c; re(); } }))) : null,
          U.sw(a.led, (v) => { a.led = v; re(); }))),
        row('Bipe', '3 bipes pelo alto-falante', U.sw(a.beep, (v) => { a.beep = v; save(); })),
        row('Aviso na tela', 'Também fica na barra de status enquanto durar', U.sw(a.toast, (v) => { a.toast = v; save(); })),
        row('Abrir a página', null, sel([['', 'Não trocar']].concat(e.pages.map((p) => [p.id, p.name])), a.page, (v) => { a.page = v; save(); }))));
    });
    if (!items.length) list.append(h('div', { class: 'mini', style: { marginBottom: '8px' }, text: 'Nenhum alerta ainda.' }));
    return card('Alertas', 'bell', '#FF453A',
      h('div', { class: 'mini', style: { marginTop: '-4px', marginBottom: '10px' }, text: 'Quando uma medida passa do limite, a placa avisa. O alerta só termina quando o valor volta ao normal com uma pequena folga.' }),
      row('Ligar os alertas', null, U.sw(al.on, (v) => { al.on = v; re(); })),
      al.on ? [list, h('div', { class: 'esp-btns' }, h('button', { class: 'btn sm', disabled: items.length >= 8, text: '+ Novo alerta', onclick: () => {
        const used = new Set(items.map((x) => x.metric)); const M = ALERT_METRICS.find((x) => !used.has(x[0])) || ALERT_METRICS[0];
        items.push({ id: uid('a'), metric: M[0], op: '>', value: M[3], secs: 10, led: true, color: '#FF453A', beep: true, toast: true, page: '' }); re();
      } }))] : null);
  }

  // gestos e perfis por app
  function moreTab(box) {
    const e = E.esp;
    const gc = card('Gestos na tela', 'bolt', '#FF9F0A', h('div', { class: 'mini', style: { marginTop: '-4px', marginBottom: '10px' }, text: 'Deslizar para o lado sempre troca de página.' }),
      row('Tocar na barra do topo abre o menu de páginas', e.status.on === false ? 'Ligue a barra de status em Tema' : 'O menu mostra todas as páginas: um toque e você está nela', U.sw(e.menu.tap !== false, (v) => { e.menu.tap = v; save(); })));
    GESTURES.forEach(([g, label]) => {
      const a = e.gestures[g] || (e.gestures[g] = { type: 'none' });
      gc.append(F(label, sel([U.ACTIONS[0], ['menu', 'Abrir o menu de páginas'], ['sleep', 'Suspender a tela da placa']].concat(U.ACTIONS.slice(1)), a.type, (t) => { U.initAction(a, t); save(); drawSettings(); })));
      U.actionFields({ label: '', action: a }, a).forEach((f) => gc.append(f));
      if (a.type === 'sleep') gc.append(h('div', { class: 'mini', style: { marginBottom: '10px' }, text: 'Mostra na hora a tela de descanso escolhida em Placa (relógio, escuro ou apagada), com o vídeo de descanso se houver. Um toque acorda.' + (E.st && E.st.link.status === 'connected' && E.st.link.board && E.st.link.board.fw < 17 ? ' Precisa do firmware v17: atualize em Conexão.' : '') }));
    });
    const list = h('div', { class: 'esp-list' });
    e.profiles.forEach((pr, i) => {
      const exe = h('input', { type: 'text', value: pr.exe, placeholder: 'photoshop.exe' }); exe.addEventListener('input', () => { pr.exe = exe.value.trim().toLowerCase(); save(); });
      list.append(h('div', { class: 'it' }, exe, sel(e.pages.map((p) => [p.id, p.name]), pr.page, (v) => { pr.page = v; save(); }), h('button', { class: 'btn sm danger', text: '✕', title: 'Remover', onclick: () => { e.profiles.splice(i, 1); save(); drawSettings(); } })));
    });
    if (!e.profiles.length) list.append(h('div', { class: 'mini', style: { marginBottom: '8px' }, text: 'Nenhum perfil ainda.' }));
    box.append(gc, card('Perfil por app em foco', 'monitor', '#0A84FF',
      h('div', { class: 'mini', style: { marginTop: '-4px', marginBottom: '10px' }, text: 'Abriu o programa no PC, a placa vai sozinha para a página escolhida.' }),
      list, h('div', { class: 'esp-btns' },
        h('button', { class: 'btn sm', text: '+ Escolher programa…', onclick: async () => { const r = await inv('pick:app'); if (!r) return; const exe = String(r.target || r.path).split(/[\\/]/).pop().toLowerCase(); e.profiles.push({ exe, page: cur().id }); save(); drawSettings(); } }),
        h('button', { class: 'btn sm', text: '+ Digitar', onclick: () => { e.profiles.push({ exe: '', page: cur().id }); drawSettings(); } })),
      row('Voltar ao sair do app', null, U.sw(e.profileBack, (v) => { e.profileBack = v; save(); }))), alertsCard(e));
  }

  // conexão, firmware e Wi-Fi
  let ssidDraft = null; let passDraft = ''; let wifiBusy = false;
  async function drawConnTab(box, refresh) {
    if (refresh && box.contains(document.activeElement)) return;     // não atrapalha quem está digitando
    if (!refresh) { try { E.ports = await inv('esp:ports'); } catch (_) { E.ports = []; } }
    if (E.view !== 'conn' || !box.isConnected) return;
    const top = box.scrollTop; box.textContent = '';
    const e = E.esp; const st = E.st || { link: { logs: [] }, flasher: { state: {} } }; const L = st.link; const fl = st.flasher;
    box.append(card('Conexão', 'link', '#30D158',
      row('Usar a placa', null, U.sw(e.enabled, (v) => { e.enabled = v; save(); })),
      row('Conexão', null, sel([['auto', 'Cabo e Wi‑Fi'], ['serial', 'Só cabo USB'], ['wifi', 'Só Wi‑Fi']], e.transport, (v) => { e.transport = v; save(); })),
      row('Porta', null, sel([['', 'Automática']].concat(E.ports.map((p) => [p.path, p.path + (p.esp ? ' · ESP32' : '') + (p.manufacturer ? ' (' + p.manufacturer + ')' : '')])), e.port, (v) => { e.port = v; save(); })),
      row('Aplicar sozinho', 'Envia para a placa logo depois de cada mudança', U.sw(E.auto, (v) => { E.auto = v; localStorage.setItem('esp.autoApply', v ? '1' : '0'); })),
      E.ports.some((p) => p.esp) ? null : h('div', { class: 'esp-note', style: { marginTop: '8px' }, text: 'Nenhuma placa no USB agora. Se a COM não aparecer ao conectar a CYD, instale o driver CH340 da WCH.' })));
    // firmware
    const fs = fl.state || {};
    box.append(card('Firmware', 'cpu', '#22D3EE',
      !fl.firmware ? h('div', { class: 'esp-note warn', text: 'O firmware ainda não foi compilado. No projeto, rode: npm run fw:build (precisa do PlatformIO).' })
        : h('div', { class: 'mini', style: { marginTop: 0, marginBottom: '10px' }, text: 'Versão v' + fl.firmware.version + (fl.firmware.built ? ' · ' + new Date(fl.firmware.built).toLocaleDateString('pt-BR') : '') + (L.board && L.board.fw ? ' · na placa: v' + L.board.fw : '') }),
      !fl.esptool ? row('esptool (gravador oficial)', 'Não encontrado', h('button', { class: 'btn sm', text: 'Baixar', onclick: async () => { toast('Baixando esptool…'); const r = await inv('esp:esptool'); toast(r.ok ? 'esptool pronto' : 'Falhou: ' + r.error, !r.ok); pollState(); } })) : null,
      h('button', { class: 'btn', style: { width: '100%' }, text: fs.running ? fs.msg || 'Gravando…' : 'Instalar / atualizar firmware', disabled: !!fs.running || !fl.firmware || !fl.esptool, onclick: async () => {
        const port = e.port || (E.ports.find((p) => p.esp) || {}).path; if (!port) return toast('Conecte a placa no USB (ou escolha a porta)', true);
        toast('Gravando em ' + port + '…'); const r = await inv('esp:flash', { port }); toast(r.ok ? 'Firmware gravado ✓' : r.error, !r.ok); pollState();
      } }),
      fs.running || fs.msg ? [h('div', { class: 'esp-prog', style: { width: '100%', margin: '8px 0 4px' } }, h('i', { style: { width: (fs.pct || 0) + '%' } })), h('div', { class: 'mini', text: fs.msg || '' })] : null));
    // Wi-Fi
    const ssid = h('input', { type: 'text', value: ssidDraft != null ? ssidDraft : e.wifi.ssid, placeholder: 'Nome da rede' }); ssid.addEventListener('input', () => { ssidDraft = ssid.value; });
    const pass = h('input', { type: 'password', value: passDraft, placeholder: st.wifiPass ? '•••••• (salva)' : 'Senha' }); pass.addEventListener('input', () => { passDraft = pass.value; });
    box.append(card('Wi‑Fi da placa', 'wifi', '#0A84FF',
      h('div', { class: 'mini', style: { marginTop: '-4px', marginBottom: '10px' }, text: 'Com o PC desligado, a placa usa o Wi‑Fi para acertar a hora (mesmo depois de faltar energia), buscar o clima e ligar o PC. Com o PC no cabo, o Wi‑Fi dela fica desligado. Só funciona em rede de 2,4 GHz.' }),
      row('Usar a placa também sem o cabo', 'O PC espera a placa na porta ' + e.wifi.tcpPort, U.sw(e.wifi.on, (v) => { e.wifi.on = v; save(); })),
      F('Rede', ssid), F('Senha', pass), h('button', { class: 'btn sm', disabled: wifiBusy, text: wifiBusy ? 'Testando na placa… (até 40 s)' : 'Enviar e testar (pelo cabo)', onclick: async () => {
        const name = ssid.value.trim(); const pw = pass.value ? pass.value : null; wifiBusy = true; await flush(); const call = inv('esp:wifi', { ssid: name, pass: pw }); drawSettings();
        let r; try { r = await call; } catch (err) { r = { ok: false, error: err.message }; } finally { wifiBusy = false; }
        toast(!r.ok ? r.error : !name ? 'Wi‑Fi apagado da placa' : r.tested ? 'Funcionou ✓ A placa conectou e pegou a hora' : 'Enviado, mas esta placa não testa: atualize o firmware para a hora voltar sozinha', !r.ok);
        E.esp = await inv('esp:get'); if (r.ok) { passDraft = ''; ssidDraft = null; } drawSettings();
      } }), h('div', { class: 'mini', text: 'A senha fica no cofre do Windows e só vai para a placa pelo cabo.' })));
    // diagnóstico
    box.append(card('Diagnóstico', 'terminal', '#8E8E93',
      h('div', { class: 'esp-log', text: (L.logs || []).map((x) => new Date(x.t).toLocaleTimeString('pt-BR') + '  ' + x.s).join('\n') || 'Sem mensagens.' }),
      h('div', { class: 'esp-btns', style: { marginTop: '10px' } },
        h('button', { class: 'btn sm', text: 'Exportar config', onclick: () => inv('esp:export') }),
        h('button', { class: 'btn sm', text: 'Importar config', onclick: async () => { const r = await inv('esp:import'); if (r.ok) { E.esp = r.esp; E.page = 0; E.sel = -1; rebuild(); draw(); toast('Configuração importada'); } else if (r.error) toast(r.error, true); } }))));
    packCards(box); box.scrollTop = top;
  }

  // ---------- páginas ----------
  function picker() {
    return new Promise((resolve) => {
      const root = document.getElementById('modal-root'); const close = (v) => { root.textContent = ''; resolve(v); };
      root.append(h('div', { class: 'scrim', onmousedown: (ev) => { if (ev.target.classList.contains('scrim')) close(null); } },
        h('div', { class: 'modal wide' }, h('h4', { text: 'Nova página na placa' }),
          h('div', { class: 'picker' }, Object.keys(TYPES).map((id) => h('button', { class: 'pick', onclick: () => close(id) },
            typeBadge(id),
            h('span', { class: 'pk' }, h('b', { text: TYPES[id][0] }), h('small', { text: TYPES[id][1] })))),
          h('button', { class: 'pick', onclick: () => close('folder') }, badge('folder', '#FFD60A'),
            h('span', { class: 'pk' }, h('b', { text: 'Pasta' }), h('small', { text: 'Botões escondidos, abertos por um botão; tem "Voltar"' })))),
          h('div', { class: 'acts' }, h('button', { class: 'btn', text: 'Cancelar', onclick: () => close(null) })))));
    });
  }
  async function addPage() {
    if (E.esp.pages.length >= SPEC.PAGE_MAX) return toast('Máximo de ' + SPEC.PAGE_MAX + ' páginas', true);
    const pick = await picker(); if (!pick) return;
    const folder = pick === 'folder'; const type = folder ? 'buttons' : pick;
    const p = { id: uid('e'), name: folder ? 'Pasta' : TYPES[type][0].split(' ')[0], type, hidden: folder, bg: '', opts: {} };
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
  async function movePageTo(from, to) {
    if (from === to || from < 0 || to < 0 || from >= E.esp.pages.length || to >= E.esp.pages.length) return;
    const keep = E.esp.pages[E.page];
    const [p] = E.esp.pages.splice(from, 1); E.esp.pages.splice(to, 0, p);
    E.page = Math.max(0, E.esp.pages.indexOf(keep)); await saveReload(); goPage(E.page);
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
