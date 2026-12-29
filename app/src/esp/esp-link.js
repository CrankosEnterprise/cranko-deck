'use strict';
// Conexão com a placa ESP32: acha a porta, faz o "hello", envia pacote/config/valores e recebe toques.
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { T, encode, Decoder, json } = require('./protocol');
const { listPorts, SerialTransport, WifiServer } = require('./transports');
const SPEC = require('../../../shared/esp/spec');
const { fnv1a } = require('../../../shared/esp/pack');
const INTRO = require('../../../shared/esp/intro');

const CHUNK = 4096;
// motivo do último início da placa (esp_reset_reason): separa travamento de queda de energia no Diagnóstico
const RESET = { 1: 'energia ligada', 2: 'botão de reset', 3: 'reinício pedido', 4: 'travamento do firmware', 5: 'travamento (watchdog)', 6: 'travamento (watchdog)', 7: 'travamento (watchdog)', 9: 'queda de tensão no cabo' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// compara a chave sem vazar pelo tempo; chave vazia nunca vale
const keyOk = (got, want) => { const a = Buffer.from(String(got || '')); const b = Buffer.from(String(want || '')); return b.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b); };
// prova da chave no Wi-Fi (igual a hmacHex do firmware): a chave nunca trafega, só HMAC-SHA256 sobre um número de uso único
const proof = (key, msg) => crypto.createHmac('sha256', String(key)).update(msg).digest('hex');

// valores que as páginas aplicadas usam: "{chave}" nos textos e os campos que são a própria chave
function valRefs(pages) {
  const refs = new Set();
  const add = (s) => { if (typeof s !== 'string' || !s) return; refs.add(s); for (const m of s.matchAll(/\{([^}]+)\}/g)) refs.add(m[1]); };
  for (const p of pages) for (const x of (p.items || []).concat(p.hits || [])) { for (const k of ['v', 'if', 'nif', 's', 'dx', 'dy']) add(x[k]); if (x.alt) add(x.alt.v); }
  return refs;
}

class EspLink extends EventEmitter {
  constructor({ dir, getEsp, getLanKey, getWeatherPos }) {
    super();
    this.dir = dir; this.getEsp = getEsp; this.getLanKey = getLanKey; this.getWeatherPos = getWeatherPos || (() => ({}));
    this.t = null; this.dec = null; this.timer = null; this.wifi = new WifiServer();
    this.state = { status: 'off', via: '', port: '', fw: 0, error: '', progress: null, board: null, lastSeen: 0, noFwPorts: [] };
    this.sentVals = {}; this.chain = Promise.resolve(); this.acks = []; this.busy = false; this.paused = false; this.logs = [];
    this.wifi.on('connection', (t) => this._attach(t));
    this.wifi.on('error', (e) => { this.state.error = 'Wi-Fi: ' + (e.code === 'EADDRINUSE' ? 'porta em uso' : e.message); });
    this.noFwUntil = new Map();
  }

  // ---------- conteúdo salvo (o que foi "aplicado") ----------
  bundlePaths() { return { cfg: path.join(this.dir, 'board.json'), pack: path.join(this.dir, 'pack.bin') }; }
  loadBundle() {
    const p = this.bundlePaths();
    try { const board = JSON.parse(fs.readFileSync(p.cfg, 'utf8')); const pack = fs.readFileSync(p.pack); return { board, pack }; } catch (_) { return null; }
  }
  saveBundle(board, pack) {
    fs.mkdirSync(this.dir, { recursive: true }); const p = this.bundlePaths();
    fs.writeFileSync(p.pack + '.tmp', pack); fs.renameSync(p.pack + '.tmp', p.pack);
    fs.writeFileSync(p.cfg + '.tmp', JSON.stringify(board)); fs.renameSync(p.cfg + '.tmp', p.cfg);
  }
  // vídeos da placa (k = 'intro' abertura, 'susp' descanso): arquivos à parte, enviados só quando o hash da placa for diferente
  introPath(k) { return path.join(this.dir, (k === 'susp' ? 'susp' : 'intro') + '.bin'); }
  loadIntro(k) { try { const b = fs.readFileSync(this.introPath(k)); return INTRO.parse(b) ? b : null; } catch (_) { return null; } }
  saveIntro(buf, k) {
    fs.mkdirSync(this.dir, { recursive: true }); const p = this.introPath(k);
    if (!buf) { try { fs.unlinkSync(p); } catch (_) { /* */ } return; }
    fs.writeFileSync(p + '.tmp', buf); fs.renameSync(p + '.tmp', p);
  }
  applied() { const b = this.loadBundle(); return b ? { sig: b.board.sig || '', cfgHash: b.board.header.hash, packHash: b.board.packHash, packSize: b.pack.length, at: b.board.at || 0 } : null; }

