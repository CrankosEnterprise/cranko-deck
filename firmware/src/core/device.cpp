// Cranko Deck - lógica da tela. Cada método corresponde ao de mesmo nome em shared/esp/sim.js.
#include "device.h"
#include <stdlib.h>
#include <stdio.h>
#include <string.h>

static int iabs(int a) { return a < 0 ? -a : a; }

bool BoardCfg::parse(JsonObjectConst h) {
  pages.clear();
  for (JsonObjectConst p : h["pages"].as<JsonArrayConst>()) { PageInfo pi; pi.id = p["id"] | ""; pi.name = p["name"] | ""; pi.hidden = (p["hidden"] | 0) != 0; pages.push_back(pi); }
  const int32_t ac = hexColor(h["accent"]); accent = ac < 0 ? 0x0A84FF : (uint32_t)ac;
  transition = h["transition"] | "slide";
  JsonObjectConst b = h["board"];
  brightness = b["brightness"] | 100; ldr = b["ldr"] | false; led = b["led"] | true; ledLevel = b["ledLevel"] | 100; click = b["click"] | true; volume = b["volume"] | 40; rotate = b["rotate"] | false;
  sched.clear(); schedOn = false;
  JsonObjectConst sc = b["sched"];
  if (!sc.isNull()) {
    schedOn = sc["on"] | false;
    for (JsonObjectConst x : sc["items"].as<JsonArrayConst>()) { Sched e; e.from = x["from"] | 0; e.to = x["to"] | 0; e.level = x["level"] | 100; e.days = x["days"] | 127; sched.push_back(e); }
  } else {   // configuração antiga: modo noturno em horas
    JsonObjectConst n = b["night"];
    if (n["on"] | false) { schedOn = true; Sched e; e.from = (n["from"] | 22) * 60; e.to = (n["to"] | 7) * 60; e.level = n["level"] | 20; sched.push_back(e); }
  }
  JsonObjectConst s = h["saver"]; saverOn = s["on"] | true; saverAfter = s["after"] | 5; saverMode = s["mode"] | "clock"; saverLevel = s["level"] | 100;
  saverBounce = !strcmp(s["move"] | "", "bounce"); saverHue = s["hue"] | false; saverCol = hexColor(s["col"]);
  saverSpeed = s["speed"] | 4; if (saverSpeed < 1) saverSpeed = 1; if (saverSpeed > SPEC_BOUNCE_MAX) saverSpeed = SPEC_BOUNCE_MAX;
  JsonObjectConst o = h["offline"]; offlineOn = (o["on"] | 1) != 0; offlineSaver = (o["saver"] | 1) != 0;
  hasMac = false; const char* m = o["mac"] | "";
  if (strlen(m) == 17) {
    unsigned v[6];
    if (sscanf(m, "%2x:%2x:%2x:%2x:%2x:%2x", &v[0], &v[1], &v[2], &v[3], &v[4], &v[5]) == 6) { for (int i = 0; i < 6; i++) mac[i] = (uint8_t)v[i]; hasMac = true; }
  }
  hasPos = !o["lat"].isNull() && !o["lon"].isNull(); lat = o["lat"] | 0.0; lon = o["lon"] | 0.0;
  JsonObjectConst sp = h["susp"]; suspOn = (sp["on"] | 0) != 0; suspLoop = (sp["loop"] | 0) != 0;
  JsonObjectConst iv = h["intro"]; introOn = (iv["on"] | 0) != 0; introBoot = (iv["boot"] | 1) != 0; introPc = (iv["pc"] | 0) != 0;
  hash = h["hash"] | 0u; pack = h["pack"] | 0u;
  loaded = !pages.empty();
  return loaded;
}

// texto do rodapé da tela sem PC (igual a offSince() de shared/esp/values.js)
std::string offSince(int min) {
  char b[64];
  if (min < 1) return "Desligado h\xC3\xA1 menos de 1 min";
  if (min < 60) { snprintf(b, sizeof b, "Desligado h\xC3\xA1 %d min", min); return b; }
  const int h = min / 60;
  if (h < 24) { const int m = min % 60; if (m) snprintf(b, sizeof b, "Desligado h\xC3\xA1 %d h %d min", h, m); else snprintf(b, sizeof b, "Desligado h\xC3\xA1 %d h", h); return b; }
  const int d = h / 24; snprintf(b, sizeof b, "Desligado h\xC3\xA1 %d %s", d, d == 1 ? "dia" : "dias"); return b;
}

