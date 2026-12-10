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

class LGFX : public lgfx::LGFX_Device {
#ifdef CYD_ST7789
  lgfx::Panel_ST7789 _panel;
#else
  lgfx::Panel_ILI9341 _panel;
#endif
  lgfx::Bus_SPI _bus;
  lgfx::Light_PWM _light;
  lgfx::Touch_XPT2046 _touch;

 public:
  LGFX() {
    { auto c = _bus.config();
      c.spi_host = HSPI_HOST; c.spi_mode = 0; c.freq_write = 40000000; c.freq_read = 16000000;
      c.spi_3wire = false; c.use_lock = true; c.dma_channel = SPI_DMA_CH_AUTO;
      c.pin_sclk = 14; c.pin_mosi = 13; c.pin_miso = 12; c.pin_dc = 2;
      _bus.config(c); _panel.setBus(&_bus); }
    { auto c = _panel.config();
      c.pin_cs = 15; c.pin_rst = -1; c.pin_busy = -1;
      c.panel_width = 240; c.panel_height = 320; c.offset_x = 0; c.offset_y = 0; c.offset_rotation = 0;
      c.readable = true; c.rgb_order = false; c.dlen_16bit = false; c.bus_shared = false;
#ifdef CYD_ST7789
      c.invert = true;
#else
      c.invert = false;
#endif
      _panel.config(c); }
    { auto c = _light.config(); c.pin_bl = pin::BL; c.invert = false; c.freq = 12000; c.pwm_channel = 7; _light.config(c); _panel.setLight(&_light); }
    { auto c = _touch.config();
      c.x_min = 300; c.x_max = 3900; c.y_min = 200; c.y_max = 3700;   // trocados pela calibração salva
      c.pin_int = 36; c.bus_shared = false; c.offset_rotation = 0;
      c.spi_host = VSPI_HOST; c.freq = 1000000;                       // o toque tem um SPI só dele na CYD
      c.pin_sclk = 25; c.pin_mosi = 32; c.pin_miso = 39; c.pin_cs = 33;
      _touch.config(c); _panel.setTouch(&_touch); }
    setPanel(&_panel);
  }
};
