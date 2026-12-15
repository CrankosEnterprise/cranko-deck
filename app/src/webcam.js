'use strict';
// Cranko Deck - Webcam Android -> Windows (UnityCapture DirectShow Virtual Camera + MJPEG)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const EventEmitter = require('events');
const { spawn, execFile } = require('child_process');

const UNITY_DLL64_URL = 'https://raw.githubusercontent.com/schellingb/UnityCapture/master/Install/UnityCaptureFilter64.dll';
const UNITY_DLL32_URL = 'https://raw.githubusercontent.com/schellingb/UnityCapture/master/Install/UnityCaptureFilter32.dll';
const UNITY_DLL_SHA256 = {
  'UnityCaptureFilter64.dll': '72812f5363d8ecb45632253f8c8c888844b1b62e27616f3c8cc21064ccde25e5',
  'UnityCaptureFilter32.dll': 'aa3ebdf03dea7f3aab3dd7b724751f49ed71672256b57c6a19aa6809cabf30ba'
};
const PROGRAM_DATA_DIR = path.join(process.env.ProgramData || 'C:\\ProgramData', 'CrankoDeck', 'unity-capture');
const APK_VERSION = '1.2.0';
const MIN_APK_VERSION_CODE = 1;
const CSC_PATHS = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe'
];

const RES_MAP = {
  '360p': { w: 640, h: 360 },
  '480p': { w: 854, h: 480 },
  '720p': { w: 1280, h: 720 },
  '1080p': { w: 1920, h: 1080 }
};

// Ponte nativa C# (.NET Framework 4.x integrado ao Windows):
// Lê frames JPEG por stdin ([uint32 len][byte mirror][3B pad][jpeg]) -> decodifica via GDI+ -> grava na memória compartilhada do UnityCapture.
const BRIDGE_CS = `
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

static class CrankoWebcamBridge
{
    const uint SYNCHRONIZE = 0x00100000;
    const uint EVENT_MODIFY_STATE = 0x0002;
    const uint FILE_MAP_WRITE = 0x0002;
    const uint WAIT_OBJECT_0 = 0x00000000;
    const int HEADER_SIZE = 32;

    [DllImport("kernel32.dll", CharSet = CharSet.Ansi, SetLastError = true)]
    static extern IntPtr OpenMutexA(uint dwDesiredAccess, bool bInheritHandle, string lpName);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool ReleaseMutex(IntPtr hMutex);

    [DllImport("kernel32.dll", CharSet = CharSet.Ansi, SetLastError = true)]
    static extern IntPtr CreateEventA(IntPtr lpEventAttributes, bool bManualReset, bool bInitialState, string lpName);

    [DllImport("kernel32.dll", CharSet = CharSet.Ansi, SetLastError = true)]
    static extern IntPtr OpenEventA(uint dwDesiredAccess, bool bInheritHandle, string lpName);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetEvent(IntPtr hEvent);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

    [DllImport("kernel32.dll", CharSet = CharSet.Ansi, SetLastError = true)]
    static extern IntPtr OpenFileMappingA(uint dwDesiredAccess, bool bInheritHandle, string lpName);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr MapViewOfFile(IntPtr hFileMappingObject, uint dwDesiredAccess, uint dwFileOffsetHigh, uint dwFileOffsetLow, UIntPtr dwNumberOfBytesToMap);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool UnmapViewOfFile(IntPtr lpBaseAddress);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr hObject);

    static IntPtr hMutex = IntPtr.Zero;
    static IntPtr hWant = IntPtr.Zero;
    static IntPtr hSent = IntPtr.Zero;
    static IntPtr hMap = IntPtr.Zero;
    static IntPtr pView = IntPtr.Zero;
    static string lastStatus = "";
    static long lastConsumerTick = 0;
    static long framesDecoded = 0;
    static long framesSentToDriver = 0;
    static long decodeErrors = 0;
    static long lastStatsTick = 0;

    static void EmitStatsIfDue()
    {
        long now = Environment.TickCount;
        if (unchecked(now - lastStatsTick) < 1000) return;
        lastStatsTick = now;
        Console.WriteLine("STATS " + framesDecoded + " " + framesSentToDriver + " " + decodeErrors);
        Console.Out.Flush();
    }

    static void EmitStatus(string s)
    {
        if (s == lastStatus) return;
        lastStatus = s;
        Console.WriteLine("STATUS " + s);
        Console.Out.Flush();
    }

    static void CloseShared()
    {
        if (pView != IntPtr.Zero) { UnmapViewOfFile(pView); pView = IntPtr.Zero; }
        if (hMap != IntPtr.Zero) { CloseHandle(hMap); hMap = IntPtr.Zero; }
        if (hSent != IntPtr.Zero) { CloseHandle(hSent); hSent = IntPtr.Zero; }
        if (hWant != IntPtr.Zero) { CloseHandle(hWant); hWant = IntPtr.Zero; }
        if (hMutex != IntPtr.Zero) { CloseHandle(hMutex); hMutex = IntPtr.Zero; }
    }

    static bool EnsureShared()
    {
        if (pView != IntPtr.Zero) return true;
        if (hMutex == IntPtr.Zero)
        {
            hMutex = OpenMutexA(SYNCHRONIZE, false, "UnityCapture_Mutx");
            if (hMutex == IntPtr.Zero) return false;
        }
        uint wres = WaitForSingleObject(hMutex, 500);
        if (wres != WAIT_OBJECT_0 && wres != 0x00000080) // WAIT_OBJECT_0 ou WAIT_ABANDONED
        {
            return false;
        }
        try
        {
            // IMPORTANTE (protocolo oficial UnityCapture shared.inl):
            // O emissor (Cranko Deck) CRIA UnityCapture_Want e o receptor (UnityCaptureFilter64.dll) ABRE UnityCapture_Want
            // para então criar UnityCapture_Sent e UnityCapture_Data.
            // NUNCA fechar hWant/hMutex quando hSent ainda for NULL, senão gera deadlock infinito!
            if (hWant == IntPtr.Zero)
            {
                hWant = CreateEventA(IntPtr.Zero, false, false, "UnityCapture_Want");
                if (hWant == IntPtr.Zero) return false;
            }
            if (hSent == IntPtr.Zero)
            {
                hSent = OpenEventA(EVENT_MODIFY_STATE, false, "UnityCapture_Sent");
                if (hSent == IntPtr.Zero) return false;
            }
            if (hMap == IntPtr.Zero)
            {
                hMap = OpenFileMappingA(FILE_MAP_WRITE, false, "UnityCapture_Data");
                if (hMap == IntPtr.Zero) return false;
            }
            pView = MapViewOfFile(hMap, FILE_MAP_WRITE, 0, 0, UIntPtr.Zero);
            if (pView == IntPtr.Zero) return false;
            lastConsumerTick = Environment.TickCount;
            return true;
        }
        finally
        {
            if (hMutex != IntPtr.Zero) ReleaseMutex(hMutex);
        }
    }

    static unsafe void SendBitmap(Bitmap bmp, int mirror)
    {
        if (!EnsureShared())
        {
            // Se hWant acabou de ser criado, aguarda brevemente o filtro DirectShow concluir Open(true)
            if (hWant != IntPtr.Zero)
            {
                System.Threading.Thread.Sleep(35);
                if (!EnsureShared()) { EmitStatus("waiting"); return; }
            }
            else
            {
                EmitStatus("waiting");
                return;
            }
        }
        int w = bmp.Width;
        int h = bmp.Height;
        uint dataSize = (uint)(w * h * 4);
        uint maxSize = (uint)Marshal.ReadInt32(pView, 0);
        if (maxSize < dataSize || w <= 0 || h <= 0) return;

        var rect = new Rectangle(0, 0, w, h);
        var bd = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            if (WaitForSingleObject(hMutex, 500) != WAIT_OBJECT_0) return;
            try
            {
                int* hdr = (int*)pView.ToPointer();
                hdr[1] = w;         // width
                hdr[2] = h;         // height
                hdr[3] = w;         // stride (in pixels)
                hdr[4] = 0;         // FORMAT_UINT8 (RGBA8)
                hdr[5] = 1;         // RESIZEMODE_LINEAR
                hdr[6] = mirror;    // MIRRORMODE (0=off, 1=horizontal)
                hdr[7] = 2000;      // timeout ms

                byte* dstBase = (byte*)pView.ToPointer() + HEADER_SIZE;
                byte* srcBase = (byte*)bd.Scan0.ToPointer();
                int srcStride = bd.Stride;
                int dstRowBytes = w * 4;

                // Converte BGRA top-down (GDI+) para RGBA bottom-up (UnityCapture / DirectShow DIB)
                for (int y = 0; y < h; y++)
                {
                    byte* s = srcBase + (y * srcStride);
                    byte* d = dstBase + ((h - 1 - y) * dstRowBytes);
                    for (int x = 0; x < w; x++)
                    {
                        d[0] = s[2]; // R
                        d[1] = s[1]; // G
                        d[2] = s[0]; // B
                        d[3] = 255;  // A
                        s += 4;
                        d += 4;
                    }
                }
            }
            finally
            {
                ReleaseMutex(hMutex);
            }
        }
        finally
        {
            bmp.UnlockBits(bd);
        }

        SetEvent(hSent);
        framesSentToDriver++;
        if (WaitForSingleObject(hWant, 0) == WAIT_OBJECT_0)
        {
            lastConsumerTick = Environment.TickCount;
            EmitStatus("streaming");
        }
        else if (unchecked(Environment.TickCount - lastConsumerTick) > 3500)
        {
            // Nenhum aplicativo consumindo a webcam virtual no momento
            EmitStatus("waiting");
        }
    }

    static bool ReadExact(Stream s, byte[] buf, int count)
    {
        int off = 0;
        while (off < count)
        {
            int n = s.Read(buf, off, count - off);
            if (n <= 0) return false;
            off += n;
        }
        return true;
    }

    static int Main()
    {
        EmitStatus("ready");
        var stdin = Console.OpenStandardInput();
        byte[] hdr = new byte[8];
        byte[] frameBuf = new byte[256 * 1024];
        try
        {
            while (ReadExact(stdin, hdr, 8))
            {
                int len = BitConverter.ToInt32(hdr, 0);
                int mirror = hdr[4] != 0 ? 1 : 0;
                if (len <= 0) break;
                if (len > 4 * 1024 * 1024) break;
                if (frameBuf.Length < len) frameBuf = new byte[Math.Max(len, frameBuf.Length * 2)];
                if (!ReadExact(stdin, frameBuf, len)) break;
                try
                {
                    using (var ms = new MemoryStream(frameBuf, 0, len, false))
                    using (var bmp = new Bitmap(ms))
                    {
                        framesDecoded++;
                        SendBitmap(bmp, mirror);
                    }
                }
                catch
                {
                    decodeErrors++;
                }
                EmitStatsIfDue();
            }
        }
        finally
        {
            CloseShared();
        }
        return 0;
    }
}
`;

