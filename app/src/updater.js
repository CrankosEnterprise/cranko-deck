'use strict';
// Atualizações a partir do último commit da main no GitHub, sem token: usa o Git do PC e o login que ele já
// guarda (Git Credential Manager). Mantém uma cópia própria do repositório em %APPDATA%\Cranko Deck\updates\repo.git
// (nunca mexe na pasta de trabalho), avisa quando há commits novos e só aplica quando o usuário clica.
// Aplicar = extrair app/, shared/, phone/, assets/ e package.json daquele commit para updates\versions\<commit>
// e reiniciar; app/boot.js escolhe a versão na abertura e volta sozinho para a anterior se a nova não abrir.
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const EventEmitter = require('events');

const REPO = 'https://github.com/CrankosEnterprise/cranko-deck.git';
const BRANCH = 'main';
const REF = 'refs/remotes/origin/' + BRANCH;
const PATHS = ['app', 'shared', 'phone', 'assets', 'package.json'];
const CHECK_MS = 30 * 60 * 1000;    // confere a cada 30 min
const FIRST_MS = 45 * 1000;         // e 45 s depois de abrir
const CONFIRM_MS = 20 * 1000;       // a versão nova "abriu bem" depois de 20 s funcionando
const GIT_CANDIDATES = ['git', 'C:\\Program Files\\Git\\cmd\\git.exe', path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'cmd', 'git.exe')];

const AUTH_RX = /authentication failed|could not read username|repository not found|terminal prompts disabled|access denied|403|401|logon failed/i;
const NET_RX = /could not resolve host|failed to connect|timed out|unable to access|connection was reset|network/i;

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } }
const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

class Updater extends EventEmitter {
  // o: { boot (global.__crankoBoot), userData, packaged, log }
  constructor(o) {
    super();
    this.boot = o.boot || {}; this.packaged = !!o.packaged; this.log = o.log || (() => {});
    this.dir = path.join(o.userData, 'updates'); this.repo = path.join(this.dir, 'repo.git'); this.stateFile = path.join(this.dir, 'state.json');
    this.git = null; this.busy = ''; this.timer = null; this.first = null;
    this.s = { status: this.packaged ? 'idle' : 'dev', error: '', checkedAt: 0, remote: '', commits: [], total: 0, reinstall: [], notes: [], currentSubject: '', currentDate: '' };
    this.notified = '';
  }

  // ---- estado guardado (o mesmo arquivo que app/boot.js lê) ----
  state() { return readJson(this.stateFile) || {}; }
  saveState(st) { fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(this.stateFile + '.tmp', JSON.stringify(st, null, 1)); fs.renameSync(this.stateFile + '.tmp', this.stateFile); }
  currentSha() { return this.boot.sha || (this.boot.base && this.boot.base.sha) || ''; }

  snapshot() {
    const st = this.state(); const cur = this.currentSha();
    return Object.assign({}, this.s, {
      enabled: this.packaged, busy: this.busy,
      current: { sha: cur, short: cur.slice(0, 7), fromUpdate: !!this.boot.sha, dirty: !this.boot.sha && !!(this.boot.base && this.boot.base.dirty), date: this.s.currentDate || (this.boot.sha ? '' : (this.boot.base && this.boot.base.date) || '') },
      canRollback: !!this.boot.sha, rolledBack: st.rolledBack ? st.rolledBack.slice(0, 7) : ''
    });
  }
  set(p) { Object.assign(this.s, p); this.emit('change', this.snapshot()); }

  start() {
    if (!this.packaged) return;
    this.first = setTimeout(() => this.check(false).catch(() => { /* */ }), FIRST_MS);
    this.timer = setInterval(() => this.check(false).catch(() => { /* */ }), CHECK_MS);
    if (this.first.unref) this.first.unref(); if (this.timer.unref) this.timer.unref();
    // a versão em teste abriu e está funcionando: confirma (senão o boot volta para a anterior)
    if (this.boot.sha) { const t = setTimeout(() => this.confirm(), CONFIRM_MS); if (t.unref) t.unref(); }
  }
  stop() { clearTimeout(this.first); clearInterval(this.timer); }

