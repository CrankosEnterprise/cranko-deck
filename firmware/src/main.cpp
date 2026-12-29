// Cranko Deck - firmware da CYD 2.8". A tela é desenhada pelo mesmo rasterizador do simulador do app
// (core/raster.cpp = shared/esp/raster.js), então a placa mostra exatamente os pixels do simulador.
#include <Arduino.h>
#include <Preferences.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiUdp.h>
#include <ArduinoJson.h>
#include <esp_random.h>
#include <esp_system.h>
#include <new>
#include <mbedtls/md.h>
#include <sys/time.h>
#include <esp_sntp.h>
#include "spec.h"
#include "hw.h"
#include "link.h"
#include "store.h"
#include "intro.h"
#include "core/device.h"
#include "core/timevals.h"

static LGFX lcd;
static Link link_;
static Store store;
static Intro intro("/intro.bin", "/intro.tmp");   // abertura
static Intro susp("/susp.bin", "/susp.tmp");      // vídeo de descanso
static Intro* rxVid = nullptr;                      // qual dos dois está recebendo
static Assets assets;
static Device dev;
static Preferences prefs;

static const int STRIP = 20;
static uint16_t* stripA = nullptr;   // faixa da tela
static uint16_t* stripB = nullptr;   // segunda faixa (transição esmaecer)

static int32_t tzMin = -180;         // fuso do PC (minutos); salvo para o modo sem PC
static volatile bool ntpOk = false;  // a hora chegou pela internet (desde que o Wi-Fi ligou)
static uint32_t trialAt = 0;         // teste da rede pedido pelo app em andamento (0 = não)
static String lanKey;
static uint32_t lastPing = 0, lastWx = 0, clickOff = 0, lastLvl = 0;
static int curBright = -1; static float ldrAvg = -1;
static bool receiving = false;       // recebendo pacote/config: mostra progresso em vez das páginas
static String recvWhat;

// ---------- utilidades ----------
static void sendJson(uint8_t type, JsonDocument& d) { String s; serializeJson(d, s); link_.sendJson(type, s); }
static void ack(uint8_t t, bool ok, const char* err = nullptr) {
  JsonDocument d; d["t"] = t; d["ok"] = ok; if (!ok && err) d["e"] = err; sendJson(FR_ACK, d);
}
static void logPc(const String& s) { link_.sendJson(FR_LOG, s); }

static bool localTime(struct tm& out) {
  time_t now = time(nullptr); if (now < 1600000000) return false;
  now += (time_t)tzMin * 60; gmtime_r(&now, &out); return true;
}

// ---------- tela de sistema (antes de existir pacote/config, ou recebendo) ----------
static void systemScreen(const char* title, const String& line1, const String& line2, int pct) {
  lcd.startWrite();
  lcd.fillScreen(TFT_BLACK);
  lcd.setTextDatum(textdatum_t::middle_center);
  lcd.setTextColor(0x2D7F, TFT_BLACK); lcd.setFont(&fonts::FreeSansBold12pt7b); lcd.drawString("Cranko Deck", SPEC_W / 2, 70);
  lcd.setTextColor(TFT_WHITE, TFT_BLACK); lcd.setFont(&fonts::FreeSans9pt7b); lcd.drawString(title, SPEC_W / 2, 112);
  lcd.setTextColor(0x8C51, TFT_BLACK); lcd.setFont(&fonts::Font2);
  lcd.drawString(line1, SPEC_W / 2, 144); lcd.drawString(line2, SPEC_W / 2, 166);
  if (pct >= 0) { lcd.drawRoundRect(40, 190, SPEC_W - 80, 10, 5, 0x4208); lcd.fillRoundRect(40, 190, (SPEC_W - 80) * pct / 100, 10, 5, 0x2D7F); }
  lcd.endWrite();
}

