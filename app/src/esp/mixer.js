'use strict';
// Mixer de volume por aplicativo (sessões de áudio do Windows: IAudioSessionManager2 / ISimpleAudioVolume)
const EventEmitter = require('events');
const { PsWorker } = require('./psworker');

const PS1 = `
Add-Type -TypeDefinition @"
using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Text;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid ctx); int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] Boolean bMute, Guid ctx); int GetMute(out bool pbMute);
}
[Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume {
  int SetMasterVolume(float fLevel, ref Guid ctx); int GetMasterVolume(out float pfLevel);
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid ctx); int GetMute(out bool pbMute);
}
[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
  int GetState(out int s); int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string n); int a1(); int a2(); int a3(); int a4(); int a5(); int a6(); int a7();
  int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id); int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
  int GetProcessId(out uint pid); int IsSystemSoundsSession();
}
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator { int GetCount(out int n); int GetSession(int i, out IAudioSessionControl2 s); }
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 { int b1(); int b2(); int GetSessionEnumerator(out IAudioSessionEnumerator e); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int c1(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); }
[ComImport, Guid("BCDE0395-E52F-46B7-A9AF-9A75BA6E5D4B")] class MMDE { }
[Guid("00000001-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IClassFactory { int CreateInstance([MarshalAs(UnmanagedType.IUnknown)] object outer, ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object o); int LockServer(bool l); }
public class XdMix {
  [DllImport("MMDevAPI.dll")] static extern int DllGetClassObject(ref Guid clsid, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
  // sem registro COM (alguns Windows não têm): cria o enumerador direto da MMDevAPI.dll
  static IMMDeviceEnumerator En() {
    try { return new MMDE() as IMMDeviceEnumerator; } catch (Exception) { }
    Guid c = new Guid("BCDE0395-E52F-46B7-A9AF-9A75BA6E5D4B"); Guid cf = typeof(IClassFactory).GUID; object f; Marshal.ThrowExceptionForHR(DllGetClassObject(ref c, ref cf, out f));
    Guid ie = typeof(IMMDeviceEnumerator).GUID; object o; Marshal.ThrowExceptionForHR(((IClassFactory)f).CreateInstance(null, ref ie, out o)); return (IMMDeviceEnumerator)o;
  }
  static IMMDevice Dev() { IMMDevice d; Marshal.ThrowExceptionForHR(En().GetDefaultAudioEndpoint(0, 1, out d)); return d; }
  static IAudioEndpointVolume Master() { object o; Guid g = typeof(IAudioEndpointVolume).GUID; Marshal.ThrowExceptionForHR(Dev().Activate(ref g, 23, IntPtr.Zero, out o)); return (IAudioEndpointVolume)o; }
  static List<IAudioSessionControl2> Sessions() {
    var l = new List<IAudioSessionControl2>(); object o; Guid g = typeof(IAudioSessionManager2).GUID;
    Marshal.ThrowExceptionForHR(Dev().Activate(ref g, 23, IntPtr.Zero, out o));
    IAudioSessionEnumerator e; ((IAudioSessionManager2)o).GetSessionEnumerator(out e); int n; e.GetCount(out n);
    for (int i = 0; i < n; i++) { IAudioSessionControl2 s; if (e.GetSession(i, out s) == 0) l.Add(s); }
    return l;
  }
  static string Esc(string s) { var b = new StringBuilder(); foreach (char c in s ?? "") { if (c == '"' || c == '\\\\') b.Append('\\\\'); if (c >= ' ') b.Append(c); } return b.ToString(); }
  public static string List() {
    var sb = new StringBuilder("{\\"master\\":");
    try { var m = Master(); float v; bool mu; m.GetMasterVolumeLevelScalar(out v); m.GetMute(out mu); sb.Append("{\\"vol\\":" + Math.Round(v * 100) + ",\\"mute\\":" + (mu ? "true" : "false") + "}"); } catch (Exception) { sb.Append("null"); }
    sb.Append(",\\"apps\\":["); bool first = true;
    foreach (var s in Sessions()) {
      try {
        if (s.IsSystemSoundsSession() == 0) continue;
        uint pid; s.GetProcessId(out pid); int st; s.GetState(out st); if (st == 2) continue;
        string exe = ""; string title = "";
        try { var p = Process.GetProcessById((int)pid); exe = p.ProcessName; try { title = p.MainModule.FileVersionInfo.FileDescription; } catch (Exception) { } } catch (Exception) { continue; }
        var sv = (ISimpleAudioVolume)s; float v; bool mu; sv.GetMasterVolume(out v); sv.GetMute(out mu);
        if (!first) sb.Append(","); first = false;
        sb.Append("{\\"pid\\":" + pid + ",\\"exe\\":\\"" + Esc(exe) + "\\",\\"title\\":\\"" + Esc(title) + "\\",\\"active\\":" + (st == 1 ? "true" : "false") + ",\\"vol\\":" + Math.Round(v * 100) + ",\\"mute\\":" + (mu ? "true" : "false") + "}");
      } catch (Exception) { }
    }
    sb.Append("]}"); return sb.ToString();
  }
  static ISimpleAudioVolume Of(uint pid) { foreach (var s in Sessions()) { try { uint p; s.GetProcessId(out p); if (p == pid) return (ISimpleAudioVolume)s; } catch (Exception) { } } return null; }
  public static void Set(uint pid, int vol) { Guid z = Guid.Empty; var v = Of(pid); if (v != null) { v.SetMasterVolume(Math.Max(0, Math.Min(100, vol)) / 100f, ref z); if (vol > 0) v.SetMute(false, ref z); } }
  public static void Mute(uint pid) { Guid z = Guid.Empty; var v = Of(pid); if (v != null) { bool m; v.GetMute(out m); v.SetMute(!m, ref z); } }
  public static void MasterSet(int vol) { var m = Master(); m.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, vol)) / 100f, Guid.Empty); if (vol > 0) m.SetMute(false, Guid.Empty); }
  public static void MasterMute() { var m = Master(); bool mu; m.GetMute(out mu); m.SetMute(!mu, Guid.Empty); }
}
"@
[Console]::Out.WriteLine('ready')
while (($l = [Console]::In.ReadLine()) -ne $null) {
  try {
    $p = $l.Trim().Split(' ')
    switch ($p[0]) {
      'set' { [XdMix]::Set([uint32]$p[1], [int]$p[2]) }
      'mute' { [XdMix]::Mute([uint32]$p[1]) }
      'mset' { [XdMix]::MasterSet([int]$p[1]) }
      'mmute' { [XdMix]::MasterMute() }
    }
    [Console]::Out.WriteLine([XdMix]::List())
  } catch { [Console]::Out.WriteLine((@{ error = ('' + $_.Exception.Message).Trim() } | ConvertTo-Json -Compress)) }
}
`;

