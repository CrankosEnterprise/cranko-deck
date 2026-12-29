// Teste da lógica de toque da placa (core/device.cpp, porta de shared/esp/sim.js) com um "host" falso.
// Uso: device_test <pasta>   (usa pages.json exportado do app; a página 0 precisa ser de botões)
#include <stdio.h>
#include <vector>
#include <string>
#include "../../src/core/device.h"

static std::vector<uint8_t> readAll(const std::string& p) {
  std::vector<uint8_t> b; FILE* f = fopen(p.c_str(), "rb"); if (!f) return b;
  fseek(f, 0, SEEK_END); long n = ftell(f); fseek(f, 0, SEEK_SET); b.resize(n); if (n) fread(b.data(), 1, n, f); fclose(f); return b;
}

struct FakeHost : Host {
  JsonDocument doc; std::vector<std::string> log;
  bool loadPage(int idx, Page& out) override {
    for (JsonObjectConst p : doc.as<JsonArrayConst>()) if ((p["i"] | -1) == idx) { parsePage(p, out); return true; }
    return false;
  }
  void press(const std::string& pg, int i, bool lg) override { log.push_back("press " + pg + " " + std::to_string(i) + (lg ? " long" : "")); }
  void cmd(const std::string& n, const std::string& a) override { log.push_back("cmd " + n + " " + a); }
  void gesture(const char* g, const std::string&) override { log.push_back(std::string("gesture ") + g); }
  void pageView(const std::string& id) override { log.push_back("view " + id); }
  void click() override {}
  int rnd(int lo, int) override { return lo; }
};

static int fails = 0;
static void expect(bool ok, const char* what) { printf("%s %s\n", ok ? "ok  " : "FALHOU", what); if (!ok) fails++; }
static bool has(const FakeHost& h, const std::string& s) { for (auto& l : h.log) if (l.rfind(s, 0) == 0) return true; return false; }

