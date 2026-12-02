'use strict';
// Captura do áudio do PC: janela oculta + barras de espectro para o celular
const EventEmitter = require('events');

class AudioCapture extends EventEmitter {
  // makeWindow(): cria a janela oculta (injetável nos testes) e devolve { destroy(), isDestroyed() }
  constructor({ makeWindow, want }) {
    super();
    this.makeWindow = makeWindow; this.want = want || (() => false);
    this.win = null; this.status = { ok: false, error: '', running: false };
    this.lastFrame = 0; this.cfg = { pcm: false };
  }
  update() {
    const w = !!this.want();
    if (w && !this.win) this.start(); else if (!w && this.win) this.stop();
  }
  start() {
    if (this.win) return;
    this.status = { ok: false, error: '', running: true };
    this.win = this.makeWindow();
    this.emit('status', this.status);
  }
  // recomeça a captura (ex.: o Windows trocou a saída de áudio padrão)
  restart() { if (!this.win) return; this.stop(); this.start(); }
  stop() {
    const w = this.win; this.win = null;
    this.status = { ok: false, error: '', running: false };
    try { if (w && !(w.isDestroyed && w.isDestroyed())) w.destroy(); } catch (_) { /* */ }
    this.emit('status', this.status);
  }
  // chamado pelo IPC; só aceita quadros válidos e limita a ~30 por segundo
  onFrame(arr) {
    if (!this.win || !Array.isArray(arr)) return;
    const now = Date.now(); if (now - this.lastFrame < 28) return; this.lastFrame = now;
    const b = arr.slice(0, 128).map((v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))));
    this.emit('frame', b);
  }
  // liga/desliga o envio do som inteiro (caixa de som); a janela de captura é avisada na hora
  setPcm(on) {
    on = !!on; if (this.cfg.pcm === on) return;
    this.cfg = { pcm: on };
    try { if (this.win && this.win.webContents && !(this.win.isDestroyed && this.win.isDestroyed())) this.win.webContents.send('audio:config', this.cfg); } catch (_) { /* */ }
  }
  // pedaço de áudio (PCM 16 bits estéreo); só aceita tamanho válido e só enquanto o envio está ligado
  onPcm(buf) {
    if (!this.win || !this.cfg.pcm) return;
    let b = null;
    if (Buffer.isBuffer(buf)) b = buf; else if (buf instanceof ArrayBuffer) b = Buffer.from(buf); else if (ArrayBuffer.isView(buf)) b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
    if (!b || b.length < 64 || b.length > 65536 || b.length % 4) return;
    this.emit('pcm', b);
  }
  onStatus(s) { this.status = { ok: !!s.ok, error: s.error || '', running: !!this.win }; this.emit('status', this.status); }
}

module.exports = { AudioCapture };