// ---------- extras da placa ----------
// LED por PWM nos canais 8 a 10 (grupo de timers separado do alto-falante, canal 2, e da luz de fundo, canal 7)
constexpr int LED_CH = 8, LED_BITS = 12, LED_MAX = (1 << LED_BITS) - 1;
static void ledBegin() {
  const int pins[3] = { pin::LED_R, pin::LED_G, pin::LED_B };
  for (int i = 0; i < 3; i++) { ledcSetup(LED_CH + i, 5000, LED_BITS); ledcAttachPin(pins[i], LED_CH + i); ledcWrite(LED_CH + i, LED_MAX); }   // nível alto = apagado; escrever só depois do attach, que relê o duty do hardware (ainda 0 = aceso)
}
static void led(uint8_t r, uint8_t g, uint8_t b) {
  if (!dev.cfg.led) r = g = b = 0;
  const int lv = constrain(dev.cfg.ledLevel, 1, 100), on = max(1, LED_MAX * lv * lv / 10000);   // curva ao quadrado: o olho percebe melhor os níveis baixos
  const int want[3] = { r ? on : 0, g ? on : 0, b ? on : 0 }; static int cur[3] = { -1, -1, -1 };   // -1: a primeira chamada escreve as três cores
  for (int i = 0; i < 3; i++) if (want[i] != cur[i]) { cur[i] = want[i]; ledcWrite(LED_CH + i, LED_MAX - want[i]); }
}
static void clickNow() {
  const int duty = map(constrain(dev.cfg.volume, 0, 100), 0, 100, 0, 128); if (!duty) return;
  ledcWriteTone(2, 2400); ledcWrite(2, duty); clickOff = millis() + 12;
}
static void brightnessTick(uint32_t now) {
  if (now - lastLvl < 250) return; lastLvl = now;
  struct tm t; if (localTime(t)) dev.setClock(t.tm_hour * 60 + t.tm_min, t.tm_wday);
  int lv = dev.level(susp.playing());   // o vídeo de descanso toca com o brilho normal; depois vale o do descanso
  if (dev.cfg.ldr && lv > 0) {
    const int raw = analogRead(pin::LDR);                            // 0 = muita luz ... ~1500+ = escuro (ajuste quando a placa chegar)
    ldrAvg = ldrAvg < 0 ? raw : ldrAvg * 0.9f + raw * 0.1f;
    const float amb = 1.0f - constrain(ldrAvg / 1500.0f, 0.0f, 1.0f); // 1 = claro
    lv = (int)(lv * (0.25f + 0.75f * amb));
  }
  const int b = lv <= 0 ? 0 : max(4, lv * 255 / 100);
  if (b != curBright) { curBright = b; lcd.setBrightness(b); }
}

// ---------- alertas do PC: "alert.led" (cor 0xRRGGBB, pisca) e "alert.beep" (muda a cada alerta novo = 3 bipes) ----------
static int32_t lastBeep = -1; static uint8_t beepLeft = 0; static uint32_t beepAt = 0;
static void alertTick(uint32_t now, bool pc) {
  const Val* bv = dev.vals.get("alert.beep"); const int32_t bc = bv ? toInt(bv) : 0;
  if (bv) {
    if (lastBeep < 0) lastBeep = bc;                           // o primeiro valor só marca (não apita ao conectar)
    else if (bc != lastBeep) { lastBeep = bc; if (bc > 0) { beepLeft = 3; beepAt = now; dev.wake(now); } }
  }
  if (beepLeft && (int32_t)(now - beepAt) >= 0) {
    const int duty = map(max(25, constrain(dev.cfg.volume, 0, 100)), 0, 100, 0, 128);
    ledcWriteTone(2, 1800); ledcWrite(2, duty); clickOff = now + 120; beepAt = now + 260; beepLeft--;
  }
  const Val* lv = dev.vals.get("alert.led"); const int32_t c = pc && lv ? toInt(lv) : 0;
  if (c > 0) {
    const bool on = (now / 400) % 2 == 0; uint8_t r = ((c >> 16) & 255) >= 128, g = ((c >> 8) & 255) >= 128, b = (c & 255) >= 128;
    if (!r && !g && !b) r = 1;
    led(on && r, on && g, on && b);
  } else led(!pc, pc && link_.active == Via::Usb, pc && link_.active == Via::Wifi);   // vermelho sem PC, verde no cabo, azul no Wi-Fi
}

// ---------- ligar o PC pela rede (Wake-on-LAN): 6 x FF + 16 x o MAC, em broadcast UDP ----------
static void wakePc() {
  const uint32_t now = millis();
  if (!dev.cfg.hasMac) { dev.showToast("Falta o PC: abra o app > Placa > Sem o PC", true, now); return; }
  if (WiFi.status() != WL_CONNECTED) { dev.showToast("Sem Wi-Fi: n\xC3\xA3o consigo ligar o PC", true, now); return; }
  uint8_t pkt[102]; memset(pkt, 0xFF, 6);
  for (int i = 0; i < 16; i++) memcpy(pkt + 6 + i * 6, dev.cfg.mac, 6);
  WiFiUDP udp; const IPAddress targets[2] = { WiFi.broadcastIP(), IPAddress(255, 255, 255, 255) };
  for (int rep = 0; rep < 3; rep++)
    for (const IPAddress& ip : targets) for (uint16_t port : { (uint16_t)9, (uint16_t)7 }) { udp.beginPacket(ip, port); udp.write(pkt, sizeof pkt); udp.endPacket(); }
  dev.showToast("Sinal enviado: ligando o PC", false, now);
}

