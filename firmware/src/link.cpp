// Cranko Deck - transporte e quadros (igual a src/esp/protocol.js e src/esp/transports.js)
#include "link.h"
#include <ArduinoJson.h>

uint16_t crc16(const uint8_t* p, size_t n, uint16_t crc) {
  for (size_t i = 0; i < n; i++) {
    crc ^= (uint16_t)p[i] << 8;
    for (int b = 0; b < 8; b++) crc = (crc & 0x8000) ? (uint16_t)((crc << 1) ^ 0x1021) : (uint16_t)(crc << 1);
  }
  return crc;
}

// máquina de estados: procura 0xA5, lê tipo+tamanho, dados e CRC; lixo (ex.: mensagens de boot) é ignorado
void Parser::feed(uint8_t b) {
  switch (st) {
    case 0: if (b == FR_SYNC) { st = 1; hi = 0; } break;
    case 1: hdr[hi++] = b; if (hi == 5) {
        type = hdr[0]; len = (uint32_t)hdr[1] | ((uint32_t)hdr[2] << 8) | ((uint32_t)hdr[3] << 16) | ((uint32_t)hdr[4] << 24);
        if (len > SPEC_MAX_FRAME) { st = 0; break; }
        crc = crc16(hdr, 5); got = 0;
        if (len) { buf = (uint8_t*)malloc(len); if (!buf) { st = 0; break; } st = 2; } else st = 3;
      } break;
    case 2: buf[got++] = b; if (got == len) { crc = crc16(buf, len, crc); st = 3; } break;
    case 3: rcrc = b; st = 4; break;
    case 4: rcrc |= (uint16_t)b << 8;
      if (rcrc == crc && onFrame) onFrame(type, buf, len);
      if (buf) { free(buf); buf = nullptr; }
      st = 0; break;
  }
}

void Link::begin() {
  Serial.setRxBufferSize(16384);
  Serial.begin(SPEC_BAUD);
  pUsb.onFrame = [this](uint8_t t, const uint8_t* d, uint32_t n) { active = Via::Usb; lastRx = usbFrameAt = millis(); if (onFrame) onFrame(Via::Usb, t, d, n); };
  pWifi.onFrame = [this](uint8_t t, const uint8_t* d, uint32_t n) {
    // o cabo tem prioridade: com o USB ativo, o Wi-Fi só responde ao "hello"
    if (active == Via::Usb && millis() - lastRx < 10000 && t != FR_HELLO) return;
    // qualquer aparelho da rede pode se anunciar como PC: sem a prova da chave, só "hello" e a própria prova passam
    if (!wifiAuth) { if ((t == FR_HELLO || t == FR_AUTH) && onFrame) onFrame(Via::Wifi, t, d, n); return; }
    active = Via::Wifi; lastRx = millis(); if (onFrame) onFrame(Via::Wifi, t, d, n);
  };
}

void Link::setBaud(uint32_t b) {
  if (b < 115200 || b > 921600) return;
  usbFrameAt = millis(); if (b == baud) return;
  Serial.flush(); Serial.updateBaudRate(b); baud = b;
}

void Link::setWifi(const String& s, const String& p) { radio(false); ssid = s; pass = p; wifiWanted = ssid.length() > 0; }
void Link::radio(bool on) {
  if (on && !wifiWanted) on = false;
  if (on == radioOn) return;
  radioOn = on;
  if (on) {
    static bool hooked = false;
    if (!hooked) { hooked = true; WiFi.persistent(false); WiFi.onEvent([this](arduino_event_id_t, arduino_event_info_t i) { if (i.wifi_sta_disconnected.reason != 8) wifiReason = i.wifi_sta_disconnected.reason; }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED); }
    wifiReason = 0; WiFi.mode(WIFI_STA); WiFi.setSleep(false); WiFi.setAutoReconnect(true);
    WiFi.begin(ssid.c_str(), pass.c_str()); wifiTry = millis();
    return;
  }
  if (udpOn) { udp.stop(); udpOn = false; }
  tcp.stop(); pWifi.reset(); wifiAuth = false; pcPort = 0;
  if (active == Via::Wifi) active = Via::None;
  WiFi.disconnect(true); WiFi.mode(WIFI_OFF);
}

void Link::loop() {
  // em blocos: byte a byte não acompanha uma rajada de capas a 921600 e o buffer transborda
  static uint8_t chunk[1024];
  int n = Serial.available();
  if (n > 0) {
    while (n > 0) {
      const size_t got = Serial.read(chunk, min(n, (int)sizeof chunk)); if (!got) break;
      for (size_t i = 0; i < got; i++) pUsb.feed(chunk[i]);
      n -= (int)got;
    }
    usbByteAt = millis();
  } else if (pUsb.midFrame() && millis() - usbByteAt > 300) pUsb.reset();   // quadro incompleto (bytes perdidos): sem isto ele engoliria os próximos

  if (baud != SPEC_BAUD && millis() - usbFrameAt > 10000) setBaud(SPEC_BAUD);

  if (!radioOn) return;
  const uint32_t now = millis();
  if (WiFi.status() != WL_CONNECTED) { if (udpOn) { udp.stop(); udpOn = false; }
    // depois de faltar energia o roteador demora mais que a placa para voltar, e a reconexão automática às vezes desiste
    if (now - wifiTry > 20000) { wifiTry = now; WiFi.disconnect(); WiFi.begin(ssid.c_str(), pass.c_str()); }
    return;
  }
  wifiTry = now;
  if (active == Via::Usb && now - lastRx < 10000) return;   // PC no cabo (teste da rede): não procura o PC pelo Wi-Fi
  if (!udpOn) udpOn = udp.begin(47800);
  // anúncio do PC: {"cd":1,"port":47801,"name":"..."}
  int sz = udpOn ? udp.parsePacket() : 0;
  if (sz > 0) {
    char b[160]; int r = udp.read(b, sizeof b - 1); if (r > 0) b[r] = 0; else b[0] = 0;
    JsonDocument d; if (!deserializeJson(d, b) && (d["cd"] | 0) == 1) { pcIp = udp.remoteIP(); pcPort = d["port"] | 47801; }
  }
  if (!tcp.connected()) {
    if (active == Via::Wifi) active = Via::None;
    pWifi.reset(); wifiAuth = false;
    if (pcPort && now - tcpTry > 3000) { tcpTry = now; if (tcp.connect(pcIp, pcPort, 1500)) tcp.setNoDelay(true); }
    return;
  }
  int m = tcp.available();
  while (m-- > 0) pWifi.feed((uint8_t)tcp.read());
}

void Link::writeTo(Via v, const uint8_t* p, size_t n) {
  if (v == Via::Usb) Serial.write(p, n);
  else if (v == Via::Wifi && tcp.connected()) tcp.write(p, n);
}

void Link::authWifi() {
  wifiAuth = true;
  if (!(active == Via::Usb && millis() - lastRx < 10000)) { active = Via::Wifi; lastRx = millis(); }   // o cabo continua com prioridade
}

bool Link::sendTo(Via v, uint8_t type, const uint8_t* data, uint32_t len) {
  if (v == Via::None) return false;
  uint8_t h[6] = { FR_SYNC, type, (uint8_t)len, (uint8_t)(len >> 8), (uint8_t)(len >> 16), (uint8_t)(len >> 24) };
  uint16_t c = crc16(h + 1, 5); if (len) c = crc16(data, len, c);
  const uint8_t t[2] = { (uint8_t)c, (uint8_t)(c >> 8) };
  writeTo(v, h, 6); if (len) writeTo(v, data, len); writeTo(v, t, 2);
  return true;
}
