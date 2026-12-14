'use strict';
// Servidor local que entrega o painel ao celular (USB via adb reverse, ou Wi-Fi com chave)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const EventEmitter = require('events');

const ROOT = path.join(__dirname, '..', '..');
const STATIC = {
  '/deck.js': ['phone/deck.js', 'text/javascript; charset=utf-8'],
  '/cam.js': ['phone/cam.js', 'text/javascript; charset=utf-8'],
  '/deck.css': ['phone/deck.css', 'text/css; charset=utf-8'],
  '/manifest.webmanifest': ['phone/manifest.webmanifest', 'application/manifest+json'],
  '/icon.png': ['assets/icon-512.png', 'image/png']
};
const SHARED_RE = /^\/shared\/(pages\/)?[a-z0-9-]+\.(js|css)$/;
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src https://www.youtube-nocookie.com";

const isLoopback = (a) => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
function parseCookies(h) { const o = {}; String(h || '').split(';').forEach((p) => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim(); }); return o; }
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

class DeckServer extends EventEmitter {
  constructor({ getPublicConfig, getData, getLan, port, rootDir }) {
    super();
    this.getPublicConfig = getPublicConfig;
    this.getData = getData || (() => ({}));
    this.getLan = getLan || (() => ({ enabled: false, key: '' }));
    this.wantedPort = port || 8765;
    this.root = rootDir || ROOT;
    this.port = 0; this.host = '127.0.0.1';
    this.token = crypto.randomBytes(16).toString('hex');
    this.bootId = crypto.randomBytes(6).toString('hex');
    this.sse = new Set(); this.pcm = new Set(); this.fails = new Map();
    this.pressHandler = async () => ({ ok: false, error: 'sem manipulador' });
    this.cmdHandler = async () => ({ ok: false, error: 'sem manipulador' });
    this.camFrameHandler = () => {};
    this.camMetaHandler = () => {};
    this.camMjpegHandler = null;
    this.camApkResolver = null;
    this.server = null; this.pingTimer = null;
  }

  setPressHandler(fn) { this.pressHandler = fn; }
  setCmdHandler(fn) { this.cmdHandler = fn; }
  setCamHandlers({ onFrame, onMeta, onMjpeg, getApkPath }) {
    if (onFrame) this.camFrameHandler = onFrame;
    if (onMeta) this.camMetaHandler = onMeta;
    if (onMjpeg) this.camMjpegHandler = onMjpeg;
    if (getApkPath) this.camApkResolver = getApkPath;
  }
  get clientCount() { return this.sse.size; }
  get pcmCount() { return this.pcm.size; }
  // áudio do PC para o celular (PCM 16 bits, 48 kHz, estéreo); quem está lento perde pedaços em vez de atrasar tudo
  pushPcm(buf) { for (const res of this.pcm) { if (res.writableLength > 262144) continue; try { res.write(buf); } catch (_) { /* */ } } }

  start() {
    return new Promise((resolve, reject) => {
      let tries = 0;
      const lan = this.getLan();
      this.host = lan.enabled ? '0.0.0.0' : '127.0.0.1';
      const next = (port, srv, srv6) => { try { srv && srv.close(); } catch (_) { /* */ } try { srv6 && srv6.close(); } catch (_) { /* */ } if (tries < 25) { tries++; attempt(port + 1); } else reject(new Error('nenhuma porta livre perto de ' + this.wantedPort)); };
      const attempt = (port) => {
        const srv = http.createServer((req, res) => this._handle(req, res));
        srv.on('error', (e) => { if (e.code === 'EADDRINUSE') next(port, null, null); else reject(e); });
        srv.listen(port, this.host, async () => {
          // O Windows deixa abrir a mesma porta em endereços diferentes (127.0.0.1 x ::1 x 0.0.0.0): outro programa pode estar
          // respondendo no lugar. Também escuta em ::1 e confere, pelo endereço "localhost", que quem responde é este programa.
          this.port = port;                                  // a checagem de Host usa a porta atual
          const v6 = await this._listen6(port);
          if (v6 === 'busy') return next(port, srv, null);
          const ok = await this._probe(port);
          if (!ok) return next(port, srv, v6 || null);
          this.server = srv; this.server6 = v6 || null; this.port = port;
          this.pingTimer = setInterval(() => this._broadcastRaw(': ping\n\n'), 12000);
          if (this.pingTimer.unref) this.pingTimer.unref();
          resolve(port);
        });
      };
      attempt(this.port || this.wantedPort);
    });
  }

