'use strict';
// Teste de velocidade da internet (como fast.com / Speedtest): mede latência, depois baixa e envia dados de verdade
// por alguns segundos em várias conexões ao mesmo tempo, usando os servidores públicos de teste da Cloudflare.
// Emite 'update' durante o teste (velocidade parcial) e no fim. Velocidades em bytes/s.
// A Cloudflare limita testes repetidos (HTTP 429, por tamanho de pedido): aí o teste passa a pedir pedaços menores
// e, se tudo estiver bloqueado, avisa até quando esperar em vez de dizer que a internet caiu.
const https = require('https');
const EventEmitter = require('events');

const HOST = 'speed.cloudflare.com';
const DOWN_MS = 10000; const UP_MS = 10000; const WARM_MS = 1500;   // duração de cada fase; o começo (TCP acelerando) não conta
const STREAMS = 6; const UP_CHUNK = 64 * 1024;
const SIZES = [10e6, 5e6, 1e6];                                      // tamanho de cada pedido; desce um degrau a cada 429
const MIN_MS = 2000;                                                  // medido pelo menos isso depois do aquecimento = resultado vale

const p2 = (n) => (n < 10 ? '0' : '') + n;
class HttpError extends Error {
  constructor(status, retryAfter) { super('Servidor respondeu ' + status); this.status = status; this.retryAfter = retryAfter; }
}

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
      const req = https.request(Object.assign({ hostname: this.hostname, agent: this.agent, timeout: 8000 }, opts, { headers: Object.assign({ 'User-Agent': 'cranko-deck-speedtest' }, opts.headers) }), (res) => {
        if (res.statusCode >= 400) { res.resume(); return reject(new HttpError(res.statusCode, Number(res.headers['retry-after']) || 0)); }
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

  // roda a fase por `ms`: cada conexão repete `once(count, until, size)` até acabar o tempo; mede bytes depois do aquecimento
  async _phase(name, ms, once) {
    const t0 = Date.now(); let total = 0; let counted = 0; let tWarm = 0; const win = [];
    let level = 0; let limited = null; let fails = 0; let lastErr = null;
    const count = (n) => { total += n; if (tWarm) counted += n; };
    const tick = setInterval(() => {
      const now = Date.now(); if (!tWarm && now - t0 >= WARM_MS) tWarm = now;
      win.push([now, total]); while (win.length > 1 && now - win[0][0] > 2000) win.shift();
      const live = win.length > 1 ? (total - win[0][1]) * 1000 / (now - win[0][0]) : 0;
      const avg = tWarm && now > tWarm + 500 ? counted * 1000 / (now - tWarm) : live;
      this.set({ [name]: Math.round(avg), prog: Math.min(1000, Math.round((now - t0) * 1000 / ms)) });
    }, 500);
    const until = t0 + ms;
    const worker = async () => {
      while (!this.stopped && !limited && Date.now() < until) {
        const size = SIZES[level];
        try { await once(count, until, size); fails = 0; } catch (e) {
          if (this.stopped || Date.now() >= until) break;
          if (e.status === 429) {                                    // limite da Cloudflare: tenta pedaços menores
            if (SIZES[level] === size) level++;
            if (level >= SIZES.length) { limited = e; break; }
            continue;
          }
          lastErr = e; if (++fails > STREAMS * 2) break;
          await new Promise((r) => setTimeout(r, 300));
        }
      }
    };
    try { await Promise.all(Array.from({ length: STREAMS }, worker)); } finally { clearInterval(tick); this._abortAll(); }
    const end = Date.now();
    if (tWarm && counted > 0 && end - tWarm >= MIN_MS) return Math.round(counted * 1000 / (end - tWarm));
    if (this.stopped) return null;
    throw limited || lastErr || new Error('Sem dados');
  }
  _abortAll() { for (const r of this.reqs) r.destroy(); this.reqs.clear(); }

  _downOnce(count, until, size) {
    return this._req({ path: '/__down?bytes=' + size }).then((res) => new Promise((resolve, reject) => {
      const stop = setTimeout(() => { res.destroy(); resolve(); }, Math.max(0, until - Date.now()));
      res.on('data', (d) => count(d.length));
      res.on('end', () => { clearTimeout(stop); resolve(); }); res.on('error', (e) => { clearTimeout(stop); if (Date.now() >= until) resolve(); else reject(e); });
      res.on('close', () => { clearTimeout(stop); resolve(); });
    }));
  }
  _upOnce(count, until, size) {
    const chunk = Buffer.alloc(UP_CHUNK, 0x61); let sent = 0;
    return this._req({ path: '/__up', method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': size } }, (req) => {
      const pump = () => {
        while (sent < size) {
          if (this.stopped || Date.now() >= until) { req.destroy(); return; }
          const n = Math.min(UP_CHUNK, size - sent); sent += n;
          const ok = req.write(n === UP_CHUNK ? chunk : chunk.subarray(0, n), () => count(n));   // conta o que já saiu pela rede
          if (!ok) return req.once('drain', pump);
        }
        req.end();
      };
      req.on('error', () => { /* tratado pela promessa */ });
      pump();
    }).then((res) => new Promise((resolve) => { res.resume(); res.on('end', resolve); res.on('close', resolve); }), (e) => {
      if (e.status) throw e;
      if (Date.now() >= until || this.stopped) return undefined;
      throw e;
    });
  }

  async run() {
    if (this.running()) return { ok: false, error: 'O teste já está rodando' };
    this.stopped = false; this.agent = new https.Agent({ keepAlive: true, maxSockets: STREAMS + 2 });
    this.set({ phase: 'ping', down: null, up: null, ping: null, prog: 0, error: '' });
    try {
      const halt = () => { if (this.stopped) throw new Error('cancelado'); };
      const ping = await this._ping(); halt(); this.set({ ping, phase: 'down', prog: 0 });
      const down = await this._phase('down', DOWN_MS, (c, u, s) => this._downOnce(c, u, s)); halt(); this.set({ down, phase: 'up', prog: 0 });
      const up = await this._phase('up', UP_MS, (c, u, s) => this._upOnce(c, u, s)); halt();
      this.set({ up, phase: 'done', prog: 1000, at: Date.now() });
      return { ok: true, result: this.snapshot() };
    } catch (e) {
      this._abortAll();
      let msg = 'Sem internet ou servidor fora';
      if (this.stopped) msg = 'Teste cancelado';
      else if (e.status === 429) { const d = new Date(Date.now() + (e.retryAfter || 3600) * 1000); msg = 'Servidor limitou, tente às ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); }
      else if (e.status) msg = 'Erro ' + e.status + ' no servidor de teste';
      const keep = this.stopped ? {} : { [this.state.phase]: null };   // a fase que falhou não deixa número parcial na tela
      this.set(Object.assign(keep, { phase: 'error', prog: 0, error: msg, at: Date.now() }));
      return { ok: false, error: msg };
    } finally { this.agent.destroy(); this.agent = null; }
  }
  stop() { this.stopped = true; this._abortAll(); }
}

module.exports = { SpeedTest, HttpError };
