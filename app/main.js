'use strict';
// Cranko Deck - processo principal
const path = require('path');
const fs = require('fs');
const os = require('os');
const { app, BrowserWindow, BaseWindow, Tray, Menu, ipcMain, dialog, shell, nativeImage, clipboard, net, safeStorage, powerMonitor, session, desktopCapturer, Notification, screen } = require('electron');
const pkg = require('../package.json');
const ROOT = path.join(__dirname, '..');   // raiz do projeto (assets/, vendor/, firmware-dist/)
const { Store } = require('./src/store');
const { DeckServer } = require('./src/deck-server');
const { Adb, downloadPlatformTools } = require('./src/adb');
const { Actions, SYSTEM_LABELS } = require('./src/actions');
const { Orchestrator } = require('./src/orchestrator');
const { extractIconPng } = require('./src/icon-extract');
const { WeatherService } = require('./src/weather');
const { QuotesService } = require('./src/quotes');
const { SocialService } = require('./src/social');
const { HwMonitor } = require('./src/hwmon');
const { Secrets } = require('./src/secrets');
const { MediaService } = require('./src/media');
const { Spotify } = require('./src/spotify');
const { Lyrics } = require('./src/lyrics');
const { Discord } = require('./src/discord');
const { AudioCapture } = require('./src/audio');
const { PcMute } = require('./src/pcmute');
const { WebcamService } = require('./src/webcam');
const { EspService } = require('./src/esp/service');
const nativeHelper = require('./src/native-helper');
const { wireEspIpc } = require('./src/esp/ipc');
const { Updater } = require('./src/updater');

const ALLOWED_HOSTS = new Set(['developer.android.com', 'support.google.com', 'git-scm.com']);