  // escuta também em ::1 (celular via adb às vezes chega por IPv6). Devolve o servidor, null (sem IPv6 no PC) ou 'busy' (porta de outro programa)
  _listen6(port) {
    return new Promise((ok) => {
      const s6 = http.createServer((req, res) => this._handle(req, res)); let done = false;
      s6.on('error', (e) => { if (done) return; done = true; ok(e.code === 'EADDRINUSE' ? 'busy' : null); });
      try { s6.listen(port, '::1', () => { if (!done) { done = true; ok(s6); } }); } catch (_) { if (!done) { done = true; ok(null); } }
    });
  }
  // pergunta pelo endereço "localhost" quem responde nessa porta: tem que ser este servidor (identificado pelo bootId)
  _probe(port) {
    const one = (host) => new Promise((ok) => {
      const req = http.get({ host, port, path: '/xd-ping', headers: { Host: host + ':' + port }, timeout: 1500, agent: false }, (r) => {
        let b = ''; r.on('data', (c) => { b += c; if (b.length > 400) r.destroy(); });
        r.on('end', () => { try { const j = JSON.parse(b); ok(j.app === 'cranko-deck' && j.id === this.bootId); } catch (_) { ok(false); } });
        r.on('error', () => ok(false));
      });
      req.on('timeout', () => { req.destroy(); ok(false); }); req.on('error', () => ok(false));
    });
    return Promise.all([one('localhost'), one('127.0.0.1')]).then((a) => a[0] && a[1]);
  }

  stop() {
    clearInterval(this.pingTimer);
    if (this.server6) { try { this.server6.close(); this.server6.closeAllConnections && this.server6.closeAllConnections(); } catch (_) { /* */ } this.server6 = null; }
    for (const res of this.sse) { try { res.end(); } catch (_) { /* */ } }
    this.sse.clear();
    for (const res of this.pcm) { try { res.end(); } catch (_) { /* */ } }
    this.pcm.clear();
    return new Promise((r) => {
      if (!this.server) return r();
      const s = this.server; this.server = null;
      s.close(() => r()); s.closeAllConnections && s.closeAllConnections();
    });
  }

  // liga/desliga o acesso pela rede Wi-Fi (reinicia o servidor na mesma porta)
  async applyLan() {
    const want = this.getLan().enabled ? '0.0.0.0' : '127.0.0.1';
    if (want === this.host && this.server) return this.port;
    await this.stop();
    return this.start();
  }

  broadcast(event, data) { this._broadcastRaw('event: ' + event + '\ndata: ' + JSON.stringify(data == null ? {} : data) + '\n\n'); }
  _broadcastRaw(s) { for (const res of this.sse) { try { res.write(s); } catch (_) { /* */ } } }

