// Cranko Deck - pacote de fontes e ícones (formato em shared/esp/pack.js), lido direto da memória/flash.
#pragma once
#include <stdint.h>
#include <string>
#include <vector>
#include "spec.h"

struct Glyph { uint8_t w = 0, h = 0; int8_t xoff = 0, yoff = 0; uint8_t adv = 0; const uint8_t* bits = nullptr; };

struct Font {
  bool ok = false; uint8_t size = 0, asc = 0, desc = 0; uint16_t n = 0;
  const uint8_t* tbl = nullptr; const uint8_t* bits = nullptr;
  bool find(uint32_t cp, Glyph& g) const;     // busca binária (glifos ordenados por código)
  bool glyph(uint32_t cp, Glyph& g) const { return find(cp, g) || find(63, g); }   // senão, '?'
};

struct Icon { uint16_t w = 0, h = 0; const uint8_t* data = nullptr; };     // RGB565 LE + alfa (3 bytes por pixel)
struct Image { uint16_t w = 0, h = 0; const uint16_t* px = nullptr; };   // RGB565

struct Assets {
  Font fonts[SPEC_FONTS];
  std::vector<Icon> icons;            // índice = id
  uint32_t hash = 0, size = 0;
  bool ok = false;
  // capa do "Tocando agora" (uma por vez)
  std::string imgKey; Image img;

  bool load(const uint8_t* p, uint32_t len);
  const Icon* icon(int32_t id) const { return (id > 0 && id < (int32_t)icons.size() && icons[id].data) ? &icons[id] : nullptr; }
  const Image* image(const std::string& k) const { return (!k.empty() && k == imgKey && img.px) ? &img : nullptr; }
};

uint32_t fnv1a(const uint8_t* p, uint32_t len, uint32_t h = 0x811c9dc5u);
