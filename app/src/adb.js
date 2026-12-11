'use strict';
// Detecção do celular por USB (ADB), túnel reverso e abertura do painel
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');
const EventEmitter = require('events');

const PT_URL = 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip';

// ADB_MDNS=0: sem isso o servidor do adb escuta a porta UDP 5353 (mDNS, depuração sem fio) em todas as redes,
// e o Firewall do Windows pede permissão para o adb.exe. O app só usa USB + adb reverse, então não precisa dela.
const ADB_ENV = Object.assign({}, process.env, { ADB_MDNS: '0' });

function defaultExec(file, args, opts) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, env: ADB_ENV, timeout: (opts && opts.timeout) || 8000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || (err && err.message) || '') });
    });
  });
}

function parseDevices(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^(\S+)\s+(device|unauthorized|offline|recovery|sideload|bootloader|authorizing|no permissions)\b(.*)$/);
    if (!m) continue;
    const info = {};
    for (const kv of m[3].trim().split(/\s+/)) { const i = kv.indexOf(':'); if (i > 0) info[kv.slice(0, i)] = kv.slice(i + 1); }
    out.push({ serial: m[1], state: m[2] === 'authorizing' ? 'unauthorized' : m[2], model: (info.model || '').replace(/_/g, '-'), product: info.product || '', usb: !!info.usb, usbPath: info.usb || '', transport: info.transport_id || '' });
  }
  return out;
}

const MARKET = [[/^SM-A155/i, 'Galaxy A15'], [/^SM-A156/i, 'Galaxy A15 5G'], [/^SM-A055/i, 'Galaxy A05'], [/^SM-A256/i, 'Galaxy A25 5G'], [/^SM-A356/i, 'Galaxy A35 5G']];
function friendlyModel(model, market) {
  if (market && market.trim()) return market.trim();
  for (const [re, name] of MARKET) if (re.test(model || '')) return name;
  return model || 'Celular Android';
}

class Adb extends EventEmitter {
  constructor({ candidates, exec, sleep, now } = {}) {
    super();
    this.candidates = candidates || [];
    this.exec = exec || defaultExec;
    this.sleep = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.path = '';
    this.state = { status: 'searching', serial: '', model: '', android: '', battery: null, error: '' };
    this.timer = null;
    this.busy = false;
    this.tick = 0;
    this.port = 0;
    this.now = now || Date.now;
    this.badSince = 0; this.lastHeal = 0; this.lastKill = 0;
  }

  snapshot() { return Object.assign({ adbPath: this.path, adbFound: !!this.path }, this.state); }

  async resolve() {
    for (const c of this.candidates) {
      try { if (c && fs.existsSync(c)) { this.path = c; return c; } } catch (_) { /* */ }
    }
    const r = await this.exec('adb', ['version'], { timeout: 4000 });
    if (r.code === 0 && /Android Debug Bridge/i.test(r.stdout)) { this.path = 'adb'; return 'adb'; }
    this.path = '';
    return '';
  }

  run(args, opts) {
    const full = opts && opts.serial ? ['-s', opts.serial].concat(args) : args;
    return this.exec(this.path, full, opts);
  }

  start(interval) {
    this.stop();
    this.timer = setInterval(() => this.poll(), interval || 2000);
    if (this.timer.unref) this.timer.unref();
    return this.poll();
  }
  stop() { clearInterval(this.timer); this.timer = null; }

  _set(patch) {
    const before = this.state;
    this.state = Object.assign({}, before, patch);
    if (before.status !== this.state.status || before.serial !== this.state.serial) this.emit('change', this.snapshot());
  }

