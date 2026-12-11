'use strict';
// Discord (RPC local oficial pelo "pipe" do aplicativo): ver e alternar Mudo/Surdo
const net = require('net');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
const SCOPES = ['rpc', 'rpc.voice.read', 'rpc.voice.write'];
const REDIRECT = 'http://localhost';
const TOKEN_URL = 'https://discord.com/api/oauth2/token';

function defaultPipe(i) {
  if (process.platform === 'win32') return '\\\\.\\pipe\\discord-ipc-' + i;
  return path.join(process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || os.tmpdir() || '/tmp', 'discord-ipc-' + i);
}
function encode(op, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8'); const h = Buffer.alloc(8);
  h.writeInt32LE(op, 0); h.writeInt32LE(body.length, 4); return Buffer.concat([h, body]);
}

class Discord extends EventEmitter {
  constructor({ getSettings, secrets, fetchFn, pipePath, retryMs, authTimeoutMs }) {
    super();
    this.getSettings = getSettings; this.secrets = secrets; this.fetch = fetchFn;
    this.pipePath = pipePath || defaultPipe; this.retryMs = retryMs || 5000; this.authTimeoutMs = authTimeoutMs || 120000;
    this.sock = null; this.buf = Buffer.alloc(0); this.pending = new Map(); this.n = 0;
    this.active = false; this.timer = null; this.connecting = false;
    this.state = { status: 'off', mute: false, deaf: false, channel: '', user: '', error: '' };
  }
  clientId() { return String(this.getSettings().discordClientId || ''); }
  enabled() { return !!this.getSettings().discordOn && !!this.clientId(); }
  info() { return Object.assign({ enabled: this.enabled(), hasClientId: !!this.clientId(), hasSecret: this.secrets.has('discord', 'secret'), redirect: REDIRECT }, this.state); }
  get() { return this.state; }
  _set(p) {
    const next = Object.assign({}, this.state, p);
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    this.state = next; this.emit('update', this.state);
  }

  // ---- ciclo de vida ----
  setActive(on) {
    this.active = !!on && this.enabled();
    if (this.active && !this.timer) { this.timer = setInterval(() => this._tick(), this.retryMs); if (this.timer.unref) this.timer.unref(); this._tick(); }
    if (!this.active) { if (this.timer) { clearInterval(this.timer); this.timer = null; } this._drop(); this._set({ status: 'off', error: '' }); }
  }
  _tick() { if (this.active && !this.sock && !this.connecting) this.connect().catch(() => { /* */ }); }
  stop() { this.setActive(false); }
  _drop() {
    const s = this.sock; this.sock = null; this.buf = Buffer.alloc(0);
    for (const [, p] of this.pending) { clearTimeout(p.t); p.reject(new Error('Conexão encerrada')); }
    this.pending.clear();
    if (s) { try { s.destroy(); } catch (_) { /* */ } }
  }

