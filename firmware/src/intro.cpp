// Cranko Deck - abertura (ver intro.h)
#include "intro.h"
#include "core/assets.h"

static const char* PATH = "/intro.bin";
static const char* TMP = "/intro.tmp";
static const uint16_t MAX_FRAMES = 1000;

static uint32_t u32(const uint8_t* p) { return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24); }

// confere cabeçalho, tabela e hash; preenche n, fps e hash
static bool check(File& f, uint16_t& n, uint8_t& fps, uint32_t& hash, bool full) {
  uint8_t head[16]; f.seek(0);
  if (f.read(head, 16) != 16 || memcmp(head, "CDIN", 4)) return false;
  const uint16_t ver = head[4] | (head[5] << 8); n = head[6] | (head[7] << 8); fps = head[8]; hash = u32(head + 12);
  if (ver != 1 || !n || n > MAX_FRAMES || !fps || 16u + (n + 1u) * 4u > f.size()) return false;
  uint8_t last[4]; f.seek(16 + n * 4); if (f.read(last, 4) != 4 || u32(last) != f.size()) return false;
  if (!full) return true;
  uint32_t x = 0x811c9dc5u; static uint8_t b[1024]; f.seek(16);
  for (;;) { const int r = f.read(b, sizeof b); if (r <= 0) break; x = fnv1a(b, r, x); }
  return x == hash;
}

bool Intro::begin() {
  n = 0; h = 0;
  File x = LittleFS.open(PATH, "r"); if (!x) return false;
  uint16_t nn; uint8_t ff; uint32_t hh;
  const bool ok = check(x, nn, ff, hh, false); x.close();
  if (!ok) { LittleFS.remove(PATH); return false; }
  n = nn; fps = ff; h = hh; return true;
}

// ---------- recebimento ----------
bool Intro::recvBegin(uint32_t size, String& err) {
  stop(); recvAbort();
  LittleFS.remove(PATH); LittleFS.remove(TMP); n = 0; h = 0;
  if (!size) return true;                        // só apagar
  const size_t freeB = LittleFS.totalBytes() - LittleFS.usedBytes();
  if (size + 48 * 1024 > freeB) { err = "sem espaço na placa (" + String(freeB / 1024) + " KB livres)"; return false; }
  rx = LittleFS.open(TMP, "w"); if (!rx) { err = "não consegui criar o arquivo"; return false; }
  want = size; got = 0; return true;
}
bool Intro::recvData(uint32_t off, const uint8_t* p, uint32_t len) {
  if (!rx) return false;
  if (off + len <= got) return true;              // repetido (o PC reenviou depois de perder a confirmação)
  if (off != got || got + len > want) return false;
  if (rx.write(p, len) != len) return false;
  got += len; return true;
}
bool Intro::recvEnd(uint32_t hash, String& err) {
  if (!rx) { err = "nada recebido"; return false; }
  rx.close();
  if (got != want) { err = "abertura incompleta"; LittleFS.remove(TMP); return false; }
  File x = LittleFS.open(TMP, "r"); uint16_t nn = 0; uint8_t ff = 0; uint32_t hh = 0;
  const bool ok = x && check(x, nn, ff, hh, true) && (!hash || hh == hash); if (x) x.close();
  if (!ok) { err = "conferência da abertura falhou"; LittleFS.remove(TMP); return false; }
  if (!LittleFS.rename(TMP, PATH)) { err = "não consegui salvar"; LittleFS.remove(TMP); return false; }
  return begin();
}
void Intro::recvAbort() { if (rx) { rx.close(); LittleFS.remove(TMP); } want = got = 0; }

// ---------- reprodução ----------
bool Intro::start(uint32_t now) {
  stop(); if (!n) return false;
  f = LittleFS.open(PATH, "r"); if (!f) return false;
  offs.resize(n + 1); f.seek(16);
  if (f.read((uint8_t*)offs.data(), (n + 1) * 4) != (int)((n + 1) * 4)) { stop(); return false; }   // a ESP32 é little-endian como o arquivo
  on = true; t0 = now; shown = -1; lastPlay = now ? now : 1;
  return true;
}
bool Intro::tick(LGFX& lcd, uint32_t now) {
  if (!on) return false;
  // quadro pela hora: se a decodificação atrasar, pula quadros em vez de esticar o vídeo
  const int i = (int)((uint64_t)(now - t0) * fps / 1000);
  if (i >= n) { stop(); return false; }
  if (i == shown) return true;
  const uint32_t len = offs[i + 1] - offs[i];
  if (len > cap) { free(buf); cap = (len + 1023) & ~1023u; buf = (uint8_t*)malloc(cap); if (!buf) { cap = 0; stop(); return false; } }
  f.seek(offs[i]);
  if (f.read(buf, len) != (int)len) { stop(); return false; }
  lcd.drawJpg(buf, len, 0, 0);
  shown = i; return true;
}
void Intro::stop() {
  on = false; if (f) f.close();
  offs.clear(); offs.shrink_to_fit(); free(buf); buf = nullptr; cap = 0;
}
