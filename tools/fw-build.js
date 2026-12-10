#!/usr/bin/env node
'use strict';
// Compila o firmware da placa (PlatformIO) e copia os binários para firmware-dist/, de onde o app grava a placa.
// Uso: npm run fw:build      (precisa do PlatformIO: https://platformio.org/install/cli)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const FW = path.join(ROOT, 'firmware');
const DIST = path.join(ROOT, 'firmware-dist');
const ENV = 'cyd28';

function findPio() {
  const home = os.homedir();
  const cands = ['pio', 'platformio',
    path.join(home, '.platformio', 'penv', 'Scripts', 'pio.exe'), path.join(home, '.platformio', 'penv', 'bin', 'pio')];
  for (const c of cands) { const r = spawnSync(c, ['--version'], { stdio: 'ignore' }); if (r.status === 0) return c; }
  return null;
}

// 1) constantes da tela/protocolo
require('./gen-spec-header');

// 2) compila
const pio = findPio();
if (!pio) {
  console.error('\nPlatformIO não encontrado. Instale com:\n  pip install platformio\n(ou a extensão PlatformIO no VS Code) e rode de novo.');
  process.exit(2);
}
console.log('compilando com', pio, '…');
const r = spawnSync(pio, ['run', '-d', FW, '-e', ENV], { stdio: 'inherit' });
if (r.status !== 0) { console.error('\na compilação falhou'); process.exit(r.status || 1); }

// 3) copia os binários e escreve o manifesto lido por src/esp/flasher.js
const build = path.join(FW, '.pio', 'build', ENV);
const parts = [{ offset: '0x1000', file: 'bootloader.bin' }, { offset: '0x8000', file: 'partitions.bin' }, { offset: '0x10000', file: 'firmware.bin' }];
fs.mkdirSync(DIST, { recursive: true });
for (const p of parts) {
  const src = path.join(build, p.file);
  if (!fs.existsSync(src)) { console.error('faltou', src); process.exit(1); }
  fs.copyFileSync(src, path.join(DIST, p.file));
}
const SPEC = require('../shared/esp/spec');
const manifest = { version: SPEC.FW_VERSION, built: new Date().toISOString(), board: 'ESP32-2432S028R', parts };
fs.writeFileSync(path.join(DIST, 'manifest.json'), JSON.stringify(manifest, null, 2));
const kb = Math.round(fs.statSync(path.join(DIST, 'firmware.bin')).size / 1024);
console.log('\nfirmware v' + SPEC.FW_VERSION + ' pronto em firmware-dist/ (' + kb + ' KB). Grave pela aba Placa ESP32 > Conexão.');
