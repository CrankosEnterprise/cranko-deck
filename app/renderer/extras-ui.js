/* Cranko Deck - extras da v1.4: modelos de página, OBS, PIN, modo noturno, registro, assistente */
(function () {
  'use strict';
  const U = window.XDUI; const h = U.h; const S = U.S; const inv = U.inv;
  const uid = (p) => p + Math.random().toString(36).slice(2, 8);
  const E = (e, label, color, action, extra) => Object.assign({ id: uid('b'), label, showLabel: true, color, icon: { type: 'emoji', value: e }, action, confirm: false }, extra || {});
  const hk = (keys) => ({ type: 'hotkey', keys });
  const url = (u) => ({ type: 'url', url: u });
  const sys = (cmd) => ({ type: 'system', cmd });
  const media = (key) => ({ type: 'media', key });

  // ---------- modelos de página ----------
  const TEMPLATES = {
    streamer: ['Streamer (OBS)', 'Cenas, gravação, live, mute e replay', () => [
      E('🎬', 'Gravar', '#FF375F', { type: 'obs', cmd: 'record', arg: '' }, { toggle: true, label2: 'Gravando', color2: '#FF453A' }),
      E('📡', 'Live', '#BF5AF2', { type: 'obs', cmd: 'stream', arg: '' }, { toggle: true, label2: 'No ar', color2: '#FF453A', confirm: true }),
      E('🎮', 'Cena Jogo', '#0A84FF', { type: 'obs', cmd: 'scene', arg: 'Jogo' }),
      E('💬', 'Cena Papo', '#30D158', { type: 'obs', cmd: 'scene', arg: 'Conversa' }),
      E('🎙️', 'Mutar mic', '#FF9F0A', { type: 'obs', cmd: 'mute', arg: 'Mic/Aux' }, { toggle: true, label2: 'Mudo', color2: '#FF453A' }),
      E('⏪', 'Replay', '#22D3EE', { type: 'obs', cmd: 'replay', arg: '' }),
      E('📷', 'Câm. virtual', '#5E5CE6', { type: 'obs', cmd: 'virtualcam', arg: '' }),
      E('🔇', 'Mudo PC', '#8E8E93', media('mute'))] ],
    dev: ['Programador', 'Terminal, VS Code, GitHub e atalhos', () => [
      E('⌨️', 'Terminal', '#30D158', sys('terminal')),
      E('🧩', 'VS Code', '#0A84FF', { type: 'command', command: 'code' }),
      E('🐙', 'GitHub', '#8E8E93', url('https://github.com')),
      E('🔎', 'Google', '#FF9F0A', url('https://google.com')),
      E('📋', 'Histórico Ctrl+V', '#22D3EE', sys('clipboardhist')),
      E('📸', 'Captura', '#BF5AF2', sys('screenshot')),
      E('🖥️', 'Área de trabalho', '#5E5CE6', sys('desktop')),
      E('🧮', 'Calculadora', '#FF375F', sys('calc'))] ],
    edit: ['Editor de vídeo', 'Dividir, desfazer, play, salvar', () => [
      E('✂️', 'Dividir', '#FF375F', hk('ctrl+b')),
      E('↩️', 'Desfazer', '#0A84FF', hk('ctrl+z')),
      E('↪️', 'Refazer', '#5E5CE6', hk('ctrl+y')),
      E('💾', 'Salvar', '#30D158', hk('ctrl+s')),
      E('⏯️', 'Play/Pausa', '#FF9F0A', hk('space')),
      E('⏮️', 'Quadro −', '#22D3EE', hk('left')),
      E('⏭️', 'Quadro +', '#22D3EE', hk('right')),
      E('🔍', 'Zoom +', '#BF5AF2', hk('ctrl+plus'))] ],
    gamer: ['Gamer', 'Discord, Steam, captura e volume', () => [
      E('🎧', 'Discord', '#5E5CE6', url('discord://')),
      E('🎮', 'Steam', '#0A84FF', url('steam://open/main')),
      E('📸', 'Captura', '#BF5AF2', sys('screenshot')),
      E('🔉', 'Vol −', '#8E8E93', media('voldown')),
      E('🔊', 'Vol +', '#8E8E93', media('volup')),
      E('🔇', 'Mudo', '#FF9F0A', media('mute'), { toggle: true, label2: 'Mudo', color2: '#FF453A' }),
      E('⏯️', 'Música', '#30D158', media('playpause')),
      E('⏭️', 'Próxima', '#22D3EE', media('next'))] ],
    midia: ['Mídia e volume', 'Controle completo de música e som', () => [
      E('⏮️', 'Anterior', '#22D3EE', media('prev')), E('⏯️', 'Play/Pausa', '#30D158', media('playpause')), E('⏭️', 'Próxima', '#22D3EE', media('next')),
      E('🔉', 'Vol −', '#8E8E93', media('voldown')), E('🔊', 'Vol +', '#8E8E93', media('volup')), E('🔇', 'Mudo', '#FF9F0A', media('mute'), { toggle: true, label2: 'Mudo', color2: '#FF453A' })] ],
    pc: ['Controle do PC', 'Bloquear, suspender, desligar (com confirmação)', () => [
      E('🔒', 'Bloquear', '#0A84FF', sys('lock')),
      E('🌙', 'Suspender', '#5E5CE6', sys('sleep')),
      E('⏻', 'Desligar', '#FF453A', sys('shutdown'), { confirm: true, protect: false }),
      E('🔄', 'Reiniciar', '#FF9F0A', sys('restart'), { confirm: true }),
      E('📊', 'Tarefas', '#30D158', sys('taskmgr')),
      E('⚙️', 'Config.', '#8E8E93', sys('settings')),
      E('📁', 'Arquivos', '#FF9F0A', sys('explorer')),
      E('🛑', 'Cancelar', '#FF375F', sys('cancelshutdown'))] ]
  };

  U.pickTemplate = function () {
    return new Promise((resolve) => {
      const root = document.getElementById('modal-root'); const close = (v) => { root.textContent = ''; resolve(v); };
      const items = Object.keys(TEMPLATES).map((id) => h('button', { class: 'pick', onclick: () => close(id) }, h('div', { class: 'pn', text: TEMPLATES[id][0] }), h('div', { class: 'pd', text: TEMPLATES[id][1] })));
      items.push(h('button', { class: 'pick', onclick: () => close('folder') }, h('div', { class: 'pn', text: 'Pasta vazia' }), h('div', { class: 'pd', text: 'Página escondida do deslize, abre por um botão' })));
      root.append(h('div', { class: 'scrim', onmousedown: (e) => { if (e.target.classList.contains('scrim')) close(null); } }, h('div', { class: 'modal wide' }, h('h4', { text: 'Modelo de página pronta' }), h('div', { class: 'picker' }, items), h('div', { class: 'acts' }, h('button', { class: 'btn', text: 'Cancelar', onclick: () => close(null) })))));
    });
  };
  U.templatePage = function (id, n) {
    const t = TEMPLATES[id]; const buttons = new Array(n).fill(null);
    if (t) t[2]().slice(0, n).forEach((b, i) => { buttons[i] = b; });
    return { id: uid('p'), name: t ? t[0].replace(/ \(.*\)/, '').slice(0, 30) : 'Pasta', type: 'buttons', auto: !!t && id !== 'folder', secs: 0, hidden: id === 'folder', buttons };
  };

  // ---------- Ajustes: OBS, segurança, modo noturno, registro ----------
  U.settingsMore = function (v, set) {
    const s = S.settings; const re = () => U.renderSettings();
    const input = (val, ph, w, type) => h('input', { type: type || 'text', value: val == null ? '' : val, placeholder: ph || '', style: { width: (w || 150) + 'px' } });
    const rrow = (t, d, ...kids) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't', text: t }), d && h('div', { class: 'd', text: d })), ...kids);

    const host = input(s.obsHost, '127.0.0.1', 130); const port = input(s.obsPort, '4455', 70, 'number'); const pw = input('', 'senha do OBS', 140, 'password');
    const obsMsg = h('div', { class: 'd', text: '' });
    inv('obs:status').then((o) => { if (o && o.has) { pw.placeholder = '••••••• (salva)'; } });
    const saveObs = async () => { await set({ obsHost: host.value.trim() || '127.0.0.1', obsPort: Number(port.value) || 4455 }); if (pw.value) { const r = await inv('obs:password', pw.value); if (!r.ok) U.toast(r.error, true); pw.value = ''; } };
    const test = h('button', { class: 'btn sm', text: 'Testar conexão', onclick: async () => { obsMsg.textContent = 'Testando…'; await saveObs(); const r = await inv('obs:test'); obsMsg.textContent = r.ok ? 'Conectado ✓ (OBS ' + ((r.data && r.data.obsVersion) || '') + ')' : r.error; } });

    const pinMsg = h('div', { class: 'd', text: '' });
    const pinBtns = h('div', { class: 'seg' });
    inv('pin:status').then((p) => {
      pinMsg.textContent = p.has ? 'PIN definido. Botões marcados pedem o PIN no celular.' : (p.secure ? 'Nenhum PIN definido ainda.' : 'O cofre do Windows não está disponível: o PIN não pode ser guardado.');
      pinBtns.append(h('button', { text: p.has ? 'Trocar PIN' : 'Definir PIN', onclick: async () => { const x = await U.modal({ title: 'PIN do painel (4 a 8 números)', input: '', okText: 'Salvar' }); if (x == null) return; const r = await inv('pin:set', x); U.toast(r.ok ? 'PIN salvo' : r.error, !r.ok); re(); } }));
      if (p.has) pinBtns.append(h('button', { text: 'Remover', onclick: async () => { await inv('pin:set', ''); U.toast('PIN removido'); re(); } }));
    });

    const logBtn = h('button', { class: 'btn sm', text: 'Ver últimos toques', onclick: async () => {
      const list = await inv('log:get'); const root = document.getElementById('modal-root'); const close = () => { root.textContent = ''; };
      const t = (ms) => new Date(ms).toLocaleTimeString('pt-BR');
      root.append(h('div', { class: 'scrim', onmousedown: (e) => { if (e.target.classList.contains('scrim')) close(); } }, h('div', { class: 'modal wide' }, h('h4', { text: 'Registro de ações' }),
        h('div', { class: 'logbox' }, list.length ? list.map((x) => h('div', { class: 'logrow' + (x.ok ? '' : ' bad') }, h('span', { text: t(x.t) }), h('b', { text: x.label + (x.long ? ' (segurado)' : '') }), h('span', { text: x.ok ? 'ok' : x.error }))) : h('div', { class: 'd', text: 'Nenhum botão foi tocado ainda.' })),
        h('div', { class: 'acts' }, h('button', { class: 'btn primary', text: 'Fechar', onclick: close })))));
    } });

    // ----- Música, Spotify e Discord -----
    const mmsg = h('div', { class: 'd', text: '' });
    const spId = input(s.spotifyClientId, 'Client ID do Spotify', 250); const dcId = input(s.discordClientId, 'Client ID do Discord', 190); const dcSec = input('', 'Client Secret', 190, 'password');
    const spInfo = h('div', { class: 'd', text: '' }); const dcInfo = h('div', { class: 'd', text: '' }); const npInfo = h('div', { class: 'd', text: 'Abra uma página “Tocando agora” e dê play no YouTube ou Spotify.' });
    const refreshInfo = async () => {
      const r = await inv('media:status').catch(() => null); if (!r) return;
      const m = r.media; const k = { youtube: 'YouTube', spotify: 'Spotify', browser: 'Navegador', player: 'Player' }[m.kind] || '';
      npInfo.textContent = m.title ? ('Agora: ' + k + ' — ' + m.title + (m.artist ? ' · ' + m.artist : '') + ' (' + ({ playing: 'tocando', paused: 'pausado' }[m.status] || m.status) + ')') : (m.error ? m.error : 'Nada tocando. Abra uma página “Tocando agora” no celular para o leitor ligar.');
      const sp = r.spotify; spInfo.textContent = sp.connected ? ('Conectado' + (sp.device ? ' · dispositivo: ' + sp.device : '') + (sp.premiumNeeded ? ' · controle exige Premium' : '') + (sp.needsReconnect ? ' · clique em Conectar de novo para liberar playlists e curtidas' : '')) : (sp.error || (sp.hasClientId ? 'Não conectado.' : 'Informe o Client ID e conecte.'));
      const dc = r.discord; dcInfo.textContent = dc.status === 'ready' ? ('Conectado' + (dc.user ? ' como ' + dc.user : '')) : (dc.error || (dc.enabled ? 'Aguardando o Discord…' : 'Desligado.'));
    };
    refreshInfo(); clearTimeout(U._rmedia); (function loop() { U._rmedia = setTimeout(() => { if (document.getElementById('view') && S.view === 'settings') { refreshInfo(); loop(); } }, 3000); })();
    const saveIds = async () => { await set({ spotifyClientId: spId.value.trim(), discordClientId: dcId.value.trim() }); if (dcSec.value) { const r = await inv('discord:secret', dcSec.value); if (!r.ok) U.toast(r.error, true); dcSec.value = ''; } };
    const srcSeg = h('div', { class: 'seg' }, [['auto', 'Automático'], ['windows', 'Só Windows'], ['spotify', 'Só Spotify']].map(([id, t]) => h('button', { class: s.mediaSource === id ? 'on' : '', text: t, onclick: async () => { await set({ mediaSource: id }); re(); } })));
    const mediaGroups = [
      h('div', { class: 'group-title', text: 'Música, YouTube, Spotify e Discord' }),
      h('div', { class: 'group' },
        rrow('Tocando agora (sem configurar nada)', 'Mostra o que toca no YouTube do navegador, no Spotify do PC ou em outro player, com capa, progresso e botões. Use a página “Tocando agora”.', npInfo),
        rrow('De onde vem a música', 'Automático escolhe o que está tocando. “Só Windows” ignora o Spotify oficial.', srcSeg),
        rrow('Spotify oficial (opcional)', 'Mais detalhes e controle direto. No painel de desenvolvedores do Spotify crie um app e cadastre este Redirect URI: http://127.0.0.1:48123/callback. O controle de reprodução exige conta Premium.', spId),
        rrow('Conexão do Spotify', null, spInfo,
          h('button', { class: 'btn sm', text: 'Conectar', onclick: async () => { await saveIds(); await set({ spotifyOn: true }); spInfo.textContent = 'Abrindo o navegador…'; const r = await inv('spotify:connect'); if (!r.ok) U.toast(r.error || 'Falhou', true); refreshInfo(); } }),
          h('button', { class: 'btn sm', text: 'Desconectar', onclick: async () => { await inv('spotify:disconnect'); await set({ spotifyOn: false }); refreshInfo(); } })),
        rrow('Discord (opcional)', 'No portal do Discord (Developers) crie um aplicativo, copie o Client ID e o Client Secret e, em OAuth2, adicione o Redirect http://localhost. O Discord do PC precisa estar aberto.', dcId, dcSec),
        rrow('Conexão do Discord', 'Na primeira vez o Discord mostra uma janela pedindo para você aprovar.', dcInfo,
          h('button', { class: 'btn sm', text: 'Conectar', onclick: async () => { await saveIds(); await set({ discordOn: true }); dcInfo.textContent = 'Conectando… aprove na janela do Discord'; await inv('discord:connect'); refreshInfo(); } }),
          h('button', { class: 'btn sm', text: 'Esquecer', onclick: async () => { await inv('discord:forget'); await set({ discordOn: false }); refreshInfo(); } })),
        rrow('Segredos e botões', 'Os segredos ficam cifrados no cofre do Windows. Botões “Discord: mudo” e “Tocando agora: play/pausa” existem em Botões › Comandos do sistema.'))
    ];
    v.append(...mediaGroups);
    v.append(
      h('div', { class: 'group-title', text: 'Caixa de som' }),
      h('div', { class: 'group' },
        U.rowSwitch('Usar o celular como caixa de som', 'Captura todo o som do PC e toca no celular conectado pelo cabo. Toque uma vez na tela do celular para liberar o som.', s.speakerOn, async (x) => { await set({ speakerOn: x }); re(); }),
        U.rowSwitch('Silenciar o PC enquanto o celular toca', 'O som sai só no celular. O PC volta ao normal quando você desliga a opção, tira o cabo ou fecha o programa. Se preferir ouvir nos dois, desligue.', s.speakerMutePc !== false, async (x) => { await set({ speakerMutePc: x }); re(); }),
        U.rowSwitch('Arrastar na tela do celular muda o volume', 'Arrastar para cima aumenta e para baixo diminui, em qualquer página enquanto a caixa de som estiver ligada. Na página Caixa de som também há uma barra no canto. Desligado, só vale na página Caixa de som.', s.speakerSwipeAll !== false, async (x) => { await set({ speakerSwipeAll: x }); re(); }),
        U.rowSeg('Atraso do som no celular', 'Mais atraso = som mais estável, sem chiado nem engasgo. Menos atraso sincroniza melhor com vídeo, mas pede cabo e celular bons. O programa já aumenta sozinho se o som engasgar.', s.speakerLatency || 'normal', [['low', 'Pequeno'], ['normal', 'Normal'], ['high', 'Estável']], (id) => set({ speakerLatency: id }).then(() => re())),
        rrow('Volume no celular', 'Também dá para usar os botões de volume do próprio celular.', h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(s.speakerVolume == null ? 100 : s.speakerVolume), style: { width: '180px' }, onchange: (e) => set({ speakerVolume: Number(e.target.value) }) })),
        rrow('Visual na tela', 'Adicione a página “Caixa de som” em Botões para ver alto-falantes, frequências e batidas.')));
    v.append(
      h('div', { class: 'group-title', text: 'OBS Studio' }),
      h('div', { class: 'group' },
        rrow('Servidor WebSocket do OBS', 'No OBS: Ferramentas › Configurações do servidor WebSocket › ativar (porta 4455).', host, port),
        rrow('Senha', 'Fica guardada cifrada no cofre do Windows.', pw),
        rrow('Conexão', null, obsMsg, test, h('button', { class: 'btn sm', text: 'Salvar', onclick: async () => { await saveObs(); U.toast('Salvo'); } }))),
      h('div', { class: 'group-title', text: 'Segurança' }),
      h('div', { class: 'group' }, rrow('PIN para botões protegidos', null, pinMsg, pinBtns)),
      h('div', { class: 'group-title', text: 'Modo noturno' }),
      h('div', { class: 'group' },
        U.rowSwitch('Escurecer o painel à noite', 'Reduz o brilho do celular no horário escolhido', s.nightOn, async (x) => { await set({ nightOn: x }); re(); }),
        U.rowStep('Começa às (hora)', s.nightFrom, 0, 23, (n) => set({ nightFrom: n })), U.rowStep('Termina às (hora)', s.nightTo, 0, 23, (n) => set({ nightTo: n })),
        U.rowStep('Brilho à noite (%)', s.nightDim, 10, 90, (n) => set({ nightDim: n }))),
      h('div', { class: 'group-title', text: 'Registro e ajuda' }),
      h('div', { class: 'group' }, rrow('Registro de ações', 'Os últimos 60 toques e se deram certo.', logBtn), rrow('Assistente de primeira vez', 'Passo a passo da conexão com o celular.', h('button', { class: 'btn sm', text: 'Abrir assistente', onclick: () => U.wizard() }))));
  };

  // ---------- QR Code do acesso pelo Wi-Fi ----------
  U.lanPanel = function () {
    const box = h('div', { class: 'lanqr' });
    const draw = async () => {
      box.textContent = '';
      const info = await inv('lan:info');
      if (!info || !info.enabled) {
        box.append(h('div', { class: 'd', text: 'O acesso pelo Wi‑Fi está desligado. Ligue para gerar o QR Code.' }),
          h('button', { class: 'btn primary', text: 'Ligar e gerar QR Code', onclick: async () => { const c = await inv('settings:set', { lanEnabled: true }); if (c && c.settings) S.settings = c.settings; draw(); } }));
        return;
      }
      const items = (info.items && info.items.length) ? info.items : (info.urls || []).map((u) => ({ name: 'Rede', url: u }));
      if (!items.length) { box.append(h('div', { class: 'd', text: 'Nenhuma rede Wi‑Fi/Ethernet encontrada. Conecte o PC ao Wi‑Fi ou ao cabo de rede.' })); return; }
      let cur = 0;
      const qrHost = h('div', { class: 'qrimg' }); const urlRow = h('div', { class: 'lanrow' }); const chips = h('div', { class: 'chips' });
      const show = () => {
        const it = items[cur];
        try { qrHost.innerHTML = XD.qr.toSvg(it.url, 232); } catch (e) { qrHost.textContent = 'Não consegui gerar o QR: ' + e.message; }
        urlRow.textContent = ''; urlRow.append(h('code', { text: it.url }), h('button', { class: 'btn sm', text: 'Copiar', onclick: () => { navigator.clipboard.writeText(it.url).then(() => U.toast('Link copiado')); } }));
        chips.textContent = '';
        if (items.length > 1) items.forEach((x, i) => chips.append(h('button', { class: 'chip' + (i === cur ? ' on' : ''), text: x.name, onclick: () => { cur = i; show(); } })));
      };
      show();
      box.append(h('div', { class: 'qrcard' }, qrHost,
        h('div', { class: 'qrtxt' }, h('b', { text: 'Aponte a câmera do celular' }),
          h('div', { class: 'd', text: 'O celular precisa estar no mesmo Wi‑Fi do PC. Abra o link que aparecer e toque na tela para iniciar. Pronto, sem cabo.' }),
          items.length > 1 ? h('div', { class: 'd', text: 'Mais de uma rede encontrada. Se não abrir, escolha outra:' }) : null, chips, urlRow,
          h('div', { class: 'd', text: 'A chave faz parte do link: não compartilhe o QR.' }),
          h('button', { class: 'btn sm', text: 'Gerar nova chave (invalida o QR antigo)', onclick: async () => { await inv('lan:newkey'); const c = await inv('config:get'); if (c && c.settings) S.settings = c.settings; draw(); } }))));
    };
    draw(); return box;
  };
  U.showQr = function () {
    const root = document.getElementById('modal-root'); const close = () => { root.textContent = ''; };
    root.append(h('div', { class: 'scrim', onmousedown: (e) => { if (e.target.classList.contains('scrim')) close(); } }, h('div', { class: 'modal wide' }, h('h4', { text: 'Conectar pelo Wi‑Fi' }), U.lanPanel(), h('div', { class: 'acts' }, h('button', { class: 'btn primary', text: 'Fechar', onclick: close })))));
  };

  // ---------- assistente de primeira vez ----------
  U.wizard = function () {
    const steps = [
      ['1. Ative a depuração USB no celular', 'No Samsung: Configurações › Sobre o telefone › Informações do software › toque 7 vezes em "Número da versão". Depois: Configurações › Opções do desenvolvedor › ative "Depuração USB".'],
      ['2. Conecte o cabo USB', 'Use um cabo que transfira dados. No celular, toque em "Permitir" na janela de depuração USB e marque "Sempre permitir neste computador".'],
      ['3. O painel abre sozinho', 'Assim que o PC reconhecer o celular, o Cranko Deck abre o painel na tela. Toque uma vez para iniciar (tela cheia).'],
      ['Sem cabo? Use o QR Code', 'Em Ajustes › Acesso pelo Wi‑Fi (ou no botão "Conectar por Wi‑Fi (QR)" da tela Painel) aparece um QR Code. Aponte a câmera do celular, abra o link e toque na tela. Funciona no mesmo Wi‑Fi do PC.'],
      ['4. Monte do seu jeito', 'Em Botões: + Página, + Modelo (OBS, Programador, Gamer…), arraste para reordenar. Em Ajustes: troca automática, modo noturno, OBS e PIN.']
    ];
    let i = 0; const root = document.getElementById('modal-root'); const close = () => { root.textContent = ''; try { localStorage.setItem('xd-wizard', '1'); } catch (_) { /* */ } };
    const draw = () => {
      root.textContent = '';
      root.append(h('div', { class: 'scrim' }, h('div', { class: 'modal wide' }, h('h4', { text: steps[i][0] }), h('p', { text: steps[i][1] }),
        h('div', { class: 'acts' }, h('button', { class: 'btn', text: 'Pular', onclick: close }), i > 0 && h('button', { class: 'btn', text: 'Voltar', onclick: () => { i--; draw(); } }),
          h('button', { class: 'btn primary', text: i === steps.length - 1 ? 'Concluir' : 'Próximo', onclick: () => { if (i === steps.length - 1) close(); else { i++; draw(); } } })))));
    };
    draw();
  };
  setTimeout(() => { try { if (!localStorage.getItem('xd-wizard') && !(S.pages || []).some((p) => p.buttons && p.buttons.some(Boolean))) U.wizard(); } catch (_) { /* */ } }, 1200);
})();
