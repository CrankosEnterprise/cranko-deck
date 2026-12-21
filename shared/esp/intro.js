/* Cranko Deck ESP32 - abertura (vídeo curto que toca na placa ao ligar ou quando o PC conecta).
   O PC converte o vídeo em quadros JPEG de 320x240; a placa guarda o arquivo no LittleFS (/intro.bin) e
   decodifica um quadro por vez (firmware/src/intro.cpp, mesmo formato). Little-endian.
     cabeçalho (16): 'CDIN' | u16 versão | u16 n quadros | u8 fps | u8 0 | u16 0 | u32 hash (FNV-1a de tudo após o cabeçalho)
     tabela: (n + 1) x u32 início de cada quadro, contado do começo do arquivo (o último marca o fim)
     quadros: JPEG baseline, um atrás do outro */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XESP = Object.assign(root.XESP || {}, { intro: factory() });
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MAGIC = [0x43, 0x44, 0x49, 0x4E]; const VERSION = 1;

  function fnv1a(u8, start) { let h = 0x811c9dc5; for (let i = start || 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }

  // quadros: lista de Uint8Array (JPEG)
  function build(frames, fps) {
    const n = frames.length; const table = 16 + (n + 1) * 4;
    let total = table; for (const f of frames) total += f.length;
    const out = new Uint8Array(total); const dv = new DataView(out.buffer);
    out.set(MAGIC, 0); dv.setUint16(4, VERSION, true); dv.setUint16(6, n, true); out[8] = fps;
    let off = table;
    frames.forEach((f, i) => { dv.setUint32(16 + i * 4, off, true); out.set(f, off); off += f.length; });
    dv.setUint32(16 + n * 4, off, true);
    dv.setUint32(12, fnv1a(out, 16), true);
    return out;
  }

  // lê o cabeçalho e a tabela; null se o arquivo não for uma abertura válida
  function parse(u8) {
    if (!u8 || u8.length < 20) return null;
    for (let i = 0; i < 4; i++) if (u8[i] !== MAGIC[i]) return null;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const n = dv.getUint16(6, true); const fps = u8[8]; const hash = dv.getUint32(12, true);
    if (dv.getUint16(4, true) !== VERSION || !n || !fps || 16 + (n + 1) * 4 > u8.length) return null;
    const offs = []; for (let i = 0; i <= n; i++) offs.push(dv.getUint32(16 + i * 4, true));
    for (let i = 0; i < n; i++) if (offs[i] >= offs[i + 1]) return null;
    if (offs[n] !== u8.length) return null;
    return { n, fps, hash, offs, size: u8.length, ms: Math.round(n * 1000 / fps) };
  }
  function frame(u8, info, i) { return u8.subarray(info.offs[i], info.offs[i + 1]); }
  function valid(u8) { const p = parse(u8); return !!p && fnv1a(u8, 16) === p.hash; }

  return { MAGIC, VERSION, build, parse, frame, valid, fnv1a };
});
