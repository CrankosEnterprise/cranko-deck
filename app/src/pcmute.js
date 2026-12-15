'use strict';
// Silencia o PC enquanto o celular toca o áudio (caixa de som) e devolve o estado de antes ao terminar
// Usa o controle de volume do Windows (IAudioEndpointVolume) por um PowerShell que fica aberto; só funciona no Windows.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const nativeHelper = require('./native-helper');

const PS1 = `
Add-Type -TypeDefinition @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] Boolean bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev);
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
public class XdAudio {
  static Dictionary<string, bool> ours = new Dictionary<string, bool>();
  static IMMDeviceEnumerator En() { return new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator; }
  static IAudioEndpointVolume VolOf(IMMDevice dev) { IAudioEndpointVolume v; Guid id = typeof(IAudioEndpointVolume).GUID; Marshal.ThrowExceptionForHR(dev.Activate(ref id, 23, 0, out v)); return v; }
  static List<IMMDevice> Active() {
    var l = new List<IMMDevice>(); IMMDeviceCollection c; Marshal.ThrowExceptionForHR(En().EnumAudioEndpoints(0, 1, out c));
    uint n; c.GetCount(out n);
    for (uint i = 0; i < n; i++) { IMMDevice d; if (c.Item(i, out d) == 0) l.Add(d); }
    return l;
  }
  static string IdOf(IMMDevice d) { string s; Marshal.ThrowExceptionForHR(d.GetId(out s)); return s; }
  public static string DefaultId() { IMMDevice d; Marshal.ThrowExceptionForHR(En().GetDefaultAudioEndpoint(0, 1, out d)); return IdOf(d); }
  // 1 se todas as saídas de áudio ativas (alto-falante, fone, HDMI, Bluetooth...) estão mudas
  public static int AllMuted() {
    int r = 1;
    foreach (var d in Active()) { try { bool m; Marshal.ThrowExceptionForHR(VolOf(d).GetMute(out m)); if (!m) r = 0; } catch (Exception) { } }
    return r;
  }
  // silencia todas as saídas que ainda não estavam mudas e lembra quais foram
  public static void MuteAll() {
    foreach (var d in Active()) {
      try { var v = VolOf(d); bool m; Marshal.ThrowExceptionForHR(v.GetMute(out m)); if (!m) { Marshal.ThrowExceptionForHR(v.SetMute(true, Guid.Empty)); ours[IdOf(d)] = true; } } catch (Exception) { }
    }
  }
  // devolve o som só das saídas que nós silenciamos
  public static void UnmuteOurs() {
    foreach (var d in Active()) { try { if (ours.ContainsKey(IdOf(d))) Marshal.ThrowExceptionForHR(VolOf(d).SetMute(false, Guid.Empty)); } catch (Exception) { } }
    ours.Clear();
  }
  // usado ao reabrir o programa depois de um fechamento brusco
  public static void UnmuteAll() {
    foreach (var d in Active()) { try { Marshal.ThrowExceptionForHR(VolOf(d).SetMute(false, Guid.Empty)); } catch (Exception) { } }
    ours.Clear();
  }
}
"@
[Console]::Out.WriteLine('ready')
while (($l = [Console]::In.ReadLine()) -ne $null) {
  try {
    $c = $l.Trim()
    if ($c -eq 'dev') { [Console]::Out.WriteLine('d:' + [XdAudio]::DefaultId()); continue }
    if ($c -eq 'mute') { [XdAudio]::MuteAll() }
    elseif ($c -eq 'unmute') { [XdAudio]::UnmuteOurs() }
    elseif ($c -eq 'unmuteall') { [XdAudio]::UnmuteAll() }
    if ([XdAudio]::AllMuted() -eq 1) { [Console]::Out.WriteLine('m1') } else { [Console]::Out.WriteLine('m0') }
  } catch { [Console]::Out.WriteLine('err') }
}
`;

