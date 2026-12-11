'use strict';
// Spotify (API oficial, login PKCE sem segredo): tocando agora + play/pause/próxima/anterior
const http = require('http');
const crypto = require('crypto');
const EventEmitter = require('events');

const AUTH = 'https://accounts.spotify.com/authorize';
const TOKEN = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
const CALLBACK_PORT = 48123;
const REDIRECT = 'http://127.0.0.1:' + CALLBACK_PORT + '/callback';
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';
const b64u = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

class Spotify extends EventEmitter {
  constructor({ fetchFn, getSettings, secrets, openExternal, intervalMs, port }) {
    super();
    this.fetch = fetchFn; this.getSettings = getSettings; this.secrets = secrets; this.openExternal = openExternal || (() => {});
    this.interval = intervalMs || 2000; this.port = port || CALLBACK_PORT;
    this.access = ''; this.expires = 0; this.timer = null; this.active = false; this.busy = false;
    this.pending = null; this.server = null; this.coverUrl = ''; this.coverData = '';
    this.status = { connected: false, error: '', premiumNeeded: false, device: '' };
    this.now = null;
  }
  redirectUri() { return 'http://127.0.0.1:' + this.port + '/callback'; }
  clientId() { return String(this.getSettings().spotifyClientId || ''); }
  enabled() { return !!this.getSettings().spotifyOn && !!this.clientId(); }
  ready() { return this.enabled() && this.secrets.has('spotify', 'refresh'); }
  info() { return { enabled: this.enabled(), connected: this.ready(), error: this.status.error, premiumNeeded: this.status.premiumNeeded, device: this.status.device, redirect: this.redirectUri(), hasClientId: !!this.clientId() }; }

