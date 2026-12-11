'use strict';
// Teste de velocidade da internet (como fast.com / Speedtest): mede latência, depois baixa e envia dados de verdade
// por alguns segundos em várias conexões ao mesmo tempo, usando os servidores públicos de teste da Cloudflare.
// Emite 'update' durante o teste (velocidade parcial) e no fim. Velocidades em bytes/s.
const https = require('https');
const EventEmitter = require('events');

const HOST = 'speed.cloudflare.com';
const DOWN_MS = 10000; const UP_MS = 10000; const WARM_MS = 1500;   // duração de cada fase; o começo (TCP acelerando) não conta
const STREAMS = 6; const DOWN_BYTES = 25e6; const UP_CHUNK = 64 * 1024; const UP_BYTES = 8e6;

class SpeedTest extends EventEmitter {
  constructor({ hostname } = {}) {
    super(); this.hostname = hostname || HOST;
    this.state = { phase: 'idle', down: null, up: null, ping: null, at: 0, prog: 0, error: '' };
    this.agent = null; this.reqs = new Set(); this.stopped = false;
  }
  running() { return ['ping', 'down', 'up'].includes(this.state.phase); }
  set(p) { Object.assign(this.state, p); this.emit('update', this.snapshot()); }
  snapshot() { return Object.assign({}, this.state); }

  _req(opts, body) {
    return new Promise((resolve, reject) => {
      const req = https.request(Object.assign({ hostname: this.hostname, agent: this.agent, timeout: 8000, headers: { 'User-Agent': 'cranko-deck-speedtest' } }, opts), (res) => {
        if (res.statusCode >= 400) { res.resume(); return reject(new Error('Servidor respondeu ' + res.statusCode)); }
        resolve(res);
      });
      req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Tempo esgotado')));
      this.reqs.add(req); req.on('close', () => this.reqs.delete(req));
      if (body) body(req); else req.end();
    });
  }

  async _ping() {
    const times = [];
    for (let i = 0; i < 6 && !this.stopped; i++) {
      const t0 = process.hrtime.bigint();
      const res = await this._req({ path: '/__down?bytes=0' });
      // o servidor informa o RTT medido pelo TCP (em µs); sem ele, desconta do tempo total o que o servidor gastou processando
      const st = String(res.headers['server-timing'] || ''); const rtt = /[?&]rtt=(\d+)/.exec(st);
      const srv = [...st.matchAll(/dur=([\d.]+)/g)].reduce((s, m) => s + parseFloat(m[1]), 0);
      times.push(rtt ? Number(rtt[1]) / 1000 : Math.max(1, Number(process.hrtime.bigint() - t0) / 1e6 - srv)); res.resume();
      await new Promise((r) => res.on('end', r));
    }
    times.sort((a, b) => a - b); times.shift();          // a 1ª costuma incluir o aperto de mão do TLS
    return times.length ? Math.round(times[Math.floor(times.length / 2)]) : null;
  }

  // roda a fase por `ms`: cada conexão repete `once(count)` até acabar o tempo; mede bytes depois do aquecimento
  async _phase(name, ms, once) {
    const t0 = Date.now(); let total = 0; let counted = 0; let tWarm = 0; const win = [];
    const count = (n) => { total += n; if (tWarm) counted += n; };
    const tick = setInterval(() => {
      const now = Date.now(); if (!tWarm && now - t0 >= WARM_MS) tWarm = now;
      win.push([now, total]); while (win.length > 1 && now - win[0][0] > 2000) win.shift();
      const live = win.length > 1 ? (total - win[0][1]) * 1000 / (now - win[0][0]) : 0;
      const avg = tWarm && now > tWarm + 500 ? counted * 1000 / (now - tWarm) : live;
      this.set({ [name]: Math.round(avg), prog: Math.min(1000, Math.round((now - t0) * 1000 / ms)) });
    }, 500);
    const until = t0 + ms; const errors = [];
    const worker = async () => { while (!this.stopped && Date.now() < until) { try { await once(count, until); } catch (e) { errors.push(e); if (errors.length > STREAMS * 2) throw e; } } };
    try { await Promise.all(Array.from({ length: STREAMS }, worker)); } finally { clearInterval(tick); this._abortAll(); }
    const end = Date.now(); if (!tWarm) return null;
    if (!counted && errors.length) throw errors[0];
    return Math.round(counted * 1000 / (end - tWarm));
  }
  _abortAll() { for (const r of this.reqs) r.destroy(); this.reqs.clear(); }

  _downOnce(count, until) {
    return this._req({ path: '/__down?bytes=' + DOWN_BYTES }).then((res) => new Promise((resolve, reject) => {
      const stop = setTimeout(() => { res.destroy(); resolve(); }, Math.max(0, until - Date.now()));
      res.on('data', (d) => count(d.length));
      res.on('end', () => { clearTimeout(stop); resolve(); }); res.on('error', (e) => { clearTimeout(stop); if (Date.now() >= until) resolve(); else reject(e); });
      res.on('close', () => { clearTimeout(stop); resolve(); });
    }));
  }
  _upOnce(count, until) {
    const chunk = Buffer.alloc(UP_CHUNK, 0x61);
    return new Promise((resolve, reject) => {
      this._req({ path: '/__up', method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': UP_BYTES, 'User-Agent': 'cranko-deck-speedtest' } }, (req) => {
        let sent = 0;
        const pump = () => {
          while (sent < UP_BYTES) {
            if (this.stopped || Date.now() >= until) { req.destroy(); return resolve(); }
            const n = Math.min(UP_CHUNK, UP_BYTES - sent); sent += n;
            const ok = req.write(n === UP_CHUNK ? chunk : chunk.subarray(0, n), () => count(n));
            if (!ok) return req.once('drain', pump);
          }
          req.end();
        };
        req.on('error', (e) => { if (Date.now() >= until || this.stopped) resolve(); else reject(e); });
        pump();
      }).then((res) => { res.resume(); res.on('end', resolve); res.on('close', resolve); }, (e) => (Date.now() >= until ? resolve() : reject(e)));
    });
  }

  async run() {
    if (this.running()) return { ok: false, error: 'O teste já está rodando' };
    this.stopped = false; this.agent = new https.Agent({ keepAlive: true, maxSockets: STREAMS + 2 });
    this.set({ phase: 'ping', down: null, up: null, ping: null, prog: 0, error: '' });
    try {
      const halt = () => { if (this.stopped) throw new Error('cancelado'); };
      const ping = await this._ping(); halt(); this.set({ ping, phase: 'down', prog: 0 });
      const down = await this._phase('down', DOWN_MS, (c, u) => this._downOnce(c, u)); halt(); this.set({ down, phase: 'up', prog: 0 });
      const up = await this._phase('up', UP_MS, (c, u) => this._upOnce(c, u)); halt();
      this.set({ up, phase: 'done', prog: 1000, at: Date.now() });
      return { ok: true, result: this.snapshot() };
    } catch (e) {
      this._abortAll();
      this.set({ phase: 'error', prog: 0, error: this.stopped ? 'Teste cancelado' : 'Sem internet ou servidor fora do ar', at: Date.now() });
      return { ok: false, error: this.state.error };
    } finally { this.agent.destroy(); this.agent = null; }
  }
  stop() { this.stopped = true; this._abortAll(); }
}

module.exports = { SpeedTest };
