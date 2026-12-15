'use strict';
// Detecta o programa em foco no Windows (para o "perfil por app": abriu o Photoshop, o deck vai para a página dele)
const EventEmitter = require('events');
const { PsWorker } = require('./psworker');

const PS1 = `
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class XdFg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
[Console]::Out.WriteLine('ready')
$last = ''
while ($true) {
  $n = ''
  try { $pid0 = [uint32]0; [void][XdFg]::GetWindowThreadProcessId([XdFg]::GetForegroundWindow(), [ref]$pid0); if ($pid0 -ne 0) { $n = (Get-Process -Id $pid0 -ErrorAction Stop).ProcessName } } catch { $n = '' }
  if ($n -ne $last) { $last = $n; [Console]::Out.WriteLine($n) }
  Start-Sleep -Milliseconds 700
}
`;

class Foreground extends EventEmitter {
  constructor({ dir }) {
    super();
    this.w = new PsWorker({ dir, name: 'xd-foreground', script: PS1, stream: true, native: 'fg' });
    this.exe = '';
    this.w.on('line', (l) => { const exe = l.trim() ? l.trim().toLowerCase() + '.exe' : ''; if (exe === 'electron.exe' || exe === 'cranko deck.exe') return; if (exe !== this.exe) { this.exe = exe; this.emit('change', exe); } });
    this.w.on("exit", () => { if (this.active) setTimeout(() => this.active && this.w.start(), 3000); });
    this.active = false;
  }
  setActive(on) { if (on === this.active) return; this.active = on; if (on) this.w.start(); else { this.w.stop(); this.exe = ''; } }
  stop() { this.setActive(false); }
}

module.exports = { Foreground };