int main(int argc, char** argv) {
  if (argc < 2) return 2;
  FakeHost H; std::vector<uint8_t> pj = readAll(std::string(argv[1]) + "/pages.json");
  if (deserializeJson(H.doc, (const char*)pj.data(), pj.size())) { printf("pages.json inválido\n"); return 1; }
  Assets A;
  BoardCfg c; c.loaded = true; c.transition = "slide"; c.saverOn = true; c.saverAfter = 1;
  for (JsonObjectConst p : H.doc.as<JsonArrayConst>()) { int i = p["i"] | -1; if (i >= 0 && i < 100) { PageInfo pi; pi.id = p["id"] | ""; c.pages.push_back(pi); } }
  Device d; d.begin(&H, &A); d.setConfig(c);
  uint32_t t = 1000;
  expect(d.page == 0 && !d.cur.hits.empty(), "abre na primeira página, com áreas de toque");
  const Hit h0 = d.cur.hits[0]; const int cx = h0.x + h0.w / 2, cy = h0.y + h0.h / 2;
  // toque curto
  d.onDown(cx, cy, t); d.tick(t += 40, 12); d.onUp(cx, cy, t += 40);
  expect(has(H, "press " + d.cur.id + " 0") && !has(H, "press " + d.cur.id + " 0 long"), "toque curto dispara o botão 0");
  // deslizar para a esquerda = próxima página
  H.log.clear(); d.onDown(250, 120, t); d.onMove(200, 120, t += 30); d.onMove(120, 120, t += 30); d.onUp(120, 120, t += 30);
  expect(d.page == 1 && has(H, "view "), "deslizar troca para a página seguinte");
  for (int k = 0; k < 10; k++) d.tick(t += 40, 12);
  // deslizar para a direita volta
  d.onDown(60, 120, t); d.onMove(200, 120, t += 30); d.onUp(200, 120, t += 30);
  expect(d.page == 0, "deslizar para o outro lado volta");
  for (int k = 0; k < 10; k++) d.tick(t += 40, 12);
  // menu de páginas: a barra do topo abre, o toque num quadro vai para a página, a barra de novo ou deslizar volta
  {
    auto tapAt = [&](int x, int y) { d.onDown(x, y, t); d.onUp(x, y, t += 40); for (int k = 0; k < 10; k++) d.tick(t += 40, 12); };
    const std::string home = d.cur.id;
    tapAt(160, 8); expect(d.inMenu() && truthy(d.local.get("cur." + home)), "a barra do topo abre o menu e marca a página atual");
    const Hit far = d.cur.hits[5]; tapAt(far.x + far.w / 2, far.y + far.h / 2);
    expect(d.cur.id == far.p && !d.inMenu(), "um toque no menu abre a página escolhida");
    const std::string there = d.cur.id;
    tapAt(160, 8); expect(d.inMenu() && truthy(d.local.get("cur." + there)) && !truthy(d.local.get("cur." + home)), "o menu marca só a página de onde veio");
    tapAt(160, 8); expect(d.cur.id == there, "a barra do topo no menu volta");
    tapAt(160, 8); H.log.clear(); d.onDown(160, 200, t); d.onMove(160, 120, t += 30); d.onUp(160, 100, t += 30);
    expect(d.cur.id == there && !has(H, "gesture"), "deslizar no menu volta");
    for (int k = 0; k < 10; k++) d.tick(t += 40, 12);
    d.gotoId(home, t); for (int k = 0; k < 10; k++) d.tick(t += 40, 12);
  }
  // gesto para cima
  H.log.clear(); d.onDown(160, 200, t); d.onMove(160, 120, t += 30); d.onUp(160, 100, t += 30);
  expect(has(H, "gesture up"), "arrastar para cima = gesto");
  // tela de descanso após 1 min sem toque, e o toque só acorda
  d.tick(t += 61000, 12);
  expect(d.saver, "tela de descanso liga sozinha");
  H.log.clear(); d.onDown(cx, cy, t); d.onUp(cx, cy, t += 40);
  expect(!d.saver && H.log.empty(), "toque na tela de descanso só acorda");
  // suspender a tela (gesto): entra na hora, mesmo com o descanso automático desligado, e o toque acorda na mesma página
  {
    const std::string at = d.cur.id; d.cfg.saverOn = false; d.gotoId(SPEC_SLEEP_ID, t); d.tick(t += 40, 12);
    expect(d.saver && d.cur.id == at, "suspender liga a tela de descanso na hora");
    H.log.clear(); d.onDown(cx, cy, t); d.onUp(cx, cy, t += 40); d.tick(t += 40, 12);
    expect(!d.saver && d.cur.id == at && H.log.empty(), "toque acorda da suspensão sem apertar nada"); d.cfg.saverOn = true;
  }
  // sem PC: nada dispara
  d.setOffline(true, "x"); d.setOffline(true, "y"); expect(d.local.get("off.msg")->s == "y", "o recado da tela sem PC se atualiza"); H.log.clear(); d.onDown(cx, cy, t); d.onUp(cx, cy, t += 40);
  expect(H.log.empty(), "sem PC os toques não vão para o PC");
  // sem PC: o botão Ligar o PC chama o comando local
  if (!d.offlinePg.hits.empty()) {
    const Hit& hw = d.offlinePg.hits[0]; H.log.clear(); d.onDown(hw.x + 4, hw.y + 4, t); d.onUp(hw.x + 4, hw.y + 4, t += 40);
    expect(has(H, "cmd pc:wake"), "sem PC o botão Ligar o PC dispara pc:wake");
  } else printf("(tela sem PC sem botão: pulado)\n");
  d.tick(t += 1000, 12);
  expect(d.local.get("off.since") != nullptr, "sem PC mostra há quanto tempo");
  // tela de descanso também sem o PC
  d.tick(t += 61000, 12);
  expect(d.saver, "tela de descanso liga sem o PC");
  d.onDown(10, 10, t); d.onUp(10, 10, t += 40);
  expect(!d.saver, "toque acorda e volta para a tela sem PC");
  d.setOffline(false, "");
  // toque longo em botão com ação de segurar
  int lg = -1; for (size_t k = 0; k < d.cur.hits.size(); k++) if (d.cur.hits[k].lg) { lg = (int)k; break; }
  if (lg >= 0) {
    const Hit& hl = d.cur.hits[lg]; H.log.clear();
    d.onDown(hl.x + 3, hl.y + 3, t); d.tick(t += SPEC_LONG_MS + 10, 12); d.onUp(hl.x + 3, hl.y + 3, t += 20);
    expect(has(H, "press " + d.cur.id + " " + std::to_string(hl.i) + " long") && H.log.size() == 1, "segurar dispara só a ação longa");
  } else printf("(sem botão com toque longo na página 0: pulado)\n");

  // agenda de brilho: o primeiro horário que valer manda; 22:00-07:00 só de segunda a sexta conta pelo dia em que começa
  {
    JsonDocument j; deserializeJson(j, "{\"pages\":[{\"id\":\"a\"}],\"board\":{\"brightness\":80,\"sched\":{\"on\":true,\"items\":["
      "{\"from\":1320,\"to\":420,\"level\":15,\"days\":62},{\"from\":720,\"to\":840,\"level\":100,\"days\":127}]}}}");
    BoardCfg s; s.parse(j.as<JsonObjectConst>()); Device e; e.cfg = s;
    auto at = [&](int h, int m, int wd) { e.setClock(h * 60 + m, wd); return e.level(); };
    expect(at(10, 0, 3) == 80, "agenda: fora dos horários vale o brilho normal");
    expect(at(23, 0, 3) == 15, "agenda: quarta 23:00 escurece");
    expect(at(6, 59, 4) == 15, "agenda: quinta 06:59 ainda escuro (começou na quarta)");
    expect(at(7, 0, 4) == 80, "agenda: 07:00 volta ao normal");
    expect(at(23, 0, 6) == 80, "agenda: sábado à noite não escurece");
    expect(at(2, 0, 6) == 15, "agenda: sábado 02:00 escuro (começou na sexta)");
    expect(at(12, 30, 0) == 100, "agenda: horário mais claro que o normal");
    JsonDocument k; deserializeJson(k, "{\"pages\":[{\"id\":\"a\"}],\"board\":{\"brightness\":80,\"night\":{\"on\":true,\"from\":22,\"to\":7,\"level\":20}}}");
    BoardCfg o; o.parse(k.as<JsonObjectConst>()); e.cfg = o;
    expect(at(23, 0, 2) == 20 && at(12, 0, 2) == 80, "agenda: modo noturno antigo ainda funciona");
  }
  // relógio quicando: nunca sai da tela, bate nas quatro bordas, troca de cor e o redesenho parcial fica igual ao da tela toda
  {
    const std::string dir = argv[1]; const std::vector<uint8_t> pack = readAll(dir + "/pack.bin"), vj = readAll(dir + "/vals.json"), sj = readAll(dir + "/saver.json");
    JsonDocument sd, vd; deserializeJson(sd, (const char*)sj.data(), sj.size()); deserializeJson(vd, (const char*)vj.data(), vj.size());
    JsonDocument cj; deserializeJson(cj, "{\"pages\":[{\"id\":\"a\"}],\"saver\":{\"on\":true,\"mode\":\"clock\",\"move\":\"bounce\",\"speed\":10,\"hue\":true}}"); cj["saver"]["col"] = sd["col"];
    Assets P; expect(P.load(pack.data(), (uint32_t)pack.size()), "quicando: pacote de fontes carregado");
    BoardCfg b; b.parse(cj.as<JsonObjectConst>()); Device e; e.begin(&H, &P); e.vals.merge(vd.as<JsonObjectConst>()); e.setConfig(b);
    rz::Box box = { 0, 0, 0, 0 }; ValView vv; vv.L[0] = &e.vals; rz::moveBox(e.saverPg.items, vv, P, box);
    expect(box.x == (sd["box"]["x"] | -1) && box.y == (sd["box"]["y"] | -1) && box.w == (sd["box"]["w"] | -1) && box.h == (sd["box"]["h"] | -1), "quicando: a caixa do relógio é igual à do simulador");
    std::vector<uint16_t> scr(SPEC_W * SPEC_H, 0xFFFF), full(SPEC_W * SPEC_H), tmp(SPEC_W * SPEC_H), sb(SPEC_W * SPEC_H);
    auto drawFull = [&](std::vector<uint16_t>& o, uint32_t now) { Frame F(SPEC_W, SPEC_H, o.data()); F.clear(0); e.renderStrip(F, 0, tmp.data(), now); };
    int left = 0, right = 0, top = 0, bottom = 0, bad = 0, out = 0, parts = 0, fulls = 0, colors = 0; int32_t lastC = -2; uint32_t n = 5000;
    e.sleepNow();
    for (int k = 0; k < 3000; k++, n += 17) {
      if (k % 59 == 0) { e.vals.setStr("time.hms12", k % 118 ? "11:11:11" : "10:08:48"); e.valsChanged(); }   // a largura do texto muda no meio do caminho
      if (!e.tick(n, 12)) continue;
      if (e.partial) {
        parts++; const rz::Box& p = e.part; const int rows = SPEC_W * 20 / p.w;
        for (int y0 = p.y; y0 < p.y + p.h; y0 += rows) {
          const int h = rows < p.y + p.h - y0 ? rows : p.y + p.h - y0; Frame F(p.w, h, sb.data()); F.clear(0); e.renderStrip(F, y0, tmp.data(), n, p.x);
          for (int y = 0; y < h; y++) for (int x = 0; x < p.w; x++) scr[(y0 + y) * SPEC_W + p.x + x] = sb[y * p.w + x];
        }
      } else { fulls++; drawFull(scr, n); }
      drawFull(full, n); if (full != scr) bad++;
      rz::moveBox(e.saverPg.items, vv, P, box); const int x = box.x + e.local.get("ss.dx")->n, y = box.y + e.local.get("ss.dy")->n;
      if (x < 0 || y < 0 || x + box.w > SPEC_W || y + box.h > SPEC_H) out++;
      left += x == 0; top += y == 0; right += x + box.w == SPEC_W; bottom += y + box.h == SPEC_H;
      for (const Item& it : e.saverPg.items) if (it.k == 't') { if (it.c != lastC) { colors++; lastC = it.c; } break; }
    }
    expect(left && right && top && bottom, "quicando: bate nas quatro bordas");
    expect(!out, "quicando: nunca sai da tela");
    expect(!bad && parts > 1000 && fulls == 1, "quicando: o redesenho parcial fica igual ao da tela toda");
    expect(colors > 4, "quicando: troca de cor a cada batida");
    printf("     (%d parciais, %d completos, %d cores)\n", parts, fulls, colors);
  }
  printf(fails ? "%d falha(s)\n" : "tudo certo\n", fails);
  return fails ? 1 : 0;
}
