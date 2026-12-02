/* Cranko Deck - lê o som do PC direto da trilha capturada (MediaStreamTrackProcessor), sem passar pelo relógio da saída de áudio do WebAudio,
   que gerava falhas e chiado. Entrega blocos PCM 16 bits estéreo a 48 kHz */
(function () {
  'use strict';
  const RATE = 48000; const N = 2048;

  // linear contínuo (mantém a fase entre pedaços) quando a captura vier em outra taxa
  function makeResampler(sr) {
    const step = sr / RATE; let pos = 0; let last = [0, 0];
    return (L, R) => {
      const out = Math.max(0, Math.floor((L.length - pos) / step)); const oL = new Float32Array(out); const oR = new Float32Array(out);
      const at = (A, j, l) => (j < 0 ? l : A[Math.min(A.length - 1, j)]);
      for (let k = 0; k < out; k++) {
        const x = pos + k * step; const i = Math.floor(x); const f = x - i;
        oL[k] = at(L, i, last[0]) + (at(L, i + 1, last[0]) - at(L, i, last[0])) * f; oR[k] = at(R, i, last[1]) + (at(R, i + 1, last[1]) - at(R, i, last[1])) * f;
      }
      pos = pos + out * step - L.length; last = [L[L.length - 1], R[R.length - 1]];
      return [oL, oR];
    };
  }

  // AudioData -> dois Float32Array (qualquer formato que o Chrome entregue)
  function planes(f) {
    const n = f.numberOfFrames; const ch = f.numberOfChannels || 1;
    const get = (p) => { const a = new Float32Array(n); f.copyTo(a, { planeIndex: p, format: 'f32-planar' }); return a; };
    try { const L = get(0); return [L, ch > 1 ? get(1) : L]; } catch (_) { /* formato sem conversão: trata à mão */ }
    const fmt = String(f.format || '');
    if (fmt.endsWith('planar')) {
      const T = fmt.startsWith('s16') ? Int16Array : Float32Array; const sc = fmt.startsWith('s16') ? 32768 : 1;
      const rd = (p) => { const a = new T(n); f.copyTo(a, { planeIndex: p }); const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] / sc; return o; };
      const L = rd(0); return [L, ch > 1 ? rd(1) : L];
    }
    const T = fmt.startsWith('s16') ? Int16Array : Float32Array; const sc = fmt.startsWith('s16') ? 32768 : 1;
    const a = new T(n * ch); f.copyTo(a, { planeIndex: 0 }); const L = new Float32Array(n); const R = new Float32Array(n);
    for (let i = 0; i < n; i++) { L[i] = a[i * ch] / sc; R[i] = a[i * ch + (ch > 1 ? 1 : 0)] / sc; }
    return [L, R];
  }

  function supported() { return typeof MediaStreamTrackProcessor === 'function'; }

  // track: trilha de áudio; isOn(): se o PC está pedindo o som; send(ArrayBuffer): entrega cada bloco; onFail(): se parar de funcionar
  function start(track, isOn, send, onFail) {
    if (!supported() || !track) return false;
    let rd; try { rd = new MediaStreamTrackProcessor({ track }).readable.getReader(); } catch (_) { return false; }
    let out = new Int16Array(N * 2); let fill = 0; let peak = 0; let tail = 0; let rs = null; let rsRate = 0; let first = true;
    const push = (L, R) => {
      for (let k = 0; k < L.length; k++) {
        const a = Math.max(-1, Math.min(1, L[k])); const b = Math.max(-1, Math.min(1, R[k])); const pa = a < 0 ? -a : a; if (pa > peak) peak = pa;
        out[fill * 2] = a < 0 ? a * 32768 : a * 32767; out[fill * 2 + 1] = b < 0 ? b * 32768 : b * 32767;
        if (++fill >= N) {
          if (peak > 0.0008) tail = 12; else if (tail > 0) tail--;
          if (peak > 0.0008 || tail > 0) { send(out.buffer); out = new Int16Array(N * 2); }
          fill = 0; peak = 0;
        }
      }
    };
    (async () => {
      try {
        for (;;) {
          const r = await rd.read(); if (r.done) break; const f = r.value;
          try {
            if (isOn()) {
              let [L, R] = planes(f); const sr = f.sampleRate || RATE;
              if (sr !== RATE) { if (!rs || rsRate !== sr) { rs = makeResampler(sr); rsRate = sr; } [L, R] = rs(L, R); }
              first = false; push(L, R);
            } else { fill = 0; peak = 0; }
          } finally { try { f.close(); } catch (_) { /* */ } }
        }
      } catch (_) { /* */ }
      if (first && onFail) onFail();
    })();
    return true;
  }
  window.XDTrackPcm = { supported, start, _planes: planes };
})();
