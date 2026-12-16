'use strict';
// Grava app/build-info.json com o commit do código que vai para o instalador (npm run build*).
// O atualizador (Ajustes › Atualizações) compara esse commit com o último da main no GitHub.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const git = (...a) => { try { return execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (_) { return ''; } };
const sha = git('rev-parse', 'HEAD');
const date = git('log', '-1', '--format=%cI');
// só conta o que vai para o app; mudanças fora disso não importam
const dirty = !!git('status', '--porcelain', '--', 'app', 'shared', 'phone', 'assets', 'package.json').split('\n').filter((l) => l && !/app\/build-info\.json$/.test(l)).length;
// O electron-builder tira scripts, devDependencies e build do package.json que vai no app,
// então guardamos aqui o que o atualizador precisa comparar para saber se é preciso reinstalar.
const pj = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
// versão do app = 1.0.<nº de commits até este>: muda a cada commit (o atualizador calcula igual para as versões que baixa)
const count = Number(git('rev-list', '--count', 'HEAD')) || 0;
const version = count ? pj.version.split('.').slice(0, 2).join('.') + '.' + count : pj.version;
const pkg = { dependencies: pj.dependencies || {}, electron: (pj.devDependencies || {}).electron || '', build: pj.build || null, main: pj.main || '' };
fs.writeFileSync(path.join(root, 'app', 'build-info.json'), JSON.stringify({ sha, date, dirty, version, build: count, from: 'installer', pkg }) + '\n');
console.log('build-info: v' + version + ' · ' + (sha ? sha.slice(0, 7) : 'sem git') + (dirty ? ' (com alterações não commitadas)' : ''));
