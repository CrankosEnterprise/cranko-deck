// Cranko Deck - valores calculados na própria placa: hora (igual a timeVals() de shared/esp/values.js)
// e clima direto da internet no modo sem PC (mesmas chaves e textos de ValueBook.weather).
#pragma once
#include <stdint.h>
#include "model.h"

struct TimeParts { int mo, d, h, mi, s, dow; };   // mo 0-11, dow 0 = domingo
void timeVals(const TimeParts& t, Vals& out);
void noTimeVals(Vals& out);                       // ainda sem hora certa: "--:--" em vez de nada

const char* wxKind(int code, bool isDay);
const char* wxText(int code);
std::string degTxt(double v);                     // "21°"
int dowOf(int y, int m, int d);                   // dia da semana (0 = domingo); m 1-12
const char* dayShortCap(int dow);                 // "Seg", "Sáb"
