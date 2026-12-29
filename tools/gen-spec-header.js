#!/usr/bin/env node
'use strict';
// Gera firmware/include/spec.h a partir de shared/esp/spec.js (fonte única das constantes da tela e do protocolo).
// Uso: npm run spec:gen
const fs = require('fs');
const path = require('path');
const SPEC = require('../shared/esp/spec');

const L = [];
L.push('// GERADO por tools/gen-spec-header.js a partir de shared/esp/spec.js. Não edite à mão: rode `npm run spec:gen`.');
L.push('#pragma once');
L.push('#include <stdint.h>', '');
const num = (name, v) => L.push('#define ' + name + ' ' + v);
num('SPEC_W', SPEC.W); num('SPEC_H', SPEC.H);
num('SPEC_STATUS_H', SPEC.STATUS_H); num('SPEC_PAD', SPEC.PAD); num('SPEC_GAP', SPEC.GAP); num('SPEC_DOTS_H', SPEC.DOTS_H);
num('SPEC_FW_VERSION', SPEC.FW_VERSION); num('SPEC_BAUD', SPEC.BAUD); num('SPEC_COVER', SPEC.COVER); num('SPEC_IMG_SLOTS', SPEC.IMG_SLOTS);
num('SPEC_PACK_MAX', SPEC.PACK_MAX); num('SPEC_INTRO_MAX', SPEC.INTRO_MAX); num('SPEC_PAGE_MAX', SPEC.PAGE_MAX);
num('SPEC_MENU_ID', JSON.stringify(SPEC.MENU_ID)); num('SPEC_SLEEP_ID', JSON.stringify(SPEC.SLEEP_ID));
num('SPEC_LONG_MS', SPEC.LONG_MS); num('SPEC_DOUBLE_MS', SPEC.DOUBLE_MS); num('SPEC_SWIPE_PX', SPEC.SWIPE_PX);
num('SPEC_BOUNCE_PX', SPEC.BOUNCE_PX); num('SPEC_BOUNCE_MAX', SPEC.BOUNCE_MAX); num('SPEC_BOUNCE_COLORS', '{ ' + SPEC.BOUNCE_COLORS.map((c) => '0x' + c.slice(1)).join(', ') + ' }');
num('SPEC_MAX_FRAME', SPEC.MAX_FRAME); num('SPEC_FONTS', SPEC.FONTS.length);
L.push('');
L.push('// tipos de quadro do protocolo');
for (const [k, v] of Object.entries(SPEC.FRAME)) num('FR_' + k, '0x' + v.toString(16).toUpperCase().padStart(2, '0'));
L.push('');
fs.mkdirSync(path.join(__dirname, '..', 'firmware', 'include'), { recursive: true });
const out = path.join(__dirname, '..', 'firmware', 'include', 'spec.h');
fs.writeFileSync(out, L.join('\n') + '\n');
console.log('gerado', path.relative(process.cwd(), out));