const NAMES = { spotify: 'Spotify', discord: 'Discord', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', opera: 'Opera', brave: 'Brave', obs64: 'OBS', vlc: 'VLC', steam: 'Steam', steamwebhelper: 'Steam', teams: 'Teams', 'ms-teams': 'Teams', zoom: 'Zoom', whatsapp: 'WhatsApp', telegram: 'Telegram' };
function friendly(a) {
  const k = String(a.exe || '').toLowerCase();
  if (NAMES[k]) return NAMES[k];
  const t = String(a.title || '').trim();
  if (t && t.length <= 16) return t;
  return k ? k.charAt(0).toUpperCase() + k.slice(1, 14) : 'App';
}

class Mixer extends EventEmitter {
  constructor({ dir }) {
    super();
    this.w = new PsWorker({ dir, name: 'xd-mixer', script: PS1, timeoutMs: 10000, native: 'mixer' });
    this.raw = { master: null, apps: [] }; this.cols = []; this.timer = null; this.wantN = 5; this.pins = []; this.error = '';
  }
  _take(line) {
    if (!line) { this.error = 'Mixer indisponível'; return; }
    try { const j = JSON.parse(line); if (j.error) { this.error = j.error; return; } this.raw = j; this.error = ''; this._cols(); this.emit('update', this.list()); } catch (_) { /* */ }
  }
  // colunas: 0 = volume geral; depois os apps fixados e os que estão tocando (um por programa)
  _cols() {
    const seen = new Map();
    for (const a of this.raw.apps || []) {
      const k = String(a.exe || '').toLowerCase(); const cur = seen.get(k);
      if (!cur || (a.active && !cur.active)) seen.set(k, a);
    }
    const apps = Array.from(seen.values());
    const pinned = this.pins.map((p) => apps.find((a) => String(a.exe).toLowerCase() === p.replace(/\.exe$/, ''))).filter(Boolean);
    const rest = apps.filter((a) => !pinned.includes(a)).sort((x, y) => (y.active - x.active) || friendly(x).localeCompare(friendly(y)));
    const cols = [];
    if (this.raw.master) cols.push({ kind: 'master', name: 'Geral', vol: this.raw.master.vol, mute: this.raw.master.mute });
    for (const a of pinned.concat(rest)) { if (cols.length >= this.wantN) break; cols.push({ kind: 'app', pid: a.pid, exe: a.exe, name: friendly(a), vol: a.vol, mute: a.mute, active: a.active }); }
    this.cols = cols;
  }
  list() { return this.cols.map((c) => ({ name: c.name, vol: c.vol, mute: c.mute })); }
  configure(n, pins) { this.wantN = n || 5; this.pins = (pins || []).map((x) => String(x).toLowerCase()); this._cols(); }
  setActive(on) {
    if (on && !this.timer) { this.refresh(); this.timer = setInterval(() => this.refresh(), 2000); }
    if (!on && this.timer) { clearInterval(this.timer); this.timer = null; this.w.stop(); }
  }
  async refresh() { this._take(await this.w.cmd('list')); }
  async set(i, vol) {
    const c = this.cols[i]; if (!c) return { ok: false, error: 'Coluna vazia' };
    c.vol = vol; this.emit('update', this.list());
    this._take(await this.w.cmd(c.kind === 'master' ? 'mset ' + Math.round(vol) : 'set ' + c.pid + ' ' + Math.round(vol)));
    return { ok: true };
  }
  async mute(i) {
    const c = this.cols[i]; if (!c) return { ok: false, error: 'Coluna vazia' };
    this._take(await this.w.cmd(c.kind === 'master' ? 'mmute' : 'mute ' + c.pid));
    return { ok: true };
  }
  stop() { this.setActive(false); this.w.stop(); }
}

module.exports = { Mixer, friendly, PS1 };
