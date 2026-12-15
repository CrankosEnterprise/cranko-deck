/* Cranko Deck - editores das páginas especiais, contas sociais e prévia ao vivo (PC) */
(function () {
  'use strict';
  const U = window.XDUI; const h = U.h; const S = U.S; const inv = U.inv;
  const PL = XD.PLATFORMS;

  const CLOCK_T = [['neon', 'Neon'], ['flip', 'Flip'], ['analog', 'Analógico'], ['minimal', 'Minimal'], ['matrix', 'Matrix'], ['world', 'Mundo']];
  const HW_T = [['rings', 'Anéis'], ['bars', 'Barras'], ['graphs', 'Gráficos'], ['hud', 'HUD'], ['compact', 'Compacto']];
  const SO_T = [['cards', 'Cartões'], ['spotlight', 'Destaque'], ['ticker', 'Letreiro']];
  const HW_M = { cpu: 'CPU', cpuTemp: 'Temp. CPU', cpuClock: 'Clock CPU', ram: 'RAM', gpu: 'GPU', gpuTemp: 'Temp. GPU', gpuMem: 'VRAM', gpuPower: 'Energia GPU', gpuClock: 'Clock GPU', gpuFan: 'Ventoinha GPU', disk: 'Disco', netDown: 'Download', netUp: 'Upload', uptime: 'Tempo ligado' };
  const PAGE_INFO = {
    buttons: ['Botões', 'Atalhos, programas, sites e comandos', 'grid', '#0A84FF'],
    clock: ['Relógio', '6 modelos animados em tela cheia', 'clock', '#22D3EE'],
    weather: ['Clima agora', 'Céu animado, temperatura e horas', 'cloud', '#5AC8FA'],
    forecast: ['Previsão da semana', 'Até 7 dias, cartões ou gráfico', 'calendar', '#FF9F0A'],
    hardware: ['Monitor de hardware', 'CPU, GPU, RAM, rede e discos', 'cpu', '#30D158'],
    social: ['Redes sociais', 'Seguidores com contagem animada', 'heart', '#FF375F'],
    widgets: ['Widgets', 'Blocos que você monta (14 tipos)', 'layers', '#BF5AF2'],
    nowplaying: ['Tocando agora', 'YouTube, Spotify e players, com capa e controles', 'music', '#1DB954'],
    speaker: ['Caixa de som', 'O celular toca o som do PC, com alto-falantes vibrando', 'headphones', '#FF9F0A'],
    audio: ['Visualizador de áudio', 'Barras, espelho, anel ou onda ao ritmo do som', 'headphones', '#22D3EE'],
    discord: ['Discord', 'Mudo e surdo com um toque, ao vivo', 'discord', '#5865F2'],
    video: ['Vídeo do YouTube', 'Vídeo, playlist ou live tocando como fundo', 'video', '#FF2D3D']
  };
  const WIDGET_T = Object.assign({}, XD.WIDGET_LABELS || {});
  const SIZES = [['s', 'Pequeno'], ['w', 'Largo'], ['t', 'Alto'], ['l', 'Grande'], ['x', 'Faixa inteira']];
  const COLORS = ['#22D3EE', '#0A84FF', '#30D158', '#BF5AF2', '#FF375F', '#FF9F0A'];
  const uid = (p) => p + Math.random().toString(36).slice(2, 8);

  // ---------- janela de escolha ----------
  function picker(title, items) {
    return new Promise((resolve) => {
      const root = document.getElementById('modal-root');
      const close = (v) => { root.textContent = ''; resolve(v); };
      const grid = h('div', { class: 'picker' }, items.map((it) => h('button', { class: 'pick', onclick: () => close(it.id) },
        h('span', { class: 'nav-badge', style: { background: 'linear-gradient(180deg,' + it.color + 'f0,' + it.color + 'b0)' }, html: XD.glyphSvg(it.glyph) }),
        h('span', { class: 'pk' }, h('b', { text: it.name }), h('small', { text: it.desc })))));
      root.append(h('div', { class: 'scrim', onmousedown: (e) => { if (e.target.classList.contains('scrim')) close(null); } },
        h('div', { class: 'modal wide' }, h('h4', { text: title }), grid, h('div', { class: 'acts' }, h('button', { class: 'btn', text: 'Cancelar', onclick: () => close(null) })))));
    });
  }
  U.pickPageType = () => picker('Que tipo de página?', Object.keys(PAGE_INFO).map((id) => ({ id, name: PAGE_INFO[id][0], desc: PAGE_INFO[id][1], glyph: PAGE_INFO[id][2], color: PAGE_INFO[id][3] })));

  // ---------- prévia ao vivo ----------
  let pv = null; let pvTimer = 0; let pvData = { weather: null, social: null, hw: null }; let pvCtx = null; let pvWx = 0;
  U.stopPreview = function () { if (pv) { pv.destroy(); pv = null; } clearInterval(pvTimer); pvTimer = 0; pvCtx = null; };
  function startPreview(box, page) {
    U.stopPreview();
    pvCtx = XD.makeCtx(S.settings, S.social, pvData);
    pv = XD.mountPage(box, page, pvCtx);
    if (page.type === 'widgets') enableWidgetDrag(box, page);
    const tick = async () => {
      try { const d = await inv('data:get'); if (!pvCtx || !d) return; if (d.hw) pvCtx.emit('hw', d.hw); if (d.media) pvCtx.emit('media', d.media); if (d.discord) pvCtx.emit('discord', d.discord); if (d.weather && (!pvData.weather || d.weather.updated !== pvData.weather.updated)) pvCtx.emit('weather', d.weather); if (d.social && d.social.updated !== (pvData.social && pvData.social.updated)) pvCtx.emit('social', d.social); if (d.quotes && d.quotes.updated !== (pvData.quotes && pvData.quotes.updated)) { pvData.quotes = d.quotes; pvCtx.emit('quotes', d.quotes); } } catch (_) { /* */ }
    };
    tick(); pvTimer = setInterval(tick, 1000);
  }
  function enableWidgetDrag(box, page) {
    const o = page.opts; let from = -1;
    box.querySelectorAll('.wg').forEach((el) => {
      el.setAttribute('draggable', 'true');
      el.addEventListener('dragstart', (e) => { from = Number(el.dataset.idx); el.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/xw', String(from)); });
      el.addEventListener('dragend', () => { el.classList.remove('dragging'); box.querySelectorAll('.drag-over').forEach((x) => x.classList.remove('drag-over')); });
      el.addEventListener('dragover', (e) => { if (from < 0) return; e.preventDefault(); el.classList.add('drag-over'); });
      el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
      el.addEventListener('drop', (e) => {
        e.preventDefault(); const to = Number(el.dataset.idx); if (from < 0 || from === to) return;
        const a = o.widgets; const [m] = a.splice(from, 1); a.splice(to, 0, m); from = -1;
        U.saveSoon(); refreshPreview(page); U.rerenderInspector();
      });
      el.addEventListener('click', () => {
        const card = document.querySelector('.wcard[data-i="' + el.dataset.idx + '"]'); if (!card) return;
        document.querySelectorAll('.wcard .wbody').forEach((b) => { b.style.display = 'none'; });
        const b = card.querySelector('.wbody'); if (b) b.style.display = ''; card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    });
  }
  let remountT = 0;
  function refreshPreview(page) { clearTimeout(remountT); remountT = setTimeout(() => { const box = document.getElementById('pv-box'); if (box) { pvData.weather = null; pvData.social = null; startPreview(box, page); } }, 250); }

  U.pagePreview = function (page) {
    const box = h('div', { class: 'pv-box', id: 'pv-box' });
    const s = S.settings;
    const wrap = h('div', { class: 'ed-deck pv', 'data-bg': s.background, style: { '--ar': U.aspect(), padding: 0 } }, box);
    if (s.orientation === 'portrait') { wrap.style.maxWidth = '250px'; wrap.style.margin = '0 auto'; }
    setTimeout(() => startPreview(box, page), 0);
    return wrap;
  };

  // ---------- peças de formulário ----------
  const field = (label, ...k) => h('div', { class: 'field' }, h('label', { text: label }), ...k);
  function chips(value, opts, onPick) { return h('div', { class: 'chips' }, opts.map(([id, l]) => h('button', { class: 'chip' + (value === id ? ' on' : ''), text: l, onclick: (e) => { e.currentTarget.parentNode.querySelectorAll('.chip').forEach((c) => c.classList.remove('on')); e.currentTarget.classList.add('on'); onPick(id); } }))); }
  function toggleRow(label, value, onChange) { return h('div', { class: 'inl' }, h('span', { text: label }), U.sw(value, onChange)); }
  function swatchRow(value, onPick) { const w = h('div', { class: 'swatches' }); const set = (c) => { w.querySelectorAll('.sw').forEach((x) => x.classList.toggle('on', x.title.toLowerCase() === c.toLowerCase())); onPick(c); }; COLORS.forEach((c) => w.append(h('button', { class: 'sw' + (c.toLowerCase() === String(value).toLowerCase() ? ' on' : ''), style: { background: 'linear-gradient(180deg,' + c + ',' + c + 'bb)' }, title: c, onclick: () => set(c) }))); w.append(h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value) ? value : '#22D3EE', class: 'colorin', oninput: (e) => onPick(e.target.value) })); return w; }
  function text(value, ph, onInput, w) { const i = h('input', { type: 'text', value: value || '', placeholder: ph || '', style: w ? { width: w } : {} }); i.addEventListener('input', () => onInput(i.value)); return i; }
  function num(value, min, max, onInput) { const i = h('input', { type: 'number', value: value == null ? '' : value, min, max, style: { width: '110px' } }); i.addEventListener('input', () => onInput(i.value === '' ? null : Number(i.value))); return i; }

  // ---------- troca automática (por página) ----------
  U.pageRotation = function (page) {
    const box = h('div', { class: 'rotbox' });
    const on = S.settings.autoRotate;
    box.append(h('h4', { text: 'Troca automática' }),
      toggleRow('Entrar na troca automática', page.auto !== false && !!page.auto, (v) => { page.auto = v; U.saveSoon(); }),
      toggleRow('Ocultar na transição automática', !!page.hideInAuto, (v) => { page.hideInAuto = v; U.saveSoon(); }),
      field('Tempo nesta página (segundos, 0 = padrão)', num(page.secs || 0, 0, 3600, (v) => { page.secs = v || 0; U.saveSoon(); })),
      h('p', { class: 'note', text: on ? 'A troca está ligada em Ajustes › Troca automática de páginas.' : 'A troca está desligada. Ligue em Ajustes › Troca automática de páginas.' }));
    return box;
  };

  // ---------- modelos de widgets ----------
  const WTPL = {
    pc: ['Painel do PC', 4, [['clock', 'w'], ['weather', 'w'], ['cpu', 's'], ['gpu', 's'], ['ram', 's'], ['net', 's']]],
    gamer: ['Gamer', 4, [['cpu', 's'], ['gpu', 's'], ['cpuTemp', 's'], ['gpuTemp', 's'], ['ram', 's'], ['disk', 's'], ['net', 'w']]],
    mesa: ['Mesa', 4, [['date', 's'], ['clock', 's'], ['calendar', 'l'], ['weather', 'w'], ['quote', 'w']]],
    produtivo: ['Produtividade', 4, [['clock', 's'], ['todo', 'l'], ['timer', 's'], ['quotes', 'w'], ['weather', 's']]],
    redes: ['Criador de conteúdo', 4, [['clock', 's'], ['followers', 'w'], ['weather', 's'], ['timer', 's'], ['countdown', 's'], ['cpu', 's']]]
  };

  // ---------- opções por tipo ----------
  U.pageOptions = function (page) {
    const o = page.opts = page.opts || {};
    const ch = () => { U.saveSoon(); refreshPreview(page); };
    const set = (k, v) => { o[k] = v; ch(); };
    const box = h('div');
    const title = h('h3', {}, PAGE_INFO[page.type][0]);
    box.append(title);
    const t = page.type;
    if (t === 'clock') {
      box.append(field('Modelo', chips(o.template || 'neon', CLOCK_T, (v) => { set('template', v); U.rerenderInspector(); })),
        field('Cor', swatchRow(o.color || '#22D3EE', (c) => set('color', c))),
        field('Opções', toggleRow('Formato 24 horas', o.h24 !== false, (v) => set('h24', v)), toggleRow('Mostrar segundos', o.seconds !== false, (v) => set('seconds', v)), toggleRow('Mostrar data', o.date !== false, (v) => set('date', v))));
      if ((o.template || 'neon') !== 'world') box.append(field('Fuso horário (vazio = o do PC)', text(o.tz, 'America/Sao_Paulo', (v) => set('tz', v.trim()))));
      else {
        const z = o.zones && o.zones.length ? o.zones.slice() : ['America/Sao_Paulo', 'America/New_York', 'Europe/London', 'Asia/Tokyo'];
        box.append(field('Cidades (fusos IANA, até 4)', ...z.concat(z.length < 4 ? new Array(4 - z.length).fill('') : []).map((v, i) => text(v, 'Europe/Paris', (x) => { const a = (o.zones && o.zones.length ? o.zones : z).slice(); while (a.length < 4) a.push(''); a[i] = x.trim(); o.zones = a.filter(Boolean); ch(); }))));
      }
    } else if (t === 'weather') {
      box.append(field('Opções', toggleRow('Detalhes (umidade, vento…)', o.details !== false, (v) => set('details', v)), toggleRow('Previsão por hora', o.hourly !== false, (v) => set('hourly', v))),
        h('p', { class: 'note', text: 'A cidade e a unidade (°C/°F) ficam em Ajustes › Clima.' }));
    } else if (t === 'forecast') {
      box.append(field('Layout', chips(o.layout || 'cards', [['cards', 'Cartões'], ['list', 'Lista'], ['chart', 'Gráfico']], (v) => set('layout', v))),
        field('Dias', chips(String(o.days || 7), [['3', '3'], ['5', '5'], ['7', '7']], (v) => set('days', Number(v)))),
        h('p', { class: 'note', text: 'A cidade fica em Ajustes › Clima.' }));
    } else if (t === 'hardware') {
      const cur = new Set(o.metrics && o.metrics.length ? o.metrics : ['cpu', 'gpu', 'ram', 'gpuTemp', 'netDown', 'netUp']);
      const mw = h('div', { class: 'chips wrap' }, Object.keys(HW_M).map((k) => h('button', { class: 'chip' + (cur.has(k) ? ' on' : ''), text: HW_M[k], onclick: (e) => { if (cur.has(k)) { if (cur.size <= 1) return; cur.delete(k); } else { if (cur.size >= 12) return U.toast('Máximo de 12 itens', true); cur.add(k); } e.currentTarget.classList.toggle('on', cur.has(k)); o.metrics = Object.keys(HW_M).filter((x) => cur.has(x)); ch(); } })));
      box.append(field('Modelo', chips(o.template || 'rings', HW_T, (v) => set('template', v))), field('Cor', swatchRow(o.accent || '#30D158', (c) => set('accent', c))), field('O que mostrar (até 12)', mw),
        field('Disco monitorado', text(o.drive, 'C', (v) => set('drive', v.trim().slice(0, 3)), '90px')));
      const gf = field('Placa de vídeo', h('p', { class: 'note', text: 'Procurando as placas de vídeo…' }));
      box.append(gf, h('p', { class: 'note', text: 'Placas NVIDIA e AMD funcionam sozinhas. Temperatura da CPU: nos Ryzen com vídeo integrado vem do próprio chip; nos outros, precisa do LibreHardwareMonitor (Ajustes › Monitor de hardware).' }));
      U.gpuList().then((gs) => {
        const sel = o.gpu === 'both' ? 'both' : Number(o.gpu) === 1 ? '1' : '0';
        gf.lastChild.replaceWith(gs.length < 2 ? h('p', { class: 'note', text: gs.length ? 'Uma placa encontrada: ' + gs[0].short + '.' : 'Nenhuma placa de vídeo encontrada.' })
          : chips(sel, [['0', gs[0].short], ['1', gs[1].short], ['both', 'As duas']], (v) => set('gpu', v === 'both' ? 'both' : Number(v))));
      });
    } else if (t === 'social') {
      const sel = new Set(o.accounts || []);
      const list = S.social || [];
      box.append(field('Modelo', chips(o.template || 'cards', SO_T, (v) => set('template', v))), field('Opções', toggleRow('Mostrar ganho de 24h / 7 dias', o.delta !== false, (v) => set('delta', v))));
      if ((o.template || 'cards') !== 'cards') box.append(field('Trocar a cada (segundos)', num(o.rotateSec || 8, 3, 120, (v) => v && set('rotateSec', v))));
      box.append(field('Contas (nenhuma marcada = todas)', list.length ? h('div', { class: 'chips wrap' }, list.map((a) => h('button', { class: 'chip' + (sel.has(a.id) ? ' on' : ''), text: a.label || a.handle || a.platform, onclick: (e) => { if (sel.has(a.id)) sel.delete(a.id); else sel.add(a.id); e.currentTarget.classList.toggle('on', sel.has(a.id)); o.accounts = list.map((x) => x.id).filter((x) => sel.has(x)); ch(); } }))) : h('p', { class: 'note', text: 'Nenhuma conta ainda. Abra “Redes sociais” no menu lateral.' })));
    } else if (t === 'widgets') {
      o.widgets = o.widgets || [];
      const tpl = h('div', { class: 'chips wrap' }, Object.keys(WTPL).map((k) => h('button', { class: 'chip', text: WTPL[k][0], onclick: async () => {
        if (o.widgets.length && !(await U.modal({ title: 'Aplicar modelo “' + WTPL[k][0] + '”?', text: 'Isso substitui os widgets atuais desta página.', okText: 'Aplicar' }))) return;
        o.widgets = WTPL[k][2].map(([type, size]) => ({ id: uid('w'), type, size, o: {} })); o.cols = WTPL[k][1]; ch(); U.rerenderInspector();
      } })));
      box.append(field('Modelos prontos', tpl), h('p', { class: 'note', text: 'Dica: na prévia ao lado, arraste um widget para trocar de lugar e clique nele para editar.' }),
        field('Colunas (0 = automático)', num(o.cols || 0, 0, 6, (v) => { o.cols = v || 0; ch(); })),
        field('Cor de destaque', swatchRow(o.accent || '#0A84FF', (c) => set('accent', c))));
      const wl = h('div', { class: 'wlist' });
      const draw = () => {
        wl.textContent = '';
        o.widgets.forEach((w, i) => wl.append(widgetCard(w, i, o, ch, draw)));
        wl.append(h('button', { class: 'btn sm', text: '+ Adicionar widget', onclick: async () => { if (o.widgets.length >= 16) return U.toast('Máximo de 16 widgets', true); const id = await picker('Qual widget?', Object.keys(WIDGET_T).map((k) => ({ id: k, name: WIDGET_T[k], desc: '', glyph: 'layers', color: '#BF5AF2' }))); if (id) { o.widgets.push({ id: uid('w'), type: id, size: id === 'calendar' ? 'l' : 's', o: {} }); ch(); draw(); } } }));
      };
      draw(); box.append(wl);
    } else if (t === 'nowplaying') {
      box.append(field('Modelo', chips(o.template || 'cover', [['cover', 'Capa grande'], ['compact', 'Compacto']], (v) => set('template', v))),
        field('Opções', toggleRow('Fundo desfocado com a capa', o.blur !== false, (v) => set('blur', v))),
        h('p', { class: 'note', text: 'Funciona com o YouTube aberto no navegador, o Spotify do PC e outros players. Spotify oficial e Discord ficam em Ajustes.' }));
    } else if (t === 'speaker') {
      const on = !!(S.settings && S.settings.speakerOn);
      box.append(field('Caixa de som', toggleRow('Usar o celular como caixa de som', on, async (v) => { await inv('settings:set', { speakerOn: v }); if (S.settings) S.settings.speakerOn = v; }), toggleRow('Silenciar o PC enquanto o celular toca', !(S.settings && S.settings.speakerMutePc === false), async (v) => { await inv('settings:set', { speakerMutePc: v }); if (S.settings) S.settings.speakerMutePc = v; })),
        h('p', { class: 'note', text: 'Ligado, o celular (pelo cabo USB) vira a caixa de som do PC: o som de tudo o que toca no Windows sai nele e a tela mostra os alto-falantes vibrando. Toque uma vez na tela do celular para liberar o som. A situação aparece em Painel › Caixa de som, e o volume em Ajustes.' }),
        field('Estilo', chips(o.template || 'duo', [['duo', 'Dois alto-falantes'], ['single', 'Um grande'], ['club', 'Equalizador']], (v) => set('template', v))),
        field('Cor', swatchRow(o.accent || '#22D3EE', (c) => set('accent', c))),
        field('Opções', toggleRow('Cores do arco-íris (barras)', !!o.rainbow, (v) => set('rainbow', v))),
        field('Sensibilidade', num(o.sensitivity || 6, 1, 10, (v) => v && set('sensitivity', v))));
    } else if (t === 'audio') {
      box.append(field('Estilo', chips(o.template || 'bars', [['bars', 'Barras'], ['mirror', 'Espelho'], ['ring', 'Anel'], ['wave', 'Onda']], (v) => set('template', v))),
        field('Cor', swatchRow(o.accent || '#22D3EE', (c) => set('accent', c))),
        field('Opções', toggleRow('Cores do arco-íris', !!o.rainbow, (v) => set('rainbow', v)), toggleRow('Marcadores de pico (barras)', o.peaks !== false, (v) => set('peaks', v))),
        field('Sensibilidade', num(o.sensitivity || 6, 1, 10, (v) => v && set('sensitivity', v))),
        h('p', { class: 'note', text: 'Captura o som que sai do PC. A prévia aqui mostra só uma animação; o som real aparece no celular.' }));
    } else if (t === 'video') {
      const ok = h('p', { class: 'note', text: '' });
      const check = (v) => { const p = window.XDYT.parse(v); ok.textContent = !v ? 'Cole o link de um vídeo, playlist ou live do YouTube.' : p ? ('Reconhecido: ' + (p.kind === 'playlist' ? 'playlist' : p.list ? 'vídeo dentro de playlist' : 'vídeo') + '.') : 'Esse link não parece ser do YouTube.'; ok.style.color = !v || p ? '' : '#ff9f0a'; };
      check(o.url || '');
      box.append(field('Acompanhar o YouTube do PC', toggleRow('Tocar aqui o vídeo que está rodando no navegador do PC', o.follow !== false, (v) => set('follow', v))),
        field('Vídeo fixo (quando nada estiver tocando no PC)', text(o.url || '', 'https://www.youtube.com/watch?v=…', (v) => { check(v); set('url', v.trim()); })), ok,
        field('Formato da tela do vídeo', chips(o.ratio || 'auto', [['auto', 'Tela toda'], ['16:9', '16:9'], ['18:9', '18:9'], ['19.5:9', '19,5:9'], ['20:9', '20:9'], ['21:9', '21:9'], ['4:3', '4:3']], (v) => set('ratio', v))),
        field('Ajuste dentro desse formato', chips(o.fit || 'cover', [['cover', 'Preencher (corta as pontas)'], ['contain', 'Mostrar inteiro']], (v) => set('fit', v))),
        field('Relógio por cima', chips(o.clock || 'none', [['none', 'Sem relógio'], ['time', 'Hora'], ['timedate', 'Hora e data']], (v) => set('clock', v))),
        field('Opções', toggleRow('Som no celular (o som do PC continua normal)', o.mute === false, (v) => set('mute', !v)), toggleRow('Repetir ao terminar', o.loop !== false, (v) => set('loop', v))),
        field('Escurecer o vídeo (%)', num(o.dim == null ? 25 : o.dim, 0, 80, (v) => v != null && set('dim', v))),
        h('p', { class: 'note', text: 'Com "Acompanhar" ligado, o celular toca o mesmo vídeo que está no YouTube do PC, no mesmo ponto, pausando e retomando junto. O som sai só pelo PC; o botão no canto da tela do celular liga o som dele. O celular precisa de internet (Wi‑Fi ou dados).' }));
    } else if (t === 'discord') {
      box.append(field('Cor', swatchRow(o.accent || '#5865F2', (c) => set('accent', c))),
        h('p', { class: 'note', text: 'Precisa do Discord aberto no PC e da conexão feita em Ajustes › Música, YouTube, Spotify e Discord.' }));
    }
    return box;
  };

  function widgetCard(w, i, o, ch, redraw) {
    w.o = w.o || {};
    const set = (k, v) => { w.o[k] = v; ch(); };
    const body = h('div', { class: 'wbody' });
    const t = w.type;
    if (['clock', 'countdown', 'timer', 'followers'].includes(t)) body.append(field('Nome', text(w.o.label, '', (v) => set('label', v))));
    if (t === 'clock') body.append(field('Fuso (vazio = PC)', text(w.o.tz, 'Asia/Tokyo', (v) => set('tz', v.trim()))));
    if (t === 'countdown') body.append(field('Data final (AAAA-MM-DD)', text(w.o.target, '2026-12-25', (v) => set('target', v.trim()))));
    if (t === 'timer') body.append(field('Minutos', num(w.o.minutes || 25, 1, 180, (v) => v && set('minutes', v))));
    if (t === 'text') body.append(field('Texto', text(w.o.text, 'Seu texto', (v) => set('text', v))));
    if (t === 'quote' || t === 'todo') { const ta = h('textarea', { rows: 3, placeholder: 'Uma frase por linha', value: (w.o.list || []).join('\n') }); ta.addEventListener('input', () => set('list', ta.value.split('\n').map((x) => x.trim()).filter(Boolean))); body.append(field(t === 'todo' ? 'Tarefas (uma por linha)' : 'Frases', ta)); }
    if (t === 'followers') { const sel = h('select', {}, [h('option', { value: '', text: 'Primeira conta' })].concat((S.social || []).map((a) => h('option', { value: a.id, text: a.label || a.handle || a.platform, selected: w.o.accountId === a.id })))); sel.addEventListener('change', () => set('accountId', sel.value)); body.append(field('Conta', sel)); }
    body.append(field('Tamanho', chips(w.size, SIZES, (v) => { w.size = v; ch(); })), field('Cor', swatchRow(w.o.color || '#0A84FF', (c) => set('color', c))));
    const move = (d) => { const j = i + d; if (j < 0 || j >= o.widgets.length) return; const a = o.widgets; [a[i], a[j]] = [a[j], a[i]]; ch(); redraw(); };
    const head = h('div', { class: 'whead' }, h('b', { text: WIDGET_T[t] || t }), h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm ghost', text: '↑', onclick: () => move(-1) }), h('button', { class: 'btn sm ghost', text: '↓', onclick: () => move(1) }),
      h('button', { class: 'btn sm ghost danger', text: 'Remover', onclick: () => { o.widgets.splice(i, 1); ch(); redraw(); } }));
    const card = h('div', { class: 'wcard', 'data-i': i }, head, body);
    body.style.display = 'none'; head.addEventListener('click', (e) => { if (e.target.tagName === 'BUTTON') return; body.style.display = body.style.display === 'none' ? '' : 'none'; });
    return card;
  }

  // ---------- CONTAS SOCIAIS ----------
  let draft = null; let secretsDraft = {}; let status = null;
  U.renderSocial = async function (v) {
    v.textContent = '';
    status = await inv('social:status');
    if (!draft) draft = JSON.parse(JSON.stringify(S.social || []));
    const snap = {}; (status.snapshot.accounts || []).forEach((a) => { snap[a.id] = a; });
    const has = {}; (status.accounts || []).forEach((a) => { has[a.id] = a.has; });
    v.append(h('h1', { class: 'h1', text: 'Redes sociais' }), h('p', { class: 'sub', text: 'Acompanhe seguidores de todas as plataformas. Mostre numa página do celular (Botões › + Página › Redes sociais).' }));
    if (!status.secretsAvailable) v.append(h('div', { class: 'warnbox', text: 'O cofre de chaves do Windows não está disponível: chaves de API não serão salvas (contas sem chave funcionam normalmente).' }));
    const list = h('div', { class: 'acclist' });
    const draw = () => {
      list.textContent = '';
      draft.forEach((a, i) => {
        const p = XD.PLATFORM_BY_ID[a.platform] || XD.PLATFORM_BY_ID.manual; const sn = snap[a.id];
        const st = sn ? (sn.count != null ? XD.fmt.num(sn.count) + ' ' + p.unit + (sn.status === 'error' ? ' · ⚠ desatualizado' : '') : (sn.status === 'pending' ? 'Carregando…' : '⚠ ' + (sn.error || 'sem dados'))) : 'Salve para começar a ler';
        const badge = h('span', { class: 'sb-mini', style: { background: a.color || p.color }, text: p.name[0] });
        const body = h('div', { class: 'accbody' });
        body.append(h('p', { class: 'note', text: p.note }));
        const f = (label, input) => body.append(field(label, input));
        f('Nome exibido', text(a.label, p.name, (x) => { a.label = x; }));
        if (a.platform !== 'manual' && a.platform !== 'custom') f('Usuário / canal / ID', text(a.handle, p.ph, (x) => { a.handle = x; }));
        if (a.platform === 'manual' || a.platform === 'linkedin' || a.platform === 'kwai') f('Número atual (digite sempre que quiser atualizar)', num(a.manualValue, 0, 1e13, (x) => { a.manualValue = x; }));
        if (a.platform === 'custom') { f('URL que devolve JSON', text(a.customUrl, 'https://…', (x) => { a.customUrl = x.trim(); })); f('Caminho do número (ex.: data.followers)', text(a.customPath, 'data.followers', (x) => { a.customPath = x.trim(); })); }
        (p.secrets || []).forEach((name) => {
          const lbl = { apiKey: 'Chave da API', clientId: 'Client ID', clientSecret: 'Client Secret' }[name];
          const i2 = h('input', { type: 'password', placeholder: has[a.id] && has[a.id][name] ? '•••••• (salvo, digite para trocar)' : 'Cole aqui', autocomplete: 'off' });
          i2.addEventListener('input', () => { secretsDraft[a.id] = secretsDraft[a.id] || {}; secretsDraft[a.id][name] = i2.value === '' ? undefined : i2.value; });
          f(lbl + ' (guardada criptografada)', i2);
        });
        f('Meta de seguidores (0 = sem meta)', num(a.goal || 0, 0, 1e12, (x) => { a.goal = x || 0; }));
        f('Cor', swatchRow(a.color || p.color, (c) => { a.color = c; badge.style.background = c; }));
        body.append(h('button', { class: 'btn sm danger', text: 'Remover conta', onclick: () => { draft.splice(i, 1); draw(); } }));
        body.style.display = a._open ? '' : 'none';
        const head = h('div', { class: 'acchead', onclick: () => { a._open = !a._open; body.style.display = a._open ? '' : 'none'; } }, badge, h('div', { class: 'grow' }, h('div', { class: 't', text: (a.label || a.handle || p.name) }), h('div', { class: 'd', text: p.name + (a.handle ? ' · ' + a.handle : '') })), h('div', { class: 'val', text: st }));
        list.append(h('div', { class: 'acc' }, head, body));
      });
      if (!draft.length) list.append(h('div', { class: 'empty', text: 'Nenhuma conta ainda. Adicione a primeira abaixo.' }));
    };
    draw();
    const sel = h('select', {}, PL.map((p) => h('option', { value: p.id, text: p.name + (p.mode === 'api' ? '' : p.mode === 'scrape' ? ' (leitura da página)' : p.mode === 'manual' ? ' (manual)' : '') })));
    const add = h('button', { class: 'btn', text: '+ Adicionar conta', onclick: () => { if (draft.length >= 30) return U.toast('Máximo de 30 contas', true); const p = XD.PLATFORM_BY_ID[sel.value]; draft.push({ id: uid('s'), platform: p.id, handle: '', label: '', color: p.color, goal: 0, manualValue: null, customUrl: '', customPath: '', icon: null, _open: true }); draw(); } });
    const save = h('button', { class: 'btn primary', text: 'Salvar e atualizar', onclick: async () => {
      const accounts = draft.map((a) => { const c = Object.assign({}, a); delete c._open; return c; });
      const sec = {}; Object.keys(secretsDraft).forEach((id) => { const o = {}; for (const k of Object.keys(secretsDraft[id])) if (secretsDraft[id][k] !== undefined) o[k] = secretsDraft[id][k]; if (Object.keys(o).length) sec[id] = o; });
      const r = await inv('social:save', { accounts, secrets: sec });
      secretsDraft = {}; draft = null;
      if (r && r.config) { S.social = r.config.social.accounts; }
      U.toast(r && r.blocked ? 'Contas salvas, mas as chaves NÃO (cofre indisponível)' : 'Contas salvas · atualizando números…', !!(r && r.blocked));
      setTimeout(() => { if (S.view === 'social') U.renderSocial(document.getElementById('view')); }, 4000);
      U.renderSocial(document.getElementById('view'));
    } });
    v.append(list, h('div', { class: 'accadd' }, sel, add, h('span', { class: 'spacer' }), h('button', { class: 'btn', text: 'Atualizar agora', onclick: async () => { U.toast('Atualizando…'); await inv('social:refresh'); U.renderSocial(document.getElementById('view')); } }), save),
      h('div', { class: 'group-title', text: 'Sobre a precisão' }),
      h('div', { class: 'group' }, [['Oficial e exato', 'YouTube (com chave), GitHub, Reddit, Bluesky, Mastodon, Twitch, Spotify (com chave), Discord.'], ['Leitura da página pública', 'Instagram, TikTok, Facebook, X, Threads, Telegram, Pinterest, SoundCloud, Kick. Essas plataformas não têm API gratuita: podem bloquear ou arredondar o número. Se falhar, use Manual ou Endpoint próprio.'], ['Histórico', 'O app guarda o histórico no seu PC para calcular o ganho de 24h e 7 dias e desenhar o gráfico.']].map((r) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: r[0] }), h('div', { class: 'd', text: r[1] }))))));
  };
  U.resetSocialDraft = function () { draft = null; secretsDraft = {}; };

  // ---------- AJUSTES: clima, Wi‑Fi, monitor ----------
  U.settingsExtras = function (v, set) {
    const s = S.settings;
    const rot = (k, lo, hi) => num(s[k], lo, hi, (n) => { if (n == null) return; clearTimeout(U['_r' + k]); U['_r' + k] = setTimeout(() => set({ [k]: n }), 500); });
    const rrow = (t, d, input) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: t }), d && h('div', { class: 'd', text: d })), input);
    const cityIn = h('input', { type: 'text', placeholder: 'Digite a cidade e tecle Enter', style: { width: '230px' } });
    const res = h('div', { class: 'cityres' });
    cityIn.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter') return;
      res.textContent = 'Buscando…'; const r = await inv('weather:search', cityIn.value);
      res.textContent = '';
      if (!r.ok) return void (res.textContent = r.error);
      if (!r.results.length) return void (res.textContent = 'Nada encontrado.');
      r.results.forEach((c) => res.append(h('button', { class: 'btn sm', text: c.name, onclick: async () => { await set({ weatherName: c.name, weatherLat: c.lat, weatherLon: c.lon }); U.toast('Cidade definida: ' + c.name); inv('weather:refresh'); U.renderSettings(); } })));
    });
    const lan = h('div', { class: 'lan' });
    const drawLan = async () => {
      lan.textContent = '';
      if (!s.lanEnabled) return;
      if (U.lanPanel) { lan.append(U.lanPanel()); return; }
      const info = await inv('lan:info');
      info.urls.forEach((u) => lan.append(h('div', { class: 'lanrow' }, h('code', { text: u }), h('button', { class: 'btn sm', text: 'Copiar', onclick: () => { navigator.clipboard.writeText(u).then(() => U.toast('Endereço copiado')); } }))));
      if (!info.urls.length) lan.append(h('div', { class: 'd', text: 'Nenhuma rede Wi‑Fi/Ethernet encontrada.' }));
      lan.append(h('div', { class: 'd', text: 'Abra esse endereço no navegador de qualquer celular, tablet ou TV na mesma rede. A chave faz parte do link: não compartilhe.' }), h('button', { class: 'btn sm', text: 'Gerar nova chave', onclick: async () => { await inv('lan:newkey'); const c = await inv('config:get'); S.settings = c.settings; drawLan(); } }));
    };
    v.append(h('div', { class: 'group-title', text: 'Desligar o painel' }),
      h('div', { class: 'group' },
        U.rowSwitch('Desligar ao bloquear ou suspender o PC', 'Mostra a contagem, fecha o navegador e apaga a tela; liga sozinho ao desbloquear. Não liga de volta se você desligou à mão.', s.autoOffLock !== false, (x) => set({ autoOffLock: x })),
        rrow('Contagem antes de desligar (segundos)', 'Mostrada na tela do celular.', num(s.offSeconds, 1, 30, (n) => { if (n == null) return; clearTimeout(U._roff); U._roff = setTimeout(() => set({ offSeconds: n }), 500); })),
        U.rowSwitch('Apagar a tela do celular', 'Fecha o navegador e apaga a tela pelo cabo USB. Desligado: só fecha o navegador.', s.offSleepScreen, (x) => set({ offSleepScreen: x }))));
    v.append(h('div', { class: 'group-title', text: 'Troca automática de páginas' }),
      h('div', { class: 'group' },
        U.rowSwitch('Trocar de página sozinho', 'Passa pelas páginas marcadas, com efeito suave. Escolha quais em cada página (Botões › página › “Entrar na troca automática”).', s.autoRotate, async (x) => { await set({ autoRotate: x }); U.renderSettings(); }),
        U.rowSeg('Efeito', null, s.rotateFx, [['fade', 'Esmaecer'], ['zoom', 'Zoom suave'], ['slide', 'Deslizar']], (id) => set({ rotateFx: id }).then(() => U.renderSettings())),
        rrow('Tempo em cada página (segundos)', null, rot('rotateSec', 3, 3600)),
        rrow('Pausar após um toque (segundos)', 'Se você mexer no celular, a troca espera esse tempo.', rot('rotatePauseSec', 3, 600)),
        rrow('Voltar à rotação após ficar parado (segundos)', 'Se o celular ficar numa página de botões sem toque, volta para a rotação. 0 = nunca.', rot('rotateIdleSec', 0, 3600))),
      h('div', { class: 'group-title', text: 'Clima' }),
      h('div', { class: 'group' },
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: 'Cidade' }), h('div', { class: 'd', text: s.weatherName || 'Não definida' })), cityIn),
        h('div', { class: 'row' }, res),
        U.rowSeg('Unidade', null, s.units, [['c', '°C'], ['f', '°F']], (id) => set({ units: id }).then(() => U.renderSettings()))),
      h('div', { class: 'group-title', text: 'Monitor de hardware' }),
      h('div', { class: 'group' },
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: 'LibreHardwareMonitor (opcional)' }), h('div', { class: 'd', text: 'Para temperatura da CPU: abra o LibreHardwareMonitor › Options › Remote Web Server › Run. Endereço padrão abaixo.' })), text(s.lhmUrl, 'http://localhost:8085/data.json', (x) => { clearTimeout(U._lt); U._lt = setTimeout(() => set({ lhmUrl: x.trim() }), 600); }, '230px'))),
      h('div', { class: 'group-title', text: 'Redes sociais' }),
      h('div', { class: 'group' }, U.rowStep('Atualizar a cada (minutos)', s.socialIntervalMin, 1, 240, (n) => set({ socialIntervalMin: n }).then(() => U.renderSettings()))),
      h('div', { class: 'group-title', text: 'Acesso pelo Wi‑Fi' }),
      h('div', { class: 'group' }, U.rowSwitch('Permitir outros aparelhos pela rede', 'Use qualquer celular/tablet sem cabo. O Windows pode pedir permissão do Firewall.', s.lanEnabled, async (x) => { await set({ lanEnabled: x }); U.renderSettings(); }), h('div', { class: 'row' }, lan)));
    drawLan();
  };
})();
