'use strict';
// Teste do firmware no PC (npm run test:fw): confere que o rasterizador C++ da placa gera os MESMOS pixels do
// simulador (raster.js) em todos os tipos de página, e que a lógica de toque (core/device.cpp) se comporta
// como o simulador. Roda no Electron (as fontes precisam de um canvas), compila firmware/src/core com
// g++ ou MSVC e compara. Não precisa da placa nem do PlatformIO.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { execFile, execFileSync, spawnSync } = require('child_process');
const { sanitizeEsp } = require('../app/src/store');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(os.tmpdir(), 'cranko-esp-fw-test');
const AJ_URL = 'https://github.com/bblanchon/ArduinoJson/releases/download/v7.2.1/ArduinoJson-v7.2.1.h';

function sampleEsp() {
  const types = [['clock', 'Relógio', { template: 'weather', seconds: true }], ['weather', 'Clima', { mode: 'hourly' }], ['weather', 'Dias', { mode: 'daily' }],
    ['hardware', 'HW', { template: 'bars', gpu: 'both' }], ['hardware', 'Gráficos', { template: 'graphs' }], ['hardware', 'Números', { template: 'big', metrics: ['cpu', 'gpu', 'gpuTemp'], gpu: 'both' }],
    ['storage', 'Discos', { template: 'bars', drives: ['C', 'D', 'E', 'G'] }],
    ['media', 'Música', {}], ['discord', 'Discord', {}], ['mixer', 'Mixer', {}], ['net', 'Rede', {}]];
  const base = sanitizeEsp({});
  const pages = [base.pages[0]].concat(types.map(([type, name, opts], i) => ({ id: 't' + i, name, type, opts, hidden: false, bg: '' })));
  // Armazenamento: barras no escuro, gráficos no neon e números no claro (o limite de 12 páginas não deixa ter os três juntos)
  const pagesB = pages.map((p) => (p.type === 'storage' ? Object.assign({}, p, { opts: { template: 'big', drives: ['C', 'D', 'E', 'F'] } }) : p));
  const pagesG = pages.map((p) => (p.type === 'storage' ? Object.assign({}, p, { opts: { template: 'graphs', drives: ['C', 'D', 'F'] } }) : p));
  // um botão com toque longo, confirmação e estado, para exercitar mais caminhos
  const b = pages[0].buttons.find(Boolean);
  if (b) { b.action2 = { type: 'media', cmd: 'next' }; b.stateFrom = 'media.playing'; b.label2 = 'Tocando'; b.icon2 = 'pause'; }
  const b2 = pages[0].buttons.filter(Boolean)[1]; if (b2) b2.confirm = true;
  // tela de descanso e sem PC: digital no primeiro, analógico no neon, minimalista/12 h no claro
  const s1 = sanitizeEsp({ saver: { clock: 'analog', temp: true, color: 'custom', custom: '#FFAA00' }, offline: { clock: 'analog' } });
  const s2 = sanitizeEsp({ saver: { clock: 'seconds', h24: false, temp: true, move: 'bounce', hue: true, speed: 10 }, offline: { forecast: false, since: false } });
  const s3 = sanitizeEsp({ saver: { clock: 'minimal', date: false, move: 'bounce' }, offline: { on: false, clock: 'analog', wake: false } });
  // Painel (todos os modelos e widgets) e uma pasta com "Voltar", no tema Oceano
  const dash = [['quad', ['clock', 'weather', 'cpu', 'media']], ['left', ['clock', 'netDown', 'discord']], ['top', ['media', 'gpuTemp', 'ram']],
    ['cols3', ['weather', 'cpuTemp', 'media']], ['six', ['clock', 'weather', 'cpu', 'gpu', 'discord', 'media']]];
  const folder = { id: 'f0', name: 'Pasta', type: 'buttons', hidden: true, bg: '', opts: { back: true }, buttons: base.pages[0].buttons.slice(0, 6) };
  const opener = Object.assign(JSON.parse(JSON.stringify(base.pages[0])), { id: 'o0', name: 'Início' }); opener.buttons[0].action = { type: 'page', page: 'f0' };
  // medidas novas de hardware (clock, consumo, ventoinha, RAM em GB, núcleos, tempo ligado) nos três modelos
  const hwNew = [['bars', ['cpuClk', 'gpuClk', 'gpuPower', 'gpuFan', 'ramGb', 'cores']], ['graphs', ['cores', 'uptime', 'gpuPower', 'cpuClk']], ['big', ['cores', 'ramGb', 'uptime']]]
    .map(([template, metrics], i) => ({ id: 'h' + i, name: 'HW ' + template, type: 'hardware', opts: { template, metrics } }));
  const s4 = sanitizeEsp({ theme: 'ocean', status: { center: 'time', left: 'date' }, board: { sched: { on: true, items: [{ from: 1320, to: 420, level: 15, days: 62 }] } },
    pages: [opener].concat(dash.map(([layout, slots], i) => ({ id: 'd' + i, name: 'Painel ' + (i + 1), type: 'dash', opts: { layout, slots } })), [folder], hwNew, [{ id: 'sp0', name: 'Spotify', type: 'spotify', opts: {} }, { id: 'bt0', name: 'Baterias', type: 'battery', opts: {} }]) });
  // Apps com o ícone no botão inteiro: quadrado, redondo, logotipo solto e foto, com e sem nome, cantos e estado
  const svg = [`<rect width="64" height="64" rx="14" fill="#5865F2"/><circle cx="32" cy="32" r="12" fill="#fff"/>`, `<circle cx="32" cy="32" r="30" fill="#1DB954"/><path d="M18 26h28M20 34h24" stroke="#000" stroke-width="4"/>`, `<path d="M10 54L32 8l22 46" stroke="#fff" stroke-width="6" fill="none"/>`, `<rect width="64" height="64" fill="#246"/><path d="M0 64L30 20 64 64" fill="#fa0"/>`];
  const appBtn = (i, extra) => Object.assign({ id: 'a' + i, label: 'App ' + i, color: '#3A3A3C', icon: { type: 'image', value: '@svg' + (i % 4) }, action: { type: 'app', path: 'C:\\a.exe', args: '' } }, extra);
  const appsOf = (id, opts, ex) => ({ id, name: id, type: 'apps', opts, buttons: Array.from({ length: opts.cols * opts.rows }, (_, i) => appBtn(i, (ex || {})[i])) });
  const s5 = sanitizeEsp({ theme: 'sunset' });
  s5.pages = [base.pages[0], appsOf('fill54', { cols: 5, rows: 4, fill: true, radius: -1, labels: false }), appsOf('fill42', { cols: 4, rows: 2, fill: true, radius: 0, labels: true }, { 1: { stateFrom: 'media.playing', color2: '#30D158' }, 2: { stateFrom: 'media.playing', icon2: 'pause' }, 3: { style: { fill: 'off', radius: 30 } } }),
    appsOf('round', { cols: 3, rows: 2, fill: true, radius: 40, labels: true })].concat(
    // notas: tamanhos, alinhamento, papel colorido, texto que não cabe, vazia
    [['n1', { size: 'md' }], ['n2', { size: 'xl', align: 'center', color: '#FFD60A' }], ['n3', { size: 'sm', align: 'center' }], ['n4', { size: 'lg', color: '#30343C' }], ['n5', {}]].map(([id, opts]) => ({ id, name: id, type: 'notes', opts })));
  return [Object.assign(base, { pages, saver: s2.saver }), Object.assign(s1, { pages: pagesG, theme: 'neon', transition: 'fade' }), Object.assign(s3, { pages: pagesB, theme: 'light', style: Object.assign({}, base.style, { radius: 0, labels: false }) }), s4, Object.assign(s5, { svg })];
}

