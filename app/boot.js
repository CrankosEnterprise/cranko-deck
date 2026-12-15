'use strict';
// Cranko Deck - início. Decide qual código roda: o que veio no instalador ou uma versão baixada pelo
// atualizador (Ajustes › Atualizações), guardada em %APPDATA%\Cranko Deck\updates\versions\<commit>.
// Mantém-se pequeno e sem dependências: se algo aqui quebrar, o app não abre.
//
// Segurança: uma versão nova começa "em teste" (pending). Se ela não confirmar que abriu bem
// (updater.confirm()), na próxima abertura o app volta sozinho para a anterior e marca essa como ruim.
const path = require('path');
const fs = require('fs');
const { app } = require('electron');

const BASE = path.join(__dirname, '..');   // raiz do código do instalador (dentro do app.asar)

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } }

function boot() {
  const info = { baseRoot: BASE, base: readJson(path.join(BASE, 'app', 'build-info.json')) || {}, root: BASE, sha: '', rolledBack: '', updatesDir: '' };
  global.__crankoBoot = info;
  if (!app.isPackaged) return require('./main.js');   // em desenvolvimento roda sempre o código da pasta

  const dir = path.join(app.getPath('userData'), 'updates'); info.updatesDir = dir;
  const file = path.join(dir, 'state.json');
  const st = readJson(file) || {};
  const save = () => { try { fs.writeFileSync(file + '.tmp', JSON.stringify(st, null, 1)); fs.renameSync(file + '.tmp', file); } catch (_) { /* */ } };
  const vdir = (sha) => path.join(dir, 'versions', sha);
  const usable = (sha) => !!sha && fs.existsSync(path.join(vdir(sha), '.complete')) && fs.existsSync(path.join(vdir(sha), 'app', 'main.js'));

  // o instalador foi trocado depois da última atualização: as versões baixadas eram para o instalador antigo
  if (st.current && st.baseSha !== (info.base.sha || '')) { st.current = ''; st.previous = ''; st.pending = null; save(); }

  // versão em teste que não confirmou na abertura anterior: volta para a anterior
  if (st.current && st.pending && st.pending.sha === st.current && st.pending.boots >= 1) {
    st.bad = (st.bad || []).concat(st.current).slice(-20); st.rolledBack = st.current;
    st.current = st.previous || ''; st.previous = ''; st.pending = null; save();
  } else if (st.current && st.pending && st.pending.sha === st.current) { st.pending.boots = (st.pending.boots || 0) + 1; save(); }
  info.rolledBack = st.rolledBack || '';

  if (!usable(st.current)) return require('./main.js');
  const root = vdir(st.current);
  Object.assign(info, { root, sha: st.current });
  // as dependências (serialport) continuam no app.asar do instalador
  process.env.NODE_PATH = [path.join(BASE, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
  require('module').Module._initPaths();
  try { require(path.join(root, 'app', 'main.js')); } catch (e) {
    // falhou já ao carregar: marca como ruim e reabre com a anterior
    st.bad = (st.bad || []).concat(st.current).slice(-20); st.rolledBack = st.current;
    st.current = st.previous || ''; st.previous = ''; st.pending = null; save();
    app.relaunch(); app.exit(0);
  }
}

boot();
