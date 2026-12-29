// Cranko Deck - workers nativos do Windows (no lugar dos PowerShell que ficavam abertos).
// Um só programa, um modo por processo, cada modo com exatamente o mesmo protocolo de linhas do script PowerShell que substitui:
//   keys   (actions.js)         entrada "K 17,65" / "Q"
//   mute   (pcmute.js)          entrada "get|mute|unmute|unmuteall|dev" -> "m0|m1|d:<id>|err"
//   mixer  (esp/mixer.js)       entrada "list|set <pid> <vol>|mute <pid>|mset <vol>|mmute" -> JSON
//   fg     (esp/foreground.js)  saída: nome do processo em foco quando muda
//   hw     (hwmon.js)           saída: uma linha JSON por segundo (arg: 1 = medir a GPU pelos contadores)
//   media  (media.js)           saída: uma linha JSON por segundo (controles de mídia do Windows)
//   bat    (esp/battery.js)     saída: uma linha JSON quando muda a bateria ou a presença dos aparelhos sem fio
// Compilado na máquina do usuário pelo csc.exe do .NET Framework 4 que vem no Windows (C# 5: nada de $"", ?. ou =>
// em propriedades). Se a compilação falhar, o app continua usando os PowerShell de antes.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Management;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace CrankoHelper {

// ---------- JSON mínimo (só escrita) ----------
public class Js {
  readonly StringBuilder b = new StringBuilder(); bool first = true; readonly bool arr;
  public Js(bool array) { arr = array; b.Append(array ? '[' : '{'); }
  public static string Q(string s) {
    var o = new StringBuilder("\"");
    foreach (char c in s ?? "") {
      switch (c) {
        case '"': o.Append("\\\""); break;
        case '\\': o.Append("\\\\"); break;
        case '\n': o.Append("\\n"); break;
        case '\r': o.Append("\\r"); break;
        case '\t': o.Append("\\t"); break;
        default: if (c < ' ') o.Append("\\u" + ((int)c).ToString("x4")); else o.Append(c); break;
      }
    }
    return o.Append('"').ToString();
  }
  public static string N(double v) { if (double.IsNaN(v) || double.IsInfinity(v)) return "null"; return v.ToString("R", CultureInfo.InvariantCulture); }
  void Key(string k) { if (!first) b.Append(','); first = false; if (!arr) b.Append(Q(k)).Append(':'); }
  public Js Raw(string k, string json) { Key(k); b.Append(json); return this; }
  public Js S(string k, string v) { return Raw(k, Q(v)); }
  public Js D(string k, double v) { return Raw(k, N(v)); }
  public Js L(string k, long v) { return Raw(k, v.ToString(CultureInfo.InvariantCulture)); }
  public Js B(string k, bool v) { return Raw(k, v ? "true" : "false"); }
  public Js Add(string json) { return Raw(null, json); }
  public override string ToString() { return b.ToString() + (arr ? "]" : "}"); }
}

public static class Io {
  static readonly TextWriter w = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
  static readonly TextReader r = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
  // o app fechou o cano (saiu ou matou o worker): termina junto
  public static void Line(string s) { try { w.WriteLine(s); } catch (Exception) { Environment.Exit(0); } }
  public static string Read() { try { return r.ReadLine(); } catch (Exception) { return null; } }
}

public static class Program {
  [MTAThread]
  public static int Main(string[] args) {
    string mode = args.Length > 0 ? args[0] : "";
    try {
      switch (mode) {
        case "keys": Keys.Run(); break;
        case "mute": MuteMode.Run(); break;
        case "mixer": MixerMode.Run(); break;
        case "fg": Fg.Run(); break;
        case "hw": Hw.Run(args.Length > 1 && args[1] == "1"); break;
        case "media": Media.Run(); break;
        case "bat": Bat.Run(); break;
        case "ping": Io.Line("pong"); break;
        default: return 2;
      }
    } catch (Exception) { return 1; }
    return 0;
  }
}

// ---------- teclas ----------
public static class Keys {
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static void Run() {
    string line;
    while ((line = Io.Read()) != null) {
      var p = line.Split(' ');
      if (p[0] == "Q") break;
      if (p[0] != "K" || p.Length < 2) continue;
      var codes = new List<int>();
      foreach (var t in p[1].Split(',')) { int c; if (int.TryParse(t, out c)) codes.Add(c); }
      foreach (int c in codes) keybd_event((byte)(c & 255), 0, (uint)(c >= 256 ? 1 : 0), UIntPtr.Zero);
      codes.Reverse();
      foreach (int c in codes) keybd_event((byte)(c & 255), 0, (uint)(c >= 256 ? 3 : 2), UIntPtr.Zero);
    }
  }
}

// ---------- programa em foco ----------
public static class Fg {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static void Run() {
    Io.Line("ready");
    string last = "";
    while (true) {
      string n = "";
      try { uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); if (pid != 0) { using (var p = Process.GetProcessById((int)pid)) n = p.ProcessName; } } catch (Exception) { n = ""; }
      if (n != last) { last = n; Io.Line(n); }
      Thread.Sleep(700);
    }
  }
}

