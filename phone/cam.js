/* Cranko Deck - captura de câmera do celular Android -> PC */
(function () {
  'use strict';
  const RES = {
    '360p': { w: 640, h: 360 },
    '480p': { w: 854, h: 480 },
    '720p': { w: 1280, h: 720 },
    '1080p': { w: 1920, h: 1080 }
  };

  let stream = null;
  let video = null;
  let canvas = null;
  let g = null;
  let timer = 0;
  let watchdog = 0;
  let inFlight = false;
  let inFlightAt = 0;
  let activeCtrl = null;
  let running = false;
  let gen = 0;
  let curKey = '';
  let token = '';
  let cmdFn = null;
  let fps = 30;
  let quality = 0.78;
  let xform = { rotate: 0, flipH: false, flipV: false, zoom: 100, cropW: 100, cropH: 100, panX: 0, panY: 0 };
  let badge = null;

  // Telemetria de captura no Android
  let capturedCount = 0;
  let sendErrorCount = 0;
  let lastMetaSentAt = 0;
  let lastErrorText = '';

  function ensureBadge() {
    if (badge) return badge;
    badge = document.createElement('div');
    badge.id = 'cambadge';
    badge.className = 'hidden';
    badge.innerHTML =
      '<span class="cdot"></span>' +
      '<span class="ctxt">Webcam</span>' +
      '<button type="button" class="cbtn" data-a="flip" title="Trocar câmera" aria-label="Trocar câmera">↻</button>' +
      '<button type="button" class="cbtn stop" data-a="stop" title="Parar webcam" aria-label="Parar webcam">■</button>';
    badge.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (!b || !cmdFn) return;
      e.stopPropagation();
      if (b.dataset.a === 'flip') cmdFn('webcam:switch');
      else if (b.dataset.a === 'stop') cmdFn('webcam:stop');
    });
    document.body.appendChild(badge);
    return badge;
  }

  function ensureVideo() {
    if (video) return video;
    // CRÍTICO NO ANDROID CHROME: o <video> precisa ficar DENTRO da viewport visível (left:0; top:0),
    // nunca fora da tela (left:-9999px), senão o Blink pausa o decodificador após poucos segundos!
    video = document.createElement('video');
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    video.setAttribute('autoplay', '');
    video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1;';
    document.body.appendChild(video);
    return video;
  }

  function showBadge(text, err) {
    const el = ensureBadge();
    el.classList.remove('hidden');
    el.classList.toggle('err', !!err);
    el.querySelector('.ctxt').textContent = text;
  }

  function hideBadge() {
    if (badge) badge.classList.add('hidden');
  }

  function sendMeta(obj) {
    if (!token) return;
    fetch('/api/cam/meta', {
      method: 'POST',
      headers: { 'x-deck-token': token, 'content-type': 'application/json' },
      body: JSON.stringify(obj),
      cache: 'no-store'
    }).catch(() => { /* */ });
  }

  function stopTracks() {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (watchdog) { clearInterval(watchdog); watchdog = 0; }
    if (activeCtrl) { try { activeCtrl.abort(); } catch (_) { /* */ } activeCtrl = null; }
    inFlight = false;
    inFlightAt = 0;
    if (stream) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch (_) { /* */ }
      stream = null;
    }
    if (video) {
      try { video.pause(); video.srcObject = null; } catch (_) { /* */ }
    }
  }

  function stop(notify) {
    gen++;
    const was = running;
    running = false;
    curKey = '';
    stopTracks();
    hideBadge();
    if (notify !== false && was) sendMeta({ state: 'idle', error: '', captured: capturedCount, sendErrors: sendErrorCount });
  }

  async function listCameras() {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      return list.filter((d) => d.kind === 'videoinput').map((d, i) => ({
        deviceId: d.deviceId,
        label: d.label || ('Câmera ' + (i + 1))
      }));
    } catch (_) { return []; }
  }

  function schedule(myGen, customWait) {
    if (!running || myGen !== gen) return;
    if (timer) { clearTimeout(timer); timer = 0; }
    const interval = Math.max(25, Math.round(1000 / Math.max(5, Math.min(30, fps))));
    timer = setTimeout(() => captureTick(myGen), customWait != null ? customWait : interval);
  }

  function drawTransformed(vid) {
    const vw = vid.videoWidth;
    const vh = vid.videoHeight;
    if (!vw || !vh) return null;

    const zoom = Math.max(1, Math.min(3, (xform.zoom || 100) / 100));
    const cw = Math.max(0.3, Math.min(1, (xform.cropW || 100) / 100));
    const ch = Math.max(0.3, Math.min(1, (xform.cropH || 100) / 100));
    const sw = Math.max(32, Math.min(vw, Math.round((vw * cw) / zoom)));
    const sh = Math.max(32, Math.min(vh, Math.round((vh * ch) / zoom)));
    const maxPanX = (vw - sw) / 2;
    const maxPanY = (vh - sh) / 2;
    const panX = Math.max(-1, Math.min(1, (xform.panX || 0) / 100));
    const panY = Math.max(-1, Math.min(1, (xform.panY || 0) / 100));
    const sx = Math.max(0, Math.min(vw - sw, Math.round(maxPanX + panX * maxPanX)));
    const sy = Math.max(0, Math.min(vh - sh, Math.round(maxPanY + panY * maxPanY)));

    const rot = ((Number(xform.rotate) || 0) % 360 + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const outW = Math.max(32, (swap ? sh : sw) & ~1);
    const outH = Math.max(32, (swap ? sw : sh) & ~1);

    if (!canvas) { canvas = document.createElement('canvas'); g = canvas.getContext('2d', { alpha: false }); }
    if (canvas.width !== outW || canvas.height !== outH) { canvas.width = outW; canvas.height = outH; }

    g.save();
    g.translate(outW / 2, outH / 2);
    if (xform.flipH || xform.flipV) g.scale(xform.flipH ? -1 : 1, xform.flipV ? -1 : 1);
    if (rot) g.rotate((rot * Math.PI) / 180);
    const drawW = swap ? outH : outW;
    const drawH = swap ? outW : outH;
    g.drawImage(vid, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
    g.restore();
    return { w: outW, h: outH };
  }

  function captureTick(myGen) {
    if (!running || myGen !== gen) return;
    if (inFlight) {
      // Proteção contra travamento de inFlight
      if (Date.now() - inFlightAt > 3500) {
        if (activeCtrl) { try { activeCtrl.abort(); } catch (_) { /* */ } activeCtrl = null; }
        inFlight = false;
        sendErrorCount++;
        lastErrorText = 'Timeout de envio de quadro (recuperado)';
      } else {
        schedule(myGen, 40);
        return;
      }
    }
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      if (video && video.paused && stream) { try { video.play().catch(() => { /* */ }); } catch (_) { /* */ } }
      schedule(myGen, 100);
      return;
    }

    const t0 = performance.now();
    let dims;
    try {
      dims = drawTransformed(video);
    } catch (e) {
      sendErrorCount++;
      lastErrorText = 'Erro ao desenhar quadro: ' + (e && e.message || e);
      schedule(myGen, 150);
      return;
    }
    if (!dims) { schedule(myGen, 100); return; }

    inFlight = true;
    inFlightAt = Date.now();
    let blobDone = false;

    // Watchdog caso toBlob nunca chame o callback em navegadores móveis sob pressão de memória
    const blobGuard = setTimeout(() => {
      if (blobDone || myGen !== gen) return;
      blobDone = true;
      inFlight = false;
      sendErrorCount++;
      lastErrorText = 'Timeout na codificação JPEG do celular';
      schedule(myGen, 100);
    }, 2000);

    canvas.toBlob((blob) => {
      if (blobDone) return;
      blobDone = true;
      clearTimeout(blobGuard);
      if (!running || myGen !== gen || !blob || blob.size < 100) {
        inFlight = false;
        schedule(myGen);
        return;
      }
      capturedCount++;

      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      activeCtrl = ctrl;
      const fetchGuard = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) { /* */ } }, 2500) : 0;

      fetch('/api/cam/frame', {
        method: 'POST',
        headers: {
          'x-deck-token': token,
          'content-type': 'image/jpeg',
          'x-cam-w': String(dims.w),
          'x-cam-h': String(dims.h)
        },
        body: blob,
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      }).then((res) => {
        if (res.status === 401) { location.reload(); return; }
        if (!res.ok) { sendErrorCount++; lastErrorText = 'HTTP ' + res.status; }
      }).catch((e) => {
        sendErrorCount++;
        lastErrorText = (e && e.name === 'AbortError') ? 'Timeout no envio USB (2,5s)' : ('Falha no envio: ' + (e && e.message || e));
      }).finally(() => {
        if (fetchGuard) clearTimeout(fetchGuard);
        if (activeCtrl === ctrl) activeCtrl = null;
        inFlight = false;
        if (!running || myGen !== gen) return;
        const now = Date.now();
        if (now - lastMetaSentAt > 2000) {
          lastMetaSentAt = now;
          sendMeta({ state: 'active', captured: capturedCount, sendErrors: sendErrorCount, lastError: lastErrorText, w: dims.w, h: dims.h });
        }
        const interval = Math.max(25, Math.round(1000 / Math.max(5, Math.min(30, fps))));
        const wait = Math.max(6, interval - Math.round(performance.now() - t0));
        schedule(myGen, wait);
      });
    }, 'image/jpeg', quality);
  }

  async function waitVideoReady(vid, myGen) {
    if (vid.readyState >= 2 && vid.videoWidth > 0) return true;
    return new Promise((resolve) => {
      let done = false;
      const fin = (ok) => { if (done) return; done = true; clearTimeout(t); vid.removeEventListener('loadeddata', on); vid.removeEventListener('playing', on); resolve(ok); };
      const on = () => { if (myGen !== gen || !running) fin(false); else if (vid.videoWidth > 0) fin(true); };
      const t = setTimeout(() => fin(vid.videoWidth > 0), 3000);
      vid.addEventListener('loadeddata', on);
      vid.addEventListener('playing', on);
    });
  }

  async function startStream(s) {
    const myGen = ++gen;
    running = true;
    capturedCount = 0;
    sendErrorCount = 0;
    lastErrorText = '';
    lastMetaSentAt = 0;
    stopTracks();
    showBadge('Iniciando…', false);
    sendMeta({ state: 'starting', error: '', captured: 0, sendErrors: 0 });

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      running = false;
      curKey = '';
      const msg = !window.isSecureContext
        ? 'A câmera requer conexão USB (localhost) ou HTTPS no navegador.'
        : 'Este navegador não suporta acesso à câmera.';
      showBadge('Sem acesso à câmera', true);
      sendMeta({ state: 'insecure-context', error: msg });
      return;
    }

    const r = RES[s.webcamRes] || RES['720p'];
    const facing = s.webcamFacing === 'user' ? 'user' : 'environment';
    const devId = s.webcamDeviceId || '';
    const base = { width: { ideal: r.w }, height: { ideal: r.h }, frameRate: { ideal: fps, max: 30 } };
    const constraints = devId
      ? { video: Object.assign({ deviceId: { exact: devId } }, base), audio: false }
      : { video: Object.assign({ facingMode: { ideal: facing } }, base), audio: false };

    let st;
    try {
      st = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (e1) {
      if (devId) {
        try { st = await navigator.mediaDevices.getUserMedia({ video: Object.assign({ facingMode: { ideal: facing } }, base), audio: false }); }
        catch (e2) { e1 = e2; }
      }
      if (!st) {
        if (myGen !== gen) return;
        running = false;
        curKey = '';
        const denied = e1 && (e1.name === 'NotAllowedError' || e1.name === 'PermissionDeniedError');
        const msg = denied
          ? 'Permissão da câmera negada no celular. Autorize o acesso no navegador e tente novamente.'
          : ('Não foi possível abrir a câmera: ' + (e1 && e1.message ? e1.message : String(e1)));
        showBadge(denied ? 'Permissão negada' : 'Erro na câmera', true);
        sendMeta({ state: denied ? 'permission-denied' : 'error', error: msg });
        return;
      }
    }

    if (myGen !== gen || !running) {
      try { st.getTracks().forEach((t) => t.stop()); } catch (_) { /* */ }
      return;
    }

    stream = st;
    const track = st.getVideoTracks()[0];
    const ts = track && track.getSettings ? track.getSettings() : {};
    const vid = ensureVideo();
    vid.srcObject = st;
    try { await vid.play(); } catch (_) { /* */ }
    await waitVideoReady(vid, myGen);
    if (myGen !== gen || !running) return;

    const devices = await listCameras();
    if (myGen !== gen || !running) return;

    const activeFacing = ts.facingMode || facing;
    showBadge(activeFacing === 'user' ? 'Webcam · Frontal' : 'Webcam · Traseira', false);
    sendMeta({
      state: 'active',
      error: '',
      devices,
      label: (track && track.label) || '',
      facing: activeFacing,
      deviceId: ts.deviceId || devId,
      w: vid.videoWidth || ts.width || r.w,
      h: vid.videoHeight || ts.height || r.h,
      captured: 0,
      sendErrors: 0
    });

    if (track) {
      track.addEventListener('ended', () => {
        if (myGen === gen && running) {
          sendMeta({ state: 'error', error: 'A câmera foi encerrada pelo sistema Android.' });
          stop(false);
        }
      });
    }

    // Watchdog a cada 2,5s: garante que o <video> não fique pausado e que o loop nunca morra
    watchdog = setInterval(() => {
      if (!running || myGen !== gen) return;
      if (video && video.paused && stream) {
        try { video.play().catch(() => { /* */ }); } catch (_) { /* */ }
      }
      if (inFlight && Date.now() - inFlightAt > 3500) {
        if (activeCtrl) { try { activeCtrl.abort(); } catch (_) { /* */ } activeCtrl = null; }
        inFlight = false;
        sendErrorCount++;
        lastErrorText = 'Watchdog reiniciou envio travado';
        captureTick(myGen);
      } else if (!inFlight && !timer) {
        captureTick(myGen);
      }
    }, 2500);

    captureTick(myGen);
  }

  function apply(settings, tok, cmd) {
    token = tok || token;
    cmdFn = cmd || cmdFn;
    if (!settings || !settings.webcamOn) {
      if (running || badge) stop(true);
      return;
    }
    fps = Number(settings.webcamFps) || 30;
    quality = Math.max(0.4, Math.min(0.95, (Number(settings.webcamQuality) || 78) / 100));
    xform = {
      rotate: Number(settings.webcamRotate) || 0,
      flipH: !!(settings.webcamFlipH || settings.webcamMirror),
      flipV: !!settings.webcamFlipV,
      zoom: Number(settings.webcamZoom) || 100,
      cropW: Number(settings.webcamCropW) || 100,
      cropH: Number(settings.webcamCropH) || 100,
      panX: Number(settings.webcamPanX) || 0,
      panY: Number(settings.webcamPanY) || 0
    };
    const key = [settings.webcamFacing || 'environment', settings.webcamDeviceId || '', settings.webcamRes || '720p'].join('|');
    if (!running || key !== curKey) {
      curKey = key;
      startStream(settings);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (running && document.visibilityState === 'visible' && video && video.paused && stream) {
      try { video.play().catch(() => { /* */ }); } catch (_) { /* */ }
    }
  });
  window.addEventListener('pagehide', () => stop(false));
  window.XDCAM = { apply, stop };
})();
