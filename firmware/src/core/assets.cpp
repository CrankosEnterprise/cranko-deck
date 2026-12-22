// Cranko Deck - leitura do pacote 'CDPK' (ver shared/esp/pack.js)
#include "assets.h"
#include <string.h>
#include <stdlib.h>

static inline uint16_t u16(const uint8_t* p) { return (uint16_t)(p[0] | (p[1] << 8)); }
static inline uint32_t u32(const uint8_t* p) { return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24); }

uint32_t fnv1a(const uint8_t* p, uint32_t len, uint32_t h) {
  for (uint32_t i = 0; i < len; i++) { h ^= p[i]; h *= 0x01000193u; }
  return h;
}

bool Font::find(uint32_t cp, Glyph& g) const {
  if (!ok || cp > 0xFFFF) return false;
  int lo = 0, hi = (int)n - 1;
  while (lo <= hi) {
    int mid = (lo + hi) >> 1; const uint8_t* e = tbl + mid * 12; uint16_t c = u16(e);
    if (c == cp) { g.w = e[2]; g.h = e[3]; g.xoff = (int8_t)e[4]; g.yoff = (int8_t)e[5]; g.adv = e[6]; g.bits = bits + u32(e + 8); return true; }
    if (c < cp) lo = mid + 1; else hi = mid - 1;
  }
  return false;
}

bool Assets::load(const uint8_t* p, uint32_t len) {
  ok = false; icons.clear(); for (auto& f : fonts) f = Font();
  if (!p || len < 16 || memcmp(p, "CDPK", 4) != 0) return false;
  const uint16_t n = u16(p + 6); const uint32_t total = u32(p + 8);
  if (total > len || 16 + (uint32_t)n * 12 > total) return false;
  hash = u32(p + 12); size = total;
  int32_t maxId = 0;
  for (uint16_t i = 0; i < n; i++) { const uint8_t* e = p + 16 + i * 12; if (e[0] == 2 && u16(e + 2) > maxId) maxId = u16(e + 2); }
  icons.assign(maxId + 1, Icon());
  for (uint16_t i = 0; i < n; i++) {
    const uint8_t* e = p + 16 + i * 12; const uint8_t type = e[0]; const uint16_t id = u16(e + 2);
    const uint32_t off = u32(e + 4), sz = u32(e + 8);
    if (off + sz > total) continue;
    const uint8_t* b = p + off;
    if (type == 1 && id < SPEC_FONTS && sz >= 8) {
      Font& f = fonts[id]; f.size = b[0]; f.asc = b[1]; f.desc = b[2]; f.n = u16(b + 4);
      f.tbl = b + 8; f.bits = b + 8 + f.n * 12; f.ok = 8u + f.n * 12u <= sz;
    } else if (type == 2 && sz >= 4) {
      Icon& ic = icons[id]; ic.w = u16(b); ic.h = u16(b + 2); ic.data = b + 4;
      if (4u + (uint32_t)ic.w * ic.h * 3u > sz) ic = Icon();
    }
  }
  ok = true;
  return true;
}

void Assets::dropImage(const std::string& k) {
  for (Slot& s : imgs) if (k.empty() || s.key == k) { free(s.buf); s = Slot(); }
  if (k.empty()) imgNext = 0;
}
// guarda uma capa: mesma chave reaproveita a vaga; chave nova usa uma vaga livre (o PC manda soltar as que não usa) ou a próxima da fila
bool Assets::putImage(const std::string& k, uint16_t w, uint16_t h, const uint8_t* p) {
  int at = -1;
  for (int i = 0; i < SPEC_IMG_SLOTS; i++) if (imgs[i].key == k) { at = i; break; }
  if (at < 0) for (int i = 0; i < SPEC_IMG_SLOTS; i++) if (!imgs[i].buf) { at = i; break; }
  if (at < 0) { at = imgNext; imgNext = (uint8_t)((imgNext + 1) % SPEC_IMG_SLOTS); }
  Slot& s = imgs[at]; const uint32_t n = (uint32_t)w * h;
  if (s.cap != n) {   // tamanho exato: reaproveitar uma vaga maior faria todas crescerem até a maior capa e faltaria memória para as páginas
    s.im = Image(); free(s.buf); s.buf = (uint16_t*)malloc(n * 2); s.cap = s.buf ? n : 0;
  }
  if (!s.buf) { s.key.clear(); s.im = Image(); return false; }
  memcpy(s.buf, p, n * 2);
  s.key = k; s.im.w = w; s.im.h = h; s.im.px = s.buf;
  return true;
}