function sampleVals(X) {
  const V = X.timeValsOf(new Date(2026, 11, 10, 21, 7, 42));
  const hist = (s) => Array.from({ length: 40 }, (_, i) => Math.round(500 + 400 * Math.sin(i / 3 + s)));
  Object.assign(V, { 'hw.cpu.name': 'Ryzen 5 3400G', 'hw.gpu.name': 'RX 580 2048SP', 'hw.gpu2.name': 'RX Vega 11', 'hw.ram.name': '15,8 de 16 GB', 'hw.ram.clk': '2400 MHz', 'hw.ram.clks': ' · 2400 MHz' });
  for (const m of ['cpu', 'gpu', 'ram', 'vram', 'cpuTemp', 'gpuTemp', 'netDown', 'netUp', 'gpu2', 'gpuTemp2', 'vram2', 'cpuClk', 'gpuClk', 'gpuPower', 'gpuFan', 'ramGb', 'cores']) Object.assign(V, { ['hw.' + m + '.t']: '47%', ['hw.' + m + '.p']: 470, ['hw.' + m + '.n']: '47', ['hw.' + m + '.u']: '%', ['hw.' + m + '.h']: hist(m.length) });
  Object.assign(V, { 'wx.temp.t': '23°', 'wx.kind': 'partly-n', 'wx.desc': 'Parcialmente nublado', 'wx.place': 'São Paulo', 'wx.mm.t': 'Máx 27° · Mín 18°', 'wx.extra.t': 'Sensação 24° · Umid. 70% · Vento 9 km/h' });
  const kinds = ['clear', 'rain', 'storm', 'fog', 'snow'];
  for (let i = 0; i < 5; i++) Object.assign(V, { ['wx.h' + i + '.lbl']: (22 + i) % 24 + 'h', ['wx.h' + i + '.kind']: kinds[i], ['wx.h' + i + '.t']: 20 - i + '°' });
  for (let i = 0; i < 4; i++) Object.assign(V, { ['wx.d' + i + '.lbl']: ['Hoje', 'Sex', 'Sáb', 'Dom'][i], ['wx.d' + i + '.kind']: kinds[i], ['wx.d' + i + '.t']: '27°/18°' });
  Object.assign(V, { 'media.title': 'Uma música com um nome bem comprido para cortar', 'media.artist': 'Artista', 'media.app': 'Spotify', 'media.playing': 1, 'media.prog': 420, 'media.pos.t': '1:42', 'media.dur.t': '4:05', 'media.cover': '' });
  Object.assign(V, { 'dc.status.t': 'Conectado', 'dc.mute': 1, 'dc.deaf': 0, 'dc.channel': 'Geral' });
  // armazenamento: 40 amostras de atividade para o gráfico ter histórico
  const G = 1073741824; const book = new X.ValueBook(); let dk = {};
  for (let i = 1; i <= 40; i++) {
    const w = (k) => Math.max(0, Math.round(50 + 45 * Math.sin(i / 4 + k)));
    dk = book.hw({ t: i, disks: [
      { letter: 'C', label: '', total: 238 * G, free: 41 * G, pct: 83, type: 'local', media: 'SSD', bus: 'SATA', model: 'Micron_1300_MTFDDAK256TDL', active: w(0), read: 1.4e6, write: 350e3 },
      { letter: 'D', label: 'Jogos', total: 931 * G, free: 60 * G, pct: 94, type: 'local', media: 'HDD', bus: 'SATA', model: 'WDC WD10EZEX-22MFCA0', active: 97, read: 120e6, write: 0 },
      { letter: 'E', label: 'SSD Husky I', total: 238 * G, free: 180 * G, pct: 24, type: 'local', media: 'SSD', bus: 'SATA', model: 'HUSKY SSD 256GB', active: w(2), read: 0, write: 18e3 },
      { letter: 'F', label: 'NVMe 512gb', total: 476 * G, free: 300 * G, pct: 37, type: 'local', media: 'SSD', bus: 'NVMe', model: 'NVMe CL1-8D512', active: null, read: null, write: null }] });
  }
  for (const k of Object.keys(dk)) if (k.startsWith('dk.')) V[k] = dk[k];
  for (let i = 0; i < 4; i++) Object.assign(V, { ['mx.' + i + '.on']: 1, ['mx.' + i + '.name']: ['Geral', 'Spotify', 'Discord', 'Chrome'][i], ['mx.' + i + '.p']: 250 * (i + 1) - 50, ['mx.' + i + '.vol.t']: 25 * (i + 1) - 5 + '%', ['mx.' + i + '.mute']: i === 2 ? 1 : 0 });
  Object.assign(V, { 'nt.down.n': '303', 'nt.down.u': 'Mb/s', 'nt.down.on': 0, 'nt.up.n': '87,5', 'nt.up.u': 'Mb/s', 'nt.up.on': 1, 'nt.ping.t': 'Ping  13 ms', 'nt.run': 1, 'nt.prog': 640, 'nt.state': 'Medindo o upload…' });
  Object.assign(V, { 'link.kind': 'USB', 'ss.dx': 17, 'ss.dy': -9, 'ss.hx': 8, 'ss.hy': -4, 'off.msg': 'Sem conexão com o PC', 'off.since': X.offSince(135), alert: '' });
  Object.assign(V, { 'wx.hw.t': 'Umid. 70% · 9 km/h' });
  Object.assign(V, { 'hw.cpuClk.t': '3,70 GHz', 'hw.cpuClk.n': '3,70', 'hw.cpuClk.u': 'GHz', 'hw.gpuPower.t': '112 W', 'hw.gpuPower.n': '112', 'hw.gpuPower.u': 'W', 'hw.ramGb.t': '9,8 de 16 GB', 'hw.ramGb.n': '9,8', 'hw.ramGb.u': 'de 16 GB' });
  Object.assign(V, { 'hw.uptime.t': '3 h 12 min', 'hw.uptime.n': '3:12', 'hw.uptime.u': 'horas', 'hw.uptime.p': 0 });
  for (let i = 0; i < 8; i++) Object.assign(V, { ['hw.core.' + i + '.on']: i < 6 ? 1 : 0, ['hw.core.' + i + '.p']: 120 * i + 100 });
  // Spotify: seção Tocando aberta, com as playlists e os aparelhos ligados por cima (exercita mais itens de uma vez)
  Object.assign(V, { 'sp.v.np': 1, 'sp.title': 'Noite de Estrada com um nome comprido', 'sp.artist': 'Artista Exemplo', 'sp.ctx': 'Para dirigir', 'sp.playing': 1, 'sp.prog': 460, 'sp.pos.t': '1:42', 'sp.dur.t': '3:48',
    'sp.liked': 1, 'sp.shuffle': 1, 'sp.rep': 1, 'sp.np.rep1': 1, 'sp.vol.p': 620, 'sp.vol.t': '62%', 'sp.pl.page': '1/3' });
  for (let i = 0; i < 6; i++) Object.assign(V, { ['sp.pl.' + i + '.on']: i < 5 ? 1 : 0, ['sp.pl.' + i + '.name']: ['Curtidas', 'Para dirigir', 'Foco', 'Treino', 'Descobertas da semana'][i] || '', ['sp.pl.' + i + '.cur']: i === 1 ? 1 : 0 });
  for (let i = 0; i < 3; i++) Object.assign(V, { ['sp.d.' + i + '.on']: i < 2 ? 1 : 0, ['sp.d.' + i + '.name']: ['Este PC', 'Celular'][i] || '', ['sp.d.' + i + '.kind']: 'computador', ['sp.d.' + i + '.cur']: i === 0 ? 1 : 0 });
  // Baterias: com bateria (normal, carregando, baixa) e um aparelho desligado sem leitura
  const bt = [['MCHOSE V9 PRO', 'headset', 1, 100, 'Descarregando', 0, 0], ['8BitDo Ultimate 2C', 'gamepad', 0, -1, 'Desligado', 0, 0], ['Mouse sem fio', 'mouse', 1, 15, 'Descarregando', 1, 0], ['Teclado', 'keyboard', 1, 60, 'Carregando', 0, 1]];
  bt.forEach(([name, k, conn, pct, st, low, chg], i) => Object.assign(V, { ['bt.' + i + '.on']: 1, ['bt.' + i + '.name']: name, ['bt.' + i + '.k']: k, ['bt.' + i + '.conn']: conn, ['bt.' + i + '.has']: pct >= 0 ? 1 : 0,
    ['bt.' + i + '.pct']: pct >= 0 ? pct + '%' : '', ['bt.' + i + '.p']: Math.max(0, pct) * 10, ['bt.' + i + '.low']: low, ['bt.' + i + '.chg']: chg, ['bt.' + i + '.st']: st }));
  V['bt.msg'] = '';
  const note = (id, h, t) => Object.assign(V, { ['note.' + id + '.h']: h, ['note.' + id + '.t']: t, ['note.' + id + '.on']: h || t ? 1 : 0 });
  note('n1', 'Compras', 'Café\nPão de queijo\n\nLigar para o João às 15:00 e confirmar a reunião de quinta-feira'); note('n2', '', 'Não esquecer: água!');
  note('n3', 'Texto longo', 'Lorem ipsum dolor sit amet consectetur '.repeat(15)); note('n4', '', 'Linha de lista\n'.repeat(20)); note('n5', '', '');
  V['cur.n1'] = 1; V['cur.t1'] = 1;   // página de onde o menu foi aberto
  return V;
}

