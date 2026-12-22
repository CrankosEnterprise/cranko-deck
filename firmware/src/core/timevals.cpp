// Cranko Deck - hora e clima (textos em UTF-8 iguais aos de shared/esp/values.js)
#include "timevals.h"
#include <stdio.h>
#include <math.h>

static const char* DAYS[] = { "dom", "seg", "ter", "qua", "qui", "sex", "s\xC3\xA1" "b" };
static const char* DAYS_LONG[] = { "Domingo", "Segunda-feira", "Ter\xC3\xA7" "a-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "S\xC3\xA1" "bado" };
static const char* MONTHS[] = { "janeiro", "fevereiro", "mar\xC3\xA7" "o", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro" };
static const char* MON3[] = { "jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez" };

void timeVals(const TimeParts& t, Vals& o) {
  char b[48];
  const int h12 = t.h % 12 ? t.h % 12 : 12;
  snprintf(b, sizeof b, "%02d:%02d", t.h, t.mi); const std::string hm = b;
  o.setStr("time.hm", hm);
  snprintf(b, sizeof b, "%s:%02d", hm.c_str(), t.s); o.setStr("time.hms", b);
  snprintf(b, sizeof b, "%02d", t.s); o.setStr("time.s", b);
  snprintf(b, sizeof b, "%d:%02d", h12, t.mi); o.setStr("time.hm12", b);
  snprintf(b, sizeof b, "%d:%02d:%02d", h12, t.mi, t.s); o.setStr("time.hms12", b);
  o.setStr("time.ampm", t.h < 12 ? "AM" : "PM");
  o.setStr("time.dow", DAYS_LONG[t.dow % 7]);
  snprintf(b, sizeof b, "%d de %s", t.d, MONTHS[t.mo % 12]); o.setStr("time.dm", b);
  snprintf(b, sizeof b, "%s, %d %s", DAYS[t.dow % 7], t.d, MON3[t.mo % 12]); o.setStr("time.date", b);
  o.setNum("time.ah", (t.h % 12) * 30 + (t.mi >> 1)); o.setNum("time.am", t.mi * 6 + t.s / 10); o.setNum("time.as", t.s * 6);
}

void noTimeVals(Vals& o) {
  for (const char* k : { "time.hm", "time.hm12" }) o.setStr(k, "--:--");
  for (const char* k : { "time.hms", "time.hms12" }) o.setStr(k, "--:--:--");
  o.setStr("time.dow", "Sem hora"); o.setStr("time.dm", "sem data"); o.setStr("time.date", "sem data");
}

const char* wxKind(int code, bool isDay) {
  const char* k = "cloudy";
  if (code == 0 || code == 1) k = "clear"; else if (code == 2) k = "partly"; else if (code == 3) k = "cloudy";
  else if (code == 45 || code == 48) k = "fog"; else if (code >= 51 && code <= 57) k = "drizzle";
  else if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) k = "rain";
  else if ((code >= 71 && code <= 77) || code == 85 || code == 86) k = "snow"; else if (code >= 95) k = "storm";
  if (!isDay) { if (k[0] == 'c' && k[1] == 'l') return "clear-n"; if (k[0] == 'p') return "partly-n"; }
  return k;
}

const char* wxText(int code) {
  switch (code) {
    case 0: return "C\xC3\xA9u limpo"; case 1: return "Quase limpo"; case 2: return "Parcialmente nublado"; case 3: return "Nublado";
    case 45: case 48: return "Neblina"; case 51: return "Garoa fraca"; case 53: return "Garoa"; case 55: return "Garoa forte";
    case 61: return "Chuva fraca"; case 63: return "Chuva"; case 65: return "Chuva forte";
    case 71: return "Neve fraca"; case 73: return "Neve"; case 75: return "Neve forte";
    case 80: return "Pancadas de chuva"; case 81: return "Pancadas fortes"; case 82: return "Pancadas violentas";
    case 95: return "Trovoada"; case 96: case 99: return "Trovoada c/ granizo";
    default: return "Tempo";
  }
}

int dowOf(int y, int m, int d) {   // Sakamoto
  static const int T[] = { 0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4 };
  if (m < 3) y -= 1;
  return (y + y / 4 - y / 100 + y / 400 + T[(m - 1) % 12] + d) % 7;
}
const char* dayShortCap(int dow) {
  static const char* D[] = { "Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "S\xC3\xA1" "b" };
  return D[((dow % 7) + 7) % 7];
}

std::string degTxt(double v) { char b[16]; snprintf(b, sizeof b, "%ld\xC2\xB0", (long)floor(v + 0.5)); return b; }