  _openPipe() {
    return new Promise((resolve, reject) => {
      let i = 0;
      const next = () => {
        if (i > 9) return reject(new Error('Discord fechado'));
        const s = net.connect(this.pipePath(i++));
        s.once('connect', () => { s.removeAllListeners('error'); resolve(s); });
        s.once('error', () => { try { s.destroy(); } catch (_) { /* */ } next(); });
      };
      next();
    });
  }
  async connect() {
    if (this.sock || this.connecting) return;
    if (!this.enabled()) return;
    this.connecting = true;
    try {
      let s;
      try { s = await this._openPipe(); } catch (_) { this._set({ status: 'off', error: 'Abra o Discord no computador' }); return; }
      this.sock = s;
      s.on('data', (d) => this._onData(d));
      s.on('close', () => { if (this.sock === s) { this._drop(); this._set({ status: 'off', error: 'Discord desconectou' }); } });
      s.on('error', () => { /* o close cuida */ });
      s.write(encode(OP.HANDSHAKE, { v: 1, client_id: this.clientId() }));
      this._set({ status: 'connecting', error: '' });
      await this._waitReady();
      await this._login();
      await this._after();
    } catch (e) {
      this._drop(); this._set({ status: 'error', error: String(e && e.message || e).slice(0, 200) });
    } finally { this.connecting = false; }
  }
  _waitReady() {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this._readyCb = null; reject(new Error('O Discord não respondeu')); }, 8000);
      this._readyCb = (err) => { clearTimeout(t); this._readyCb = null; err ? reject(err) : resolve(); };
    });
  }

  // ---- protocolo ----
  _onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 8) {
      const op = this.buf.readInt32LE(0); const len = this.buf.readInt32LE(4);
      if (len < 0 || len > 1 << 20) { this._drop(); return; }
      if (this.buf.length < 8 + len) return;
      const body = this.buf.subarray(8, 8 + len); this.buf = this.buf.subarray(8 + len);
      let j = null; try { j = JSON.parse(body.toString('utf8')); } catch (_) { /* */ }
      if (op === OP.PING && this.sock) this.sock.write(encode(OP.PONG, j || {}));
      else if (op === OP.CLOSE) { this._readyCb && this._readyCb(new Error((j && j.message) || 'O Discord recusou a conexão (confira o Client ID)')); }
      else if (op === OP.FRAME && j) this._onFrame(j);
    }
  }
  _onFrame(j) {
    if (j.cmd === 'DISPATCH' && j.evt === 'READY') { this._readyCb && this._readyCb(); return; }
    if (j.nonce && this.pending.has(j.nonce)) {
      const p = this.pending.get(j.nonce); this.pending.delete(j.nonce); clearTimeout(p.t);
      if (j.evt === 'ERROR') p.reject(Object.assign(new Error((j.data && j.data.message) || 'Erro do Discord'), { code: j.data && j.data.code }));
      else p.resolve(j.data);
      return;
    }
    if (j.cmd === 'DISPATCH' && j.evt === 'VOICE_SETTINGS_UPDATE' && j.data) this._set({ mute: !!j.data.mute, deaf: !!j.data.deaf });
    if (j.cmd === 'DISPATCH' && j.evt === 'VOICE_CHANNEL_SELECT') this._channel().catch(() => { /* */ });
  }
  request(cmd, args, evt, timeout) {
    return new Promise((resolve, reject) => {
      if (!this.sock) return reject(new Error('Discord desconectado'));
      const nonce = 'x' + (++this.n);
      const t = setTimeout(() => { this.pending.delete(nonce); reject(new Error('Tempo esgotado: ' + cmd)); }, timeout || 8000);
      this.pending.set(nonce, { resolve, reject, t });
      const msg = { cmd, args: args || {}, nonce }; if (evt) msg.evt = evt;
      this.sock.write(encode(OP.FRAME, msg));
    });
  }

  // ---- autorização (primeira vez: o Discord mostra uma janela para você aprovar) ----
  async _tokenReq(params) {
    const secret = this.secrets.get('discord', 'secret');
    if (!secret) throw new Error('Informe o Client Secret do Discord');
    const r = await this.fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(Object.assign({ client_id: this.clientId(), client_secret: secret }, params)).toString() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || ('Discord respondeu ' + r.status));
    if (!this.secrets.set('discord', 'access', j.access_token)) throw new Error('O cofre do Windows não está disponível');
    if (j.refresh_token) this.secrets.set('discord', 'refresh', j.refresh_token);
    return j.access_token;
  }
  async _auth(token) { const d = await this.request('AUTHENTICATE', { access_token: token }); return d; }
  async _login() {
    let user = null;
    const saved = this.secrets.get('discord', 'access');
    if (saved) { try { user = await this._auth(saved); } catch (_) { user = null; } }
    if (!user) {
      const rt = this.secrets.get('discord', 'refresh');
      if (rt) { try { const t = await this._tokenReq({ grant_type: 'refresh_token', refresh_token: rt }); user = await this._auth(t); } catch (_) { user = null; } }
    }
    if (!user) {
      if (!this.secrets.has('discord', 'secret')) throw new Error('Informe o Client Secret do Discord (Ajustes)');
      this._set({ status: 'authorizing', error: 'Aprove o Cranko Deck na janela do Discord' });
      const a = await this.request('AUTHORIZE', { client_id: this.clientId(), scopes: SCOPES }, null, this.authTimeoutMs);
      if (!a || !a.code) throw new Error('Autorização recusada');
      const t = await this._tokenReq({ grant_type: 'authorization_code', code: a.code, redirect_uri: REDIRECT });
      user = await this._auth(t);
    }
    this._set({ user: String(user && user.user && user.user.username || '').slice(0, 40) });
  }
  async _after() {
    const v = await this.request('GET_VOICE_SETTINGS');
    this._set({ status: 'ready', error: '', mute: !!(v && v.mute), deaf: !!(v && v.deaf) });
    await this.request('SUBSCRIBE', {}, 'VOICE_SETTINGS_UPDATE').catch(() => { /* */ });
    await this.request('SUBSCRIBE', {}, 'VOICE_CHANNEL_SELECT').catch(() => { /* */ });
    await this._channel().catch(() => { /* */ });
  }
  async _channel() { const c = await this.request('GET_SELECTED_VOICE_CHANNEL'); this._set({ channel: c && c.name ? String(c.name).slice(0, 60) : '' }); }

  // ---- comandos ----
  async toggle(what) {
    if (this.state.status !== 'ready') return { ok: false, error: this.state.error || 'Discord não está conectado' };
    try {
      const args = what === 'deaf' ? { deaf: !this.state.deaf } : { mute: !this.state.mute };
      const d = await this.request('SET_VOICE_SETTINGS', args);
      if (d && typeof d === 'object') this._set({ mute: !!d.mute, deaf: !!d.deaf });
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }
  forget() { for (const n of ['access', 'refresh', 'secret']) this.secrets.set('discord', n, ''); this._drop(); this._set({ status: 'off', user: '', error: '' }); }
}

module.exports = { Discord, encode, OP, SCOPES, REDIRECT };
