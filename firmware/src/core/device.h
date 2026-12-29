// Cranko Deck - a lógica da tela (porta de shared/esp/sim.js): toque curto/longo, deslizar, gestos,
// confirmação, aviso, tela de descanso e transições. Portável: o hardware entra pela interface Host.
#pragma once
#include <stdint.h>
#include <string>
#include <vector>
#include "model.h"
#include "assets.h"
#include "raster.h"

struct PageInfo { std::string id, name; bool hidden = false; };
// agenda de brilho: das "from" às "to" (minutos do dia; passa da meia-noite se from > to), nos dias marcados (bit 0 = domingo)
struct Sched { int from = 0, to = 0, level = 100, days = 127; };

struct BoardCfg {
  bool loaded = false;
  std::vector<PageInfo> pages;
  uint32_t accent = 0x0A84FF; std::string transition = "slide";
  int brightness = 100; bool ldr = false, led = true, click = true, rotate = false; int volume = 40, ledLevel = 100;
  bool schedOn = false; std::vector<Sched> sched;
  bool saverOn = true; int saverAfter = 5; std::string saverMode = "clock"; int saverLevel = 100;
  bool saverBounce = false, saverHue = false; int saverSpeed = 4; int32_t saverCol = -1;   // relógio quicando: velocidade, trocar de cor na batida e a cor normal dele
  bool offlineOn = true; bool hasPos = false; double lat = 0, lon = 0;
  bool offlineSaver = true;                 // tela de descanso também sem o PC
  bool hasMac = false; uint8_t mac[6] = { 0 };   // placa de rede do PC (para ligar pela rede)
  bool introOn = false, introBoot = true, introPc = false;   // abertura: ao ligar a placa e/ou quando o PC conecta
  bool suspOn = false, suspLoop = false;                     // vídeo de descanso: toca quando a tela de descanso começa (uma vez ou repetindo)
  uint32_t hash = 0, pack = 0;
  bool parse(JsonObjectConst h);
};

class Host {
 public:
  virtual ~Host() {}
  virtual bool loadPage(int idx, Page& out) = 0;    // idx 0..n-1, 100 descanso, 101 sem PC
  virtual void press(const std::string& pageId, int i, bool lg) = 0;
  virtual void cmd(const std::string& n, const std::string& aJson) = 0;
  virtual void gesture(const char* g, const std::string& pageId) = 0;
  virtual void pageView(const std::string& id) = 0;
  virtual void click() = 0;
  virtual int rnd(int lo, int hi) = 0;
};

std::string offSince(int minutes);   // "PC desligado há 2 h 15 min"

class Device {
 public:
  Host* host = nullptr; Assets* A = nullptr; BoardCfg cfg;
  Vals vals, timev, local;
  Page cur, from, saverPg, offlinePg;
  int page = 0;
  bool saver = false, offline = false, dirty = true;
  bool simDim = false;          // no simulador o brilho vira escurecimento; na placa vai para a luz de fundo

  void begin(Host* h, Assets* a) { host = h; A = a; local.setStr("link.kind", ""); }
  void setConfig(const BoardCfg& c);
  void setOffline(bool on, const char* msg);
  void setLink(const char* kind) { const Val* v = local.get("link.kind"); if (v && v->s == kind) return; local.setStr("link.kind", kind); dirty = true; }
  void gotoId(const std::string& id, uint32_t now);
  void showToast(const std::string& msg, bool err, uint32_t now) { toastMsg = msg; toastErr = err; toastT = now + 1800; dirty = true; }
  void startSaverNow() { if (cfg.saverOn) { saver = true; dirty = true; } }
  void sleepNow() { confirm.on = false; saver = true; dirty = true; }   // suspender a tela (gesto): vale mesmo com o descanso automático desligado
  const std::string& currentId() const { return cur.id; }
  bool inMenu() const { return cur.id == SPEC_MENU_ID; }
  void wake(uint32_t now) { idleAt = now; if (saver) { saver = false; dirty = true; } }

  bool tick(uint32_t now, int hour);        // true = precisa redesenhar
  void renderStrip(Frame& F, int y0, uint16_t* tmp, uint32_t now, int x0 = 0);   // x0: só no redesenho parcial
  bool partial = false; rz::Box part = { 0, 0, 0, 0 };   // depois de tick(): basta redesenhar esta área (relógio quicando)
  void valsChanged() { if (!bouncing()) dirty = true; }   // quicando, o relógio já se redesenha com os valores novos
  void setClock(int minuteOfDay, int wday) { if (minuteOfDay != clockMin || wday != clockDay) { clockMin = minuteOfDay; clockDay = wday; dirty = true; } }
  int level(bool ignoreSaver = false) const;   // brilho efetivo 0-100 (agenda e descanso incluídos)

  void onDown(int x, int y, uint32_t now);
  void onMove(int x, int y, uint32_t now);
  void onUp(int x, int y, uint32_t now);

 private:
  struct Tr { bool on = false; bool fade = false; int dir = 1; uint32_t t0 = 0, ms = 240; } tr;
  struct Down { bool on = false, consumed = false, pressed = false, moved = false, longFired = false; int x = 0, y = 0; uint32_t t = 0, sent = 0; int hit = -1; } down;
  struct Confirm { bool on = false; std::string title; Hit hit; } confirm;
  std::string back;                         // página de onde o menu foi aberto
  std::string toastMsg; bool toastErr = false; uint32_t toastT = 0;
  uint32_t idleAt = 0, lastBgTap = 0, lastSs = 0, lastSec = 0, offAt = 0;
  int offMin = -1; uint32_t lastNow = 0;
  int lastHour = -1;
  int clockMin = 720, clockDay = -1;        // sem hora certa: meio-dia, qualquer dia

  struct Bounce { bool on = false, hued = false; float x = 0, y = 0; int dx = 1, dy = 1, hue = 0; uint32_t t = 0; rz::Box box = { 0, 0, 0, 0 }; } bnc;
  std::vector<uint16_t> hueItems;           // itens da tela de descanso com a cor do relógio
  bool bouncing() const { return saver && cfg.saverBounce && cfg.saverMode == "clock" && A && A->ok; }
  bool bounce(uint32_t now, bool force);    // anda um passo; true = mudou alguma coisa na tela
  void paintClock(int32_t c) { for (uint16_t i : hueItems) saverPg.items[i].c = c; }

  ValView view() const { ValView v; v.L[0] = &local; v.L[1] = &timev; v.L[2] = &vals; return v; }
  std::vector<int> visible() const;
  void go(int i, int dir, uint32_t now);
  void step(int d, uint32_t now);
  void goBack(uint32_t now);                // sai do menu para a página de antes
  int hitAt(int x, int y) const;
  void slide(const Hit& h, int x, int y, uint32_t now);
  void tap(const Hit& h, uint32_t now);
  void runPress(const Hit& h);
  void doClick() { if (cfg.click && host) host->click(); }
  int nightAlpha() const;
};
