'use strict';
// Grava o firmware do Cranko Deck na placa pelo cabo USB, usando o esptool oficial da Espressif (sem Arduino IDE)
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');

const ESPTOOL_URL = 'https://github.com/espressif/esptool/releases/download/v4.8.1/esptool-v4.8.1-win64.zip';

function findExe(dir, depth) {
  if (depth < 0 || !fs.existsSync(dir)) return '';
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name.toLowerCase() === 'esptool.exe') return p;
    if (e.isDirectory()) { const r = findExe(p, depth - 1); if (r) return r; }
  }
  return '';
}

class Flasher {
  constructor({ candidates, toolsDir, firmwareDirs }) { this.candidates = candidates; this.toolsDir = toolsDir; this.firmwareDirs = firmwareDirs; this.state = { running: false, pct: 0, msg: '', ok: null, log: [] }; }
  esptool() {
    for (const c of this.candidates) { const r = findExe(c, 2); if (r) return r; }
    return '';
  }
  // binários do firmware (gerados por `npm run fw:build`): manifest.json diz o que vai em cada endereço.
  // Vêm do instalador ou do botão Atualizar (assets/firmware): fica o mais novo. O esptool não lê de dentro do app.asar.
  firmware() {
    let best = null;
    const newer = (a, b) => a.version - b.version || (Date.parse(a.built) || 0) - (Date.parse(b.built) || 0);
    for (const d of this.firmwareDirs) {
      if (/\.asar([\\/]|$)/i.test(d)) continue;
      try { const m = JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'), 'utf8')); if (m.parts.every((p) => fs.existsSync(path.join(d, p.file))) && (!best || newer(m, best.manifest) > 0)) best = { dir: d, manifest: m }; } catch (_) { /* */ }
    }
    return best;
  }
  info() { const fw = this.firmware(); return { esptool: !!this.esptool(), firmware: fw ? { version: fw.manifest.version, built: fw.manifest.built } : null, state: this.state }; }

  download() {
    const dest = path.join(this.toolsDir, 'esptool'); fs.mkdirSync(dest, { recursive: true });
    const zip = path.join(dest, 'esptool.zip');
    return new Promise((resolve, reject) => {
      const get = (url, hops) => https.get(url, { headers: { 'User-Agent': 'cranko-deck' } }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 6) { res.resume(); return get(res.headers.location, hops + 1); }
        if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
        const ws = fs.createWriteStream(zip); res.pipe(ws);
        ws.on('finish', () => {
          execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', "Expand-Archive -Force -LiteralPath '" + zip + "' -DestinationPath '" + dest + "'"], { windowsHide: true, timeout: 120000 }, () => {
            try { fs.unlinkSync(zip); } catch (_) { /* */ }
            const exe = findExe(dest, 2); if (exe) resolve(exe); else reject(new Error('Não achei o esptool.exe no arquivo baixado'));
          });
        });
        ws.on('error', reject);
      }).on('error', reject);
      get(ESPTOOL_URL, 0);
    });
  }

  flash(port, onProgress) {
    const exe = this.esptool(); const fw = this.firmware();
    if (!exe) return Promise.resolve({ ok: false, error: 'Falta o esptool: clique em Baixar esptool' });
    if (!fw) return Promise.resolve({ ok: false, error: 'Firmware não encontrado (rode npm run fw:build)' });
    if (!port) return Promise.resolve({ ok: false, error: 'Escolha a porta COM da placa' });
    if (this.state.running) return Promise.resolve({ ok: false, error: 'Já está gravando' });
    const args = ['--chip', 'esp32', '--port', port, '--baud', '921600', '--before', 'default_reset', '--after', 'hard_reset', 'write_flash', '-z'];
    for (const p of fw.manifest.parts) args.push(p.offset, path.join(fw.dir, p.file));
    this.state = { running: true, pct: 0, msg: 'Conectando à placa…', ok: null, log: [] };
    return new Promise((resolve) => {
      let out = '';
      const c = spawn(exe, args, { windowsHide: true });
      const take = (d) => {
        const s = String(d); out += s;
        for (const line of s.split(/\r|\n/)) {
          const l = line.trim(); if (!l) continue;
          this.state.log.push(l); if (this.state.log.length > 80) this.state.log.shift();
          const m = /\((\d+)\s*%\)/.exec(l); if (m) { this.state.pct = Number(m[1]); this.state.msg = 'Gravando… ' + m[1] + '%'; }
          else if (/Connecting/.test(l)) this.state.msg = 'Conectando à placa…';
          else if (/Erasing|Compressed/.test(l)) this.state.msg = 'Preparando a memória…';
          else if (/Hard resetting/.test(l)) this.state.msg = 'Reiniciando a placa…';
          if (onProgress) onProgress(this.state);
        }
      };
      c.stdout.on('data', take); c.stderr.on('data', take);
      c.on('error', (e) => { this.state = Object.assign(this.state, { running: false, ok: false, msg: e.message }); resolve({ ok: false, error: e.message }); });
      c.on('close', (code) => {
        const ok = code === 0;
        let err = '';
        if (!ok) err = /Failed to connect|No serial data/i.test(out) ? 'A placa não respondeu: segure o botão BOOT, clique em Gravar e solte quando aparecer "Conectando"' : /could not open port|PermissionError|Access is denied/i.test(out) ? 'Porta ocupada: feche o Monitor Serial/Arduino IDE' : 'O esptool falhou (código ' + code + ')';
        this.state = Object.assign(this.state, { running: false, ok, pct: ok ? 100 : this.state.pct, msg: ok ? 'Firmware gravado!' : err });
        resolve(ok ? { ok: true } : { ok: false, error: err });
      });
    });
  }
}

module.exports = { Flasher, ESPTOOL_URL };
