// Cranko Deck - rasterizador RGB565. Porta exata de shared/esp/raster.js (mesma matemática inteira).
// A placa desenha em faixas: o quadro tem a largura da tela e poucas linhas, e oy = -y da faixa.
#pragma once
#include <stdint.h>
#include <string>
#include "model.h"
#include "assets.h"

struct Frame {
  int w, h; uint16_t* px;
  int cx0 = 0, cy0 = 0, cx1 = 0, cy1 = 0;   // recorte
  int ox = 0, oy = 0;                       // deslocamento (transições e faixas)
  int baseY = 0;                            // y da faixa na tela (para pular itens fora dela)
  Frame(int w_, int h_, uint16_t* buf) : w(w_), h(h_), px(buf) { noclip(); }
  void clip(int x0, int y0, int x1, int y1);
  void noclip() { cx0 = 0; cy0 = 0; cx1 = w; cy1 = h; }
  void put(int x, int y, uint32_t c888, int a);
  void clear(uint32_t c888);
};

namespace rz {
uint16_t to565(uint32_t c);
inline int r8(uint16_t p) { int r = (p >> 11) & 31; return (r << 3) | (r >> 2); }
inline int g8(uint16_t p) { int g = (p >> 5) & 63; return (g << 2) | (g >> 4); }
inline int b8(uint16_t p) { int b = p & 31; return (b << 3) | (b >> 2); }
inline uint32_t col(int32_t c) { return c < 0 ? 0u : (uint32_t)c; }

void rect(Frame& F, int x, int y, int w, int h, int r, uint32_t c1, uint32_t c2, int a, int ring);
void text(Frame& F, const Font* font, const std::string& s, int x, int y, int w, int h, uint32_t col, int al, int ml, int a, bool vt = false);
int textW(const Font& font, const std::u32string& s);
void drawList(Frame& F, const std::deque<Item>& list, const ValView& vals, const Assets& A);

struct Box { int x, y, w, h; };
bool moveBox(const std::deque<Item>& list, const ValView& vals, const Assets& A, Box& out);   // caixa dos itens que andam (com dx), sem o deslocamento
struct ConfirmBox { int x, y; Box no, yes; };
ConfirmBox confirmBox(int W, int H);
void drawToast(Frame& F, const Assets& A, const std::string& msg, bool err);
void drawConfirm(Frame& F, const Assets& A, const std::string& title, uint32_t accent);
void drawPressed(Frame& F, const Hit& h);
void dim(Frame& F, int a);
std::u32string utf8(const std::string& s);
}