  // monta o que vai para a placa a partir do layout gerado na interface
  makeBoard(layout, esp, packHash, sig) {
    const pos = this.getWeatherPos() || {};
    const header = {
      n: layout.pages.length, pages: layout.pages.map((p) => ({ id: p.id, name: p.name, hidden: p.hidden ? 1 : 0 })),
      accent: layout.accent, transition: esp.transition, board: esp.board, saver: Object.assign({}, esp.saver, { col: layout.saver.col || '' }),
      susp: { on: esp.susp && esp.susp.on && this.loadIntro('susp') ? 1 : 0, loop: esp.susp && esp.susp.loop ? 1 : 0 },
      intro: { on: esp.intro && esp.intro.on && this.loadIntro('intro') ? 1 : 0, boot: esp.intro && esp.intro.boot === false ? 0 : 1, pc: esp.intro && esp.intro.pc ? 1 : 0 },
      offline: { on: esp.offline.on ? 1 : 0, lat: pos.lat == null ? null : pos.lat, lon: pos.lon == null ? null : pos.lon, saver: esp.offline.saver === false ? 0 : 1, mac: esp.offline.wake === false ? '' : (esp.offline.mac || this.pcMac()) },
      pack: packHash
    };
    const pages = layout.pages.map((p, i) => ({ i, id: p.id, items: p.items, hits: p.hits }));
    pages.push({ i: 100, id: '__saver', items: layout.saver.items, hits: [] }, { i: 101, id: '__offline', items: layout.offline.items, hits: layout.offline.hits || [] });
    header.hash = fnv1a(Buffer.from(JSON.stringify([header, pages])));
    return { header, pages, packHash, sig, at: Date.now() };
  }