function findCsc() {
  for (const p of CSC_PATHS) if (fs.existsSync(p)) return p;
  return '';
}

function execAsync(file, args, opts) {
  return new Promise((resolve) => {
    execFile(file, args, Object.assign({ windowsHide: true, timeout: 15000 }, opts || {}), (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? err.code : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err ? String(err.message || err) : '' });
    });
  });
}

class WebcamService extends EventEmitter {
  constructor({ dir, vendorDir, appRoot, downloadsDir, fetchFn, getSettings }) {
    super();
    this.dir = dir;
    this.vendorDir = vendorDir || '';
    this.appRoot = appRoot || path.join(__dirname, '..', '..');
    this.downloadsDir = downloadsDir || path.join(require('os').homedir(), 'Downloads');
    this.fetchFn = fetchFn;
    this.getSettings = getSettings || (() => ({}));

    this.proc = null;
    this.bridgeBusy = false;
    this.bridgeExe = '';
    this.bridgeCompiling = null;
    this.bridgeState = 'stopped'; // stopped | starting | ready | waiting | streaming | error
    this.bridgeError = '';

    this.driverInstalled = false;
    this.driverDevices = [];
    this.driverPath = '';
    this.driverBusy = false;

    this.apkInstalled = false;
    this.apkVersionName = '';
    this.apkVersionCode = 0;
    this.apkCompatible = false;
    this.apkCameraGranted = false;
    this.apkBusy = false;
    this.apkBuildBusy = false;
    this.apkBuildStep = '';
    this.apkError = '';
    this.generatedApkPath = '';
    this.generatedApkName = '';
    this.generatedApkSize = 0;
    this.generatedApkVersion = APK_VERSION;

    this.phoneState = 'idle'; // idle | starting | active | error | permission-denied | insecure-context
    this.phoneError = '';
    this.phoneDevices = [];
    this.activeLabel = '';
    this.activeFacing = '';
    this.activeDeviceId = '';

    this.width = 0;
    this.height = 0;
    this.fps = 0;
    this.kbps = 0;
    this._framesSec = 0;
    this._bytesSec = 0;
    this._statTimer = null;
    this.lastFrame = null;
    this.lastFrameAt = 0;
    this.frameId = 0;
    this.mjpegClients = new Set();

    // Diagnóstico detalhado da transmissão
    this.rxFrames = 0;
    this.mjpegSentFrames = 0;
    this.mjpegDisconnects = 0;
    this.bridgeDecoded = 0;
    this.bridgeSent = 0;
    this.bridgeDecodeErrors = 0;
    this.phoneCaptured = 0;
    this.phoneSendErrors = 0;
    this.phoneLastError = '';
    this.lastIntervalMs = 0;
    this.avgIntervalMs = 0;
    this._prevRxAt = 0;
    this.diagLog = [];
  }