  confirm() {
    try {
      const st = this.state();
      if (st.pending && st.pending.sha === this.boot.sha) { st.pending = null; this.saveState(st); }
      this.cleanup(st);
    } catch (_) { /* */ }
  }
  dismissRollback() { try { const st = this.state(); if (st.rolledBack) { st.rolledBack = ''; this.saveState(st); } } catch (_) { /* */ } this.emit('change', this.snapshot()); }
  cleanup(st) {
    const keep = new Set([st.current, st.previous].filter(Boolean)); const vd = path.join(this.dir, 'versions');
    let names = []; try { names = fs.readdirSync(vd); } catch (_) { return; }
    for (const n of names) if (!keep.has(n)) { try { fs.rmSync(path.join(vd, n), { recursive: true, force: true }); } catch (_) { /* em uso */ } }
  }

  // ---- git ----
  run(args, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const env = Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', LC_ALL: 'C' }, opts.env || {});
      if (!opts.interactive) env.GCM_INTERACTIVE = 'never';   // em segundo plano nunca abre janela de login
      let out = ''; let err = ''; let done = false;
      let p; try { p = spawn(opts.bin || this.git, args, { env, windowsHide: true }); } catch (e) { return resolve({ code: -1, out: '', err: String(e.message) }); }
      const t = setTimeout(() => { if (!done) { try { p.kill(); } catch (_) { /* */ } } }, opts.timeout || 120000);
      p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
      p.on('error', (e) => { done = true; clearTimeout(t); resolve({ code: -1, out, err: String(e.message) }); });
      p.on('close', (code) => { done = true; clearTimeout(t); resolve({ code, out, err }); });
    });
  }
  async findGit() {
    if (this.git) return this.git;
    for (const c of GIT_CANDIDATES) {
      if (c !== 'git' && !fs.existsSync(c)) continue;
      const r = await this.run(['--version'], { bin: c, timeout: 10000 });
      if (r.code === 0) { this.git = c; return c; }
    }
    return null;
  }
  g(args, opts) { return this.run(['--git-dir=' + this.repo].concat(args), opts); }
  async ensureRepo() {
    if (fs.existsSync(path.join(this.repo, 'HEAD'))) return true;
    fs.mkdirSync(this.dir, { recursive: true });
    const r = await this.run(['init', '--bare', '-q', this.repo]);
    return r.code === 0;
  }
  async fetch(interactive) {
    return this.g(['fetch', '-q', '--no-tags', REPO, '+refs/heads/' + BRANCH + ':' + REF], { interactive, timeout: interactive ? 300000 : 120000 });
  }
  async has(sha) { return !!sha && (await this.g(['cat-file', '-e', sha + '^{commit}'])).code === 0; }

  // ---- verificar ----
  async check(interactive) {
    if (!this.packaged || this.busy) return this.snapshot();
    this.busy = 'check'; this.set({ status: this.s.status === 'available' ? 'available' : 'checking', error: '' });
    try {
      if (!(await this.findGit())) return this.set({ status: 'nogit', error: 'Git não encontrado neste PC' }), this.snapshot();
      if (!(await this.ensureRepo())) return this.set({ status: 'error', error: 'Não consegui criar a cópia do repositório' }), this.snapshot();
      const f = await this.fetch(interactive);
      if (f.code !== 0) {
        const msg = (f.err || '').trim(); this.log('update: fetch falhou: ' + msg);
        if (AUTH_RX.test(msg)) return this.set({ status: 'auth', error: 'O Git deste PC não está com acesso ao repositório' }), this.snapshot();
        return this.set({ status: 'error', error: NET_RX.test(msg) ? 'Sem conexão com o GitHub' : 'Falha ao consultar o GitHub' }), this.snapshot();
      }
      const remote = (await this.g(['rev-parse', REF])).out.trim();
      const cur = this.currentSha(); const known = await this.has(cur);
      const info = known ? (await this.g(['log', '-1', '--format=%s%x00%cI', cur])).out.trim().split('\0') : [];
      const base = { checkedAt: Date.now(), remote, currentSubject: info[0] || '', currentDate: info[1] || '' };
      if (!remote) return this.set(Object.assign(base, { status: 'error', error: 'Não achei a branch ' + BRANCH })), this.snapshot();
      // em dia: mesmo commit, ou esta versão já está à frente (commits locais ainda não enviados)
      if (remote === cur || (known && (await this.g(['merge-base', '--is-ancestor', remote, cur])).code === 0)) {
        return this.set(Object.assign(base, { status: 'uptodate', commits: [], total: 0, reinstall: [], notes: [] })), this.snapshot();
      }
      const bad = (this.state().bad || []).includes(remote);
      const range = known ? [cur + '..' + remote] : ['-15', remote];
      const log = (await this.g(['log', '--no-merges', '--format=%H%x00%s%x00%cI%x00%an'].concat(range))).out.trim();
      const commits = log ? log.split('\n').map((l) => { const [sha, subject, date, author] = l.split('\0'); return { sha: sha.slice(0, 7), subject, date, author }; }) : [];
      const total = known ? Number((await this.g(['rev-list', '--count', '--no-merges', cur + '..' + remote])).out.trim()) || commits.length : 0;
      const { reinstall, notes } = await this.compat(remote, known ? cur : '');
      const remoteVersion = await this.versionOf(remote).catch(() => '');
      this.set(Object.assign(base, { status: bad ? 'bad' : 'available', remoteVersion, commits: commits.slice(0, 30), total, reinstall, notes, error: '' }));
      if (!bad && this.notified !== remote) { this.notified = remote; this.emit('available', this.snapshot()); }
      return this.snapshot();
    } catch (e) {
      this.set({ status: 'error', error: String(e && e.message || e) }); return this.snapshot();
    } finally { this.busy = ''; this.emit('change', this.snapshot()); }
  }

  // 1.0.<nº de commits até sha>, igual ao que tools/build-info.js grava no instalador
  async versionOf(sha) {
    const n = Number((await this.g(['rev-list', '--count', sha])).out.trim()) || 0;
    let mm = '1.0'; try { mm = String(JSON.parse((await this.g(['show', sha + ':package.json'])).out).version).split('.').slice(0, 2).join('.'); } catch (_) { /* */ }
    return n ? mm + '.' + n : '';
  }

  // o que a atualização de código não cobre: dependências e Electron vêm do instalador
  async compat(remote, cur) {
    const reinstall = []; const notes = [];
    const pick = (p) => p && { dependencies: p.dependencies || {}, electron: (p.devDependencies || {}).electron || '', build: p.build || null, main: p.main || '' };
    const show = async (rev) => { try { return pick(JSON.parse((await this.g(['show', rev + ':package.json'])).out)); } catch (_) { return null; } };
    // o package.json dentro do instalador vem sem devDependencies e build (o electron-builder tira),
    // então a base é o que o build-info gravou ou, em instaladores antigos, o package.json do commit dele
    const base = this.boot.base || {};
    const basePkg = base.pkg || (base.sha && await show(base.sha)) || null;
    const pkg = await show(remote);
    if (pkg && basePkg) {
      if (!same(pkg.dependencies, basePkg.dependencies)) reinstall.push('mudou uma dependência (' + Object.keys(Object.assign({}, pkg.dependencies, basePkg.dependencies)).filter((k) => pkg.dependencies[k] !== basePkg.dependencies[k]).join(', ') + ')');
      if (pkg.electron !== basePkg.electron) reinstall.push('mudou a versão do Electron');
      if (!same(pkg.build, basePkg.build)) reinstall.push('mudou a configuração do instalador');
      if (pkg.main && pkg.main !== basePkg.main) reinstall.push('mudou o arquivo de início do app');
    }
    if (cur) {
      const files = (await this.g(['diff', '--name-only', cur, remote])).out.split('\n').filter(Boolean);
      if (files.some((f) => f === 'app/boot.js')) reinstall.push('mudou o início do app (app/boot.js)');
      // o firmware compilado vem junto (assets/firmware); gravar na placa é um clique depois de atualizar
      if (files.some((f) => f.startsWith('assets/firmware/'))) {
        let v = ''; try { v = ' v' + JSON.parse((await this.g(['show', remote + ':assets/firmware/manifest.json'])).out).version; } catch (_) { /* */ }
        notes.push('Traz o firmware' + v + ' da placa ESP32: depois de atualizar, clique em "Gravar na placa" aqui mesmo.');
      } else if (files.some((f) => /^firmware\/(src|include|partitions|platformio|strip)/.test(f))) notes.push('O código do firmware da placa mudou, mas a versão compilada ainda não foi publicada. O app atualizado continua funcionando com a placa atual.');
      if (files.some((f) => f.startsWith('android-cam/'))) notes.push('O app da câmera Android mudou: ele só é atualizado ao reinstalar.');
    }
    return { reinstall, notes };
  }

  // ---- aplicar ----
  async apply() {
    if (!this.packaged) return { ok: false, error: 'Atualizações só no app instalado' };
    if (this.busy) return { ok: false, error: 'Aguarde: já estou cuidando disso' };
    const sha = this.s.remote;
    if (!sha || this.s.status !== 'available') return { ok: false, error: 'Nenhuma atualização disponível' };
    if (this.s.reinstall.length) return { ok: false, error: 'Esta atualização precisa de reinstalação: ' + this.s.reinstall.join('; ') };
    this.busy = 'apply'; this.set({ status: 'applying' });
    const vd = path.join(this.dir, 'versions'); const dest = path.join(vd, sha); const tmp = dest + '.tmp'; const idx = path.join(this.dir, 'index.tmp');
    try {
      fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
      const r = await this.g(['--work-tree=' + tmp, '-c', 'core.autocrlf=false', 'checkout', '-f', sha, '--'].concat(PATHS), { env: { GIT_INDEX_FILE: idx } });
      try { fs.rmSync(idx, { force: true }); } catch (_) { /* */ }
      if (r.code !== 0 || !fs.existsSync(path.join(tmp, 'app', 'main.js'))) throw new Error('Não consegui extrair os arquivos: ' + (r.err || '').trim().slice(0, 200));
      const date = (await this.g(['log', '-1', '--format=%cI', sha])).out.trim();
      const version = await this.versionOf(sha).catch(() => '');
      fs.writeFileSync(path.join(tmp, 'app', 'build-info.json'), JSON.stringify({ sha, date, dirty: false, version, from: 'update' }));
      fs.writeFileSync(path.join(tmp, '.complete'), sha);
      fs.rmSync(dest, { recursive: true, force: true }); fs.renameSync(tmp, dest);
      const st = this.state();
      st.previous = this.boot.sha || ''; st.current = sha; st.pending = { sha, boots: 0 };
      st.baseSha = (this.boot.base && this.boot.base.sha) || ''; st.rolledBack = '';
      st.bad = (st.bad || []).filter((x) => x !== sha);
      this.saveState(st);
      this.set({ status: 'restart' });
      return { ok: true };
    } catch (e) {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* */ }
      this.set({ status: 'available', error: String(e && e.message || e) });
      return { ok: false, error: String(e && e.message || e) };
    } finally { this.busy = ''; }
  }

  // volta para a versão anterior (ou para a do instalador) e não oferece de novo esta mesma
  rollback() {
    if (!this.boot.sha) return { ok: false, error: 'Já está na versão do instalador' };
    const st = this.state();
    st.bad = (st.bad || []).concat(this.boot.sha).slice(-20);
    st.current = st.previous || ''; st.previous = ''; st.pending = null; st.rolledBack = '';
    this.saveState(st);
    return { ok: true };
  }
}

module.exports = { Updater, REPO, BRANCH, GIT_CANDIDATES };
