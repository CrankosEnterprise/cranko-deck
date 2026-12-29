'use strict';
// Monitor de hardware do PC (CPU, RAM, GPU NVIDIA/AMD/Intel, disco, rede, temperaturas)
const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const EventEmitter = require('events');
const { execFile, spawn } = require('child_process');
const nativeHelper = require('./native-helper');

const NV_ARGS = ['--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total,power.draw,power.limit,clocks.current.graphics,clocks.current.memory,fan.speed', '--format=csv,noheader,nounits'];
const NV_PATHS = ['nvidia-smi', 'C:\\Windows\\System32\\nvidia-smi.exe', 'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe'];

// placas AMD pela ADL (atiadlxx.dll, vem com o driver Adrenalin): temperatura, uso, clocks, ventoinha e consumo sem admin.
// Uma entrada por placa física (a ADL repete a placa para cada saída de vídeo). Sem a DLL, Read() devolve vazio.
const ADL_CS = `
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class CdAdlGpu { public string name { get; set; } public int bus { get; set; } public bool igp { get; set; } public double temp { get; set; } public int load { get; set; } public int clock { get; set; } public int memClock { get; set; } public int fan { get; set; } public int fanRpm { get; set; } public double power { get; set; } public long memTotal { get; set; } }
public static class CdAdl {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  struct Info { public int iSize, iAdapterIndex; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string udid; public int bus, dev, fn, vendor; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string disp; public int present, exist; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string p1; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string p2; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string pnp; public int osIdx; }
  [StructLayout(LayoutKind.Sequential)]
  struct Perf { public int core, mem, dcef, gfx, uvd, vce, activity, l1, l2, l3, l4, l5, l6, busSpeed, lanes, maxLanes, vddc, vddci; }
  [StructLayout(LayoutKind.Sequential)]
  struct Fan { public int mode, ctl, speedMode, speed, target, targetTemp, minPerf, minLimit; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  struct Mem { public long size; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string type; public long bw, hyper, invisible, visible; }
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr Alloc(int size);
  static Alloc cb = (s) => Marshal.AllocHGlobal(s);
  [DllImport("atiadlxx.dll")] static extern int ADL2_Main_Control_Create(Alloc cb, int connected, out IntPtr ctx);
  [DllImport("atiadlxx.dll")] static extern int ADL2_Adapter_NumberOfAdapters_Get(IntPtr ctx, out int n);
  [DllImport("atiadlxx.dll")] static extern int ADL2_Adapter_AdapterInfo_Get(IntPtr ctx, [Out] Info[] info, int size);
  [DllImport("atiadlxx.dll")] static extern int ADL2_Adapter_MemoryInfo2_Get(IntPtr ctx, int idx, out Mem m);
  [DllImport("atiadlxx.dll")] static extern int ADL2_OverdriveN_Temperature_Get(IntPtr ctx, int idx, int type, out int t);
  [DllImport("atiadlxx.dll")] static extern int ADL2_OverdriveN_PerformanceStatus_Get(IntPtr ctx, int idx, out Perf p);
  [DllImport("atiadlxx.dll")] static extern int ADL2_OverdriveN_FanControl_Get(IntPtr ctx, int idx, ref Fan f);
  [DllImport("atiadlxx.dll")] static extern int ADL2_Overdrive6_CurrentPower_Get(IntPtr ctx, int idx, int type, out int p);
  static IntPtr ctx = IntPtr.Zero; static bool dead = false;
  static List<int> idx = new List<int>(); static List<CdAdlGpu> cards = new List<CdAdlGpu>();
  static bool Init() {
    if (dead) return false; if (ctx != IntPtr.Zero) return true;
    try {
      if (ADL2_Main_Control_Create(cb, 0, out ctx) != 0) { dead = true; return false; }
      int n; ADL2_Adapter_NumberOfAdapters_Get(ctx, out n); if (n <= 0) { dead = true; return false; }
      Info[] a = new Info[n]; ADL2_Adapter_AdapterInfo_Get(ctx, a, Marshal.SizeOf(typeof(Info)) * n);
      HashSet<int> seen = new HashSet<int>();
      foreach (Info x in a) {
        if (x.vendor != 1002 || !seen.Add(x.bus)) continue;
        Mem m; long total = 0; bool igp = false;
        if (ADL2_Adapter_MemoryInfo2_Get(ctx, x.iAdapterIndex, out m) == 0) { total = m.size; igp = m.type != null && (m.type.StartsWith("DDR") || m.type.StartsWith("LPDDR")); }
        idx.Add(x.iAdapterIndex); cards.Add(new CdAdlGpu { name = (x.name ?? "").Trim(), bus = x.bus, igp = igp, memTotal = igp ? 0 : total });
      }
      return true;
    } catch (Exception) { dead = true; return false; }
  }
  public static CdAdlGpu[] Read() {
    if (!Init()) return new CdAdlGpu[0];
    for (int i = 0; i < cards.Count; i++) {
      CdAdlGpu g = cards[i]; int a = idx[i]; int v;
      g.temp = ADL2_OverdriveN_Temperature_Get(ctx, a, 1, out v) == 0 && v > 0 ? v / 1000.0 : -1;
      Perf p; if (ADL2_OverdriveN_PerformanceStatus_Get(ctx, a, out p) == 0) { g.load = p.activity; g.clock = p.core / 100; g.memClock = p.mem / 100; } else { g.load = -1; g.clock = 0; g.memClock = 0; }
      Fan f = new Fan(); g.fan = -1; g.fanRpm = 0;
      if (ADL2_OverdriveN_FanControl_Get(ctx, a, ref f) == 0 && f.speed > 0) { if (f.speedMode == 1) g.fan = f.speed; else g.fanRpm = f.speed; }
      g.power = ADL2_Overdrive6_CurrentPower_Get(ctx, a, 0, out v) == 0 && v > 0 ? Math.Round(v / 256.0, 1) : -1;
    }
    return cards.ToArray();
  }
}
`;