  _log(msg) {
    this.diagLog.unshift({ t: Date.now(), msg: String(msg) });
    if (this.diagLog.length > 30) this.diagLog.pop();
  }

  findSourceDll(filename) {
    const candidates = [
      path.join(process.resourcesPath || '', 'unity-capture', filename),
      this.vendorDir ? path.join(this.vendorDir, 'unity-capture', filename) : '',
      path.join(PROGRAM_DATA_DIR, filename),
      path.join(this.dir, 'unity-capture', filename)
    ];
    for (const c of candidates) {
      try { if (c && fs.existsSync(c)) return c; } catch (_) { /* */ }
    }
    return '';
  }

  apkOutDir() {
    return path.join(this.downloadsDir, 'CrankoDeck');
  }

  findApkSourceDir() {
    const candidates = [
      path.join(process.resourcesPath || '', 'android-cam-src'),
      path.join(this.appRoot, 'android-cam')
    ];
    for (const c of candidates) {
      try { if (c && fs.existsSync(path.join(c, 'build-apk.ps1')) && fs.existsSync(path.join(c, 'AndroidManifest.xml'))) return c; } catch (_) { /* */ }
    }
    return '';
  }

  findApkPath() {
    const generated = path.join(this.apkOutDir(), 'CrankoCam-' + APK_VERSION + '.apk');
    const candidates = [
      this.generatedApkPath,
      generated,
      path.join(process.resourcesPath || '', 'android-cam', 'cranko-cam.apk'),
      this.vendorDir ? path.join(this.vendorDir, 'android-cam', 'cranko-cam.apk') : ''
    ];
    for (const c of candidates) {
      try { if (c && fs.existsSync(c)) return c; } catch (_) { /* */ }
    }
    return '';
  }

  syncGeneratedApkInfo() {
    const genFile = path.join(this.apkOutDir(), 'CrankoCam-' + APK_VERSION + '.apk');
    const p = (this.generatedApkPath && fs.existsSync(this.generatedApkPath)) ? this.generatedApkPath : (fs.existsSync(genFile) ? genFile : '');
    if (p) {
      try {
        const st = fs.statSync(p);
        this.generatedApkPath = p;
        this.generatedApkName = path.basename(p);
        this.generatedApkSize = st.size;
        this.generatedApkVersion = APK_VERSION;
      } catch (_) { /* */ }
    }
  }

  async buildApk() {
    if (process.platform !== 'win32') return { ok: false, error: 'Compilação de APK disponível apenas no Windows.' };
    if (this.apkBuildBusy) return { ok: false, error: 'Compilação do APK já está em andamento.' };
    const srcDir = this.findApkSourceDir();
    if (!srcDir) return { ok: false, error: 'Código-fonte do Cranko Cam (android-cam) não encontrado.' };

    this.apkBuildBusy = true;
    this.apkBuildStep = 'Iniciando compilação do Cranko Cam…';
    this.apkError = '';
    this.emit('status', this.snapshot());

    const outDir = this.apkOutDir();
    const script = path.join(srcDir, 'build-apk.ps1');
    const workDir = path.join(this.dir, 'apk-build-tmp');

    return new Promise((resolve) => {
      const p = spawn('powershell.exe', [
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script,
        '-SrcDir', srcDir, '-OutDir', outDir, '-WorkDir', workDir, '-VersionName', APK_VERSION
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });

      let outBuf = '';
      let errBuf = '';
      let doneInfo = null;

      const handleLine = (line) => {
        if (line.startsWith('STEP ')) {
          this.apkBuildStep = line.slice(5).trim();
          this.emit('status', this.snapshot());
        } else if (line.startsWith('DONE ')) {
          const parts = line.slice(5).trim().split('|');
          doneInfo = { path: parts[0], size: Number(parts[1]) || 0, version: parts[2] || APK_VERSION };
        }
      };

      p.stdout.on('data', (chunk) => {
        outBuf += chunk.toString('utf8');
        let idx;
        while ((idx = outBuf.indexOf('\n')) >= 0) {
          const line = outBuf.slice(0, idx).trim();
          outBuf = outBuf.slice(idx + 1);
          if (line) handleLine(line);
        }
      });
      p.stderr.on('data', (chunk) => { errBuf += chunk.toString('utf8'); });

      p.on('error', (e) => {
        this.apkBuildBusy = false;
        this.apkBuildStep = '';
        this.apkError = 'Erro ao iniciar compilação: ' + String(e && e.message || e);
        this.emit('status', this.snapshot());
        resolve({ ok: false, error: this.apkError });
      });

      p.on('exit', (code) => {
        if (outBuf.trim()) handleLine(outBuf.trim());
        this.apkBuildBusy = false;
        if (code === 0 && doneInfo && fs.existsSync(doneInfo.path)) {
          this.generatedApkPath = doneInfo.path;
          this.generatedApkName = path.basename(doneInfo.path);
          this.generatedApkSize = doneInfo.size || fs.statSync(doneInfo.path).size;
          this.generatedApkVersion = doneInfo.version;
          this.apkBuildStep = 'APK compilado com sucesso (' + this.generatedApkName + ')';
          this.apkError = '';
          this.emit('status', this.snapshot());
          resolve({ ok: true, path: this.generatedApkPath, name: this.generatedApkName, size: this.generatedApkSize, version: this.generatedApkVersion });
        } else {
          const msg = (errBuf || outBuf || ('Código ' + code)).replace(/\r?\n+/g, ' ').trim().slice(0, 260);
          this.apkBuildStep = '';
          this.apkError = 'Falha ao compilar APK: ' + msg;
          this.emit('status', this.snapshot());
          resolve({ ok: false, error: this.apkError });
        }
      });
    });
  }

