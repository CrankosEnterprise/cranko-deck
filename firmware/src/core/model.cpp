// Cranko Deck - leitura do modelo (JSON enviado pelo app) e regras de valores iguais ao raster.js
#include "model.h"
#include <stdlib.h>
#include <string.h>
#include <math.h>

void Vals::set(const std::string& k, JsonVariantConst v) {
  Val& x = m[k];
  x.s.clear(); x.a.clear();
  if (v.isNull()) { x.t = 0; return; }
  if (v.is<bool>()) { x.t = 1; x.n = v.as<bool>() ? 1 : 0; return; }
  if (v.is<long long>() || v.is<double>()) { double d = v.as<double>(); x.t = 1; x.n = (int32_t)(d < 0 ? ceil(d) : floor(d)); return; }
  if (v.is<const char*>()) { x.t = 2; x.s = v.as<const char*>(); return; }
  if (v.is<JsonArrayConst>()) {
    x.t = 3; JsonArrayConst arr = v.as<JsonArrayConst>(); x.a.reserve(arr.size());
    for (JsonVariantConst e : arr) { double d = e.as<double>(); x.a.push_back((int16_t)(int32_t)d); }
    return;
  }
  x.t = 0;
}

bool truthy(const Val* v) {
  if (!v) return false;
  switch (v->t) {
    case 1: return v->n != 0;
    case 2: return !v->s.empty() && v->s != "0";
    case 3: return !v->a.empty();
    default: return false;
  }
}

// ToNumber do JS (texto só com número) e depois |0
int32_t toInt(const Val* v) {
  if (!v) return 0;
  if (v->t == 1) return v->n;
  if (v->t == 2) {
    const char* s = v->s.c_str(); while (*s == ' ' || *s == '\t' || *s == '\n') s++;
    if (!*s) return 0;
    char* end = nullptr; double d = strtod(s, &end);
    while (end && (*end == ' ' || *end == '\t' || *end == '\n')) end++;
    if (!end || *end) return 0;
    if (!isfinite(d)) return 0;
    return (int32_t)(long long)d;
  }
  if (v->t == 3 && v->a.size() == 1) return v->a[0];
  return 0;
}

std::string vstr(const Val* v) {
  if (!v) return std::string();
  if (v->t == 1) { char b[16]; snprintf(b, sizeof b, "%ld", (long)v->n); return b; }
  if (v->t == 2) return v->s;
  if (v->t == 3) { std::string o; char b[8]; for (size_t i = 0; i < v->a.size(); i++) { if (i) o += ','; snprintf(b, sizeof b, "%d", v->a[i]); o += b; } return o; }
  return std::string();
}

std::string fillTpl(const std::string& tpl, const ValView& vals) {
  if (tpl.find('{') == std::string::npos) return tpl;
  std::string out; size_t i = 0;
  while (i < tpl.size()) {
    char c = tpl[i];
    if (c == '{') {
      size_t j = tpl.find('}', i + 1);
      if (j != std::string::npos && j > i) { out += vstr(vals.get(tpl.substr(i + 1, j - i - 1))); i = j + 1; continue; }
    }
    out += c; i++;
  }
  return out;
}

