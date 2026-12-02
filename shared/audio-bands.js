/* Cranko Deck - transforma o espectro (FFT) em poucas barras, em escala de graves a agudos */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.XDAudioBands = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // bytes: Uint8Array do AnalyserNode.getByteFrequencyData (0-255, de 0 Hz a sampleRate/2)
  // devolve n números 0-255, com as divisões espaçadas em escala logarítmica (de ~40 Hz a ~16 kHz)
  function edges(n, bins, sampleRate, lo, hi) {
    const nyq = sampleRate / 2; const out = [];
    hi = Math.min(hi, nyq - 1);
    for (let i = 0; i <= n; i++) {
      const f = lo * Math.pow(hi / lo, i / n);
      out.push(Math.max(0, Math.min(bins, Math.round((f / nyq) * bins))));
    }
    for (let i = 1; i <= n; i++) if (out[i] <= out[i - 1]) out[i] = Math.min(bins, out[i - 1] + 1);
    return out;
  }
  function bands(bytes, n, sampleRate, opts) {
    opts = opts || {}; n = Math.max(4, Math.min(128, n | 0 || 32)); sampleRate = sampleRate || 48000;
    const bins = bytes.length; const e = edges(n, bins, sampleRate, opts.lo || 40, opts.hi || 16000);
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      let max = 0; let sum = 0; let c = 0;
      for (let k = e[i]; k < Math.max(e[i + 1], e[i] + 1) && k < bins; k++) { const v = bytes[k]; if (v > max) max = v; sum += v; c++; }
      const avg = c ? sum / c : 0;
      out[i] = Math.round(max * 0.6 + avg * 0.4);
    }
    return out;
  }
  return { bands: bands, edges: edges };
});