  async copyApkToClipboard() {
    const apk = this.findApkPath();
    if (!apk) return { ok: false, error: 'Nenhum APK disponível. Clique em "Gerar APK" primeiro.' };
    const escaped = apk.replace(/'/g, "''");
    const r = await execAsync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      `Set-Clipboard -LiteralPath '${escaped}'`
    ], { timeout: 8000 });
    return r.ok ? { ok: true, path: apk, name: path.basename(apk) } : { ok: false, error: 'Não foi possível copiar o arquivo APK.' };
  }

  async checkApk(adb) {
    if (!adb || adb.state.status !== 'connected' || !adb.state.serial) {
      this.apkInstalled = false;
      this.apkVersionName = '';
      this.apkVersionCode = 0;
      this.apkCompatible = false;
      this.apkCameraGranted = false;
      return { installed: false };
    }
    const info = await adb.getAppInfo(adb.state.serial, 'com.crankodeck.cam');
    this.apkInstalled = !!info.installed;
    this.apkVersionName = info.versionName || '';
    this.apkVersionCode = info.versionCode || 0;
    this.apkCompatible = this.apkInstalled && this.apkVersionCode >= MIN_APK_VERSION_CODE;
    this.apkCameraGranted = !!info.cameraGranted;
    this.emit('status', this.snapshot());
    return info;
  }

  async installApk(adb) {
    if (!adb || adb.state.status !== 'connected' || !adb.state.serial) {
      return { ok: false, error: 'Conecte o celular Android por USB primeiro.' };
    }
    const apk = this.findApkPath();
    if (!apk) return { ok: false, error: 'APK não encontrado. Clique em "Gerar APK" primeiro.' };
    if (this.apkBusy) return { ok: false, error: 'Instalação do app já em andamento.' };
    this.apkBusy = true;
    this.apkError = '';
    this.emit('status', this.snapshot());
    try {
      const r = await adb.installApk(adb.state.serial, apk);
      await this.checkApk(adb);
      this.apkError = r.ok ? '' : (r.error || 'Falha ao instalar Cranko Cam');
      if (!r.ok) { this.phoneState = 'error'; this.phoneError = this.apkError; }
      return r;
    } finally {
      this.apkBusy = false;
      this.emit('status', this.snapshot());
    }
  }

  async startAndroidCam(adb, port, token) {
    if (!adb || adb.state.status !== 'connected' || !adb.state.serial) {
      this.phoneState = 'idle';
      this.phoneError = '';
      return { ok: false, error: 'Celular não conectado por USB' };
    }
    const serial = adb.state.serial;
    this.phoneState = 'starting';
    this.phoneError = '';
    this.apkError = '';
    this.emit('status', this.snapshot());

    await adb.ensureReverse(serial, port);
    const info = await this.checkApk(adb);

    // Nunca tenta reinstalar via USB se o Cranko Cam já foi instalado manualmente!
    if (!info.installed) {
      const inst = await this.installApk(adb);
      if (!inst.ok) {
        if (inst.restricted) {
          this.phoneState = 'error';
          this.phoneError = 'O celular bloqueou "Instalar via USB". Use "Gerar APK" e "Instalar via QR (Wi-Fi)" ou copie o APK para instalar manualmente no Android.';
          this.emit('status', this.snapshot());
        }
        return inst;
      }
    } else if (!this.apkCompatible) {
      this.phoneState = 'error';
      this.phoneError = 'A versão instalada do Cranko Cam (' + (info.versionName || 'antiga') + ') não é compatível. Gere e instale o APK atualizado.';
      this.emit('status', this.snapshot());
      return { ok: false, error: this.phoneError };
    }

    await adb.wake(serial);
    const r = await adb.startCamApp(serial, this._camOpts(port, token, 'start'));
    if (!r.ok) {
      this.phoneState = 'error';
      this.phoneError = 'Não consegui abrir o app Cranko Cam no celular: ' + (r.out || '');
      this.emit('status', this.snapshot());
      return { ok: false, error: this.phoneError };
    }
    if (info.installed && !info.cameraGranted) {
      this.phoneState = 'starting';
      this.phoneError = 'O Cranko Cam foi aberto no celular, mas ainda falta permissão de câmera. Toque em "Permitir" na tela do Android.';
      this.emit('status', this.snapshot());
    }
    return { ok: true };
  }

  _camOpts(port, token, action, background) {
    const s = this.getSettings();
    const res = RES_MAP[s.webcamRes] || RES_MAP['720p'];
    return {
      action: action || 'start',
      port,
      token,
      camOn: !!s.webcamOn,
      micOn: false,
      background: !!background,
      facing: s.webcamFacing || 'environment',
      deviceId: s.webcamDeviceId || '',
      width: res.w,
      height: res.h,
      fps: Number(s.webcamFps) || 30,
      quality: Number(s.webcamQuality) || 78
    };
  }

  async syncAndroidApp(adb, port, token) {
    const s = this.getSettings();
    if (!s.webcamOn) {
      return this.stopAndroidCam(adb);
    }
    if (!adb || adb.state.status !== 'connected' || !adb.state.serial) {
      return { ok: false, error: 'Celular não conectado por USB' };
    }
    const serial = adb.state.serial;
    await adb.ensureReverse(serial, port);
    const info = await this.checkApk(adb);

    if (!info.installed) {
      const inst = await this.installApk(adb);
      if (!inst.ok) {
        if (inst.restricted) {
          this.phoneState = 'error';
          this.phoneError = 'O celular bloqueou "Instalar via USB". Use "Gerar APK" e "QR Code (Wi‑Fi)" ou copie o APK para instalar manualmente.';
          this.emit('status', this.snapshot());
        }
        return inst;
      }
    } else if (!this.apkCompatible) {
      this.phoneState = 'error';
      this.phoneError = 'A versão instalada do Cranko Cam (' + (info.versionName || 'antiga') + ') não é compatível. Gere e instale o APK v' + APK_VERSION + '.';
      this.emit('status', this.snapshot());
      return { ok: false, error: this.phoneError };
    }

    const canBg = !!info.cameraGranted;
    if (canBg) {
      const svcR = await adb.updateCamService(serial, this._camOpts(port, token, 'start', true));
      if (svcR.ok) return { ok: true, background: true };
    }

    await adb.wake(serial);
    const r = await adb.startCamApp(serial, this._camOpts(port, token, 'start', canBg));
    if (!r.ok) {
      this.phoneState = 'error';
      this.phoneError = 'Não consegui abrir o Cranko Cam no celular: ' + (r.out || '');
      this.emit('status', this.snapshot());
      return { ok: false, error: this.phoneError };
    }
    return { ok: true, needPermission: !canBg };
  }

  async updateAndroidCam(adb, port, token) {
    if (!adb || adb.state.status !== 'connected' || !adb.state.serial) return;
    if (!this.getSettings().webcamOn) return;
    await adb.updateCamService(adb.state.serial, this._camOpts(port, token, 'update', true));
  }

  async stopAndroidCam(adb) {
    this.stopBridge();
    if (adb && adb.state.status === 'connected' && adb.state.serial) {
      try { await adb.stopCamApp(adb.state.serial); } catch (_) { /* */ }
    }
  }

  async ensureSourceDll(filename, url) {
    const existing = this.findSourceDll(filename);
    if (existing) return existing;
    if (!this.fetchFn) return '';
    const res = await this.fetchFn(url);
    if (!res.ok) return '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 50000 || buf[0] !== 0x4D || buf[1] !== 0x5A) return '';
    const expectedHash = UNITY_DLL_SHA256[filename];
    if (expectedHash) {
      const gotHash = crypto.createHash('sha256').update(buf).digest('hex');
      if (gotHash !== expectedHash) return '';
    }
    const cache = path.join(this.dir, 'unity-capture', filename);
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    fs.writeFileSync(cache, buf);
    return cache;
  }

  async checkDriver() {
    if (process.platform !== 'win32') {
      this.driverInstalled = false;
      this.driverDevices = [];
      return { installed: false, devices: [] };
    }
    const ps = [
      `$roots=@('HKLM:\\SOFTWARE\\Classes\\CLSID\\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\\Instance','HKLM:\\SOFTWARE\\WOW6432Node\\Classes\\CLSID\\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\\Instance')`,
      `$names=@(); $unityOk=$false; $unityPath=''`,
      `foreach($k in $roots){ if(Test-Path $k){ Get-ChildItem $k -ErrorAction SilentlyContinue | ForEach-Object { $p=Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue; if($p.FriendlyName){ if($names -notcontains $p.FriendlyName){ $names += $p.FriendlyName }; if($p.FriendlyName -match 'Unity Video Capture'){ $clsid=$p.CLSID; $dll=''; if($clsid){ $inproc=Get-ItemProperty ("HKLM:\\SOFTWARE\\Classes\\CLSID\\$clsid\\InprocServer32") -ErrorAction SilentlyContinue; if($inproc.'(default)'){ $dll=$inproc.'(default)' } }; if($dll -and (Test-Path $dll)){ $unityOk=$true; $unityPath=$dll } elseif(-not $dll){ $unityOk=$true } } } } } }`,
      `Write-Output ("UNITY_OK=" + ($unityOk ? '1' : '0'))`,
      `Write-Output ("UNITY_PATH=" + $unityPath)`,
      `Write-Output ("DEVICES=" + ($names -join '|'))`
    ].join('; ');
    // PowerShell 5.1 não tem operador ternário ? :, usar if/else
    const ps51 = [
      `$roots=@('HKLM:\\SOFTWARE\\Classes\\CLSID\\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\\Instance','HKLM:\\SOFTWARE\\WOW6432Node\\Classes\\CLSID\\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\\Instance')`,
      `$names=@(); $unityOk='0'; $unityPath=''`,
      `foreach($k in $roots){ if(Test-Path $k){ Get-ChildItem $k -ErrorAction SilentlyContinue | ForEach-Object { $p=Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue; if($p.FriendlyName){ if($names -notcontains $p.FriendlyName){ $names += $p.FriendlyName }; if($p.FriendlyName -match 'Unity Video Capture'){ $clsid=$p.CLSID; $dll=''; if($clsid){ $inproc=Get-ItemProperty ("HKLM:\\SOFTWARE\\Classes\\CLSID\\$clsid\\InprocServer32") -ErrorAction SilentlyContinue; if($inproc.'(default)'){ $dll=$inproc.'(default)' } }; if($dll -and (Test-Path $dll)){ $unityOk='1'; $unityPath=$dll } } } } } }`,
      `Write-Output ("UNITY_OK=" + $unityOk)`,
      `Write-Output ("UNITY_PATH=" + $unityPath)`,
      `Write-Output ("DEVICES=" + ($names -join '|'))`
    ].join('; ');
    void ps;
    const r = await execAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps51]);
    let unityOk = false; let unityPath = ''; let list = [];
    for (const line of r.stdout.split(/\r?\n/)) {
      if (line.startsWith('UNITY_OK=')) unityOk = line.slice(9).trim() === '1';
      else if (line.startsWith('UNITY_PATH=')) unityPath = line.slice(11).trim();
      else if (line.startsWith('DEVICES=')) list = line.slice(8).split('|').map((s) => s.trim()).filter(Boolean);
    }
    this.driverDevices = list;
    this.driverInstalled = unityOk;
    this.driverPath = unityPath || (fs.existsSync(path.join(PROGRAM_DATA_DIR, 'UnityCaptureFilter64.dll')) ? path.join(PROGRAM_DATA_DIR, 'UnityCaptureFilter64.dll') : '');
    this.emit('status', this.snapshot());
    return { installed: this.driverInstalled, devices: list, path: this.driverPath };
  }

  async installDriver() {
    if (process.platform !== 'win32') return { ok: false, error: 'Disponível apenas no Windows' };
    if (this.driverBusy) return { ok: false, error: 'Operação já em andamento' };
    this.driverBusy = true;
    this.emit('status', this.snapshot());
    try {
      const src64 = await this.ensureSourceDll('UnityCaptureFilter64.dll', UNITY_DLL64_URL);
      if (!src64) return { ok: false, error: 'Arquivo UnityCaptureFilter64.dll não encontrado nem pôde ser baixado.' };
      const src32 = await this.ensureSourceDll('UnityCaptureFilter32.dll', UNITY_DLL32_URL).catch(() => '');

      // Copia para C:\ProgramData\CrankoDeck\unity-capture (sem espaços e legível pelo Windows Camera Frame Server / apps)
      // e registra 64-bit + 32-bit em um único script elevado via UAC.
      const workDir = path.join(this.dir, 'unity-capture');
      fs.mkdirSync(workDir, { recursive: true });
      const cmdFile = path.join(workDir, 'install-driver.cmd');
      const resFile = path.join(workDir, 'install-result.txt');
      try { fs.unlinkSync(resFile); } catch (_) { /* */ }
      const lines = [
        '@echo off',
        'setlocal',
        'set "DST=' + PROGRAM_DATA_DIR + '"',
        'if not exist "%DST%" mkdir "%DST%"',
        'copy /Y "' + src64 + '" "%DST%\\UnityCaptureFilter64.dll" >nul',
        'if errorlevel 1 (echo COPY64_FAIL > "' + resFile + '" & exit /b 11)',
        src32 ? 'copy /Y "' + src32 + '" "%DST%\\UnityCaptureFilter32.dll" >nul' : 'rem no 32-bit dll',
        'icacls "%DST%" /grant *S-1-5-32-545:(OI)(CI)RX /grant *S-1-5-19:(OI)(CI)RX /T /Q >nul 2>&1',
        '"%SystemRoot%\\System32\\regsvr32.exe" /s "%DST%\\UnityCaptureFilter64.dll"',
        'set "RC64=%ERRORLEVEL%"',
        'set "RC32=0"',
        'if exist "%DST%\\UnityCaptureFilter32.dll" if exist "%SystemRoot%\\SysWOW64\\regsvr32.exe" (',
        '  "%SystemRoot%\\SysWOW64\\regsvr32.exe" /s "%DST%\\UnityCaptureFilter32.dll"',
        '  set "RC32=%ERRORLEVEL%"',
        ')',
        'echo RC64=%RC64% RC32=%RC32% > "' + resFile + '"',
        'exit /b %RC64%'
      ];
      fs.writeFileSync(cmdFile, lines.join('\r\n') + '\r\n', 'utf8');

      const escapedCmd = cmdFile.replace(/'/g, "''");
      const r = await execAsync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `$arg = '/c "' + '${escapedCmd}' + '"'; $p = Start-Process -FilePath 'cmd.exe' -ArgumentList $arg -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode`
      ], { timeout: 60000 });
      await this.checkDriver();
      if (this.driverInstalled) {
        return { ok: true, devices: this.driverDevices, path: this.driverPath };
      }
      let detail = '';
      try { if (fs.existsSync(resFile)) detail = fs.readFileSync(resFile, 'utf8').trim(); } catch (_) { /* */ }
      if (!detail && !r.ok) {
        return { ok: false, error: 'Permissão de administrador (UAC) foi cancelada. Confirme o aviso do Windows para instalar o driver.' };
      }
      return { ok: false, error: 'O registro do driver falhou' + (detail ? ' (' + detail + ')' : '') + '. Verifique se o antivírus não bloqueou o regsvr32.' };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    } finally {
      this.driverBusy = false;
      this.emit('status', this.snapshot());
    }
  }

  async uninstallDriver() {
    if (process.platform !== 'win32') return { ok: false, error: 'Disponível apenas no Windows' };
    if (this.driverBusy) return { ok: false, error: 'Operação já em andamento' };
    this.driverBusy = true;
    this.emit('status', this.snapshot());
    try {
      const dll64 = this.driverPath && fs.existsSync(this.driverPath)
        ? this.driverPath
        : (fs.existsSync(path.join(PROGRAM_DATA_DIR, 'UnityCaptureFilter64.dll'))
          ? path.join(PROGRAM_DATA_DIR, 'UnityCaptureFilter64.dll')
          : this.findSourceDll('UnityCaptureFilter64.dll'));
      const dll32 = fs.existsSync(path.join(PROGRAM_DATA_DIR, 'UnityCaptureFilter32.dll'))
        ? path.join(PROGRAM_DATA_DIR, 'UnityCaptureFilter32.dll')
        : this.findSourceDll('UnityCaptureFilter32.dll');
      if (!dll64) return { ok: false, error: 'Arquivo do driver não encontrado para desinstalar.' };

      const workDir = path.join(this.dir, 'unity-capture');
      fs.mkdirSync(workDir, { recursive: true });
      const cmdFile = path.join(workDir, 'uninstall-driver.cmd');
      const lines = [
        '@echo off',
        'setlocal',
        '"%SystemRoot%\\System32\\regsvr32.exe" /u /s "' + dll64 + '"',
        dll32 ? 'if exist "%SystemRoot%\\SysWOW64\\regsvr32.exe" "%SystemRoot%\\SysWOW64\\regsvr32.exe" /u /s "' + dll32 + '"' : 'rem no 32-bit dll',
        'exit /b 0'
      ];
      fs.writeFileSync(cmdFile, lines.join('\r\n') + '\r\n', 'utf8');

      const escapedCmd = cmdFile.replace(/'/g, "''");
      await execAsync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `$arg = '/c "' + '${escapedCmd}' + '"'; $p = Start-Process -FilePath 'cmd.exe' -ArgumentList $arg -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode`
      ], { timeout: 60000 });
      await this.checkDriver();
      return { ok: !this.driverInstalled, error: this.driverInstalled ? 'O driver ainda está registrado (confirme a permissão de administrador).' : '' };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    } finally {
      this.driverBusy = false;
      this.emit('status', this.snapshot());
    }
  }

  async ensureBridgeExe() {
    if (this.bridgeExe && fs.existsSync(this.bridgeExe)) return this.bridgeExe;
    if (this.bridgeCompiling) return this.bridgeCompiling;
    this.bridgeCompiling = (async () => {
      const csc = findCsc();
      if (!csc) throw new Error('Compilador .NET Framework (csc.exe) não encontrado no Windows');
      const hash = crypto.createHash('sha256').update(BRIDGE_CS).digest('hex').slice(0, 10);
      const outDir = path.join(this.dir, 'webcam-bridge');
      fs.mkdirSync(outDir, { recursive: true });
      const exe = path.join(outDir, 'cranko-webcam-bridge-' + hash + '.exe');
      if (fs.existsSync(exe)) { this.bridgeExe = exe; return exe; }
      const cs = path.join(outDir, 'cranko-webcam-bridge-' + hash + '.cs');
      fs.writeFileSync(cs, BRIDGE_CS, 'utf8');
      const r = await execAsync(csc, ['/nologo', '/optimize+', '/unsafe', '/target:exe', '/r:System.Drawing.dll', '/out:' + exe, cs], { timeout: 30000 });
      if (!r.ok || !fs.existsSync(exe)) {
        throw new Error('Falha ao preparar ponte da webcam: ' + (r.stdout || r.stderr || r.error).trim().slice(0, 200));
      }
      this.bridgeExe = exe;
      return exe;
    })();
    try { return await this.bridgeCompiling; }
    finally { this.bridgeCompiling = null; }
  }

  async startBridge() {
    if (process.platform !== 'win32') return;
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) return;
    this.bridgeState = 'starting';
    this.bridgeError = '';
    this.emit('status', this.snapshot());
    try {
      const exe = await this.ensureBridgeExe();
      const p = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      this.proc = p;
      this.bridgeBusy = false;
      let outBuf = '';
      p.stdout.on('data', (chunk) => {
        outBuf += chunk.toString('utf8');
        let idx;
        while ((idx = outBuf.indexOf('\n')) >= 0) {
          const line = outBuf.slice(0, idx).trim();
          outBuf = outBuf.slice(idx + 1);
          if (line.startsWith('STATUS ')) {
            this.bridgeState = line.slice(7).trim();
            this._log('Ponte webcam: ' + this.bridgeState);
            this.emit('status', this.snapshot());
          } else if (line.startsWith('STATS ')) {
            const p2 = line.slice(6).trim().split(/\s+/);
            this.bridgeDecoded = Number(p2[0]) || 0;
            this.bridgeSent = Number(p2[1]) || 0;
            this.bridgeDecodeErrors = Number(p2[2]) || 0;
          }
        }
      });
      p.stderr.on('data', (chunk) => {
        const s = chunk.toString('utf8').trim();
        if (s) this.bridgeError = s.slice(0, 200);
      });
      p.stdin.on('error', () => { /* encerrando */ });
      p.stdin.on('drain', () => { this.bridgeBusy = false; });
      p.on('error', (err) => {
        if (this.proc === p) this.proc = null;
        this.bridgeState = 'error';
        this.bridgeError = String(err && err.message || err);
        this.emit('status', this.snapshot());
      });
      p.on('exit', () => {
        if (this.proc === p) {
          this.proc = null;
          this.bridgeBusy = false;
          if (this.bridgeState !== 'error') this.bridgeState = 'stopped';
          this.emit('status', this.snapshot());
        }
      });
      this._ensureStatTimer();
    } catch (e) {
      this.bridgeState = 'error';
      this.bridgeError = String(e && e.message || e);
      this.emit('status', this.snapshot());
    }
  }

  stopBridge() {
    if (this._statTimer) { clearInterval(this._statTimer); this._statTimer = null; }
    const p = this.proc;
    this.proc = null;
    this.bridgeBusy = false;
    if (p) {
      try {
        const zero = Buffer.alloc(8);
        if (p.stdin && !p.stdin.destroyed) p.stdin.end(zero);
      } catch (_) { /* */ }
      setTimeout(() => { try { if (p.exitCode === null) p.kill(); } catch (_) { /* */ } }, 400).unref();
    }
    this.bridgeState = 'stopped';
    this.fps = 0;
    this.kbps = 0;
    this._framesSec = 0;
    this._bytesSec = 0;
    this.lastFrame = null;
    this.lastFrameAt = 0;
    this.frameId = 0;
    this.width = 0;
    this.height = 0;
    this.phoneState = 'idle';
    this.phoneError = '';
    this.rxFrames = 0;
    this.mjpegSentFrames = 0;
    this.bridgeDecoded = 0;
    this.bridgeSent = 0;
    this.bridgeDecodeErrors = 0;
    this.phoneCaptured = 0;
    this.phoneSendErrors = 0;
    this.phoneLastError = '';
    this.lastIntervalMs = 0;
    this.avgIntervalMs = 0;
    this._prevRxAt = 0;
    this.emit('status', this.snapshot());
  }

  _ensureStatTimer() {
    if (this._statTimer) return;
    this._statTimer = setInterval(() => {
      this.fps = this._framesSec;
      this.kbps = Math.round((this._bytesSec * 8) / 1000);
      this._framesSec = 0;
      this._bytesSec = 0;
      if (this.lastFrameAt && Date.now() - this.lastFrameAt > 3500 && this.fps === 0) {
        this.lastFrame = null;
      }
      this.emit('stats', { fps: this.fps, kbps: this.kbps, width: this.width, height: this.height });
    }, 1000);
    if (this._statTimer.unref) this._statTimer.unref();
  }

  // Chamado quando o celular envia um frame JPEG via POST /api/cam/frame
  pushFrame(jpegBuf, meta) {
    if (!jpegBuf || jpegBuf.length < 100) return;
    const s = this.getSettings();
    if (!s.webcamOn) return;
    if (!this.proc && this.driverInstalled && this.bridgeState !== 'starting') {
      this.startBridge();
    }
    this._ensureStatTimer();
    const now = Date.now();
    if (this._prevRxAt) {
      const dt = now - this._prevRxAt;
      this.lastIntervalMs = dt;
      this.avgIntervalMs = this.avgIntervalMs ? Math.round(this.avgIntervalMs * 0.8 + dt * 0.2) : dt;
    }
    this._prevRxAt = now;
    this.lastFrame = jpegBuf;
    this.lastFrameAt = now;
    this.frameId++;
    this.rxFrames++;
    this._framesSec++;
    this._bytesSec += jpegBuf.length;
    if (meta && meta.w > 0) this.width = meta.w;
    if (meta && meta.h > 0) this.height = meta.h;
    if (this.phoneState !== 'active') {
      this.phoneState = 'active';
      this.phoneError = '';
      this.emit('status', this.snapshot());
    }

    // 1. Envia para a ponte de webcam virtual (com backpressure: descarta se ocupada)
    // Rotação, espelhamento e corte já vêm aplicados no frame JPEG para consistência total entre Prévia, Webcam Virtual e OBS.
    if (this.proc && this.proc.stdin && !this.proc.stdin.destroyed && !this.bridgeBusy) {
      const hdr = Buffer.alloc(8);
      hdr.writeInt32LE(jpegBuf.length, 0);
      hdr[4] = 0;
      try {
        const ok = this.proc.stdin.write(Buffer.concat([hdr, jpegBuf]));
        if (!ok) this.bridgeBusy = true;
      } catch (_) { /* */ }
    }

    // 2. Envia para clientes MJPEG (prévia / OBS Browser ou Media Source)
    if (this.mjpegClients.size > 0) {
      const head = Buffer.from('\r\n--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ' + jpegBuf.length + '\r\n\r\n');
      const tail = Buffer.from('\r\n');
      for (const res of this.mjpegClients) {
        if (res.destroyed || res.writableEnded) { this.mjpegClients.delete(res); continue; }
        if (res.writableLength > 512 * 1024) continue;
        try {
          res.write(head);
          res.write(jpegBuf);
          res.write(tail);
          this.mjpegSentFrames++;
        } catch (e) {
          this.mjpegClients.delete(res);
          this.mjpegDisconnects++;
          this._log('Cliente MJPEG desconectado: ' + (e && e.message || e));
        }
      }
    }

    this.emit('frame', jpegBuf);
  }

  onPhoneMeta(m) {
    if (!m || typeof m !== 'object') return;
    if (Array.isArray(m.devices)) {
      this.phoneDevices = m.devices.slice(0, 12).map((d) => ({
        deviceId: String(d.deviceId || '').slice(0, 160),
        label: String(d.label || '').slice(0, 80)
      }));
    }
    if (typeof m.state === 'string') this.phoneState = m.state.slice(0, 30);
    if (typeof m.error === 'string') this.phoneError = m.error.slice(0, 200);
    if (typeof m.label === 'string') this.activeLabel = m.label.slice(0, 80);
    if (typeof m.facing === 'string') this.activeFacing = m.facing.slice(0, 20);
    if (typeof m.deviceId === 'string') this.activeDeviceId = m.deviceId.slice(0, 160);
    if (m.w > 0) this.width = Number(m.w) || 0;
    if (m.h > 0) this.height = Number(m.h) || 0;
    if (typeof m.captured === 'number') this.phoneCaptured = m.captured;
    if (typeof m.sendErrors === 'number') this.phoneSendErrors = m.sendErrors;
    if (typeof m.lastError === 'string' && m.lastError) {
      if (this.phoneLastError !== m.lastError) this._log('Android: ' + m.lastError);
      this.phoneLastError = m.lastError.slice(0, 200);
    }
    if (this.phoneState === 'idle' || this.phoneState === 'error') {
      this.fps = 0;
      this.kbps = 0;
    }
    this.emit('status', this.snapshot());
  }

  addMjpegClient(res) {
    this.mjpegClients.add(res);
    if (this.lastFrame) {
      try {
        res.write('\r\n--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ' + this.lastFrame.length + '\r\n\r\n');
        res.write(this.lastFrame);
        res.write('\r\n');
        this.mjpegSentFrames++;
      } catch (_) { this.mjpegClients.delete(res); }
    }
  }

  removeMjpegClient(res) {
    if (this.mjpegClients.delete(res)) this.mjpegDisconnects++;
  }

  getPreviewDataUrl() {
    if (!this.lastFrame || Date.now() - this.lastFrameAt > 6000) return '';
    return 'data:image/jpeg;base64,' + this.lastFrame.toString('base64');
  }

  snapshot() {
    this.syncGeneratedApkInfo();
    const s = this.getSettings();
    const res = RES_MAP[s.webcamRes] || RES_MAP['720p'];
    const anyApk = this.findApkPath();
    return {
      on: !!s.webcamOn,
      facing: s.webcamFacing || 'environment',
      deviceId: s.webcamDeviceId || '',
      res: s.webcamRes || '720p',
      targetW: res.w,
      targetH: res.h,
      fpsTarget: s.webcamFps || 30,
      quality: s.webcamQuality || 78,
      mirror: !!(s.webcamFlipH || s.webcamMirror),
      rotate: Number(s.webcamRotate) || 0,
      flipH: !!(s.webcamFlipH || s.webcamMirror),
      flipV: !!s.webcamFlipV,
      zoom: Number(s.webcamZoom) || 100,
      cropW: Number(s.webcamCropW) || 100,
      cropH: Number(s.webcamCropH) || 100,
      panX: Number(s.webcamPanX) || 0,
      panY: Number(s.webcamPanY) || 0,
      driverInstalled: this.driverInstalled,
      driverBusy: this.driverBusy,
      driverDevices: this.driverDevices,
      apkAvailable: !!anyApk,
      apkInstalled: this.apkInstalled,
      apkVersionName: this.apkVersionName,
      apkVersionCode: this.apkVersionCode,
      apkCompatible: this.apkCompatible,
      apkCameraGranted: this.apkCameraGranted,
      apkBusy: this.apkBusy,
      apkBuildBusy: this.apkBuildBusy,
      apkBuildStep: this.apkBuildStep,
      apkError: this.apkError,
      apkPath: anyApk,
      apkName: anyApk ? path.basename(anyApk) : '',
      apkSize: this.generatedApkSize || (anyApk ? (() => { try { return fs.statSync(anyApk).size; } catch (_) { return 0; } })() : 0),
      apkVersion: this.generatedApkVersion || APK_VERSION,
      generatedApkPath: this.generatedApkPath,
      bridgeState: this.bridgeState,
      bridgeError: this.bridgeError,
      phoneState: this.phoneState,
      phoneError: this.phoneError,
      phoneDevices: this.phoneDevices,
      activeLabel: this.activeLabel,
      activeFacing: this.activeFacing,
      width: this.width,
      height: this.height,
      fps: this.fps,
      kbps: this.kbps,
      frameId: this.frameId,
      lastFrameAgeMs: this.lastFrameAt ? (Date.now() - this.lastFrameAt) : -1,
      receiving: !!(this.lastFrame && Date.now() - this.lastFrameAt < 4500),
      diag: {
        rxFrames: this.rxFrames,
        phoneCaptured: this.phoneCaptured,
        phoneSendErrors: this.phoneSendErrors,
        phoneLastError: this.phoneLastError,
        mjpegClients: this.mjpegClients.size,
        mjpegSentFrames: this.mjpegSentFrames,
        mjpegDisconnects: this.mjpegDisconnects,
        bridgeDecoded: this.bridgeDecoded,
        bridgeSent: this.bridgeSent,
        bridgeDecodeErrors: this.bridgeDecodeErrors,
        lastIntervalMs: this.lastIntervalMs,
        avgIntervalMs: this.avgIntervalMs
      }
    };
  }

  stop() {
    this.stopBridge();
    for (const res of this.mjpegClients) { try { res.end(); } catch (_) { /* */ } }
    this.mjpegClients.clear();
  }
}

module.exports = { WebcamService, RES_MAP };