class PcMute extends EventEmitter {
  constructor({ dir, spawnFn, platform, timeoutMs }) {
    super();
    this.dir = dir || require('os').tmpdir(); this.spawnFn = spawnFn || spawn; this.platform = platform || process.platform; this.timeout = timeoutMs || 8000;
    this.child = null; this.buf = ''; this.waiting = []; this.chain = Promise.resolve();
    this.owned = false;      // fomos nós que silenciamos (então somos nós que devolvemos o som)
    this.devId = null;       // saída de áudio padrão do Windows na última conferência
    this.error = '';
  }
  _spawn() {
    if (this.child || this.platform !== 'win32') return !!this.child;
    let c;
    const nat = nativeHelper.spec('mute');   // worker nativo (mesmo protocolo); sem ele, o PowerShell de sempre
    if (nat) {
      try { c = this.spawnFn(nat.file, nat.args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); } catch (_) { c = null; }
    }
    if (!c) {
      let file = '';
      try { fs.mkdirSync(this.dir, { recursive: true }); file = path.join(this.dir, 'xd-mute.ps1'); fs.writeFileSync(file, '﻿' + PS1, 'utf8'); } catch (_) { this.error = 'Não consegui preparar o controle de volume'; return false; }
      try { c = this.spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); }
      catch (_) { this.error = 'PowerShell indisponível'; return false; }
    }
    this.child = c; this.buf = '';
    c.stdout.on('data', (d) => this._data(String(d)));
    const gone = () => { if (this.child === c) { this.child = null; const w = this.waiting; this.waiting = []; w.forEach((x) => x('err')); } };
    c.on('error', gone); c.on('exit', gone);
    return true;
  }
  _data(s) {
    this.buf += s; let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
      if (!line || line === 'ready') continue;
      const w = this.waiting.shift(); if (w) w(line);
    }
  }
  // 'get' | 'mute' | 'unmute'  ->  'm1' (mudo) | 'm0' (com som) | 'err'
  _cmd(cmd) {
    return new Promise((resolve) => {
      if (!this._spawn()) return resolve('err');
      let done = false;
      const fin = (v) => { if (!done) { done = true; clearTimeout(tm); resolve(v); } };
      const tm = setTimeout(() => { const i = this.waiting.indexOf(fin); if (i >= 0) this.waiting.splice(i, 1); fin('err'); }, this.timeout);
      this.waiting.push(fin);
      try { this.child.stdin.write(cmd + '\n'); } catch (_) { fin('err'); }
    });
  }
  // quer o PC mudo agora? (true enquanto o celular está tocando). Chamadas são enfileiradas, uma de cada vez.
  apply(want) {
    this.chain = this.chain.then(() => this._apply(!!want)).catch(() => { /* */ });
    return this.chain;
  }
  async _apply(want) {
    if (this.platform !== 'win32') return;
    if (want) {
      if (!this.owned) {
        const cur = await this._cmd('get');
        if (cur === 'err') { this.error = 'Não consegui silenciar o PC'; this.emit('error-state', this.error); return; }
        this.error = '';
        if (cur === 'm0') { const r = await this._cmd('mute'); if (r !== 'err') { this.owned = true; this.emit('owned', true); if (r === 'm0') this.error = 'Alguma saída de áudio não aceitou ficar muda'; } else { this.error = 'Não consegui silenciar o PC'; } }
        // se o PC já estava mudo, não é nosso: deixamos como está ao terminar
      } else {
        const cur = await this._cmd('get');                                // alguém mexeu no volume do PC (tecla de volume): silencia de novo
        if (cur === 'm0') await this._cmd('mute');
      }
    } else if (this.owned) {
      const r = await this._cmd('unmute');
      if (r !== 'err') { this.owned = false; this.emit('owned', false); }
    }
  }
  // a saída de áudio padrão do Windows mudou (trocou de fone, HDMI, Bluetooth...)? Devolve true uma vez por troca.
  async checkDevice() {
    const r = await this._cmd('dev');
    if (typeof r !== 'string' || r.slice(0, 2) !== 'd:') return false;
    const id = r.slice(2); const prev = this.devId; this.devId = id;
    return prev !== null && prev !== id;
  }
  forgetDevice() { this.devId = null; }
  // ao fechar o programa
  async release() { await this.apply(false); this.stop(); }
  // se o programa fechou de repente com o PC mudo por nossa causa, devolve o som (de todas as saídas) na próxima abertura
  async restore() { const r = await this._cmd('unmuteall'); this.emit('owned', false); return r; }
  stop() { const c = this.child; this.child = null; if (c) { try { c.stdin.end(); } catch (_) { /* */ } try { c.kill(); } catch (_) { /* */ } } }
}

module.exports = { PcMute, PS1 };