// ---------- interface com a lógica da tela ----------
class App : public Host {
 public:
  bool loadPage(int idx, Page& out) override {
    try { return store.loadPage(idx, out); }
    catch (const std::bad_alloc&) { out = Page(); logPc("sem memoria para a pagina " + String(idx) + " (livre " + String(heap_caps_get_free_size(MALLOC_CAP_8BIT)) + ", maior bloco " + String(heap_caps_get_largest_free_block(MALLOC_CAP_8BIT)) + ")"); return false; }   // sem isto a placa reiniciava
  }
  void press(const std::string& page, int i, bool lg) override {
    JsonDocument d; d["page"] = page.c_str(); d["i"] = i; d["long"] = lg; sendJson(FR_PRESS, d);
  }
  void cmd(const std::string& n, const std::string& a) override {
    if (n == "pc:wake") { wakePc(); return; }   // botão da tela sem PC: a própria placa resolve
    JsonDocument d; d["n"] = n.c_str(); if (!a.empty()) d["a"] = serialized(a.c_str()); sendJson(FR_CMD, d);
  }
  void gesture(const char* g, const std::string& page) override { JsonDocument d; d["g"] = g; d["page"] = page.c_str(); sendJson(FR_GESTURE, d); }
  void pageView(const std::string& id) override { JsonDocument d; d["id"] = id.c_str(); sendJson(FR_PAGEVIEW, d); }
  void click() override { clickNow(); }
  int rnd(int lo, int hi) override { return lo + (int)(esp_random() % (uint32_t)(hi - lo + 1)); }
};
static App app;

static void reloadConfig() {
  BoardCfg c; if (!store.loadCfg(c)) c = BoardCfg();
  lcd.setRotation(c.rotate ? 3 : 1);
  dev.setConfig(c);
}

// ---------- prova da chave no Wi-Fi (HMAC-SHA256): a chave nunca trafega, só a prova sobre um número de uso único ----------
static String wifiNonce;             // desafio da placa para o PC (vale para uma única resposta)
static String hmacHex(const String& key, const String& msg) {
  uint8_t out[32];
  mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), (const uint8_t*)key.c_str(), key.length(), (const uint8_t*)msg.c_str(), msg.length(), out);
  char hex[65]; for (int i = 0; i < 32; i++) snprintf(hex + i * 2, 3, "%02x", out[i]);
  return String(hex);
}
static bool sameText(const char* a, const String& b) {   // sem sair no primeiro caractere diferente
  const size_t n = strlen(a); if (n != b.length()) return false;
  uint8_t x = 0; for (size_t i = 0; i < n; i++) x |= (uint8_t)a[i] ^ (uint8_t)b[i];
  return x == 0;
}

// ---------- calibração do toque ("cal2": a tela detectada mudou a orientação, a calibração antiga não vale) ----------
static void calibrate() {
  uint16_t cal[8];
  lcd.fillScreen(TFT_BLACK); lcd.setTextDatum(textdatum_t::middle_center); lcd.setTextColor(TFT_WHITE); lcd.setFont(&fonts::Font2);
  lcd.drawString("Toque nas pontas das setas", SPEC_W / 2, SPEC_H / 2);
  lcd.calibrateTouch(cal, TFT_WHITE, TFT_BLACK, 20); prefs.putBytes("cal2", cal, sizeof cal); dev.dirty = true;
}
// Primeira vez: oferece a calibração por alguns segundos, já respondendo ao PC. calibrateTouch espera os toques para sempre,
// então só começa se alguém tocar; sem toque, segue com os valores padrão (dá para calibrar depois pelo app).
static void offerCalibration() {
  systemScreen("Toque na tela para calibrar", "ou espere para continuar", "", -1);
  const uint32_t t0 = millis(); lgfx::touch_point_t tp;
  while (millis() - t0 < 10000 && !receiving) {
    link_.loop();
    if (lcd.getTouchRaw(&tp) > 0) { while (lcd.getTouchRaw(&tp) > 0) delay(5); calibrate(); return; }
    delay(5);
  }
}

