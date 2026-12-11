// Cranko Deck - armazenamento na placa: páginas em LittleFS (/cfg.json + /p/<i>.json) e o pacote de
// fontes/ícones na partição "assets", lido direto da flash (mmap) sem ocupar RAM.
#pragma once
#include <Arduino.h>
#include <esp_partition.h>
#include <esp_idf_version.h>

// mmap da partição: a API mudou no ESP-IDF 5 (Arduino core 3.x). A plataforma fixada hoje usa o IDF 4.4.
#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
  typedef esp_partition_mmap_handle_t cd_mmap_handle_t;
  #define CD_MMAP_DATA ESP_PARTITION_MMAP_DATA
  #define cd_munmap esp_partition_munmap
#else
  #include <esp_spi_flash.h>
  typedef spi_flash_mmap_handle_t cd_mmap_handle_t;
  #define CD_MMAP_DATA SPI_FLASH_MMAP_DATA
  #define cd_munmap spi_flash_munmap
#endif
#include "core/assets.h"
#include "core/device.h"

class Store {
 public:
  bool begin();
  // configuração (recebida em CFG_BEGIN / PAGE / CFG_END e trocada de uma vez no fim)
  bool cfgBegin(const uint8_t* json, uint32_t len);
  bool cfgPage(int idx, const uint8_t* json, uint32_t len);
  bool cfgEnd();
  bool loadCfg(BoardCfg& out);
  bool loadPage(int idx, Page& out);
  // pacote
  bool packBegin(uint32_t size, String& err);
  bool packData(uint32_t off, const uint8_t* p, uint32_t n);
  bool packEnd(uint32_t hash, String& err);
  bool mapPack(Assets& A);       // abre o pacote gravado e prepara as fontes e ícones
  void unmapPack(Assets& A);
  uint32_t packProgress() const { return packGot; }
  uint32_t packTotal() const { return packSize; }

 private:
  const esp_partition_t* part = nullptr;
  cd_mmap_handle_t mh = 0; const void* mp = nullptr;
  uint32_t packSize = 0, packGot = 0;
};
