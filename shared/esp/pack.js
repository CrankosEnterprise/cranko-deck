/* Cranko Deck ESP32 - pacote binário de fontes e ícones gravado na partição "assets" da placa.
   Little-endian. Lido pelo firmware em firmware/src/assets.cpp (mesmo formato).
     cabeçalho (16): 'CDPK' | u16 versão | u16 n | u32 tamanho total | u32 hash (FNV-1a de tudo após o cabeçalho)
     entradas (n x 12): u8 tipo (1 fonte, 2 ícone) | u8 0 | u16 id | u32 início | u32 tamanho
     fonte: u8 tamanho | u8 asc | u8 desc | u8 0 | u16 glifos | u16 0 | glifos x 12:
            u16 cp | u8 w | u8 h | i8 xoff | i8 yoff | u8 avanço | u8 0 | u32 início dos bits | bits 4bpp (2 px por byte, alto primeiro)
     ícone: u16 w | u16 h | w*h*3 bytes (RGB565 LE + alfa) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XESP = Object.assign(root.XESP || {}, factory());
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MAGIC = [0x43, 0x44, 0x50, 0x4B]; const VERSION = 1;

  function fnv1a(u8, start) { let h = 0x811c9dc5; for (let i = start || 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }

  function fontBlob(f) {
    const glyphs = f.glyphs.slice().sort((a, b) => a.cp - b.cp);
    let bitsLen = 0; for (const g of glyphs) bitsLen += g.bits.length;
    const head = 8 + glyphs.length * 12; const out = new Uint8Array(head + bitsLen); const dv = new DataView(out.buffer);
    out[0] = f.size; out[1] = f.asc; out[2] = f.desc; dv.setUint16(4, glyphs.length, true);
    let off = 0;
    glyphs.forEach((g, i) => {
      const o = 8 + i * 12;
      dv.setUint16(o, g.cp, true); out[o + 2] = g.w; out[o + 3] = g.h; dv.setInt8(o + 4, g.xoff); dv.setInt8(o + 5, g.yoff); out[o + 6] = g.adv; dv.setUint32(o + 8, off, true);
      out.set(g.bits, head + off); off += g.bits.length;
    });
    return out;
  }
  function iconBlob(ic) { const out = new Uint8Array(4 + ic.data.length); const dv = new DataView(out.buffer); dv.setUint16(0, ic.w, true); dv.setUint16(2, ic.h, true); out.set(ic.data, 4); return out; }

  function buildPack(fonts, icons) {
    const blobs = fonts.map((f, i) => ({ type: 1, id: i, b: fontBlob(f) })).concat(icons.map((ic) => ({ type: 2, id: ic.id, b: iconBlob(ic) })));
    const tbl = 16 + blobs.length * 12; let total = tbl; for (const x of blobs) total += (x.b.length + 3) & ~3;
    const out = new Uint8Array(total); const dv = new DataView(out.buffer);
    out.set(MAGIC, 0); dv.setUint16(4, VERSION, true); dv.setUint16(6, blobs.length, true); dv.setUint32(8, total, true);
    let off = tbl;
    blobs.forEach((x, i) => {
      const o = 16 + i * 12; out[o] = x.type; dv.setUint16(o + 2, x.id, true); dv.setUint32(o + 4, off, true); dv.setUint32(o + 8, x.b.length, true);
      out.set(x.b, off); off += (x.b.length + 3) & ~3;
    });
    dv.setUint32(12, fnv1a(out, 16), true);
    return out;
  }

  function parsePack(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8[0] !== MAGIC[0] || u8[1] !== MAGIC[1] || u8[2] !== MAGIC[2] || u8[3] !== MAGIC[3]) throw new Error('pacote inválido');
    const n = dv.getUint16(6, true); const fonts = []; const icons = new Map();
    for (let i = 0; i < n; i++) {
      const o = 16 + i * 12; const type = u8[o]; const id = dv.getUint16(o + 2, true); const off = dv.getUint32(o + 4, true); const len = dv.getUint32(o + 8, true);
      if (type === 1) {
        const ng = dv.getUint16(off + 4, true); const head = 8 + ng * 12; const map = new Map();
        for (let k = 0; k < ng; k++) {
          const g = off + 8 + k * 12;
          map.set(dv.getUint16(g, true), { w: u8[g + 2], h: u8[g + 3], xoff: dv.getInt8(g + 4), yoff: dv.getInt8(g + 5), adv: u8[g + 6], off: dv.getUint32(g + 8, true) });
        }
        fonts[id] = { size: u8[off], asc: u8[off + 1], desc: u8[off + 2], map, bits: u8.subarray(off + head, off + len) };
      } else if (type === 2) {
        icons.set(id, { w: dv.getUint16(off, true), h: dv.getUint16(off + 2, true), data: u8.subarray(off + 4, off + len) });
      }
    }
    return { fonts, icons, hash: dv.getUint32(12, true), size: u8.length };
  }

  return { buildPack, parsePack, fnv1a };
});
