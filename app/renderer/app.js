/* Cranko Deck - interface do PC */
(function () {
  'use strict';
  const inv = (c, p) => window.api.invoke(c, p);
  const $ = (id) => document.getElementById(id);
  const S = { pages: [], social: [], settings: null, state: null, view: 'home', page: 0, sel: -1, iconTab: 'glyph', sys: {}, sig: '', recording: null };
  const GUIDE = 'https://developer.android.com/studio/debug/dev-options';

  // ---------- utilitários ----------
  function h(tag, a, ...kids) {
    const el = document.createElement(tag);
    if (a) {
      for (const k of Object.keys(a)) {
        const v = a[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'style') { for (const sk of Object.keys(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, v[sk]); else el.style[sk] = v[sk]; } }
        else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'value') el.value = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const c of kids.flat()) { if (c == null || c === false) continue; el.append(c.nodeType ? c : document.createTextNode(String(c))); }
    return el;
  }
  let toastTimer = 0;
  function toast(msg, err) { const t = $('toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : ''); clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 2400); }

  function modal(o) {
    return new Promise((resolve) => {
      const root = $('modal-root');
      const inp = o.input != null ? h('input', { type: 'text', value: o.input }) : null;
      const close = (v) => { root.textContent = ''; resolve(v); };
      const ok = h('button', { class: 'btn primary', text: o.okText || 'OK', style: o.danger ? { background: '#FF453A' } : {}, onclick: () => close(inp ? inp.value : true) });
      root.append(h('div', { class: 'scrim', onmousedown: (e) => { if (e.target.classList.contains('scrim')) close(null); } },
        h('div', { class: 'modal' }, h('h4', { text: o.title }), o.text && h('p', { text: o.text }), inp,
          h('div', { class: 'acts' }, o.cancel === false ? null : h('button', { class: 'btn', text: 'Cancelar', onclick: () => close(null) }), ok))));
      if (inp) { inp.focus(); inp.select(); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') close(inp.value); if (e.key === 'Escape') close(null); }); }
    });
  }

  let saveTimer = 0;
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 300); }
  async function flushSave() { if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; await inv('config:save', S.pages); snap(); } }
  async function setS(patch) {
    await flushSave();
    const cfg = await inv('settings:set', patch);
    S.settings = cfg.settings; S.pages = cfg.pages; if (cfg.social) S.social = cfg.social.accounts;
    applyAccent();
  }
  function applyAccent() { document.documentElement.style.setProperty('--accent', S.settings.accent); }
  const uid = () => 'b' + Math.random().toString(36).slice(2, 9);
  const cur = () => { const p = S.pages[S.page]; return p && S.sel >= 0 ? p.buttons[S.sel] : null; };
  const aspect = () => {
    const s = S.settings; const portrait = s.orientation === 'portrait';
    if (s.autoAspect !== false && s.screenW > 0 && s.screenH > 0) { const a = Math.max(s.screenW, s.screenH); const b = Math.min(s.screenW, s.screenH); return portrait ? b + '/' + a : a + '/' + b; }
    return portrait ? '9/20' : '20/9';
  };

  function badge(glyph, color) { return h('span', { class: 'nav-badge', style: { background: 'linear-gradient(180deg,' + color + 'f0,' + color + 'b0)' }, html: XD.glyphSvg(glyph) }); }

  // ---------- navegação ----------
  const NAV = [
    ['home', 'Painel', 'monitor', '#0A84FF'], ['buttons', 'Botões', 'grid', '#30D158'], ['camera', 'Câmera', 'camera', '#22D3EE'], ['esp32', 'Placa ESP32', 'cpu', '#06B6D4'], ['social', 'Redes sociais', 'heart', '#FF375F'], ['look', 'Aparência', 'eye', '#BF5AF2'],
    ['settings', 'Ajustes', 'sliders', '#8E8E93'], ['about', 'Sobre', 'bulb', '#FF9F0A']
  ];
  function renderNav() {
    const nav = $('nav'); nav.textContent = '';
    for (const [id, label, g, c] of NAV) nav.append(h('button', { class: 'nav-item' + (S.view === id ? ' on' : ''), onclick: () => setView(id) }, badge(g, c), label));
  }
  function setView(v) { S.view = v; renderNav(); render(); }
  function render() {
    const v = $('view'); v.scrollTop = 0;
    if (window.XDUI && XDUI.stopPreview) XDUI.stopPreview();
    if (window.XDUI && XDUI.stopCamPreview) XDUI.stopCamPreview();
    if (window.XDUI && XDUI.stopEsp) XDUI.stopEsp();
    S.actx = null;
    ({ home: renderHome, buttons: renderEditor, camera: () => XDUI.renderCamera && XDUI.renderCamera($('view')), esp32: () => XDUI.renderEsp32($('view')), social: () => XDUI.renderSocial($('view')), look: renderLook, settings: renderSettings, about: renderAbout })[S.view]();
    v.firstChild && v.firstChild.classList && v.classList.remove('fade-in'); void v.offsetWidth; v.classList.add('fade-in');
  }

  function chip() {
    const st = S.state; const a = st && st.adb; const dot = $('dev-chip').firstChild; const txt = $('dev-txt');
    if (!a) return;
    let cls = 'dot pulse', t = 'Procurando celular…';
    if (a.status === 'connected') { cls = 'dot ok'; t = a.model + (a.battery != null ? ' · ' + a.battery + '%' : ''); }
    else if (a.status === 'unauthorized') { cls = 'dot warn'; t = 'Autorize no celular'; }
    else if (a.status === 'no-adb') { cls = 'dot bad'; t = 'ADB não encontrado'; }
    else if (a.status === 'offline' || a.status === 'adb-error') { cls = 'dot warn'; t = 'Celular offline'; }
    dot.className = cls; txt.textContent = t;
  }

  // ---------- grade (preview/editor) ----------
  function deckEl(page, editable, cls) {
    const s = S.settings; const n = s.cols * s.rows;
    const grid = h('div', { class: 'deck-grid', style: { '--cols': s.cols, '--rows': s.rows } });
    grid.style.gridTemplateColumns = 'repeat(' + s.cols + ', minmax(0,1fr))'; grid.style.gridTemplateRows = 'repeat(' + s.rows + ', minmax(0,1fr))';
    for (let i = 0; i < n; i++) {
      const b = page.buttons[i];
      const cell = h('div', { class: 'cell' }, b ? XD.makeTile(b) : (editable ? h('div', { class: 'slot', text: '+' }) : null));
      cell.dataset.i = i; grid.append(cell);
    }
    const wrap = h('div', { class: cls, 'data-style': s.iconStyle, 'data-shape': s.iconShape, 'data-labels': s.showLabels, 'data-label': s.labelSize, 'data-bg': s.background, style: { '--ar': aspect() } }, grid);
    if (s.orientation === 'portrait') { wrap.style.maxWidth = '250px'; wrap.style.margin = '0 auto'; }
    return wrap;
  }

  // ---------- PAINEL ----------
  function renderHome() {
    const v = $('view'); v.textContent = '';
    const st = S.state; const a = st.adb; const connected = a.status === 'connected'; const active = connected && st.server.clients > 0;
    let tone = 'pulse', pill = 'Aguardando', title, msg, acts = [];
    if (a.status === 'no-adb') { tone = 'bad'; pill = 'ADB ausente'; title = 'Falta o ADB do Google'; msg = 'O Cranko Deck usa o ADB para falar com o celular pelo cabo USB. É um download oficial e rápido.'; acts.push(h('button', { class: 'btn primary', text: 'Baixar ADB agora', onclick: downloadAdb })); }
    else if (a.status === 'adb-error') { tone = 'bad'; pill = 'Erro no ADB'; title = 'O ADB não respondeu'; msg = 'Clique em Reparar conexão. Se continuar, feche outros programas que usam ADB (Android Studio, scrcpy).'; }
    else if (a.status === 'unauthorized') { tone = 'warn'; pill = 'Falta autorizar'; title = 'Autorize o PC no celular'; msg = 'Olhe a tela do Galaxy: toque em Permitir no aviso “Permitir depuração USB?” e marque “Sempre permitir”.'; }
    else if (a.status === 'offline') { tone = 'warn'; pill = 'Offline'; title = 'Celular offline'; msg = 'Desconecte e conecte o cabo de novo. Se persistir, use Reparar conexão.'; }
    else if (connected && active) { tone = 'ok'; pill = 'Painel ativo'; title = a.model + ' funcionando como Stream Deck'; msg = 'Toque nos botões do celular para controlar o PC. Tudo que você editar aparece na hora.'; acts.push(h('button', { class: 'btn', text: 'Reenviar painel', onclick: sendPhone })); }
    else if (connected) { tone = 'warn'; pill = 'Celular conectado'; title = a.model + ' conectado'; msg = 'O painel ainda não está aberto no celular. Desbloqueie a tela e envie.'; acts.push(h('button', { class: 'btn primary', text: 'Enviar painel ao celular', onclick: sendPhone })); }
    else { title = 'Conecte o celular pelo cabo USB'; msg = 'Assim que o Galaxy for detectado, o painel abre sozinho na tela do celular — sem precisar fazer mais nada.'; }
    if (a.status !== 'no-adb') acts.push(h('button', { class: 'btn', text: 'Reparar conexão', onclick: repairAdb }));
    const pw = st.power || { off: false, closing: false, left: 0 };
    if (pw.closing) { tone = 'warn'; pill = 'Desligando…'; title = 'Desligando o painel em ' + pw.left + ' s'; msg = 'O celular mostra a contagem. Depois o navegador fecha e a tela apaga.'; acts.unshift(h('button', { class: 'btn danger', text: 'Cancelar desligamento', onclick: () => inv('deck:toggle') })); }
    else if (pw.off) { tone = 'warn'; pill = 'Painel desligado'; title = 'Painel desligado'; msg = 'Nada abre sozinho no celular enquanto estiver desligado. Clique em Ligar para acordar o celular e abrir o painel.'; acts.unshift(h('button', { class: 'btn primary', text: '⏻ Ligar painel', onclick: async () => { const r = await inv('deck:toggle'); if (r && r.ok === false && r.error) toast(r.error, true); } })); }
    else acts.push(h('button', { class: 'btn', text: '⏻ Desligar painel', title: 'Contagem na tela, fecha o navegador do celular e apaga a tela', onclick: () => inv('deck:toggle') }));
    acts.push(h('button', { class: 'btn', text: 'Abrir janela flutuante', onclick: () => inv('mini:open') }));
    acts.push(h('button', { class: 'btn', text: 'Conectar por Wi‑Fi (QR)', onclick: () => window.XDUI && XDUI.showQr && XDUI.showQr() }));
    if (st.send && st.send.ok === false) msg += '  ⚠ ' + st.send.error;

    const page = (S.pages[Math.min(S.page, S.pages.length - 1)] && S.pages[Math.min(S.page, S.pages.length - 1)].type === 'buttons' ? S.pages[Math.min(S.page, S.pages.length - 1)] : S.pages.find((p) => p.type === 'buttons')) || S.pages[0];
    const phone = h('div', { class: 'phone' + (connected ? '' : ' off') }, h('div', { class: 'cam' }), deckEl(page, false, 'screen'));
    v.append(h('h1', { class: 'h1', text: 'Painel' }), h('p', { class: 'sub', text: 'Seu celular vira um Stream Deck com um cabo USB.' }),
      h('section', { class: 'hero' },
        h('div', { style: { position: 'relative', zIndex: 1 } },
          h('div', { class: 'status-pill' }, h('span', { class: 'dot ' + tone }), pill),
          h('h2', { text: title }), h('p', { text: msg }), h('div', { class: 'acts' }, acts)),
        phone));

    const tick = (ok) => h('span', { class: 'dot ' + (ok ? 'ok' : 'bad') });
    const rows = [
      ['ADB (ponte USB)', a.adbFound ? 'Pronto' : 'Não encontrado', a.adbFound],
      ['Celular', connected ? a.model + (a.android ? ' · Android ' + a.android : '') + (a.battery != null ? ' · ' + a.battery + '%' : '') : ({ unauthorized: 'Aguardando autorização', offline: 'Offline' }[a.status] || 'Não detectado'), connected],
      ['Servidor local', 'localhost:' + st.server.port, true],
      ['Painel no celular', active ? 'Exibindo agora' : 'Fechado', active]
    ];
    v.append(h('div', { class: 'group-title', text: 'Conexão' }),
      h('div', { class: 'group' }, rows.map((r) => h('div', { class: 'row' }, tick(r[2]), h('div', { class: 'grow t', text: r[0] }), h('div', { class: 'val', text: r[1] })))));

    v.append(h('div', { class: 'group-title', text: 'Cranko Deck Mini (janela flutuante)' }),
      h('div', { class: 'group' },
        h('div', { class: 'row' },
          h('div', { class: 'grow' },
            h('div', { class: 't', text: 'Usar o Hub diretamente no Windows' }),
            h('div', { class: 'd', text: 'Abre uma janela independente, compacta e redimensionável com todos os seus botões e páginas.' })
          ),
          h('button', { class: 'btn sm primary', text: 'Abrir janela flutuante', onclick: () => inv('mini:open') })
        ),
        rowSwitch('Manter sempre no topo', 'Mantém o Cranko Deck Mini visível sobre os demais programas do Windows', S.settings.miniOnTop !== false, async (x) => { await inv('mini:toggle-ontop', x); S.settings.miniOnTop = x; }),
        rowSwitch('Iniciar janela flutuante com o Windows', st.packaged ? 'Abre o Cranko Deck Mini automaticamente ao ligar o Windows, sem precisar abrir o app principal' : 'Funciona no app instalado (.exe). No modo de desenvolvimento fica desativado.', !!S.settings.miniAutoStart, async (x) => { await setS({ miniAutoStart: x }); renderHome(); }),
        rowSeg('Disposição dos botões', 'Compacta cabe mais botões em janelas pequenas; Espaçada deixa ícones maiores.', S.settings.miniDensity || 'compact', [['compact', 'Compacta'], ['spacious', 'Espaçada']], async (d) => { await inv('mini:set-density', d); S.settings.miniDensity = d; renderHome(); }),
        rowSwitch('Rotação automática entre páginas', 'Alterna automaticamente entre Principal, Semana, Clima, Relógio e demais páginas do Hub', !!S.settings.autoRotate, async (x) => { await setS({ autoRotate: x }); renderHome(); }),
        (() => {
          let rt = 0;
          const inp = h('input', { type: 'number', min: 3, max: 3600, value: S.settings.rotateSec || 15, style: { width: '76px', textAlign: 'center' } });
          inp.addEventListener('input', () => {
            clearTimeout(rt);
            rt = setTimeout(() => {
              const n = Math.max(3, Math.min(3600, Math.round(Number(inp.value))));
              if (Number.isFinite(n)) setS({ rotateSec: n });
            }, 400);
          });
          return h('div', { class: 'row' },
            h('div', { class: 'grow' },
              h('div', { class: 't', text: 'Intervalo da rotação (segundos)' }),
              h('div', { class: 'd', text: 'Tempo em cada página antes de avançar para a próxima (mínimo 3 s)' })
            ),
            inp,
            h('span', { style: { fontSize: '12px', opacity: '.7', marginLeft: '6px' }, text: 's' })
          );
        })()
      ));

    // caixa de som: interruptor bem à vista e o que está acontecendo com o som
    const sp = st.speaker || { on: false };
    let spTone = 'bad'; let spText = 'Desligada';
    if (sp.on) {
      if (sp.capture && sp.capture.error) { spTone = 'bad'; spText = 'Não consegui capturar o som do PC: ' + sp.capture.error; }
      else if (!sp.phone) { spTone = 'warn'; spText = 'Ligada — conecte o celular pelo cabo USB'; }
      else if (!sp.streaming) { spTone = 'warn'; spText = 'Ligada — toque uma vez na tela do celular para liberar o som'; }
      else { spTone = 'ok'; spText = 'Tocando no celular' + (sp.muted ? ' · o PC está mudo' : sp.mutePc && sp.muteError ? ' · não consegui silenciar o PC' : ''); }
    }
    v.append(h('div', { class: 'group-title', text: 'Caixa de som' }),
      h('div', { class: 'group' },
        rowSwitch('Usar o celular como caixa de som', 'O som de tudo o que toca no Windows sai no celular, pelo cabo USB', sp.on, async (x) => { await setS({ speakerOn: x }); S.sig = ''; }),
        h('div', { class: 'row' }, h('span', { class: 'dot ' + spTone }), h('div', { class: 'grow t', text: 'Situação' }), h('div', { class: 'val', text: spText })),
        rowSwitch('Silenciar o PC enquanto o celular toca', 'Assim o som sai só no celular', S.settings.speakerMutePc !== false, async (x) => { await setS({ speakerMutePc: x }); })));

    if (!connected && a.status !== 'unauthorized') {
      v.append(h('div', { class: 'group-title', text: 'Primeira vez? Ative a depuração USB no Galaxy A15' }),
        h('ol', { class: 'steps group' },
          [['Abra Configurações › Sobre o telefone › Informações do software.', 'Toque 7 vezes em “Número da versão” e digite sua senha.'],
           ['Volte em Configurações › Opções do desenvolvedor.', 'Ative “Depuração USB”.'],
           ['Conecte o cabo USB ao PC.', 'Se o celular perguntar o modo do USB, deixe em “Transferência de arquivos”.'],
           ['Toque em Permitir no aviso de depuração USB.', 'Marque “Sempre permitir neste computador”. Pronto: o painel abre sozinho.']]
            .map((s) => h('li', {}, h('div', {}, h('b', { text: s[0] }), h('br'), h('span', { text: s[1] }))))),
        h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn sm', text: 'Guia do Google (opções do desenvolvedor)', onclick: () => inv('open:external', GUIDE) })));
    }
  }
  async function sendPhone() { const r = await inv('phone:send'); toast(r.ok ? 'Painel enviado ao celular' : r.error, !r.ok); poll(); }
  async function repairAdb() { toast('Reparando conexão…'); await inv('adb:repair'); poll(); }
  async function downloadAdb() { toast('Baixando ADB…'); const r = await inv('adb:download'); toast(r.ok ? 'ADB instalado' : 'Falha: ' + r.error, !r.ok); poll(); }

  // ---------- BOTÕES ----------
  // barra rápida: troca automática geral (todas as telas)
  function autoBar() {
    const s = S.settings; let t = 0;
    const secs = h('input', { type: 'number', min: 3, max: 3600, value: s.rotateSec, style: { width: '64px' } });
    secs.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { const n = Math.max(3, Math.min(3600, Math.round(Number(secs.value)))); if (Number.isFinite(n)) setS({ rotateSec: n }); }, 500); });
    const fx = h('div', { class: 'seg' }, [['fade', 'Esmaecer'], ['zoom', 'Zoom'], ['slide', 'Deslizar']].map(([id, l]) => h('button', { class: s.rotateFx === id ? 'on' : '', text: l, onclick: async () => { await setS({ rotateFx: id }); renderEditor(); } })));
    return h('div', { class: 'autobar' }, h('b', { text: 'Troca automática de todas as telas' }), sw(s.autoRotate, async (v) => { await setS({ autoRotate: v }); renderEditor(); }),
      h('span', { class: 'spacer' }), h('span', { text: 'a cada' }), secs, h('span', { text: 's' }), fx);
  }

  function renderEditor() {
    const v = $('view'); v.textContent = '';
    if (S.page >= S.pages.length) S.page = 0;
    const chips = h('div', { class: 'pagechips' }, S.pages.map((p, i) => pageChip(p, i)));
    const special = S.pages[S.page].type && S.pages[S.page].type !== 'buttons';
    v.append(h('h1', { class: 'h1', text: 'Botões' }),
      h('p', { class: 'sub', text: special ? 'Página animada em tela cheia: ajuste as opções ao lado e veja a prévia ao vivo.' : 'Clique para editar · arraste para trocar de lugar (botões e abas de página) · solte um programa (.exe ou atalho) num espaço vazio.' }),
      autoBar(),
      h('div', { class: 'topbar' }, chips, h('span', { class: 'spacer' }),
        h('button', { class: 'btn sm', text: '+ Página', onclick: addPage }),
        h('button', { class: 'btn sm', text: '+ Modelo', onclick: addTemplate }),
        h('button', { class: 'btn sm', text: '◀', title: 'Mover para a esquerda', onclick: () => movePage(-1) }), h('button', { class: 'btn sm', text: '▶', title: 'Mover para a direita', onclick: () => movePage(1) }),
        h('button', { class: 'btn sm', text: 'Duplicar', onclick: dupPage }),
        h('button', { class: 'btn sm' + (S.pages[S.page].hidden ? ' primary' : ''), text: S.pages[S.page].hidden ? 'É uma pasta ✓' : 'Virar pasta', title: 'Pasta: fica fora do deslize e da troca automática; abra por um botão "Ir para página"', onclick: () => { S.pages[S.page].hidden = !S.pages[S.page].hidden; saveSoon(); renderEditor(); } }),
        h('button', { class: 'btn sm' + (S.pages[S.page].hideInAuto ? ' primary' : ''), text: S.pages[S.page].hideInAuto ? 'Ocultar na transição automática ✓' : 'Ocultar na transição automática', title: 'Quando ativada, esta tela não entra na rotação automática, mas continua disponível manualmente', onclick: () => { S.pages[S.page].hideInAuto = !S.pages[S.page].hideInAuto; saveSoon(); renderEditor(); } }),
        h('button', { class: 'btn sm', text: '↶ Desfazer', disabled: hist.length < 2, onclick: undo }),
        h('button', { class: 'btn sm', text: 'Renomear', onclick: renamePage }),
        h('button', { class: 'btn sm danger', text: 'Excluir página', onclick: delPage })),
      h('div', { class: 'editor' }, h('div', {}, h('div', { class: 'stagebox', id: 'grid-host' }), h('div', { class: 'hint', text: 'O celular mostra exatamente este desenho · deslize para o lado para trocar de página' })),
        h('aside', { class: 'inspector', id: 'insp' })));
    if (special) { $('grid-host').append(XDUI.pagePreview(S.pages[S.page])); renderPageInspector(); } else { refreshGrid(); renderInspector(); }
  }
  // aba de página: clique abre, arrastar e soltar sobre outra aba muda a ordem
  function pageChip(p, i) {
    const el = h('button', { class: 'pchip' + (i === S.page ? ' on' : ''), text: p.name, title: 'Clique para abrir · arraste para mudar a ordem', draggable: 'true', onclick: () => { S.page = i; S.sel = -1; renderEditor(); } });
    el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/xd-page', String(i)); e.dataTransfer.effectAllowed = 'move'; el.classList.add('dragging'); });
    el.addEventListener('dragend', () => el.classList.remove('dragging'));
    el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/xd-page')) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('drop'); } });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop'); const from = Number(e.dataTransfer.getData('text/xd-page')); if (Number.isInteger(from)) movePageTo(from, i); });
    return el;
  }
  function renderPageInspector() { const i = $('insp'); if (!i) return; i.textContent = ''; i.append(XDUI.pageOptions(S.pages[S.page])); }
  async function addPage() {
    if (S.pages.length >= 12) return toast('Máximo de 12 páginas', true);
    const n = S.settings.cols * S.settings.rows;
    const type = await XDUI.pickPageType(); if (!type) return;
    const id = 'p' + Math.random().toString(36).slice(2, 8);
    if (type === 'buttons') S.pages.push({ id, name: 'Página ' + (S.pages.length + 1), type, auto: false, secs: 0, buttons: new Array(n).fill(null) });
    else S.pages.push({ id, name: ({ clock: 'Relógio', weather: 'Clima', forecast: 'Semana', hardware: 'Hardware', social: 'Redes', widgets: 'Widgets', nowplaying: 'Tocando agora', audio: 'Visualizador', discord: 'Discord', video: 'Vídeo', speaker: 'Caixa de som' })[type], type, auto: true, secs: 0, opts: {} });
    S.page = S.pages.length - 1; S.sel = -1; saveSoon(); renderEditor();
  }
  async function addTemplate() {
    if (S.pages.length >= 12) return toast('Máximo de 12 páginas', true);
    const id = await XDUI.pickTemplate(); if (!id) return;
    S.pages.push(XDUI.templatePage(id, S.settings.cols * S.settings.rows)); S.page = S.pages.length - 1; S.sel = -1; saveSoon(); renderEditor();
    toast(id === 'folder' ? 'Pasta criada. Use um botão "Ir para outra página" para abri-la' : 'Modelo adicionado: ajuste os nomes e ações');
  }
  // muda a ordem mantendo aberta a página que estava aberta
  function movePageTo(from, to) {
    if (from === to || from < 0 || to < 0 || from >= S.pages.length || to >= S.pages.length) return;
    const keep = S.pages[S.page]; const [p] = S.pages.splice(from, 1); S.pages.splice(to, 0, p);
    S.page = Math.max(0, S.pages.indexOf(keep)); saveSoon(); renderEditor();
  }
  function movePage(d) { const j = S.page + d; if (j < 0 || j >= S.pages.length) return; const [p] = S.pages.splice(S.page, 1); S.pages.splice(j, 0, p); S.page = j; saveSoon(); renderEditor(); }
  function dupPage() {
    if (S.pages.length >= 12) return toast('Máximo de 12 páginas', true);
    const c = JSON.parse(JSON.stringify(S.pages[S.page])); c.id = 'p' + Math.random().toString(36).slice(2, 8); c.name = (c.name + ' (cópia)').slice(0, 30);
    if (c.buttons) c.buttons.forEach((b) => { if (b) b.id = 'b' + Math.random().toString(36).slice(2, 8); });
    S.pages.splice(S.page + 1, 0, c); S.page += 1; S.sel = -1; saveSoon(); renderEditor();
  }
  // desfazer: guarda o estado depois de cada salvamento
  const hist = []; let skipHist = false;
  function snap() { const j = JSON.stringify(S.pages); if (!skipHist && hist[hist.length - 1] !== j) { hist.push(j); if (hist.length > 30) hist.shift(); } skipHist = false; }
  async function undo() {
    if (hist.length < 2) return; hist.pop(); const prev = JSON.parse(hist[hist.length - 1]);
    S.pages = prev; if (S.page >= S.pages.length) S.page = 0; S.sel = -1; skipHist = true; await inv('config:save', S.pages); renderEditor(); toast('Desfeito');
  }
  async function renamePage() { const r = await modal({ title: 'Renomear página', input: S.pages[S.page].name, okText: 'Salvar' }); if (r && r.trim()) { S.pages[S.page].name = r.trim().slice(0, 30); saveSoon(); renderEditor(); } }
  async function delPage() {
    if (S.pages.length <= 1) return toast('Mantenha pelo menos uma página', true);
    const ok = await modal({ title: 'Excluir “' + S.pages[S.page].name + '”?', text: 'Os botões dessa página serão removidos.', okText: 'Excluir', danger: true });
    if (!ok) return;
    // volta para a página anterior (o celular faz o mesmo ao receber a configuração nova)
    S.pages.splice(S.page, 1); S.page = Math.max(0, S.page - 1); S.sel = -1; saveSoon(); renderEditor();
  }

  function refreshGrid() {
    const host = $('grid-host'); if (!host) return;
    host.textContent = '';
    const page = S.pages[S.page];
    const deck = deckEl(page, true, 'ed-deck');
    deck.querySelectorAll('.cell').forEach((cell) => {
      const i = Number(cell.dataset.i);
      if (i === S.sel) cell.classList.add('sel');
      cell.addEventListener('click', () => selectSlot(i));
      const tile = cell.querySelector('.tile');
      if (tile) { tile.draggable = true; tile.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/xd', String(i)); e.dataTransfer.effectAllowed = 'move'; }); }
      cell.addEventListener('dragover', (e) => { e.preventDefault(); cell.classList.add('over'); });
      cell.addEventListener('dragleave', () => cell.classList.remove('over'));
      cell.addEventListener('drop', (e) => { e.preventDefault(); cell.classList.remove('over'); onDrop(e, i); });
    });
    host.append(deck);
  }
  function refreshCell(i) {
    const host = $('grid-host'); if (!host) return;
    const cell = host.querySelector('.cell[data-i="' + i + '"]'); if (!cell) return;
    const b = S.pages[S.page].buttons[i];
    const keep = cell.classList.contains('sel');
    cell.textContent = '';
    if (b) { const t = XD.makeTile(b); t.draggable = true; t.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/xd', String(i)); e.dataTransfer.effectAllowed = 'move'; }); cell.append(t); } else cell.append(h('div', { class: 'slot', text: '+' }));
    cell.classList.toggle('sel', keep);
  }
  function newButton() { return { id: uid(), label: 'Novo', showLabel: true, color: '#0A84FF', icon: { type: 'glyph', value: 'star' }, action: { type: 'none' }, confirm: false }; }
  function selectSlot(i) {
    const page = S.pages[S.page];
    if (!page.buttons[i]) { page.buttons[i] = newButton(); saveSoon(); }
    S.sel = i; S.iconTab = page.buttons[i].icon.type;
    refreshGrid(); renderInspector();
  }
  async function onDrop(e, to) {
    const page = S.pages[S.page];
    if (e.dataTransfer.files && e.dataTransfer.files.length) {
      const p = window.api.pathForFile(e.dataTransfer.files[0]);
      const info = p ? await inv('app:describe', p) : null;
      if (!info) return toast('Não consegui ler esse arquivo', true);
      let idx = to; if (page.buttons[idx]) idx = page.buttons.findIndex((b) => !b);
      if (idx < 0) return toast('A página está cheia', true);
      page.buttons[idx] = Object.assign(newButton(), { label: info.name.slice(0, 20), color: '#3A3A3C', icon: info.icon ? { type: 'image', value: info.icon } : { type: 'glyph', value: 'rocket' }, action: { type: 'app', path: info.path, args: '' } });
      S.sel = idx; S.iconTab = 'image'; saveSoon(); refreshGrid(); renderInspector(); toast(info.name + ' adicionado');
      return;
    }
    const from = Number(e.dataTransfer.getData('text/xd'));
    if (!Number.isInteger(from) || from === to || e.dataTransfer.getData('text/xd') === '') return;
    const t = page.buttons[from]; page.buttons[from] = page.buttons[to]; page.buttons[to] = t;
    S.sel = to; saveSoon(); refreshGrid(); renderInspector();
  }
  function touch() { saveSoon(); refreshCell(S.sel); }

  const ACTIONS = [['none', 'Sem ação'], ['app', 'Abrir programa'], ['url', 'Abrir site ou link'], ['hotkey', 'Atalho de teclado'], ['text', 'Digitar texto'], ['media', 'Mídia e volume'], ['system', 'Sistema do Windows'], ['command', 'Executar comando'], ['page', 'Ir para outra página / pasta'], ['webhook', 'Webhook (chamar um link)'], ['obs', 'OBS Studio'], ['macro', 'Macro (várias ações em sequência)']];
  const SIMPLE = ACTIONS.filter(([id]) => !['macro', 'page'].includes(id));
  const OBS_CMDS = [['record', 'Iniciar/parar gravação'], ['stream', 'Iniciar/parar transmissão'], ['scene', 'Trocar de cena'], ['replay', 'Salvar replay'], ['virtualcam', 'Câmera virtual'], ['mute', 'Mutar/desmutar uma fonte']];
  function initAction(a, t) {
    for (const k of Object.keys(a)) delete a[k]; a.type = t;
    if (t === 'app') Object.assign(a, { path: '', args: '' }); if (t === 'url') a.url = ''; if (t === 'hotkey') a.keys = ''; if (t === 'text') Object.assign(a, { text: '', enter: false });
    if (t === 'media') a.key = 'playpause'; if (t === 'system') a.cmd = Object.keys(S.sys)[0] || 'lock'; if (t === 'command') a.command = '';
    if (t === 'page') { const X = S.actx; const o = (X ? X.pages : S.pages).find((p, i) => i !== (X ? X.cur : S.page)); a.page = o ? o.id : ''; }
    if (t === 'webhook') Object.assign(a, { url: '', method: 'GET', body: '' }); if (t === 'obs') Object.assign(a, { cmd: 'record', arg: '' }); if (t === 'macro') a.steps = [];
  }
  const MEDIA = [['playpause', 'Play / Pause'], ['next', 'Próxima faixa'], ['prev', 'Faixa anterior'], ['stop', 'Parar'], ['volup', 'Volume +'], ['voldown', 'Volume −'], ['mute', 'Mudo']];
  const EMOJIS = Array.from('🎮🎵🎬📺💻🖥️⌨️🖱️📷🎤🔊🔇⚡🔥🚀⭐❤️✅❌⚙️🔒🔑📁📄🌐💬📧📅⏰🛒💡🎯🏠☕🎧📱🔔👍🎨🧩');

  function fileToIcon(file) {
    return new Promise((resolve) => {
      const fr = new FileReader();
      fr.onerror = () => resolve(null);
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(null);
        img.onload = () => {
          const N = 256; const c = document.createElement('canvas'); c.width = c.height = N; const ctx = c.getContext('2d');
          const r = Math.min(N / img.width, N / img.height); const w = img.width * r; const hh = img.height * r;
          ctx.drawImage(img, (N - w) / 2, (N - hh) / 2, w, hh); resolve(c.toDataURL('image/png'));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }
  function pickImage() {
    return new Promise((resolve) => {
      const inp = h('input', { type: 'file', accept: 'image/*' });
      inp.onchange = async () => { resolve(inp.files[0] ? await fileToIcon(inp.files[0]) : null); };
      inp.click();
    });
  }
  function comboFromEvent(e) {
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
    const mods = []; if (e.ctrlKey) mods.push('ctrl'); if (e.shiftKey) mods.push('shift'); if (e.altKey) mods.push('alt'); if (e.metaKey) mods.push('win');
    let k = e.key;
    if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3).toLowerCase(); else if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
    else { const map = { ' ': 'space', Escape: 'esc', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'enter', Backspace: 'backspace', Delete: 'delete', Tab: 'tab', PrintScreen: 'printscreen', PageUp: 'pageup', PageDown: 'pagedown', Home: 'home', End: 'end', Insert: 'insert' }; k = map[k] || k.toLowerCase(); }
    return mods.concat(k).join('+');
  }

  function field(label, ...kids) { return h('div', { class: 'field' }, h('label', { text: label }), ...kids); }
  function swatches(value, onPick) {
    const wrap = h('div', { class: 'swatches' });
    XD.COLORS.forEach((c) => wrap.append(h('button', { class: 'sw' + (c.toLowerCase() === String(value).toLowerCase() ? ' on' : ''), style: { background: 'linear-gradient(180deg,' + c + ',' + c + 'bb)' }, title: c, onclick: () => onPick(c) })));
    const custom = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value) ? value : '#0A84FF', style: { width: '28px', height: '24px', padding: '0', border: '0', background: 'none' }, title: 'Cor personalizada' });
    custom.addEventListener('input', () => onPick(custom.value));
    wrap.append(custom);
    return wrap;
  }
  function sw(on, onChange) { const b = h('button', { class: 'switch' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(!!on) }); b.onclick = () => { const v = !b.classList.contains('on'); b.classList.toggle('on', v); b.setAttribute('aria-checked', String(v)); onChange(v); }; return b; }

  function renderInspector() {
    const host = $('insp'); if (!host) return; host.textContent = '';
    const b = cur();
    if (!b) { host.append(h('div', { class: 'empty-insp' }, h('div', { html: XD.glyphSvg('pen') }), h('div', { text: 'Selecione um botão para editar' }), h('div', { class: 'mini', text: 'ou clique em um espaço vazio para criar' })), XDUI.pageRotation(S.pages[S.page])); return; }

    host.append(h('h3', {}, 'Botão ' + (S.sel + 1), h('button', { class: 'btn sm danger', text: 'Remover', onclick: () => { S.pages[S.page].buttons[S.sel] = null; S.sel = -1; saveSoon(); refreshGrid(); renderInspector(); } })));

    const name = h('input', { type: 'text', value: b.label, maxlength: 40, placeholder: 'Nome do botão' });
    name.addEventListener('input', () => { b.label = name.value; touch(); });
    host.append(field('Nome', h('div', { class: 'inline' }, name, sw(b.showLabel !== false, (v) => { b.showLabel = v; touch(); }))));

    // ícone
    const tabs = h('div', { class: 'seg', style: { marginBottom: '8px' } }, [['glyph', 'Símbolos'], ['emoji', 'Emoji'], ['image', 'Imagem']].map(([id, l]) => h('button', { class: S.iconTab === id ? 'on' : '', text: l, onclick: () => { S.iconTab = id; renderInspector(); } })));
    const iconBody = h('div');
    if (S.iconTab === 'glyph') {
      const grid = h('div', { class: 'glyph-grid' });
      XD.GLYPH_LIST.forEach((g) => grid.append(h('button', { class: 'gchip' + (b.icon.type === 'glyph' && b.icon.value === g ? ' on' : ''), title: XD.GLYPHS[g].l, html: XD.glyphSvg(g), onclick: () => { b.icon = { type: 'glyph', value: g }; touch(); renderInspector(); } })));
      iconBody.append(grid);
    } else if (S.iconTab === 'emoji') {
      const em = h('input', { type: 'text', value: b.icon.type === 'emoji' ? b.icon.value : '', placeholder: 'Digite ou cole um emoji', maxlength: 8 });
      em.addEventListener('input', () => { if (em.value) { b.icon = { type: 'emoji', value: em.value }; touch(); } });
      const eg = h('div', { class: 'emoji-grid' }, EMOJIS.map((e) => h('button', { text: e, onclick: () => { b.icon = { type: 'emoji', value: e }; em.value = e; touch(); } })));
      iconBody.append(em, eg);
    } else {
      const prev = b.icon.type === 'image' ? h('img', { class: 'imgprev', src: b.icon.value }) : null;
      const bar = h('div', { class: 'inline', style: { flexWrap: 'wrap' } }, prev,
        h('button', { class: 'btn sm', text: 'Escolher imagem…', onclick: async () => { const d = await pickImage(); if (d) { b.icon = { type: 'image', value: d }; touch(); renderInspector(); } else toast('Imagem inválida', true); } }));
      if (b.action.type === 'app' && b.action.path) bar.append(h('button', { class: 'btn sm', text: 'Ícone do programa', onclick: async () => { const r = await inv('app:describe', b.action.path); if (r && r.icon) { b.icon = { type: 'image', value: r.icon }; touch(); renderInspector(); } else toast('Não consegui extrair o ícone', true); } }));
      if (b.action.type === 'url' && b.action.url) bar.append(h('button', { class: 'btn sm', text: 'Ícone do site', onclick: async () => { const d = await inv('icon:favicon', b.action.url); if (d) { b.icon = { type: 'image', value: d }; touch(); renderInspector(); } else toast('Site sem ícone (ou sem internet)', true); } }));
      iconBody.append(bar, h('div', { class: 'mini', text: 'PNG, JPG ou WebP. Fundo transparente fica melhor.' }));
    }
    host.append(field('Ícone', tabs, iconBody));
    host.append(field('Cor do botão', swatches(b.color, (c) => { b.color = c; touch(); renderInspector(); })));

    // ação
    const sel = h('select', {}, ACTIONS.map(([id, l]) => h('option', { value: id, text: l, selected: b.action.type === id })));
    sel.addEventListener('change', () => { initAction(b.action, sel.value); touch(); renderInspector(); });
    host.append(field('Ao tocar', sel));
    actionFields(b).forEach((f) => host.append(f));
    if (b.action.type !== 'none' && b.action.type !== 'page') {
      host.append(h('div', { class: 'field' }, h('div', { class: 'inline' }, h('div', { style: { flex: 1 } }, 'Pedir confirmação no celular', h('div', { class: 'mini', text: 'Bom para desligar/reiniciar' })), sw(!!b.confirm, (v) => { b.confirm = v; saveSoon(); }))));
      host.append(h('div', { class: 'field' }, h('div', { class: 'inline' }, h('div', { style: { flex: 1 } }, 'Pedir PIN no celular', h('div', { class: 'mini', text: 'Defina o PIN em Ajustes › Segurança' })), sw(!!b.protect, (v) => { b.protect = v; saveSoon(); }))));
      host.append(h('div', { class: 'field' }, h('div', { class: 'inline' }, h('div', { style: { flex: 1 } }, 'Botão de alternar (liga/desliga)', h('div', { class: 'mini', text: 'Acende quando ligado, bom para mutar e modos' })), sw(!!b.toggle, (v) => { b.toggle = v; saveSoon(); renderInspector(); }))));
      if (b.toggle) {
        const l2 = h('input', { type: 'text', placeholder: 'Nome quando ligado (ex.: Mutado)', value: b.label2 || '' }); l2.addEventListener('input', () => { b.label2 = l2.value; saveSoon(); });
        host.append(field('Quando ligado', l2, swatches(b.color2 || '#30D158', (c) => { b.color2 = c; saveSoon(); renderInspector(); })));
      }
    }
    if (b.action.type !== 'none') {
      const has = b.action2 && b.action2.type && b.action2.type !== 'none';
      const s2 = h('select', {}, [['none', 'Nenhuma']].concat(SIMPLE.filter(([id]) => id !== 'none')).map(([id, l]) => h('option', { value: id, text: l, selected: (has ? b.action2.type : 'none') === id })));
      b.action2 = b.action2 || { type: 'none' };
      s2.addEventListener('change', () => { initAction(b.action2, s2.value); saveSoon(); renderInspector(); });
      host.append(field('Ao segurar o dedo (toque longo)', s2));
      if (has) actionFields(b, b.action2).forEach((f) => host.append(f));
    }
    if (b.action.type !== 'none' && b.action.type !== 'page') {
      host.append(h('button', { class: 'btn', style: { width: '100%' }, text: 'Testar agora no PC', onclick: async () => { await flushSave(); const r = await inv('action:test', b.action); toast(r.ok ? 'Executado ✓' : r.error, !r.ok); } }));
    }
  }

  function actionFields(b, act) {
    const a = act || b.action; const out = [];
    const X = S.actx; const sv = () => (X ? X.save() : sv()); const rr = () => (X ? X.rerender() : rr()); const tc = () => (X ? X.touch() : touch());
    const text = (key, ph, area) => { const el = h(area ? 'textarea' : 'input', area ? { placeholder: ph, value: a[key] || '' } : { type: 'text', placeholder: ph, value: a[key] || '' }); el.addEventListener('input', () => { a[key] = el.value; sv(); }); return el; };
    switch (a.type) {
      case 'app': {
        const path = text('path', 'C:\\Program Files\\...\\programa.exe');
        out.push(field('Programa', h('div', { class: 'inline' }, path, h('button', { class: 'btn sm', text: 'Escolher…', onclick: async () => { const r = await inv('pick:app'); if (!r) return; a.path = r.path; if (!b.label || b.label === 'Novo') b.label = r.name.slice(0, 20); if (r.icon) { b.icon = { type: 'image', value: r.icon }; S.iconTab = 'image'; } tc(); rr(); } }))),
          field('Argumentos (opcional)', text('args', '--fullscreen')));
        break;
      }
      case 'url': {
        out.push(field('Endereço', text('url', 'https://… ou spotify: / steam:// / discord://')));
        break;
      }
      case 'hotkey': {
        const el = text('keys', 'ctrl+shift+m');
        const rec = h('button', { class: 'btn sm', text: 'Gravar' });
        rec.onclick = () => {
          if (S.recording) return;
          rec.textContent = 'Pressione…'; el.value = '';
          const fn = (e) => { e.preventDefault(); e.stopPropagation(); const c = comboFromEvent(e); if (!c) return; document.removeEventListener('keydown', fn, true); S.recording = null; a.keys = c; el.value = c; rec.textContent = 'Gravar'; sv(); };
          S.recording = fn; document.addEventListener('keydown', fn, true);
        };
        out.push(field('Combinação', h('div', { class: 'inline' }, el, rec), h('div', { class: 'mini', text: 'Ex.: ctrl+shift+m · win+d · alt+f4 · f13 (F13–F24 são ótimos para o OBS)' })));
        break;
      }
      case 'text': {
        out.push(field('Texto a digitar', text('text', 'Escreva aqui…', true)),
          h('div', { class: 'field' }, h('div', { class: 'inline' }, h('div', { style: { flex: 1 }, text: 'Pressionar Enter no final' }), sw(!!a.enter, (v) => { a.enter = v; sv(); }))));
        break;
      }
      case 'media': {
        const s = h('select', {}, MEDIA.map(([id, l]) => h('option', { value: id, text: l, selected: a.key === id })));
        s.addEventListener('change', () => { a.key = s.value; sv(); });
        out.push(field('Controle', s)); break;
      }
      case 'system': {
        const s = h('select', {}, Object.keys(S.sys).map((id) => h('option', { value: id, text: S.sys[id], selected: a.cmd === id })));
        s.addEventListener('change', () => { a.cmd = s.value; if (['shutdown', 'restart', 'logoff'].includes(a.cmd)) { b.confirm = true; rr(); } sv(); });
        out.push(field('Comando', s)); break;
      }
      case 'command': out.push(field('Comando (cmd)', text('command', 'start "" "C:\\jogo.exe" /min'))); break;
      case 'page': {
        const PG = X ? X.pages : S.pages; const CUR = X ? X.cur : S.page;
        const s = h('select', {}, (X && X.extraPages ? X.extraPages : []).map(([id, l]) => h('option', { value: id, text: l, selected: a.page === id })).concat(PG.map((p, i) => i === CUR ? null : h('option', { value: p.id, text: p.name, selected: a.page === p.id }))));
        s.addEventListener('change', () => { a.page = s.value; sv(); });
        out.push(field('Página de destino', PG.length > 1 || (X && X.extraPages) ? s : h('div', { class: 'mini', text: 'Crie outra página primeiro (+ Página).' })));
        break;
      }
      case 'webhook': {
        const m = h('select', {}, [['GET', 'GET (só chamar)'], ['POST', 'POST (enviar dados)']].map(([id, l]) => h('option', { value: id, text: l, selected: a.method === id })));
        m.addEventListener('change', () => { a.method = m.value; sv(); });
        out.push(field('Endereço (http/https)', text('url', 'http://homeassistant.local:8123/api/webhook/minha-luz')), field('Método', m), field('Corpo (opcional, JSON ou texto)', text('body', '{"ligar": true}', true)));
        break;
      }
      case 'obs': {
        const s = h('select', {}, OBS_CMDS.map(([id, l]) => h('option', { value: id, text: l, selected: a.cmd === id })));
        s.addEventListener('change', () => { a.cmd = s.value; sv(); rr(); });
        out.push(field('Comando do OBS', s));
        if (a.cmd === 'scene' || a.cmd === 'mute') out.push(field(a.cmd === 'scene' ? 'Nome da cena' : 'Nome da fonte de áudio', text('arg', a.cmd === 'scene' ? 'Jogo' : 'Mic/Aux')));
        out.push(h('div', { class: 'mini', text: 'No OBS: Ferramentas › Configurações do servidor WebSocket › ativar. Depois informe a senha em Ajustes › OBS.' }));
        break;
      }
      case 'macro': {
        a.steps = a.steps || [];
        a.steps.forEach((st, k) => {
          const t = h('select', {}, SIMPLE.filter(([id]) => id !== 'none').map(([id, l]) => h('option', { value: id, text: l, selected: st.action.type === id })));
          t.addEventListener('change', () => { initAction(st.action, t.value); sv(); rr(); });
          const w = h('input', { type: 'number', min: 0, max: 30000, step: 100, value: st.wait, style: { width: '84px' } }); w.addEventListener('input', () => { st.wait = Math.max(0, Math.min(30000, Number(w.value) || 0)); sv(); });
          const card = h('div', { class: 'macrostep' }, h('div', { class: 'inline' }, h('b', { text: (k + 1) + '.' }), t, h('button', { class: 'btn sm danger', text: '✕', onclick: () => { a.steps.splice(k, 1); sv(); rr(); } })));
          actionFields({ label: '', action: st.action }, st.action).forEach((f) => card.append(f));
          card.append(h('div', { class: 'inline' }, h('span', { class: 'mini', text: 'Esperar depois (ms)' }), w));
          out.push(card);
        });
        out.push(h('button', { class: 'btn sm', text: '+ Adicionar passo', onclick: () => { if (a.steps.length >= 12) return toast('Máximo de 12 passos', true); const st = { action: { type: 'url' }, wait: 400 }; initAction(st.action, 'url'); a.steps.push(st); sv(); rr(); } }));
        break;
      }
      default:
    }
    return out;
  }

  // ---------- APARÊNCIA ----------
  function rowSeg(label, desc, value, opts, onPick) {
    return h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: label }), desc && h('div', { class: 'd', text: desc })),
      h('div', { class: 'seg' }, opts.map(([id, l]) => h('button', { class: value === id ? 'on' : '', text: l, onclick: () => onPick(id) }))));
  }
  function rowStep(label, value, min, max, onChange) {
    return h('div', { class: 'row' }, h('div', { class: 'grow t', text: label }),
      h('div', { class: 'stepper' }, h('button', { text: '−', onclick: () => value > min && onChange(value - 1) }), h('b', { text: String(value) }), h('button', { text: '+', onclick: () => value < max && onChange(value + 1) })));
  }
  function rowSwitch(label, desc, value, onChange) { return h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: label }), desc && h('div', { class: 'd', text: desc })), sw(value, onChange)); }

  function accentRow(list, value, onPick) {
    const w = h('div', { class: 'swatches' });
    list.forEach((c) => w.append(h('button', { class: 'sw' + (c.toLowerCase() === String(value).toLowerCase() ? ' on' : ''), style: { background: 'linear-gradient(180deg,' + c + ',' + c + 'bb)' }, title: c, onclick: () => onPick(c) })));
    return w;
  }

  const STYLES = [['glossy', 'Brilhante'], ['flat', 'Plano'], ['glass', 'Cristal'], ['neon', 'Neon'], ['outline', 'Contorno'], ['aurora', 'Aurora'], ['minimal', 'Minimalista'], ['retro', 'Retrô'], ['soft', 'Suave'], ['cyber', 'Cyber'], ['pastel', 'Pastel'], ['mono', 'Mono']];
  function renderLook() {
    const v = $('view'); v.textContent = ''; const s = S.settings;
    const set = async (p) => { await setS(p); renderLook(); };
    const accents = ['#0A84FF', '#22D3EE', '#30D158', '#BF5AF2', '#FF375F', '#FF9F0A'];
    const samples = [['Chrome', 'globe', '#0A84FF'], ['Música', 'music', '#30D158'], ['Câmera', 'camera', '#FF9F0A']];
    const themes = h('div', { class: 'themes' }, STYLES.map(([id, label]) => h('button', { class: 'theme' + (s.iconStyle === id ? ' on' : ''), onclick: () => set({ iconStyle: id }) },
      h('div', { class: 'tpv', 'data-style': id, 'data-shape': s.iconShape, 'data-labels': s.showLabels }, samples.map((x) => h('div', { class: 'cell' }, XD.makeTile({ label: x[0], showLabel: true, color: x[2], icon: { type: 'glyph', value: x[1] } })))), h('span', { text: label }))));
    const firstBtn = S.pages.find((p) => p.type === 'buttons') || S.pages[0];
    v.append(h('h1', { class: 'h1', text: 'Aparência' }), h('p', { class: 'sub', text: 'Tudo aqui vale para o app e para o painel do celular.' }),
      firstBtn && firstBtn.buttons ? h('div', { class: 'stagebox', style: { marginBottom: '8px' } }, deckEl(firstBtn, false, 'ed-deck')) : null,
      h('div', { class: 'group-title', text: 'Tema dos ícones' }), themes,
      h('div', { class: 'group-title', text: 'Botões' }),
      h('div', { class: 'group' },
        rowSeg('Forma', null, s.iconShape, [['squircle', 'Arredondado'], ['circle', 'Círculo'], ['rounded', 'Suave'], ['square', 'Quadrado']], (id) => set({ iconShape: id })),
        rowSeg('Textos dos botões', 'Esconda os nomes para deixar só os ícones', s.showLabels, [['auto', 'Mostrar'], ['hide', 'Esconder']], (id) => set({ showLabels: id })),
        rowSeg('Tamanho do nome', null, s.labelSize, [['sm', 'Pequeno'], ['md', 'Médio'], ['lg', 'Grande']], (id) => set({ labelSize: id })),
        rowSeg('Fundo do painel', null, s.background, [['dark', 'Escuro'], ['black', 'Preto (OLED)'], ['aurora', 'Aurora']], (id) => set({ background: id }))),
      h('div', { class: 'group-title', text: 'Grade e tela' }),
      h('div', { class: 'group' },
        rowSeg('Posição do celular', 'Trocar inverte colunas e linhas', s.orientation, [['landscape', 'Deitado'], ['portrait', 'Em pé'], ['auto', 'Automático']], (id) => id !== s.orientation && set(id === 'auto' ? { orientation: id } : { orientation: id, cols: s.orientation === 'auto' ? s.cols : s.rows, rows: s.orientation === 'auto' ? s.rows : s.cols })),
        rowStep('Colunas', s.cols, 2, 8, (n) => set({ cols: n })), rowStep('Linhas', s.rows, 1, 6, (n) => set({ rows: n })),
        rowSwitch('Adaptar a qualquer tela', 'Se girar o aparelho ou usar outro tamanho, a grade troca colunas por linhas sozinha', s.adaptive, (x) => setS({ adaptive: x })),
        rowSwitch('Prévia no tamanho real do celular', s.screenW ? 'Tela detectada: ' + s.screenW + '×' + s.screenH : 'Conecte o celular uma vez para detectar', s.autoAspect, (x) => set({ autoAspect: x }))),
      h('div', { class: 'group-title', text: 'Cor de destaque' }),
      h('div', { class: 'group' }, h('div', { class: 'row' }, h('div', { class: 'grow t', text: 'Cor' }), accentRow(accents, s.accent, (c) => set({ accent: c })))),
      h('div', { class: 'group', style: { marginTop: '14px' } }, rowSwitch('Vibrar ao tocar', 'Retorno tátil no celular', s.haptics, (x) => setS({ haptics: x }))));
  }

  // ---------- ATUALIZAÇÕES (app/src/updater.js) ----------
  const hhmm = (t) => { try { return new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } };
  const ddmm = (t) => { try { return new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } };
  function updateChip() {
    const u = S.state && S.state.update; const c = $('upd-chip'); if (!c) return;
    const upd = !!(u && u.status === 'available' && !u.reinstall.length); const f = fwPending();
    c.hidden = !upd && !f; c.textContent = upd || !f ? '⬆ Atualização disponível' : f.running ? 'Gravando firmware…' : '⬆ Firmware novo da placa';
    $('ver').textContent = 'v' + S.state.version + (u && u.current.short ? ' · ' + u.current.short + (u.current.dirty ? '*' : '') : '');
  }
  // firmware mais novo que o da placa: grava daqui mesmo (Ajustes e aba Placa ESP32 usam a mesma função)
  const fwPending = () => { const f = S.state && S.state.boardFw; return f && (f.running || (f.board > 0 && f.have > f.board)) ? f : null; };
  let fwBusy = false;
  async function flashBoard(port) {
    if (fwBusy) return; fwBusy = true;
    try {
      const st = await inv('esp:state'); if (!st.flasher.firmware) return toast('Firmware não encontrado', true);
      const ports = await inv('esp:ports').catch(() => []);
      port = port || ((await inv('esp:get').catch(() => null)) || {}).port || (ports.find((p) => p.esp) || {}).path;
      if (!port) return toast('Conecte a placa no cabo USB (ou escolha a porta em Placa ESP32 › Conexão)', true);
      const ok = await modal({ title: 'Gravar o firmware v' + st.flasher.firmware.version + ' na placa?', text: 'Porta ' + port + '. Segure o botão BOOT da placa, clique em Gravar e só solte quando a porcentagem aparecer. Não tire o cabo até terminar.', okText: 'Gravar' });
      if (!ok) return;
      if (!st.flasher.esptool) { toast('Baixando o gravador (esptool)…'); const d = await inv('esp:esptool'); if (!d.ok) return toast('Falhou: ' + d.error, true); }
      toast('Gravando em ' + port + '…');
      const r = await inv('esp:flash', { port }); toast(r.ok ? 'Firmware gravado ✓' : r.error, !r.ok);
    } catch (e) { toast(String(e && e.message || e), true); } finally { fwBusy = false; }
  }
  function firmwareRow() {
    const f = fwPending(); if (!f) return null;
    return h('div', { class: 'group', style: { marginBottom: '8px' } }, h('div', { class: 'row' }, h('span', { class: 'dot warn' }),
      h('div', { class: 'grow' }, h('div', { class: 't', text: f.running ? f.msg || 'Gravando…' : 'Firmware v' + f.have + ' disponível para a placa ESP32' }), h('div', { class: 'd', text: f.running ? 'Não tire o cabo da placa' : 'A sua está na v' + f.board + '. Precisa do cabo USB.' })),
      h('button', { class: 'btn sm primary', disabled: f.running, text: f.running ? 'Gravando…' : 'Gravar na placa', onclick: () => flashBoard() })));
  }
  function updateSection() {
    const u = S.state.update; const out = [h('div', { class: 'group-title', text: 'Atualizações' }), firmwareRow()].filter(Boolean);
    if (!u || !u.enabled) {
      out.push(h('div', { class: 'group' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: 'Atualizar pelo GitHub' }), h('div', { class: 'd', text: 'Funciona no app instalado. No modo de desenvolvimento o app já roda o código da pasta.' })))));
      return out;
    }
    const busy = !!u.busy || u.status === 'applying' || u.status === 'restart';
    const check = async () => { const r = await inv('update:check'); S.state.update = r; renderSettings(); updateChip(); };
    const apply = async () => {
      const ok = await modal({ title: 'Atualizar agora?', text: 'O Cranko Deck vai baixar a versão nova e reiniciar. Leva poucos segundos. Se ela não abrir direito, o app volta sozinho para a versão atual.', okText: 'Atualizar e reiniciar' });
      if (!ok) return;
      const r = await inv('update:apply'); if (!r.ok) toast(r.error, true); else toast('Reiniciando com a versão nova…');
    };
    const rollback = async () => {
      const ok = await modal({ title: 'Voltar para a versão anterior?', text: 'O app reinicia com a versão anterior e não oferece esta de novo até sair um commit mais novo.', okText: 'Voltar e reiniciar', danger: true });
      if (!ok) return;
      const r = await inv('update:rollback'); if (!r.ok) toast(r.error, true);
    };
    const cur = u.current;
    const curT = 'Versão ' + S.state.version + (cur.sha ? ' (' + cur.short + ')' + (cur.dirty ? ' com alterações locais' : '') : '');
    const curD = [cur.fromUpdate ? 'Atualizada pelo app' : 'Do instalador', u.currentSubject, cur.date && ddmm(cur.date)].filter(Boolean).join(' · ');
    const n = u.total || u.commits.length;
    const msg = {
      idle: 'Ainda não verificado. O app confere sozinho a cada 30 minutos.',
      checking: 'Verificando no GitHub…',
      uptodate: 'Está em dia' + (u.checkedAt ? ' · verificado às ' + hhmm(u.checkedAt) : ''),
      available: (u.reinstall.length ? 'Há uma versão nova, mas ela precisa de reinstalação' : n + (n === 1 ? ' novidade disponível' : ' novidades disponíveis')) + (u.remoteVersion ? ' · v' + u.remoteVersion : ''),
      bad: 'A versão mais nova foi desfeita porque não abriu direito. Aguardando o próximo commit.',
      auth: 'O Git deste PC não está com acesso ao repositório. Clique em "Entrar no GitHub" e faça login na janela que abrir.',
      nogit: 'O Git não está instalado neste PC. Instale o Git para Windows e faça login no GitHub uma vez.',
      error: u.error || 'Falha ao verificar',
      applying: 'Baixando e preparando a versão nova…',
      restart: 'Reiniciando…'
    }[u.status] || '';
    const tone = { available: 'ok', uptodate: 'ok', auth: 'warn', nogit: 'warn', error: 'bad', bad: 'warn' }[u.status];
    const acts = [];
    if (u.status === 'nogit') acts.push(h('button', { class: 'btn sm', text: 'Baixar o Git', onclick: () => inv('open:external', 'https://git-scm.com/download/win') }));
    acts.push(h('button', { class: 'btn sm', disabled: busy, text: u.status === 'auth' ? 'Entrar no GitHub' : u.status === 'checking' ? 'Verificando…' : 'Verificar agora', onclick: check }));
    if (u.status === 'available' && !u.reinstall.length) acts.push(h('button', { class: 'btn sm primary', disabled: busy, text: 'Atualizar', onclick: apply }));
    const g = h('div', { class: 'group' },
      h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: curT }), h('div', { class: 'd', text: curD }))),
      h('div', { class: 'row' }, tone && h('span', { class: 'dot ' + tone }), h('div', { class: 'grow' }, h('div', { class: 't', text: msg })), acts));
    if (u.rolledBack) g.append(h('div', { class: 'row' }, h('span', { class: 'dot warn' }), h('div', { class: 'grow' }, h('div', { class: 't', text: 'A versão ' + u.rolledBack + ' não abriu direito' }), h('div', { class: 'd', text: 'O app voltou sozinho para a versão anterior.' })), h('button', { class: 'btn sm', text: 'OK', onclick: async () => { await inv('update:dismiss'); S.state = await inv('state:get'); renderSettings(); } })));
    if (u.status === 'available' && u.reinstall.length) g.append(h('div', { class: 'row' }, h('span', { class: 'dot warn' }), h('div', { class: 'grow' }, h('div', { class: 't', text: 'Gere o instalador de novo (npm run build) e reinstale' }), h('div', { class: 'd', text: 'Motivo: ' + u.reinstall.join('; ') + '.' }))));
    if (u.status === 'available') for (const t of u.notes) g.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'd', text: t }))));
    if (cur.fromUpdate || u.canRollback) g.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: 'Voltar para a versão anterior' }), h('div', { class: 'd', text: 'Se algo parou de funcionar depois de atualizar' })), h('button', { class: 'btn sm', disabled: busy, text: 'Voltar', onclick: rollback })));
    out.push(g);
    if ((u.status === 'available' || u.status === 'bad') && u.commits.length) {
      const list = h('div', { class: 'group', style: { marginTop: '8px' } });
      u.commits.slice(0, 8).forEach((c) => list.append(h('div', { class: 'upd-commit' }, h('code', { text: c.sha }), h('span', { class: 's', text: c.subject }), h('span', { class: 'w', text: ddmm(c.date) }))));
      if (u.commits.length > 8 || n > 8) list.append(h('div', { class: 'upd-commit' }, h('span', { class: 'w', text: 'e mais ' + (Math.max(n, u.commits.length) - 8) + '…' })));
      out.push(h('div', { class: 'mini', style: { margin: '10px 0 0 12px' }, text: 'O que muda' }), list);
    }
    return out;
  }

  // ---------- AJUSTES ----------
  // As seções são montadas como antes (título + grupo) e depois distribuídas
  // em categorias, mostradas uma de cada vez com um submenu à esquerda.
  const SET_CATS = [
    { id: 'geral', name: 'Geral', desc: 'Atualizações, Windows e ajuda', glyph: 'sliders', color: '#8E8E93', titles: ['Atualizações', 'Windows', 'Registro e ajuda'] },
    { id: 'celular', name: 'Celular', desc: 'Cabo, tela e desligamento', glyph: 'power', color: '#30D158', titles: ['Celular', 'Comportamento ao desligar o computador', 'Desligar o painel'] },
    { id: 'rede', name: 'Wi‑Fi e segurança', desc: 'Acesso sem cabo e PIN', glyph: 'wifi', color: '#0A84FF', titles: ['Acesso pelo Wi‑Fi', 'Segurança'] },
    { id: 'painel', name: 'Painel e páginas', desc: 'Troca automática e modo noturno', glyph: 'grid', color: '#BF5AF2', titles: ['Troca automática de páginas', 'Modo noturno'] },
    { id: 'som', name: 'Caixa de som', desc: 'O celular toca o som do PC', glyph: 'headphones', color: '#FF375F', titles: ['Caixa de som'] },
    { id: 'musica', name: 'Música e Discord', desc: 'Tocando agora, YouTube, Spotify e Discord', glyph: 'music', color: '#30D158', titles: ['Música, YouTube, Spotify e Discord'] },
    { id: 'integ', name: 'Integrações', desc: 'OBS, redes sociais, clima e hardware', glyph: 'layers', color: '#FF9F0A', titles: ['OBS Studio', 'Redes sociais', 'Clima', 'Monitor de hardware'] },
    { id: 'avancado', name: 'Avançado', desc: 'ADB, porta local e backup', glyph: 'terminal', color: '#64D2FF', titles: ['Ferramentas'] }
  ];
  const fold = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function renderSettings() {
    const v = $('view'); const src = h('div');
    const prevQ = document.activeElement && document.activeElement.id === 'set-q' ? document.activeElement : null;
    const caret = prevQ ? prevQ.selectionStart : null;
    buildSettings(src);
    // agrupa: cada título leva os elementos que vêm depois dele até o próximo título
    const secs = []; let cur = null;
    for (const el of [...src.children]) {
      if (el.classList.contains('group-title')) { cur = { title: el.textContent, nodes: [el] }; secs.push(cur); } else if (cur) cur.nodes.push(el); else { cur = { title: '', nodes: [el] }; secs.push(cur); }
    }
    const catOf = (t) => (SET_CATS.find((c) => c.titles.includes(t)) || SET_CATS[0]).id;
    const order = (t) => { for (const c of SET_CATS) { const i = c.titles.indexOf(t); if (i >= 0) return i; } return 99; };
    const byCat = {}; SET_CATS.forEach((c) => { byCat[c.id] = []; });
    secs.forEach((x) => byCat[catOf(x.title)].push(x));
    SET_CATS.forEach((c) => byCat[c.id].sort((a, b) => order(a.title) - order(b.title)));
    const count = (c) => byCat[c.id].reduce((n, x) => n + x.nodes.reduce((m, el) => m + el.querySelectorAll(':scope > .row').length, 0), 0);
    if (!SET_CATS.some((c) => c.id === S.setCat)) S.setCat = 'geral';
    const q = fold((S.setQ || '').trim());

    const pane = h('div', { class: 'set-pane' });
    if (q) {
      let any = false;
      SET_CATS.forEach((c) => {
        const hits = byCat[c.id].filter((x) => fold(x.nodes.map((n) => n.textContent).join(' ')).includes(q));
        if (!hits.length) return; any = true;
        pane.append(h('div', { class: 'set-hit-cat' }, badge(c.glyph, c.color), c.name));
        hits.forEach((x) => pane.append(...x.nodes));
      });
      if (!any) pane.append(h('div', { class: 'set-empty', text: 'Nenhum ajuste encontrado para “' + S.setQ.trim() + '”.' }));
    } else {
      const c = SET_CATS.find((x) => x.id === S.setCat);
      pane.append(h('div', { class: 'set-head' }, h('span', { class: 'nav-badge set-big', style: { background: 'linear-gradient(180deg,' + c.color + 'f0,' + c.color + 'b0)' }, html: XD.glyphSvg(c.glyph) }),
        h('div', {}, h('h2', { text: c.name }), h('div', { class: 'd', text: c.desc }))));
      byCat[c.id].forEach((x) => pane.append(...x.nodes));
    }

    const search = h('input', { id: 'set-q', type: 'search', placeholder: 'Buscar ajuste', value: S.setQ || '' });
    search.addEventListener('input', () => { S.setQ = search.value; clearTimeout(S._setQt); S._setQt = setTimeout(renderSettings, 160); });
    const menu = h('nav', { class: 'set-menu' }, search,
      ...SET_CATS.map((c) => h('button', { class: 'set-cat' + (!q && S.setCat === c.id ? ' on' : ''), onclick: () => { S.setCat = c.id; S.setQ = ''; v.scrollTop = 0; renderSettings(); } },
        badge(c.glyph, c.color), h('span', { class: 'grow', text: c.name }), h('span', { class: 'n', text: String(count(c)) }))));
    v.textContent = '';
    v.append(h('h1', { class: 'h1', text: 'Ajustes' }), h('p', { class: 'sub', text: 'Escolha uma área à esquerda ou busque pelo nome do ajuste.' }), h('div', { class: 'set-layout' }, menu, pane));
    if (prevQ) { search.focus(); search.setSelectionRange(caret, caret); }
  }
  function buildSettings(v) {
    const s = S.settings; const st = S.state;
    const set = async (p) => { await setS(p); };
    const browser = h('select', { style: { width: '180px' } }, [['auto', 'Padrão do celular'], ['chrome', 'Google Chrome'], ['samsung', 'Samsung Internet']].map(([id, l]) => h('option', { value: id, text: l, selected: s.phoneBrowser === id })));
    browser.addEventListener('change', () => set({ phoneBrowser: browser.value }));
    v.append(...updateSection(),
      h('div', { class: 'group-title', text: 'Windows' }),
      h('div', { class: 'group' },
        rowSwitch('Iniciar com o Windows', st.packaged ? 'Abre em segundo plano e já ativa o painel se o celular estiver conectado.' : 'Funciona no app instalado (.exe). No modo de desenvolvimento fica desligado.', s.autoStart, (x) => set({ autoStart: x })),
        rowSwitch('Iniciar minimizado na bandeja', 'Quando abrir junto com o Windows', s.startHidden, (x) => set({ startHidden: x })),
        rowSwitch('Fechar para a bandeja', 'O botão vermelho mantém o painel funcionando', s.closeToTray, (x) => set({ closeToTray: x }))),
      h('div', { class: 'group-title', text: 'Celular' }),
      h('div', { class: 'group' },
        rowSwitch('Abrir o painel ao conectar o cabo', 'A imagem do Stream Deck aparece sozinha no celular', s.autoOpenOnPhone, (x) => set({ autoOpenOnPhone: x })),
        rowSwitch('Entrar em tela cheia automaticamente', 'Dá um toque na tela do celular para ativar a tela cheia', s.autoTap, (x) => set({ autoTap: x })),
        rowSwitch('Manter a tela ligada enquanto no USB', 'Avançado: usa o ADB. O painel já pede tela ligada sozinho.', s.adbStayAwake, (x) => set({ adbStayAwake: x })),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: 'Navegador do celular' }), h('div', { class: 'd', text: 'Onde o painel será aberto' })), browser)),
      h('div', { class: 'group-title', text: 'Comportamento ao desligar o computador' }),
      h('div', { class: 'group' },
        rowSwitch('Gerenciamento automático do celular', 'Ao desligar o PC ou perder a conexão, encerra o painel e a câmera e economiza bateria; ao religar, desperta a tela e reabre o painel.', s.autoManagePhone !== false, async (x) => { await set({ autoManagePhone: x }); renderSettings(); }),
        rowSeg('Ação no celular', {
          max_battery: 'Encerra o Deck e a câmera, apaga a tela e ativa a economia de bateria máxima compatível (restaura ao religar o PC).',
          screen_off: 'Encerra o Deck e a câmera e apenas apaga a tela do celular, sem alterar o modo de economia de bateria.',
          shutdown: 'Encerra o Deck e envia o comando de desligamento completo do Android quando compatível.'
        }[s.pcShutdownMode || 'max_battery'], s.pcShutdownMode || 'max_battery', [
          ['max_battery', 'Economia máxima'],
          ['screen_off', 'Apenas apagar tela'],
          ['shutdown', 'Desligar completamente']
        ], async (x) => { await set({ pcShutdownMode: x }); renderSettings(); }),
        (s.pcShutdownMode === 'shutdown') && h('div', { class: 'row' },
          h('span', { class: 'dot warn' }),
          h('div', { class: 'grow' },
            h('div', { class: 't', style: { color: '#FF9F0A' }, text: 'Aviso sobre desligamento completo' }),
            h('div', { class: 'd', text: 'Depois que o celular for desligado, o ADB normalmente não conseguirá ligá-lo novamente. Será necessário ligar o aparelho manualmente.' })
          )
        ),
        s.powerSavedByApp && h('div', { class: 'row' },
          h('span', { class: 'dot ok' }),
          h('div', { class: 'grow' },
            h('div', { class: 't', text: 'Economia de bateria ativa pelo Cranko Deck' }),
            h('div', { class: 'd', text: 'Será restaurada automaticamente ao religar o painel ou a câmera.' })
          ),
          h('button', { class: 'btn sm', text: 'Restaurar agora', onclick: async () => { const r = await inv('power:restore'); S.state = await inv('state:get'); S.settings = S.state.settings; toast(r.ok ? 'Modo de energia restaurado' : (r.error || 'Não foi possível restaurar'), !r.ok); renderSettings(); } })
        )),
      h('div', { class: 'group-title', text: 'Ferramentas' }),
      h('div', { class: 'group' },
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: 'ADB (ponte USB do Google)' }), h('div', { class: 'd', text: st.adb.adbFound ? 'Pronto para uso' : 'Não encontrado' })),
          h('button', { class: 'btn sm', text: st.adb.adbFound ? 'Reparar' : 'Baixar', onclick: st.adb.adbFound ? repairAdb : downloadAdb })),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: 'Porta local' }), h('div', { class: 'd', text: 'Em uso: ' + st.server.port + ' (somente neste PC)' }))),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: 'Backup dos botões' })),
          h('button', { class: 'btn sm', text: 'Exportar', onclick: async () => { const r = await inv('config:export'); if (r.ok) toast('Botões exportados'); } }),
          h('button', { class: 'btn sm', text: 'Importar', onclick: async () => { const r = await inv('config:import'); if (r.ok) { S.settings = r.config.settings; S.pages = r.config.pages; S.social = r.config.social.accounts; if (window.XDUI) XDUI.resetSocialDraft(); S.page = 0; S.sel = -1; applyAccent(); toast('Botões importados'); } else if (r.error) toast(r.error, true); } }))));
    XDUI.settingsExtras(v, set);
    if (XDUI.settingsMore) XDUI.settingsMore(v, set);
  }

  // ---------- SOBRE ----------
  const APP_UPDATES = [
    {
      version: '1.0',
      date: '15/12/2026',
      title: 'Lançamento inicial',
      items: [
        'Painel Stream Deck no Android via USB (ADB) e Wi-Fi com QR Code, temas, macros, toque longo, PIN e páginas especiais ao vivo (Relógio, Clima, Hardware, Tocando agora, Discord, Widgets e Redes Sociais).',
        'Cranko Deck Mini: janela flutuante independente no Windows com barra superior retrátil, Sempre no topo, modo edição sincronizado com o Hub, botão rápido de pasta, rotação automática, ocultar tela na transição e inicialização com o Windows.',
        'Webcam Android via USB com aplicativo auxiliar nativo Cranko Cam (v1.2.0), driver virtual UnityCapture (Discord/OBS/Zoom) e distribuição manual do APK com QR Code.',
        'Gerenciamento automático de tela, desconexão e economia máxima de bateria do celular ao desligar/religar o PC.',
        'Caixa de som do PC no celular (PCM baixa latência), monitoramento de CPU/GPU (NVIDIA e AMD) e suporte completo à placa física ESP32 CYD (simulador, Spotify, letras LRCLIB, alertas e agenda de brilho).',
        'Ajustes organizados por categorias com busca e atualizador integrado.'
      ]
    }
  ];

  function renderAbout() {
    const v = $('view'); v.textContent = '';
    const updGroup = h('div', { class: 'group' }, APP_UPDATES.map((u) =>
      h('div', { class: 'row', style: { alignItems: 'flex-start', flexDirection: 'column', gap: '8px' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', width: '100%' } },
          h('span', { style: { display: 'inline-flex', padding: '2px 8px', borderRadius: '99px', background: 'color-mix(in srgb, var(--accent) 22%, transparent)', color: 'var(--accent)', fontSize: '11.5px', fontWeight: '700' }, text: 'v' + u.version }),
          h('b', { style: { fontSize: '13.5px' }, text: u.title }),
          h('span', { style: { marginLeft: 'auto', fontSize: '11.5px', color: 'var(--text3)' }, text: u.date })
        ),
        h('ul', { style: { margin: '0', paddingLeft: '18px', display: 'grid', gap: '5px', fontSize: '12.5px', color: 'var(--text2)', lineHeight: '1.45' } },
          u.items.map((it) => h('li', { text: it }))
        )
      )
    ));
    v.append(h('div', { class: 'about' }, h('div', { class: 'brand-icon' }, h('i'), h('i'), h('i'), h('i')),
      h('h1', { class: 'h1', text: 'Cranko Deck' }), h('p', { class: 'sub', text: 'Versão ' + S.state.version + ' · seu celular Android vira um Stream Deck por USB' }),
      h('p', { style: { color: '#22d3ee', fontWeight: '600', margin: '0 0 14px' }, text: 'Cranko Enterprise' })),
      h('div', { class: 'group-title', text: 'Como funciona' }),
      h('div', { class: 'group' }, [
        ['USB + ADB', 'O cabo cria um túnel seguro entre o PC e o celular. Nada passa pela internet.'],
        ['Painel no navegador', 'O celular abre uma página local (localhost) com os seus botões em tela cheia.'],
        ['Toque = ação no PC', 'Cada toque chega ao Cranko Deck, que executa o atalho, programa, site ou comando.']
      ].map((r) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: r[0] }), h('div', { class: 'd', text: r[1] }))))),
      h('div', { class: 'group-title', text: 'Atualizações' }),
      updGroup);
  }

  // ---------- inicialização ----------
  async function poll() {
    try {
      const st = await inv('state:get');
      const a = st.adb;
      const w = st.webcam || {};
      const u = st.update || {};
      const bf = st.boardFw || {};
      const sig = JSON.stringify([bf.have, bf.board, bf.running, bf.running && bf.msg, u.status, u.busy, u.remote, u.error, u.rolledBack, u.checkedAt, a.status, a.serial, a.model, a.battery, a.adbFound, st.server.clients, st.server.port, st.send, st.speaker, st.settings && st.settings.speakerOn, st.settings && st.settings.powerSavedByApp, w.on, w.driverInstalled, w.driverBusy, w.apkInstalled, w.apkCameraGranted, w.apkBusy, w.apkBuildBusy, w.apkBuildStep, w.apkName, w.bridgeState, w.phoneState, w.facing, w.res, w.fpsTarget, w.receiving]);
      S.state = st;
      chip(); updateChip();
      if (sig !== S.sig) { S.sig = sig; if (S.view === 'home') renderHome(); if (S.view === 'settings') renderSettings(); if (S.view === 'camera' && window.XDUI && XDUI.renderCamera) XDUI.renderCamera($('view')); }
    } catch (_) { /* janela fechando */ }
  }

  async function init() {
    try {
      const [cfg, st, sys] = await Promise.all([inv('config:get'), inv('state:get'), inv('system:list')]);
      S.settings = cfg.settings; S.pages = cfg.pages; S.social = (cfg.social && cfg.social.accounts) || []; S.state = st; S.sys = sys || {}; if (!hist.length) hist.push(JSON.stringify(S.pages));
    } catch (e) { document.body.textContent = 'Erro ao iniciar: ' + e.message; return; }
    applyAccent();
    $('ver').textContent = 'v' + S.state.version; updateChip();
    $('upd-chip').onclick = () => setView('settings');
    $('b-close').onclick = () => inv('win:close'); $('b-min').onclick = () => inv('win:minimize'); $('b-max').onclick = () => inv('win:maximize');
    window.addEventListener('dragover', (e) => e.preventDefault()); window.addEventListener('drop', (e) => e.preventDefault());
    window.addEventListener('blur', () => $('lights').classList.add('inactive')); window.addEventListener('focus', () => $('lights').classList.remove('inactive'));
    window.addEventListener('beforeunload', () => { if (saveTimer) inv('config:save', S.pages); });
    if (window.api && window.api.on) {
      window.api.on('hub:config', (cfg) => {
        if (!cfg || !cfg.settings || !Array.isArray(cfg.pages)) return;
        if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
        S.settings = cfg.settings;
        S.pages = cfg.pages;
        if (cfg.social && Array.isArray(cfg.social.accounts)) S.social = cfg.social.accounts;
        if (S.page >= S.pages.length) S.page = 0;
        if (S.sel >= 0 && (!S.pages[S.page] || !S.pages[S.page].buttons || !S.pages[S.page].buttons[S.sel])) S.sel = -1;
        applyAccent();
        if (S.view === 'home') renderHome();
        else if (S.view === 'buttons') renderEditor();
        else if (S.view === 'look') renderLook();
        else if (S.view === 'settings') renderSettings();
      });
    }
    renderNav(); chip(); render();
    setInterval(poll, 1000);
  }
  // placas de vídeo do PC (o monitor de hardware leva alguns segundos para achar as AMD na 1ª vez)
  async function gpuList() {
    for (let i = 0; i < 5; i++) {
      try { const d = await inv('data:get'); const g = d && d.hw && d.hw.gpus; if (g && g.length) return g; } catch (_) { /* */ }
      await new Promise((r) => setTimeout(r, 1200));
    }
    return [];
  }
  window.XDUI = { h, S, inv, toast, gpuList, modal, flashBoard, sw, saveSoon, rowSeg, rowStep, rowSwitch, aspect, renderSettings, rerenderInspector: () => renderPageInspector(),
    actionFields, initAction, field, swatches, pickImage, comboFromEvent, ACTIONS, SIMPLE, EMOJIS, setView };
  init();
})();