// ---------- dados ----------
void Device::setConfig(const BoardCfg& c) {
  const std::string curId = cur.id;
  cfg = c; tr.on = false; confirm.on = false; down = Down(); from.clear();
  int i = -1;
  for (size_t k = 0; k < cfg.pages.size(); k++) if (cfg.pages[k].id == curId) { i = (int)k; break; }
  if (i < 0) i = page < (int)cfg.pages.size() ? page : (int)cfg.pages.size() - 1;
  page = i < 0 ? 0 : i;
  cur.clear(); if (host && cfg.loaded) host->loadPage(page, cur);
  saverPg.clear(); offlinePg.clear(); if (host) { host->loadPage(100, saverPg); host->loadPage(101, offlinePg); }
  hueItems.clear(); bnc.on = false;
  if (cfg.saverBounce && cfg.saverHue && cfg.saverCol >= 0) for (size_t k = 0; k < saverPg.items.size(); k++) if (saverPg.items[k].c == cfg.saverCol) hueItems.push_back((uint16_t)k);
  dirty = true;
}
void Device::setOffline(bool on, const char* msg) {
  const char* m = on && msg ? msg : ""; const Val* ov = local.get("off.msg");
  if (!ov || ov->s != m) { local.setStr("off.msg", m); dirty = true; }   // o recado muda enquanto está sem PC (procurando o Wi-Fi, buscando a hora...)
  if (offline == on) return;
  if (on) { offAt = lastNow; offMin = -1; }
  offline = on; dirty = true;
}
void Device::gotoId(const std::string& id, uint32_t now) {
  if (id == SPEC_SLEEP_ID) { sleepNow(); return; }
  for (size_t i = 0; i < cfg.pages.size(); i++) if (cfg.pages[i].id == id) { go((int)i, (int)i > page ? 1 : -1, now); return; }
}
std::vector<int> Device::visible() const { std::vector<int> v; for (size_t i = 0; i < cfg.pages.size(); i++) if (!cfg.pages[i].hidden) v.push_back((int)i); return v; }

// ---------- navegação ----------
void Device::go(int i, int dir, uint32_t now) {
  if (!cfg.loaded || i == page || i < 0 || i >= (int)cfg.pages.size()) return;
  if (!host) return;
  Page next; bool none = cfg.transition == "none";
  if (!host->loadPage(i, next)) {   // pode ser falta de memória: solta a página atual e tenta de novo, sem transição
    next = Page(); from = Page(); cur = Page(); tr.on = false; none = true; dirty = true;
    if (!host->loadPage(i, next)) { next = Page(); if (!host->loadPage(page, cur)) cur = Page(); return; }
  }
  if (next.id == SPEC_MENU_ID) {   // marca no menu a página de onde veio
    if (!back.empty()) local.setNum("cur." + back, 0);
    back = cfg.pages[page].id; local.setNum("cur." + back, 1);
  }
  if (!none) { from = std::move(cur); tr.on = true; tr.fade = cfg.transition == "fade"; tr.dir = dir ? dir : 1; tr.t0 = now; tr.ms = tr.fade ? 220 : 240; }
  else { tr.on = false; from.clear(); }
  cur = std::move(next); page = i; dirty = true; confirm.on = false;
  host->pageView(cur.id);
}
void Device::goBack(uint32_t now) {
  for (size_t i = 0; i < cfg.pages.size(); i++) if (cfg.pages[i].id == back) { go((int)i, -1, now); return; }
  const std::vector<int> vis = visible(); if (!vis.empty()) go(vis[0], -1, now);
}
void Device::step(int d, uint32_t now) {
  if (inMenu()) { goBack(now); return; }
  const std::vector<int> vis = visible(); int k = -1;
  for (size_t j = 0; j < vis.size(); j++) if (vis[j] == page) { k = (int)j; break; }
  if (k < 0) { if (!vis.empty()) go(vis[0], d, now); return; }
  k += d; if (k < 0 || k >= (int)vis.size()) return;
  go(vis[k], d, now);
}

