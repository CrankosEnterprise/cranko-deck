'use strict';
// Executa as ações dos botões no Windows (teclas, apps, sites, mídia, sistema)
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { obsCommand } = require('./obs');
const nativeHelper = require('./native-helper');

// ---------- teclas ----------
const EXT = 256; // marca de "tecla estendida" (setas, Home, End...)
const VK = {
  backspace: 8, tab: 9, enter: 13, return: 13, shift: 16, ctrl: 17, control: 17, alt: 18, pause: 19, capslock: 20,
  esc: 27, escape: 27, space: 32, pageup: 33 + EXT, pgup: 33 + EXT, pagedown: 34 + EXT, pgdn: 34 + EXT, end: 35 + EXT, home: 36 + EXT,
  left: 37 + EXT, up: 38 + EXT, right: 39 + EXT, down: 40 + EXT, printscreen: 44, prtsc: 44, insert: 45 + EXT, ins: 45 + EXT,
  delete: 46 + EXT, del: 46 + EXT, win: 91, windows: 91, cmd: 91, super: 91, meta: 91,
  ';': 186, '=': 187, ',': 188, '-': 189, '.': 190, '/': 191, '`': 192, '[': 219, '\\': 220, ']': 221, "'": 222,
  plus: 187, minus: 189, volumemute: 173, volumedown: 174, volumeup: 175, medianext: 176, mediaprev: 177, mediastop: 178, mediaplay: 179
};
const MODS = new Set([16, 17, 18, 91]);
const MEDIA = { playpause: 179, next: 176, prev: 177, stop: 178, volup: 175, voldown: 174, mute: 173 };

function parseKeys(spec) {
  const toks = String(spec || '').split('+').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!toks.length) return { error: 'Informe a combinação de teclas, ex.: ctrl+shift+m' };
  const codes = [];
  for (const t of toks) {
    let c;
    if (VK[t] != null) c = VK[t];
    else if (/^[a-z]$/.test(t)) c = t.toUpperCase().charCodeAt(0);
    else if (/^[0-9]$/.test(t)) c = t.charCodeAt(0);
    else if (/^f([1-9]|1\d|2[0-4])$/.test(t)) c = 111 + Number(t.slice(1));
    else return { error: 'Tecla desconhecida: "' + t + '"' };
    codes.push(c);
  }
  const mods = codes.filter((c) => MODS.has(c & 255));
  const rest = codes.filter((c) => !MODS.has(c & 255));
  return { codes: mods.concat(rest) };
}