async function makeFixtures() {
  const win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(path.join(__dirname, 'esp-fw-test.html'));
  const sets = sampleEsp(); const out = [];
  for (let s = 0; s < sets.length; s++) {
    const json = await win.webContents.executeJavaScript(`(async () => {
      const X = XESP; const esp = ${JSON.stringify(sets[s])}; for (const p of esp.pages) for (const b of p.buttons || []) if (b && /^@svg/.test(b.icon.value)) b.icon.value = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 64 64">' + esp.svg[b.icon.value.slice(4)] + '</svg>'); const L = X.build(esp);
      const fonts = await X.assetgen.fonts(); const icons = []; for (const r of L.icons) icons.push(await X.assetgen.rasterIcon(r));
      const pack = X.buildPack(fonts, icons); const P = X.parsePack(pack);
      const vals = (${sampleVals.toString()})(X);
      const pages = L.pages.map((p, i) => ({ i, id: p.id, items: p.items, hits: p.hits }));
      pages.push({ i: 100, id: '__saver', items: L.saver.items, hits: [] }, { i: 101, id: '__offline', items: L.offline.items, hits: L.offline.hits });
      const assets = { fonts: P.fonts, icons: P.icons, images: new Map() };
      const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
      const frames = pages.map((p) => { const F = new X.Frame(320, 240); X.drawList(F, p.items, vals, assets); return b64(new Uint8Array(F.px.buffer)); });
      return JSON.stringify({ pack: b64(pack), pages, vals, frames, saverCol: L.saver.col, box: X.moveBox(L.saver.items, vals, assets) });
    })()`);
    const o = JSON.parse(json); const dir = path.join(OUT, 'set' + s); fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
    fs.writeFileSync(path.join(dir, 'pack.bin'), Buffer.from(o.pack, 'base64'));
    fs.writeFileSync(path.join(dir, 'pages.json'), JSON.stringify(o.pages));
    fs.writeFileSync(path.join(dir, 'vals.json'), JSON.stringify(o.vals));
    fs.writeFileSync(path.join(dir, 'saver.json'), JSON.stringify({ col: o.saverCol, box: o.box }));
    o.frames.forEach((f, i) => fs.writeFileSync(path.join(dir, 'j_' + i + '.565'), Buffer.from(f, 'base64')));
    out.push({ dir, n: o.pages.length, theme: sets[s].theme });
  }
  win.destroy();
  return out;
}