// ---------- desenho ----------
// o horário vale agora? (igual a schedHit() de shared/esp/sim.js)
static bool dayOn(int days, int wd) { return wd < 0 || ((days >> wd) & 1); }
static bool schedHit(const Sched& s, int m, int wd) {
  if (s.from == s.to) return dayOn(s.days, wd);
  if (s.from < s.to) return m >= s.from && m < s.to && dayOn(s.days, wd);
  if (m >= s.from) return dayOn(s.days, wd);                    // passa da meia-noite: conta o dia em que começou
  return m < s.to && dayOn(s.days, wd < 0 ? -1 : (wd + 6) % 7);
}
int Device::level(bool ignoreSaver) const {
  int lv = cfg.brightness;
  if (cfg.schedOn) for (const Sched& s : cfg.sched) if (schedHit(s, clockMin, clockDay)) { lv = s.level; break; }   // o primeiro horário que valer
  if (saver && !ignoreSaver) { if (cfg.saverMode == "off") lv = 0; else if (cfg.saverLevel < lv) lv = cfg.saverLevel; }
  return lv < 0 ? 0 : (lv > 100 ? 100 : lv);
}
int Device::nightAlpha() const { const int a = ((100 - level()) * 230 + 50) / 100; return a < 0 ? 0 : (a > 255 ? 255 : a); }

void Device::renderStrip(Frame& F, int y0, uint16_t* tmp, uint32_t now, int x0) {
  const ValView v = view();
  F.ox = -x0; F.oy = -y0; F.baseY = y0; F.noclip();
  if (!cfg.loaded || !A || !A->ok) { F.clear(0); return; }
  const int W = SPEC_W;
  if (tr.on && !saver && !offline) {
    const uint32_t el = now - tr.t0; const int p = el >= tr.ms ? 1000 : (int)(el * 1000 / tr.ms);
    const int e = 1000 - ((1000 - p) * (1000 - p)) / 1000;   // 1 - (1-p)^2 em milésimos
    if (tr.fade) {
      const int a = (e * 255 + 500) / 1000;
      rz::drawList(F, from.items, v, *A);
      Frame G(F.w, F.h, tmp); G.ox = 0; G.oy = -y0; G.baseY = y0; rz::drawList(G, cur.items, v, *A);
      for (int k = 0; k < F.w * F.h; k++) {
        const uint16_t s = G.px[k], d = F.px[k];
        const int r = (rz::r8(s) * a + rz::r8(d) * (255 - a) + 127) / 255, g = (rz::g8(s) * a + rz::g8(d) * (255 - a) + 127) / 255, b = (rz::b8(s) * a + rz::b8(d) * (255 - a) + 127) / 255;
        F.px[k] = (uint16_t)(((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3));
      }
    } else {
      const int off = ((e * W + 500) / 1000) * tr.dir;
      F.ox = -off; F.clip(0, 0, W, SPEC_H); rz::drawList(F, from.items, v, *A);
      F.ox = tr.dir > 0 ? W - iabs(off) : -(W - iabs(off));
      rz::drawList(F, cur.items, v, *A);
      F.ox = 0; F.noclip();
    }
  } else {
    const Page& pg = saver ? saverPg : (offline ? offlinePg : cur);
    rz::drawList(F, pg.items, v, *A);
  }
  if (down.on && down.hit >= 0 && down.pressed && !saver && down.hit < (int)cur.hits.size()) rz::drawPressed(F, cur.hits[down.hit]);
  if (confirm.on) rz::drawConfirm(F, *A, confirm.title, cfg.accent);
  if (toastT > now) rz::drawToast(F, *A, toastMsg, toastErr);
  if (simDim) rz::dim(F, nightAlpha());
}

// relógio quicando nas bordas, como o logo do DVD (igual a Device.bounce de shared/esp/sim.js)
static bool bounceAxis(float& v, int& d, float step, int lo, int hi) {
  if (hi <= lo) { v = (lo + hi) / 2.0f; return false; }   // não cabe: fica parado no meio
  v += d * step;
  if (v <= lo) { v = (float)lo; if (d < 0) { d = 1; return true; } }
  else if (v >= hi) { v = (float)hi; if (d > 0) { d = -1; return true; } }
  return false;
}
static int ifloor(float v) { const int i = (int)v; return v < i ? i - 1 : i; }
bool Device::bounce(uint32_t now, bool force) {
  if (!bnc.on) {
    bnc = Bounce(); bnc.on = true; bnc.t = now; force = true; dirty = true;
    if (host) { bnc.x = host->rnd(-40, 40); bnc.y = host->rnd(-30, 30); bnc.dx = host->rnd(0, 100) < 50 ? -1 : 1; bnc.dy = host->rnd(0, 100) < 50 ? -1 : 1; }
    paintClock(cfg.saverCol);
  }
  const uint32_t dt = now - bnc.t;
  if (dt < 16 && !force) return false;      // no máximo ~60 quadros por segundo
  bnc.t = now;
  const float step = cfg.saverSpeed * SPEC_BOUNCE_PX * (dt > 100 ? 100 : dt) / 1000.0f;
  rz::Box b; if (!rz::moveBox(saverPg.items, view(), *A, b)) { dirty = dirty || force; return false; }
  const bool hx = bounceAxis(bnc.x, bnc.dx, step, -b.x, SPEC_W - b.x - b.w), hy = bounceAxis(bnc.y, bnc.dy, step, -b.y, SPEC_H - b.y - b.h);
  const bool hue = (hx || hy) && !hueItems.empty();
  if (hue) {
    static const uint32_t COLORS[] = SPEC_BOUNCE_COLORS; const int n = sizeof COLORS / sizeof COLORS[0];
    bnc.hue = bnc.hued ? (bnc.hue + 1) % n : 0; bnc.hued = true; paintClock((int32_t)COLORS[bnc.hue]);
  }
  const int x = ifloor(bnc.x + 0.5f), y = ifloor(bnc.y + 0.5f);
  const Val *ox = local.get("ss.dx"), *oy = local.get("ss.dy");
  if (!force && !hue && ox && oy && ox->n == x && oy->n == y) return false;
  local.setNum("ss.dx", x); local.setNum("ss.dy", y);
  // área a redesenhar: onde o relógio estava + onde está agora
  b.x += x; b.y += y; const rz::Box o = bnc.box; bnc.box = b;
  int x0 = b.x < o.x ? b.x : o.x, y0 = b.y < o.y ? b.y : o.y, x1 = b.x + b.w > o.x + o.w ? b.x + b.w : o.x + o.w, y1 = b.y + b.h > o.y + o.h ? b.y + b.h : o.y + o.h;
  if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > SPEC_W) x1 = SPEC_W; if (y1 > SPEC_H) y1 = SPEC_H;
  part = { x0, y0, x1 - x0, y1 - y0 };
  return true;
}