// ---------- quadros do PC ----------
static void hello(Via via, const char* pcNonce) {
  JsonDocument d;
  d["fw"] = SPEC_FW_VERSION; d["pack"] = assets.ok ? assets.hash : 0; d["cfg"] = dev.cfg.loaded ? dev.cfg.hash : 0;
  d["intro"] = intro.hash(); d["susp"] = susp.hash();
  d["w"] = SPEC_W; d["h"] = SPEC_H; d["heap"] = heap_caps_get_free_size(MALLOC_CAP_8BIT); d["blk"] = heap_caps_get_largest_free_block(MALLOC_CAP_8BIT); d["min"] = heap_caps_get_minimum_free_size(MALLOC_CAP_8BIT);   // 8BIT: ESP.getFreeHeap() soma ~40 KB que não servem para dados
  d["page"] = dev.currentId();
  d["nv"] = dev.vals.m.size(); d["rst"] = (int)esp_reset_reason(); d["up"] = millis() / 1000; d["mac"] = WiFi.macAddress();
  if (WiFi.status() == WL_CONNECTED) { d["ip"] = WiFi.localIP().toString(); d["rssi"] = WiFi.RSSI(); }
  if (via == Via::Wifi) {
    char n[33]; for (int i = 0; i < 4; i++) snprintf(n + i * 8, 9, "%08x", (unsigned)esp_random());
    wifiNonce = n; d["n"] = wifiNonce;
    if (lanKey.length() && strlen(pcNonce) >= 16) d["a"] = hmacHex(lanKey, String("board:") + pcNonce);
  }
  String s; serializeJson(d, s); link_.sendTo(via, FR_HELLO, (const uint8_t*)s.c_str(), s.length());
}