function download(url, dest, hops = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'cranko-deck-test' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) { res.resume(); return resolve(download(res.headers.location, dest, hops + 1)); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const f = fs.createWriteStream(dest); res.pipe(f); f.on('finish', () => f.close(resolve)); f.on('error', reject);
    }).on('error', reject);
  });
}

// roda um programa sem travar o Electron (compilações e comparações vão em paralelo)
function run(cmd, args) {
  return new Promise((resolve) => execFile(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 24 }, (e, stdout, stderr) => resolve({ status: e ? (typeof e.code === 'number' ? e.code : 1) : 0, stdout, stderr })));
}

function findCompiler() {
  const has = (cmd) => spawnSync(cmd, ['--version'], { stdio: 'ignore', shell: false }).status === 0;
  if (has('g++')) return { kind: 'gcc', cmd: 'g++' };
  if (process.platform === 'win32') {
    const vswhere = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
    if (fs.existsSync(vswhere)) {
      const inst = execFileSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).trim();
      const vcvars = inst && path.join(inst, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
      if (vcvars && fs.existsSync(vcvars)) return { kind: 'msvc', vcvars };
    }
  }
  return null;
}

async function build(cc, inc, main, exe) {
  const core = ['raster', 'model', 'assets', 'timevals', 'device'].map((n) => path.join(ROOT, 'firmware', 'src', 'core', n + '.cpp'));
  const srcs = [path.join(ROOT, 'firmware', 'test', 'native', main)].concat(core);
  const incs = [path.join(ROOT, 'firmware', 'include'), inc];
  if (cc.kind === 'gcc') {
    const r = await run('g++', ['-std=c++17', '-O2', '-o', exe].concat(incs.map((i) => '-I' + i), srcs));
    if (r.status !== 0) throw new Error(r.stderr || r.stdout);
    return;
  }
  const obj = path.join(OUT, 'obj-' + path.basename(exe, '.exe')); fs.mkdirSync(obj, { recursive: true });   // cada um com os seus .obj
  const bat = path.join(OUT, 'build-' + path.basename(exe, '.exe') + '.bat');
  fs.writeFileSync(bat, ['@echo off', 'call "' + cc.vcvars + '" >nul', 'cd /d "' + obj + '"',
    'cl /nologo /std:c++17 /O2 /EHsc /utf-8 /W3 /wd4996 /wd4244 /wd4267 ' + incs.map((i) => '/I"' + i + '"').join(' ') + ' ' + srcs.map((s) => '"' + s + '"').join(' ') + ' /Fe:"' + exe + '"'].join('\r\n'));
  const r = await run('cmd.exe', ['/c', bat]);
  if (r.status !== 0) throw new Error(r.stdout + r.stderr);
}