bool Device::tick(uint32_t now, int hour) {
  if (hour != lastHour) { lastHour = hour; dirty = true; }
  lastNow = now;
  if (cfg.saverOn && !saver && (!offline || cfg.offlineSaver) && now - idleAt > (uint32_t)(cfg.saverAfter > 0 ? cfg.saverAfter : 1) * 60000u) { saver = true; dirty = true; }
  const bool bn = bouncing(); if (!bn) bnc.on = false;
  if (saver && !bn && (now - lastSs > 30000u || lastSs == 0)) {
    lastSs = now; const int dx = host ? host->rnd(-60, 60) : 0, dy = host ? host->rnd(-45, 45) : 0;
    local.setNum("ss.dx", dx); local.setNum("ss.dy", dy); local.setNum("ss.hx", dx / 2); local.setNum("ss.hy", dy / 2); dirty = true;
  }
  if (offline) { const int m = (int)((now - offAt) / 60000u); if (m != offMin) { offMin = m; local.setStr("off.since", offSince(m)); dirty = true; } }
  bool secTurn = false; const uint32_t sec = now / 1000; if (sec != lastSec) { lastSec = sec; if (bn) secTurn = true; else dirty = true; }
  if (tr.on) { dirty = true; if (now - tr.t0 >= tr.ms + 40) { tr.on = false; from.clear(); } }
  if (toastT && toastT + 50 > now) dirty = true;
  // toque longo
  if (down.on && !down.consumed && !down.moved && down.hit >= 0 && down.hit < (int)cur.hits.size() && cur.hits[down.hit].lg && now - down.t >= SPEC_LONG_MS) {
    down.consumed = true; down.pressed = false; doClick(); if (host) host->press(cur.id, cur.hits[down.hit].i, true); dirty = true;
  }
  const bool moved = bn && bounce(now, secTurn || dirty);   // com a tela toda suja também passa aqui, para a caixa anterior ficar certa
  const bool d = dirty; dirty = false; partial = moved && !d; return d || moved;
}

