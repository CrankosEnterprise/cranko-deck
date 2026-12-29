// Cranko Deck - rasterizador. Cada função corresponde à de mesmo nome em shared/esp/raster.js.
// Mudou lá? Mude aqui (e rode tools/test-raster-native para conferir os pixels).
#include "raster.h"
#include <string.h>

static inline int imin(int a, int b) { return a < b ? a : b; }
static inline int imax(int a, int b) { return a > b ? a : b; }
static inline int iabs(int a) { return a < 0 ? -a : a; }

void Frame::clip(int x0, int y0, int x1, int y1) { cx0 = imax(0, x0); cy0 = imax(0, y0); cx1 = imin(w, x1); cy1 = imin(h, y1); }

static inline int mix(int s, int d, int a) { return (s * a + d * (255 - a) + 127) / 255; }

void Frame::put(int x, int y, uint32_t c, int a) {
  if (x < cx0 || y < cy0 || x >= cx1 || y >= cy1 || a <= 0) return;
  const int k = y * w + x;
  if (a >= 255) { px[k] = rz::to565(c); return; }
  const uint16_t d = px[k];
  const int r = mix((c >> 16) & 255, rz::r8(d), a), g = mix((c >> 8) & 255, rz::g8(d), a), b = mix(c & 255, rz::b8(d), a);
  px[k] = (uint16_t)(((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3));
}
void Frame::clear(uint32_t c) { const uint16_t v = rz::to565(c); for (int i = 0; i < w * h; i++) px[i] = v; }

namespace rz {

uint16_t to565(uint32_t c) { return (uint16_t)((((c >> 19) & 31) << 11) | (((c >> 10) & 63) << 5) | ((c >> 3) & 31)); }

// cobertura de um retângulo arredondado no pixel (0-256), amostragem 4x4
static int rrCov(int px, int py, int x, int y, int w, int h, int r) {
  if (px < x || py < y || px >= x + w || py >= y + h) return 0;
  if (r <= 0) return 256;
  int cx, cy;
  if (px < x + r) cx = x + r; else if (px >= x + w - r) cx = x + w - r; else return 256;
  if (py < y + r) cy = y + r; else if (py >= y + h - r) cy = y + h - r; else return 256;
  const int R2 = (r * 8) * (r * 8); int n = 0;
  for (int sy = 0; sy < 4; sy++) {
    const int dy = py * 8 + 1 + 2 * sy - cy * 8;
    for (int sx = 0; sx < 4; sx++) { const int dx = px * 8 + 1 + 2 * sx - cx * 8; if (dx * dx + dy * dy <= R2) n++; }
  }
  return n * 16;
}
static int clampR(int r, int w, int h) { const int m = imin(w, h) >> 1; return r < 0 ? 0 : (r > m ? m : r); }

static const uint8_t BAYER[16] = { 0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5 };
static inline uint32_t dither(uint32_t c, int x, int y) {
  const int d = BAYER[((y & 3) << 2) | (x & 3)]; const int rb = d >> 1, g = d >> 2;
  const int r = imin(255, (int)((c >> 16) & 255) + rb), gg = imin(255, (int)((c >> 8) & 255) + g), b = imin(255, (int)(c & 255) + rb);
  return ((uint32_t)r << 16) | ((uint32_t)gg << 8) | (uint32_t)b;
}

void rect(Frame& F, int x, int y, int w, int h, int r, uint32_t c1, uint32_t c2, int a, int ring) {
  if (w <= 0 || h <= 0) return;
  x += F.ox; y += F.oy; r = clampR(r, w, h);
  const int x0 = imax(x, F.cx0), y0 = imax(y, F.cy0), x1 = imin(x + w, F.cx1), y1 = imin(y + h, F.cy1);
  if (x0 >= x1 || y0 >= y1) return;
  const bool grad = c2 != c1; const int ir = ring > 0 ? clampR(r - ring, w - 2 * ring, h - 2 * ring) : 0;
  for (int py = y0; py < y1; py++) {
    uint32_t c = c1;
    if (grad) {
      const int t = h > 1 ? ((py - y) * 256) / (h - 1) : 0;
      const int rr = ((((c1 >> 16) & 255) * (256 - t) + ((c2 >> 16) & 255) * t) >> 8);
      const int gg = ((((c1 >> 8) & 255) * (256 - t) + ((c2 >> 8) & 255) * t) >> 8);
      const int bb = (((c1 & 255) * (256 - t) + (c2 & 255) * t) >> 8);
      c = ((uint32_t)rr << 16) | ((uint32_t)gg << 8) | (uint32_t)bb;
    }
    for (int px = x0; px < x1; px++) {
      int cov = rrCov(px, py, x, y, w, h, r);
      if (ring > 0 && cov > 0) { cov -= rrCov(px, py, x + ring, y + ring, w - 2 * ring, h - 2 * ring, ir); if (cov < 0) cov = 0; }
      if (cov <= 0) continue;
      // o pontilhado usa a posição na tela (não na faixa), como o quadro inteiro do simulador
      F.put(px, py, grad ? dither(c, px, py + F.baseY) : c, (cov * a) >> 8);
    }
  }
}

// ---------- texto ----------
std::u32string utf8(const std::string& s) {
  std::u32string o; o.reserve(s.size());
  for (size_t i = 0; i < s.size();) {
    const uint8_t c = (uint8_t)s[i];
    if (c < 0x80) { o.push_back(c); i++; }
    else if ((c >> 5) == 6 && i + 1 < s.size()) { o.push_back(((c & 31) << 6) | (s[i + 1] & 63)); i += 2; }
    else if ((c >> 4) == 14 && i + 2 < s.size()) { o.push_back(((c & 15) << 12) | ((s[i + 1] & 63) << 6) | (s[i + 2] & 63)); i += 3; }
    else if ((c >> 3) == 30 && i + 3 < s.size()) { o.push_back(((c & 7) << 18) | ((s[i + 1] & 63) << 12) | ((s[i + 2] & 63) << 6) | (s[i + 3] & 63)); i += 4; }
    else { o.push_back(0xFFFD); i++; }
  }
  return o;
}
int textW(const Font& font, const std::u32string& s) { int w = 0; Glyph g; for (char32_t c : s) if (font.glyph(c, g)) w += g.adv; return w; }
static std::u32string ellipsize(const Font& font, const std::u32string& s, int w) {
  if (textW(font, s) <= w) return s;
  const std::u32string dots(1, (char32_t)0x2026); const int dw = textW(font, dots); std::u32string cps = s;
  int tw = textW(font, s); Glyph g;   // desconta letra por letra: medir tudo de novo a cada corte é lento num texto longo
  while (!cps.empty() && tw + dw > w) { if (font.glyph(cps.back(), g)) tw -= g.adv; cps.pop_back(); }
  while (!cps.empty() && cps.back() == ' ') cps.pop_back();
  return cps + dots;
}
static std::vector<std::u32string> wrapPara(const Font& font, const std::u32string& s, int w, int maxLines) {
  std::vector<std::u32string> lines;
  if (maxLines <= 1) { lines.push_back(ellipsize(font, s, w)); return lines; }
  std::vector<std::u32string> words; { std::u32string cur; for (char32_t c : s) { if (c == ' ') { words.push_back(cur); cur.clear(); } else cur.push_back(c); } words.push_back(cur); }
  std::u32string cur;
  for (size_t i = 0; i < words.size(); i++) {
    const std::u32string tryS = !cur.empty() ? cur + U" " + words[i] : words[i];
    if (textW(font, tryS) <= w || cur.empty()) { cur = tryS; continue; }
    lines.push_back(cur); cur = words[i];
    if ((int)lines.size() == maxLines - 1) { cur.clear(); for (size_t k = i; k < words.size(); k++) { if (k > i) cur.push_back(' '); cur += words[k]; } break; }
  }
  if (!cur.empty()) lines.push_back(cur);
  for (auto& ln : lines) ln = ellipsize(font, ln, w);
  return lines;
}
// várias linhas: cada \n começa um parágrafo; se faltar espaço, a última linha termina em "…"
static std::vector<std::u32string> wrap(const Font& font, const std::u32string& s, int w, int maxLines) {
  if (maxLines <= 1 || s.find(U'\n') == std::u32string::npos) return wrapPara(font, s, w, maxLines);
  std::vector<std::u32string> lines; size_t at = 0;
  for (;;) {
    if ((int)lines.size() >= maxLines) { lines.back() = ellipsize(font, lines.back() + (char32_t)0x2026, w); break; }
    const size_t nl = s.find(U'\n', at);
    auto part = wrapPara(font, s.substr(at, nl == std::u32string::npos ? nl : nl - at), w, maxLines - (int)lines.size());
    if (part.empty()) lines.push_back(std::u32string()); else for (auto& p : part) lines.push_back(std::move(p));
    if (nl == std::u32string::npos) break;
    at = nl + 1;
  }
  return lines;
}
static void drawGlyph(Frame& F, const Glyph& g, int gx, int gy, uint32_t col, int a) {
  const int stride = (g.w + 1) >> 1;
  for (int yy = 0; yy < g.h; yy++) {
    const int py = gy + yy; if (py < F.cy0 || py >= F.cy1) continue;
    for (int xx = 0; xx < g.w; xx++) {
      const int px = gx + xx; if (px < F.cx0 || px >= F.cx1) continue;
      const uint8_t b = g.bits[yy * stride + (xx >> 1)];
      const int n = (xx & 1) == 0 ? (b >> 4) : (b & 15);
      if (!n) continue;
      F.put(px, py, col, (n * 17 * a + 127) / 255);
    }
  }
}
void text(Frame& F, const Font* font, const std::string& s8, int x, int y, int w, int h, uint32_t col, int al, int ml, int a, bool vt) {
  if (!font || !font->ok || s8.empty()) return;
  x += F.ox; y += F.oy;
  const std::u32string s = utf8(s8);
  const auto lines = wrap(*font, s, w, ml ? ml : 1); const int lh = font->asc + font->desc;
  int base = y + (vt ? 0 : (h - lh * (int)lines.size()) >> 1) + font->asc;
  Glyph g;
  for (const auto& ln : lines) {
    const int tw = textW(*font, ln);
    int pen = al == 1 ? x + ((w - tw) >> 1) : (al == 2 ? x + w - tw : x);
    for (char32_t ch : ln) {
      if (!font->glyph(ch, g)) continue;
      if (g.w && g.h) drawGlyph(F, g, pen + g.xoff, base + g.yoff, col, a);
      pen += g.adv;
    }
    base += lh;
  }
}

// ---------- ícones e imagens ----------
static void icon(Frame& F, const Icon* ic, int x, int y) {
  if (!ic) return;
  x += F.ox; y += F.oy;
  const uint8_t* d = ic->data;
  for (int yy = 0; yy < ic->h; yy++) {
    const int py = y + yy; if (py < F.cy0 || py >= F.cy1) continue;
    for (int xx = 0; xx < ic->w; xx++) {
      const int k = (yy * ic->w + xx) * 3; const int a = d[k + 2]; if (!a) continue;
      const uint16_t p = (uint16_t)(d[k] | (d[k + 1] << 8));
      F.put(x + xx, py, ((uint32_t)r8(p) << 16) | ((uint32_t)g8(p) << 8) | (uint32_t)b8(p), a);
    }
  }
}
static void image(Frame& F, const Image* im, int x, int y, int w, int h, int r) {
  if (!im) return;
  x += F.ox; y += F.oy; r = clampR(r, w, h);
  const int ww = imin(w, im->w), hh = imin(h, im->h);
  for (int yy = 0; yy < hh; yy++) {
    const int py = y + yy; if (py < F.cy0 || py >= F.cy1) continue;
    for (int xx = 0; xx < ww; xx++) {
      const int px = x + xx; if (px < F.cx0 || px >= F.cx1) continue;
      const uint16_t p = im->px[yy * im->w + xx];
      const int cov = r ? rrCov(px, py, x, y, ww, hh, r) : 256; if (!cov) continue;
      F.put(px, py, ((uint32_t)r8(p) << 16) | ((uint32_t)g8(p) << 8) | (uint32_t)b8(p), (cov * 255) >> 8);
    }
  }
}
static void spark(Frame& F, const Val* v, int x, int y, int w, int h, uint32_t col, int fa) {
  if (!v || v->t != 3 || v->a.size() < 2 || w < 2 || h < 2) return;
  const int n = (int)v->a.size();
  auto pt = [&](int i, int& px, int& py) {
    int val = v->a[i]; if (val < 0) val = 0; if (val > 1000) val = 1000;
    px = x + (i * (w - 1)) / (n - 1); py = y + h - 1 - (val * (h - 1)) / 1000;
  };
  int prevY = -1;
  for (int i = 0; i < n - 1; i++) {
    int xa, ya, xb, yb; pt(i, xa, ya); pt(i + 1, xb, yb);
    for (int cx = xa; cx < xb || (i == n - 2 && cx == xb); cx++) {
      const int yy = xb == xa ? ya : ya + ((yb - ya) * (cx - xa)) / (xb - xa);
      if (fa > 0) for (int py = yy + 1; py < y + h; py++) F.put(cx + F.ox, py + F.oy, col, fa);
      const int lo = prevY < 0 ? yy : imin(prevY, yy), hi = prevY < 0 ? yy : imax(prevY, yy);
      for (int py = lo; py <= hi + 1; py++) F.put(cx + F.ox, py + F.oy, col, 255);
      prevY = yy;
    }
  }
}

// ---------- ponteiro (relógio analógico) ----------
static const int16_t SIN[91] = { 0, 286, 572, 857, 1143, 1428, 1713, 1997, 2280, 2563, 2845, 3126, 3406, 3686, 3964, 4240, 4516, 4790, 5063, 5334, 5604, 5872, 6138, 6402, 6664, 6924, 7182, 7438, 7692, 7943, 8192, 8438, 8682, 8923, 9162, 9397, 9630, 9860, 10087, 10311, 10531, 10749, 10963, 11174, 11381, 11585, 11786, 11982, 12176, 12365, 12551, 12733, 12911, 13085, 13255, 13421, 13583, 13741, 13894, 14044, 14189, 14330, 14466, 14598, 14726, 14849, 14968, 15082, 15191, 15296, 15396, 15491, 15582, 15668, 15749, 15826, 15897, 15964, 16026, 16083, 16135, 16182, 16225, 16262, 16294, 16322, 16344, 16362, 16374, 16382, 16384 };
static int isin(int d) { d = ((d % 360) + 360) % 360; if (d <= 90) return SIN[d]; if (d <= 180) return SIN[180 - d]; if (d <= 270) return -SIN[d - 180]; return -SIN[360 - d]; }
static void hand(Frame& F, int x, int y, int deg, int l0, int l1, int w, uint32_t col, int a) {
  if (w <= 0) return;
  x += F.ox; y += F.oy;
  const int s = isin(deg), c = isin(deg + 90);
  const int X0 = x * 8 + 4 + (s * l0 * 8) / 16384, Y0 = y * 8 + 4 - (c * l0 * 8) / 16384;
  const int X1 = x * 8 + 4 + (s * l1 * 8) / 16384, Y1 = y * 8 + 4 - (c * l1 * 8) / 16384;
  const int R = w * 4; const int64_t R2 = (int64_t)R * R; const int dx = X1 - X0, dy = Y1 - Y0; const int64_t L2 = (int64_t)dx * dx + (int64_t)dy * dy;
  const int px0 = imax(F.cx0, (imin(X0, X1) - R) >> 3), px1 = imin(F.cx1 - 1, (imax(X0, X1) + R) >> 3);
  const int py0 = imax(F.cy0, (imin(Y0, Y1) - R) >> 3), py1 = imin(F.cy1 - 1, (imax(Y0, Y1) + R) >> 3);
  for (int py = py0; py <= py1; py++) {
    for (int px = px0; px <= px1; px++) {
      int n = 0;
      for (int sy = 0; sy < 4; sy++) {
        const int Sy = py * 8 + 1 + 2 * sy;
        for (int sx = 0; sx < 4; sx++) {
          const int Sx = px * 8 + 1 + 2 * sx; const int ex = Sx - X0, ey = Sy - Y0; const int64_t u = (int64_t)ex * dx + (int64_t)ey * dy;
          if (u <= 0) { if ((int64_t)ex * ex + (int64_t)ey * ey <= R2) n++; }
          else if (u >= L2) { const int fx = Sx - X1, fy = Sy - Y1; if ((int64_t)fx * fx + (int64_t)fy * fy <= R2) n++; }
          else { const int64_t cr = (int64_t)ex * dy - (int64_t)ey * dx; if (cr * cr <= R2 * L2) n++; }
        }
      }
      if (n) F.put(px, py, col, (n * 16 * a) >> 8);
    }
  }
}

// ---------- lista de desenho ----------
// a faixa atual cobre y em [-oy, -oy + h): itens totalmente fora dela são pulados (texto ganha folga)
static bool outside(const Frame& F, const Item& it, int dy) {
  const int top = -F.oy, bot = top + F.h; int y0 = it.y + dy, y1 = it.y + dy + it.h;
  if (it.k == 'i') return false;               // altura do ícone só é conhecida no pacote
  if (it.k == 'h') { const int e = imax(iabs(it.extra().l0), iabs(it.extra().l1)) + it.w + 2; y0 = it.y + dy - e; y1 = it.y + dy + e; return y1 <= top || y0 >= bot; }
  if (it.k == 't') { y0 -= 64; y1 += 64; } else { y0 -= 2; y1 += 2; }
  return y1 <= top || y0 >= bot;
}

static void drawItem(Frame& F, const Item& base, const ValView& vals, const Assets& A) {
  const Item* itp = &base; Item tmp; const ItemExtra& ex = base.extra();
  if (base.hasAlt && truthy(vals.get(ex.sk))) {
    tmp = base; const ItemAlt& al = ex.alt;
    if (al.mask & ALT_C) tmp.c = al.c;
    if (al.mask & ALT_C2) tmp.c2 = al.c2;
    if (al.mask & ALT_BC) tmp.bc = al.bc;
    if (al.mask & ALT_ID) tmp.id = al.id;
    if (al.mask & ALT_V) tmp.v = al.v;
    itp = &tmp;
  }
  const Item& it = *itp;
  const int ox = F.ox, oy = F.oy;
  const int dx = ex.dxk.empty() ? 0 : toInt(vals.get(ex.dxk)), dy = ex.dyk.empty() ? 0 : toInt(vals.get(ex.dyk));
  if (outside(F, it, dy)) return;
  F.ox += dx; F.oy += dy;
  const int a = it.a;
  switch (it.k) {
    case 'r': {
      const uint32_t c1 = col(it.c), c2 = it.c2 >= 0 ? col(it.c2) : c1;
      if (it.o) { const uint32_t b = col(it.bc >= 0 ? it.bc : it.c); rect(F, it.x, it.y, it.w, it.h, it.r, b, b, a, imax(1, it.bw)); }
      else {
        rect(F, it.x, it.y, it.w, it.h, it.r, c1, c2, a, 0);
        if (it.bw > 0) rect(F, it.x, it.y, it.w, it.h, it.r, col(it.bc), col(it.bc), a, it.bw);
      }
      break;
    }
    case 't': text(F, it.f < SPEC_FONTS ? &A.fonts[it.f] : nullptr, fillTpl(it.v, vals), it.x, it.y, it.w, it.h, col(it.c), it.al, it.ml, a, it.vt); break;
    case 'i': {
      int32_t id = it.id;
      if (!it.v.empty()) {
        const Val* v = vals.get(it.v);
        if (it.hasMap) { id = 0; const std::string key = vstr(v); for (auto& m : ex.map) if (m.first == key) { id = m.second; break; } }
        else id = toInt(v);
      }
      icon(F, A.icon(id), it.x, it.y);
      break;
    }
    case 'b': {
      int p = toInt(vals.get(it.v)); if (p < 0) p = 0; if (p > 1000) p = 1000;
      rect(F, it.x, it.y, it.w, it.h, it.r, col(it.bg), col(it.bg), 255, 0);
      if (it.vert) { const int fh = (it.h * p) / 1000; rect(F, it.x, it.y + it.h - fh, it.w, fh, it.r, col(it.c), col(it.c), 255, 0); }
      else { const int fw = (it.w * p) / 1000; rect(F, it.x, it.y, fw, it.h, it.r, col(it.c), col(it.c), 255, 0); }
      break;
    }
    case 'g': spark(F, vals.get(it.v), it.x, it.y, it.w, it.h, col(it.c), it.fa); break;
    case 'm': image(F, A.image(vstr(vals.get(it.v))), it.x, it.y, it.w, it.h, it.r); break;
    case 'h': hand(F, it.x, it.y, it.v.empty() ? ex.an : toInt(vals.get(it.v)), ex.l0, ex.l1, it.w, col(it.c), a); break;
    default: break;
  }
  F.ox = ox; F.oy = oy;
}

void drawList(Frame& F, const std::deque<Item>& list, const ValView& vals, const Assets& A) {
  for (const Item& it : list) {
    if (!it.ifk.empty() && !truthy(vals.get(it.ifk))) continue;
    if (it.ex && !it.ex->nifk.empty() && truthy(vals.get(it.ex->nifk))) continue;
    drawItem(F, it, vals, A);
  }
}

bool moveBox(const std::deque<Item>& list, const ValView& vals, const Assets& A, Box& out) {
  int x0 = 1000000, y0 = 1000000, x1 = -1000000, y1 = -1000000;
  auto add = [&](int x, int y, int w, int h) { x0 = imin(x0, x); y0 = imin(y0, y); x1 = imax(x1, x + w); y1 = imax(y1, y + h); };
  for (const Item& it : list) {
    if (!it.ex || it.ex->dxk.empty()) continue;
    if (!it.ifk.empty() && !truthy(vals.get(it.ifk))) continue;
    if (!it.ex->nifk.empty() && truthy(vals.get(it.ex->nifk))) continue;
    if (it.k == 'r') add(it.x, it.y, it.w, it.h);
    else if (it.k == 'h') { const int e = imax(iabs(it.ex->l0), iabs(it.ex->l1)) + (it.w >> 1) + 1; add(it.x - e, it.y - e, 2 * e + 1, 2 * e + 1); }
    else if (it.k == 't' && it.f < SPEC_FONTS && A.fonts[it.f].ok) {
      const Font& font = A.fonts[it.f]; const std::u32string s = ellipsize(font, utf8(fillTpl(it.v, vals)), it.w); const int tw = textW(font, s);
      int pen = it.al == 1 ? it.x + ((it.w - tw) >> 1) : (it.al == 2 ? it.x + it.w - tw : it.x);
      const int base = it.y + (it.vt ? 0 : (it.h - font.asc - font.desc) >> 1) + font.asc; Glyph g;
      for (char32_t ch : s) { if (!font.glyph(ch, g)) continue; if (g.w && g.h) add(pen + g.xoff, base + g.yoff, g.w, g.h); pen += g.adv; }
    }
  }
  if (x1 <= x0 || y1 <= y0) return false;
  out = { x0, y0, x1 - x0, y1 - y0 }; return true;
}

// ---------- sobreposições da própria placa (tamanho da tela, não da faixa) ----------
void drawToast(Frame& F, const Assets& A, const std::string& msg, bool err) {
  const Font& font = A.fonts[1]; if (!font.ok || msg.empty()) return;
  const std::u32string s = ellipsize(font, utf8(msg), SPEC_W - 40); const int tw = textW(font, s);
  std::string s8; for (char32_t c : s) {   // volta para UTF-8
    if (c < 0x80) s8 += (char)c; else if (c < 0x800) { s8 += (char)(0xC0 | (c >> 6)); s8 += (char)(0x80 | (c & 63)); }
    else { s8 += (char)(0xE0 | (c >> 12)); s8 += (char)(0x80 | ((c >> 6) & 63)); s8 += (char)(0x80 | (c & 63)); }
  }
  const int w = tw + 20, h = 22, x = (SPEC_W - w) >> 1, y = SPEC_H - 30;
  const uint32_t bg = err ? 0x5A1212 : 0x000000;
  rect(F, x, y, w, h, 11, bg, bg, 215, 0);
  text(F, &font, s8, x, y, w, h, 0xFFFFFF, 1, 1, 255);
}
static const int CW = 236, CH = 112, CBH = 34;
ConfirmBox confirmBox(int W, int H) {
  ConfirmBox b; b.x = (W - CW) >> 1; b.y = (H - CH) >> 1; const int bw = (CW - 30) >> 1, by = b.y + CH - CBH - 10;
  b.no = { b.x + 10, by, bw, CBH }; b.yes = { b.x + 20 + bw, by, bw, CBH };
  return b;
}
void drawConfirm(Frame& F, const Assets& A, const std::string& title, uint32_t accent) {
  rect(F, 0, 0, SPEC_W, SPEC_H, 0, 0, 0, 160, 0);
  const ConfirmBox b = confirmBox(SPEC_W, SPEC_H);
  rect(F, b.x, b.y, CW, CH, 14, 0x1F2229, 0x1F2229, 255, 0);
  text(F, &A.fonts[2], "Confirmar?", b.x, b.y + 8, CW, 20, 0x8B90A0, 1, 1, 255);
  text(F, &A.fonts[3], title, b.x + 10, b.y + 28, CW - 20, 24, 0xF2F3F5, 1, 1, 255);
  rect(F, b.no.x, b.no.y, b.no.w, b.no.h, 10, 0x3A3D46, 0x3A3D46, 255, 0);
  text(F, &A.fonts[2], "Cancelar", b.no.x, b.no.y, b.no.w, b.no.h, 0xF2F3F5, 1, 1, 255);
  rect(F, b.yes.x, b.yes.y, b.yes.w, b.yes.h, 10, accent, accent, 255, 0);
  text(F, &A.fonts[2], "Confirmar", b.yes.x, b.yes.y, b.yes.w, b.yes.h, 0xFFFFFF, 1, 1, 255);
}
void drawPressed(Frame& F, const Hit& h) { rect(F, h.x, h.y, h.w, h.h, h.r, 0, 0, 90, 0); }
void dim(Frame& F, int a) { if (a > 0) rect(F, 0, 0, SPEC_W, SPEC_H, 0, 0, 0, a, 0); }

}  // namespace rz
