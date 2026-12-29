/* Cranko Deck ESP32 - rasterizador da tela 320x240 em RGB565.
   É a referência do desenho: firmware/src/raster.cpp segue exatamente as mesmas regras e a mesma matemática
   inteira, então o simulador do PC mostra os mesmos pixels que a placa. Ao mudar algo aqui, mude lá também.

   Lista de desenho (itens):
     r   retângulo  {x,y,w,h,r?,c,c2?(degradê vertical),a?(0-255),bw?,bc?(borda),o?(só contorno)}
     t   texto      {x,y,w,h,f(fonte),c,al?(0 esq,1 centro,2 dir),ml?(linhas; com mais de uma, \n quebra),vt?(começa no topo da caixa),v(texto com {chave})}
     i   ícone      {x,y,id? | v(chave com o id)}
     b   barra      {x,y,w,h,r?,c,bg,v(chave, 0-1000),vert?}
     g   gráfico    {x,y,w,h,c,v(chave com lista 0-1000),fa?(alfa do preenchimento)}
     img imagem     {x,y,w,h,r?,v(chave da imagem)}
     h   ponteiro   {x,y(centro),l0,l1(do raio l0 ao l1, negativo = rabicho),w(espessura),c,an(ângulo fixo 0-359) | v(chave com o ângulo)}
   Em qualquer item: if/nif (mostra se a chave é verdadeira/falsa), s+alt (troca campos quando a chave é verdadeira),
   dx/dy (chave com deslocamento em pixels). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XESP = Object.assign(root.XESP || {}, factory());
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- cores ----------
  function hex888(s) { return (typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s)) ? parseInt(s.slice(1), 16) : 0; }
  function to565(c) { return (((c >> 19) & 31) << 11) | (((c >> 10) & 63) << 5) | ((c >> 3) & 31); }
  function r8(p) { const r = (p >> 11) & 31; return (r << 3) | (r >> 2); }
  function g8(p) { const g = (p >> 5) & 63; return (g << 2) | (g >> 4); }
  function b8(p) { const b = p & 31; return (b << 3) | (b >> 2); }
  function mix(s, d, a) { return ((s * a + d * (255 - a) + 127) / 255) | 0; }

  // ---------- valores ----------
  function truthy(v) {
    if (v === undefined || v === null) return false;
    if (typeof v === 'number') return v !== 0;
    if (typeof v === 'string') return v !== '' && v !== '0';
    if (Array.isArray(v)) return v.length > 0;
    return !!v;
  }
  function vstr(v) { if (v === undefined || v === null) return ''; if (typeof v === 'number') return String(Math.trunc(v)); return String(v); }
  function fill(tpl, vals) {
    if (typeof tpl !== 'string' || tpl.indexOf('{') < 0) return tpl == null ? '' : String(tpl);
    let out = ''; let i = 0;
    while (i < tpl.length) {
      const c = tpl[i];
      if (c === '{') {
        const j = tpl.indexOf('}', i + 1);
        if (j > i) { out += vstr(vals[tpl.slice(i + 1, j)]); i = j + 1; continue; }
      }
      out += c; i++;
    }
    return out;
  }

  // ---------- quadro ----------
  function Frame(w, h) {
    this.w = w; this.h = h; this.px = new Uint16Array(w * h);
    this.cx0 = 0; this.cy0 = 0; this.cx1 = w; this.cy1 = h;   // recorte
    this.ox = 0; this.oy = 0;                                  // deslocamento (transições)
  }
  Frame.prototype.clip = function (x0, y0, x1, y1) { this.cx0 = Math.max(0, x0); this.cy0 = Math.max(0, y0); this.cx1 = Math.min(this.w, x1); this.cy1 = Math.min(this.h, y1); };
  Frame.prototype.noclip = function () { this.cx0 = 0; this.cy0 = 0; this.cx1 = this.w; this.cy1 = this.h; };
  Frame.prototype.put = function (x, y, c888, a) {
    if (x < this.cx0 || y < this.cy0 || x >= this.cx1 || y >= this.cy1 || a <= 0) return;
    const k = y * this.w + x;
    if (a >= 255) { this.px[k] = to565(c888); return; }
    const d = this.px[k];
    const r = mix((c888 >> 16) & 255, r8(d), a); const g = mix((c888 >> 8) & 255, g8(d), a); const b = mix(c888 & 255, b8(d), a);
    this.px[k] = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
  };
  Frame.prototype.clear = function (c888) { this.px.fill(to565(c888)); };

  // cobertura de um retângulo arredondado no pixel (0-256), amostragem 4x4
  function rrCov(px, py, x, y, w, h, r) {
    if (px < x || py < y || px >= x + w || py >= y + h) return 0;
    if (r <= 0) return 256;
    let cx; let cy;
    if (px < x + r) cx = x + r; else if (px >= x + w - r) cx = x + w - r; else return 256;
    if (py < y + r) cy = y + r; else if (py >= y + h - r) cy = y + h - r; else return 256;
    const R2 = (r * 8) * (r * 8); let n = 0;
    for (let sy = 0; sy < 4; sy++) {
      const dy = py * 8 + 1 + 2 * sy - cy * 8;
      for (let sx = 0; sx < 4; sx++) { const dx = px * 8 + 1 + 2 * sx - cx * 8; if (dx * dx + dy * dy <= R2) n++; }
    }
    return n * 16;
  }
  function clampR(r, w, h) { const m = Math.min(w, h) >> 1; return r < 0 ? 0 : (r > m ? m : r); }

  // retângulo (cheio, degradê, contorno)
  function rect(F, x, y, w, h, r, c1, c2, a, ring) {
    if (w <= 0 || h <= 0) return;
    x += F.ox; y += F.oy; r = clampR(r, w, h);
    const x0 = Math.max(x, F.cx0); const y0 = Math.max(y, F.cy0); const x1 = Math.min(x + w, F.cx1); const y1 = Math.min(y + h, F.cy1);
    if (x0 >= x1 || y0 >= y1) return;
    const grad = c2 !== c1; const ir = ring > 0 ? clampR(r - ring, w - 2 * ring, h - 2 * ring) : 0;
    for (let py = y0; py < y1; py++) {
      let col = c1;
      if (grad) {
        const t = h > 1 ? (((py - y) * 256) / (h - 1)) | 0 : 0;
        const rr = ((((c1 >> 16) & 255) * (256 - t) + ((c2 >> 16) & 255) * t) >> 8);
        const gg = ((((c1 >> 8) & 255) * (256 - t) + ((c2 >> 8) & 255) * t) >> 8);
        const bb = (((c1 & 255) * (256 - t) + (c2 & 255) * t) >> 8);
        col = (rr << 16) | (gg << 8) | bb;
      }
      for (let px = x0; px < x1; px++) {
        let cov = rrCov(px, py, x, y, w, h, r);
        if (ring > 0 && cov > 0) { cov -= rrCov(px, py, x + ring, y + ring, w - 2 * ring, h - 2 * ring, ir); if (cov < 0) cov = 0; }
        if (cov <= 0) continue;
        F.put(px, py, grad ? dither(col, px, py) : col, (cov * a) >> 8);
      }
    }
  }
  // pontilhado ordenado 4x4 nos degradês: evita faixas visíveis ao reduzir para RGB565 (o firmware usa a mesma tabela)
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function dither(c, x, y) {
    const d = BAYER[((y & 3) << 2) | (x & 3)];
    const rb = d >> 1; const g = d >> 2;
    const r = Math.min(255, ((c >> 16) & 255) + rb); const gg = Math.min(255, ((c >> 8) & 255) + g); const b = Math.min(255, (c & 255) + rb);
    return (r << 16) | (gg << 8) | b;
  }

  // ---------- texto ----------
  function glyphOf(font, cp) { return font.map.get(cp) || font.map.get(63); }
  function textW(font, s) { let w = 0; for (const ch of s) { const g = glyphOf(font, ch.codePointAt(0)); if (g) w += g.adv; } return w; }
  function ellipsize(font, s, w) {
    if (textW(font, s) <= w) return s;
    const dots = '…'; const dw = textW(font, dots); const cps = Array.from(s);
    let tw = textW(font, s);   // desconta letra por letra: medir tudo de novo a cada corte é lento num texto longo
    while (cps.length && tw + dw > w) tw -= textW(font, cps.pop());
    while (cps.length && cps[cps.length - 1] === ' ') cps.pop();
    return cps.join('') + dots;
  }
  // várias linhas: cada \n começa um parágrafo; se faltar espaço, a última linha termina em "…"
  function wrap(font, s, w, maxLines) {
    if (maxLines <= 1 || s.indexOf('\n') < 0) return wrapPara(font, s, w, maxLines);
    const lines = []; const paras = s.split('\n');
    for (let i = 0; i < paras.length; i++) {
      if (lines.length >= maxLines) { lines[lines.length - 1] = ellipsize(font, lines[lines.length - 1] + '…', w); break; }
      const part = wrapPara(font, paras[i], w, maxLines - lines.length);
      if (part.length) lines.push(...part); else lines.push('');
    }
    return lines;
  }
  function wrapPara(font, s, w, maxLines) {
    if (maxLines <= 1) return [ellipsize(font, s, w)];
    const words = s.split(' '); const lines = []; let cur = '';
    for (let i = 0; i < words.length; i++) {
      const tryS = cur ? cur + ' ' + words[i] : words[i];
      if (textW(font, tryS) <= w || !cur) { cur = tryS; continue; }
      lines.push(cur); cur = words[i];
      if (lines.length === maxLines - 1) { cur = words.slice(i).join(' '); break; }
    }
    if (cur) lines.push(cur);
    for (let i = 0; i < lines.length; i++) lines[i] = ellipsize(font, lines[i], w);
    return lines;
  }
  function drawGlyph(F, font, g, gx, gy, col, a) {
    const stride = (g.w + 1) >> 1;
    for (let yy = 0; yy < g.h; yy++) {
      const py = gy + yy; if (py < F.cy0 || py >= F.cy1) continue;
      for (let xx = 0; xx < g.w; xx++) {
        const px = gx + xx; if (px < F.cx0 || px >= F.cx1) continue;
        const b = font.bits[g.off + yy * stride + (xx >> 1)];
        const n = (xx & 1) === 0 ? (b >> 4) : (b & 15);
        if (!n) continue;
        F.put(px, py, col, ((n * 17 * a + 127) / 255) | 0);
      }
    }
  }
  function text(F, font, s, x, y, w, h, col, al, ml, a, vt) {
    if (!font || !s) return;
    x += F.ox; y += F.oy;
    const lines = wrap(font, s, w, ml || 1); const lh = font.asc + font.desc;
    let base = y + (vt ? 0 : (h - lh * lines.length) >> 1) + font.asc;
    for (const ln of lines) {
      const tw = textW(font, ln);
      let pen = al === 1 ? x + ((w - tw) >> 1) : (al === 2 ? x + w - tw : x);
      for (const ch of ln) {
        const g = glyphOf(font, ch.codePointAt(0)); if (!g) continue;
        if (g.w && g.h) drawGlyph(F, font, g, pen + g.xoff, base + g.yoff, col, a);
        pen += g.adv;
      }
      base += lh;
    }
  }

  // ---------- ícones e imagens ----------
  function icon(F, ic, x, y) {
    if (!ic) return;
    x += F.ox; y += F.oy;
    const d = ic.data;
    for (let yy = 0; yy < ic.h; yy++) {
      const py = y + yy; if (py < F.cy0 || py >= F.cy1) continue;
      for (let xx = 0; xx < ic.w; xx++) {
        const k = (yy * ic.w + xx) * 3; const a = d[k + 2]; if (!a) continue;
        const p = d[k] | (d[k + 1] << 8);
        F.put(x + xx, py, (r8(p) << 16) | (g8(p) << 8) | b8(p), a);
      }
    }
  }
  function image(F, im, x, y, w, h, r) {
    if (!im) return;
    x += F.ox; y += F.oy; r = clampR(r || 0, w, h);
    const ww = Math.min(w, im.w); const hh = Math.min(h, im.h);
    for (let yy = 0; yy < hh; yy++) {
      const py = y + yy; if (py < F.cy0 || py >= F.cy1) continue;
      for (let xx = 0; xx < ww; xx++) {
        const px = x + xx; if (px < F.cx0 || px >= F.cx1) continue;
        const p = im.px[yy * im.w + xx];
        const cov = r ? rrCov(px, py, x, y, ww, hh, r) : 256; if (!cov) continue;
        F.put(px, py, (r8(p) << 16) | (g8(p) << 8) | b8(p), (cov * 255) >> 8);
      }
    }
  }
  function spark(F, arr, x, y, w, h, col, fa) {
    if (!Array.isArray(arr) || arr.length < 2 || w < 2 || h < 2) return;
    const n = arr.length; const pt = (i) => {
      let v = arr[i] | 0; if (v < 0) v = 0; if (v > 1000) v = 1000;
      return [x + ((i * (w - 1)) / (n - 1) | 0), y + h - 1 - ((v * (h - 1)) / 1000 | 0)];
    };
    let prevY = -1;
    for (let i = 0; i < n - 1; i++) {
      const [xa, ya] = pt(i); const [xb, yb] = pt(i + 1);
      for (let cx = xa; cx < xb || (i === n - 2 && cx === xb); cx++) {
        const yy = xb === xa ? ya : ya + (((yb - ya) * (cx - xa)) / (xb - xa) | 0);
        if (fa > 0) for (let py = yy + 1; py < y + h; py++) F.put(cx + F.ox, py + F.oy, col, fa);
        const lo = prevY < 0 ? yy : Math.min(prevY, yy); const hi = prevY < 0 ? yy : Math.max(prevY, yy);
        for (let py = lo; py <= hi + 1; py++) F.put(cx + F.ox, py + F.oy, col, 255);
        prevY = yy;
      }
    }
  }

  // ---------- ponteiro (relógio analógico) ----------
  // seno em graus inteiros (x16384), tabela fixa: o firmware usa a mesma, então não há diferença de ponto flutuante
  const SIN = [0, 286, 572, 857, 1143, 1428, 1713, 1997, 2280, 2563, 2845, 3126, 3406, 3686, 3964, 4240, 4516, 4790, 5063, 5334, 5604, 5872, 6138, 6402, 6664, 6924, 7182, 7438, 7692, 7943, 8192, 8438, 8682, 8923, 9162, 9397, 9630, 9860, 10087, 10311, 10531, 10749, 10963, 11174, 11381, 11585, 11786, 11982, 12176, 12365, 12551, 12733, 12911, 13085, 13255, 13421, 13583, 13741, 13894, 14044, 14189, 14330, 14466, 14598, 14726, 14849, 14968, 15082, 15191, 15296, 15396, 15491, 15582, 15668, 15749, 15826, 15897, 15964, 16026, 16083, 16135, 16182, 16225, 16262, 16294, 16322, 16344, 16362, 16374, 16382, 16384];
  function isin(d) { d = ((d % 360) + 360) % 360; if (d <= 90) return SIN[d]; if (d <= 180) return SIN[180 - d]; if (d <= 270) return -SIN[d - 180]; return -SIN[360 - d]; }
  // segmento com pontas redondas saindo do centro (x,y) no ângulo deg (0 = 12 horas, sentido horário),
  // do raio l0 ao l1; cobertura 4x4 como rrCov, em 1/8 de pixel
  function hand(F, x, y, deg, l0, l1, w, col, a) {
    if (w <= 0) return;
    x += F.ox; y += F.oy;
    const s = isin(deg); const c = isin(deg + 90);
    const X0 = x * 8 + 4 + (((s * l0 * 8) / 16384) | 0); const Y0 = y * 8 + 4 - (((c * l0 * 8) / 16384) | 0);
    const X1 = x * 8 + 4 + (((s * l1 * 8) / 16384) | 0); const Y1 = y * 8 + 4 - (((c * l1 * 8) / 16384) | 0);
    const R = w * 4; const R2 = R * R; const dx = X1 - X0; const dy = Y1 - Y0; const L2 = dx * dx + dy * dy;
    const px0 = Math.max(F.cx0, (Math.min(X0, X1) - R) >> 3); const px1 = Math.min(F.cx1 - 1, (Math.max(X0, X1) + R) >> 3);
    const py0 = Math.max(F.cy0, (Math.min(Y0, Y1) - R) >> 3); const py1 = Math.min(F.cy1 - 1, (Math.max(Y0, Y1) + R) >> 3);
    for (let py = py0; py <= py1; py++) {
      for (let px = px0; px <= px1; px++) {
        let n = 0;
        for (let sy = 0; sy < 4; sy++) {
          const Sy = py * 8 + 1 + 2 * sy;
          for (let sx = 0; sx < 4; sx++) {
            const Sx = px * 8 + 1 + 2 * sx; const ex = Sx - X0; const ey = Sy - Y0; const u = ex * dx + ey * dy;
            if (u <= 0) { if (ex * ex + ey * ey <= R2) n++; }
            else if (u >= L2) { const fx = Sx - X1; const fy = Sy - Y1; if (fx * fx + fy * fy <= R2) n++; }
            else { const cr = ex * dy - ey * dx; if (cr * cr <= R2 * L2) n++; }
          }
        }
        if (n) F.put(px, py, col, (n * 16 * a) >> 8);
      }
    }
  }

  // ---------- lista de desenho ----------
  function resolveItem(it, vals) {
    if (it.if && !truthy(vals[it.if])) return null;
    if (it.nif && truthy(vals[it.nif])) return null;
    if (it.s && it.alt && truthy(vals[it.s])) return Object.assign({}, it, it.alt);
    return it;
  }
  function drawItem(F, it, vals, assets) {
    const ox = F.ox; const oy = F.oy;
    const dx = it.dx ? (vals[it.dx] | 0) : 0; const dy = it.dy ? (vals[it.dy] | 0) : 0;
    F.ox += dx; F.oy += dy;
    const a = it.a == null ? 255 : it.a;
    switch (it.k) {
      case 'r': {
        const c1 = hex888(it.c); const c2 = it.c2 ? hex888(it.c2) : c1;
        if (it.o) rect(F, it.x, it.y, it.w, it.h, it.r | 0, hex888(it.bc || it.c), hex888(it.bc || it.c), a, Math.max(1, it.bw | 0));
        else {
          rect(F, it.x, it.y, it.w, it.h, it.r | 0, c1, c2, a, 0);
          if (it.bw > 0) rect(F, it.x, it.y, it.w, it.h, it.r | 0, hex888(it.bc), hex888(it.bc), a, it.bw | 0);
        }
        break;
      }
      case 't': text(F, assets.fonts[it.f | 0], fill(it.v, vals), it.x, it.y, it.w, it.h, hex888(it.c), it.al | 0, it.ml | 0, a, it.vt | 0); break;
      case 'i': { const id = it.v ? (it.map ? (it.map[vals[it.v]] | 0) : (vals[it.v] | 0)) : (it.id | 0); icon(F, assets.icons.get(id), it.x, it.y); break; }
      case 'b': {
        let p = vals[it.v] | 0; if (p < 0) p = 0; if (p > 1000) p = 1000;
        rect(F, it.x, it.y, it.w, it.h, it.r | 0, hex888(it.bg), hex888(it.bg), 255, 0);
        if (it.vert) { const fh = (it.h * p / 1000) | 0; rect(F, it.x, it.y + it.h - fh, it.w, fh, it.r | 0, hex888(it.c), hex888(it.c), 255, 0); }
        else { const fw = (it.w * p / 1000) | 0; rect(F, it.x, it.y, fw, it.h, it.r | 0, hex888(it.c), hex888(it.c), 255, 0); }
        break;
      }
      case 'g': spark(F, vals[it.v], it.x, it.y, it.w, it.h, hex888(it.c), it.fa | 0); break;
      case 'img': image(F, assets.images.get(vstr(vals[it.v])), it.x, it.y, it.w, it.h, it.r | 0); break;
      case 'h': hand(F, it.x, it.y, it.v ? (vals[it.v] | 0) : (it.an | 0), it.l0 | 0, it.l1 | 0, it.w | 0, hex888(it.c), a); break;
      default:
    }
    F.ox = ox; F.oy = oy;
  }
  function drawList(F, list, vals, assets) {
    for (const raw of list || []) { const it = resolveItem(raw, vals); if (it) drawItem(F, it, vals, assets); }
  }

  // caixa ocupada de verdade pelos itens que andam (os que têm dx), sem o deslocamento: é o que bate nas bordas quando o relógio quica
  function moveBox(list, vals, assets) {
    let x0 = 1e6; let y0 = 1e6; let x1 = -1e6; let y1 = -1e6;
    const add = (x, y, w, h) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); };
    for (const raw of list || []) {
      const it = raw.dx ? resolveItem(raw, vals) : null; if (!it) continue;
      if (it.k === 'r') add(it.x, it.y, it.w, it.h);
      else if (it.k === 'h') { const e = Math.max(Math.abs(it.l0 | 0), Math.abs(it.l1 | 0)) + (it.w >> 1) + 1; add(it.x - e, it.y - e, 2 * e + 1, 2 * e + 1); }
      else if (it.k === 't') {
        const font = assets.fonts[it.f | 0]; if (!font) continue;
        const s = ellipsize(font, fill(it.v, vals), it.w); const tw = textW(font, s);
        let pen = it.al === 1 ? it.x + ((it.w - tw) >> 1) : (it.al === 2 ? it.x + it.w - tw : it.x);
        const base = it.y + (it.vt ? 0 : (it.h - font.asc - font.desc) >> 1) + font.asc;
        for (const ch of s) { const g = glyphOf(font, ch.codePointAt(0)); if (!g) continue; if (g.w && g.h) add(pen + g.xoff, base + g.yoff, g.w, g.h); pen += g.adv; }
      }
    }
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  // ---------- sobreposições desenhadas pela própria placa ----------
  // aviso curto na base da tela
  function drawToast(F, assets, msg, err) {
    const font = assets.fonts[1]; if (!font || !msg) return;
    const s = ellipsize(font, msg, F.w - 40); const tw = textW(font, s);
    const w = tw + 20; const h = 22; const x = (F.w - w) >> 1; const y = F.h - 30;
    rect(F, x, y, w, h, 11, err ? 0x5A1212 : 0x000000, err ? 0x5A1212 : 0x000000, 215, 0);
    text(F, font, s, x, y, w, h, 0xFFFFFF, 1, 1, 255);
  }
  // pedido de confirmação: título + Cancelar / Confirmar
  const CONFIRM = { w: 236, h: 112, btnH: 34 };
  function confirmBox(W, H) {
    const x = (W - CONFIRM.w) >> 1; const y = (H - CONFIRM.h) >> 1; const bw = (CONFIRM.w - 30) >> 1; const by = y + CONFIRM.h - CONFIRM.btnH - 10;
    return { x, y, no: { x: x + 10, y: by, w: bw, h: CONFIRM.btnH }, yes: { x: x + 20 + bw, y: by, w: bw, h: CONFIRM.btnH } };
  }
  function drawConfirm(F, assets, title, accent888) {
    rect(F, 0, 0, F.w, F.h, 0, 0, 0, 160, 0);
    const b = confirmBox(F.w, F.h);
    rect(F, b.x, b.y, CONFIRM.w, CONFIRM.h, 14, 0x1F2229, 0x1F2229, 255, 0);
    text(F, assets.fonts[2], 'Confirmar?', b.x, b.y + 8, CONFIRM.w, 20, 0x8B90A0, 1, 1, 255);
    text(F, assets.fonts[3], title || '', b.x + 10, b.y + 28, CONFIRM.w - 20, 24, 0xF2F3F5, 1, 1, 255);
    rect(F, b.no.x, b.no.y, b.no.w, b.no.h, 10, 0x3A3D46, 0x3A3D46, 255, 0);
    text(F, assets.fonts[2], 'Cancelar', b.no.x, b.no.y, b.no.w, b.no.h, 0xF2F3F5, 1, 1, 255);
    rect(F, b.yes.x, b.yes.y, b.yes.w, b.yes.h, 10, accent888, accent888, 255, 0);
    text(F, assets.fonts[2], 'Confirmar', b.yes.x, b.yes.y, b.yes.w, b.yes.h, 0xFFFFFF, 1, 1, 255);
  }
  // escurece a área tocada
  function drawPressed(F, hit) { rect(F, hit.x, hit.y, hit.w, hit.h, hit.r | 0, 0, 0, 90, 0); }
  function dim(F, a) { if (a > 0) rect(F, 0, 0, F.w, F.h, 0, 0, 0, a, 0); }

  return { Frame, drawList, moveBox, drawToast, drawConfirm, confirmBox, drawPressed, dim, rect, text, textW, ellipsize, fill, truthy, vstr, hex888, to565, r8, g8, b8 };
});