function compare(dir, n) {
  const bad = [];
  for (let i = 0; i < n; i++) {
    const j = fs.readFileSync(path.join(dir, 'j_' + i + '.565')); const c = fs.readFileSync(path.join(dir, 'c_' + i + '.565'));
    let diff = 0; let first = -1; for (let k = 0; k < j.length; k += 2) if (j.readUInt16LE(k) !== c.readUInt16LE(k)) { diff++; if (first < 0) first = k / 2; }
    if (diff) bad.push('página ' + i + ': ' + diff + ' px diferentes (primeiro em x=' + (first % 320) + ', y=' + Math.floor(first / 320) + ')');
  }
  return bad;
}

app.on('window-all-closed', () => { /* a janela de gerar as páginas fecha antes do fim: não encerrar o teste junto */ });
app.whenReady().then(async () => {
  let fail = 0;
  try {
    fs.mkdirSync(OUT, { recursive: true });
    const cc = findCompiler();
    if (!cc) { console.log('Sem compilador C++ (g++ ou Visual Studio com C++). Instale um deles para rodar este teste.'); app.exit(2); return; }
    const inc = path.join(OUT, 'inc'); fs.mkdirSync(inc, { recursive: true });
    if (!fs.existsSync(path.join(inc, 'ArduinoJson.h'))) { console.log('baixando ArduinoJson (só na primeira vez)…'); await download(AJ_URL, path.join(inc, 'ArduinoJson.h')); }
    console.log('gerando páginas de teste…');
    const sets = await makeFixtures();
    console.log('compilando firmware/src/core (' + cc.kind + ')…');
    const rexe = path.join(OUT, 'raster_test.exe'); const dexe = path.join(OUT, 'device_test.exe');
    await Promise.all([build(cc, inc, 'raster_test.cpp', rexe), build(cc, inc, 'device_test.cpp', dexe)]);
    const ran = await Promise.all(sets.map((s) => run(rexe, [s.dir])));
    for (const s of sets) {
      const rr = ran[sets.indexOf(s)]; const bad = rr.status ? ['raster_test saiu com ' + rr.status + ' ' + rr.stderr] : compare(s.dir, s.n);
      console.log((bad.length ? 'FALHOU' : 'ok    ') + ' pixels iguais ao simulador · tema ' + s.theme + ' · ' + s.n + ' telas');
      bad.forEach((b) => console.log('         ' + b)); if (bad.length) fail++;
    }
    const r = await run(dexe, [sets[0].dir]);
    process.stdout.write(r.stdout.split('\n').map((l) => (l ? '  ' + l : l)).join('\n'));
    if (r.status !== 0) fail++;
  } catch (e) { console.error('erro:', e.message); fail++; }
  console.log(fail ? '\nFALHOU' : '\nfirmware: tudo certo');
  app.exit(fail ? 1 : 0);
});