// ---------- worker PowerShell persistente (baixa latência nas teclas) ----------
const WORKER_PS1 = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class XK { [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra); }
"@
function Press([int[]]$codes) {
  foreach ($c in $codes) { $f = 0; if ($c -ge 256) { $f = 1 }; [XK]::keybd_event([byte]($c -band 255), 0, $f, [UIntPtr]::Zero) }
  [array]::Reverse($codes)
  foreach ($c in $codes) { $f = 2; if ($c -ge 256) { $f = 3 }; [XK]::keybd_event([byte]($c -band 255), 0, $f, [UIntPtr]::Zero) }
}
while (($line = [Console]::In.ReadLine()) -ne $null) {
  $p = $line.Split(' ')
  if ($p[0] -eq 'K') { Press ($p[1].Split(',') | ForEach-Object { [int]$_ }) }
  elseif ($p[0] -eq 'Q') { break }
}
`;

class KeyWorker {
  constructor({ dir, spawnFn }) { this.dir = dir; this.spawnFn = spawnFn || spawn; this.proc = null; }
  _ensure() {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) return this.proc;
    const nat = nativeHelper.spec('keys');   // worker nativo (mesmo protocolo); sem ele, o PowerShell de sempre
    if (nat) this.proc = this.spawnFn(nat.file, nat.args, { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
    else {
      fs.mkdirSync(this.dir, { recursive: true });
      const file = path.join(this.dir, 'key-worker.ps1');
      fs.writeFileSync(file, '﻿' + WORKER_PS1);
      this.proc = this.spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
    }
    this.proc.on('error', () => { this.proc = null; });
    this.proc.on('exit', () => { this.proc = null; });
    if (this.proc.stdin) this.proc.stdin.on('error', () => { /* worker morreu */ });
    return this.proc;
  }
  press(codes) {
    const p = this._ensure();
    p.stdin.write('K ' + codes.join(',') + '\n');
  }
  stop() { try { if (this.proc && this.proc.stdin) this.proc.stdin.write('Q\n'); } catch (_) { /* */ } try { this.proc && this.proc.kill(); } catch (_) { /* */ } this.proc = null; }
}

// ---------- comandos de sistema ----------
const SYSTEM = {
  lock: { exe: 'rundll32.exe', args: ['user32.dll,LockWorkStation'] },
  sleep: { exe: 'rundll32.exe', args: ['powrprof.dll,SetSuspendState', '0,1,0'] },
  taskmgr: { exe: 'cmd.exe', args: ['/c', 'start', '', 'taskmgr.exe'] },
  explorer: { exe: 'cmd.exe', args: ['/c', 'start', '', 'explorer.exe'] },
  calc: { exe: 'cmd.exe', args: ['/c', 'start', '', 'calc.exe'] },
  notepad: { exe: 'cmd.exe', args: ['/c', 'start', '', 'notepad.exe'] },
  settings: { exe: 'cmd.exe', args: ['/c', 'start', '', 'ms-settings:'] },
  terminal: { exe: 'cmd.exe', args: ['/c', 'start', '', 'wt.exe'] },
  shutdown: { exe: 'shutdown.exe', args: ['/s', '/t', '10'] },
  restart: { exe: 'shutdown.exe', args: ['/r', '/t', '10'] },
  logoff: { exe: 'shutdown.exe', args: ['/l'] },
  cancelshutdown: { exe: 'shutdown.exe', args: ['/a'] },
  screenshot: { keys: 'win+shift+s' },
  desktop: { keys: 'win+d' },
  runbox: { keys: 'win+r' },
  taskview: { keys: 'win+tab' },
  emoji: { keys: 'win+.' },
  clipboardhist: { keys: 'win+v' },
  deckoff: { hook: 'deckOff' },
  discordmute: { hook: 'discordMute', sync: true }, discorddeafen: { hook: 'discordDeafen', sync: true }, mediatoggle: { hook: 'mediaToggle', sync: true }
};
const SYSTEM_LABELS = {
  deckoff: 'Desligar o painel do celular',
  discordmute: 'Discord: mudo / ativar microfone', discorddeafen: 'Discord: surdo / ativar áudio', mediatoggle: 'Tocando agora: play / pausa',
  lock: 'Bloquear o PC', sleep: 'Suspender', taskmgr: 'Gerenciador de Tarefas', explorer: 'Explorador de Arquivos', calc: 'Calculadora',
  notepad: 'Bloco de Notas', settings: 'Configurações do Windows', terminal: 'Terminal', shutdown: 'Desligar (10 s)', restart: 'Reiniciar (10 s)',
  logoff: 'Sair da conta', cancelshutdown: 'Cancelar desligamento', screenshot: 'Captura de tela', desktop: 'Mostrar área de trabalho',
  runbox: 'Executar (Win+R)', taskview: 'Visão de tarefas', emoji: 'Painel de emojis', clipboardhist: 'Histórico da área de transferência'
};

function splitArgs(s) {
  const out = []; const re = /"([^"]*)"|(\S+)/g; let m;
  while ((m = re.exec(s || ''))) out.push(m[1] != null ? m[1] : m[2]);
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Actions {
  constructor({ shell, clipboard, dir, spawnFn, platform, fetchFn, getObs, obsFn, hooks }) {
    this.hooks = hooks || {};
    this.shell = shell; this.clipboard = clipboard; this.fetchFn = fetchFn || (typeof fetch === 'function' ? fetch : null);
    this.getObs = getObs || (() => ({})); this.obsFn = obsFn || obsCommand;
    this.spawnFn = spawnFn || spawn;
    this.platform = platform || process.platform;
    this.keys = new KeyWorker({ dir: dir || require('os').tmpdir(), spawnFn: this.spawnFn });
  }
  stop() { this.keys.stop(); }

  // Abre um processo solto. hide=false para programas com janela (com windowsHide a janela nasce escondida).
  // Devolve {ok} depois de ~250 ms: falha se o Windows recusar ou o "start" sair com erro.
  _detached(exe, args, cwd, hide) {
    return new Promise((resolve) => {
      let done = false; const fin = (r) => { if (!done) { done = true; resolve(r); } };
      let p;
      try { p = this.spawnFn(exe, args, { detached: true, stdio: 'ignore', windowsHide: hide !== false, cwd }); }
      catch (e) { return fin({ ok: false, error: 'Não consegui abrir: ' + (e && e.message || e) }); }
      if (p && p.on) {
        p.on('error', (e) => fin({ ok: false, error: e && e.code === 'ENOENT' ? 'Programa não encontrado' : 'Não consegui abrir: ' + (e && e.message || e) }));
        p.on('exit', (code) => { if (code) fin({ ok: false, error: 'O Windows não conseguiu abrir (código ' + code + ')' }); });
      }
      p && p.unref && p.unref();
      setTimeout(() => fin({ ok: true }), 250);
    });
  }

  async _webhook(a) {
    const u = String(a.url || '').trim();
    if (!/^https?:\/\//i.test(u)) return { ok: false, error: 'O webhook precisa começar com http:// ou https://' };
    if (!this.fetchFn) return { ok: false, error: 'Sem acesso à rede' };
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const init = { method: a.method === 'POST' ? 'POST' : 'GET', signal: ctl.signal };
      if (init.method === 'POST') { init.body = a.body || ''; init.headers = { 'Content-Type': /^\s*[{[]/.test(a.body || '') ? 'application/json' : 'text/plain' }; }
      const r = await this.fetchFn(u, init);
      return r.ok ? { ok: true } : { ok: false, error: 'O servidor respondeu ' + r.status };
    } catch (e) { return { ok: false, error: 'Webhook falhou: ' + (e && e.name === 'AbortError' ? 'tempo esgotado' : (e && e.message || e)) }; }
    finally { clearTimeout(t); }
  }

  async _macro(a) {
    const steps = (a.steps || []).slice(0, 12);
    if (!steps.length) return { ok: false, error: 'A macro está vazia' };
    for (let i = 0; i < steps.length; i++) {
      const r = await this.run(steps[i].action);
      if (!r.ok) return { ok: false, error: 'Passo ' + (i + 1) + ': ' + r.error };
      if (steps[i].wait > 0 && i < steps.length - 1) await sleep(steps[i].wait);
    }
    return { ok: true };
  }

  async run(action) {
    try {
      if (!action || action.type === 'none') return { ok: false, error: 'Botão sem ação' };
      if (action.type === 'webhook') return this._webhook(action);
      if (action.type === 'obs') return this.obsFn(this.getObs(), action.cmd, action.arg);
      if (action.type === 'macro') return this._macro(action);
      if (this.platform !== 'win32') return { ok: false, error: 'As ações só funcionam no Windows' };
      switch (action.type) {
        case 'app': {
          const p = String(action.path || '').trim();
          if (!p) return { ok: false, error: 'Escolha um programa' };
          if (action.args && action.args.trim()) return this._detached(p, splitArgs(action.args), path.dirname(p), false);
          const err = await this.shell.openPath(p);
          return err ? { ok: false, error: err } : { ok: true };
        }
        case 'url': {
          const u = String(action.url || '').trim();
          if (!u) return { ok: false, error: 'Informe o endereço' };
          const full = /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u;
          if (/^(file|javascript|data|vbscript):/i.test(full)) return { ok: false, error: 'Endereço não permitido' };
          await this.shell.openExternal(full);
          return { ok: true };
        }
        case 'hotkey': {
          const r = parseKeys(action.keys);
          if (r.error) return { ok: false, error: r.error };
          this.keys.press(r.codes);
          return { ok: true };
        }
        case 'media': {
          const c = MEDIA[action.key];
          if (!c) return { ok: false, error: 'Tecla de mídia inválida' };
          this.keys.press([c]);
          return { ok: true };
        }
        case 'text': {
          const t = String(action.text || '');
          if (!t) return { ok: false, error: 'Texto vazio' };
          this.clipboard.writeText(t);
          await sleep(60);
          this.keys.press([17, 86]);
          if (action.enter) { await sleep(120); this.keys.press([13]); }
          return { ok: true };
        }
        case 'system': {
          const s = SYSTEM[action.cmd];
          if (!s) return { ok: false, error: 'Comando de sistema desconhecido' };
          if (s.hook) { const f = this.hooks[s.hook]; if (!f) return { ok: false, error: 'Recurso indisponível' }; if (!s.sync) { Promise.resolve(f()).catch(() => { /* */ }); return { ok: true }; } const x = await f(); return x && typeof x.ok === 'boolean' ? x : { ok: true }; }
          if (s.keys) { this.keys.press(parseKeys(s.keys).codes); return { ok: true }; }
          return this._detached(s.exe, s.args, undefined, true);
        }
        case 'command': {
          const c = String(action.command || '').trim();
          if (!c) return { ok: false, error: 'Informe o comando' };
          return this._detached('cmd.exe', ['/c', c]);
        }
        case 'page': return { ok: true };
        default: return { ok: false, error: 'Ação desconhecida' };
      }
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }
}

module.exports = { Actions, parseKeys, splitArgs, KeyWorker, SYSTEM_LABELS, MEDIA, WORKER_PS1 };