static void onFrame(Via via, uint8_t t, const uint8_t* p, uint32_t n) {
  const uint32_t now = millis();
  auto json = [&](JsonDocument& d) { return !deserializeJson(d, (const char*)p, n); };
  switch (t) {
    case FR_HELLO: {
      JsonDocument d; json(d); hello(via, d["n"] | "");
      if (via == Via::Usb) dev.setLink("USB");
      break;
    }
    case FR_AUTH: {
      if (via != Via::Wifi) break;
      JsonDocument d; const bool ok = json(d) && lanKey.length() && wifiNonce.length() && sameText(d["a"] | "", hmacHex(lanKey, "pc:" + wifiNonce));
      wifiNonce = "";
      if (ok) { link_.authWifi(); dev.setLink("Wi-Fi"); }
      break;
    }
    case FR_PONG: break;
    case FR_BAUD: { JsonDocument d; if (via == Via::Usb && json(d)) link_.setBaud(d["baud"] | 0u); break; }
    case FR_PING: link_.send(FR_PONG, nullptr, 0); break;
    case FR_TIME: {
      JsonDocument d; if (!json(d)) break;
      struct timeval tv = { (time_t)(d["epoch"] | 0LL), 0 }; settimeofday(&tv, nullptr);
      const int32_t tz = d["tz"] | -180; if (tz != tzMin) { tzMin = tz; prefs.putInt("tz", tz); }
      break;
    }
    case FR_VALS: {
      bool ok = false;   // sem memória: avisa o PC, que manda de novo (antes o valor sumia da tela para sempre)
      try { JsonDocument d; ok = json(d); if (ok) dev.vals.merge(d.as<JsonObjectConst>()); } catch (const std::bad_alloc&) { ok = false; }
      dev.valsChanged(); if (!ok) ack(t, false, "memoria"); break;
    }
    case FR_COVER: {   // capa: [u8 tamanho da chave][chave][u16 w][u16 h][RGB565 LE] (várias vagas, ver Assets::putImage)
      if (n < 1) break; const uint8_t kl = p[0]; if (n < 1u + kl + 4u) break;
      const uint16_t w = p[1 + kl] | (p[2 + kl] << 8), h = p[3 + kl] | (p[4 + kl] << 8);
      const std::string key((const char*)p + 1, kl);
      if (!w || !h) { assets.dropImage(key); dev.dirty = true; break; }   // 0 x 0 = soltar a capa (chave vazia: todas)
      if (w > 128 || h > 128 || n < 5u + kl + (uint32_t)w * h * 2u) break;
      if (!assets.putImage(key, w, h, p + 5 + kl)) { JsonDocument d; d["t"] = t; d["ok"] = false; d["k"] = key; sendJson(FR_ACK, d); }
      dev.dirty = true;
      break;
    }
    case FR_GOTO: { JsonDocument d; if (json(d)) dev.gotoId(d["id"] | "", now); break; }
    case FR_TOAST: { JsonDocument d; if (json(d)) dev.showToast(d["text"] | "", (d["err"] | 0) != 0, now); break; }
    case FR_PACK_BEGIN: {
      JsonDocument d; if (!json(d)) { ack(t, false, "json"); break; }
      store.unmapPack(assets); receiving = true; recvWhat = "Gravando icones e fontes";
      systemScreen("Recebendo do PC", recvWhat, "", 0);
      String err; const bool ok = store.packBegin(d["size"] | 0u, err); ack(t, ok, err.c_str());
      break;
    }
    case FR_PACK_DATA: {
      if (n < 4) { ack(t, false, "curto"); break; }
      const uint32_t off = p[0] | (p[1] << 8) | (p[2] << 16) | ((uint32_t)p[3] << 24);
      const bool ok = store.packData(off, p + 4, n - 4); ack(t, ok, "falha ao gravar");
      if ((off / 4096) % 16 == 0) systemScreen("Recebendo do PC", recvWhat, String(store.packProgress() / 1024) + " de " + String(store.packTotal() / 1024) + " KB", store.packProgress() * 100 / max(1u, store.packTotal()));
      break;
    }
    case FR_PACK_END: {
      JsonDocument d; json(d); String err;
      bool ok = store.packEnd(d["hash"] | 0u, err);
      const bool mapped = store.mapPack(assets); if (ok && !mapped) { ok = false; err = "não consegui abrir o pacote"; }
      receiving = false; dev.dirty = true; ack(t, ok, err.c_str());
      break;
    }
    case FR_CFG_BEGIN: { receiving = true; recvWhat = "Recebendo paginas"; const bool ok = store.cfgBegin(p, n); ack(t, ok, "falha ao gravar"); systemScreen("Recebendo do PC", recvWhat, "", -1); break; }
    case FR_PAGE: {
      JsonDocument d; JsonDocument filter; filter["i"] = true;
      if (deserializeJson(d, (const char*)p, n, DeserializationOption::Filter(filter))) { ack(t, false, "json"); break; }
      ack(t, store.cfgPage(d["i"] | -1, p, n), "falha ao gravar"); break;
    }
    case FR_CFG_END: { const bool ok = store.cfgEnd(); receiving = false; if (ok) reloadConfig(); ack(t, ok, "falha ao trocar a configuracao"); break; }
    case FR_WIFI: {   // rede, senha e chave só pelo cabo: pelo Wi-Fi alguém poderia trocar a chave e tomar a placa
      if (via != Via::Usb) break;
      JsonDocument d; if (!json(d)) break;
      const String ssid = d["ssid"] | ""; prefs.putString("ssid", ssid);
      if (!d["pass"].isNull()) prefs.putString("pass", (const char*)(d["pass"] | ""));
      lanKey = (const char*)(d["key"] | ""); prefs.putString("key", lanKey);
      link_.setWifi(ssid, prefs.getString("pass", ""));
      if (ssid.length()) trialAt = now ? now : 1; else { trialAt = 0; ack(t, true); }   // a resposta sai em wifiTick, com o resultado do teste
      break;
    }
    case FR_INTRO_BEGIN: {   // vídeo: {k: "intro" | "susp", size, hash}; tamanho 0 apaga
      JsonDocument d; if (!json(d)) { ack(t, false, "json"); break; }
      const bool isSusp = strcmp(d["k"] | "intro", "susp") == 0; rxVid = isSusp ? &susp : &intro;
      const uint32_t size = d["size"] | 0u; String err;
      if (size) { receiving = true; recvWhat = isSusp ? "Gravando o video de descanso" : "Gravando a abertura"; systemScreen("Recebendo do PC", recvWhat, "", 0); }
      ack(t, rxVid->recvBegin(size, err), err.c_str());
      break;
    }
    case FR_INTRO_DATA: {
      if (n < 4) { ack(t, false, "curto"); break; }
      const uint32_t off = p[0] | (p[1] << 8) | (p[2] << 16) | ((uint32_t)p[3] << 24);
      if (!rxVid) { ack(t, false, "sem início"); break; }
      const bool ok = rxVid->recvData(off, p + 4, n - 4); ack(t, ok, "falha ao gravar");
      if ((off / 4096) % 16 == 0) systemScreen("Recebendo do PC", recvWhat, String(rxVid->recvGot() / 1024) + " de " + String(rxVid->recvTotal() / 1024) + " KB", rxVid->recvGot() * 100 / max(1u, rxVid->recvTotal()));
      break;
    }
    case FR_INTRO_END: {
      JsonDocument d; json(d); String err;
      const bool ok = rxVid && rxVid->recvEnd(d["hash"] | 0u, err); if (!rxVid) err = "sem início"; rxVid = nullptr;
      receiving = false; dev.dirty = true; ack(t, ok, err.c_str());
      break;
    }
    case FR_INTRO_PLAY: {   // "Tocar na placa" no app: {k}
      JsonDocument d; json(d); Intro& v = strcmp(d["k"] | "intro", "susp") == 0 ? susp : intro;
      intro.stop(); susp.stop();
      if (v.has()) { dev.wake(now); v.start(now); }
      else dev.showToast("Nenhum video gravado", true, now);
      break;
    }
    case FR_REBOOT: delay(100); ESP.restart(); break;
    case FR_CALIBRATE: {
      JsonDocument d;
      if (n && json(d) && !d["panel"].isNull()) {   // ajuste da tela pelo cabo: {panel, inv, rgb}; vale depois de reiniciar
        if (via != Via::Usb) break;
        prefs.putInt("panel", d["panel"] | 0); prefs.putBool("inv", (d["inv"] | 0) != 0); prefs.putBool("rgb", (d["rgb"] | 0) != 0);
        delay(100); ESP.restart();
      }
      if (n && (d["touch"] | 0)) {                  // diagnóstico: conta as leituras do toque por 8 s
        lgfx::touch_point_t tp; int hits = 0, x = 0, y = 0; const uint32_t t0 = millis();
        while (millis() - t0 < 8000) { if (lcd.getTouchRaw(&tp) > 0) { hits++; x = tp.x; y = tp.y; } delay(20); }
        logPc("toque: " + String(hits) + " leituras, ultima " + String(x) + "," + String(y)); break;
      }
      calibrate();
      break;
    }
    default: break;
  }
}