  // placa de rede deste PC (para a placa ligar o PC pela rede). Prefere a que está na mesma rede da placa,
  // depois a com cabo (o Wake-on-LAN quase sempre só funciona no cabo)
  pcMac() {
    const bip = (this.state.board && this.state.board.ip) || '';
    const list = [];
    for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
      for (const a of addrs || []) {
        if (a.family !== 'IPv4' || a.internal || !a.mac || a.mac === '00:00:00:00:00:00') continue;
        if (/virtual|vmware|vbox|hyper-v|vethernet|wsl|loopback|bluetooth|tailscale|zerotier|vpn/i.test(name)) continue;
        const same = bip && a.address.split('.').slice(0, 3).join('.') === bip.split('.').slice(0, 3).join('.');
        list.push({ mac: a.mac.toUpperCase(), score: (same ? 2 : 0) + (/wi-?fi|wlan|wireless/i.test(name) ? 0 : 1) });
      }
    }
    list.sort((a, b) => b.score - a.score);
    return list.length ? list[0].mac : '';
  }

  // ---------- ciclo de conexão ----------
  start() { if (!this.timer) { this.timer = setInterval(() => this.maintain().catch(() => { /* */ }), 2500); this.maintain().catch(() => { /* */ }); } }
  stop() { clearInterval(this.timer); this.timer = null; this.wifi.stop(); this._detach('off'); }
  async maintain() {
    const esp = this.getEsp();
    if (!esp.enabled) { this.wifi.stop(); if (this.t) this._detach('off'); this.state.status = 'off'; return; }
    if (esp.wifi.on && esp.transport !== 'serial') this.wifi.start(esp.wifi.tcpPort, 'Cranko Deck'); else this.wifi.stop();
    if (this.t || this.busy || this.paused || esp.transport === 'wifi') { if (!this.t && this.state.status !== 'connected') this.state.status = esp.wifi.on ? 'waiting' : 'searching'; return; }
    const ports = await listPorts();
    this.state.ports = ports;
    const now = Date.now();
    let cand = esp.port ? ports.filter((p) => p.path === esp.port) : ports.filter((p) => p.esp);
    cand = cand.filter((p) => !(this.noFwUntil.get(p.path) > now));
    if (!cand.length) { this.state.status = esp.wifi.on ? 'waiting' : 'searching'; this.state.via = ''; return; }
    const t = new SerialTransport(cand[0].path, SPEC.BAUD);
    this.busy = true; this.state.status = 'connecting'; this.state.port = cand[0].path;
    try { await t.open(); } catch (e) { this.busy = false; this.state.status = 'searching'; this.state.error = 'Não abri ' + cand[0].path + ': ' + (e.message || e); this.noFwUntil.set(cand[0].path, now + 8000); return; }
    this.busy = false;
    this._attach(t);
  }
  _attach(t) {
    if (this.t && this.t.kind === 'usb' && t.kind === 'wifi') { t.close(); return; }   // cabo tem prioridade
    // uma placa no Wi-Fi que está respondendo não é derrubada por outra conexão da rede (que ainda nem provou a chave)
    if (this.t && this.t.kind === 'wifi' && t.kind === 'wifi' && this.state.status === 'connected' && Date.now() - this.state.lastSeen < 8000) { t.close(); return; }
    if (this.t) this._detach('switch');
    this.t = t; this.dec = new Decoder(); this.sentVals = {}; this.state.via = t.kind; this.state.port = t.path; this.state.status = 'connecting'; this.state.error = '';
    this.dec.on('frame', (f) => this._frame(f));
    this.dec.on('noise', (b) => { const s = b.toString('latin1').replace(/[^\x20-\x7E\r\n]/g, '').trim(); if (s) this._log('placa: ' + s.slice(0, 200)); });
    t.on('data', (d) => { if (this.t !== t) return; this.state.lastSeen = Date.now(); this.dec.feed(d); });
    t.on('close', () => { if (this.t === t) this._detach('closed'); });
    t.on('error', () => { if (this.t === t) this._detach('error'); });
    this.nonce = crypto.randomBytes(16).toString('hex');
    const hello = () => this._send(T.HELLO, { pc: 1, v: SPEC.FW_VERSION, n: this.nonce });
    if (t.kind === 'usb') {
      // pede a velocidade mais segura e repete o "hello": uma resposta perdida não pode virar "placa sem firmware".
      // Firmware antigo não conhece o pedido: se não responder, a próxima tentativa fica na velocidade padrão
      if (!this.baseBaud) {
        this._send(T.BAUD, { baud: SPEC.BAUD_RUN });
        this.chain = this.chain.then(() => sleep(80)).then(() => (this.t === t ? t.setBaud(SPEC.BAUD_RUN) : false)).then(() => sleep(40));
      }
      hello();
      const again = setInterval(() => { if (this.t === t && this.state.status === 'connecting') hello(); else clearInterval(again); }, 700);
    } else hello();
    const tm = setTimeout(() => {
      if (this.t === t && this.state.status === 'connecting') {
        this._log('sem resposta em ' + t.path + ' (firmware do Cranko Deck instalado?)');
        if (t.kind === 'usb') { this.baseBaud = !this.baseBaud; this.state.noFwPorts = Array.from(new Set(this.state.noFwPorts.concat(t.path))); this.noFwUntil.set(t.path, Date.now() + 12000); }
        this._detach('nofw');
      }
    }, 3500);
    this.watch = setInterval(() => { if (this.t === t && this.state.status === 'connected' && Date.now() - this.state.lastSeen > 8000 && !this.syncing) { this._log('placa parou de responder'); this._detach('timeout'); } }, 2000);
    t.once('close', () => clearTimeout(tm));
  }
  _detach(why) {
    clearInterval(this.watch);
    const t = this.t; this.t = null; this.dec = null; if (t) t.close();
    const was = this.state.status === 'connected';
    this.state.status = why === 'nofw' ? 'nofw' : (why === 'off' ? 'off' : 'searching'); this.state.via = '';
    const w = this.acks; this.acks = []; w.forEach((a) => a.done({ ok: false, e: 'desconectou' }));
    if (was) this.emit('disconnected');
  }
  _log(s) { this.logs.unshift({ t: Date.now(), s }); if (this.logs.length > 60) this.logs.pop(); }
  _raw(type, payload) { const t = this.t; if (!t) return Promise.resolve(false); return t.write(encode(type, payload)); }
  _send(type, payload) { this.chain = this.chain.then(() => this._raw(type, payload)).catch(() => false); return this.chain; }
  _waitAck(type, ms) {
    return new Promise((resolve) => {
      const a = { type, done: (r) => { clearTimeout(a.tm); const k = this.acks.indexOf(a); if (k >= 0) this.acks.splice(k, 1); resolve(r); } };
      a.tm = setTimeout(() => a.done({ ok: false, e: 'a placa não confirmou' }), ms);
      this.acks.push(a);
    });
  }

  // ---------- quadros recebidos ----------
  _frame(f) {
    const p = () => json(f.payload) || {};
    // antes do "hello" aceito (no Wi-Fi, com a chave certa) nenhum toque ou comando vale: qualquer aparelho da rede pode abrir a porta TCP
    if (f.type !== T.HELLO && f.type !== T.PING && f.type !== T.LOG && this.state.status !== 'connected') return;
    switch (f.type) {
      case T.HELLO: {
        const h = p(); const esp = this.getEsp();
        if (this.t && this.t.kind === 'usb' && this.state.status === 'connected') return;   // resposta a um "hello" repetido
        if (this.t && this.t.kind === 'wifi') {
          // a placa prova que tem a chave; depois o PC prova o mesmo respondendo ao desafio dela (só então ela aceita comandos)
          const key = this.getLanKey();
          if (!key || !this.nonce || !keyOk(h.a, proof(key, 'board:' + this.nonce)) || !/^[0-9a-f]{16,64}$/.test(String(h.n || ''))) { this._log('placa no Wi-Fi com chave errada: reenvie o Wi-Fi pelo cabo'); this._detach('auth'); return; }
          this.nonce = '';
          this._send(T.AUTH, { a: proof(key, 'pc:' + h.n) });
        }
        this.state.board = { fw: h.fw | 0, pack: h.pack >>> 0, cfg: h.cfg >>> 0, intro: h.intro == null ? null : h.intro >>> 0, susp: h.susp == null ? null : h.susp >>> 0, w: h.w, h: h.h, page: h.page || '', ip: h.ip || '', rssi: h.rssi, heap: h.heap, mac: h.mac || '' };
        this.state.fw = h.fw | 0; this.state.status = 'connected'; this.state.lastSeen = Date.now();
        if (this.t && this.t.kind === 'usb') this.noFwUntil.delete(this.t.path);
        this._log('placa conectada (' + (this.t ? this.t.kind : '') + ', firmware v' + h.fw + ')');
        if (h.rst != null) this._log('placa ligada há ' + (h.up | 0) + ' s, último início: ' + (RESET[h.rst] || 'código ' + h.rst) + ' · memória livre ' + Math.round(h.heap / 1024) + ' KB (mínimo ' + Math.round(h.min / 1024) + ', maior bloco ' + Math.round(h.blk / 1024) + ')');
        this.sendTime(); this.sync().catch(() => { /* */ });
        this.emit('connected', this.state.board, esp);
        break;
      }
      case T.PRESS: this.emit('press', p()); break;
      case T.CMD: this.emit('cmd', p()); break;
      case T.GESTURE: this.emit('gesture', p()); break;
      case T.PAGEVIEW: this.emit('pageview', p().id); break;
      case T.PING: this._send(T.PONG, null); break;
      case T.LOG: this._log('placa: ' + f.payload.toString('utf8').slice(0, 300)); break;
      case T.ACK: {
        const a = p();
        // a placa ficou sem memória para isto: esquece que mandou, para mandar de novo
        if (a.ok === false && a.t === T.VALS) { this.sentVals = {}; this._log('placa sem memória para os valores: reenviando'); }
        if (a.ok === false && a.t === T.COVER) { this._log('placa sem memória para uma capa'); this.emit('cover-failed', a.k); }
        const w = this.acks.find((x) => x.type === a.t); if (w) w.done(a); break; }
      default:
    }
  }

  // ---------- envio ----------
  sendTime() {
    const now = new Date();
    this._send(T.TIME, { epoch: Math.floor(now.getTime() / 1000), tz: -now.getTimezoneOffset() });
  }
  async sync(force) {
    if (this.state.status !== 'connected' || this.syncing) return { ok: false, error: 'Placa não conectada' };
    const b = this.loadBundle(); if (!b) { this.toast('Abra o Cranko Deck e clique em Aplicar', true); return { ok: false, error: 'Nada aplicado ainda' }; }
    this.refs = valRefs(b.board.pages);
    this.syncing = true;
    try {
      const bd = this.state.board || {};
      if (force || bd.pack !== b.board.packHash) { const r = await this.sendPack(b.pack, b.board.packHash); if (!r.ok) return r; bd.pack = b.board.packHash; }
      if (force || bd.cfg !== b.board.header.hash) { const r = await this.sendConfig(b.board); if (!r.ok) return r; bd.cfg = b.board.header.hash; }
      // vídeos: firmware antigo não informa (null) e não recebe; o descanso vai antes para liberar espaço se a abertura cresceu
      for (const k of ['susp', 'intro']) {
        if (bd[k] == null) continue;
        const v = this.loadIntro(k); const vh = v ? INTRO.parse(v).hash : 0;
        if (force ? !!(v || bd[k]) : bd[k] !== vh) { const r = await this.sendIntro(v, k); if (!r.ok) return r; bd[k] = vh; }
      }
      this.sentVals = {}; this.emit('need-vals');
      return { ok: true };
    } finally { this.syncing = false; this.state.progress = null; }
  }
  async sendPack(pack, hash) {
    if (pack.length > SPEC.PACK_MAX) return { ok: false, error: 'Pacote grande demais (' + Math.round(pack.length / 1024) + ' KB)' };
    this.state.progress = { what: 'Gravando ícones e fontes', done: 0, total: pack.length };
    this._send(T.PACK_BEGIN, { size: pack.length, hash });
    let r = await this._waitAck(T.PACK_BEGIN, 40000); if (!r.ok) return { ok: false, error: 'Pacote: ' + (r.e || 'falhou') };
    for (let off = 0; off < pack.length; off += CHUNK) {
      const part = pack.subarray(off, Math.min(pack.length, off + CHUNK)); const buf = Buffer.alloc(4 + part.length); buf.writeUInt32LE(off, 0); part.copy(buf, 4);
      this._send(T.PACK_DATA, buf);
      r = await this._waitAck(T.PACK_DATA, 6000); if (!r.ok) return { ok: false, error: 'Pacote: ' + (r.e || 'falhou') + ' em ' + off };
      this.state.progress.done = off + part.length; this.state.lastSeen = Date.now();
    }
    this._send(T.PACK_END, { hash });
    r = await this._waitAck(T.PACK_END, 15000);
    return r.ok ? { ok: true } : { ok: false, error: 'Pacote: ' + (r.e || 'conferência falhou') };
  }
  async sendIntro(buf, k) {
    k = k === 'susp' ? 'susp' : 'intro'; const what = k === 'susp' ? 'Vídeo de descanso' : 'Abertura';
    if (!buf) {   // apagar
      this._send(T.INTRO_BEGIN, { k, size: 0 }); const r = await this._waitAck(T.INTRO_BEGIN, 8000);
      return r.ok ? { ok: true } : { ok: false, error: what + ': ' + (r.e || 'falhou') };
    }
    if (buf.length > SPEC.INTRO_MAX) return { ok: false, error: what + ' grande demais (' + Math.round(buf.length / 1024) + ' KB)' };
    const hash = INTRO.parse(buf).hash;
    this.state.progress = { what: k === 'susp' ? 'Gravando o vídeo de descanso' : 'Gravando a abertura', done: 0, total: buf.length };
    this._send(T.INTRO_BEGIN, { k, size: buf.length, hash });
    let r = await this._waitAck(T.INTRO_BEGIN, 15000); if (!r.ok) return { ok: false, error: what + ': ' + (r.e || 'falhou') };
    for (let off = 0; off < buf.length; off += CHUNK) {
      const part = buf.subarray(off, Math.min(buf.length, off + CHUNK)); const b = Buffer.alloc(4 + part.length); b.writeUInt32LE(off, 0); part.copy(b, 4);
      this._send(T.INTRO_DATA, b);
      r = await this._waitAck(T.INTRO_DATA, 8000); if (!r.ok) return { ok: false, error: what + ': ' + (r.e || 'falhou') + ' em ' + off };
      this.state.progress.done = off + part.length; this.state.lastSeen = Date.now();
    }
    this._send(T.INTRO_END, { hash });
    r = await this._waitAck(T.INTRO_END, 20000);
    return r.ok ? { ok: true } : { ok: false, error: what + ': ' + (r.e || 'conferência falhou') };
  }
  playIntro(k) {
    k = k === 'susp' ? 'susp' : 'intro';
    if (this.state.status !== 'connected') return { ok: false, error: 'Placa não conectada' };
    if (!this.state.board || this.state.board[k] == null) return { ok: false, error: 'Atualize o firmware da placa (Conexão) para usar ' + (k === 'susp' ? 'o vídeo de descanso' : 'a abertura') };
    if (this.syncing) return { ok: false, error: 'A placa está recebendo dados, espere terminar' };
    this._send(T.INTRO_PLAY, { k }); return { ok: true };
  }
  async sendConfig(board) {
    this.state.progress = { what: 'Enviando páginas', done: 0, total: board.pages.length };
    this._send(T.CFG_BEGIN, board.header);
    let r = await this._waitAck(T.CFG_BEGIN, 8000); if (!r.ok) return { ok: false, error: 'Config: ' + (r.e || 'falhou') };
    for (const pg of board.pages) {
      this._send(T.PAGE, pg); r = await this._waitAck(T.PAGE, 8000); if (!r.ok) return { ok: false, error: 'Página ' + pg.id + ': ' + (r.e || 'falhou') };
      this.state.progress.done++;
    }
    this._send(T.CFG_END, { hash: board.header.hash }); r = await this._waitAck(T.CFG_END, 8000);
    return r.ok ? { ok: true } : { ok: false, error: 'Config: ' + (r.e || 'falhou') };
  }
  // manda só o que mudou
  sendVals(vals) {
    if (this.state.status !== 'connected' || this.syncing) return;
    // um quadro perdido no cabo deixaria o valor antigo na tela para sempre: de tempos em tempos manda tudo de novo
    if (Date.now() - (this.fullAt || 0) > 20000) { this.fullAt = Date.now(); this.sentVals = {}; }
    const diff = {}; let n = 0;
    for (const k of Object.keys(vals)) {
      if (this.refs && !this.refs.has(k) && !k.startsWith('alert')) continue;   // nenhuma página da placa usa: não gasta a memória dela
      const v = vals[k]; const s = Array.isArray(v) ? JSON.stringify(v) : v;
      if (this.sentVals[k] !== s) { this.sentVals[k] = s; diff[k] = v; n++; }
    }
    if (n) this._send(T.VALS, diff);
  }
  // capa do álbum: [u8 tamanho da chave][chave][u16 w][u16 h][RGB565 LE]
  sendCover(key, w, h, rgb565) {
    if (this.state.status !== 'connected' || this.syncing || this.wifiTesting) return false;
    const k = Buffer.from(String(key).slice(0, 24), 'latin1'); const head = Buffer.alloc(1 + k.length + 4);
    head[0] = k.length; k.copy(head, 1); head.writeUInt16LE(w, 1 + k.length); head.writeUInt16LE(h, 3 + k.length);
    this._send(T.COVER, Buffer.concat([head, rgb565]));
    this.chain = this.chain.then(() => sleep(120));   // várias capas seguidas não podem encher o buffer da placa (16 KB) enquanto ela desenha
    return true;
  }
  dropCover(key) { const k = Buffer.from(String(key || '').slice(0, 24), 'latin1'); this._send(T.COVER, Buffer.concat([Buffer.from([k.length]), k, Buffer.alloc(4)])); }   // sem chave: solta todas
  goto(id) { if (this.state.status === 'connected') this._send(T.GOTO, { id }); }
  toast(text, err) { if (this.state.status === 'connected') this._send(T.TOAST, { text: String(text).slice(0, 80), err: err ? 1 : 0 }); }
  // manda a rede pelo cabo. Firmware v16+: a placa testa na hora (conecta e busca a hora) e responde se deu certo
  async setWifi(ssid, pass, port) {
    if (this.state.status !== 'connected' || !this.t || this.t.kind !== 'usb') return { ok: false, error: 'Conecte a placa pelo cabo USB para enviar o Wi-Fi' };
    if (this.syncing || this.wifiTesting) return { ok: false, error: 'A placa está ocupada, espere terminar' };
    this._send(T.WIFI, { ssid, pass, port, key: this.getLanKey() });
    if (!(this.state.fw >= 16)) return { ok: true, tested: false };
    this.wifiTesting = true;
    try {
      const r = await this._waitAck(T.WIFI, 45000);
      this._log('teste do Wi-Fi: ' + (r.ok ? 'ok ' + (r.ip || '') : r.e || 'falhou'));
      return r.ok ? { ok: true, tested: !!ssid, ip: r.ip || '', rssi: r.rssi } : { ok: false, error: r.e || 'A placa não conseguiu usar essa rede' };
    } finally { this.wifiTesting = false; this.emit('wifi-tested'); }
  }
  reboot() { if (this.t) { this._send(T.REBOOT, null); } }
  calibrate() { if (this.state.status === 'connected') this._send(T.CALIBRATE, null); }
  // libera a porta para o gravador de firmware
  async release() { this.paused = true; this._detach('off'); await sleep(300); }
  resume() { this.paused = false; this.noFwUntil.clear(); this.state.noFwPorts = []; }
  snapshot() { return Object.assign({}, this.state, { applied: this.applied(), logs: this.logs.slice(0, 20) }); }
}

module.exports = { EspLink, valRefs };
