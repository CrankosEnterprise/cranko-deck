'use strict';
// Ping / rede: latência até alguns servidores, histórico e alerta de queda da internet
const { execFile } = require('child_process');
const EventEmitter = require('events');

const HIST = 30;

function pingOnce(host, timeoutMs) {
  return new Promise((resolve) => {
    if (!/^[A-Za-z0-9.\-:]+$/.test(host)) return resolve(null);           // só nomes/IPs (nada de argumentos extras)
    const args = process.platform === 'win32' ? ['-n', '1', '-w', String(timeoutMs), host] : ['-c', '1', '-W', String(Math.ceil(timeoutMs / 1000)), host];
    execFile('ping', args, { windowsHide: true, timeout: timeoutMs + 2000 }, (err, out) => {
      const m = /[=<]\s*(\d+(?:[.,]\d+)?)\s*ms/i.exec(String(out || ''));
      resolve(m ? Math.max(1, Math.round(parseFloat(m[1].replace(',', '.')))) : null);
    });
  });
}

class NetMon extends EventEmitter {
  constructor({ getConfig }) { super(); this.getConfig = getConfig; this.timer = null; this.state = new Map(); this.alert = ''; this.downTicks = 0; this.busy = false; }
  setActive(on) {
    if (on && !this.timer) { this.tick(); this.timer = setInterval(() => this.tick(), Math.max(2, this.getConfig().intervalSec || 5) * 1000); }
    if (!on && this.timer) { clearInterval(this.timer); this.timer = null; }
  }
  async tick() {
    if (this.busy) return; this.busy = true;
    try {
      const cfg = this.getConfig(); const targets = (cfg.targets || []).slice(0, 4);
      const res = await Promise.all(targets.map((t) => pingOnce(t.host, 1500)));
      targets.forEach((t, i) => {
        const k = t.name + '|' + t.host; const s = this.state.get(k) || { hist: [] };
        s.ms = res[i]; s.hist.push(res[i]); if (s.hist.length > HIST) s.hist.shift(); this.state.set(k, s);
      });
      const allDown = targets.length > 0 && res.every((x) => x == null);
      this.downTicks = allDown ? this.downTicks + 1 : 0;
      const slow = targets.map((t, i) => [t, res[i]]).filter(([, ms]) => ms != null && ms > (cfg.alertMs || 300));
      this.alert = this.downTicks >= 2 ? 'Internet caiu!' : (slow.length ? 'Latência alta: ' + slow[0][0].name + ' ' + slow[0][1] + ' ms' : '');
      this.emit('update', this.snapshot());
    } finally { this.busy = false; }
  }
  snapshot() {
    const cfg = this.getConfig();
    return { alert: this.alert, targets: (cfg.targets || []).slice(0, 4).map((t) => { const s = this.state.get(t.name + '|' + t.host) || { ms: null, hist: [] }; return { name: t.name, ms: s.ms, hist: s.hist.slice() }; }) };
  }
  stop() { this.setActive(false); }
}

module.exports = { NetMon, pingOnce };
