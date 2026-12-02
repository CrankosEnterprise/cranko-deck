'use strict';
// Extrai o ícone de alta resolução (até 256 px) de um .exe/.dll/.ico no Windows
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PS = `
param([string]$Path, [int]$Size = 256)
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System; using System.Drawing; using System.Drawing.Imaging; using System.IO; using System.Runtime.InteropServices;
public static class IX {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern uint PrivateExtractIcons(string f, int i, int cx, int cy, IntPtr[] h, int[] id, uint n, uint fl);
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);
  public static string Get(string f, int size) {
    IntPtr[] h = new IntPtr[1]; int[] id = new int[1];
    uint n = PrivateExtractIcons(f, 0, size, size, h, id, 1, 0);
    if (n == 0 || n == 0xFFFFFFFF || h[0] == IntPtr.Zero) return "";
    try {
      using (Icon ic = Icon.FromHandle(h[0]))
      using (Bitmap b = ic.ToBitmap())
      using (MemoryStream ms = new MemoryStream()) { b.Save(ms, ImageFormat.Png); return Convert.ToBase64String(ms.ToArray()); }
    } finally { DestroyIcon(h[0]); }
  }
}
"@
[Console]::Out.Write([IX]::Get($Path, $Size))
`;

function extractIconPng(filePath, dir, size) {
  return new Promise((resolve) => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const script = path.join(dir, 'icon-extract.ps1');
      fs.writeFileSync(script, '﻿' + PS);
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Path', filePath, '-Size', String(size || 256)],
        { windowsHide: true, timeout: 15000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
          const b64 = String(stdout || '').trim();
          resolve(!err && /^[A-Za-z0-9+/=]{200,}$/.test(b64) ? 'data:image/png;base64,' + b64 : '');
        });
    } catch (_) { resolve(''); }
  });
}

module.exports = { extractIconPng };
