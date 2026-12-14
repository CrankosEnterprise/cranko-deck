'use strict';
// Spotify (API oficial, login PKCE sem segredo): tocando agora, controles, playlists, curtir, fila, aparelhos e volume
const http = require('http');
const crypto = require('crypto');
const EventEmitter = require('events');

const AUTH = 'https://accounts.spotify.com/authorize';
const TOKEN = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
const CALLBACK_PORT = 48123;
const REDIRECT = 'http://127.0.0.1:' + CALLBACK_PORT + '/callback';
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private playlist-read-collaborative user-library-read user-library-modify user-read-recently-played';
// permissões da página Spotify da placa: login antigo sem elas pede para conectar de novo
const LIB_SCOPES = ['playlist-read-private', 'user-library-read', 'user-library-modify', 'user-read-recently-played'];
const RECONNECT = 'Conecte o Spotify de novo no app (Ajustes) para liberar playlists e curtidas';
const LIKED = 'liked';   // uri interna de "Músicas curtidas"
const DEV_KIND = { computer: 'computador', smartphone: 'celular', speaker: 'caixa de som', tv: 'TV', tablet: 'tablet', castvideo: 'Chromecast', castaudio: 'Chromecast', game_console: 'videogame', automobile: 'carro', avr: 'receiver', stb: 'TV box' };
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
    // extra da página Spotify da placa
    this.ext = { shuffle: false, repeat: 'off', ctxUri: '', trackId: '', devId: '', volume: null, liked: false };
    this.likedFor = ''; this.mediaOn = false; this.until = 0; this.userId = '';
    this.lib = { list: [], at: 0, loading: false, error: '' }; this.imgs = new Map();
    this.q = { list: [], at: 0, loading: false, error: '' }; this.rec = { list: [], at: 0, loading: false, error: '' };
    this.devs = { list: [], at: 0, loading: false, error: '' };
  }
  redirectUri() { return 'http://127.0.0.1:' + this.port + '/callback'; }
  clientId() { return String(this.getSettings().spotifyClientId || ''); }
  enabled() { return !!this.getSettings().spotifyOn && !!this.clientId(); }
  ready() { return this.enabled() && this.secrets.has('spotify', 'refresh'); }
  info() { return { enabled: this.enabled(), connected: this.ready(), error: this.status.error, premiumNeeded: this.status.premiumNeeded, device: this.status.device, redirect: this.redirectUri(), hasClientId: !!this.clientId(), needsReconnect: this.ready() && !this.hasLibScopes() }; }
  // o login guarda as permissões concedidas; sem registro (login antigo) vale como faltando
  hasLibScopes() { const g = String(this.secrets.get('spotify', 'scope') || '').split(/\s+/); return LIB_SCOPES.every((x) => g.includes(x)); }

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
  disconnect() {
    this.secrets.set('spotify', 'refresh', ''); this.secrets.set('spotify', 'scope', ''); this.access = ''; this.expires = 0; this.now = null; this.userId = '';
    this.status = { connected: false, error: '', premiumNeeded: false, device: '' };
    this.lib = { list: [], at: 0, loading: false, error: '' }; this.q.at = 0; this.rec.at = 0; this.devs.at = 0;
    this.emit('update', null);
  }

  async _exchange(params) {
    const r = await this.fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || ('Spotify respondeu ' + r.status));
    this.access = j.access_token; this.expires = Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000;
    if (j.refresh_token) { if (!this.secrets.set('spotify', 'refresh', j.refresh_token)) throw new Error('O cofre do Windows não está disponível'); }
    if (typeof j.scope === 'string' && j.scope) this.secrets.set('spotify', 'scope', j.scope);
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
  // liga a leitura quando o "Tocando agora" precisa (setActive) ou a página Spotify da placa está em uso (touch, vale 15 s)
  setActive(on) { this.mediaOn = !!on; this._sched(); }
  touch() { this.until = Date.now() + 15000; this._sched(); }
  _sched() {
    this.active = this.ready() && (this.mediaOn || Date.now() < this.until);
    if (this.active && !this.timer) { this.timer = setInterval(() => { this._sched(); if (this.active) this.poll(); }, this.interval); if (this.timer.unref) this.timer.unref(); this.poll(); }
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
        const vol = j.device && Number.isFinite(Number(j.device.volume_percent)) ? Number(j.device.volume_percent) : null;
        Object.assign(this.ext, { shuffle: !!j.shuffle_state, repeat: j.repeat_state || 'off', ctxUri: (j.context && j.context.uri) || '', trackId: it.id || '', devId: (j.device && j.device.id) || '', volume: vol });
        if (it.id && it.id !== this.likedFor) { this.likedFor = it.id; this.ext.liked = false; if (this.hasLibScopes()) this._checkLiked(it.id); }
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

  // ---- página Spotify da placa ----
  // resposta padrão de uma ação de controle
  _res(r, after) {
    if (r.status === 204 || r.status === 200 || r.status === 202) { setTimeout(() => { this.poll(); if (after) after(); }, 400); return { ok: true }; }
    if (r.status === 401) return { ok: false, error: 'Sessão do Spotify expirou. Conecte de novo.' };
    if (r.status === 403) { this.status.premiumNeeded = true; return { ok: false, error: 'O controle pelo Spotify exige conta Premium' }; }
    if (r.status === 404) return { ok: false, error: 'Abra o Spotify em algum aparelho' };
    if (r.status === 429) return { ok: false, error: 'Spotify pediu uma pausa. Tente já já.' };
    return { ok: false, error: 'Spotify respondeu ' + r.status };
  }
  async _checkLiked(id) {
    try {
      const r = await this._api('GET', '/me/library/contains?uris=' + encodeURIComponent('spotify:track:' + id));
      if (r.status === 200 && Array.isArray(r.json) && this.ext.trackId === id) { this.ext.liked = !!r.json[0]; this.emit('ext'); }
    } catch (_) { /* */ }
  }
  async toggleLike() {
    if (!this.ready()) return { ok: false, error: 'Conecte o Spotify no app' };
    if (!this.hasLibScopes()) return { ok: false, error: RECONNECT };
    const id = this.ext.trackId; if (!id) return { ok: false, error: 'Nada tocando no Spotify' };
    const want = !this.ext.liked;
    const r = await this._api(want ? 'PUT' : 'DELETE', '/me/library?uris=' + encodeURIComponent('spotify:track:' + id));
    if (r.status === 200 || r.status === 204) { this.ext.liked = want; this.emit('ext'); if (this.lib.list[0]) { this.lib.list[0].count += want ? 1 : -1; } return { ok: true }; }
    if (r.status === 403) return { ok: false, error: RECONNECT };
    return this._res(r);
  }
  async shuffle() {
    if (!this.ready()) return { ok: false, error: 'Conecte o Spotify no app' };
    const want = !this.ext.shuffle;
    const r = await this._api('PUT', '/me/player/shuffle?state=' + want);
    const res = this._res(r); if (res.ok) { this.ext.shuffle = want; this.emit('ext'); }
    return res;
  }
  async repeat() {
    if (!this.ready()) return { ok: false, error: 'Conecte o Spotify no app' };
    const next = { off: 'context', context: 'track', track: 'off' }[this.ext.repeat] || 'off';
    const r = await this._api('PUT', '/me/player/repeat?state=' + next);
    const res = this._res(r); if (res.ok) { this.ext.repeat = next; this.emit('ext'); }
    return res;
  }
  async volumeStep(dir) {
    if (!this.ready()) return { ok: false, error: 'Conecte o Spotify no app' };
    if (this.ext.volume == null) return { ok: false, error: 'Esse aparelho não deixa mudar o volume' };
    const v = Math.max(0, Math.min(100, Math.round((this.ext.volume + (dir < 0 ? -10 : 10)) / 10) * 10));
    const r = await this._api('PUT', '/me/player/volume?volume_percent=' + v);
    const res = this._res(r); if (res.ok) { this.ext.volume = v; this.emit('ext'); }
    return res;
  }
  async _uid() {
    if (this.userId) return this.userId;
    const r = await this._api('GET', '/me'); if (r.status === 200 && r.json && r.json.id) this.userId = r.json.id;
    return this.userId;
  }
  // sem aparelho ativo, toca no primeiro disponível (o computador primeiro)
  async _fallbackDevice() {
    const r = await this._api('GET', '/me/player/devices');
    const list = (r.status === 200 && r.json && r.json.devices) || [];
    const d = list.find((x) => /computer/i.test(x.type)) || list[0];
    return d ? d.id : '';
  }
  async _play(body) {
    let r = await this._api('PUT', '/me/player/play', body);
    if (r.status === 404) { const dev = await this._fallbackDevice(); if (dev) r = await this._api('PUT', '/me/player/play?device_id=' + encodeURIComponent(dev), body); }
    return r;
  }
  // entry: item de lib.list (playlist ou "Músicas curtidas")
  async playEntry(e) {
    if (!this.ready()) return { ok: false, error: 'Conecte o Spotify no app' };
    if (!e) return { ok: false, error: 'Playlist não encontrada' };
    let r;
    if (e.uri === LIKED) {
      const uid = await this._uid();
      if (uid) r = await this._play({ context_uri: 'spotify:user:' + uid + ':collection' });
      if (!r || r.status === 400) {
        // reserva: as 50 curtidas mais recentes
        const t = await this._api('GET', '/me/tracks?limit=50');
        const uris = ((t.status === 200 && t.json && t.json.items) || []).map((x) => x.track && x.track.uri).filter(Boolean);
        if (!uris.length) return { ok: false, error: t.status === 403 ? RECONNECT : 'Nenhuma música curtida' };
        r = await this._play({ uris });
      }
    } else r = await this._play({ context_uri: e.uri });
    return this._res(r);
  }
  // item das recentes: toca a playlist/álbum de onde veio, a partir daquela música; sem origem, só a música
  async playRecent(x) {
    if (!this.ready()) return { ok: false, error: 'Conecte o Spotify no app' };
    if (!x) return { ok: false, error: 'Música não encontrada' };
    const body = x.ctx ? { context_uri: x.ctx, offset: { uri: x.uri } } : { uris: [x.uri] };
    let r = await this._play(body);
    if (r.status === 400 && x.ctx) r = await this._play({ uris: [x.uri] });
    return this._res(r);
  }
  async transfer(id) {
    if (!this.ready()) return { ok: false, error: 'Conecte o Spotify no app' };
    const r = await this._api('PUT', '/me/player', { device_ids: [id], play: true });
    return this._res(r, () => { this.devs.at = 0; this.loadDevices(); });
  }

  // listas (com cache): emitem 'ext' quando chegam
  async _load(slot, maxAge, fn) {
    if (!this.ready() || slot.loading || Date.now() - slot.at < maxAge || (this.backoff && Date.now() < this.backoff)) return;
    slot.loading = true;
    try { const r = await fn(); if (r) { slot.list = r.list; slot.error = r.error || ''; slot.at = Date.now(); } }
    catch (_) { slot.error = 'Sem conexão com o Spotify'; slot.at = Date.now() - maxAge + 15000; }
    finally { slot.loading = false; this.emit('ext'); }
  }
  loadLibrary(force) {
    if (force) this.lib.at = 0;
    return this._load(this.lib, 5 * 60000, async () => {
      if (!this.hasLibScopes()) return { list: [], error: RECONNECT };
      const list = [];
      const liked = await this._api('GET', '/me/tracks?limit=1');
      if (liked.status === 200) list.push({ uri: LIKED, name: 'Músicas curtidas', count: Number(liked.json && liked.json.total) || 0, key: LIKED, img: '' });
      for (let off = 0; off < 100; off += 50) {
        const r = await this._api('GET', '/me/playlists?limit=50&offset=' + off);
        if (r.status === 403) return { list: [], error: RECONNECT };
        if (r.status !== 200 || !r.json) { if (!list.length) return { list: [], error: 'Spotify respondeu ' + r.status }; break; }
        for (const p of r.json.items || []) {
          if (!p || !p.uri) continue;
          const imgs = (p.images || []).slice().sort((a, b) => (a.width || 640) - (b.width || 640));
          const im = imgs.find((x) => (x.width || 640) >= 60) || imgs[imgs.length - 1];
          const cnt = (p.items && p.items.total) || (p.tracks && p.tracks.total) || 0;
          list.push({ uri: p.uri, name: String(p.name || 'Playlist').slice(0, 60), count: Number(cnt) || 0, key: (p.id || p.uri) + ':' + (p.snapshot_id || '').slice(-8), img: im ? im.url : '' });
        }
        if (!r.json.next) break;
      }
      return { list };
    });
  }
  // capa de uma playlist em data URL (baixa uma vez; a URL do Spotify expira, a imagem fica guardada)
  imageOf(e) {
    if (!e || !e.img) return '';
    const c = this.imgs.get(e.key);
    if (c !== undefined) return c || '';
    this.imgs.set(e.key, null);
    if (this.imgs.size > 200) this.imgs.delete(this.imgs.keys().next().value);
    this._cover(e.img).then((d) => { this.imgs.set(e.key, d || ''); if (d) this.emit('ext'); });
    return '';
  }
  loadQueue(force) {
    if (force) this.q.at = 0;
    return this._load(this.q, 8000, async () => {
      const r = await this._api('GET', '/me/player/queue');
      if (r.status !== 200 || !r.json) return { list: [], error: r.status === 204 ? '' : 'Spotify respondeu ' + r.status };
      return { list: (r.json.queue || []).slice(0, 40).map((t) => ({ uri: t.uri, t: String(t.name || '').slice(0, 80), s: ((t.artists || t.show && [t.show] || []).map((a) => a.name).join(', ')).slice(0, 60) })) };
    });
  }
  loadRecent(force) {
    if (force) this.rec.at = 0;
    return this._load(this.rec, 30000, async () => {
      if (!this.hasLibScopes()) return { list: [], error: RECONNECT };
      const r = await this._api('GET', '/me/player/recently-played?limit=40');
      if (r.status === 403) return { list: [], error: RECONNECT };
      if (r.status !== 200 || !r.json) return { list: [], error: 'Spotify respondeu ' + r.status };
      const seen = new Set(); const list = [];
      for (const x of r.json.items || []) {
        const t = x.track; if (!t || !t.uri || seen.has(t.uri)) continue; seen.add(t.uri);
        list.push({ uri: t.uri, ctx: (x.context && x.context.uri) || '', t: String(t.name || '').slice(0, 80), s: (t.artists || []).map((a) => a.name).join(', ').slice(0, 60) });
      }
      return { list };
    });
  }
  loadDevices(force) {
    if (force) this.devs.at = 0;
    return this._load(this.devs, 10000, async () => {
      const r = await this._api('GET', '/me/player/devices');
      if (r.status !== 200 || !r.json) return { list: [], error: 'Spotify respondeu ' + r.status };
      const list = (r.json.devices || []).filter((d) => d && d.id && !d.is_restricted).map((d) => ({ id: d.id, name: String(d.name || 'Aparelho').slice(0, 40), kind: DEV_KIND[String(d.type || '').toLowerCase()] || String(d.type || '').toLowerCase(), active: !!d.is_active, volume: d.volume_percent }));
      list.sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0));
      return { list };
    });
  }
}

module.exports = { Spotify, CALLBACK_PORT, REDIRECT, SCOPES, LIKED };