  async poll() {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!this.path) await this.resolve();
      if (!this.path) { this._set({ status: 'no-adb', serial: '' }); return; }
      const r = await this.run(['devices', '-l'], { timeout: 12000 });
      if (r.code !== 0) {
        this._set({ status: 'adb-error', error: r.stderr.slice(0, 200) });
        if (this.now() - this.lastKill > 15000) { this.lastKill = this.now(); await this.run(['start-server'], { timeout: 15000 }); }   // o servidor do ADB caiu: sobe de novo
        return;
      }
      const list = parseDevices(r.stdout);
      const ready = list.find((d) => d.state === 'device');
      const was = this.state.status === 'connected';
      if (ready) {
        this.badSince = 0;
        const moved = was && this.state.serial === ready.serial && ((ready.transport && this.state.transport && ready.transport !== this.state.transport) || (ready.usbPath && this.state.usbPath && ready.usbPath !== this.state.usbPath));
        if (!was || this.state.serial !== ready.serial || moved) {
          // conectou, ou o cabo foi tirado e colocado (mesmo numa troca rápida, entre uma checagem e outra): o túnel USB se perdeu e precisa ser refeito
          const info = await this.info(ready.serial, ready.model);
          this._set(Object.assign({ status: 'connected', serial: ready.serial, error: '', transport: ready.transport, usbPath: ready.usbPath }, info));
          this.emit('connected', this.snapshot());
        } else {
          this.tick++;
          if (this.tick % 15 === 0) { const info = await this.info(ready.serial, ready.model); this.state = Object.assign({}, this.state, info); }
          if (this.tick % 2 === 0 && this.port) await this.ensureReverse(ready.serial, this.port);
        }
        return;
      }
      const un = list.find((d) => d.state === 'unauthorized');
      const off = list.find((d) => d.state === 'offline');
      if (un) this._set({ status: 'unauthorized', serial: un.serial });
      else if (off) this._set({ status: 'offline', serial: off.serial });
      else this._set({ status: 'searching', serial: '' });
      // trocou de porta USB e o ADB ficou com o aparelho "offline" (ou sem nada): empurra a reconexão em vez de esperar para sempre
      if (off) {
        if (!this.badSince) this.badSince = this.now();
        const t = this.now() - this.badSince;
        if (t > 5000 && this.now() - this.lastHeal > 8000) { this.lastHeal = this.now(); await this.run(['reconnect', 'offline'], { timeout: 8000 }); }
        if (t > 25000 && this.now() - this.lastKill > 60000) { this.lastKill = this.now(); await this.run(['kill-server'], { timeout: 8000 }); await this.run(['start-server'], { timeout: 15000 }); }
      } else if (!un) this.badSince = 0;
      if (was && !ready) this.emit('disconnected');
    } finally { this.busy = false; }
  }

  async info(serial, rawModel) {
    const r = await this.run(['shell', 'getprop ro.product.model; getprop ro.product.marketname; getprop ro.build.version.release; dumpsys battery | grep level'], { serial, timeout: 8000 });
    const lines = r.stdout.split(/\r?\n/).map((s) => s.trim());
    const model = lines[0] || rawModel || '';
    const battery = (lines.join(' ').match(/level:\s*(\d+)/) || [])[1];
    return { model: friendlyModel(model, lines[1]), rawModel: model, android: lines[2] || '', battery: battery != null ? Number(battery) : null };
  }

  async ensureReverse(serial, port) {
    this.port = port;
    const list = await this.run(['reverse', '--list'], { serial });
    if (list.code === 0 && list.stdout.includes('tcp:' + port)) return true;
    const r = await this.run(['reverse', 'tcp:' + port, 'tcp:' + port], { serial });
    return r.code === 0;
  }

  async stayAwake(serial, on) {
    return this.run(['shell', 'svc power stayon ' + (on ? 'usb' : 'false')], { serial });
  }

  browserPackage(pref) { return pref === 'chrome' ? 'com.android.chrome' : pref === 'samsung' ? 'com.sec.android.app.sbrowser' : ''; }

  async launch(serial, port, browser) {
    const url = 'http://localhost:' + port + '/';
    const base = ['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, '--es', 'com.android.browser.application_id', 'cranko.deck'];
    const pkg = this.browserPackage(browser);
    let r = await this.run(pkg ? base.concat(['-p', pkg]) : base, { serial });
    if ((r.code !== 0 || /Error|does not exist/i.test(r.stdout + r.stderr)) && pkg) r = await this.run(base, { serial });
    return r.code === 0 && !/Error:/i.test(r.stdout);
  }

  // pacote do app que está na frente (para fechar só se for um navegador)
  async foregroundPackage(serial) {
    const r = await this.run(['shell', 'dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity" | head -2'], { serial, timeout: 8000 });
    const m = (r.stdout || '').match(/\s([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)\/[\w.$]+/i);
    return m ? m[1] : '';
  }
  async forceStop(serial, pkg) { return this.run(['shell', 'am', 'force-stop', pkg], { serial }); }
  async home(serial) { return this.run(['shell', 'input', 'keyevent', '3'], { serial }); }
  async isAwake(serial) {
    const r = await this.run(['shell', 'dumpsys power | grep -m1 mWakefulness='], { serial, timeout: 6000 });
    return /Awake/i.test(r.stdout || '');
  }
  // apaga a tela: tecla SLEEP; se ainda estiver acesa, usa o botão liga/desliga
  async screenOff(serial) {
    await this.run(['shell', 'input', 'keyevent', '223'], { serial });
    await this.sleepMs(700);
    if (await this.isAwake(serial)) await this.run(['shell', 'input', 'keyevent', '26'], { serial });
    return true;
  }
  sleepMs(ms) { return this.sleep(ms); }
  async dismissKeyguard(serial) { return this.run(['shell', 'wm', 'dismiss-keyguard'], { serial }); }

  async wake(serial) { return this.run(['shell', 'input', 'keyevent', '224'], { serial }); }

  async tap(serial) { return this.run(['shell', 'input', 'tap', '400', '400'], { serial }); }

  async repair() {
    if (!this.path) await this.resolve();
    if (!this.path) return false;
    await this.run(['kill-server'], { timeout: 8000 });
    await this.run(['start-server'], { timeout: 15000 });
    this.state = Object.assign({}, this.state, { status: 'searching', serial: '' });
    return this.poll().then(() => true);
  }
}

// Baixa o platform-tools oficial do Google (usado quando o adb.exe não veio junto no app)
function downloadPlatformTools(destDir, exec) {
  exec = exec || defaultExec;
  return new Promise((resolve, reject) => {
    fs.mkdirSync(destDir, { recursive: true });
    const zip = path.join(destDir, 'platform-tools.zip');
    const get = (url, hops) => {
      https.get(url, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 5) { res.resume(); return get(res.headers.location, hops + 1); }
        if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
        const ws = fs.createWriteStream(zip);
        res.pipe(ws);
        ws.on('finish', async () => {
          const r = await exec('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', "Expand-Archive -Force -LiteralPath '" + zip + "' -DestinationPath '" + destDir + "'"], { timeout: 120000 });
          try { fs.unlinkSync(zip); } catch (_) { /* */ }
          const exe = path.join(destDir, 'platform-tools', 'adb.exe');
          if (r.code === 0 && fs.existsSync(exe)) resolve(exe); else reject(new Error('Falha ao extrair: ' + r.stderr.slice(0, 200)));
        });
        ws.on('error', reject);
      }).on('error', reject);
    };
    get(PT_URL, 0);
  });
}

module.exports = { Adb, parseDevices, friendlyModel, downloadPlatformTools, PT_URL };