  // ---- login ----
  async connect() {
    if (!this.clientId()) return { ok: false, error: 'Informe o Client ID do Spotify' };
    await this._closeServer();
    const verifier = b64u(crypto.randomBytes(48)); const state = b64u(crypto.randomBytes(12));
    const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
    const url = AUTH + '?' + new URLSearchParams({ client_id: this.clientId(), response_type: 'code', redirect_uri: this.redirectUri(), code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES, state }).toString();
    const done = new Promise((resolve) => {
      const srv = http.createServer(async (req, res) => {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname !== '/callback') { res.writeHead(404); return res.end(); }
        const code = u.searchParams.get('code'); const err = u.searchParams.get('error');
        const page = (t) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<meta charset="utf-8"><body style="font:18px system-ui;background:#111;color:#fff;display:grid;place-items:center;height:100vh"><div>' + t + '</div>'); };
        if (u.searchParams.get('state') !== state) { page('Pedido inválido. Feche esta aba e tente de novo.'); return resolve({ ok: false, error: 'Resposta com estado inválido' }); }
        if (err || !code) { page('Login cancelado. Pode fechar esta aba.'); return resolve({ ok: false, error: 'Login cancelado' }); }
        try { await this._exchange({ grant_type: 'authorization_code', code, redirect_uri: this.redirectUri(), client_id: this.clientId(), code_verifier: verifier }); page('Spotify conectado ao Cranko Deck ✓<br><small>Pode fechar esta aba.</small>'); resolve({ ok: true }); }
        catch (e) { page('Não foi possível concluir o login.'); resolve({ ok: false, error: String(e && e.message || e) }); }
      });
      srv.on('error', (e) => resolve({ ok: false, error: e.code === 'EADDRINUSE' ? 'A porta ' + this.port + ' está em uso' : String(e.message) }));
      srv.listen(this.port, '127.0.0.1', () => { this.server = srv; this.openExternal(url); });
      this.pending = setTimeout(() => resolve({ ok: false, error: 'Tempo esgotado (3 min)' }), 180000);
      if (this.pending.unref) this.pending.unref();
    });
    const r = await done; clearTimeout(this.pending); await this._closeServer();
    if (r.ok) { this.status.error = ''; this.poll(); } else this.status.error = r.error;
    return r;
  }
  _closeServer() { return new Promise((r) => { const s = this.server; this.server = null; if (!s) return r(); s.close(() => r()); s.closeAllConnections && s.closeAllConnections(); }); }
  disconnect() { this.secrets.set('spotify', 'refresh', ''); this.access = ''; this.expires = 0; this.now = null; this.status = { connected: false, error: '', premiumNeeded: false, device: '' }; this.emit('update', null); }

  async _exchange(params) {
    const r = await this.fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || ('Spotify respondeu ' + r.status));
    this.access = j.access_token; this.expires = Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000;
    if (j.refresh_token) { if (!this.secrets.set('spotify', 'refresh', j.refresh_token)) throw new Error('O cofre do Windows não está disponível'); }
  }
  async _token() {
    if (this.access && Date.now() < this.expires) return this.access;
    const rt = this.secrets.get('spotify', 'refresh');
    if (!rt) return '';
    try { await this._exchange({ grant_type: 'refresh_token', refresh_token: rt, client_id: this.clientId() }); return this.access; }
    catch (e) { if (/invalid_grant|revoked/i.test(String(e.message))) this.secrets.set('spotify', 'refresh', ''); this.status.error = 'Sessão do Spotify expirou. Conecte de novo.'; return ''; }
  }
  async _api(method, path, body) {
    const t = await this._token(); if (!t) return { status: 401 };
    const r = await this.fetch(API + path, { method, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let j = null; if (r.status !== 204) { try { j = await r.json(); } catch (_) { j = null; } }
    if (r.status === 429) { this.backoff = Date.now() + (Number(r.headers && r.headers.get && r.headers.get('retry-after')) || 5) * 1000; }
    return { status: r.status, json: j };
  }

  // ---- leitura do que está tocando ----
  setActive(on) {
    this.active = !!on && this.ready();
    if (this.active && !this.timer) { this.timer = setInterval(() => this.poll(), this.interval); if (this.timer.unref) this.timer.unref(); this.poll(); }
    if (!this.active && this.timer) { clearInterval(this.timer); this.timer = null; }
  }
  async poll() {
    if (this.busy || !this.ready() || (this.backoff && Date.now() < this.backoff)) return;
    this.busy = true;
    try {
      const r = await this._api('GET', '/me/player');
      if (r.status === 204 || (r.status === 200 && (!r.json || !r.json.item))) { this.now = null; this.status.device = ''; this.emit('update', null); }
      else if (r.status === 200) {
        const j = r.json; const it = j.item || {}; const art = (it.artists || []).map((a) => a.name).join(', ');
        const img = (it.album && it.album.images) || []; const small = img.slice().sort((a, b) => Math.abs((a.width || 0) - 300) - Math.abs((b.width || 0) - 300))[0];
        const url = small ? small.url : '';
        if (url && url !== this.coverUrl) { this.coverUrl = url; this.coverData = await this._cover(url); }
        if (!url) { this.coverUrl = ''; this.coverData = ''; }
        this.status.device = (j.device && j.device.name) || ''; this.status.error = '';
        this.now = { source: 'spotify', kind: 'spotify', app: 'Spotify', title: String(it.name || '').slice(0, 200), artist: art.slice(0, 120), album: String((it.album && it.album.name) || '').slice(0, 120), status: j.is_playing ? 'playing' : 'paused', pos: (Number(j.progress_ms) || 0) / 1000, dur: (Number(it.duration_ms) || 0) / 1000, at: Date.now(), coverKey: 'spotify|' + (it.id || it.name), cover: this.coverData, volume: j.device && j.device.volume_percent };
        this.emit('update', this.now);
      } else if (r.status === 401) { this.status.error = this.status.error || 'Não autorizado. Conecte de novo.'; this.now = null; this.emit('update', null); }
    } catch (e) { this.status.error = 'Sem conexão com o Spotify'; } finally { this.busy = false; }
  }
  // busca de faixas (capa de reserva para o que toca fora do Spotify): [{ title, artist, url }]
  async searchTracks(title, artist) {
    if (!this.ready() || (this.backoff && Date.now() < this.backoff)) return [];
    const q = 'track:' + String(title).slice(0, 100) + ' artist:' + String(artist).slice(0, 60);
    const r = await this._api('GET', '/search?type=track&limit=10&q=' + encodeURIComponent(q));
    const items = (r.status === 200 && r.json && r.json.tracks && r.json.tracks.items) || [];
    return items.map((it) => {
      const img = (it.album && it.album.images) || []; const best = img.slice().sort((a, b) => Math.abs((a.width || 0) - 300) - Math.abs((b.width || 0) - 300))[0];
      return { title: it.name, artist: (it.artists || []).map((a) => a.name).join(', '), url: best ? best.url : '' };
    }).filter((x) => x.url);
  }
  async _cover(url) {
    try {
      const r = await this.fetch(url); if (!r.ok) return '';
      const buf = Buffer.from(await r.arrayBuffer()); if (!buf.length || buf.length > 400 * 1024) return '';
      return 'data:' + ((r.headers && r.headers.get && r.headers.get('content-type')) || 'image/jpeg').split(';')[0] + ';base64,' + buf.toString('base64');
    } catch (_) { return ''; }
  }

  // ---- controle (a API de controle exige Spotify Premium) ----
  async command(cmd) {
    const map = { playpause: null, next: ['POST', '/me/player/next'], prev: ['POST', '/me/player/previous'] };
    if (!(cmd in map)) return { ok: false, error: 'Comando inválido' };
    let r;
    if (cmd === 'playpause') { const playing = this.now && this.now.status === 'playing'; r = await this._api('PUT', playing ? '/me/player/pause' : '/me/player/play'); }
    else r = await this._api(map[cmd][0], map[cmd][1]);
    if (r.status === 204 || r.status === 200 || r.status === 202) { setTimeout(() => this.poll(), 400); return { ok: true }; }
    if (r.status === 403) { this.status.premiumNeeded = true; return { ok: false, fallback: true, error: 'O controle pelo Spotify exige conta Premium' }; }
    if (r.status === 404) return { ok: false, fallback: true, error: 'Nenhum dispositivo Spotify ativo' };
    return { ok: false, fallback: true, error: 'Spotify respondeu ' + r.status };
  }
}

module.exports = { Spotify, CALLBACK_PORT, REDIRECT, SCOPES };
