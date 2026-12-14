// Cranko Deck - conexão com o PC: quadros [0xA5][tipo][u32 tamanho][dados][CRC16] (ver src/esp/protocol.js)
// pelo cabo USB (serial) ou pelo Wi-Fi (TCP até o PC, achado pelo anúncio UDP na porta 47800).
#pragma once
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiUdp.h>
#include <functional>
#include "spec.h"


class Parser {
 public:
  std::function<void(uint8_t, const uint8_t*, uint32_t)> onFrame;
  void feed(uint8_t b);
  void reset() { st = 0; if (buf) { free(buf); buf = nullptr; } }
 private:
  uint8_t st = 0, type = 0, hdr[5]; uint32_t len = 0, got = 0; uint8_t* buf = nullptr; uint16_t crc = 0, rcrc = 0; int hi = 0;
};

uint16_t crc16(const uint8_t* p, size_t n, uint16_t crc = 0xFFFF);

enum class Via : uint8_t { None, Usb, Wifi };

class Link {
 public:
  std::function<void(Via, uint8_t, const uint8_t*, uint32_t)> onFrame;
  Via active = Via::None;            // por onde o PC falou por último
  uint32_t lastRx = 0;               // último quadro válido do PC (ms)
  bool wifiWanted = false;
  String ip() const { return WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : String(); }

  void begin();
  void loop();
  void startWifi(const String& ssid, const String& pass);
  bool send(uint8_t type, const uint8_t* data, uint32_t len) { return sendTo(active, type, data, len); }
  bool sendTo(Via v, uint8_t type, const uint8_t* data, uint32_t len);
  bool sendJson(uint8_t type, const String& json) { return send(type, (const uint8_t*)json.c_str(), json.length()); }
  // Wi-Fi: o PC só vale depois de provar a chave (FR_AUTH). Antes disso a placa só responde ao "hello".
  bool wifiAuth = false;
  void authWifi();
  bool connected(uint32_t now) const { return active != Via::None && now - lastRx < 10000; }

 private:
  Parser pUsb, pWifi;
  WiFiUDP udp; WiFiClient tcp; bool udpOn = false; uint32_t wifiTry = 0, tcpTry = 0;
  IPAddress pcIp; uint16_t pcPort = 0;
  void writeTo(Via v, const uint8_t* p, size_t n);
};