  _local(req) { return isLoopback(req.socket.remoteAddress); }
  _hostOk(req) {
    const h = String(req.headers.host || '').toLowerCase();
    return h === 'localhost:' + this.port || h === '127.0.0.1:' + this.port;
  }
  _lanOk(req, url) {
    const lan = this.getLan();
    if (!lan.enabled || !lan.key) return false;
    const k = url.searchParams.get('k') || parseCookies(req.headers.cookie).xdk || '';
    return safeEq(k, lan.key);
  }
  // a chave da rede é curta: quem tenta 10 chaves diferentes fica 1 minuto bloqueado (impede tentar todas).
  // Repetir a mesma chave errada (celular com a chave antiga) não conta, para não travar quem só vai ler o QR novo.
  _blocked(req) { const f = this.fails.get(req.socket.remoteAddress); return !!(f && f.until > Date.now()); }
  _fail(req, url) {
    const ip = req.socket.remoteAddress; const now = Date.now();
    if (this.fails.size > 2000) this.fails.clear();
    const f = this.fails.get(ip) || { keys: new Set(), until: 0 };
    f.keys.add(String(url.searchParams.get('k') || parseCookies(req.headers.cookie).xdk || '').slice(0, 64));
    if (f.keys.size >= 10) { f.keys.clear(); f.until = now + 60000; }
    this.fails.set(ip, f);
  }
  _tokenOk(req, url) {
    const t = req.headers['x-deck-token'] || url.searchParams.get('t') || '';
    return safeEq(t, this.token);
  }
  _json(res, code, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(body);
  }
  _readRaw(req, max) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > max) { reject(new Error('corpo grande')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }
  _readBody(req, max) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > max) { reject(new Error('corpo grande')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
      req.on('error', reject);
    });
  }

  async _handle(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      const local = this._local(req);
      if (local) { if (!this._hostOk(req)) { res.writeHead(403); return res.end('Host inválido'); } }
      else if (this._blocked(req)) { res.writeHead(429, { 'Retry-After': '60' }); return res.end('Muitas tentativas. Espere um minuto.'); }
      else if (!this._lanOk(req, url)) {
        this._fail(req, url);
        res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end('<meta name="viewport" content="width=device-width"><body style="font:16px system-ui;background:#000;color:#fff;padding:24px"><h2>Cranko Deck</h2><p>Acesso pela rede desativado ou chave inválida. Abra o endereço exato mostrado em Ajustes › Wi‑Fi no app do PC.</p>');
      }

      if (req.method === 'GET' && p === '/xd-ping') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ app: 'cranko-deck', id: this.bootId })); }
      if (req.method === 'GET' && (p === '/cranko-cam.apk' || p === '/CrankoCam.apk')) {
        const customApk = this.camApkResolver ? this.camApkResolver() : '';
        const apkCandidates = [
          customApk,
          path.join(process.resourcesPath || '', 'android-cam', 'cranko-cam.apk'),
          path.join(this.root, 'vendor', 'android-cam', 'cranko-cam.apk')
        ];
        const apkFile = apkCandidates.find((f) => f && fs.existsSync(f));
        if (!apkFile) { res.writeHead(404); return res.end('APK não encontrado'); }
        const data = fs.readFileSync(apkFile);
        const fname = path.basename(apkFile);
        res.writeHead(200, {
          'Content-Type': 'application/vnd.android.package-archive',
          'Content-Disposition': 'attachment; filename="' + fname + '"',
          'Content-Length': data.length,
          'Cache-Control': 'no-store'
        });
        return res.end(data);
      }
      if (req.method === 'GET' && p === '/cam/mjpeg' && local && this.camMjpegHandler) {
        try { req.setTimeout(0); res.setTimeout(0); req.socket.setNoDelay(true); } catch (_) { /* */ }
        res.writeHead(200, {
          'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
          Pragma: 'no-cache',
          Expires: '0',
          'X-Content-Type-Options': 'nosniff',
          Connection: 'keep-alive'
        });
        if (res.flushHeaders) res.flushHeaders();
        this.camMjpegHandler(req, res);
        return;
      }
      if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
        const html = fs.readFileSync(path.join(this.root, 'phone/index.html'), 'utf8').replace(/__TOKEN__/g, this.token);
        const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP };
        if (!local) headers['Set-Cookie'] = 'xdk=' + this.getLan().key + '; Path=/; SameSite=Strict; HttpOnly; Max-Age=31536000';
        res.writeHead(200, headers);
        return res.end(html);
      }
      if (req.method === 'GET' && (STATIC[p] || SHARED_RE.test(p))) {
        const [rel, type] = STATIC[p] || [p.slice(1), /\.css$/.test(p) ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8'];
        const file = path.join(this.root, rel);
        if (!file.startsWith(this.root) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Não encontrado'); }
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
        return res.end(fs.readFileSync(file));
      }
      if (!p.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end('<meta name="viewport" content="width=device-width"><body style="font:16px system-ui;background:#000;color:#fff;padding:24px"><h2>Cranko Deck</h2><p>Página não encontrada. <a style="color:#0A84FF" href="/">Abrir o painel</a></p>'); }
      if (!this._tokenOk(req, url)) return this._json(res, 401, { ok: false, error: 'token' });

      if (req.method === 'GET' && p === '/api/config') return this._json(res, 200, Object.assign({ bootId: this.bootId }, this.getPublicConfig()));
      if (req.method === 'GET' && p === '/api/data') return this._json(res, 200, this.getData());

      if (req.method === 'GET' && p === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write('retry: 1500\n\n');
        res.write('event: hello\ndata: ' + JSON.stringify({ bootId: this.bootId }) + '\n\n');
        this.sse.add(res);
        this.emit('clients', this.sse.size);
        req.on('close', () => { this.sse.delete(res); this.emit('clients', this.sse.size); });
        return;
      }

      if (req.method === 'GET' && p === '/api/pcm') {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-PCM': 's16le;48000;2' });
        try { req.socket.setNoDelay(true); } catch (_) { /* */ }
        res.flushHeaders();
        this.pcm.add(res); this.emit('pcm-clients', this.pcm.size);
        req.on('close', () => { this.pcm.delete(res); this.emit('pcm-clients', this.pcm.size); });
        return;
      }

      if (req.method === 'POST' && p === '/api/hello') {
        const body = await this._readBody(req, 4096);
        this.emit('hello', { w: Number(body.w) || 0, h: Number(body.h) || 0, dpr: Number(body.dpr) || 1, ua: String(body.ua || '').slice(0, 200), local });
        return this._json(res, 200, { ok: true });
      }

      if (req.method === 'POST' && p === '/api/press') {
        const body = await this._readBody(req, 4096);
        const page = String(body.page || ''); const index = Number(body.index);
        if (!Number.isInteger(index) || index < 0 || index > 200) return this._json(res, 400, { ok: false, error: 'índice' });
        const result = await this.pressHandler(page, index, { pin: String(body.pin || '').slice(0, 12), long: !!body.long });
        return this._json(res, 200, result || { ok: true });
      }

      // comandos das páginas especiais (Tocando agora, Discord): o PC só aceita nomes da lista dele
      if (req.method === 'POST' && p === '/api/cmd') {
        const body = await this._readBody(req, 1024);
        const name = String(body.name || '').slice(0, 40);
        const result = await this.cmdHandler(name, body.arg);
        return this._json(res, 200, result || { ok: true });
      }

      // webcam Android -> PC (frame JPEG binário com baixa latência + metadados)
      if (req.method === 'POST' && p === '/api/cam/frame') {
        const buf = await this._readRaw(req, 1536 * 1024);
        this.camFrameHandler(buf, { w: Number(req.headers['x-cam-w']) || 0, h: Number(req.headers['x-cam-h']) || 0 });
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (req.method === 'POST' && p === '/api/cam/meta') {
        const body = await this._readBody(req, 8192);
        this.camMetaHandler(body);
        return this._json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && p === '/api/cam/mjpeg' && this.camMjpegHandler) {
        try { req.setTimeout(0); res.setTimeout(0); req.socket.setNoDelay(true); } catch (_) { /* */ }
        res.writeHead(200, {
          'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
          Pragma: 'no-cache',
          Expires: '0',
          'X-Content-Type-Options': 'nosniff',
          Connection: 'keep-alive'
        });
        if (res.flushHeaders) res.flushHeaders();
        this.camMjpegHandler(req, res);
        return;
      }

      return this._json(res, 404, { ok: false, error: 'rota' });
    } catch (e) {
      try { this._json(res, 500, { ok: false, error: String(e && e.message || e) }); } catch (_) { /* */ }
    }
  }
}

module.exports = { DeckServer };
