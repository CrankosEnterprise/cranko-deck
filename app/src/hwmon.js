'use strict';
// Monitor de hardware do PC (CPU, RAM, GPU NVIDIA/AMD/Intel, disco, rede, temperaturas)
const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const EventEmitter = require('events');
const { execFile, spawn } = require('child_process');

const NV_ARGS = ['--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total,power.draw,power.limit,clocks.current.graphics,clocks.current.memory,fan.speed', '--format=csv,noheader,nounits'];
const NV_PATHS = ['nvidia-smi', 'C:\\Windows\\System32\\nvidia-smi.exe', 'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe'];

const WORKER = `
param([int]$Gpu = 0)
$ErrorActionPreference = 'SilentlyContinue'
$i = 0
while ($true) {
  $rx = 0; $tx = 0
  foreach ($n in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($n.OperationalStatus -eq 'Up' -and $n.NetworkInterfaceType -ne 'Loopback' -and $n.NetworkInterfaceType -ne 'Tunnel') { $s = $n.GetIPv4Statistics(); $rx += $s.BytesReceived; $tx += $s.BytesSent }
  }
  $o = @{ rx = $rx; tx = $tx }
  if ($i % 3 -eq 0) { $p = Get-CimInstance Win32_Processor | Select-Object -First 1; if ($p) { $o.clock = $p.CurrentClockSpeed; $o.maxclock = $p.MaxClockSpeed; $o.name = $p.Name } }
  if ($i % 5 -eq 0) { $t = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature | Select-Object -First 1; if ($t) { $o.temp = [math]::Round(($t.CurrentTemperature / 10) - 273.15, 1) } }
  if ($Gpu -eq 1 -and $i % 2 -eq 0) { $c = (Get-Counter '\\GPU Engine(*engtype_3D)\\Utilization Percentage').CounterSamples | Measure-Object CookedValue -Sum; if ($c) { $o.gpu = [math]::Min(100, [math]::Round($c.Sum, 0)) } }
  if ($i % 60 -eq 2) {
    $pm = @{}
    try {
      $phys = @(Get-PhysicalDisk)
      foreach ($pt in @(Get-Partition | Where-Object { $_.DriveLetter })) {
        $dk = Get-Disk -Number $pt.DiskNumber; $ph = $phys | Where-Object { "$($_.DeviceId)" -eq "$($pt.DiskNumber)" } | Select-Object -First 1
        $pm["$($pt.DriveLetter)"] = @{ model = "$($dk.FriendlyName)".Trim(); media = "$($ph.MediaType)"; bus = "$($dk.BusType)"; disk = [int]$pt.DiskNumber }
      }
    } catch {}
    $o.vols = @(Get-CimInstance Win32_LogicalDisk | ForEach-Object { $l = "$($_.DeviceID)".Substring(0, 1); $x = $pm[$l]; $v = @{ l = $l; label = "$($_.VolumeName)"; fs = "$($_.FileSystem)"; type = [int]$_.DriveType }; if ($x) { $v.model = $x.model; $v.media = $x.media; $v.bus = $x.bus; $v.disk = $x.disk }; $v })
  }
  $o.dio = @(Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk | Where-Object { $_.Name -ne '_Total' } | ForEach-Object { @{ n = "$($_.Name)"; rd = "$($_.DiskReadBytesPersec)"; wr = "$($_.DiskWriteBytesPersec)"; idle = "$($_.PercentIdleTime)"; ts = "$($_.Timestamp_Sys100NS)" } })
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush()
  $i++
  Start-Sleep -Milliseconds 1000
}
`;

const DRIVE_TYPE = { 2: 'removable', 3: 'local', 4: 'network', 5: 'optical', 6: 'ram' };
const num = (s) => { const n = parseFloat(String(s).replace(',', '.')); return Number.isFinite(n) ? n : null; };

