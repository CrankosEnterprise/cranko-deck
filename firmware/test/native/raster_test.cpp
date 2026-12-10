// Teste de paridade: o rasterizador C++ da placa precisa gerar os MESMOS pixels do simulador (raster.js).
// Compilado no PC (MSVC/g++) por tools/test-raster-native.js, que compara com o resultado do JS.
// Uso: raster_test <pasta>   (lê pack.bin, pages.json e vals.json; grava c_<n>.565 em faixas de 16 linhas)
#include <stdio.h>
#include <stdlib.h>
#include <vector>
#include <string>
#include "../../src/core/raster.h"

static std::vector<uint8_t> readAll(const std::string& p) {
  std::vector<uint8_t> b; FILE* f = fopen(p.c_str(), "rb"); if (!f) return b;
  fseek(f, 0, SEEK_END); long n = ftell(f); fseek(f, 0, SEEK_SET); b.resize(n); if (n) fread(b.data(), 1, n, f); fclose(f); return b;
}

int main(int argc, char** argv) {
  if (argc < 2) { fprintf(stderr, "uso: raster_test <pasta>\n"); return 2; }
  const std::string dir = argv[1];
  std::vector<uint8_t> pack = readAll(dir + "/pack.bin");
  Assets A; if (!A.load(pack.data(), (uint32_t)pack.size())) { fprintf(stderr, "pacote inválido\n"); return 1; }
  std::vector<uint8_t> pj = readAll(dir + "/pages.json"), vj = readAll(dir + "/vals.json");
  JsonDocument pd, vd;
  if (deserializeJson(pd, (const char*)pj.data(), pj.size())) { fprintf(stderr, "pages.json inválido\n"); return 1; }
  if (deserializeJson(vd, (const char*)vj.data(), vj.size())) { fprintf(stderr, "vals.json inválido\n"); return 1; }
  Vals vals; vals.merge(vd.as<JsonObjectConst>());
  ValView vv; vv.L[0] = &vals;
  const int SH = 16;
  std::vector<uint16_t> strip(SPEC_W * SH), full(SPEC_W * SPEC_H);
  int n = 0;
  for (JsonObjectConst po : pd.as<JsonArrayConst>()) {
    Page pg; parsePage(po, pg);
    for (int y0 = 0; y0 < SPEC_H; y0 += SH) {
      Frame F(SPEC_W, SH, strip.data()); F.ox = 0; F.oy = -y0; F.baseY = y0; F.clear(0);
      rz::drawList(F, pg.items, vv, A);
      for (int k = 0; k < SPEC_W * SH; k++) full[y0 * SPEC_W + k] = strip[k];
    }
    char name[64]; snprintf(name, sizeof name, "/c_%d.565", n++);
    FILE* f = fopen((dir + name).c_str(), "wb"); fwrite(full.data(), 2, full.size(), f); fclose(f);
  }
  printf("%d páginas\n", n);
  return 0;
}
