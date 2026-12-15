'use strict';
// PowerShell que fica aberto e responde uma linha por comando (mesmo padrão de src/pcmute.js)
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const nativeHelper = require('../native-helper');

class PsWorker extends EventEmitter {
  // native: modo do worker nativo equivalente (src/helper/cranko-helper.cs); usado no lugar do PowerShell quando está pronto
  constructor({ dir, name, script, timeoutMs, stream, native }) {
    super();
    this.dir = dir; this.name = name; this.script = script; this.native = native || ''; this.timeout = timeoutMs || 8000; this.stream = !!stream;
    this.child = null; this.buf = ''; this.waiting = []; this.chain = Promise.resolve(); this.error = '';
  }
  start() {
    if (this.child) return true;
    if (process.platform !== 'win32') { this.error = 'Só funciona no Windows'; return false; }
    let c;
    const nat = this.native && nativeHelper.spec(this.native);
    if (nat) {
      try { c = spawn(nat.file, nat.args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); } catch (_) { c = null; }
    }
    if (!c) {
      let file;
      try { fs.mkdirSync(this.dir, { recursive: true }); file = path.join(this.dir, this.name + '.ps1'); fs.writeFileSync(file, '﻿[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n' + this.script, 'utf8'); } catch (_) { this.error = 'Não consegui preparar ' + this.name; return false; }
      try { c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); }
      catch (_) { this.error = 'PowerShell indisponível'; return false; }
    }
    this.child = c; this.buf = '';
    c.stdout.on('data', (d) => this._data(String(d)));
    const gone = () => { if (this.child === c) { this.child = null; const w = this.waiting; this.waiting = []; w.forEach((x) => x(null)); this.emit('exit'); } };
    c.on('error', gone); c.on('exit', gone);
    return true;
  }
  _data(s) {
    this.buf += s; let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, ''); this.buf = this.buf.slice(i + 1);
      if (line === 'ready') { this.emit('ready'); continue; }
      if (this.stream) { this.emit('line', line); continue; }
      const w = this.waiting.shift(); if (w) w(line);
    }
  }
  // envia um comando e espera uma linha de resposta (enfileirado)
  cmd(text) {
    this.chain = this.chain.then(() => new Promise((resolve) => {
      if (!this.start()) return resolve(null);
      let done = false;
      const fin = (v) => { if (!done) { done = true; clearTimeout(tm); resolve(v); } };
      const tm = setTimeout(() => { const k = this.waiting.indexOf(fin); if (k >= 0) this.waiting.splice(k, 1); fin(null); }, this.timeout);
      this.waiting.push(fin);
      try { this.child.stdin.write(text + '\n'); } catch (_) { fin(null); }
    }));
    return this.chain;
  }
  stop() { const c = this.child; this.child = null; if (c) { try { c.stdin.end(); } catch (_) { /* */ } try { c.kill(); } catch (_) { /* */ } } }
}

module.exports = { PsWorker };
