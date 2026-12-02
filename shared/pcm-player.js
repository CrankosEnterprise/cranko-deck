/* Cranko Deck - toca no celular o áudio que o PC manda (PCM 16 bits, 48 kHz, estéreo) e mede o volume para a página "Caixa de som" */
(function () {
  'use strict';
  const RATE = 48000; const BASE = { low: 0.14, normal: 0.28, high: 0.55 };
  let level = 'normal'; let target = BASE.normal; let underruns = 0; let primed = false; let drops = 0; let gapShown = 0; let pT = 0; let recvFr = 0; let supply = 0; let reads = 0; let maxGap = 0; let lastRead = 0; let rps = 0; let rpsT = 0; let rpos = 0; let rlast = [0, 0];
  let actx = null; let gain = null; let anM = null; let anL = null; let anR = null;
  let vol = 1; let want = false; let url = ''; let abort = null; let nextT = 0; let rest = new Uint8Array(0);
  let connected = false; let lastData = 0; let loopRunning = false;

  function mk() { const a = actx.createAnalyser(); a.fftSize = 1024; a.smoothingTimeConstant = 0.55; a.minDecibels = -80; a.maxDecibels = -18; return a; }
  function ensure() {
    if (actx) return actx;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    try { actx = new AC({ sampleRate: window.__xdRate || RATE, latencyHint: 'playback' }); } catch (_) { try { actx = new AC(); } catch (__) { return null; } }   // 'playback' = buffer de saída maior, bem menos estalo em celular simples
    gain = actx.createGain(); gain.gain.value = vol;
    anM = mk(); gain.connect(anM); anM.connect(actx.destination);
    const sp = actx.createChannelSplitter(2); gain.connect(sp); anL = mk(); anR = mk(); sp.connect(anL, 0); sp.connect(anR, 1);
    return actx;
  }
  const running = () => !!(actx && actx.state === 'running');
  function unlock() { if (!want) return running(); const c = ensure(); if (c && c.state !== 'running') c.resume().catch(() => { /* */ }); return running(); }

  function feed(u8) {
    if (!running()) { rest = new Uint8Array(0); try { abort && abort.abort(); } catch (_) { /* */ } return; }       // o celular suspendeu o som: sai do fluxo (o PC volta a tocar)
    let cat = u8;
    if (rest.length) { cat = new Uint8Array(rest.length + u8.length); cat.set(rest, 0); cat.set(u8, rest.length); }
    const n = Math.floor(cat.length / 4); rest = cat.slice(n * 4);
    if (!n) return;
    lastData = performance.now(); recvFr += n;
    if (lastRead) maxGap = Math.max(maxGap, lastData - lastRead); lastRead = lastData; reads++; if (lastData - rpsT > 3000) { rps = Math.round(reads / ((lastData - rpsT) / 1000)); reads = 0; rpsT = lastData; gapShown = maxGap; maxGap = 0; supply = Math.round(recvFr / RATE / ((lastData - pT) / 1000) * 100); recvFr = 0; pT = lastData; }
    const i16 = new Int16Array(cat.buffer.slice(cat.byteOffset, cat.byteOffset + n * 4));
    let L = new Float32Array(n); let R = new Float32Array(n);
    for (let i = 0; i < n; i++) { L[i] = i16[i * 2] / 32768; R[i] = i16[i * 2 + 1] / 32768; }
    const cr = actx.sampleRate;
    if (cr !== RATE) { const o = resample(L, R, cr); L = o[0]; R = o[1]; if (!L.length) return; }   // celular que não roda a 48 kHz: converte sem emendas entre os pedaços
    const now = actx.currentTime; const len = L.length;
    if (!primed || nextT < now + 0.005) {                          // começou agora ou faltou áudio (buraco): reabastece com folga e entra suave
      if (primed) { underruns++; target = Math.min(0.9, target + 0.08); }   // a rede/celular engasgou: aumenta a folga automaticamente
      primed = true; nextT = now + target;
      const f = Math.min(len, Math.round(cr * 0.006)); for (let i = 0; i < f; i++) { const g = i / f; L[i] *= g; R[i] *= g; }
    }
    const ahead = nextT - now;
    if (ahead > target + 0.9) { drops++; return; }                 // atraso enorme (celular ficou parado): descarta para voltar ao vivo
    const ab = actx.createBuffer(2, len, cr); ab.getChannelData(0).set(L); ab.getChannelData(1).set(R);
    const src = actx.createBufferSource(); src.buffer = ab;
    src.connect(gain); src.start(nextT); nextT += len / cr;                                  // velocidade sempre normal: variar o tom soa como chiado
  }

  // conversão linear contínua (mantém a fase entre os pedaços) quando o celular não aceita 48 kHz
  function resample(L, R, cr) {
    const step = RATE / cr; const out = Math.max(0, Math.floor((L.length - rpos) / step)); const oL = new Float32Array(out); const oR = new Float32Array(out);
    for (let k = 0; k < out; k++) {
      const x = rpos + k * step; const i = Math.floor(x); const f = x - i;
      const at = (A, j, last) => (j < 0 ? last : A[Math.min(A.length - 1, j)]);
      const a0 = at(L, i, rlast[0]); const b0 = at(R, i, rlast[1]); const a1 = at(L, i + 1, rlast[0]); const b1 = at(R, i + 1, rlast[1]);
      oL[k] = a0 + (a1 - a0) * f; oR[k] = b0 + (b1 - b0) * f;
    }
    rpos = rpos + out * step - L.length; rlast = [L[L.length - 1], R[R.length - 1]];
    return [oL, oR];
  }

  async function loop() {
    if (loopRunning) return; loopRunning = true;
    while (want) {
      if (!running()) { await new Promise((ok) => setTimeout(ok, 250)); continue; }     // sem o toque que libera o som, nem abre o fluxo: assim o PC não fica mudo à toa
      try {
        abort = new AbortController();
        const r = await fetch(url, { signal: abort.signal, cache: 'no-store' });
        if (!r.ok || !r.body) throw new Error('sem fluxo');
        connected = true; const rd = r.body.getReader();
        for (;;) { const x = await rd.read(); if (x.done) break; feed(x.value); }
      } catch (_) { /* tenta de novo */ }
      connected = false; rest = new Uint8Array(0); primed = false; rpos = 0;
      if (!want) break;
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    loopRunning = false;
  }

  window.XDPCM = {
    start(u) { if (want && u === url) return; url = u; want = true; loop(); },
    stop() { want = false; try { abort && abort.abort(); } catch (_) { /* */ } connected = false; nextT = 0; primed = false; },
    // atraso do som: 'low' (sincroniza melhor com vídeo), 'normal', 'high' (mais estável)
    setLatency(l) { level = BASE[l] ? l : 'normal'; target = BASE[level]; },
    unlock,
    _test: { out: () => gain, ctx: () => actx, resample: (L, R, cr) => resample(L, R, cr), reset() { rpos = 0; rlast = [0, 0]; } },
    setVolume(v) { vol = Math.max(0, Math.min(1, (Number(v) || 0) / 100)); if (gain) gain.gain.value = vol; },
    getVolume() { return Math.round(vol * 100); },
    supported() { return !!(window.fetch && window.ReadableStream && (window.AudioContext || window.webkitAudioContext)); },
    state() { return { wanted: want, unlocked: running(), connected, active: running() && performance.now() - lastData < 1500, underruns, drops, maxGap: Math.round(Math.max(gapShown, maxGap)), rps, supply, sampleRate: actx ? actx.sampleRate : 0, buffer: actx ? Math.max(0, nextT - actx.currentTime) : 0, target }; },
    // espectro do que está tocando agora (0-255 por faixa) para as páginas
    levels() { if (!actx || !anM) return null; const f = (a) => { const b = new Uint8Array(a.frequencyBinCount); a.getByteFrequencyData(b); return b; }; return { m: f(anM), l: f(anL), r: f(anR), rate: actx.sampleRate }; }
  };
})();