// ---------- áudio do Windows (Core Audio) ----------
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid ctx);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid ctx);
  int GetMute(out bool pbMute);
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
interface IMMDevice {
  int Activate(ref Guid id, int clsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
  int OpenPropertyStore(int access, out IntPtr props);
  int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  int GetState(out int state);
}
[Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection { int GetCount(out uint n); int Item(uint i, out IMMDevice dev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}
[ComImport, Guid("BCDE0395-E52F-46B7-A9AF-9A75BA6E5D4B")] class MMDeviceEnumeratorComObject { }
[Guid("00000001-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IClassFactory { int CreateInstance([MarshalAs(UnmanagedType.IUnknown)] object outer, ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object o); int LockServer(bool l); }

static class CoreAudio {
  [DllImport("MMDevAPI.dll")] static extern int DllGetClassObject(ref Guid clsid, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
  // sem registro COM (alguns Windows não têm): cria o enumerador direto da MMDevAPI.dll
  public static IMMDeviceEnumerator En() {
    try { var e = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator; if (e != null) return e; } catch (Exception) { }
    Guid c = new Guid("BCDE0395-E52F-46B7-A9AF-9A75BA6E5D4B"); Guid cf = typeof(IClassFactory).GUID; object f; Marshal.ThrowExceptionForHR(DllGetClassObject(ref c, ref cf, out f));
    Guid ie = typeof(IMMDeviceEnumerator).GUID; object o; Marshal.ThrowExceptionForHR(((IClassFactory)f).CreateInstance(null, ref ie, out o)); return (IMMDeviceEnumerator)o;
  }
  public static IMMDevice Default() { IMMDevice d; Marshal.ThrowExceptionForHR(En().GetDefaultAudioEndpoint(0, 1, out d)); return d; }
  public static IAudioEndpointVolume VolOf(IMMDevice d) { object o; Guid g = typeof(IAudioEndpointVolume).GUID; Marshal.ThrowExceptionForHR(d.Activate(ref g, 23, IntPtr.Zero, out o)); return (IAudioEndpointVolume)o; }
  public static string IdOf(IMMDevice d) { string s; Marshal.ThrowExceptionForHR(d.GetId(out s)); return s; }
  public static List<IMMDevice> Active() {
    var l = new List<IMMDevice>(); IMMDeviceCollection c; Marshal.ThrowExceptionForHR(En().EnumAudioEndpoints(0, 1, out c));
    uint n; c.GetCount(out n);
    for (uint i = 0; i < n; i++) { IMMDevice d; if (c.Item(i, out d) == 0) l.Add(d); }
    return l;
  }
}

// silencia o PC enquanto o celular toca o áudio (mesmo comportamento do xd-mute.ps1)
public static class MuteMode {
  static readonly Dictionary<string, bool> ours = new Dictionary<string, bool>();
  static int AllMuted() {
    int r = 1;
    foreach (var d in CoreAudio.Active()) { try { bool m; Marshal.ThrowExceptionForHR(CoreAudio.VolOf(d).GetMute(out m)); if (!m) r = 0; } catch (Exception) { } }
    return r;
  }
  static void MuteAll() {
    foreach (var d in CoreAudio.Active()) {
      try { var v = CoreAudio.VolOf(d); bool m; Marshal.ThrowExceptionForHR(v.GetMute(out m)); if (!m) { Marshal.ThrowExceptionForHR(v.SetMute(true, Guid.Empty)); ours[CoreAudio.IdOf(d)] = true; } } catch (Exception) { }
    }
  }
  static void UnmuteOurs() {
    foreach (var d in CoreAudio.Active()) { try { if (ours.ContainsKey(CoreAudio.IdOf(d))) Marshal.ThrowExceptionForHR(CoreAudio.VolOf(d).SetMute(false, Guid.Empty)); } catch (Exception) { } }
    ours.Clear();
  }
  static void UnmuteAll() {
    foreach (var d in CoreAudio.Active()) { try { Marshal.ThrowExceptionForHR(CoreAudio.VolOf(d).SetMute(false, Guid.Empty)); } catch (Exception) { } }
    ours.Clear();
  }
  public static void Run() {
    Io.Line("ready");
    string l;
    while ((l = Io.Read()) != null) {
      try {
        string c = l.Trim();
        if (c == "dev") { Io.Line("d:" + CoreAudio.IdOf(CoreAudio.Default())); continue; }
        if (c == "mute") MuteAll();
        else if (c == "unmute") UnmuteOurs();
        else if (c == "unmuteall") UnmuteAll();
        Io.Line(AllMuted() == 1 ? "m1" : "m0");
      } catch (Exception) { Io.Line("err"); }
    }
  }
}

// mixer de volume por aplicativo (mesmo JSON do xd-mixer.ps1)
public static class MixerMode {
  static IAudioEndpointVolume Master() { return CoreAudio.VolOf(CoreAudio.Default()); }
  static List<IAudioSessionControl2> Sessions() {
    var l = new List<IAudioSessionControl2>(); object o; Guid g = typeof(IAudioSessionManager2).GUID;
    Marshal.ThrowExceptionForHR(CoreAudio.Default().Activate(ref g, 23, IntPtr.Zero, out o));
    IAudioSessionEnumerator e; ((IAudioSessionManager2)o).GetSessionEnumerator(out e); int n; e.GetCount(out n);
    for (int i = 0; i < n; i++) { IAudioSessionControl2 s; if (e.GetSession(i, out s) == 0) l.Add(s); }
    return l;
  }
  static string Esc(string s) { var b = new StringBuilder(); foreach (char c in s ?? "") { if (c == '"' || c == '\\') b.Append('\\'); if (c >= ' ') b.Append(c); } return b.ToString(); }
  static string List() {
    var sb = new StringBuilder("{\"master\":");
    try { var m = Master(); float v; bool mu; m.GetMasterVolumeLevelScalar(out v); m.GetMute(out mu); sb.Append("{\"vol\":" + Math.Round(v * 100) + ",\"mute\":" + (mu ? "true" : "false") + "}"); } catch (Exception) { sb.Append("null"); }
    sb.Append(",\"apps\":["); bool first = true;
    foreach (var s in Sessions()) {
      try {
        if (s.IsSystemSoundsSession() == 0) continue;
        uint pid; s.GetProcessId(out pid); int st; s.GetState(out st); if (st == 2) continue;
        string exe = ""; string title = "";
        try { using (var p = Process.GetProcessById((int)pid)) { exe = p.ProcessName; try { title = p.MainModule.FileVersionInfo.FileDescription; } catch (Exception) { } } } catch (Exception) { continue; }
        var sv = (ISimpleAudioVolume)s; float v; bool mu; sv.GetMasterVolume(out v); sv.GetMute(out mu);
        if (!first) sb.Append(","); first = false;
        sb.Append("{\"pid\":" + pid + ",\"exe\":\"" + Esc(exe) + "\",\"title\":\"" + Esc(title) + "\",\"active\":" + (st == 1 ? "true" : "false") + ",\"vol\":" + Math.Round(v * 100) + ",\"mute\":" + (mu ? "true" : "false") + "}");
      } catch (Exception) { }
    }
    sb.Append("]}"); return sb.ToString();
  }
  static ISimpleAudioVolume Of(uint pid) { foreach (var s in Sessions()) { try { uint p; s.GetProcessId(out p); if (p == pid) return (ISimpleAudioVolume)s; } catch (Exception) { } } return null; }
  static void Set(uint pid, int vol) { Guid z = Guid.Empty; var v = Of(pid); if (v != null) { v.SetMasterVolume(Math.Max(0, Math.Min(100, vol)) / 100f, ref z); if (vol > 0) v.SetMute(false, ref z); } }
  static void Mute(uint pid) { Guid z = Guid.Empty; var v = Of(pid); if (v != null) { bool m; v.GetMute(out m); v.SetMute(!m, ref z); } }
  static void MasterSet(int vol) { var m = Master(); m.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, vol)) / 100f, Guid.Empty); if (vol > 0) m.SetMute(false, Guid.Empty); }
  static void MasterMute() { var m = Master(); bool mu; m.GetMute(out mu); m.SetMute(!mu, Guid.Empty); }
  public static void Run() {
    Io.Line("ready");
    string l;
    while ((l = Io.Read()) != null) {
      try {
        var p = l.Trim().Split(' ');
        switch (p[0]) {
          case "set": Set(uint.Parse(p[1]), int.Parse(p[2])); break;
          case "mute": Mute(uint.Parse(p[1])); break;
          case "mset": MasterSet(int.Parse(p[1])); break;
          case "mmute": MasterMute(); break;
        }
        Io.Line(List());
      } catch (Exception e) { Io.Line(new Js(false).S("error", (e.Message ?? "").Trim()).ToString()); }
    }
  }
}

// ---------- monitor de hardware (mesmo JSON do hw-worker.ps1) ----------
public class CdAdlGpu { public string name; public int bus; public bool igp; public double temp; public int load; public int clock; public int memClock; public int fan; public int fanRpm; public double power; public long memTotal; }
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
  static Alloc cb = AllocMem;
  static IntPtr AllocMem(int s) { return Marshal.AllocHGlobal(s); }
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

public class CdUse { public double cpu; public double perf; public double g3d = -1; public Dictionary<string, double> gpu; }
public class CdGpuAd { public string name; public string luid; }
// uso da CPU e da GPU como no Gerenciador de Tarefas (contadores PDH em inglês, qualquer idioma, sem admin)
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
    PdhAddEnglishCounterW(q, "\\Processor Information(_Total)\\% Processor Utility", IntPtr.Zero, out cUtil);
    PdhAddEnglishCounterW(q, "\\Processor Information(_Total)\\% Processor Performance", IntPtr.Zero, out cPerf);
    PdhAddEnglishCounterW(q, "\\GPU Engine(*)\\Utilization Percentage", IntPtr.Zero, out cEng);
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
    var eng = new Dictionary<string, double>(); double s3d = 0; bool any3d = false;
    foreach (var kv in Arr(cEng)) {
      string s = kv.Key;
      if (s.IndexOf("engtype_3D", StringComparison.OrdinalIgnoreCase) >= 0) { s3d += kv.Value; any3d = true; }
      int a = s.IndexOf("luid_"), p = s.IndexOf("_phys_"), e = s.IndexOf("_eng_");
      if (a < 0 || p < a || e < p) continue;
      int e2 = s.IndexOf('_', e + 5); string k = s.Substring(a + 5, p - a - 5).ToUpperInvariant() + "|" + s.Substring(e + 5, (e2 < 0 ? s.Length : e2) - e - 5);
      double v; eng.TryGetValue(k, out v); eng[k] = v + kv.Value;
    }
    if (any3d) u.g3d = s3d;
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
  public static List<CdGpuAd> List() {
    var r = new List<CdGpuAd>();
    try {
      Guid g = new Guid("770aae78-f26f-4dba-a829-253c83d1b387"); IFactory1 f;
      if (CreateDXGIFactory1(ref g, out f) != 0) return r;
      for (uint i = 0; i < 16; i++) {
        IAdapter1 a; if (f.EnumAdapters1(i, out a) != 0) break;
        Desc1 d; if (a.GetDesc1(out d) == 0 && (d.flags & 2) == 0) r.Add(new CdGpuAd { name = d.desc, luid = string.Format("0x{0:X8}_0x{1:X8}", d.luidHigh, d.luidLow).ToUpperInvariant() });
      }
    } catch (Exception) { }
    return r;
  }
}

public static class Hw {
  static readonly string[] Media = { "Unspecified", "", "", "HDD", "SSD", "SCM" };
  static readonly string[] Bus = { "Unknown", "SCSI", "ATAPI", "ATA", "1394", "SSA", "Fibre Channel", "USB", "RAID", "iSCSI", "SAS", "SATA", "SD", "MMC", "Virtual", "File Backed Virtual", "Storage Spaces", "NVMe", "SCM", "UFS" };
  static string Name(string[] t, object v) { try { int i = Convert.ToInt32(v); return i >= 0 && i < t.Length && t[i] != "" ? t[i] : i.ToString(CultureInfo.InvariantCulture); } catch (Exception) { return ""; } }
  static string Str(object v) { return v == null ? "" : Convert.ToString(v, CultureInfo.InvariantCulture); }
  static ManagementObjectCollection Wmi(string scope, string query) { return new ManagementObjectSearcher(scope, query).Get(); }

  static string Vols() {
    var pm = new Dictionary<string, string[]>(); var pmDisk = new Dictionary<string, int>();
    try {
      const string ST = "root\\Microsoft\\Windows\\Storage";
      var media = new Dictionary<string, string>();
      foreach (ManagementObject ph in Wmi(ST, "SELECT DeviceId, MediaType FROM MSFT_PhysicalDisk")) { string id = Str(ph["DeviceId"]); if (!media.ContainsKey(id)) media[id] = Name(Media, ph["MediaType"]); }
      var disks = new Dictionary<string, string[]>();
      foreach (ManagementObject dk in Wmi(ST, "SELECT Number, FriendlyName, BusType FROM MSFT_Disk")) disks[Str(dk["Number"])] = new[] { Str(dk["FriendlyName"]).Trim(), Name(Bus, dk["BusType"]) };
      foreach (ManagementObject pt in Wmi(ST, "SELECT DriveLetter, DiskNumber FROM MSFT_Partition")) {
        object dl = pt["DriveLetter"]; if (dl == null) continue; char c = Convert.ToChar(dl); if (c == '\0' || c == ' ') continue;
        string num = Str(pt["DiskNumber"]); string[] dk; disks.TryGetValue(num, out dk); string md; media.TryGetValue(num, out md);
        pm[c.ToString()] = new[] { dk != null ? dk[0] : "", md ?? "", dk != null ? dk[1] : "" }; pmDisk[c.ToString()] = Convert.ToInt32(pt["DiskNumber"]);
      }
    } catch (Exception) { }
    var arr = new Js(true);
    foreach (ManagementObject ld in Wmi("root\\cimv2", "SELECT DeviceID, VolumeName, FileSystem, DriveType FROM Win32_LogicalDisk")) {
      string l = Str(ld["DeviceID"]); if (l.Length == 0) continue; l = l.Substring(0, 1);
      var v = new Js(false).S("l", l).S("label", Str(ld["VolumeName"])).S("fs", Str(ld["FileSystem"])).L("type", Convert.ToInt64(ld["DriveType"] ?? 0));
      string[] x; if (pm.TryGetValue(l, out x)) v.S("model", x[0]).S("media", x[1]).S("bus", x[2]).L("disk", pmDisk[l]);
      arr.Add(v.ToString());
    }
    return arr.ToString();
  }

  public static void Run(bool gpuCounters) {
    bool adl = true, use = true; double baseClock = 0;
    for (int i = 0; ; i++) {
      var o = new Js(false);
      long rx = 0, tx = 0;
      try {
        foreach (var n in NetworkInterface.GetAllNetworkInterfaces()) {
          if (n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback && n.NetworkInterfaceType != NetworkInterfaceType.Tunnel) { var s = n.GetIPv4Statistics(); rx += s.BytesReceived; tx += s.BytesSent; }
        }
      } catch (Exception) { }
      o.L("rx", rx).L("tx", tx);
      if (i % 3 == 0) {
        try {
          foreach (ManagementObject p in Wmi("root\\cimv2", "SELECT CurrentClockSpeed, MaxClockSpeed, Name FROM Win32_Processor")) {
            o.L("clock", Convert.ToInt64(p["CurrentClockSpeed"])).L("maxclock", Convert.ToInt64(p["MaxClockSpeed"])).S("name", Str(p["Name"]));
            baseClock = Convert.ToDouble(p["MaxClockSpeed"]); break;
          }
        } catch (Exception) { }
      }
      // velocidade configurada dos pentes de RAM (não muda com o PC ligado: lê uma vez só)
      if (i == 0) {
        try {
          long rc = 0;
          foreach (ManagementObject r in Wmi("root\\cimv2", "SELECT ConfiguredClockSpeed, Speed FROM Win32_PhysicalMemory")) {
            long v = Convert.ToInt64(r["ConfiguredClockSpeed"] ?? 0); if (v <= 0) v = Convert.ToInt64(r["Speed"] ?? 0);
            if (v > 0 && (rc == 0 || v < rc)) rc = v;
          }
          if (rc > 0) o.L("ramclk", rc);
        } catch (Exception) { }
      }
      // uso e clock da CPU como no Gerenciador de Tarefas; uso de cada placa de vídeo pela parte mais usada dela
      CdUse u = null; if (use) { try { u = CdPdh.Read(); } catch (Exception) { use = false; } }
      if (u != null) {
        if (u.cpu >= 0) o.D("cpuu", Math.Round(Math.Min(100, u.cpu), 1));
        if (baseClock > 0 && u.perf > 0) o.L("clock", (long)Math.Round(baseClock * u.perf / 100, MidpointRounding.AwayFromZero));
        var g = new Js(false); foreach (var kv in u.gpu) g.D(kv.Key, kv.Value); o.Raw("geng", g.ToString());
        if (i % 30 == 0) { var ga = new Js(true); foreach (var a in CdDxgi.List()) ga.Add(new Js(false).S("name", a.name).S("luid", a.luid).ToString()); o.Raw("gad", ga.ToString()); }
        if (gpuCounters && i % 2 == 0 && u.g3d >= 0) o.L("gpu", (long)Math.Min(100, Math.Round(u.g3d, MidpointRounding.AwayFromZero)));
      } else if (baseClock > 0) {
        try { foreach (ManagementObject pf in Wmi("root\\cimv2", "SELECT PercentProcessorPerformance FROM Win32_PerfFormattedData_Counters_ProcessorInformation WHERE Name='_Total'")) { double v = Convert.ToDouble(pf["PercentProcessorPerformance"]); if (v > 0) o.L("clock", (long)Math.Round(baseClock * v / 100, MidpointRounding.AwayFromZero)); break; } } catch (Exception) { }
      }
      if (i % 5 == 0) {
        try { foreach (ManagementObject t in Wmi("root\\wmi", "SELECT CurrentTemperature FROM MSAcpi_ThermalZoneTemperature")) { o.D("temp", Math.Round(Convert.ToDouble(t["CurrentTemperature"]) / 10 - 273.15, 1)); break; } } catch (Exception) { }
      }
      if (adl) {
        try {
          var cards = CdAdl.Read();
          if (cards.Length > 0) {
            var arr = new Js(true);
            foreach (var c in cards) arr.Add(new Js(false).S("name", c.name).L("bus", c.bus).B("igp", c.igp).D("temp", c.temp).L("load", c.load).L("clock", c.clock).L("memClock", c.memClock).L("fan", c.fan).L("fanRpm", c.fanRpm).D("power", c.power).L("memTotal", c.memTotal).ToString());
            o.Raw("amd", arr.ToString());
          }
        } catch (Exception) { adl = false; }
      }
      if (i % 60 == 2) { try { o.Raw("vols", Vols()); } catch (Exception) { } }
      try {
        var dio = new Js(true);
        foreach (ManagementObject d in Wmi("root\\cimv2", "SELECT Name, DiskReadBytesPersec, DiskWriteBytesPersec, PercentIdleTime, Timestamp_Sys100NS FROM Win32_PerfRawData_PerfDisk_PhysicalDisk")) {
          string n = Str(d["Name"]); if (n == "_Total") continue;
          dio.Add(new Js(false).S("n", n).S("rd", Str(d["DiskReadBytesPersec"])).S("wr", Str(d["DiskWriteBytesPersec"])).S("idle", Str(d["PercentIdleTime"])).S("ts", Str(d["Timestamp_Sys100NS"])).ToString());
        }
        o.Raw("dio", dio.ToString());
      } catch (Exception) { }
      Io.Line(o.ToString());
      Thread.Sleep(1000);
    }
  }
}

// ---------- "Tocando agora": controles de mídia do Windows (mesmo JSON do xd-media.ps1) ----------
public static class Media {
  // espera uma operação do WinRT sem as extensões AsTask (precisariam do Windows.winmd do SDK)
  static T Await<T>(Windows.Foundation.IAsyncOperation<T> op) {
    if (op == null) return default(T);
    int t0 = Environment.TickCount;
    while (op.Status == Windows.Foundation.AsyncStatus.Started) { if (Environment.TickCount - t0 > 4000) { try { op.Cancel(); } catch (Exception) { } return default(T); } Thread.Sleep(5); }
    return op.Status == Windows.Foundation.AsyncStatus.Completed ? op.GetResults() : default(T);
  }
  static string Cover(Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties p) {
    var st = Await(p.Thumbnail.OpenReadAsync());
    if (st == null || st.Size == 0) return null;
    byte[] bytes;
    using (var rd = new Windows.Storage.Streams.DataReader(st)) {
      uint n = (uint)st.Size; var lo = rd.LoadAsync(n); int t0 = Environment.TickCount;
      while (lo.Status == Windows.Foundation.AsyncStatus.Started) { if (Environment.TickCount - t0 > 4000) { lo.Cancel(); return null; } Thread.Sleep(5); }
      if (lo.Status != Windows.Foundation.AsyncStatus.Completed) return null;
      uint got = lo.GetResults(); bytes = new byte[got]; rd.ReadBytes(bytes);
    }
    try { st.Dispose(); } catch (Exception) { }
    if (bytes.Length == 0) return null;
    try {
      using (var img = System.Drawing.Image.FromStream(new MemoryStream(bytes)))
      using (var bmp = new System.Drawing.Bitmap(256, 256))
      using (var g = System.Drawing.Graphics.FromImage(bmp))
      using (var ms = new MemoryStream()) {
        g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
        int side = Math.Min(img.Width, img.Height); float sx = (img.Width - side) / 2f, sy = (img.Height - side) / 2f;
        g.DrawImage(img, new System.Drawing.Rectangle(0, 0, 256, 256), sx, sy, side, side, System.Drawing.GraphicsUnit.Pixel);
        bmp.Save(ms, System.Drawing.Imaging.ImageFormat.Jpeg);
        return Convert.ToBase64String(ms.ToArray());
      }
    } catch (Exception) { return bytes.Length < 250000 ? Convert.ToBase64String(bytes) : null; }
  }

  // caminho do programa que está tocando (para o ícone): .exe do processo ou o logo do app da Loja
  static readonly Dictionary<string, string> apps = new Dictionary<string, string>();
  static string AppLogo(string dir) {
    string man = Path.Combine(dir, "AppxManifest.xml"); if (!File.Exists(man)) return "";
    string txt = File.ReadAllText(man); string rel = "";
    foreach (var re in new[] { "Square150x150Logo=\"([^\"]+)\"", "Square44x44Logo=\"([^\"]+)\"", "<Logo>([^<]+)</Logo>" }) { var m = Regex.Match(txt, re); if (m.Success) { rel = m.Groups[1].Value; break; } }
    if (rel == "") return "";
    string full = Path.Combine(dir, rel);
    if (File.Exists(full)) return full;
    string d = Path.GetDirectoryName(full); string b = Path.GetFileNameWithoutExtension(full);
    if (!Directory.Exists(d)) return "";
    FileInfo best = null;
    foreach (var f in new DirectoryInfo(d).GetFiles(b + "*.png")) { if (f.Name.IndexOf("contrast", StringComparison.OrdinalIgnoreCase) >= 0) continue; if (best == null || f.Length > best.Length) best = f; }
    return best != null ? best.FullName : "";
  }
  static string ResolveApp(string id) {
    string r; if (apps.TryGetValue(id, out r)) return r;
    r = "";
    try {
      if (id.Contains("!")) {
        string fam = id.Split('!')[0];
        foreach (var pkg in new Windows.Management.Deployment.PackageManager().FindPackagesForUser("", fam)) { r = AppLogo(pkg.InstalledLocation.Path); break; }
      } else {
        string name = Path.GetFileNameWithoutExtension(id);
        if (Regex.IsMatch(id, "^[0-9A-Fa-f]{16}$")) name = "firefox";
        foreach (var p in Process.GetProcessesByName(name)) { try { string f = p.MainModule.FileName; if (!string.IsNullOrEmpty(f)) { r = f; break; } } catch (Exception) { } finally { p.Dispose(); } }
      }
    } catch (Exception) { r = ""; }
    apps[id] = r;
    return r;
  }

  static readonly string[] Browsers = { "chrome", "msedge", "firefox", "brave", "opera", "vivaldi" };
  static Js Titles() {
    var a = new Js(true);
    foreach (var b in Browsers) foreach (var p in Process.GetProcessesByName(b)) { try { string t = p.MainWindowTitle; if (!string.IsNullOrEmpty(t)) a.Add(Js.Q(t)); } catch (Exception) { } finally { p.Dispose(); } }
    return a;
  }

  public static void Run() {
    Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager mgr;
    try {
      mgr = Await(Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
      if (mgr == null) { Io.Line(new Js(false).S("error", "Controles de mídia do Windows indisponíveis").ToString()); return; }
    } catch (Exception e) { Io.Line(new Js(false).S("error", "Falha ao iniciar: " + e.Message).ToString()); return; }
    var sent = new Dictionary<string, string>(); var tries = new Dictionary<string, int>();
    string titles = "[]";
    for (int i = 0; ; i++) {
      try {
        if (i % 2 == 0) titles = Titles().ToString();
        var cur = mgr.GetCurrentSession(); string curId = cur != null ? cur.SourceAppUserModelId : "";
        var list = new Js(true);
        foreach (var s in mgr.GetSessions()) {
          string id = s.SourceAppUserModelId ?? "";
          var p = Await(s.TryGetMediaPropertiesAsync()); if (p == null) continue;
          var pb = s.GetPlaybackInfo(); var tl = s.GetTimelineProperties();
          var e = new Js(false).S("app", id).S("title", p.Title ?? "").S("artist", p.Artist ?? "").S("album", p.AlbumTitle ?? "")
            .S("status", pb.PlaybackStatus.ToString()).D("pos", Math.Round(tl.Position.TotalSeconds, 1)).D("dur", Math.Round((tl.EndTime - tl.StartTime).TotalSeconds, 1))
            .B("cur", id == curId).L("upd", tl.LastUpdatedTime.ToUnixTimeMilliseconds()).S("exe", ResolveApp(id));
          string key = id + "|" + (p.Title ?? "") + "|" + (p.Artist ?? ""); string was; sent.TryGetValue(id, out was);
          if (p.Thumbnail != null && was != key) {
            string b64 = null;
            try { b64 = Cover(p); } catch (Exception ex) { e.S("coverErr", ex.Message); }
            int n; tries.TryGetValue(key, out n);
            if (b64 != null) { e.S("cover", b64); sent[id] = key; tries[key] = 0; }
            else { tries[key] = n + 1; if (n + 1 >= 8) sent[id] = key; }
          }
          list.Add(e.ToString());
        }
        Io.Line(new Js(false).L("t", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Raw("sessions", list.ToString()).Raw("win", titles).ToString());
      } catch (Exception ex) { Io.Line(new Js(false).S("error", ex.Message).ToString()); }
      Thread.Sleep(1000);
    }
  }
}

// ---------- bateria dos aparelhos sem fio (esp/battery.js) ----------
// Bateria de aparelho 2.4 GHz não tem padrão: cada marca fala o próprio protocolo pelo receptor USB. Cada aparelho
// conhecido é uma linha da tabela Known; "Presence" diz só se o receptor está no PC e o aparelho ligado.
// Saída: uma linha JSON quando algo muda (ou a cada 30 s): {"devs":[{id,name,kind,on,pct,st}]}
//   on: aparelho ligado; pct: 0-100 ou -1 (não informa bateria); st: discharge|charging|full|sleep|""
public static class Bat {
  [DllImport("hid.dll")] static extern void HidD_GetHidGuid(out Guid g);
  [DllImport("hid.dll", SetLastError = true)] static extern bool HidD_SetFeature(Microsoft.Win32.SafeHandles.SafeFileHandle h, byte[] b, int n);
  [DllImport("setupapi.dll", CharSet = CharSet.Unicode)] static extern IntPtr SetupDiGetClassDevs(ref Guid g, string e, IntPtr h, int f);
  [DllImport("setupapi.dll", CharSet = CharSet.Unicode)] static extern bool SetupDiEnumDeviceInterfaces(IntPtr s, IntPtr d, ref Guid g, int i, ref IfData data);
  [DllImport("setupapi.dll", CharSet = CharSet.Unicode)] static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr s, ref IfData d, IntPtr detail, int size, out int req, IntPtr di);
  [DllImport("setupapi.dll")] static extern bool SetupDiDestroyDeviceInfoList(IntPtr s);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr sa, uint c, uint f, IntPtr t);
  [StructLayout(LayoutKind.Sequential)] struct IfData { public int cbSize; public Guid g; public int flags; public IntPtr r; }

  class Dev {
    public string Id, Name, Kind;
    public string OnMatch;    // trecho do caminho HID que existe quando o aparelho está ligado
    public string OffMatch;   // trecho que existe quando só o receptor está no PC (aparelho desligado); null = não dá para saber
    public string BatMatch;   // interface que responde à leitura de bateria; null = não informa
    public Func<string, int[]> Read;   // lê { pct, estado } ou null (sem resposta)
    public int Every = 60;    // segundos entre leituras
    public int Pct = -1; public string St = ""; public bool On; public DateTime ReadAt = DateTime.MinValue; public int Fails;
  }

  static readonly List<Dev> Known = new List<Dev> {
    // MCHOSE V9 PRO (receptor 2.4 GHz). Protocolo "blk" do MCHOSE HUB: relatório 0x55 com 65 01, resposta 55 65 <pct> <estado>
    new Dev { Id = "mchose-v9pro", Name = "MCHOSE V9 PRO", Kind = "headset", OnMatch = "vid_291d&pid_385d", OffMatch = null, BatMatch = "vid_291d&pid_385d&mi_00&col05", Read = ReadBlk },
    // 8BitDo Ultimate 2C: o receptor vira 310A (modo XInput) com o controle ligado e fica 301C ("IDLE") com ele desligado.
    // A família 2C não informa bateria (nem pelo XInput, que diz sempre "com fio").
    new Dev { Id = "8bitdo-u2c", Name = "8BitDo Ultimate 2C", Kind = "gamepad", OnMatch = "vid_2dc8&pid_310a", OffMatch = "vid_2dc8&pid_301c", BatMatch = null, Read = null },
    // Mouse E-YOOSO X-33 (receptor CompX 2.4 GHz): comandos do programa oficial (OemDrv.exe). Só informa de 10 em 10%.
    new Dev { Id = "eyooso-x33", Name = "E-YOOSO X-33", Kind = "mouse", OnMatch = "vid_25a7&pid_fa07", OffMatch = null, BatMatch = "vid_25a7&pid_fa07&mi_01&col07", Read = ReadCompx, Every = 10 }
  };

  static List<string> HidPaths() {
    var list = new List<string>(); Guid g; HidD_GetHidGuid(out g);
    IntPtr set = SetupDiGetClassDevs(ref g, null, IntPtr.Zero, 0x12);
    if (set == IntPtr.Zero || set == new IntPtr(-1)) return list;
    try {
      for (int i = 0; ; i++) {
        var d = new IfData(); d.cbSize = Marshal.SizeOf(d);
        if (!SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref g, i, ref d)) break;
        int req; SetupDiGetDeviceInterfaceDetail(set, ref d, IntPtr.Zero, 0, out req, IntPtr.Zero);
        if (req <= 0) continue;
        IntPtr buf = Marshal.AllocHGlobal(req);
        try {
          Marshal.WriteInt32(buf, IntPtr.Size == 8 ? 8 : 6);
          if (SetupDiGetDeviceInterfaceDetail(set, ref d, buf, req, out req, IntPtr.Zero)) list.Add(Marshal.PtrToStringUni(new IntPtr(buf.ToInt64() + 4)).ToLowerInvariant());
        } finally { Marshal.FreeHGlobal(buf); }
      }
    } finally { SetupDiDestroyDeviceInfoList(set); }
    return list;
  }

  // escreve um relatório de saída de 64 bytes e espera até 1,5 s uma resposta que comece com "match"
  static byte[] Ask(string path, byte[] req, byte[] match) {
    var h = CreateFile(path, 0xC0000000, 3, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero);
    if (h.IsInvalid) return null;
    using (var fs = new FileStream(h, FileAccess.ReadWrite, 64, true)) {
      var buf = new byte[64];
      var read = fs.ReadAsync(buf, 0, 64);
      fs.Write(req, 0, req.Length);
      var until = DateTime.UtcNow.AddMilliseconds(1500);
      while (true) {
        var left = until - DateTime.UtcNow; if (left <= TimeSpan.Zero || !read.Wait(left)) return null;
        int n = read.Result; if (n <= 0) return null;
        bool ok = n >= match.Length; for (int k = 0; ok && k < match.Length; k++) ok = buf[k] == match[k];
        if (ok) { var r = new byte[n]; Array.Copy(buf, r, n); return r; }
        read = fs.ReadAsync(buf, 0, 64);
      }
    }
  }

  static int[] ReadBlk(string path) {
    var req = new byte[64]; req[0] = 0x55; req[1] = 0x65; req[2] = 0x01;
    var r = Ask(path, req, new byte[] { 0x55, 0x65 });
    if (r == null || r.Length < 4) return null;
    return new[] { (int)r[2], (int)r[3] };
  }
  // CompX: pergunta por relatório de recurso (id 8, 17 bytes: comando no byte 1, soma de todos = 0x55 no último) e a
  // resposta chega na coleção vizinha (id 9: comando, 0 = ok, dados a partir do byte 6). Comandos só de leitura:
  // 3 = mouse em contato com o receptor (1/0), 4 = bateria de 0 a 10. O mouse dorme uns 10 s depois de parar e aí o
  // comando 3 dá 0, igual a desligado: não dá para separar os dois. A bateria continua vindo (última conhecida) e a
  // consulta não acorda o mouse. O estado de carga não é conhecido: acordado fica 0 (a página mostra só "Ligado").
  static int[] ReadCompx(string path) {
    string inPath = HidPaths().Find(p => p.Contains("vid_25a7&pid_fa07&mi_01&col05")); if (inPath == null) return null;
    int link = AskCompx(path, inPath, 3); if (link < 0) return null;
    int lv = AskCompx(path, inPath, 4);
    if (lv < 0 || lv > 10 || (link != 1 && lv == 0)) return null;   // sem contato e nível 0: receptor sem leitura guardada
    return new[] { lv * 10, link == 1 ? 0 : 26 };
  }
  static int AskCompx(string path, string inPath, byte cmd) {
    var req = new byte[17]; req[0] = 8; req[1] = cmd; req[16] = (byte)(0x55 - 8 - cmd);
    using (var hf = CreateFile(path, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      var hi = CreateFile(inPath, 0x80000000, 3, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero);
      if (hf.IsInvalid || hi.IsInvalid) { hi.Dispose(); return -1; }
      using (var fs = new FileStream(hi, FileAccess.Read, 64, true)) {
        var buf = new byte[64]; var read = fs.ReadAsync(buf, 0, 64);
        if (!HidD_SetFeature(hf, req, req.Length)) return -1;
        var until = DateTime.UtcNow.AddMilliseconds(1000);
        while (true) {
          var left = until - DateTime.UtcNow; if (left <= TimeSpan.Zero || !read.Wait(left)) return -1;
          int n = read.Result; if (n <= 0) return -1;
          if (n >= 7 && buf[0] == 9 && buf[1] == cmd) return buf[2] == 0 ? buf[6] : -1;
          read = fs.ReadAsync(buf, 0, 64);
        }
      }
    }
  }
  static string StateName(int code) { return code == 2 ? "discharge" : code == 3 ? "charging" : code == 4 ? "full" : code == 26 ? "sleep" : ""; }

  public static void Run() {
    string last = ""; DateTime sent = DateTime.MinValue;
    while (true) {
      try {
        var paths = HidPaths();
        var a = new Js(true);
        foreach (var d in Known) {
          bool on = paths.Exists(p => p.Contains(d.OnMatch)); bool off = d.OffMatch != null && paths.Exists(p => p.Contains(d.OffMatch));
          if (!on && !off) { d.On = false; d.Pct = -1; d.St = ""; d.ReadAt = DateTime.MinValue; continue; }   // receptor fora do PC: não lista
          if (on && d.Read != null) {
            // lê ao aparecer e depois a cada d.Every s; sem resposta, tenta de novo em 10 s
            var wait = d.Fails > 0 ? 10 : d.Every;
            if (!d.On || (DateTime.UtcNow - d.ReadAt).TotalSeconds >= wait) {
              string bp = paths.Find(p => p.Contains(d.BatMatch)); int[] r = null;
              if (bp != null) { try { r = d.Read(bp); } catch (Exception) { r = null; } }
              d.ReadAt = DateTime.UtcNow;
              if (r != null) { d.Fails = 0; d.Pct = Math.Max(0, Math.Min(100, r[0])); d.St = StateName(r[1]); }
              else { d.Fails++; if (d.Fails >= 2) { d.Pct = -1; d.St = ""; } }
            }
          }
          // receptor sem aparelho que responda (fone desligado): conta como desligado
          bool alive = on && (d.Read == null || d.Fails < 2);
          d.On = on;
          a.Add(new Js(false).S("id", d.Id).S("name", d.Name).S("kind", d.Kind).B("on", alive).L("pct", alive ? d.Pct : -1).S("st", alive ? d.St : "").ToString());
        }
        string line = new Js(false).Raw("devs", a.ToString()).ToString();
        if (line != last || (DateTime.UtcNow - sent).TotalSeconds >= 30) { Io.Line(line); last = line; sent = DateTime.UtcNow; }
      } catch (Exception ex) { Io.Line(new Js(false).S("error", ex.Message).ToString()); }
      Thread.Sleep(3000);
    }
  }
}

}