// versão mostrada no app: 1.0.<nº de commits>, um número novo a cada commit. Vem do build-info.json que o instalador
// (tools/build-info.js) ou o atualizador gravam ao lado deste arquivo; rodando da pasta do código, conta pelo git.
const APP_VERSION = (() => {
  let bi = {}; try { bi = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8')) || {}; } catch (_) { /* */ }
  if (bi.version && app.isPackaged) return bi.version;
  const count = (args, opts) => {
    for (const g of require('./src/updater').GIT_CANDIDATES) {
      try { const n = Number(require('child_process').execFileSync(g, args, Object.assign({ encoding: 'utf8', windowsHide: true, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }, opts)).trim()); if (n > 0) return n; } catch (_) { /* próximo */ }
    }
    return 0;
  };
  // da pasta do código: conta pelo git do projeto. Versão baixada por um atualizador antigo (que não gravava o número):
  // conta pela cópia do repositório que o atualizador mantém em <dados>\updates\repo.git
  let n = 0;
  if (!app.isPackaged) n = count(['rev-list', '--count', 'HEAD'], { cwd: ROOT });
  else if (bi.sha) { try { n = count(['--git-dir=' + path.join(app.getPath('userData'), 'updates', 'repo.git'), 'rev-list', '--count', bi.sha]); } catch (_) { /* */ } }
  return n > 0 ? pkg.version.split('.').slice(0, 2).join('.') + '.' + n : pkg.version;
})();

if (!app.requestSingleInstanceLock()) {
  // já existe um Cranko Deck aberto (por exemplo o instalado, iniciado com o Windows): avisa em vez de sair em silêncio,
  // senão parece que a versão nova abriu e o painel continua sendo o da versão antiga
  app.whenReady().then(() => dialog.showMessageBoxSync({ type: 'info', title: 'Cranko Deck', message: 'O Cranko Deck já está aberto.', detail: 'Ele está na bandeja do Windows (perto do relógio). Para usar esta versão (' + APP_VERSION + '), clique com o botão direito no ícone dele, escolha "Sair" e abra de novo.', buttons: ['OK'] })).catch(() => { /* */ }).then(() => app.quit());
} else { boot(); }

function boot() {
  app.setAppUserModelId('com.crankodeck.app');
  // a interface é simples e é desenhada pelo processador: o processo de GPU do Chromium sozinho ocupava ~60 MB de RAM
  // (CRANKO_GPU=1 liga a aceleração de novo, para comparar)
  if (process.env.CRANKO_GPU !== '1') app.disableHardwareAcceleration();
  let win = null; let winReleaseT = null; let shutdownWin = null; let miniWin = null; let miniSaveT = null; let hubRev = 1; let tray = null; let quitting = false; let cleaned = false;
  const actionLog = []; const pushLog = (e) => { actionLog.unshift(e); if (actionLog.length > 60) actionLog.pop(); };
  const pins = { has: () => secrets.has('app', 'pin'), check: (p) => { const v = secrets.get('app', 'pin'); const [salt, hash] = v.split(':'); if (!salt || !hash) return false; const h = require('crypto').scryptSync(String(p), salt, 32).toString('hex'); return require('crypto').timingSafeEqual(Buffer.from(h), Buffer.from(hash)); }, set: (p) => { if (!p) return secrets.set('app', 'pin', ''); const salt = require('crypto').randomBytes(8).toString('hex'); return secrets.set('app', 'pin', salt + ':' + require('crypto').scryptSync(String(p), salt, 32).toString('hex')); } };
  let store; let deck; let adb; let actions; let orch; let weather; let social; let hw; let secrets; let quotes; let media; let spotify; let discord; let audio; let pcmute; let webcam; let espSvc; let updater;
  const userData = () => app.getPath('userData');
  const asset = (n) => path.join(ROOT, 'assets', n);

  const hiddenStart = () => process.argv.includes('--hidden') || (() => { try { return app.getLoginItemSettings().wasOpenedAtLogin; } catch (_) { return false; } })();

  function publicConfig() {
    const c = store.get(); const s = c.settings;
    return {
      settings: { cols: s.cols, rows: s.rows, orientation: s.orientation, iconStyle: s.iconStyle, iconShape: s.iconShape, showLabels: s.showLabels, labelSize: s.labelSize, background: s.background, haptics: s.haptics, accent: s.accent, adaptive: s.adaptive, units: s.units, autoRotate: s.autoRotate, rotateSec: s.rotateSec, rotateFx: s.rotateFx, rotatePauseSec: s.rotatePauseSec, rotateIdleSec: s.rotateIdleSec, nightOn: s.nightOn, nightFrom: s.nightFrom, nightTo: s.nightTo, nightDim: s.nightDim, speakerOn: s.speakerOn, speakerVolume: s.speakerVolume, speakerSwipeAll: s.speakerSwipeAll, speakerLatency: s.speakerLatency, autoManagePhone: s.autoManagePhone !== false, webcamOn: s.webcamOn, webcamNativeUsb: !!(webcam && webcam.findApkPath() && adb && adb.state.status === 'connected'), webcamFacing: s.webcamFacing, webcamDeviceId: s.webcamDeviceId, webcamRes: s.webcamRes, webcamFps: s.webcamFps, webcamQuality: s.webcamQuality, webcamMirror: s.webcamMirror, webcamRotate: s.webcamRotate, webcamFlipH: s.webcamFlipH, webcamFlipV: s.webcamFlipV, webcamZoom: s.webcamZoom, webcamCropW: s.webcamCropW, webcamCropH: s.webcamCropH, webcamPanX: s.webcamPanX, webcamPanY: s.webcamPanY },
      pages: c.pages.map((pg) => (pg.type !== 'buttons' ? pg : Object.assign({}, pg, { buttons: pg.buttons.map((b) => (b ? Object.assign({}, b, { action: b.action.type === 'page' ? { type: 'page', page: b.action.page } : { type: b.action.type === 'none' ? 'none' : 'run' }, action2: undefined, long: !!(b.action2 && b.action2.type !== 'none') }) : b)) }))),
      social: c.social.accounts.map((a) => ({ id: a.id, platform: a.platform, label: a.label, color: a.color, icon: a.icon, goal: a.goal }))
    };
  }
  // um toque num botão (celular, placa ESP32 ou simulador): confere o PIN e executa a ação
  async function runPress(pages, pageId, index, opts) {
    opts = opts || {};
    const page = pages.find((p) => p.id === pageId);
    const b = page && page.buttons && page.buttons[index];
    if (!b) return { ok: false, error: 'Botão não encontrado' };
    if (b.protect) {
      if (!pins.has()) return { ok: false, error: 'Defina o PIN em Ajustes › Segurança' };
      if (!opts.pin) return { ok: false, needPin: true, error: 'PIN necessário' };
      if (!pins.check(opts.pin)) return { ok: false, needPin: true, wrong: true, error: 'PIN incorreto' };
    }
    const act = opts.long && b.action2 && b.action2.type !== 'none' ? b.action2 : b.action;
    const r = await actions.run(act);
    pushLog({ t: Date.now(), page: (opts.from ? opts.from + ' · ' : '') + page.name, label: b.label || '(sem nome)', long: !!opts.long, ok: !!r.ok, error: r.ok ? '' : r.error });
    return r;
  }
  function getData() { return { now: Date.now(), weather: weather.get(), social: social.snapshot(), hw: hw.latest, quotes: quotes.get(), media: media ? media.get() : null, discord: discord ? discord.get() : null }; }
  const fetchFn = (url, opts) => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
    return net.fetch(url, Object.assign({}, opts, { signal: ctl.signal })).finally(() => clearTimeout(t));
  };
  const miniOpen = () => !!(miniWin && !miniWin.isDestroyed());
  const winOpen = () => !!(win && !win.isDestroyed());
  const miniPush = (ch, payload) => { if (miniOpen()) { try { miniWin.webContents.send(ch, payload); } catch (_) { /* */ } } };
  const winPush = (ch, payload) => { if (winOpen()) { try { win.webContents.send(ch, payload); } catch (_) { /* */ } } };
  function miniConfigPayload() {
    const c = store.get(); const s = c.settings;
    return {
      rev: hubRev,
      settings: s,
      pages: c.pages,
      social: c.social.accounts.map((a) => ({ id: a.id, platform: a.platform, label: a.label, color: a.color, icon: a.icon, goal: a.goal })),
      mini: { onTop: s.miniOnTop !== false, density: s.miniDensity || 'compact' }
    };
  }
  const pushConfig = (originWc) => {
    hubRev++;
    if (deck) deck.broadcast('config', { rev: hubRev });
    if (!originWc || !miniOpen() || miniWin.webContents !== originWc) miniPush('mini:config', miniConfigPayload());
    if (!originWc || !winOpen() || win.webContents !== originWc) winPush('hub:config', Object.assign({ rev: hubRev }, store.get()));
  };

  function applyAutoStart() {
    if (!app.isPackaged || !store) return false;
    const s = store.get().settings;
    const openAtLogin = !!(s.autoStart || s.miniAutoStart);
    const args = ['--hidden'];
    if (s.miniAutoStart) args.push('--mini');
    try { app.setLoginItemSettings({ openAtLogin, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args }); return true; } catch (_) { return false; }
  }

  function showWindow() {
    clearTimeout(winReleaseT);
    if (!winOpen()) { createWindow(true); return; }
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
  }

  function createWindow(show) {
    win = new BrowserWindow({
      width: 1180, height: 760, minWidth: 940, minHeight: 620, show: false, frame: false, backgroundColor: '#1c1c1e',
      title: 'Cranko Deck', icon: asset('icon.ico'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
    });
    win.removeMenu();
    win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
    win.once('ready-to-show', () => { if (show) win.show(); });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.on('close', (e) => {
      if (!quitting && store.get().settings.closeToTray) { e.preventDefault(); win.hide(); releaseWindowSoon(); }
    });
    win.on('show', () => clearTimeout(winReleaseT));
    win.on('closed', () => { clearTimeout(winReleaseT); win = null; });
  }

  // fechada para a bandeja, a janela some na hora e, depois de alguns segundos escondida, é destruída (a interface sai da
  // memória: ~30-80 MB). Tudo que trabalha em segundo plano roda no processo principal; clicar na bandeja cria a janela de novo.
  // A espera dá tempo para o salvamento pendente da interface (300 ms) terminar e deixa reabrir na hora logo após fechar.
  function releaseWindowSoon() {
    clearTimeout(winReleaseT);
    winReleaseT = setTimeout(() => { if (winOpen() && !win.isVisible()) win.destroy(); }, 10000);
  }

  // janela nativa invisível, sem página (não abre processo de interface), só para receber o aviso de desligamento do
  // Windows: antes isso vinha da janela principal, que agora pode não existir enquanto o app está na bandeja
  function createShutdownWatcher() {
    if (process.platform !== 'win32' || !BaseWindow) return;
    try {
      shutdownWin = new BaseWindow({ show: false, width: 1, height: 1, skipTaskbar: true, focusable: false, frame: false, title: 'Cranko Deck (desligamento)' });
      shutdownWin.on('session-end', () => { if (orch) orch.onWindowsShutdown().catch(() => { /* */ }); });
      shutdownWin.on('closed', () => { shutdownWin = null; });
    } catch (_) { shutdownWin = null; }
  }

  function applyMiniOnTop(on) {
    store.setSettings({ miniOnTop: !!on });
    if (miniOpen()) {
      if (on) miniWin.setAlwaysOnTop(true, 'screen-saver');
      else miniWin.setAlwaysOnTop(false);
      miniPush('mini:state', { onTop: !!on, density: store.get().settings.miniDensity || 'compact' });
    }
  }

  function validMiniPos(x, y, w, h) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    try {
      const ok = screen.getAllDisplays().some((d) => {
        const wa = d.workArea;
        return x + w > wa.x + 60 && x < wa.x + wa.width - 60 && y + h > wa.y + 40 && y < wa.y + wa.height - 40;
      });
      return ok ? { x: Math.round(x), y: Math.round(y) } : null;
    } catch (_) { return null; }
  }

  function openMiniWindow() {
    if (miniOpen()) {
      if (miniWin.isMinimized()) miniWin.restore();
      miniWin.show();
      miniWin.focus();
      return { ok: true, existing: true };
    }
    const s = store.get().settings;
    const width = Math.max(220, Math.min(2400, s.miniW || 420));
    const height = Math.max(180, Math.min(1600, s.miniH || 320));
    const pos = validMiniPos(s.miniX, s.miniY, width, height);
    const onTop = s.miniOnTop !== false;
    const opts = {
      width, height, minWidth: 220, minHeight: 180,
      show: false, frame: false, resizable: true, autoHideMenuBar: true,
      backgroundColor: '#141418', title: 'Cranko Deck Mini', icon: asset('icon.ico'),
      alwaysOnTop: onTop,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
    };
    if (pos) { opts.x = pos.x; opts.y = pos.y; }
    miniWin = new BrowserWindow(opts);
    if (onTop) miniWin.setAlwaysOnTop(true, 'screen-saver');
    miniWin.removeMenu();
    miniWin.loadFile(path.join(__dirname, 'renderer', 'mini.html'));
    miniWin.once('ready-to-show', () => { if (miniOpen()) miniWin.show(); });
    miniWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    miniWin.webContents.on('will-navigate', (e) => e.preventDefault());

    const saveBounds = (immediate) => {
      if (!miniOpen() || miniWin.isMinimized()) return;
      const b = miniWin.getBounds();
      const write = () => {
        store.setSettings({ miniX: b.x, miniY: b.y, miniW: b.width, miniH: b.height });
        if (immediate) store.saveNow();
      };
      clearTimeout(miniSaveT);
      if (immediate) write();
      else miniSaveT = setTimeout(write, 400);
    };
    miniWin.on('move', () => saveBounds(false));
    miniWin.on('resize', () => saveBounds(false));
    miniWin.on('close', () => saveBounds(true));
    miniWin.on('closed', () => { clearTimeout(miniSaveT); miniWin = null; syncServices(); rebuildTray(); });
    syncServices();
    rebuildTray();
    return { ok: true, existing: false };
  }

  // liga/desliga o painel (celular): botão do painel, bandeja e botão de ação do celular
  let rebuildTray = () => {};
  // situação da caixa de som (para o Painel): ligada? celular conectado? som chegando? erro de captura? PC mudo?
  function speakerState() {
    const s = store.get().settings;
    return { on: !!s.speakerOn, mutePc: s.speakerMutePc !== false, phone: deck.clientCount > 0, streaming: deck.pcmCount > 0, capture: audio ? { ok: !!audio.status.ok, running: !!audio.status.running, error: audio.status.error || '' } : { ok: false, running: false, error: '' }, muted: !!(pcmute && pcmute.owned), muteError: (pcmute && pcmute.error) || '' };
  }
  function setSpeaker(on) { store.setSettings({ speakerOn: !!on }); syncServices(); pushConfig(); rebuildTray(); }
  function setWebcam(on) {
    store.setSettings({ webcamOn: !!on });
    if (on) {
      if (orch && adb && adb.state.status === 'connected') orch.restoreIfSaved(adb.state.serial).catch(() => { /* */ });
      if (webcam && adb && adb.state.status === 'connected' && webcam.findApkPath()) {
        webcam.syncAndroidApp(adb, deck.port, deck.token).catch(() => { /* */ });
      }
    } else if (webcam) {
      webcam.stopAndroidCam(adb).catch(() => { /* */ });
    }
    syncServices(); pushConfig(); rebuildTray();
  }
  async function manualBatterySave() {
    if (!orch) return { ok: false };
    const r = await orch.applyPowerPolicy({ manual: true });
    syncServices(); pushConfig(); rebuildTray();
    return r;
  }
  async function togglePower(want) {
    const st = orch.powerState();
    let r;
    if (st.closing) r = orch.cancelPowerOff();
    else if (want === 'off' || (!want && !st.off)) { const p = orch.powerOff(); rebuildTray(); r = await p; }
    else r = await orch.powerOn();
    rebuildTray(); return r;
  }
  function espTrayLabel() {
    if (!espSvc || !store.get().esp32.enabled) return 'Placa ESP32: desligada';
    const st = espSvc.link.state;
    return 'Placa ESP32: ' + (st.status === 'connected' ? 'conectada (' + (st.via === 'wifi' ? 'Wi-Fi' : 'cabo USB') + ')' : st.status === 'nofw' ? 'sem o firmware' : 'procurando');
  }
  function buildTray() {
    // no Windows o .ico (16/32/48 px) fica nítido em qualquer escala de tela; o PNG de 32 px fica borrado a 125%/150%
    tray = new Tray(nativeImage.createFromPath(asset(process.platform === 'win32' ? 'icon.ico' : 'tray.png')));
    tray.setToolTip('Cranko Deck');
    const rebuild = () => {
      const s = store.get().settings; const pw = orch.powerState();
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Abrir Cranko Deck', click: showWindow },
        { label: 'Abrir janela flutuante', click: openMiniWindow },
        { label: 'Reenviar painel ao celular', click: () => orch.sendToPhone(), enabled: !pw.off },
        { label: pw.closing ? 'Cancelar desligamento do painel' : pw.off ? 'Ligar painel no celular' : 'Desligar painel do celular', click: () => togglePower() },
        { label: 'Desligar Deck e economizar bateria', click: () => manualBatterySave() },
        { label: espTrayLabel(), enabled: false },
        updater && updater.s.status === 'available' && { label: 'Atualização disponível (Ajustes)', click: showWindow },
        { type: 'separator' },
        { label: 'Usar o celular como caixa de som', type: 'checkbox', checked: !!s.speakerOn, click: (i) => setSpeaker(i.checked) },
        { label: 'Usar o celular como webcam', type: 'checkbox', checked: !!s.webcamOn, click: (i) => setWebcam(i.checked) },
        { label: 'Iniciar com o Windows', type: 'checkbox', checked: s.autoStart, click: (i) => { store.setSettings({ autoStart: i.checked }); applyAutoStart(); rebuild(); } },
        { type: 'separator' },
        { label: 'Sair', click: () => { quitting = true; app.quit(); } }
      ].filter(Boolean)));
    };
    rebuildTray = rebuild; rebuild();
    tray.on('click', showWindow);
    tray.on('double-click', showWindow);
  }

  function adbCandidates() {
    return [
      path.join(process.resourcesPath || '', 'platform-tools', 'adb.exe'),
      path.join(ROOT, 'vendor', 'platform-tools', 'adb.exe'),
      path.join(userData(), 'tools', 'platform-tools', 'adb.exe')
    ];
  }

  async function describeApp(p) {
    if (typeof p !== 'string' || !p || !fs.existsSync(p)) return null;
    let target = p; let iconSrc = p; let name = path.basename(p, path.extname(p));
    if (/\.lnk$/i.test(p)) {
      try {
        const d = shell.readShortcutLink(p);
        if (d.target) target = d.target;
        iconSrc = (d.icon && fs.existsSync(d.icon)) ? d.icon : (d.target && fs.existsSync(d.target) ? d.target : p);
      } catch (_) { /* usa o próprio .lnk */ }
    }
    let icon = await extractIconPng(iconSrc, path.join(userData(), 'tools'), 256);
    if (!icon) { try { const img = await app.getFileIcon(iconSrc, { size: 'large' }); icon = img.toDataURL(); } catch (_) { icon = ''; } }
    return { path: p, target, name, icon };
  }

  async function runCmd(name, arg) {
    if (name === 'media:playpause' || name === 'media:next' || name === 'media:prev') return media.command(name.slice(6));
    if (name === 'speaker:volume') { const v = Math.round(Number(arg)); if (!(v >= 0 && v <= 100)) return { ok: false, error: 'Volume inválido' }; if (store.get().settings.speakerVolume !== v) store.setSettings({ speakerVolume: v }); return { ok: true }; }
    if (name === 'discord:mute') return discord.toggle('mute');
    if (name === 'discord:deafen') return discord.toggle('deaf');
    if (name === 'webcam:stop') { setWebcam(false); return { ok: true }; }
    if (name === 'webcam:switch') { const cur = store.get().settings.webcamFacing || 'environment'; store.setSettings({ webcamFacing: cur === 'environment' ? 'user' : 'environment', webcamDeviceId: '' }); pushConfig(); return { ok: true }; }
    return { ok: false, error: 'Comando desconhecido' };
  }

  function wireIpc() {
    const winOf = (e) => BrowserWindow.fromWebContents(e.sender);
    ipcMain.handle('win:minimize', (e) => { const w = winOf(e); if (w) w.minimize(); });
    ipcMain.handle('win:maximize', (e) => { const w = winOf(e); if (w) { w.isMaximized() ? w.unmaximize() : w.maximize(); } });
    ipcMain.handle('win:close', (e) => { const w = winOf(e); if (w) w.close(); });

    ipcMain.handle('state:get', () => ({
      version: APP_VERSION, packaged: app.isPackaged, platform: process.platform, update: updater ? updater.snapshot() : null,
      adb: adb.snapshot(), server: { port: deck.port, clients: deck.clientCount },
      settings: store.get().settings, send: orch.lastResult, hwActive: !!hw.latest, power: orch.powerState(), speaker: speakerState(), webcam: webcam ? webcam.snapshot() : null,
      boardFw: espSvc ? { have: espSvc.fwVersion, board: espSvc.link.state.status === 'connected' && espSvc.link.state.board ? espSvc.link.state.board.fw : 0, running: espSvc.flasher.state.running, msg: espSvc.flasher.state.msg } : null
    }));
    ipcMain.handle('config:get', () => store.get());
    // atualizações (app/src/updater.js): reinicia para trocar o código; o boot escolhe a versão
    const restart = () => { quitting = true; app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') }); app.quit(); };
    ipcMain.handle('update:check', () => updater.check(true));
    ipcMain.handle('update:apply', async () => { const r = await updater.apply(); if (r.ok) setTimeout(restart, 600); return r; });
    ipcMain.handle('update:rollback', () => { const r = updater.rollback(); if (r.ok) setTimeout(restart, 600); return r; });
    ipcMain.handle('update:dismiss', () => { updater.dismissRollback(); return { ok: true }; });
    ipcMain.handle('config:save', (e, pages) => {
      const had = store.get().pages.some((p) => p.type === 'speaker');
      store.setPages(pages);
      if (!had && store.get().pages.some((p) => p.type === 'speaker') && !store.get().settings.speakerOn) store.setSettings({ speakerOn: true });
      store.saveNow();
      rebuildTray(); syncServices(); pushConfig(e && e.sender);
      return { ok: true, rev: hubRev, pages: store.get().pages };
    });
    ipcMain.handle('settings:set', async (e, patch) => {
      patch = patch && typeof patch === 'object' ? patch : {};
      const prev = Object.assign({}, store.get().settings);
      const cfg = store.setSettings(patch);
      const s = cfg.settings;
      if ('autoStart' in patch || 'miniAutoStart' in patch) applyAutoStart();
      if (s.adbStayAwake !== prev.adbStayAwake && adb.state.status === 'connected') adb.stayAwake(adb.state.serial, s.adbStayAwake);
      if (s.lanEnabled !== prev.lanEnabled) { try { await deck.applyLan(); if (adb.state.status === 'connected') adb.ensureReverse(adb.state.serial, deck.port); } catch (_) { /* */ } }
      if (s.weatherLat !== prev.weatherLat || s.weatherLon !== prev.weatherLon || s.units !== prev.units) weather.refresh(true);
      if (s.socialIntervalMin !== prev.socialIntervalMin) social.start();
      if (s.discordOn !== prev.discordOn || s.discordClientId !== prev.discordClientId) { discord.setActive(false); }
      const camChanged = Object.keys(patch).some((k) => k.startsWith('webcam') && k !== 'webcamOn');
      if (camChanged && s.webcamOn && webcam && adb && adb.state.status === 'connected' && webcam.findApkPath()) {
        webcam.updateAndroidCam(adb, deck.port, deck.token).catch(() => { /* */ });
      }
      syncServices();
      pushConfig();
      rebuildTray();
      return cfg;
    });
    ipcMain.handle('phone:send', () => orch.sendToPhone());
    ipcMain.handle('deck:toggle', () => togglePower());
    ipcMain.handle('adb:repair', async () => { await adb.repair(); return adb.snapshot(); });
    ipcMain.handle('adb:download', async () => {
      try { const exe = await downloadPlatformTools(path.join(userData(), 'tools')); adb.path = ''; await adb.resolve(); adb.poll(); return { ok: true, path: exe }; }
      catch (err) { return { ok: false, error: String(err && err.message || err) }; }
    });
    ipcMain.handle('action:test', (e, action) => actions.run(action));
    ipcMain.handle('log:get', () => actionLog.slice());
    ipcMain.handle('pin:status', () => ({ has: pins.has(), secure: secrets.available() }));
    ipcMain.handle('pin:set', (e, p) => { p = String(p || ''); if (p && !/^\d{4,8}$/.test(p)) return { ok: false, error: 'Use de 4 a 8 números' }; return pins.set(p) ? { ok: true } : { ok: false, error: 'O cofre do Windows não está disponível' }; });
    // ---- música, Spotify, Discord e áudio ----
    ipcMain.handle('media:status', () => ({ media: media.get(), spotify: spotify.info(), discord: discord.info(), audio: audio.status, secure: secrets.available() }));
    ipcMain.handle('spotify:connect', async () => { const r = await spotify.connect(); syncServices(); return Object.assign({ info: spotify.info() }, r); });
    ipcMain.handle('spotify:disconnect', () => { spotify.disconnect(); return { info: spotify.info() }; });
    ipcMain.handle('discord:secret', (e, v) => (secrets.set('discord', 'secret', String(v || '').slice(0, 200)) ? { ok: true } : { ok: false, error: 'O cofre do Windows não está disponível' }));
    ipcMain.handle('discord:connect', async () => { discordTouched = Date.now() + 130000; discord._drop(); discord.setActive(true); await discord.connect().catch(() => { /* */ }); return discord.info(); });
    ipcMain.handle('discord:forget', () => { discord.forget(); return discord.info(); });
    ipcMain.on('audio:frame', (e, arr) => { if (audioWc && e.sender === audioWc) audio.onFrame(arr); });
    ipcMain.on('audio:pcm', (e, buf) => { if (audioWc && e.sender === audioWc) audio.onPcm(buf); });
    ipcMain.handle('audio:cfg', (e) => (audioWc && e.sender === audioWc ? audio.cfg : { pcm: false }));
    ipcMain.on('audio:status', (e, s) => { if (audioWc && e.sender === audioWc) audio.onStatus(s || {}); });
    ipcMain.handle('obs:status', () => ({ has: secrets.has('obs', 'password') }));
    ipcMain.handle('obs:password', (e, v) => (secrets.set('obs', 'password', String(v || '').slice(0, 200)) ? { ok: true } : { ok: false, error: 'O cofre do Windows não está disponível' }));
    ipcMain.handle('obs:test', async () => { const o = { host: store.get().settings.obsHost, port: store.get().settings.obsPort, password: secrets.get('obs', 'password') }; return require('./src/obs').obsRequest(Object.assign(o, { type: 'GetVersion' })); });
    ipcMain.handle('pick:app', async (e) => {
      const r = await dialog.showOpenDialog(winOf(e) || undefined, { title: 'Escolha o programa ou atalho', properties: ['openFile'], filters: [{ name: 'Programas e atalhos', extensions: ['exe', 'lnk', 'bat', 'cmd', 'url'] }, { name: 'Todos os arquivos', extensions: ['*'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      return describeApp(r.filePaths[0]);
    });
    ipcMain.handle('app:describe', (e, p) => describeApp(p));
    ipcMain.handle('icon:favicon', async (e, url) => {
      try {
        const u = new URL(/^https?:/i.test(url) ? url : 'https://' + url);
        const r = await net.fetch('https://www.google.com/s2/favicons?domain=' + encodeURIComponent(u.hostname) + '&sz=128');
        if (!r.ok) return null;
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length < 100 || buf.length > 200 * 1024) return null;
        return 'data:image/png;base64,' + buf.toString('base64');
      } catch (_) { return null; }
    });
    ipcMain.handle('config:export', async (e) => {
      const r = await dialog.showSaveDialog(winOf(e) || undefined, { title: 'Exportar botões', defaultPath: 'cranko-deck-botoes.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (r.canceled || !r.filePath) return { ok: false };
      fs.writeFileSync(r.filePath, JSON.stringify({ pages: store.get().pages, settings: store.get().settings }, null, 2));
      return { ok: true, path: r.filePath };
    });
    ipcMain.handle('config:import', async (e) => {
      const r = await dialog.showOpenDialog(winOf(e) || undefined, { title: 'Importar botões', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false };
      try {
        const raw = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
        const cur = store.get().settings;
        const s = Object.assign({}, cur, raw.settings && { cols: raw.settings.cols, rows: raw.settings.rows });
        store.replace({ settings: s, pages: raw.pages });
        pushConfig();
        return { ok: true, config: store.get() };
      } catch (err) { return { ok: false, error: 'Arquivo inválido' }; }
    });
    ipcMain.handle('open:external', (e, url) => {
      try { const u = new URL(url); if (u.protocol === 'https:' && ALLOWED_HOSTS.has(u.hostname)) shell.openExternal(u.href); } catch (_) { /* */ }
    });
    ipcMain.handle('system:list', () => SYSTEM_LABELS);

    // ---- dados ao vivo para a prévia do PC ----
    ipcMain.handle('data:get', () => { hw.touch(); media.touch(); return getData(); });
    ipcMain.handle('weather:search', async (e, q) => { try { return { ok: true, results: await weather.search(q) }; } catch (err) { return { ok: false, error: String(err && err.message || err) }; } });
    ipcMain.handle('weather:refresh', async () => weather.refresh(true));
    ipcMain.handle('social:status', () => ({
      secretsAvailable: secrets.available(),
      accounts: store.get().social.accounts.map((a) => ({ id: a.id, has: { apiKey: secrets.has(a.id, 'apiKey'), clientId: secrets.has(a.id, 'clientId'), clientSecret: secrets.has(a.id, 'clientSecret') } })),
      snapshot: social.snapshot()
    }));
    ipcMain.handle('social:save', async (e, payload) => {
      payload = payload && typeof payload === 'object' ? payload : {};
      const before = new Set(store.get().social.accounts.map((a) => a.id));
      const cfg = store.setSocial({ accounts: payload.accounts });
      const keep = new Set(cfg.social.accounts.map((a) => a.id));
      for (const id of before) if (!keep.has(id)) secrets.clearAccount(id);
      let blocked = false;
      const sec = payload.secrets && typeof payload.secrets === 'object' ? payload.secrets : {};
      for (const id of Object.keys(sec)) {
        if (!keep.has(id)) continue;
        for (const name of ['apiKey', 'clientId', 'clientSecret']) {
          const v = sec[id] && sec[id][name];
          if (v === undefined) continue;
          if (!secrets.set(id, name, v === null ? '' : String(v).slice(0, 300))) blocked = true;
        }
      }
      social.refreshAll(true).then(() => deck.broadcast('social', social.snapshot())).catch(() => { /* */ });
      pushConfig();
      return { ok: true, blocked, config: store.get() };
    });
    ipcMain.handle('social:refresh', async () => { await social.refreshAll(true); return social.snapshot(); });

    // ---- acesso pelo Wi-Fi ----
    const lanItems = () => {
      const s = store.get().settings; const out = [];
      for (const [name, list] of Object.entries(os.networkInterfaces())) for (const i of list || []) {
        if (i.family !== 'IPv4' || i.internal) continue;
        let score = /virtual|vmware|vbox|vethernet|wsl|hyper-v|docker|bluetooth|loopback|tailscale|zerotier|vpn|tap/i.test(name) ? 100 : 0;
        if (/wi-?fi|wlan|wireless|sem fio/i.test(name)) score -= 5;
        if (i.address.startsWith('169.254.')) score += 50; else if (i.address.startsWith('192.168.')) score += 0; else if (i.address.startsWith('10.')) score += 1; else if (/^172\.(1[6-9]|2\d|3[01])\./.test(i.address)) score += 2; else score += 3;
        out.push({ name, score, url: 'http://' + i.address + ':' + deck.port + '/?k=' + s.lanKey });
      }
      return out.sort((a, b) => a.score - b.score).map(({ name, url }) => ({ name, url }));
    };
    const lanUrls = () => lanItems().map((x) => x.url);
    ipcMain.handle('lan:info', () => ({ enabled: store.get().settings.lanEnabled, urls: lanUrls(), items: lanItems(), key: store.get().settings.lanKey }));
    ipcMain.handle('lan:newkey', () => { store.setSettings({ lanKey: 'x' }); return { urls: lanUrls() }; });

    // ---- webcam Android -> Windows ----
    ipcMain.handle('webcam:status', () => webcam.snapshot());
    ipcMain.handle('webcam:toggle', (e, want) => {
      const next = typeof want === 'boolean' ? want : !store.get().settings.webcamOn;
      setWebcam(next);
      return webcam.snapshot();
    });
    ipcMain.handle('webcam:switch', () => {
      const cur = store.get().settings.webcamFacing || 'environment';
      const next = cur === 'environment' ? 'user' : 'environment';
      store.setSettings({ webcamFacing: next, webcamDeviceId: '' });
      if (store.get().settings.webcamOn && adb && adb.state.status === 'connected' && webcam.findApkPath()) {
        webcam.updateAndroidCam(adb, deck.port, deck.token).catch(() => { /* */ });
      }
      pushConfig();
      return webcam.snapshot();
    });
    ipcMain.handle('webcam:driver:check', () => webcam.checkDriver());
    ipcMain.handle('webcam:driver:install', () => webcam.installDriver());
    ipcMain.handle('webcam:driver:uninstall', () => webcam.uninstallDriver());
    ipcMain.handle('webcam:apk:install', () => webcam.installApk(adb));
    ipcMain.handle('webcam:apk:build', () => webcam.buildApk());
    ipcMain.handle('webcam:apk:check', () => webcam.checkApk(adb));
    ipcMain.handle('webcam:apk:open', () => {
      const p = webcam.findApkPath();
      if (!p) return { ok: false, error: 'Nenhum APK gerado encontrado.' };
      shell.showItemInFolder(p);
      return { ok: true, path: p };
    });
    ipcMain.handle('webcam:apk:copy', () => webcam.copyApkToClipboard());
    ipcMain.handle('webcam:apk:qr', async () => {
      const p = webcam.findApkPath();
      if (!p) return { ok: false, error: 'Gere o APK primeiro.' };
      if (!store.get().settings.lanEnabled) {
        store.setSettings({ lanEnabled: true });
        try {
          await deck.applyLan();
          if (adb && adb.state.status === 'connected') adb.ensureReverse(adb.state.serial, deck.port);
        } catch (err) {
          return { ok: false, error: 'Não consegui ativar o servidor na rede Wi-Fi: ' + String(err && err.message || err) };
        }
      }
      const s = store.get().settings;
      const items = lanItems().map((it) => {
        const base = it.url.replace(/\/\?k=.*$/, '');
        return { name: it.name, url: base + '/cranko-cam.apk?k=' + s.lanKey };
      });
      if (!items.length) return { ok: false, error: 'Nenhum endereço de rede Wi-Fi/LAN encontrado neste PC.' };
      return { ok: true, name: path.basename(p), version: webcam.generatedApkVersion || '1.2.0', items, url: items[0].url };
    });
    ipcMain.handle('power:battery-save', () => manualBatterySave());
    ipcMain.handle('power:restore', async () => {
      if (adb.state.status !== 'connected') return { ok: false, error: 'Celular não conectado' };
      const ok = await orch.restoreIfSaved(adb.state.serial);
      rebuildTray();
      return { ok };
    });

    // ---- janela flutuante (Cranko Deck Mini) ----
    ipcMain.handle('mini:open', () => openMiniWindow());
    ipcMain.handle('mini:close', () => { if (miniOpen()) miniWin.close(); return { ok: true }; });
    ipcMain.handle('mini:toggle-ontop', (e, want) => {
      const next = typeof want === 'boolean' ? want : !(store.get().settings.miniOnTop !== false);
      applyMiniOnTop(next);
      return { ok: true, onTop: next };
    });
    ipcMain.handle('mini:set-density', (e, d) => {
      const next = d === 'spacious' ? 'spacious' : 'compact';
      store.setSettings({ miniDensity: next });
      miniPush('mini:state', { onTop: store.get().settings.miniOnTop !== false, density: next });
      return { ok: true, density: next };
    });
    ipcMain.handle('mini:config', () => miniConfigPayload());
    ipcMain.handle('mini:press', (e, payload) => {
      const p = payload && typeof payload === 'object' ? payload : {};
      const index = Number(p.index);
      if (!Number.isInteger(index) || index < 0 || index > 200) return { ok: false, error: 'índice' };
      return runPress(store.get().pages, String(p.page || ''), index, { from: 'Mini', long: !!p.long, pin: String(p.pin || '').slice(0, 12) });
    });
    ipcMain.handle('mini:cmd', (e, payload) => {
      const p = payload && typeof payload === 'object' ? payload : {};
      return runCmd(String(p.name || '').slice(0, 40), p.arg);
    });
  }

  // ---- serviços que só rodam quando precisam (há página no celular e celular conectado) ----
  const hasPage = (t) => store.get().pages.some((p) => p.type === t);
  function syncServices() {
    if (!media) return;
    const off = store.get().settings.deckOff; const hasMini = miniOpen();
    const n = (off ? 0 : deck.clientCount) + (hasMini ? 1 : 0);
    const followYt = store.get().pages.some((p) => p.type === 'video' && p.opts && p.opts.follow !== false);
    media.wantVideoId = followYt;
    const espNeed = espSvc ? espSvc.sync() : {};
    media.update((media.active(n, hasPage('nowplaying') || followYt)) || !!espNeed.media);
    audio.update();
    const spk = !off && !!store.get().settings.speakerOn && deck.pcmCount > 0;      // só vale quando o celular já está recebendo o som
    audio.setPcm(spk);
    pcmute.apply(spk && store.get().settings.speakerMutePc !== false);              // o som sai só no celular: o PC fica mudo enquanto isso
    if (spk && process.platform === 'win32') pcmute.checkDevice().then((ch) => { if (ch) { audio.restart(); pcmute.apply(false).then(() => pcmute.apply(store.get().settings.speakerMutePc !== false)); } }).catch(() => { /* */ });   // trocou de fone/HDMI/Bluetooth: a captura segue a nova saída
    else pcmute.forgetDevice();
    const wantDiscord = n > 0 && (hasPage('discord') || discordPressUsed());
    discord.setActive(wantDiscord || !!espNeed.discord || Date.now() < discordTouched);
    if (discord.enabled() === false && discord.state.status !== 'off') discord.setActive(false);
    if (webcam) {
      const wantCam = !off && !!store.get().settings.webcamOn;
      if (wantCam && webcam.driverInstalled) webcam.startBridge();
      else if (!wantCam) webcam.stopBridge();
    }
  }
  let discordTouched = 0;
  const discordPressUsed = () => store.get().pages.some((p) => p.type === 'buttons' && p.buttons.some((b) => b && b.action && b.action.type === 'system' && /^discord/.test(b.action.cmd)));

  function makeAudioWindow() {
    const w = new BrowserWindow({
      show: false, width: 200, height: 120, skipTaskbar: true, focusable: false,
      webPreferences: { preload: path.join(__dirname, 'preload-audio.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, partition: 'xd-audio', autoplayPolicy: 'no-user-gesture-required' }
    });
    w.setMenu(null);
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.loadFile(path.join(__dirname, 'renderer', 'audio-worker.html'));
    audioWc = w.webContents;
    return w;
  }
  let audioWc = null;
  function setupAudioSession() {
    // a janela de captura recebe o áudio de saída do sistema (loopback); só ela, nunca a janela principal
    const ses = session.fromPartition('xd-audio');
    ses.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media' || perm === 'display-capture'));
    ses.setDisplayMediaRequestHandler((request, callback) => {
      desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
        if (!sources.length) return callback({});
        callback({ video: sources[0], audio: 'loopback' });
      }).catch(() => callback({}));
    });
  }

  app.on('second-instance', () => showWindow());

  app.whenReady().then(async () => {
    store = new Store(path.join(userData(), 'cranko-deck.json'));
    store.load();
    // workers nativos no lugar dos PowerShell (src/native-helper.js). Na 1ª vez compila (alguns segundos); quem abriu no
    // PowerShell enquanto isso é trocado pelo nativo (hardware, mídia e teclas reabrem sozinhos na próxima leitura/uso)
    nativeHelper.prepare(path.join(userData(), 'tools')).then((exe) => {
      if (!exe) return;
      const ps = (c) => !!(c && /powershell/i.test(String(c.spawnfile || '')));
      try { if (hw && ps(hw.worker)) hw._killWorker(); if (media && ps(media.child)) media._stop(); if (actions && actions.keys && ps(actions.keys.proc)) actions.keys.stop(); } catch (_) { /* */ }
    }).catch(() => { /* segue no PowerShell */ });
    updater = new Updater({ boot: global.__crankoBoot || { baseRoot: ROOT, base: {} }, userData: userData(), packaged: app.isPackaged });
    updater.on('change', () => rebuildTray());
    updater.on('available', (u) => {
      try {
        const n = new Notification({ title: 'Cranko Deck: atualização disponível', body: (u.total ? u.total + (u.total === 1 ? ' novidade' : ' novidades') : 'Versão nova') + '. Abra Ajustes › Atualizações e clique em Atualizar.', icon: asset('icon-512.png') });
        n.on('click', showWindow); n.show();
      } catch (_) { /* */ }
    });
    const s0 = store.get().settings;
    applyAutoStart();

    actions = new Actions({ shell, clipboard, dir: path.join(userData(), 'tools'), fetchFn, hooks: { deckOff: () => togglePower('off'), discordMute: () => discord.toggle('mute'), discordDeafen: () => discord.toggle('deaf'), mediaToggle: () => media.command('playpause') }, getObs: () => ({ host: store.get().settings.obsHost, port: store.get().settings.obsPort, password: secrets.get('obs', 'password') }) });
    secrets = new Secrets({ file: path.join(userData(), 'secrets.json'), safeStorage });
    weather = new WeatherService({ fetchFn, getSettings: () => store.get().settings });
    quotes = new QuotesService({ fetchFn });
    social = new SocialService({ fetchFn, getAccounts: () => store.get().social.accounts, getSecret: (id, n) => secrets.get(id, n), getIntervalMin: () => store.get().settings.socialIntervalMin, historyFile: path.join(userData(), 'social-history.json') });
    hw = new HwMonitor({ dir: path.join(userData(), 'tools'), getSettings: () => store.get().settings });
    spotify = new Spotify({ fetchFn, getSettings: () => store.get().settings, secrets, openExternal: (u) => shell.openExternal(u) });
    const mediaIcon = async (exe) => (await extractIconPng(exe, path.join(userData(), 'tools'), 96)) || (await app.getFileIcon(exe, { size: 'large' }).then((im) => im.toDataURL()).catch(() => ''));
    media = new MediaService({ fetchFn, iconFn: mediaIcon, dir: path.join(userData(), 'tools'), getSettings: () => store.get().settings, spotify, sendCmd: (c) => actions.run({ type: 'media', key: c }) });
    spotify.on('update', (s) => media.setSpotify(s));
    discord = new Discord({ getSettings: () => store.get().settings, secrets, fetchFn });
    audio = new AudioCapture({ makeWindow: makeAudioWindow, want: () => ((!store.get().settings.deckOff && deck.clientCount > 0) || miniOpen()) && (hasPage('audio') || hasPage('speaker') || store.get().settings.speakerOn) });
    pcmute = new PcMute({ dir: path.join(userData(), 'tools') });
    webcam = new WebcamService({ dir: path.join(userData(), 'tools'), vendorDir: path.join(ROOT, 'vendor'), appRoot: ROOT, downloadsDir: app.getPath('downloads'), fetchFn, getSettings: () => store.get().settings });
    webcam.checkDriver().catch(() => { /* */ });
    pcmute.on('owned', (v) => { try { store.setSettings({ pcMutedByApp: !!v }); } catch (_) { /* */ } });
    if (store.get().settings.pcMutedByApp) pcmute.restore();                    // o programa fechou de repente com o PC mudo: devolve o som
    setupAudioSession();
    deck = new DeckServer({ getPublicConfig: publicConfig, getData, getLan: () => ({ enabled: store.get().settings.lanEnabled, key: store.get().settings.lanKey }), port: s0.port });
    hw.consumers = () => deck.clientCount + (espSvc && espSvc.needs().hw ? 1 : 0) + (miniOpen() ? 1 : 0);
    hw.on('sample', (smp) => { if (deck.clientCount) deck.broadcast('hw', smp); miniPush('mini:data', { k: 'hw', d: smp }); });
    weather.on('update', (d) => { deck.broadcast('weather', d); miniPush('mini:data', { k: 'weather', d }); });
    quotes.on('update', (d) => { deck.broadcast('quotes', d); miniPush('mini:data', { k: 'quotes', d }); });
    social.on('update', (d) => { deck.broadcast('social', d); miniPush('mini:data', { k: 'social', d }); });
    media.on('update', (d) => { if (deck.clientCount) deck.broadcast('media', d); miniPush('mini:data', { k: 'media', d }); });
    discord.on('update', (d) => { if (deck.clientCount) deck.broadcast('discord', d); miniPush('mini:data', { k: 'discord', d }); });
    audio.on('frame', (b) => { deck.broadcast('audio', { b }); miniPush('mini:data', { k: 'audio', d: { b } }); });
    audio.on('pcm', (b) => deck.pushPcm(b));
    deck.on('pcm-clients', () => syncServices());
    deck.on('clients', () => syncServices());
    deck.setCamHandlers({
      onFrame: (buf, meta) => webcam.pushFrame(buf, meta),
      onMeta: (m) => webcam.onPhoneMeta(m),
      onMjpeg: (req, res) => { webcam.addMjpegClient(res); req.on('close', () => webcam.removeMjpegClient(res)); },
      getApkPath: () => webcam.findApkPath()
    });
    deck.setCmdHandler(runCmd);
    deck.on('hello', (h) => {
      if (h.w > 200 && h.h > 200 && store.get().settings.autoAspect) {
        const s = store.get().settings;
        if (Math.abs(s.screenW / (s.screenH || 1) - h.w / h.h) > 0.01) store.setSettings({ screenW: h.w, screenH: h.h });
      }
    });
    deck.setPressHandler((pageId, index, opts) => runPress(store.get().pages, pageId, index, opts));
    espSvc = new EspService({
      dir: path.join(userData(), 'esp32'), toolsDir: path.join(userData(), 'tools'), appDir: ROOT, resourcesPath: process.resourcesPath,
      store, hw, weather, media, spotify, discord, actions, secrets, nativeImage, runPress, lyrics: new Lyrics({ fetchFn }),
      obsCfg: () => ({ host: store.get().settings.obsHost, port: store.get().settings.obsPort, password: secrets.get('obs', 'password') }),
      obsRequest: require('./src/obs').obsRequest
    });
    espSvc.link.on('connected', () => { syncServices(); rebuildTray(); });
    espSvc.link.on('disconnected', () => { syncServices(); rebuildTray(); });
    try { await deck.start(); } catch (e) { dialog.showErrorBox('Cranko Deck', 'Não consegui abrir a porta local: ' + e.message); app.quit(); return; }

    adb = new Adb({ candidates: adbCandidates() });
    adb.port = deck.port;
    adb.on('connected', () => {
      if (webcam) {
        webcam.checkApk(adb).then(() => {
          const s = store.get().settings;
          if (!s.deckOff && s.webcamOn && webcam.findApkPath()) {
            webcam.syncAndroidApp(adb, deck.port, deck.token).catch(() => { /* */ });
          }
        }).catch(() => { /* */ });
      }
    });
    orch = new Orchestrator({
      adb, deck, store,
      onStopMedia: () => {
        if (store.get().settings.webcamOn) store.setSettings({ webcamOn: false });
        if (webcam) webcam.stopAndroidCam(adb).catch(() => { /* */ });
      }
    });
    orch.attach();
    wireIpc();
    wireEspIpc({ ipcMain, dialog, BrowserWindow, store, secrets, esp: espSvc, onChange: () => { syncServices(); rebuildTray(); } });
    espSvc.start();
    buildTray();
    const atLogin = hiddenStart();
    const showMain = atLogin ? (!!s0.autoStart && !s0.startHidden) : true;
    createShutdownWatcher();
    if (showMain) createWindow(true);   // iniciado na bandeja: a janela só é criada quando for aberta
    if (process.argv.includes('--mini') || (atLogin && !!s0.miniAutoStart)) {
      openMiniWindow();
    }
    updater.start();
    // bloquear/suspender o PC desliga o painel; desbloquear/voltar liga (se foi o automático que desligou)
    const pm = (fn) => (...a) => { Promise.resolve(fn(...a)).then(() => rebuildTray()).catch(() => { /* */ }); };
    try {
      powerMonitor.on('lock-screen', pm(() => orch.autoOff('lock')));
      powerMonitor.on('suspend', pm(() => orch.autoOff('suspend')));
      powerMonitor.on('shutdown', pm(() => orch.onWindowsShutdown()));
      powerMonitor.on('unlock-screen', pm(() => orch.autoOn()));
      powerMonitor.on('resume', pm(() => orch.autoOn()));
    } catch (_) { /* */ }
    setInterval(syncServices, 3000).unref();
    adb.start(2000);
    weather.start(); social.start(); hw.start(); quotes.start();
  });

  app.on('window-all-closed', () => { /* continua na bandeja */ });

  app.on('before-quit', (e) => {
    quitting = true;
    if (cleaned) return;
    e.preventDefault();
    cleaned = true;
    (async () => {
      try { if (miniOpen()) miniWin.destroy(); updater.stop(); espSvc.stop(); adb.stop(); weather.stop(); quotes.stop(); social.stop(); hw.stop(); media.stop(); audio.stop(); discord.stop(); spotify.setActive(false); if (webcam) webcam.stop(); await Promise.race([pcmute.release(), new Promise((r) => setTimeout(r, 4000))]); await orch.shutdown(); } catch (_) { /* */ }
      try { actions.stop(); store.saveNow(); await deck.stop(); } catch (_) { /* */ }
      app.quit();
    })();
  });
}
