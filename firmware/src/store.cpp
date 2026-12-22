// Cranko Deck - LittleFS + partição "assets"
#include "store.h"
#include <LittleFS.h>
#include <ArduinoJson.h>

static String pagePath(const char* dir, int idx) { return String(dir) + "/" + String(idx) + ".json"; }

static void clearDir(const char* dir) {
  File d = LittleFS.open(dir); if (!d || !d.isDirectory()) { LittleFS.mkdir(dir); return; }
  std::vector<String> names;
  for (File f = d.openNextFile(); f; f = d.openNextFile()) names.push_back(String(dir) + "/" + String(f.name()).substring(String(f.name()).lastIndexOf('/') + 1));
  d.close();
  for (auto& n : names) LittleFS.remove(n);
}

static bool writeFile(const String& path, const uint8_t* p, uint32_t n) {
  File f = LittleFS.open(path, "w"); if (!f) return false;
  const size_t w = f.write(p, n); f.close(); return w == n;
}

bool Store::begin() {
  part = esp_partition_find_first(ESP_PARTITION_TYPE_DATA, (esp_partition_subtype_t)0x40, "assets");
  if (!LittleFS.begin(true)) return false;
  if (!LittleFS.exists("/p")) LittleFS.mkdir("/p");
  return part != nullptr;
}

// ---------- configuração ----------
bool Store::cfgBegin(const uint8_t* json, uint32_t len) { clearDir("/n"); return writeFile("/n/h.json", json, len); }
bool Store::cfgPage(int idx, const uint8_t* json, uint32_t len) { return idx >= 0 && idx <= 101 && writeFile(pagePath("/n", idx), json, len); }
bool Store::cfgEnd() {
  if (!LittleFS.exists("/n/h.json")) return false;
  clearDir("/p");
  File d = LittleFS.open("/n"); std::vector<String> names;
  for (File f = d.openNextFile(); f; f = d.openNextFile()) { String n = String(f.name()); names.push_back(n.substring(n.lastIndexOf('/') + 1)); }
  d.close();
  for (auto& n : names) if (n != "h.json") LittleFS.rename("/n/" + n, "/p/" + n);
  LittleFS.remove("/cfg.json");
  return LittleFS.rename("/n/h.json", "/cfg.json");
}
bool Store::loadCfg(BoardCfg& out) {
  File f = LittleFS.open("/cfg.json", "r"); if (!f) return false;
  JsonDocument d; const bool ok = !deserializeJson(d, f); f.close();
  return ok && out.parse(d.as<JsonObjectConst>());
}
template <class Fn> static bool readArray(File& f, const char* key, JsonDocument& d, Fn each) {
  if (!f.find(key)) return false;
  if (f.peek() == ']') { f.read(); return true; }
  for (;;) {
    if (deserializeJson(d, f)) return false;
    each(d.as<JsonObjectConst>());
    const int c = f.read(); if (c == ']') return true; if (c != ',') return false;
  }
}
bool Store::loadPage(int idx, Page& out) {
  File f = LittleFS.open(pagePath("/p", idx), "r"); if (!f) return false;
  // um item por vez, direto do arquivo {"i":..,"id":"..","items":[..],"hits":[..]}: o JSON inteiro da página Spotify não cabe com folga na memória
  out.clear(); out.idx = idx; f.setTimeout(20);
  bool ok = f.find("\"id\":");
  JsonDocument d;
  if (ok) { ok = !deserializeJson(d, f); if (ok) out.id = d.as<const char*>() ? d.as<const char*>() : ""; }
  ok = ok && readArray(f, "\"items\":[", d, [&](JsonObjectConst o) { Item it; if (parseItem(o, it)) out.items.push_back(std::move(it)); });
  ok = ok && readArray(f, "\"hits\":[", d, [&](JsonObjectConst o) { Hit h; if (parseHit(o, h)) out.hits.push_back(std::move(h)); });
  f.close();
  return ok;
}

// ---------- pacote ----------
bool Store::packBegin(uint32_t size, String& err) {
  if (!part) { err = "sem partição assets (regrave o firmware)"; return false; }
  if (size < 16 || size > part->size) { err = "pacote grande demais"; return false; }
  packSize = size; packGot = 0;
  const uint32_t sz = (size + 4095) & ~4095u;
  if (esp_partition_erase_range(part, 0, sz) != ESP_OK) { err = "não consegui apagar a flash"; return false; }
  return true;
}
bool Store::packData(uint32_t off, const uint8_t* p, uint32_t n) {
  if (!part || off + n > packSize) return false;
  if (esp_partition_write(part, off, p, n) != ESP_OK) return false;
  if (off + n > packGot) packGot = off + n;
  return true;
}
bool Store::packEnd(uint32_t hash, String& err) {
  if (packGot != packSize) { err = "pacote incompleto"; return false; }
  // confere o FNV-1a de tudo após o cabeçalho, lendo da flash em blocos
  uint8_t head[16]; esp_partition_read(part, 0, head, 16);
  if (memcmp(head, "CDPK", 4)) { err = "pacote inválido"; return false; }
  const uint32_t stored = (uint32_t)head[12] | ((uint32_t)head[13] << 8) | ((uint32_t)head[14] << 16) | ((uint32_t)head[15] << 24);
  uint32_t h = 0x811c9dc5u; static uint8_t buf[1024];
  for (uint32_t off = 16; off < packSize; off += sizeof buf) {
    const uint32_t n = min((uint32_t)sizeof buf, packSize - off); esp_partition_read(part, off, buf, n); h = fnv1a(buf, n, h);
  }
  if (h != stored || (hash && h != hash)) { err = "conferência do pacote falhou"; return false; }
  return true;
}
bool Store::mapPack(Assets& A) {
  unmapPack(A);
  if (!part) return false;
  if (esp_partition_mmap(part, 0, part->size, CD_MMAP_DATA, &mp, &mh) != ESP_OK) { mp = nullptr; return false; }
  return A.load((const uint8_t*)mp, part->size);
}
void Store::unmapPack(Assets& A) {
  A.ok = false; A.icons.clear(); for (auto& f : A.fonts) f = Font();
  if (mp) { cd_munmap(mh); mp = nullptr; }
}
