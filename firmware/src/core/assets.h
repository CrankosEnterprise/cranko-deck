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
  // capas recebidas do PC: poucas vagas, a mais antiga sai primeiro (o PC espelha a mesma fila para saber o que já está aqui)
  struct Slot { std::string key; Image im; uint16_t* buf = nullptr; uint32_t cap = 0; };
  Slot imgs[SPEC_IMG_SLOTS]; uint8_t imgNext = 0;
  void dropImage(const std::string& k);     // chave vazia = todas
  bool putImage(const std::string& k, uint16_t w, uint16_t h, const uint8_t* rgb565le);

  bool load(const uint8_t* p, uint32_t len);
  const Icon* icon(int32_t id) const { return (id > 0 && id < (int32_t)icons.size() && icons[id].data) ? &icons[id] : nullptr; }
  const Image* image(const std::string& k) const {
    if (k.empty()) return nullptr;
    for (const Slot& s : imgs) if (s.im.px && s.key == k) return &s.im;
    return nullptr;
  }
};

uint32_t fnv1a(const uint8_t* p, uint32_t len, uint32_t h = 0x811c9dc5u);