// ---------- Wi-Fi: ligado só quando o PC não está no cabo (a memória não dá para o rádio e as páginas cheias) ----------
static const char* wifiError() {
  if (WiFi.status() == WL_CONNECTED) return "Conectou no Wi-Fi, mas a internet n\xC3\xA3o respondeu a hora";
  switch (link_.wifiReason) {
    case 201: return "Rede n\xC3\xA3o encontrada. Confira o nome: a placa s\xC3\xB3 usa redes de 2,4 GHz";
    case 2: case 15: case 202: case 204: return "A rede recusou a senha. Confira e envie de novo";
    default: return "N\xC3\xA3o consegui conectar nessa rede";
  }
}
static void wifiTick(uint32_t now, bool pc) {
  static uint32_t lastUsb = 0; static bool wasUp = false;
  const bool usb = pc && link_.active == Via::Usb; if (usb) lastUsb = now;
  const bool want = trialAt || now - lastUsb > 4000;   // a folga evita ligar à toa quando a placa e o PC ligam juntos
  if (want && !link_.radioOn && link_.wifiWanted) { ntpOk = false; assets.dropImage(""); dev.dirty = true; link_.radio(true); }   // sem as capas sobra memória; o PC manda de novo
  if (!want && link_.radioOn) {
    link_.radio(false); sntp_stop();
    logPc("wifi desligado (PC no cabo), memoria livre " + String(heap_caps_get_free_size(MALLOC_CAP_8BIT) / 1024) + " KB");
  }
  const bool up = link_.radioOn && WiFi.status() == WL_CONNECTED;
  if (up && !wasUp) {   // a cada conexão pede a hora na mesma hora, sem esperar a próxima tentativa
    sntp_set_time_sync_notification_cb([](struct timeval*) { ntpOk = true; });
    configTime(0, 0, "pool.ntp.org", "time.google.com", "a.st1.ntp.br");
  }
  wasUp = up;
  if (trialAt && ((up && ntpOk) || now - trialAt > 35000)) {
    JsonDocument d; d["t"] = FR_WIFI; const bool ok = up && ntpOk; d["ok"] = ok;
    if (ok) { d["ip"] = WiFi.localIP().toString(); d["rssi"] = WiFi.RSSI(); } else d["e"] = wifiError();
    trialAt = 0; sendJson(FR_ACK, d);
  }
}
// recado da tela sem PC: diz também por que a hora não apareceu
static const char* offMsg(bool hasTime) {
  const bool up = link_.radioOn && WiFi.status() == WL_CONNECTED;
  if (hasTime) return up ? "Sem conex\xC3\xA3o com o PC" : "Sem PC e sem Wi-Fi";
  if (!link_.wifiWanted) return "Configure o Wi-Fi no app";
  return up ? "Buscando a hora..." : "Procurando o Wi-Fi...";
}