function parseNvidia(csv) {
  const line = String(csv || '').split(/\r?\n/).find((l) => l.trim());
  if (!line) return null;
  const p = line.split(',').map((x) => x.trim());
  if (p.length < 5) return null;
  const v = (i) => (p[i] == null || /n\/a|not supported|\[/i.test(p[i]) ? null : num(p[i]));
  return { name: p[0], load: v(1), temp: v(2), memUsed: v(3), memTotal: v(4), power: v(5), powerLimit: v(6), clock: v(7), memClock: v(8), fan: v(9) };
}

function cpuLoad(prev, cur) {
  if (!prev) return { load: 0, cores: cur.map(() => 0) };
  let it = 0; let tt = 0; const cores = [];
  cur.forEach((c, i) => {
    const p = prev[i] || c; const t = c.total - p.total; const id = c.idle - p.idle;
    cores.push(t > 0 ? Math.round((1 - id / t) * 100) : 0);
    it += id; tt += t;
  });
  return { load: tt > 0 ? Math.round((1 - it / tt) * 100) : 0, cores };
}
const cpuTimes = () => os.cpus().map((c) => { const t = c.times; return { idle: t.idle, total: t.user + t.nice + t.sys + t.idle + t.irq }; });

// LibreHardwareMonitor / OpenHardwareMonitor (servidor web): procura a temperatura da CPU
function findLhmTemp(node, want) {
  let found = null;
  (function walk(n) {
    if (!n || found != null) return;
    const text = String(n.Text || '');
    if (n.Value && /°C/.test(n.Value) && want.test(text)) { found = num(String(n.Value).replace(/[^\d.,-]/g, '')); return; }
    (n.Children || []).forEach(walk);
  })(node);
  return found;
}

function httpJson(url, timeout) {
  return new Promise((resolve) => {
    try {
      const req = http.get(url, { timeout: timeout || 1500 }, (res) => {
        let d = ''; res.on('data', (c) => { d += c; if (d.length > 2e6) req.destroy(); });
        res.on('end', () => { try { resolve(JSON.parse(d)); } catch (_) { resolve(null); } });
      });
      req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); });
    } catch (_) { resolve(null); }
  });
}

class HwMonitor extends EventEmitter {
  constructor({ dir, getSettings, platform, execFileFn, spawnFn } = {}) {
    super();
    this.dir = dir || os.tmpdir(); this.getSettings = getSettings || (() => ({}));
    this.platform = platform || process.platform; this.execFileFn = execFileFn || execFile; this.spawnFn = spawnFn || spawn;
    this.timer = null; this.until = 0; this.consumers = () => 0;
    this.prevCpu = null; this.worker = null; this.workerBuf = ''; this.w = {}; this.lastNet = null; this.net = { down: 0, up: 0 };
    this.nv = null; this.nvPath = null; this.nvBusy = false; this.nvFail = 0; this.nvTick = 0; this.lhmTemp = null; this.lhmTick = 0; this.lhmFail = 0;
    this.disks = []; this.vols = null; this.dioPrev = {}; this.dio = {}; this.diskTick = 0; this.latest = null; this.lastActive = 0;
  }
  touch() { this.until = Date.now() + 6000; }
  active() { return this.consumers() > 0 || Date.now() < this.until; }
  start() { this.stop(); this.timer = setInterval(() => this.tick(), 1000); if (this.timer.unref) this.timer.unref(); this.tick(); }
  stop() { clearInterval(this.timer); this.timer = null; this._killWorker(); }