// uso da CPU e da GPU como no Gerenciador de Tarefas, pelos contadores de desempenho do Windows (PDH, nomes em inglês,
// funciona em qualquer idioma, sem admin, ~2 ms por leitura). A DXGI diz qual contador (luid) é de qual placa.
const USE_CS = `
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class CdUse { public double cpu { get; set; } public double perf { get; set; } public Dictionary<string, double> gpu { get; set; } }
public class CdGpuAd { public string name { get; set; } public string luid { get; set; } }
public static class CdPdh {
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern int PdhOpenQueryW(string src, IntPtr user, out IntPtr q);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern int PdhAddEnglishCounterW(IntPtr q, string path, IntPtr user, out IntPtr c);
  [DllImport("pdh.dll")] static extern int PdhCollectQueryData(IntPtr q);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern int PdhGetFormattedCounterArrayW(IntPtr c, uint fmt, ref uint size, out uint count, IntPtr buf);
  const uint DBL = 0x200, NOCAP = 0x8000;
  static IntPtr q, cUtil, cPerf, cEng; static bool ok, dead;
  static bool Init() {
    if (ok) return true; if (dead) return false;
    if (PdhOpenQueryW(null, IntPtr.Zero, out q) != 0) { dead = true; return false; }
    string B = ((char)92).ToString();
    PdhAddEnglishCounterW(q, B + "Processor Information(_Total)" + B + "% Processor Utility", IntPtr.Zero, out cUtil);
    PdhAddEnglishCounterW(q, B + "Processor Information(_Total)" + B + "% Processor Performance", IntPtr.Zero, out cPerf);
    PdhAddEnglishCounterW(q, B + "GPU Engine(*)" + B + "Utilization Percentage", IntPtr.Zero, out cEng);
    PdhCollectQueryData(q); ok = true; return true;
  }
  static List<KeyValuePair<string, double>> Arr(IntPtr c) {
    var r = new List<KeyValuePair<string, double>>(); if (c == IntPtr.Zero) return r;
    uint size = 0, n; if (PdhGetFormattedCounterArrayW(c, DBL | NOCAP, ref size, out n, IntPtr.Zero) != unchecked((int)0x800007D2) || size == 0) return r;
    IntPtr buf = Marshal.AllocHGlobal((int)size);
    try {
      if (PdhGetFormattedCounterArrayW(c, DBL | NOCAP, ref size, out n, buf) != 0) return r;
      int step = IntPtr.Size + 16;
      for (int i = 0; i < n; i++) {
        IntPtr it = buf + i * step; string name = Marshal.PtrToStringUni(Marshal.ReadIntPtr(it));
        int st = Marshal.ReadInt32(it, IntPtr.Size); if (st != 0 && st != 1) continue;
        r.Add(new KeyValuePair<string, double>(name, BitConverter.Int64BitsToDouble(Marshal.ReadInt64(it, IntPtr.Size + 8))));
      }
    } finally { Marshal.FreeHGlobal(buf); }
    return r;
  }
  public static CdUse Read() {
    if (!Init() || PdhCollectQueryData(q) != 0) return null;
    var u = new CdUse { cpu = -1, perf = -1, gpu = new Dictionary<string, double>() };
    foreach (var kv in Arr(cUtil)) u.cpu = kv.Value;
    foreach (var kv in Arr(cPerf)) u.perf = kv.Value;
    // GPU: soma os processos em cada parte da placa (3D, vídeo, cópia...) e fica com a parte mais usada
    var eng = new Dictionary<string, double>();
    foreach (var kv in Arr(cEng)) {
      string s = kv.Key; int a = s.IndexOf("luid_"), p = s.IndexOf("_phys_"), e = s.IndexOf("_eng_");
      if (a < 0 || p < a || e < p) continue;
      int e2 = s.IndexOf('_', e + 5); string k = s.Substring(a + 5, p - a - 5).ToUpperInvariant() + "|" + s.Substring(e + 5, (e2 < 0 ? s.Length : e2) - e - 5);
      double v; eng.TryGetValue(k, out v); eng[k] = v + kv.Value;
    }
    foreach (var kv in eng) { string l = kv.Key.Substring(0, kv.Key.IndexOf('|')); double v; u.gpu.TryGetValue(l, out v); u.gpu[l] = Math.Round(Math.Min(100, Math.Max(v, kv.Value)), 1); }
    return u;
  }
}
public static class CdDxgi {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Desc1 { [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string desc; public uint vendor, device, subsys, rev; public UIntPtr vram, sysmem, shared; public uint luidLow; public int luidHigh; public uint flags; }
  [ComImport, Guid("29038f61-3839-4626-91fd-086879011a05"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAdapter1 { void a0(); void a1(); void a2(); void a3(); void a4(); void a5(); void a6(); [PreserveSig] int GetDesc1(out Desc1 d); }
  [ComImport, Guid("770aae78-f26f-4dba-a829-253c83d1b387"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFactory1 { void f0(); void f1(); void f2(); void f3(); void f4(); void f5(); void f6(); void f7(); void f8(); [PreserveSig] int EnumAdapters1(uint i, out IAdapter1 a); }
  [DllImport("dxgi.dll")] static extern int CreateDXGIFactory1(ref Guid riid, out IFactory1 f);
  // placas físicas (sem o adaptador de software da Microsoft) com o luid no mesmo formato dos contadores
  public static CdGpuAd[] List() {
    var r = new List<CdGpuAd>();
    try {
      Guid g = new Guid("770aae78-f26f-4dba-a829-253c83d1b387"); IFactory1 f;
      if (CreateDXGIFactory1(ref g, out f) != 0) return r.ToArray();
      for (uint i = 0; i < 16; i++) {
        IAdapter1 a; if (f.EnumAdapters1(i, out a) != 0) break;
        Desc1 d; if (a.GetDesc1(out d) == 0 && (d.flags & 2) == 0) r.Add(new CdGpuAd { name = d.desc, luid = string.Format("0x{0:X8}_0x{1:X8}", d.luidHigh, d.luidLow).ToUpperInvariant() });
      }
    } catch (Exception) { }
    return r.ToArray();
  }
}
`;