// ---------- sem PC: clima direto do Open-Meteo ----------
static void offlineWeather(uint32_t now) {
  if (!dev.offline || !dev.cfg.offlineOn || !dev.cfg.hasPos || WiFi.status() != WL_CONNECTED) return;
  if (lastWx && now - lastWx < 15 * 60000u) return;
  lastWx = now ? now : 1;
  char url[256];
  snprintf(url, sizeof url, "http://api.open-meteo.com/v1/forecast?latitude=%.3f&longitude=%.3f&current=temperature_2m,weather_code,is_day,relative_humidity_2m,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=4&timezone=auto", dev.cfg.lat, dev.cfg.lon);
  HTTPClient http; http.setTimeout(6000);
  if (!http.begin(url)) return;
  if (http.GET() == 200) {
    JsonDocument d;
    if (!deserializeJson(d, http.getStream())) {
      const int code = d["current"]["weather_code"] | 3; const bool day = (d["current"]["is_day"] | 1) != 0;
      dev.vals.setStr("wx.temp.t", degTxt(d["current"]["temperature_2m"] | 0.0));
      dev.vals.setStr("wx.kind", wxKind(code, day)); dev.vals.setStr("wx.desc", wxText(code));
      if (!d["daily"]["temperature_2m_max"][0].isNull())
        dev.vals.setStr("wx.mm.t", "M\xC3\xA1x " + degTxt(d["daily"]["temperature_2m_max"][0] | 0.0) + " \xC2\xB7 M\xC3\xADn " + degTxt(d["daily"]["temperature_2m_min"][0] | 0.0));
      char b[48];
      snprintf(b, sizeof b, "Umid. %ld%% \xC2\xB7 %ld km/h", (long)floor((d["current"]["relative_humidity_2m"] | 0.0) + 0.5), (long)floor((d["current"]["wind_speed_10m"] | 0.0) + 0.5));
      dev.vals.setStr("wx.hw.t", b);
      // próximos dias (mesmas chaves e textos de ValueBook.weather no PC)
      JsonArrayConst days = d["daily"]["time"];
      for (int i = 0; i < 4 && i < (int)days.size(); i++) {
        int y = 0, mo = 0, dd = 0; if (sscanf(days[i] | "", "%d-%d-%d", &y, &mo, &dd) != 3) continue;
        const std::string p = "wx.d" + std::to_string(i);
        dev.vals.setStr(p + ".lbl", i == 0 ? "Hoje" : dayShortCap(dowOf(y, mo, dd)));
        dev.vals.setStr(p + ".kind", wxKind(d["daily"]["weather_code"][i] | 3, true));
        dev.vals.setStr(p + ".t", degTxt(d["daily"]["temperature_2m_max"][i] | 0.0) + "/" + degTxt(d["daily"]["temperature_2m_min"][i] | 0.0));
      }
      dev.dirty = true;
    }
  }
  http.end();
}

// ---------- toque ----------
static bool wasDown = false; static int lastX = 0, lastY = 0;
static bool skipTouch = false;      // o toque que pulou a abertura não vale como toque na página
static void touchTick(uint32_t now) {
  lgfx::touch_point_t tp; const bool down = lcd.getTouch(&tp) > 0;
  if (skipTouch) { if (!down) skipTouch = false; return; }
  if (down) {
    const int x = constrain(tp.x, 0, SPEC_W - 1), y = constrain(tp.y, 0, SPEC_H - 1);
    if (!wasDown) dev.onDown(x, y, now); else if (x != lastX || y != lastY) dev.onMove(x, y, now);
    lastX = x; lastY = y;
  } else if (wasDown) dev.onUp(lastX, lastY, now);
  wasDown = down;
}

// ---------- desenho em faixas ----------
static void render(uint32_t now) {
  lcd.startWrite();
  if (dev.partial) {   // relógio quicando: só a área dele, para o movimento ficar suave
    const rz::Box& b = dev.part; const int rows = b.w > 0 ? SPEC_W * STRIP / b.w : 0;
    for (int y0 = b.y; rows && y0 < b.y + b.h; y0 += rows) {
      const int h = min(rows, b.y + b.h - y0);
      Frame fr(b.w, h, stripA); fr.clear(0);
      dev.renderStrip(fr, y0, stripB, now, b.x);
      lcd.pushImage(b.x, y0, b.w, h, (const lgfx::rgb565_t*)stripA);
    }
    lcd.endWrite(); return;
  }
  for (int y0 = 0; y0 < SPEC_H; y0 += STRIP) {
    const int h = min(STRIP, SPEC_H - y0);
    Frame fr(SPEC_W, h, stripA); fr.clear(0);   // não pode se chamar F: é macro do Arduino
    dev.renderStrip(fr, y0, stripB, now);
    lcd.pushImage(0, y0, SPEC_W, h, (const lgfx::rgb565_t*)stripA);
  }
  lcd.endWrite();
}

void setup() {
  ledBegin();
  ledcSetup(2, 2400, 8); ledcAttachPin(pin::SPK, 2); ledcWrite(2, 0);
  analogSetPinAttenuation(pin::LDR, ADC_0db);

  prefs.begin("cranko", false); noTimeVals(dev.timev);
  delay(120); lcd.detectPanel(prefs.getInt("panel", 0), prefs.getBool("inv", false), prefs.getBool("rgb", false));
  lcd.init(); lcd.setRotation(1); lcd.setBrightness(160); lcd.fillScreen(TFT_BLACK);
  stripA = (uint16_t*)heap_caps_malloc(SPEC_W * STRIP * 2, MALLOC_CAP_DMA);
  stripB = (uint16_t*)heap_caps_malloc(SPEC_W * STRIP * 2, MALLOC_CAP_8BIT);

  tzMin = prefs.getInt("tz", -180); lanKey = prefs.getString("key", "");
  uint16_t cal[8];
  const bool hasCal = prefs.getBytes("cal2", cal, sizeof cal) == sizeof cal;
  if (hasCal) lcd.setTouchCalibrate(cal);

  link_.onFrame = onFrame; link_.begin();
  Serial.printf("tela: %s (id %08x)\n", lcd.st7789 ? "ST7789" : "ILI9341", (unsigned)lcd.panelId);
  const bool fsOk = store.begin();
  dev.begin(&app, &assets);
  store.mapPack(assets);
  reloadConfig();
  if (!hasCal) offerCalibration();
  if (!fsOk) systemScreen("Erro na memoria", "LittleFS ou particao assets", "Regrave o firmware pelo app", -1);
  intro.begin(); susp.begin();
  if (fsOk && dev.cfg.loaded && dev.cfg.introOn && dev.cfg.introBoot) intro.start(millis());

  const String ssid = prefs.getString("ssid", "");
  link_.setWifi(ssid, prefs.getString("pass", ""));   // o rádio liga em wifiTick
}

