/* Cranko Deck - seção Câmera (webcam Android -> Windows) */
(function () {
  'use strict';
  const U = window.XDUI;
  const h = U.h;
  const S = U.S;
  const inv = U.inv;

  let statTimer = 0;
  let statRunning = false;

  function stopCamPreview() {
    statRunning = false;
    if (statTimer) { clearTimeout(statTimer); statTimer = 0; }
  }

  function formatKbps(kbps) {
    if (!kbps) return '';
    return kbps >= 1000 ? (kbps / 1000).toFixed(1) + ' Mbps' : kbps + ' kbps';
  }

  function renderCamera(v) {
    stopCamPreview();
    v.textContent = '';
    const st = S.state || {};
    const a = st.adb || {};
    const s = S.settings || {};
    const c = st.webcam || {
      on: !!s.webcamOn, facing: s.webcamFacing || 'environment', deviceId: s.webcamDeviceId || '',
      res: s.webcamRes || '720p', fpsTarget: s.webcamFps || 30, quality: s.webcamQuality || 78,
      driverInstalled: false, driverBusy: false, bridgeState: 'stopped', phoneState: 'idle'
    };
    const connected = a.status === 'connected';

    const set = async (patch) => {
      const cfg = await inv('settings:set', patch);
      if (cfg && cfg.settings) S.settings = cfg.settings;
      S.state = await inv('state:get');
      renderCamera(v);
    };

    // ----- Status principal do Hero -----
    let tone = 'bad'; let pill = 'Desligada'; let title = 'Use seu celular como webcam';
    let msg = 'Conecte o Android por USB e inicie a transmissão para usar a câmera no Discord, OBS Studio, Zoom e outros programas do Windows.';
    if (c.on) {
      if (c.phoneState === 'permission-denied') {
        tone = 'bad'; pill = 'Permissão negada'; title = 'Autorize a câmera no celular';
        msg = c.phoneError || 'Toque em Permitir no Cranko Cam no celular e tente novamente.';
      } else if (c.phoneState === 'insecure-context' || c.phoneState === 'error') {
        tone = 'bad'; pill = 'Erro na câmera'; title = 'Não foi possível iniciar a câmera';
        msg = c.phoneError || 'Verifique a conexão USB e se o Cranko Cam está instalado no celular.';
      } else if (!connected) {
        tone = 'warn'; pill = 'Aguardando celular'; title = 'Conecte o celular por USB';
        msg = 'Conecte o cabo USB para iniciar a webcam pelo celular Android.';
      } else if (c.receiving) {
        if (c.driverInstalled && c.bridgeState === 'streaming') {
          tone = 'ok'; pill = 'No ar · Webcam em uso'; title = 'Transmitindo para o Windows';
          msg = 'Um aplicativo do Windows está recebendo a imagem pela webcam virtual "Unity Video Capture".';
        } else if (c.driverInstalled) {
          tone = 'ok'; pill = 'Transmitindo'; title = 'Câmera pronta no Windows';
          msg = 'Selecione o dispositivo "Unity Video Capture" no Discord, OBS Studio, Zoom ou navegador.';
        } else {
          tone = 'warn'; pill = 'Falta o driver'; title = 'Vídeo chegando · instale o driver';
          msg = 'O vídeo do celular já está chegando ao PC. Instale o driver virtual abaixo para aparecer como webcam no Windows.';
        }
      } else {
        tone = 'pulse'; pill = 'Iniciando…'; title = 'Iniciando câmera no celular';
        msg = c.phoneError || 'Aguardando os primeiros quadros do Cranko Cam. Se aparecer um aviso de permissão no Android, toque em Permitir.';
      }
    }

    const acts = [
      h('button', {
        class: 'btn ' + (c.on ? 'danger' : 'primary'),
        text: c.on ? '■ Encerrar transmissão' : '● Iniciar webcam',
        onclick: async () => {
          await inv('webcam:toggle', !c.on);
          S.state = await inv('state:get');
          S.settings = S.state.settings;
          renderCamera(v);
        }
      }),
      h('button', {
        class: 'btn',
        text: c.facing === 'user' ? '↻ Usar traseira' : '↻ Usar frontal',
        onclick: async () => {
          await inv('webcam:switch');
          S.state = await inv('state:get');
          S.settings = S.state.settings;
          U.toast('Câmera alternada para ' + (S.settings.webcamFacing === 'user' ? 'frontal' : 'traseira'));
          renderCamera(v);
        }
      })
    ];

    const metricsRow = h('div', { class: 'cam-metrics' + (c.on ? '' : ' hidden') });
    const paintMetrics = (st2) => {
      metricsRow.textContent = '';
      if (!st2 || !st2.on) { metricsRow.classList.add('hidden'); return; }
      metricsRow.classList.remove('hidden');
      const dg = st2.diag || {};
      const chips = [];
      chips.push('Câmera: ' + (st2.facing === 'user' ? 'Frontal' : 'Traseira'));
      if (st2.width && st2.height) chips.push(st2.width + '×' + st2.height);
      chips.push((st2.fps || 0) + ' fps');
      const kb = formatKbps(st2.kbps);
      if (kb) chips.push(kb);
      if (dg.rxFrames) chips.push('Quadros: ' + dg.rxFrames);
      if (st2.driverInstalled) {
        chips.push('Webcam virtual: ' + (st2.bridgeState === 'streaming' ? 'em uso' : 'pronta'));
      }
      for (const t of chips) metricsRow.append(h('span', { class: 'cam-chip', text: t }));
    };
    paintMetrics(c);

    v.append(
      h('h1', { class: 'h1', text: 'Câmera' }),
      h('p', { class: 'sub', text: 'Transforme a câmera do celular Android em uma webcam do Windows.' }),
      h('section', { class: 'hero cam-hero' },
        h('div', { style: { position: 'relative', zIndex: 1 } },
          h('div', { class: 'status-pill' }, h('span', { class: 'dot ' + tone }), pill),
          h('h2', { text: title }),
          h('p', { text: msg }),
          h('div', { class: 'acts' }, acts),
          metricsRow
        )
      )
    );

    // ----- Modal QR Code para instalar APK manualmente -----
    const showApkQrModal = async () => {
      const r = await inv('webcam:apk:qr');
      if (!r || !r.ok) { U.toast((r && r.error) || 'Não foi possível gerar o QR Code', true); return; }
      const root = document.getElementById('modal-root');
      const close = () => { root.textContent = ''; };
      let selIdx = 0;
      const qrBox = h('div', { class: 'qrimg' });
      const urlCode = h('code', { text: '' });
      const chips = h('div', { class: 'chips' });
      const paint = () => {
        const cur = r.items[selIdx] || r.items[0];
        qrBox.innerHTML = (window.XD && XD.qrSvg) ? XD.qrSvg(cur.url, 190) : '';
        urlCode.textContent = cur.url;
        chips.textContent = '';
        if (r.items.length > 1) {
          r.items.forEach((it, idx) => chips.append(h('button', {
            class: 'btn sm' + (idx === selIdx ? ' primary' : ''),
            text: it.name,
            onclick: () => { selIdx = idx; paint(); }
          })));
        }
      };
      paint();
      root.append(h('div', { class: 'scrim', onmousedown: (e) => { if (e.target.classList.contains('scrim')) close(); } },
        h('div', { class: 'modal wide lanqr' },
          h('h4', { text: 'Instalar Cranko Cam manualmente (Wi‑Fi)' }),
          h('div', { class: 'qrcard' },
            qrBox,
            h('div', { class: 'qrtxt' },
              h('b', { text: r.name + ' · v' + r.version }),
              h('p', { class: 'd', text: '1. Conecte o celular na mesma rede Wi‑Fi deste PC e escaneie o QR Code para baixar o APK.' }),
              h('p', { class: 'd', text: '2. Abra o arquivo baixado no gerenciador de arquivos do Android. Se solicitado, ative "Permitir desta fonte" e instale.' }),
              h('p', { class: 'd', text: '3. Não precisa de cartão SIM nem de "Instalar via USB". Depois de instalar, clique em "Verificar" no Cranko Deck.' }),
              chips,
              h('div', { class: 'lanrow' },
                urlCode,
                h('button', { class: 'btn sm', text: 'Copiar', onclick: () => { try { navigator.clipboard.writeText(urlCode.textContent); U.toast('Link copiado'); } catch (_) { /* */ } } })
              )
            )
          ),
          h('div', { class: 'acts' }, h('button', { class: 'btn primary', text: 'Fechar', onclick: close }))
        )
      ));
    };

    // ----- Driver de webcam virtual & App auxiliar -----
    const drvDesc = c.driverInstalled
      ? (c.bridgeState === 'streaming'
          ? 'Instalado e em uso por um aplicativo do Windows'
          : (c.bridgeState === 'error' && c.bridgeError ? 'Erro na ponte: ' + c.bridgeError : 'Pronto · selecione "Unity Video Capture" no Discord, OBS, Zoom ou Meet'))
      : 'Opcional e já incluso · necessário para Discord, OBS e Zoom reconhecerem o celular como webcam';

    const drvBtns = c.driverInstalled
      ? [
          h('button', { class: 'btn sm', text: 'Verificar', disabled: c.driverBusy, onclick: async () => { await inv('webcam:driver:check'); S.state = await inv('state:get'); U.toast('Dispositivos verificados'); renderCamera(v); } }),
          h('button', { class: 'btn sm danger', text: c.driverBusy ? 'Removendo…' : 'Desinstalar', disabled: c.driverBusy, onclick: async () => { const r = await inv('webcam:driver:uninstall'); S.state = await inv('state:get'); U.toast(r.ok ? 'Driver removido' : (r.error || 'Falha'), !r.ok); renderCamera(v); } })
        ]
      : [
          h('button', { class: 'btn sm primary', text: c.driverBusy ? 'Instalando…' : 'Instalar driver', disabled: c.driverBusy, onclick: async () => { U.toast('Instalando driver de webcam (confirme o UAC)…'); const r = await inv('webcam:driver:install'); S.state = await inv('state:get'); U.toast(r.ok ? 'Driver instalado!' : (r.error || 'Falha'), !r.ok); renderCamera(v); } })
        ];

    let apkDot = connected ? 'warn' : 'bad';
    let apkDesc = 'Conecte o celular Android por USB ou gere o APK para instalar manualmente.';
    if (c.apkBuildBusy) { apkDot = 'pulse'; apkDesc = c.apkBuildStep || 'Compilando Cranko Cam…'; }
    else if (c.apkError) { apkDot = 'bad'; apkDesc = c.apkError; }
    else if (connected && c.apkInstalled) {
      apkDot = c.apkCameraGranted ? 'ok' : 'warn';
      apkDesc = 'Instalado (v' + (c.apkVersionName || '1.1.0') + ') · ' + (c.apkCameraGranted ? 'compatível e pronto para uso em segundo plano' : 'falta permissão de câmera no celular');
    } else if (connected) {
      apkDesc = 'Ainda não instalado. Use "Gerar APK" + "QR Code (Wi‑Fi)" ou "Copiar APK" para instalar manualmente.';
    }

    const apkFileInfo = c.apkAvailable
      ? ((c.apkName || 'CrankoCam-1.1.0.apk') + ' · v' + (c.apkVersion || '1.1.0') + (c.apkSize ? (' · ' + Math.max(1, Math.round(c.apkSize / 1024)) + ' KB') : ''))
      : 'Nenhum APK gerado ainda.';

    v.append(
      h('div', { class: 'group-title', text: 'Webcam virtual e app auxiliar' }),
      h('div', { class: 'group' },
        h('div', { class: 'row' },
          h('span', { class: 'dot ' + (c.driverInstalled ? 'ok' : 'warn') }),
          h('div', { class: 'grow' }, h('div', { class: 't', text: 'Dispositivo no Windows: Unity Video Capture' }), h('div', { class: 'd', text: drvDesc })),
          ...drvBtns
        ),
        h('div', { class: 'row' },
          h('span', { class: 'dot ' + apkDot }),
          h('div', { class: 'grow' }, h('div', { class: 't', text: 'App auxiliar no celular (Cranko Cam)' }), h('div', { class: 'd', text: apkDesc })),
          connected && h('button', { class: 'btn sm', text: 'Verificar', disabled: c.apkBusy || c.apkBuildBusy, onclick: async () => { await inv('webcam:apk:check'); S.state = await inv('state:get'); U.toast(S.state.webcam && S.state.webcam.apkInstalled ? 'Cranko Cam detectado!' : 'Cranko Cam não encontrado'); renderCamera(v); } }),
          h('button', { class: 'btn sm primary', text: c.apkBuildBusy ? 'Compilando…' : 'Gerar APK', disabled: c.apkBuildBusy, onclick: async () => { U.toast('Compilando Cranko Cam…'); const r = await inv('webcam:apk:build'); S.state = await inv('state:get'); U.toast(r.ok ? ('APK gerado: ' + r.name) : (r.error || 'Falha'), !r.ok); renderCamera(v); } })
        ),
        h('div', { class: 'row' },
          h('div', { class: 'grow' }, h('div', { class: 't', text: 'Instalação manual do APK' }), h('div', { class: 'd', text: apkFileInfo })),
          h('button', { class: 'btn sm', text: 'Abrir pasta', disabled: !c.apkAvailable, onclick: async () => { const r = await inv('webcam:apk:open'); if (r && !r.ok) U.toast(r.error, true); } }),
          h('button', { class: 'btn sm', text: 'Copiar APK', disabled: !c.apkAvailable, onclick: async () => { const r = await inv('webcam:apk:copy'); U.toast(r && r.ok ? 'APK copiado!' : ((r && r.error) || 'Falha'), !(r && r.ok)); } }),
          h('button', { class: 'btn sm', text: 'QR Code (Wi‑Fi)', disabled: !c.apkAvailable, onclick: showApkQrModal })
        )
      )
    );

    // ----- Qualidade de vídeo -----
    v.append(
      h('div', { class: 'group-title', text: 'Qualidade de vídeo' }),
      h('div', { class: 'group' },
        U.rowSeg('Câmera do celular', 'Alterna entre a câmera traseira e a frontal', c.facing, [['environment', 'Traseira'], ['user', 'Frontal']], (val) => set({ webcamFacing: val, webcamDeviceId: '' })),
        U.rowSeg('Resolução', '720p oferece o melhor equilíbrio entre nitidez e baixa latência', c.res === '480p' ? '480p' : '720p', [['480p', '480p'], ['720p', '720p']], (val) => set({ webcamRes: val })),
        U.rowSeg('Taxa de quadros', 'Mais quadros deixam o movimento mais fluido', c.fpsTarget, [[15, '15 fps'], [24, '24 fps'], [30, '30 fps']], (val) => set({ webcamFps: Number(val) }))
      )
    );

    // ----- Como usar -----
    v.append(
      h('div', { class: 'group-title', text: 'Como usar no Discord, OBS Studio ou Zoom' }),
      h('div', { class: 'group' }, h('ol', { class: 'steps' },
        h('li', null, h('div', null, h('b', { text: 'Instale o driver virtual uma única vez. ' }), h('span', { text: 'Clique em "Instalar driver" acima e aceite a permissão do Windows.' }))),
        h('li', null, h('div', null, h('b', { text: 'Inicie a webcam pelo Cranko Deck. ' }), h('span', { text: 'Com o celular conectado por USB e o Cranko Cam instalado, clique em "Iniciar webcam".' }))),
        h('li', null, h('div', null, h('b', { text: 'Escolha a webcam no aplicativo. ' }), h('span', { text: 'No Discord, OBS Studio, Zoom ou navegador, selecione o dispositivo de vídeo "Unity Video Capture".' })))
      ))
    );

    // Atualização leve das métricas enquanto a câmera está ativa (sem decodificar imagens na interface)
    if (c.on) {
      statRunning = true;
      const tick = async () => {
        if (!statRunning || S.view !== 'camera') return;
        try {
          const st2 = await inv('webcam:status');
          if (!statRunning || S.view !== 'camera') return;
          paintMetrics(st2);
        } catch (_) { /* */ }
        if (statRunning && S.view === 'camera') statTimer = setTimeout(tick, 1000);
      };
      statTimer = setTimeout(tick, 1000);
    }
  }

  U.renderCamera = renderCamera;
  U.stopCamPreview = stopCamPreview;
})();
