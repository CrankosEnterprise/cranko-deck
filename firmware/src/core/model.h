// Cranko Deck - modelo de dados da tela (portável: compila na placa e no PC para o teste de pixels).
// Espelha shared/esp/raster.js (itens da lista de desenho) e shared/esp/layout.js (áreas de toque).
#pragma once
#include <stdint.h>
#include <deque>
#include <memory>
#include <string>
#include <vector>
#include <unordered_map>
#include <ArduinoJson.h>

// ---------- valores ao vivo ({chave}) ----------
struct Val {
  uint8_t t = 0;              // 0 nada, 1 número, 2 texto, 3 lista de números
  int32_t n = 0;
  std::string s;
  std::vector<int16_t> a;
};

struct Vals {
  std::unordered_map<std::string, Val> m;
  const Val* get(const std::string& k) const { auto it = m.find(k); return it == m.end() ? nullptr : &it->second; }
  void set(const std::string& k, JsonVariantConst v);
  void setStr(const std::string& k, const std::string& s) { Val& x = m[k]; x.t = 2; x.s = s; x.a.clear(); }
  void setNum(const std::string& k, int32_t n) { Val& x = m[k]; x.t = 1; x.n = n; x.s.clear(); x.a.clear(); }
  void merge(JsonObjectConst o) { for (JsonPairConst p : o) set(p.key().c_str(), p.value()); }
};

// leitura em camadas, como Object.assign({}, pc, hora, local) no simulador: local > hora > PC
struct ValView {
  const Vals* L[3] = { nullptr, nullptr, nullptr };
  const Val* get(const std::string& k) const {
    if (k.empty()) return nullptr;
    for (int i = 0; i < 3; i++) if (L[i]) { const Val* v = L[i]->get(k); if (v) return v; }
    return nullptr;
  }
};

bool truthy(const Val* v);
int32_t toInt(const Val* v);          // como "valor | 0" no JS
std::string vstr(const Val* v);       // como vstr() do raster.js
std::string fillTpl(const std::string& tpl, const ValView& vals);

// ---------- itens da lista de desenho ----------
enum : uint8_t { ALT_C = 1, ALT_C2 = 2, ALT_BC = 4, ALT_ID = 8, ALT_V = 16 };
struct ItemAlt { uint8_t mask = 0; int32_t c = -1, c2 = -1, bc = -1; int32_t id = 0; std::string v; };

// campos que poucos itens usam: ficam à parte para o Item ser pequeno (a página Spotify tem ~150 itens e a placa, pouca memória)
struct ItemExtra {
  int16_t l0 = 0, l1 = 0, an = 0;               // ponteiro: raios inicial/final e ângulo fixo
  std::string nifk, sk, dxk, dyk;
  std::vector<std::pair<std::string, int32_t>> map;   // ícone escolhido pelo valor (ex.: clima)
  ItemAlt alt;
};

struct Item {
  char k = 0;                                   // r t i b g m(imagem) h(ponteiro)
  uint8_t f = 0, al = 0, ml = 0, fa = 0;
  bool o = false, vert = false, vt = false, hasMap = false, hasAlt = false;
  int16_t x = 0, y = 0, w = 0, h = 0, r = 0, a = 255, bw = 0;
  int32_t c = -1, c2 = -1, bg = -1, bc = -1;    // -1 = ausente
  int32_t id = 0;
  std::string v, ifk;
  std::shared_ptr<const ItemExtra> ex;          // nulo = tudo no padrão
  const ItemExtra& extra() const { static const ItemExtra none; return ex ? *ex : none; }
};

// ---------- áreas de toque ----------
struct Hit {
  char t = 0;                                   // p(press) g(page) c(cmd) s(slider)
  int16_t x = 0, y = 0, w = 0, h = 0, r = 0;
  int32_t i = -1;
  bool lg = false, vert = false;
  std::string p, n, a, v, ifk, cf, tg;          // a = JSON do argumento do comando
};

struct Page {
  std::string id;
  int idx = -1;
  std::deque<Item> items;                       // deque: vários blocos de 512 bytes em vez de um bloco contínuo de dezenas de KB
  std::deque<Hit> hits;
  void clear() { id.clear(); idx = -1; items.clear(); hits.clear(); }
};

int32_t hexColor(const char* s);               // "#RRGGBB" -> 0xRRGGBB, ou -1
bool parseItem(JsonObjectConst o, Item& it);
bool parseHit(JsonObjectConst o, Hit& h);
bool parsePage(JsonObjectConst o, Page& pg);