void loop() {
  link_.loop();
  const uint32_t now = millis();   // depois de ler o PC: antes, lastRx podia ficar à frente de now, a conta dava a volta e piscava "sem PC"
  if (clickOff && now > clickOff) { ledcWrite(2, 0); clickOff = 0; }

  // presença do PC: pede "pong" de vez em quando; sem resposta, entra no modo sem PC
  if (link_.active != Via::None && now - lastPing > 2500) { lastPing = now; link_.send(FR_PING, nullptr, 0); }
  const bool pc = link_.connected(now);
  wifiTick(now, pc);
  struct tm nowTm; dev.setOffline(!pc, offMsg(localTime(nowTm)));
  if (!pc) dev.setLink("");
  static bool hadPc = false; static uint32_t lostAt = 0;   // registra as quedas no log do app
  if (hadPc && !pc) lostAt = now ? now : 1;
  if (pc && !hadPc && lostAt) { logPc("voltou do sem PC apos " + String(now - lostAt) + " ms"); lostAt = 0; }
  hadPc = pc;
  alertTick(now, pc);
  offlineWeather(now);

  // abertura quando o PC conecta (não repete se acabou de tocar, ex.: ao ligar a placa)
  static bool wasPc = false;
  if (pc && !wasPc && dev.cfg.loaded && dev.cfg.introOn && dev.cfg.introPc && intro.has() && !intro.playing() && (!intro.lastPlay || now - intro.lastPlay > 60000)) { dev.wake(now); intro.start(now); }
  wasPc = pc;

  if (receiving && (int32_t)(now - link_.lastRx) > 15000) { receiving = false; if (rxVid) rxVid->recvAbort(); rxVid = nullptr; store.mapPack(assets); reloadConfig(); }   // transferência caiu no meio
  if (receiving) { intro.stop(); susp.stop(); delay(1); return; }
  Intro* pv = intro.playing() ? &intro : (susp.playing() ? &susp : nullptr);
  if (pv) {   // um toque pula o vídeo (no de descanso, também acorda a placa)
    lgfx::touch_point_t tp; bool skipped = false;
    if (lcd.getTouch(&tp) > 0) { pv->stop(); skipTouch = true; skipped = true; if (pv == &susp) dev.wake(now); }
    brightnessTick(now);
    if (!pv->tick(lcd, now)) {
      if (pv == &susp && !skipped && dev.saver && dev.cfg.suspLoop) susp.start(now);   // repetir enquanto descansa
      else dev.dirty = true;                                                          // terminou: volta a desenhar a tela
    }
    delay(1); return;
  }
  touchTick(now);
  brightnessTick(now);

  struct tm t; const bool hasT = localTime(t);
  if (hasT) { static int lastS = -1; if (t.tm_sec != lastS) { lastS = t.tm_sec; timeVals({ t.tm_mon, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec, t.tm_wday }, dev.timev); } }
  if (!dev.cfg.loaded || !assets.ok) {
    static uint32_t lastSys = 0;
    if (now - lastSys > 2000) {
      lastSys = now;
      const String l2 = link_.ip().length() ? "Wi-Fi " + link_.ip() : "Cabo USB 921600";
      systemScreen(pc ? "Conectada ao PC" : "Aguardando o PC", "Abra o Cranko Deck > Placa ESP32 > Aplicar", l2, -1);
    }
    delay(5); return;
  }
  const bool need = dev.tick(now, hasT ? t.tm_hour : 12);
  // a tela de descanso acabou de começar: toca o vídeo de descanso antes (o descanso aparece quando ele terminar)
  static bool wasSaver = false;
  const bool startSusp = dev.saver && !wasSaver && dev.cfg.suspOn && susp.has();
  wasSaver = dev.saver;
  if (startSusp && susp.start(now)) { delay(1); return; }
  if (need) render(now);
  delay(2);
}
