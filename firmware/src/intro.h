// Cranko Deck - abertura: vídeo curto em quadros JPEG 320x240 guardado em /intro.bin no LittleFS
// (formato em shared/esp/intro.js). Toca sem travar o loop: a conexão com o PC continua respondendo.
#pragma once
#include <Arduino.h>
#include <LittleFS.h>
#include <vector>
#include "hw.h"

class Intro {
 public:
  bool begin();                                  // lê o cabeçalho do arquivo salvo
  bool has() const { return n > 0; }
  uint32_t hash() const { return n ? h : 0; }

  // recebimento pelo PC (quadros INTRO_BEGIN / INTRO_DATA / INTRO_END); tamanho 0 apaga a abertura
  bool recvBegin(uint32_t size, String& err);
  bool recvData(uint32_t off, const uint8_t* p, uint32_t len);
  bool recvEnd(uint32_t hash, String& err);
  void recvAbort();
  uint32_t recvGot() const { return got; }
  uint32_t recvTotal() const { return want; }

  // reprodução: tick() desenha o quadro da vez e devolve false quando termina
  bool start(uint32_t now);
  bool playing() const { return on; }
  bool tick(LGFX& lcd, uint32_t now);
  void stop();
  uint32_t lastPlay = 0;                         // quando começou a última vez (0 = nunca)

 private:
  uint16_t n = 0; uint8_t fps = 12; uint32_t h = 0;
  // recebendo
  File rx; uint32_t want = 0, got = 0;
  // tocando
  bool on = false; File f; std::vector<uint32_t> offs; uint8_t* buf = nullptr; uint32_t cap = 0, t0 = 0; int shown = -1;
};