const WORKER = `
param([int]$Gpu = 0)
$ErrorActionPreference = 'SilentlyContinue'
$adl = $false
try { Add-Type -TypeDefinition @'
${ADL_CS}
'@ -ErrorAction Stop; $adl = $true } catch {}
$use = $false
try { Add-Type -TypeDefinition @'
${USE_CS}
'@ -ErrorAction Stop; $use = $true } catch {}
$i = 0
while ($true) {
  $rx = 0; $tx = 0
  foreach ($n in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($n.OperationalStatus -eq 'Up' -and $n.NetworkInterfaceType -ne 'Loopback' -and $n.NetworkInterfaceType -ne 'Tunnel') { $s = $n.GetIPv4Statistics(); $rx += $s.BytesReceived; $tx += $s.BytesSent }
  }
  $o = @{ rx = $rx; tx = $tx }
  if ($i % 3 -eq 0) { $p = Get-CimInstance Win32_Processor | Select-Object -First 1; if ($p) { $o.clock = $p.CurrentClockSpeed; $o.maxclock = $p.MaxClockSpeed; $o.name = $p.Name; $script:base = $p.MaxClockSpeed } }
  # velocidade configurada dos pentes de RAM (não muda com o PC ligado: lê uma vez só)
  if ($i -eq 0) { $rc = (Get-CimInstance Win32_PhysicalMemory | ForEach-Object { if ($_.ConfiguredClockSpeed) { $_.ConfiguredClockSpeed } else { $_.Speed } } | Where-Object { $_ -gt 0 } | Measure-Object -Minimum).Minimum; if ($rc) { $o.ramclk = [int]$rc } }
  # uso e clock da CPU como no Gerenciador de Tarefas: utilidade do processador e % de desempenho x clock base
  # (o CurrentClockSpeed fica parado no Ryzen); uso de cada placa de vídeo pela parte mais usada dela
  $u = $null; if ($use) { $u = [CdPdh]::Read() }
  if ($u) {
    if ($u.cpu -ge 0) { $o.cpuu = [math]::Round([math]::Min(100, $u.cpu), 1) }
    if ($script:base -and $u.perf -gt 0) { $o.clock = [math]::Round($script:base * $u.perf / 100) }
    $o.geng = $u.gpu
    if ($i % 30 -eq 0) { $o.gad = @([CdDxgi]::List()) }
  } elseif ($script:base) { try { $pf = Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation -Filter "Name='_Total'" -ErrorAction Stop; if ($pf -and $pf.PercentProcessorPerformance -gt 0) { $o.clock = [math]::Round($script:base * $pf.PercentProcessorPerformance / 100) } } catch {} }
  if ($i % 5 -eq 0) { $t = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature | Select-Object -First 1; if ($t) { $o.temp = [math]::Round(($t.CurrentTemperature / 10) - 273.15, 1) } }
  if ($adl) { $g = @([CdAdl]::Read()); if ($g.Count) { $o.amd = $g } }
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

// uma linha por placa NVIDIA
function parseNvidiaAll(csv) {
  return String(csv || '').split(/\r?\n/).filter((l) => l.trim()).map((line) => {
    const p = line.split(',').map((x) => x.trim());
    if (p.length < 5) return null;
    const v = (i) => (p[i] == null || /n\/a|not supported|\[/i.test(p[i]) ? null : num(p[i]));
    return { name: p[0], load: v(1), temp: v(2), memUsed: v(3), memTotal: v(4), power: v(5), powerLimit: v(6), clock: v(7), memClock: v(8), fan: v(9) };
  }).filter(Boolean);
}
function parseNvidia(csv) { return parseNvidiaAll(csv)[0] || null; }

// nomes curtos para caber ao lado de "CPU"/"GPU": "AMD Ryzen 5 3400G with Radeon Vega Graphics" -> "Ryzen 5 3400G"
const TM = /\((R|TM)\)|®|™/gi;
function shortCpu(n) {
  return String(n || '').replace(TM, '').replace(/\s+with Radeon.*$/i, '').replace(/\s+\d+-Core Processor$/i, '').replace(/@.*$/, '')
    .replace(/\b(CPU|Processor)\b/gi, '').replace(/^(AMD|Intel)\s+/i, '').replace(/\s+/g, ' ').trim();
}
// "AMD Radeon(TM) RX Vega 11 Graphics" -> "RX Vega 11"; "NVIDIA GeForce RTX 3060" -> "RTX 3060"
function shortGpu(n) {
  return String(n || '').replace(TM, '').replace(/^(AMD|NVIDIA|Intel)\s+/i, '').replace(/^(Radeon|GeForce)\s+/i, '').replace(/\s+Graphics$/i, '')
    .replace(/\s+/g, ' ').trim() || 'GPU';
}
// a ADL pode listar uma placa fantasma (ex.: vídeo integrado desligado na BIOS): bus -1, ou sem nome e sem nenhuma leitura
const realAmd = (x) => !!x && !(Number(x.bus) < 0) && (!!String(x.name || '').trim() || Number(x.temp) > 0 || Number(x.load) >= 0);
// placa AMD lida pela ADL: -1/0 = sem leitura
function amdGpu(x, load) {
  const pos = (v) => (Number(v) > 0 ? Number(v) : null);
  return {
    name: String(x.name || 'AMD Radeon'), load, temp: pos(x.temp), memUsed: null, memTotal: null, power: pos(x.power), powerLimit: null,
    clock: pos(x.clock), memClock: pos(x.memClock), fan: Number(x.fan) >= 0 ? Number(x.fan) : null, fanRpm: pos(x.fanRpm), igp: !!x.igp
  };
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
    this.nv = null; this.nvAll = []; this.amd = []; this.amdLoad = {}; this.nvPath = null; this.nvBusy = false; this.nvFail = 0; this.nvTick = 0; this.lhmTemp = null; this.lhmTick = 0; this.lhmFail = 0;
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
      const gpu = this.nvFail >= 2 ? '1' : '0';
      const nat = nativeHelper.spec('hw', [gpu]);   // worker nativo (mesmo JSON); sem ele, o PowerShell de sempre
      let p;
      if (nat) p = this.spawnFn(nat.file, nat.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      else {
        fs.mkdirSync(this.dir, { recursive: true });
        const file = path.join(this.dir, 'hw-worker.ps1');
        fs.writeFileSync(file, '\ufeff' + WORKER);
        p = this.spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, '-Gpu', gpu], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      }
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
    if (o.amd) {
      // a ADL dá o uso do instante: suaviza um pouco para a barra não pular
      this.amd = (Array.isArray(o.amd) ? o.amd : [o.amd]).filter(realAmd).map((x) => {
        const cur = Number(x.load) >= 0 ? Number(x.load) : null; const prev = this.amdLoad[x.bus];
        const load = cur == null ? null : prev == null ? cur : Math.round(prev * 0.5 + cur * 0.5); this.amdLoad[x.bus] = load;
        return amdGpu(x, load);
      });
      delete o.amd;
    }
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
        const all = err ? [] : parseNvidiaAll(stdout); const r = all[0];
        if (r) { this.nv = r; this.nvAll = all; this.nvPath = exe; this.nvBusy = false; return; }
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
    // placas de vídeo: dedicadas primeiro (a 1ª é a "principal"), integrada por último
    let gpus = (this.nv ? this.nvAll : []).map((g) => Object.assign({ fanRpm: null, igp: false }, g)).concat(this.amd.filter((g) => !g.igp), this.amd.filter((g) => g.igp));
    // uso de cada placa como no Gerenciador de Tarefas (contadores do Windows), achando a placa pelo nome
    const eng = this.w.geng; const ads = (Array.isArray(this.w.gad) ? this.w.gad : this.w.gad ? [this.w.gad] : []).slice();
    if (eng && ads.length) {
      const norm = (n) => String(n || '').replace(TM, '').replace(/\s+/g, ' ').trim().toLowerCase();
      gpus = gpus.map((g) => {
        const k = ads.findIndex((a) => norm(a.name) === norm(g.name)); if (k < 0) return g;
        const v = eng[String(ads.splice(k, 1)[0].luid).toUpperCase()];
        return v == null ? g : Object.assign({}, g, { load: Math.round(Number(v)) });
      });
      // placa sem leitura própria (Intel e outras): nome e uso só pelos contadores
      if (!gpus.length) gpus = ads.filter((a) => eng[String(a.luid).toUpperCase()] != null).map((a) => ({ name: String(a.name), load: Math.round(Number(eng[String(a.luid).toUpperCase()])), temp: null, memUsed: null, memTotal: null, power: null, powerLimit: null, clock: null, memClock: null, fan: null, fanRpm: null, igp: false }));
    }
    if (!gpus.length && this.w.gpu != null) gpus = [{ name: 'GPU', load: this.w.gpu, temp: null, memUsed: null, memTotal: null, power: null, powerLimit: null, clock: null, memClock: null, fan: null, fanRpm: null, igp: false }];
    gpus = gpus.map((g) => Object.assign({}, g, { short: shortGpu(g.name) }));
    const cpuName = String(this.w.name || (cpus[0] && cpus[0].model) || 'CPU').trim();
    // temperatura da CPU: LibreHardwareMonitor > zona térmica do Windows > sensor da parte gráfica do próprio processador
    // (Ryzen com vídeo integrado: CPU e GPU estão no mesmo chip, a ADL lê sem admin)
    const apu = gpus.find((g) => g.igp && g.temp != null);
    let temp = this.lhmTemp != null ? this.lhmTemp : (this.w.temp != null ? this.w.temp : null); let tempSrc = temp != null ? (this.lhmTemp != null ? 'lhm' : 'acpi') : null;
    if (temp == null && apu) { temp = apu.temp; tempSrc = 'apu'; }
    this.latest = {
      t: Date.now(),
      cpu: { name: cpuName, short: shortCpu(cpuName), load: this.w.cpuu != null ? Math.round(this.w.cpuu) : c.load, cores: c.cores, clock: this.w.clock || (cpus[0] && cpus[0].speed) || null, maxClock: this.w.maxclock || null, temp, tempSrc },
      ram: { total, used: total - free, pct: Math.round((1 - free / total) * 100), clock: this.w.ramclk || null },
      gpu: gpus[0] || null, gpus, disks: this.disks.map((d) => Object.assign({}, d, this.dio[d.letter] || { read: null, write: null, active: null })), net: { down: Math.round(this.net.down), up: Math.round(this.net.up) }, uptime: Math.round(os.uptime())
    };
    this.emit('sample', this.latest);
  }
}

module.exports = { HwMonitor, parseNvidia, parseNvidiaAll, shortCpu, shortGpu, cpuLoad, findLhmTemp, WORKER };
