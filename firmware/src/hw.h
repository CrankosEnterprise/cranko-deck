// Cranko Deck - hardware da CYD 2.8" (ESP32-2432S028R): tela ILI9341 (ou ST7789), toque XPT2046,
// luz de fundo, LED RGB, sensor de luz (LDR) e alto-falante.
#pragma once
#define LGFX_USE_V1
#include <LovyanGFX.hpp>

namespace pin {
constexpr int BL = 21;                          // luz de fundo (PWM)
constexpr int LED_R = 4, LED_G = 16, LED_B = 17; // LED RGB (acende em nível baixo)
constexpr int LDR = 34;                          // sensor de luz (mais escuro = valor maior)
constexpr int SPK = 26;                          // alto-falante (via amplificador da placa)
}

// Existem duas CYD 2.8" com o mesmo nome: a de 1 USB costuma ter ILI9341 e a de 2 USBs, ST7789. Com o driver
// errado a imagem sai bagunçada, então a placa pergunta o ID ao controlador (comando 0x04) antes de iniciar a tela.
// Primeiro byte 0x85 = ST7789 e 0x00 = ILI9341 (como na LovyanGFX); 81 81 B3 = ST7789 lido numa CYD com USB-C + micro USB.
inline uint32_t readPanelId() {
  constexpr int SCLK = 14, MOSI = 13, MISO = 12, DC = 2, CS = 15;
  pinMode(CS, OUTPUT); digitalWrite(CS, HIGH);
  pinMode(SCLK, OUTPUT); digitalWrite(SCLK, LOW);
  pinMode(MOSI, OUTPUT); pinMode(DC, OUTPUT); pinMode(MISO, INPUT);
  auto clock = [&]() { delayMicroseconds(1); digitalWrite(SCLK, HIGH); const int b = digitalRead(MISO); delayMicroseconds(1); digitalWrite(SCLK, LOW); return b; };
  digitalWrite(DC, LOW); digitalWrite(CS, LOW);
  for (int i = 7; i >= 0; i--) { digitalWrite(MOSI, (0x04 >> i) & 1); clock(); }
  digitalWrite(DC, HIGH);
  clock();                                        // 1 bit de espera antes da resposta
  uint32_t id = 0;
  for (int byte = 0; byte < 4; byte++) { uint8_t v = 0; for (int i = 0; i < 8; i++) v = (v << 1) | clock(); id |= (uint32_t)v << (byte * 8); }
  digitalWrite(CS, HIGH);
  return id;
}

class LGFX : public lgfx::LGFX_Device {
  lgfx::Panel_ST7789 _st;
  lgfx::Panel_ILI9341 _ili;
  lgfx::Bus_SPI _bus;
  lgfx::Light_PWM _light;
  lgfx::Touch_XPT2046 _touch;

 public:
  uint32_t panelId = 0;
  bool st7789 = false;

  // chamar antes de init()
  // ajustes salvos na placa: panel 0 = detectar, 1 = ILI9341, 2 = ST7789; inv/rgb corrigem cores negativas ou vermelho/azul trocados
  void detectPanel(int panel = 0, bool inv = false, bool rgb = false) {
    panelId = readPanelId();
    st7789 = (panelId & 0xFF) == 0x85 || (panelId & 0xFFFFFF) == 0xB38181;
#ifdef CYD_ST7789
    st7789 = true;                                // força o ST7789 se a leitura do ID falhar
#endif
    if (panel) st7789 = panel == 2;
    { auto c = _bus.config();
      c.spi_host = HSPI_HOST; c.spi_mode = 0; c.freq_write = 40000000; c.freq_read = 16000000;
      c.spi_3wire = false; c.use_lock = true; c.dma_channel = SPI_DMA_CH_AUTO;
      c.pin_sclk = 14; c.pin_mosi = 13; c.pin_miso = 12; c.pin_dc = 2;
      _bus.config(c); }
    { auto c = _light.config(); c.pin_bl = pin::BL; c.invert = false; c.freq = 12000; c.pwm_channel = 7; _light.config(c); }
    { auto c = _touch.config();
      c.x_min = 300; c.x_max = 3900; c.y_min = 3700; c.y_max = 200;   // trocados pela calibração salva
      c.pin_int = -1; c.bus_shared = false; c.offset_rotation = st7789 ? 2 : 0;
      c.spi_host = -1; c.freq = 1000000;                              // pinos só do toque, SPI por software (como na LovyanGFX)
      c.pin_sclk = 25; c.pin_mosi = 32; c.pin_miso = 39; c.pin_cs = 33;
      _touch.config(c); }
    if (st7789) use(_st, 0, inv, rgb); else use(_ili, 2, inv, rgb);
  }

 private:
  template <class P> void use(P& p, int rot, bool inv, bool rgb) {
    p.setBus(&_bus);
    auto c = p.config();
    c.pin_cs = 15; c.pin_rst = -1; c.pin_busy = -1;
    c.panel_width = 240; c.panel_height = 320; c.offset_x = 0; c.offset_y = 0; c.offset_rotation = rot;
    c.readable = true; c.invert = inv; c.rgb_order = rgb; c.dlen_16bit = false; c.bus_shared = false;
    p.config(c);
    p.setLight(&_light); p.setTouch(&_touch);
    setPanel(&p);
  }
};