  _killWorker() { try { this.worker && this.worker.kill(); } catch (_) { /* */ } this.worker = null; }
  _ensureWorker() {
    if (this.worker || this.platform !== 'win32') return;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const file = path.join(this.dir, 'hw-worker.ps1');
      fs.writeFileSync(file, '\ufeff' + WORKER);
      const gpu = this.nvFail >= 2 ? '1' : '0';
      const p = this.spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, '-Gpu', gpu], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      p.stdout.on('data', (d) => {
        this.workerBuf += d;
        let i;
        while ((i = this.workerBuf.indexOf('\n')) >= 0) {
          const line = this.workerBuf.slice(0, i).trim(); this.workerBuf = this.workerBuf.slice(i + 1);
          try { this._onWorker(JSON.parse(line)); } catch (_) { /* linha incompleta */ }
        }
      });
      p.on('exit', () => { if (this.worker === p) this.worker = null; });
      p.on('error', () => { if (this.worker === p) this.worker = null; });
      this.worker = p;
    } catch (_) { this.worker = null; }
  }
  _onWorker(o) {
    const now = Date.now();
    if (o.rx != null && this.lastNet) { const dt = (now - this.lastNet.t) / 1000; if (dt > 0) this.net = { down: Math.max(0, (o.rx - this.lastNet.rx) / dt), up: Math.max(0, (o.tx - this.lastNet.tx) / dt) }; }
    if (o.rx != null) this.lastNet = { rx: o.rx, tx: o.tx, t: now };
    if (o.dio) { this._diskIo(Array.isArray(o.dio) ? o.dio : [o.dio]); delete o.dio; }
    if (o.vols) { const m = {}; (Array.isArray(o.vols) ? o.vols : [o.vols]).forEach((v) => { if (v && v.l) m[String(v.l).toUpperCase()] = v; }); this.vols = m; delete o.vols; this._disks(); }
    Object.assign(this.w, o);
  }

  _nvidia() {
    if (this.nvBusy || this.platform !== 'win32' || this.nvFail >= 2) return;
    this.nvBusy = true;
    const tryPath = (i) => {
      const exe = this.nvPath || NV_PATHS[i];
      if (!exe) { this.nvFail++; this.nvBusy = false; if (this.nvFail >= 2) this._killWorker(); return; }
      this.execFileFn(exe, NV_ARGS, { timeout: 4000, windowsHide: true }, (err, stdout) => {
        const r = err ? null : parseNvidia(stdout);
        if (r) { this.nv = r; this.nvPath = exe; this.nvBusy = false; return; }
        if (this.nvPath) { this.nvBusy = false; return; }
        tryPath(i + 1);
      });
    };
    tryPath(0);
  }

  async _lhm() {
    const url = this.getSettings().lhmUrl;
    if (!url || this.lhmFail > 3) return;
    const j = await httpJson(url);
    if (!j) { this.lhmFail++; return; }
    this.lhmFail = 0;
    this.lhmTemp = findLhmTemp(j, /CPU Package|Core \(Tctl\/Tdie\)|Tdie|Tctl|CPU Total|Core Average|Core #1\b/i);
  }

  // unidades do PC: espaço (statfs) + rótulo, tipo e disco físico (vêm do worker do PowerShell, a cada minuto)
  _disks() {
    const out = [];
    const letters = this.platform === 'win32' ? 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => l + ':\\') : ['/'];
    for (const root of letters) {
      try {
        if (this.platform === 'win32' && !fs.existsSync(root)) continue;
        const s = fs.statfsSync(root);
        const total = s.blocks * s.bsize; const free = s.bavail * s.bsize;
        if (!(total > 0)) continue;
        const letter = this.platform === 'win32' ? root[0] : '/'; const v = (this.vols && this.vols[letter]) || {};
        out.push({
          name: root.replace('\\', ''), letter, total, free, pct: Math.round((1 - free / total) * 100),
          label: v.label || '', fs: v.fs || '', type: DRIVE_TYPE[v.type] || 'local',
          model: v.model || '', media: v.media && !/unspecified|^0$/i.test(v.media) ? String(v.media) : '', bus: v.bus || '', disk: v.disk != null ? v.disk : null
        });
      } catch (_) { /* unidade sem mídia */ }
    }
    this.disks = out;
  }
  diskList() { if (!this.disks.length) this._disks(); return this.disks; }
  // atividade de cada disco físico (contadores brutos do Windows, iguais em qualquer idioma): instância "1 C: D:"
  // tempo ativo = 100 - % ocioso (como o Gerenciador de Tarefas); leitura/escrita em bytes/s. Vale para cada letra do disco.
  _diskIo(list) {
    const out = {};
    for (const x of list) {
      if (!x || !x.n) continue;
      const cur = { rd: Number(x.rd), wr: Number(x.wr), idle: Number(x.idle), ts: Number(x.ts) }; const p = this.dioPrev[x.n]; this.dioPrev[x.n] = cur;
      if (!p || !(cur.ts > p.ts)) continue;
      const dt = cur.ts - p.ts; const sec = dt / 1e7;
      const io = { read: Math.max(0, (cur.rd - p.rd) / sec), write: Math.max(0, (cur.wr - p.wr) / sec), active: Math.max(0, Math.min(100, 100 * (1 - (cur.idle - p.idle) / dt))) };
      const m = String(x.n).match(/[A-Z](?=:)/gi) || []; for (const L of m) out[L.toUpperCase()] = io;
    }
    this.dio = out;
  }

  tick() {
    const active = this.active();
    if (!active) { if (this.lastActive && Date.now() - this.lastActive > 20000) this._killWorker(); return; }
    this.lastActive = Date.now();
    this._ensureWorker();
    const cur = cpuTimes(); const c = cpuLoad(this.prevCpu, cur); this.prevCpu = cur;
    if (this.nvTick++ % 2 === 0) this._nvidia();
    if (this.lhmTick++ % 3 === 0) this._lhm();
    if (this.diskTick++ % 30 === 0) this._disks();
    const total = os.totalmem(); const free = os.freemem();
    const cpus = os.cpus();
    const gpu = this.nv ? this.nv : (this.w.gpu != null ? { name: 'GPU', load: this.w.gpu, temp: null, memUsed: null, memTotal: null, power: null, powerLimit: null, clock: null, memClock: null, fan: null } : null);
    const temp = this.lhmTemp != null ? this.lhmTemp : (this.w.temp != null ? this.w.temp : null);
    this.latest = {
      t: Date.now(),
      cpu: { name: this.w.name || (cpus[0] && cpus[0].model.trim()) || 'CPU', load: c.load, cores: c.cores, clock: this.w.clock || (cpus[0] && cpus[0].speed) || null, maxClock: this.w.maxclock || null, temp },
      ram: { total, used: total - free, pct: Math.round((1 - free / total) * 100) },
      gpu, disks: this.disks.map((d) => Object.assign({}, d, this.dio[d.letter] || { read: null, write: null, active: null })), net: { down: Math.round(this.net.down), up: Math.round(this.net.up) }, uptime: Math.round(os.uptime())
    };
    this.emit('sample', this.latest);
  }
}

module.exports = { HwMonitor, parseNvidia, cpuLoad, findLhmTemp, WORKER };