// ---------- toque ----------
int Device::hitAt(int x, int y) const {
  const ValView v = view();
  for (size_t k = 0; k < cur.hits.size(); k++) {
    const Hit& h = cur.hits[k];
    if (!h.ifk.empty() && !truthy(v.get(h.ifk))) continue;
    if (x >= h.x && y >= h.y && x < h.x + h.w && y < h.y + h.h) return (int)k;
  }
  return -1;
}
void Device::slide(const Hit& h, int x, int y, uint32_t now) {
  const int p = h.vert ? ((h.y + h.h - 1 - y) * 1000) / (h.h - 1 > 1 ? h.h - 1 : 1) : ((x - h.x) * 1000) / (h.w - 1 > 1 ? h.w - 1 : 1);
  const int v = p < 0 ? 0 : (p > 1000 ? 1000 : p); vals.setNum(h.v, v); dirty = true;
  if (!down.sent || now - down.sent > 90) { down.sent = now ? now : 1; char a[48]; snprintf(a, sizeof a, "{\"i\":%ld,\"v\":%d}", (long)h.i, (v + 5) / 10); if (host) host->cmd(h.n, a); }
}
void Device::onDown(int x, int y, uint32_t now) {
  idleAt = now;
  if (saver) { saver = false; dirty = true; down = Down(); down.on = true; down.consumed = true; return; }
  if (offline) {   // sem PC: só os botões da própria tela (Ligar o PC)
    const ValView v = view();
    for (const Hit& h : offlinePg.hits) {
      if (!h.ifk.empty() && !truthy(v.get(h.ifk))) continue;
      if (x >= h.x && y >= h.y && x < h.x + h.w && y < h.y + h.h) { doClick(); if (host) host->cmd(h.n, h.a); break; }
    }
    down = Down(); down.on = true; down.consumed = true; return;
  }
  if (confirm.on) {
    const rz::ConfirmBox b = rz::confirmBox(SPEC_W, SPEC_H);
    auto inR = [&](const rz::Box& r) { return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h; };
    if (inR(b.yes)) { const Hit h = confirm.hit; confirm.on = false; doClick(); runPress(h); }
    else if (inR(b.no)) { confirm.on = false; doClick(); }
    dirty = true; down = Down(); down.on = true; down.consumed = true; return;
  }
  const int hi = hitAt(x, y);
  down = Down(); down.on = true; down.x = x; down.y = y; down.t = now; down.hit = hi;
  down.pressed = hi >= 0 && cur.hits[hi].t != 's';
  if (hi >= 0 && cur.hits[hi].t == 's') slide(cur.hits[hi], x, y, now);
  dirty = true;
}
void Device::onMove(int x, int y, uint32_t now) {
  if (!down.on || down.consumed) return;
  if (down.hit >= 0 && cur.hits[down.hit].t == 's') { slide(cur.hits[down.hit], x, y, now); return; }
  if (iabs(x - down.x) > 10 || iabs(y - down.y) > 10) { down.moved = true; down.pressed = false; dirty = true; }
}
void Device::onUp(int x, int y, uint32_t now) {
  if (!down.on) return;
  const Down d = down; down = Down(); dirty = true;
  if (d.consumed) return;
  if (d.hit >= 0 && d.hit < (int)cur.hits.size() && cur.hits[d.hit].t == 's') {
    const Hit& h = cur.hits[d.hit]; const Val* v = vals.get(h.v); char a[48]; snprintf(a, sizeof a, "{\"i\":%ld,\"v\":%d}", (long)h.i, (toInt(v) + 5) / 10);
    if (host) host->cmd(h.n, a); return;
  }
  const int dx = x - d.x, dy = y - d.y;
  if (iabs(dx) > SPEC_SWIPE_PX && iabs(dx) > iabs(dy)) { step(dx < 0 ? 1 : -1, now); return; }
  if (iabs(dy) > SPEC_SWIPE_PX && iabs(dy) > iabs(dx)) { if (inMenu()) goBack(now); else if (host) host->gesture(dy < 0 ? "up" : "down", cur.id); return; }
  if (d.moved) return;
  if (d.hit < 0) {
    if (now - lastBgTap < SPEC_DOUBLE_MS) { lastBgTap = 0; if (host) host->gesture("double", cur.id); } else lastBgTap = now;
    return;
  }
  doClick(); tap(cur.hits[d.hit], now);
}
void Device::runPress(const Hit& h) {
  if (!h.tg.empty()) { const Val* v = local.get(h.tg); local.setNum(h.tg, truthy(v) ? 0 : 1); }
  if (host) host->press(cur.id, h.i, false); dirty = true;
}
void Device::tap(const Hit& h, uint32_t now) {
  if (h.t == 'g' && h.p == "@back") { goBack(now); return; }
  if (h.t == 'g') { for (size_t i = 0; i < cfg.pages.size(); i++) if (cfg.pages[i].id == h.p) { go((int)i, (int)i > page ? 1 : -1, now); break; } return; }
  if (h.t == 'c') { if (host) host->cmd(h.n, h.a); return; }
  if (h.t == 'p') {
    if (!h.cf.empty()) { confirm.on = true; confirm.title = h.cf; confirm.hit = h; dirty = true; }
    else runPress(h);
  }
}
