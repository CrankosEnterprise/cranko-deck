'use strict';
// Workers nativos: os PowerShell que ficavam abertos (teclas, mudo, mixer, foco, hardware, mídia) ocupavam 60-110 MB cada.
// O mesmo trabalho em C# (src/helper/cranko-helper.cs) ocupa ~10-15 MB por processo, com o mesmo protocolo de linhas.
// O .exe é compilado na própria máquina pelo csc.exe do .NET Framework 4 que vem com o Windows, uma vez por versão do
// código (fica em <dados>\tools\cranko-helper-<hash>.exe). Até ficar pronto, ou se não der para compilar, cada worker
// continua usando o PowerShell de antes: nada deixa de funcionar.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const SRC = path.join(__dirname, 'helper', 'cranko-helper.cs');
const WINDIR = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
const FW_DIRS = [path.join(WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319'), path.join(WINDIR, 'Microsoft.NET', 'Framework', 'v4.0.30319')];
const WINMD = path.join(WINDIR, 'System32', 'WinMetadata');

let exe = '';           // pronto para usar
let preparing = null;   // compilação em andamento
let lastError = '';

const disabled = () => process.platform !== 'win32' || process.env.CRANKO_PS_WORKERS === '1';

function cscPaths() {
  for (const d of FW_DIRS) {
    const csc = path.join(d, 'csc.exe');
    if (fs.existsSync(csc)) return { csc, fw: d };
  }
  return null;
}

function refsFor(fw) {
  return [
    path.join(fw, 'System.Management.dll'), path.join(fw, 'System.Drawing.dll'), path.join(fw, 'System.Runtime.dll'),
    path.join(WINMD, 'Windows.Foundation.winmd'), path.join(WINMD, 'Windows.Media.winmd'), path.join(WINMD, 'Windows.Storage.winmd'),
    path.join(WINMD, 'Windows.Management.winmd'), path.join(WINMD, 'Windows.ApplicationModel.winmd')
  ];
}

// compila (se preciso) e deixa o helper pronto; devolve o caminho do .exe ou '' (aí os workers seguem no PowerShell)
function prepare(dir) {
  if (exe || disabled()) return Promise.resolve(exe);
  if (preparing) return preparing;
  preparing = (async () => {
    const tools = cscPaths();
    if (!tools) { lastError = 'csc.exe do .NET Framework não encontrado'; return ''; }
    const src = fs.readFileSync(SRC, 'utf8');
    const refs = refsFor(tools.fw);
    const hash = crypto.createHash('sha1').update(src).update(refs.join('|')).digest('hex').slice(0, 10);
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, 'cranko-helper-' + hash + '.exe');
    if (fs.existsSync(out) && await works(out)) { exe = out; cleanOld(dir, out); return exe; }
    // o csc não lê de dentro do app.asar: copia o código para a pasta de ferramentas
    const srcFile = path.join(dir, 'cranko-helper-' + hash + '.cs');
    fs.writeFileSync(srcFile, src, 'utf8');
    const tmp = out + '.tmp.exe';
    const args = ['/nologo', '/optimize+', '/target:winexe', '/platform:anycpu', '/out:' + tmp].concat(refs.filter((r) => fs.existsSync(r)).map((r) => '/r:' + r), [srcFile]);
    const r = await new Promise((resolve) => execFile(tools.csc, args, { windowsHide: true, timeout: 120000, cwd: dir }, (err, stdout) => resolve({ err, stdout: String(stdout || '') })));
    try { fs.unlinkSync(srcFile); } catch (_) { /* */ }
    if (r.err || !fs.existsSync(tmp)) { lastError = 'não compilou: ' + (r.stdout.split(/\r?\n/).find((l) => /error/i.test(l)) || (r.err && r.err.message) || '?').slice(0, 300); try { fs.unlinkSync(tmp); } catch (_) { /* */ } return ''; }
    try { fs.renameSync(tmp, out); } catch (e) { lastError = 'não consegui salvar: ' + e.message; return ''; }
    if (!(await works(out))) { lastError = 'compilou mas não respondeu'; return ''; }
    exe = out; cleanOld(dir, out);
    return exe;
  })().catch((e) => { lastError = String((e && e.message) || e); return ''; }).finally(() => { preparing = null; });
  return preparing;
}

// confere que o .exe abre e responde (antivírus pode bloquear um .exe novo)
function works(file) {
  return new Promise((resolve) => execFile(file, ['ping'], { windowsHide: true, timeout: 8000 }, (err, stdout) => resolve(!err && /pong/.test(String(stdout)))));
}

function cleanOld(dir, keep) {
  try {
    for (const f of fs.readdirSync(dir)) {
      if (/^cranko-helper-[0-9a-f]+\.(exe|cs|tmp\.exe)$/i.test(f) && path.join(dir, f) !== keep) { try { fs.unlinkSync(path.join(dir, f)); } catch (_) { /* em uso */ } }
    }
  } catch (_) { /* */ }
}

// { file, args } para abrir o worker nativo do modo pedido, ou null (use o PowerShell)
function spec(mode, extra) {
  if (!exe || disabled()) return null;
  return { file: exe, args: [mode].concat(extra || []) };
}

module.exports = { prepare, spec, status: () => ({ exe, error: lastError, preparing: !!preparing }) };