int32_t hexColor(const char* s) {
  if (!s || strlen(s) != 7 || s[0] != '#') return -1;
  for (int i = 1; i < 7; i++) { char c = s[i]; if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'))) return -1; }
  return (int32_t)strtol(s + 1, nullptr, 16);
}

static std::string str(JsonVariantConst v) { const char* s = v.as<const char*>(); return s ? std::string(s) : std::string(); }
static int32_t num(JsonVariantConst v, int32_t def = 0) { if (v.isNull()) return def; if (v.is<bool>()) return v.as<bool>() ? 1 : 0; return (int32_t)v.as<double>(); }

bool parseItem(JsonObjectConst o, Item& it) {
  const char* k = o["k"] | "";
  if (!strcmp(k, "r")) it.k = 'r'; else if (!strcmp(k, "t")) it.k = 't'; else if (!strcmp(k, "i")) it.k = 'i';
  else if (!strcmp(k, "b")) it.k = 'b'; else if (!strcmp(k, "g")) it.k = 'g'; else if (!strcmp(k, "img")) it.k = 'm';
  else if (!strcmp(k, "h")) it.k = 'h';
  else return false;
  it.x = num(o["x"]); it.y = num(o["y"]); it.w = num(o["w"]); it.h = num(o["h"]); it.r = num(o["r"]);
  it.c = hexColor(o["c"]); it.c2 = hexColor(o["c2"]); it.bg = hexColor(o["bg"]); it.bc = hexColor(o["bc"]);
  it.a = o["a"].isNull() ? 255 : num(o["a"]);
  it.f = num(o["f"]); it.al = num(o["al"]); it.ml = num(o["ml"]); it.fa = num(o["fa"]); it.bw = num(o["bw"]);
  it.o = num(o["o"]) != 0; it.vert = num(o["vert"]) != 0; it.vt = num(o["vt"]) != 0;
  it.id = num(o["id"]);
  if (o["v"].is<const char*>()) it.v = str(o["v"]);
  else if (!o["v"].isNull()) { char b[16]; snprintf(b, sizeof b, "%ld", (long)num(o["v"])); it.v = b; }   // texto numérico fixo
  it.ifk = str(o["if"]);
  JsonObjectConst mp = o["map"], al = o["alt"];
  bool need = !mp.isNull() || !al.isNull();
  for (const char* key : { "l0", "l1", "an", "nif", "s", "dx", "dy" }) if (!o[key].isNull()) need = true;
  if (!need) return true;
  auto ex = std::make_shared<ItemExtra>();
  ex->l0 = num(o["l0"]); ex->l1 = num(o["l1"]); ex->an = num(o["an"]);
  ex->nifk = str(o["nif"]); ex->sk = str(o["s"]); ex->dxk = str(o["dx"]); ex->dyk = str(o["dy"]);
  if (!mp.isNull()) { it.hasMap = true; ex->map.reserve(mp.size()); for (JsonPairConst p : mp) ex->map.emplace_back(p.key().c_str(), num(p.value())); }
  if (!al.isNull()) {
    it.hasAlt = true;
    if (!al["c"].isNull()) { ex->alt.mask |= ALT_C; ex->alt.c = hexColor(al["c"]); }
    if (!al["c2"].isNull()) { ex->alt.mask |= ALT_C2; ex->alt.c2 = hexColor(al["c2"]); }
    if (!al["bc"].isNull()) { ex->alt.mask |= ALT_BC; ex->alt.bc = hexColor(al["bc"]); }
    if (!al["id"].isNull()) { ex->alt.mask |= ALT_ID; ex->alt.id = num(al["id"]); }
    if (!al["v"].isNull()) { ex->alt.mask |= ALT_V; ex->alt.v = str(al["v"]); }
  }
  it.ex = std::move(ex);
  return true;
}

bool parseHit(JsonObjectConst o, Hit& h) {
  const char* t = o["t"] | "";
  if (!strcmp(t, "press")) h.t = 'p'; else if (!strcmp(t, "page")) h.t = 'g'; else if (!strcmp(t, "cmd")) h.t = 'c'; else if (!strcmp(t, "sl")) h.t = 's';
  else return false;
  h.x = num(o["x"]); h.y = num(o["y"]); h.w = num(o["w"]); h.h = num(o["h"]); h.r = num(o["r"]);
  h.i = num(o["i"], -1); h.lg = num(o["lg"]) != 0; h.vert = num(o["vert"]) != 0;
  h.p = str(o["p"]); h.n = str(o["n"]); h.v = str(o["v"]); h.ifk = str(o["if"]); h.cf = str(o["cf"]); h.tg = str(o["tg"]);
  if (!o["a"].isNull()) { h.a.clear(); serializeJson(o["a"], h.a); }
  return true;
}

bool parsePage(JsonObjectConst o, Page& pg) {
  pg.clear();
  pg.id = str(o["id"]); pg.idx = num(o["i"], -1);
  JsonArrayConst items = o["items"]; JsonArrayConst hits = o["hits"];
  for (JsonObjectConst x : items) { Item it; if (parseItem(x, it)) pg.items.push_back(std::move(it)); }
  for (JsonObjectConst x : hits) { Hit h; if (parseHit(x, h)) pg.hits.push_back(std::move(h)); }
  return true;
}
