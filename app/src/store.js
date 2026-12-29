'use strict';
// Configuração do Cranko Deck (v2): leitura, validação, migração e gravação segura
const YT = require('../../shared/youtube-url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PLATFORM_BY_ID } = require('../../shared/platforms');
const { NOTE_MAX } = require('../../shared/esp/spec');

const MAX_IMG = 450 * 1024;
const ACTION_TYPES = ['none', 'app', 'url', 'hotkey', 'text', 'media', 'system', 'command', 'page', 'webhook', 'obs', 'macro'];
const OBS_CMDS = ['scene', 'record', 'stream', 'replay', 'virtualcam', 'mute'];
const ICON_TYPES = ['glyph', 'emoji', 'image'];
const PAGE_TYPES = ['buttons', 'clock', 'weather', 'forecast', 'hardware', 'social', 'widgets', 'nowplaying', 'audio', 'discord', 'video', 'speaker'];
const ICON_STYLES = ['glossy', 'flat', 'glass', 'neon', 'outline', 'aurora', 'minimal', 'retro', 'soft', 'cyber', 'pastel', 'mono'];
const SHAPES = ['squircle', 'circle', 'rounded', 'square'];
const CLOCK_TEMPLATES = ['neon', 'flip', 'analog', 'minimal', 'matrix', 'world'];
const HW_TEMPLATES = ['rings', 'bars', 'graphs', 'hud', 'compact'];
// placa de vídeo da página de hardware: 0 = principal, 1 = segunda, 'both' = as duas (uma em cada barra)
const gpuSel = (v) => (v === 'both' ? 'both' : Number(v) === 1 ? 1 : 0);
const HW_METRICS = ['cpu', 'cpuTemp', 'cpuClock', 'ram', 'gpu', 'gpuTemp', 'gpuMem', 'gpuPower', 'gpuClock', 'gpuFan', 'disk', 'netDown', 'netUp', 'uptime', 'quotes', 'todo'];
const SOCIAL_TEMPLATES = ['cards', 'spotlight', 'ticker'];
const WIDGET_TYPES = ['clock', 'date', 'weather', 'cpu', 'gpu', 'ram', 'net', 'followers', 'countdown', 'timer', 'text', 'calendar', 'battery', 'quote', 'disk', 'cpuTemp', 'gpuTemp', 'uptime'];
const WIDGET_SIZES = ['s', 'w', 't', 'l', 'x'];
const ROTATE_FX = ['fade', 'zoom', 'slide'];
const SPEAKER_LATENCY = ['low', 'normal', 'high'];

const DEFAULT_SETTINGS = {
  autoStart: true, startHidden: true, closeToTray: true, autoOpenOnPhone: true, autoTap: true, adbStayAwake: false,
  phoneBrowser: 'auto', port: 8765, cols: 5, rows: 3, orientation: 'landscape',
  iconStyle: 'glossy', iconShape: 'squircle', showLabels: 'auto', labelSize: 'md', background: 'dark',
  haptics: true, accent: '#0A84FF', youtubeOpened: false,
  adaptive: true, autoAspect: true,
  lanEnabled: false, lanKey: '',
  weatherName: '', weatherLat: null, weatherLon: null, units: 'c',
  lhmUrl: 'http://localhost:8085/data.json', socialIntervalMin: 15,
  screenW: 0, screenH: 0,
  deckOff: false, offSeconds: 5, offSleepScreen: true, autoOffLock: true,
  speakerOn: false, speakerVolume: 100, speakerMutePc: true, pcMutedByApp: false, speakerSwipeAll: true, speakerLatency: 'normal', mediaSource: 'auto', spotifyOn: false, spotifyClientId: '', discordOn: false, discordClientId: '',
  webcamOn: false, webcamFacing: 'environment', webcamDeviceId: '', webcamRes: '720p', webcamFps: 30, webcamQuality: 78, webcamMirror: false,
  webcamRotate: 0, webcamFlipH: false, webcamFlipV: false, webcamZoom: 100, webcamCropW: 100, webcamCropH: 100, webcamPanX: 0, webcamPanY: 0,
  pcShutdownMode: 'max_battery', autoManagePhone: true, powerSavedByApp: false, prevLowPower: '', prevLowPowerSticky: '', prevStayOn: '',
  obsHost: '127.0.0.1', obsPort: 4455, nightOn: false, nightFrom: 22, nightTo: 7, nightDim: 35,
  autoRotate: false, rotateSec: 15, rotateFx: 'fade', rotatePauseSec: 20, rotateIdleSec: 60,
  miniX: null, miniY: null, miniW: 420, miniH: 320, miniOnTop: true, miniDensity: 'compact', miniAutoStart: false
};

function uid(prefix) { return prefix + crypto.randomBytes(5).toString('hex'); }
function str(v, max) { return typeof v === 'string' ? v.slice(0, max == null ? 500 : max) : ''; }
function oneOf(v, list, def) { return list.includes(v) ? v : def; }
function int(v, min, max, def) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; }
function num(v, min, max, def) { const n = Number(v); return Number.isFinite(n) && v !== null && v !== '' ? Math.min(max, Math.max(min, n)) : def; }
// endereço físico da placa de rede (para ligar o PC pela rede): "AA:BB:CC:DD:EE:FF" ou ''
function mac(v) { const s = typeof v === 'string' ? v.trim().toUpperCase().replace(/-/g, ':') : ''; return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(s) ? s : ''; }
function hex(v, def) { return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : def; }
function genKey() { return crypto.randomBytes(4).toString('hex'); }

function sanitizeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_SETTINGS;
  const bool = (k) => (typeof r[k] === 'boolean' ? r[k] : d[k]);
  return {
    autoStart: bool('autoStart'), startHidden: bool('startHidden'), closeToTray: bool('closeToTray'),
    autoOpenOnPhone: bool('autoOpenOnPhone'), autoTap: bool('autoTap'), adbStayAwake: bool('adbStayAwake'),
    phoneBrowser: oneOf(r.phoneBrowser, ['auto', 'chrome', 'samsung'], d.phoneBrowser),
    port: int(r.port, 1024, 65000, d.port),
    cols: int(r.cols, 2, 10, d.cols), rows: int(r.rows, 1, 8, d.rows),
    orientation: oneOf(r.orientation, ['landscape', 'portrait', 'auto'], d.orientation),
    iconStyle: oneOf(r.iconStyle, ICON_STYLES, d.iconStyle),
    iconShape: oneOf(r.iconShape, SHAPES, d.iconShape),
    showLabels: oneOf(r.showLabels, ['auto', 'hide'], d.showLabels),
    labelSize: oneOf(r.labelSize, ['sm', 'md', 'lg'], d.labelSize),
    background: oneOf(r.background, ['dark', 'black', 'aurora'], d.background),
    haptics: bool('haptics'), accent: hex(r.accent, d.accent), youtubeOpened: bool('youtubeOpened'),
    adaptive: bool('adaptive'), autoAspect: bool('autoAspect'),
    lanEnabled: bool('lanEnabled'),
    lanKey: /^[0-9a-f]{8}$/.test(r.lanKey || '') ? r.lanKey : genKey(),
    weatherName: str(r.weatherName, 80),
    weatherLat: num(r.weatherLat, -90, 90, null), weatherLon: num(r.weatherLon, -180, 180, null),
    units: oneOf(r.units, ['c', 'f'], d.units),
    lhmUrl: /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(r.lhmUrl || '') ? str(r.lhmUrl, 200) : d.lhmUrl,
    socialIntervalMin: int(r.socialIntervalMin, 1, 240, d.socialIntervalMin),
    screenW: int(r.screenW, 0, 10000, 0), screenH: int(r.screenH, 0, 10000, 0),
    speakerOn: bool('speakerOn'), speakerLatency: oneOf(r.speakerLatency, SPEAKER_LATENCY, d.speakerLatency), speakerVolume: int(r.speakerVolume, 0, 100, d.speakerVolume), speakerMutePc: r.speakerMutePc === undefined ? d.speakerMutePc : bool('speakerMutePc'), pcMutedByApp: bool('pcMutedByApp'), speakerSwipeAll: r.speakerSwipeAll === undefined ? d.speakerSwipeAll : bool('speakerSwipeAll'), autoOffLock: bool('autoOffLock'), mediaSource: oneOf(r.mediaSource, ['auto', 'windows', 'spotify'], d.mediaSource),
    webcamOn: bool('webcamOn'), webcamFacing: oneOf(r.webcamFacing, ['environment', 'user'], d.webcamFacing), webcamDeviceId: str(r.webcamDeviceId, 160), webcamRes: oneOf(r.webcamRes, ['360p', '480p', '720p', '1080p'], d.webcamRes), webcamFps: oneOf(Number(r.webcamFps), [15, 24, 30], d.webcamFps), webcamQuality: int(r.webcamQuality, 40, 95, d.webcamQuality), webcamMirror: bool('webcamMirror'),
    webcamRotate: oneOf(Number(r.webcamRotate), [0, 90, 180, 270], d.webcamRotate),
    webcamFlipH: r.webcamFlipH === undefined ? bool('webcamMirror') : bool('webcamFlipH'),
    webcamFlipV: bool('webcamFlipV'),
    webcamZoom: int(r.webcamZoom, 100, 300, d.webcamZoom),
    webcamCropW: int(r.webcamCropW, 30, 100, d.webcamCropW),
    webcamCropH: int(r.webcamCropH, 30, 100, d.webcamCropH),
    webcamPanX: int(r.webcamPanX, -100, 100, d.webcamPanX),
    webcamPanY: int(r.webcamPanY, -100, 100, d.webcamPanY),
    pcShutdownMode: oneOf(r.pcShutdownMode, ['max_battery', 'screen_off', 'shutdown'], d.pcShutdownMode),
    autoManagePhone: r.autoManagePhone === undefined ? d.autoManagePhone : bool('autoManagePhone'),
    powerSavedByApp: bool('powerSavedByApp'),
    prevLowPower: str(r.prevLowPower, 16),
    prevLowPowerSticky: str(r.prevLowPowerSticky, 16),
    prevStayOn: str(r.prevStayOn, 16),
    spotifyOn: bool('spotifyOn'), spotifyClientId: str(r.spotifyClientId, 64).trim(), discordOn: bool('discordOn'), discordClientId: str(r.discordClientId, 32).replace(/\D/g, ''),
    deckOff: bool('deckOff'), offSeconds: int(r.offSeconds, 1, 30, d.offSeconds), offSleepScreen: r.offSleepScreen === undefined ? d.offSleepScreen : bool('offSleepScreen'),
    obsHost: str(r.obsHost, 80) || d.obsHost, obsPort: int(r.obsPort, 1, 65535, d.obsPort), nightOn: bool('nightOn'),
    nightFrom: int(r.nightFrom, 0, 23, d.nightFrom), nightTo: int(r.nightTo, 0, 23, d.nightTo), nightDim: int(r.nightDim, 10, 90, d.nightDim),
    autoRotate: bool('autoRotate'), rotateSec: int(r.rotateSec, 3, 3600, d.rotateSec), rotateFx: oneOf(r.rotateFx, ROTATE_FX, d.rotateFx),
    rotatePauseSec: int(r.rotatePauseSec, 3, 600, d.rotatePauseSec), rotateIdleSec: int(r.rotateIdleSec, 0, 3600, d.rotateIdleSec),
    miniX: num(r.miniX, -10000, 10000, null), miniY: num(r.miniY, -10000, 10000, null),
    miniW: int(r.miniW, 220, 2400, d.miniW), miniH: int(r.miniH, 180, 1600, d.miniH),
    miniOnTop: r.miniOnTop === undefined ? d.miniOnTop : bool('miniOnTop'),
    miniDensity: oneOf(r.miniDensity, ['compact', 'spacious'], d.miniDensity),
    miniAutoStart: bool('miniAutoStart')
  };
}

function sanitizeAction(a, inMacro) {
  const r = a && typeof a === 'object' ? a : {};
  let type = oneOf(r.type, ACTION_TYPES, 'none');
  if (inMacro && (type === 'macro' || type === 'page')) type = 'none';
  switch (type) {
    case 'app': return { type, path: str(r.path, 600), args: str(r.args, 600) };
    case 'url': return { type, url: str(r.url, 1000) };
    case 'hotkey': return { type, keys: str(r.keys, 80) };
    case 'text': return { type, text: str(r.text, 3000), enter: !!r.enter };
    case 'media': return { type, key: oneOf(r.key, ['playpause', 'next', 'prev', 'stop', 'volup', 'voldown', 'mute'], 'playpause') };
    case 'system': return { type, cmd: str(r.cmd, 40) };
    case 'command': return { type, command: str(r.command, 1000) };
    case 'page': return { type, page: str(r.page, 40) };
    case 'webhook': return { type, url: str(r.url, 1000), method: oneOf(r.method, ['GET', 'POST'], 'GET'), body: str(r.body, 2000) };
    case 'obs': return { type, cmd: oneOf(r.cmd, OBS_CMDS, 'record'), arg: str(r.arg, 120) };
    case 'macro': return { type, steps: Array.isArray(r.steps) ? r.steps.slice(0, 12).map((st) => ({ action: sanitizeAction(st && st.action, true), wait: int(st && st.wait, 0, 30000, 300) })).filter((st) => st.action.type !== 'none') : [] };
    default: return { type: 'none' };
  }
}

function sanitizeIcon(i) {
  const r = i && typeof i === 'object' ? i : {};
  const type = oneOf(r.type, ICON_TYPES, 'glyph');
  if (type === 'image') {
    const v = str(r.value, MAX_IMG * 1.4);
    if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= MAX_IMG * 1.4) return { type, value: v };
    return { type: 'glyph', value: 'grid' };
  }
  if (type === 'emoji') return { type, value: Array.from(str(r.value, 16)).slice(0, 4).join('') || '⭐' };
  return { type, value: str(r.value, 30) || 'grid' };
}

function sanitizeButton(b) {
  if (!b || typeof b !== 'object') return null;
  return {
    id: str(b.id, 30) || uid('b'), label: str(b.label, 40), showLabel: b.showLabel !== false,
    color: hex(b.color, '#0A84FF'), icon: sanitizeIcon(b.icon), action: sanitizeAction(b.action), confirm: !!b.confirm,
    toggle: !!b.toggle, label2: str(b.label2, 40), color2: hex(b.color2, '#30D158'),
    action2: sanitizeAction(b.action2, true), protect: !!b.protect
  };
}

function fitButtons(list, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(sanitizeButton(list && list[i]));
  return out;
}

// ---- opções das páginas especiais ----
function sanitizeWidget(w) {
  const r = w && typeof w === 'object' ? w : {};
  const o = r.o && typeof r.o === 'object' ? r.o : {};
  return {
    id: str(r.id, 30) || uid('w'), type: oneOf(r.type, WIDGET_TYPES, 'clock'), size: oneOf(r.size, WIDGET_SIZES, 's'),
    o: {
      label: str(o.label, 40), text: str(o.text, 200), target: /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(o.target || '') ? o.target : '',
      accountId: str(o.accountId, 30), tz: str(o.tz, 60), color: hex(o.color, ''),
      list: Array.isArray(o.list) ? o.list.slice(0, 20).map((x) => str(x, 140)).filter(Boolean) : [],
      minutes: int(o.minutes, 1, 180, 25)
    }
  };
}

function sanitizeOpts(type, raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  switch (type) {
    case 'clock': return {
      template: oneOf(r.template, CLOCK_TEMPLATES, 'neon'), h24: r.h24 !== false, seconds: r.seconds !== false, date: r.date !== false,
      color: hex(r.color, '#22D3EE'), tz: str(r.tz, 60),
      zones: Array.isArray(r.zones) ? r.zones.slice(0, 4).map((z) => str(z, 60)).filter(Boolean) : ['America/Sao_Paulo', 'America/New_York', 'Europe/London', 'Asia/Tokyo']
    };
    case 'weather': return { details: r.details !== false, hourly: r.hourly !== false };
    case 'forecast': return { layout: oneOf(r.layout, ['cards', 'list', 'chart'], 'cards'), days: int(r.days, 3, 7, 7) };
    case 'hardware': {
      const m = Array.isArray(r.metrics) ? r.metrics.filter((x) => HW_METRICS.includes(x)).slice(0, 12) : [];
      return { template: oneOf(r.template, HW_TEMPLATES, 'rings'), metrics: m.length ? m : ['cpu', 'gpu', 'ram', 'gpuTemp', 'netDown', 'netUp'], accent: hex(r.accent, '#30D158'), drive: str(r.drive, 3), gpu: gpuSel(r.gpu) };
    }
    case 'social': return {
      template: oneOf(r.template, SOCIAL_TEMPLATES, 'cards'), rotateSec: int(r.rotateSec, 3, 120, 8), delta: r.delta !== false,
      accounts: Array.isArray(r.accounts) ? r.accounts.slice(0, 20).map((x) => str(x, 30)).filter(Boolean) : []
    };
    case 'widgets': return { widgets: Array.isArray(r.widgets) ? r.widgets.slice(0, 16).map(sanitizeWidget) : [], accent: hex(r.accent, '#0A84FF'), cols: int(r.cols, 0, 6, 0) };
    case 'nowplaying': return { template: oneOf(r.template, ['cover', 'compact'], 'cover'), accent: hex(r.accent, '#1DB954'), blur: r.blur !== false };
    case 'audio': return { template: oneOf(r.template, ['bars', 'mirror', 'ring', 'wave'], 'bars'), accent: hex(r.accent, '#22D3EE'), rainbow: !!r.rainbow, peaks: r.peaks !== false, sensitivity: int(r.sensitivity, 1, 10, 6) };
    case 'discord': return { accent: hex(r.accent, '#5865F2') };
    case 'video': { const u = str(r.url, 300).trim(); return { url: YT.parse(u) ? u : '', follow: r.follow !== false, mute: r.mute !== false, loop: r.loop !== false, dim: int(r.dim, 0, 80, 25), clock: oneOf(r.clock, ['none', 'time', 'timedate'], 'none'), fit: oneOf(r.fit, ['cover', 'contain'], 'cover'), ratio: oneOf(r.ratio, ['auto', '16:9', '18:9', '19.5:9', '20:9', '21:9', '4:3'], 'auto') }; }
    case 'speaker': return { template: oneOf(r.template, ['duo', 'single', 'club'], 'duo'), accent: hex(r.accent, '#22D3EE'), rainbow: !!r.rainbow, sensitivity: int(r.sensitivity, 1, 10, 6) };
    default: return {};
  }
}

function sanitizePages(raw, n) {
  const arr = Array.isArray(raw) ? raw.slice(0, 16) : [];
  const seen = new Set();
  const pages = arr.map((p, i) => {
    let id = str(p && p.id, 30) || uid('p');
    if (seen.has(id)) id = uid('p');
    seen.add(id);
    const type = oneOf(p && p.type, PAGE_TYPES, 'buttons');
    const base = { id, name: str(p && p.name, 30) || ('Página ' + (i + 1)), type,
      auto: p && typeof p.auto === 'boolean' ? p.auto : true, hidden: !!(p && p.hidden), hideInAuto: !!(p && p.hideInAuto), secs: int(p && p.secs, 0, 3600, 0) };
    if (type === 'buttons') base.buttons = fitButtons(p && p.buttons, n);
    else base.opts = sanitizeOpts(type, p && p.opts);
    return base;
  });
  if (!pages.length) pages.push({ id: uid('p'), name: 'Principal', type: 'buttons', buttons: fitButtons([], n) });
  return pages;
}

function sanitizeSocial(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set();
  const accounts = (Array.isArray(r.accounts) ? r.accounts : []).slice(0, 30).map((a) => {
    const x = a && typeof a === 'object' ? a : {};
    const platform = PLATFORM_BY_ID[x.platform] ? x.platform : 'manual';
    let id = str(x.id, 30) || uid('s'); if (seen.has(id)) id = uid('s'); seen.add(id);
    const icon = sanitizeIcon(x.icon && x.icon.type === 'image' ? x.icon : null);
    return {
      id, platform, handle: str(x.handle, 120), label: str(x.label, 40), color: hex(x.color, PLATFORM_BY_ID[platform].color),
      goal: num(x.goal, 0, 1e12, 0) || 0, manualValue: num(x.manualValue, 0, 1e13, null),
      customUrl: /^https?:\/\//i.test(x.customUrl || '') ? str(x.customUrl, 500) : '', customPath: str(x.customPath, 120),
      icon: icon.type === 'image' ? icon : null
    };
  });
  return { accounts };
}

function mk(label, color, glyph, action) {
  return { id: uid('b'), label, showLabel: true, color, icon: { type: 'glyph', value: glyph }, action, confirm: false };
}

function defaultPages(n) {
  const b = [
    mk('Anterior', '#5E5CE6', 'prev', { type: 'media', key: 'prev' }),
    mk('Play', '#30D158', 'playpause', { type: 'media', key: 'playpause' }),
    mk('Próxima', '#5E5CE6', 'next', { type: 'media', key: 'next' }),
    mk('Vol −', '#FF9F0A', 'voldown', { type: 'media', key: 'voldown' }),
    mk('Vol +', '#FF9F0A', 'volup', { type: 'media', key: 'volup' }),
    mk('Mudo', '#FF453A', 'mute', { type: 'media', key: 'mute' }),
    mk('Captura', '#0A84FF', 'screenshot', { type: 'hotkey', keys: 'win+shift+s' }),
    mk('Desktop', '#64D2FF', 'monitor', { type: 'hotkey', keys: 'win+d' }),
    mk('Bloquear', '#8E8E93', 'lock', { type: 'system', cmd: 'lock' }),
    mk('Calculadora', '#3A3A3C', 'calc', { type: 'system', cmd: 'calc' }),
    mk('Tarefas', '#BF5AF2', 'cpu', { type: 'system', cmd: 'taskmgr' }),
    mk('Explorer', '#FFD60A', 'folder', { type: 'system', cmd: 'explorer' }),
    mk('YouTube', '#FF375F', 'play', { type: 'url', url: 'https://www.youtube.com' })
  ];
  return [{ id: uid('p'), name: 'Principal', type: 'buttons', buttons: fitButtons(b, n) }];
}

// ---- placa ESP32 (CYD 2.8") ----
const ESP_PAGE_TYPES = ['buttons', 'apps', 'clock', 'weather', 'hardware', 'storage', 'media', 'spotify', 'discord', 'mixer', 'net', 'battery', 'dash', 'notes'];
const ESP_THEMES = ['dark', 'light', 'neon', 'retro', 'ocean', 'sunset'];
const ESP_TILES = ['auto', 'solid', 'gradient', 'outline'];
const ESP_SIZES = ['sm', 'md', 'lg'];
const ESP_STATUS = ['time', 'page', 'cpu', 'ram', 'link', 'weather', 'date', 'none'];
const ESP_STATES = ['', 'discord.mute', 'discord.deaf', 'media.playing', 'obs.recording', 'obs.streaming'];
const ESP_HW = ['cpu', 'gpu', 'ram', 'vram', 'cpuTemp', 'gpuTemp', 'netDown', 'netUp', 'cpuClk', 'gpuClk', 'gpuPower', 'gpuFan', 'ramGb', 'cores', 'uptime'];
// alertas: medidas que podem disparar (valor bruto do monitor de hardware)
const ESP_ALERT_METRICS = ['cpuTemp', 'gpuTemp', 'cpu', 'gpu', 'ram', 'vram', 'gpuPower'];
const ESP_GESTURES = ['up', 'down', 'double'];
// Painel: modelos de divisão da tela e o que cada espaço mostra
const ESP_DASH_LAYOUTS = { quad: 4, left: 3, top: 3, cols3: 3, six: 6 };
const ESP_DASH_WIDGETS = ['none', 'clock', 'weather', 'media', 'discord', 'cpu', 'gpu', 'ram', 'vram', 'cpuTemp', 'gpuTemp', 'netDown', 'netUp', 'cpuClk', 'gpuClk', 'gpuPower', 'gpuFan', 'ramGb', 'uptime'];
const ESP_DASH_DEFAULT = ['clock', 'weather', 'cpu', 'media', 'ram', 'gpu'];

function bool(v, d) { return typeof v === 'boolean' ? v : d; }
function sanitizeEspButton(b) {
  const base = sanitizeButton(b); if (!base) return null;
  const s = b.style && typeof b.style === 'object' ? b.style : {};
  base.stateFrom = oneOf(b.stateFrom, ESP_STATES, '');
  base.icon2 = str(b.icon2, 30);
  base.style = { tile: oneOf(s.tile, ESP_TILES, 'auto'), iconSize: oneOf(s.iconSize, ESP_SIZES, ''), labelSize: oneOf(s.labelSize, ESP_SIZES, ''), textColor: hex(s.textColor, ''), iconColor: hex(s.iconColor, ''), fill: oneOf(s.fill, ['on', 'off'], ''), radius: int(s.radius, -1, 40, -1) };
  return base;
}
function espSlots(p, grid) {
  const o = p.opts || {};
  if (p.type === 'apps') return (o.cols || 4) * (o.rows || 2);
  return (o.cols || grid.cols) * (o.rows || grid.rows);
}
function sanitizeEspOpts(type, raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  switch (type) {
    // back/autoBack: só valem quando a página é uma pasta (oculta)
    case 'buttons': return { cols: int(r.cols, 0, 5, 0), rows: int(r.rows, 0, 4, 0), back: bool(r.back, true), autoBack: bool(r.autoBack, false) };
    case 'apps': return { cols: int(r.cols, 1, 5, 4), rows: int(r.rows, 1, 4, 2), back: bool(r.back, true), autoBack: bool(r.autoBack, false), fill: bool(r.fill, false), radius: int(r.radius, -1, 40, -1), labels: bool(r.labels, true) };
    case 'dash': {
      const src = Array.isArray(r.slots) ? r.slots : [];
      const slots = ESP_DASH_DEFAULT.map((d, i) => (i < src.length ? oneOf(src[i], ESP_DASH_WIDGETS, d) : d));
      return { layout: oneOf(r.layout, Object.keys(ESP_DASH_LAYOUTS), 'quad'), slots, links: bool(r.links, true) };
    }
    case 'clock': return { template: oneOf(r.template, ['big', 'minimal', 'weather'], 'big'), h24: bool(r.h24, true), seconds: bool(r.seconds, false), date: bool(r.date, true), color: hex(r.color, '') };
    case 'weather': return { mode: oneOf(r.mode, ['hourly', 'daily'], 'hourly') };
    case 'hardware': { const m = Array.isArray(r.metrics) ? r.metrics.filter((x) => ESP_HW.includes(x)).slice(0, 6) : []; return { template: oneOf(r.template, ['bars', 'graphs', 'big'], 'bars'), metrics: m.length ? m : ['cpu', 'gpu', 'ram', 'cpuTemp'], mono: !!r.mono, gpu: gpuSel(r.gpu) }; }
    case 'net': return { unit: oneOf(r.unit, ['bits', 'bytes'], 'bits'), auto: int(r.auto, 0, 1440, 0) };
    case 'storage': { const seen = new Set(); const d = Array.isArray(r.drives) ? r.drives.map((x) => str(x, 1).toUpperCase()).filter((x) => /^[A-Z]$/.test(x) && !seen.has(x) && seen.add(x)).slice(0, 6) : []; return { template: oneOf(r.template, ['bars', 'graphs', 'big'], 'bars'), drives: d, mono: !!r.mono }; }
    case 'mixer': return { count: int(r.count, 2, 6, 5), apps: Array.isArray(r.apps) ? r.apps.slice(0, 6).map((x) => str(x, 60).toLowerCase()).filter(Boolean) : [] };
    case 'notes': return { title: str(r.title, 40), text: str(r.text, NOTE_MAX), size: oneOf(r.size, ['sm', 'md', 'lg', 'xl'], 'md'), align: oneOf(r.align, ['left', 'center'], 'left'), color: hex(r.color, '') };
    default: return {};
  }
}
function sanitizeEspPages(raw, grid) {
  const arr = Array.isArray(raw) ? raw.slice(0, 12) : []; const seen = new Set();
  return arr.map((p, i) => {
    let id = str(p && p.id, 30) || uid('e'); if (seen.has(id)) id = uid('e'); seen.add(id);
    const type = oneOf(p && p.type === 'ping' ? 'net' : p && p.type, ESP_PAGE_TYPES, 'buttons'); // a antiga página de Ping virou Rede
    let name = str(p && p.name, 24) || ('Página ' + (i + 1)); if (p && p.type === 'ping' && /^ping/i.test(name)) name = 'Rede';
    const out = { id, name, type, hidden: !!(p && p.hidden), bg: hex(p && p.bg, ''), opts: sanitizeEspOpts(type, p && p.opts) };
    if (type === 'buttons' || type === 'apps') { const n = espSlots(out, grid); out.buttons = []; for (let k = 0; k < n; k++) out.buttons.push(sanitizeEspButton(p && p.buttons && p.buttons[k])); }
    return out;
  });
}
function defaultEspPages(grid) {
  const n = grid.cols * grid.rows;
  const b = [
    mk('Anterior', '#5E5CE6', 'prev', { type: 'media', key: 'prev' }), Object.assign(mk('Play', '#30D158', 'play', { type: 'media', key: 'playpause' }), { stateFrom: 'media.playing', icon2: 'pause', label2: 'Pausar', color2: '#FF9F0A' }),
    mk('Próxima', '#5E5CE6', 'next', { type: 'media', key: 'next' }), mk('Mudo', '#FF453A', 'mute', { type: 'media', key: 'mute' }),
    mk('Vol −', '#FF9F0A', 'voldown', { type: 'media', key: 'voldown' }), mk('Vol +', '#FF9F0A', 'volup', { type: 'media', key: 'volup' }),
    mk('Captura', '#0A84FF', 'screenshot', { type: 'hotkey', keys: 'win+shift+s' }), mk('Desktop', '#64D2FF', 'monitor', { type: 'hotkey', keys: 'win+d' }),
    mk('Bloquear', '#8E8E93', 'lock', { type: 'system', cmd: 'lock' }), mk('Tarefas', '#BF5AF2', 'cpu', { type: 'system', cmd: 'taskmgr' }),
    mk('Explorer', '#FFD60A', 'folder', { type: 'system', cmd: 'explorer' }), mk('Calc', '#3A3A3C', 'calc', { type: 'system', cmd: 'calc' })
  ].slice(0, n);
  return [
    { id: uid('e'), name: 'Principal', type: 'buttons', opts: {}, buttons: b },
    { id: uid('e'), name: 'Relógio', type: 'clock', opts: { template: 'weather' } },
    { id: uid('e'), name: 'Hardware', type: 'hardware', opts: {} },
    { id: uid('e'), name: 'Tocando agora', type: 'media', opts: {} }
  ];
}
function sanitizeEsp(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const o = (k) => (r[k] && typeof r[k] === 'object' ? r[k] : {});
  const g = o('grid'); const st = o('style'); const ss = o('status'); const bd = o('board'); const nt = bd.night && typeof bd.night === 'object' ? bd.night : {};
  const sv = o('saver'); const ge = o('gestures'); const wf = o('wifi'); const off = o('offline'); const al = o('alerts'); const it = o('intro'); const sp = o('susp');
  // agenda de brilho: horários em minutos do dia; sem agenda salva, o antigo modo noturno vira o primeiro horário
  const sc = bd.sched && typeof bd.sched === 'object' ? bd.sched : (nt.on ? { on: true, items: [{ from: int(nt.from, 0, 23, 22) * 60, to: int(nt.to, 0, 23, 7) * 60, level: int(nt.level, 1, 100, 15), days: 127 }] } : {});
  const sched = { on: bool(sc.on, false), items: (Array.isArray(sc.items) ? sc.items : []).slice(0, 6).map((x) => (x && typeof x === 'object' ? x : {}))
    .map((x) => ({ from: int(x.from, 0, 1439, 1320), to: int(x.to, 0, 1439, 420), level: int(x.level, 1, 100, 15), days: int(x.days, 1, 127, 127) })) };
  const grid = { cols: int(g.cols, 1, 5, 4), rows: int(g.rows, 1, 4, 3) };
  const gestures = {}; for (const k of ESP_GESTURES) gestures[k] = ge[k] && (ge[k].type === 'menu' || ge[k].type === 'sleep') ? { type: ge[k].type } : sanitizeAction(ge[k]);
  // o menu de páginas é novo: quem não usava o deslizar para cima passa a abrir o menu com ele (só na primeira vez)
  if (!r.menu && gestures.up.type === 'none') gestures.up = { type: 'menu' };
  return {
    enabled: bool(r.enabled, true), transport: oneOf(r.transport, ['auto', 'serial', 'wifi'], 'auto'), port: str(r.port, 20),
    wifi: { on: bool(wf.on, false), ssid: str(wf.ssid, 32), tcpPort: int(wf.tcpPort, 1024, 65000, 47801) },
    grid, theme: oneOf(r.theme, ESP_THEMES, 'dark'),
    style: { accent: hex(st.accent, ''), bg: hex(st.bg, ''), bg2: hex(st.bg2, ''), text: hex(st.text, ''), tile: oneOf(st.tile, ESP_TILES, 'auto'), radius: int(st.radius, -1, 24, -1), iconSize: oneOf(st.iconSize, ESP_SIZES, 'md'), labelSize: oneOf(st.labelSize, ESP_SIZES, 'md'), labels: bool(st.labels, true), dots: bool(st.dots, true) },
    status: { on: bool(ss.on, true), left: oneOf(ss.left, ESP_STATUS, 'time'), center: oneOf(ss.center, ESP_STATUS, 'page'), right: oneOf(ss.right, ESP_STATUS, 'cpu') },
    transition: oneOf(r.transition, ['slide', 'fade', 'none'], 'slide'),
    board: { brightness: int(bd.brightness, 5, 100, 80), ldr: bool(bd.ldr, false), led: bool(bd.led, true), ledLevel: int(bd.ledLevel, 1, 100, 100), click: bool(bd.click, true), volume: int(bd.volume, 0, 100, 40), rotate: bool(bd.rotate, false), sched },
    alerts: { on: bool(al.on, true), items: (Array.isArray(al.items) ? al.items : []).slice(0, 8).filter((x) => x && typeof x === 'object').map((x) => ({
      id: str(x.id, 20) || uid('a'), metric: oneOf(x.metric, ESP_ALERT_METRICS, 'cpuTemp'), op: oneOf(x.op, ['>', '<'], '>'), value: int(x.value, 0, 1000, 85), secs: int(x.secs, 0, 600, 10),
      led: bool(x.led, true), color: hex(x.color, '#FF453A') || '#FF453A', beep: bool(x.beep, true), toast: bool(x.toast, true), page: str(x.page, 30) })) },
    saver: { on: bool(sv.on, true), after: int(sv.after, 1, 240, 5), mode: oneOf(sv.mode, ['clock', 'dim', 'off'], 'clock'),
      clock: oneOf(sv.clock, ['digital', 'seconds', 'analog', 'minimal'], 'digital'), h24: bool(sv.h24, true),
      color: oneOf(sv.color, ['accent', 'white', 'soft', 'custom'], 'accent'), custom: hex(sv.custom, '#22D3EE'),
      date: bool(sv.date, true), temp: bool(sv.temp, false), move: oneOf(sv.move === false ? 'off' : sv.move, ['off', 'jump', 'bounce'], 'jump'), speed: int(sv.speed, 1, 10, 4), hue: bool(sv.hue, false), level: int(sv.level, 1, 100, 40) },
    // abertura: o vídeo convertido fica em intro.bin (pasta da placa); aqui só as opções e o resumo
    intro: { on: bool(it.on, true), boot: bool(it.boot, true), pc: bool(it.pc, false), name: str(it.name, 80), frames: int(it.frames, 0, 1000, 0), fps: int(it.fps, 5, 30, 12), kb: int(it.kb, 0, 4096, 0),
      fit: oneOf(it.fit, ['cover', 'contain'], 'cover') },
    // vídeo de descanso (como o vídeo de suspensão do Steam Deck): em susp.bin; toca quando a tela de descanso começa
    susp: { on: bool(sp.on, true), loop: bool(sp.loop, false), name: str(sp.name, 80), frames: int(sp.frames, 0, 1000, 0), fps: int(sp.fps, 5, 30, 12), kb: int(sp.kb, 0, 4096, 0),
      fit: oneOf(sp.fit, ['cover', 'contain'], 'cover') },
    gestures, menu: { tap: bool(o('menu').tap, true) },
    profiles: Array.isArray(r.profiles) ? r.profiles.slice(0, 20).map((p) => ({ exe: str(p && p.exe, 80).toLowerCase().trim(), page: str(p && p.page, 30) })).filter((p) => p.exe && p.page) : [],
    profileBack: bool(r.profileBack, true),
    offline: { on: bool(off.on, true), clock: oneOf(off.clock, ['digital', 'analog'], 'digital'), forecast: bool(off.forecast, true), since: bool(off.since, true),
      wake: bool(off.wake, true), mac: mac(off.mac), saver: bool(off.saver, true) },
    pages: Array.isArray(r.pages) && r.pages.length ? sanitizeEspPages(r.pages, grid) : sanitizeEspPages(defaultEspPages(grid), grid)
  };
}
// a grade mudou: reposiciona os botões das páginas que usam a grade geral, mantendo linha/coluna
function regridEsp(oldEsp, esp) {
  const a = oldEsp.grid; const b = esp.grid;
  if (a.cols === b.cols && a.rows === b.rows) return esp;
  esp.pages = esp.pages.map((p) => {
    if (p.type !== 'buttons' || (p.opts && (p.opts.cols || p.opts.rows))) return p;
    const nb = new Array(b.cols * b.rows).fill(null);
    for (let r = 0; r < Math.min(a.rows, b.rows); r++) for (let c = 0; c < Math.min(a.cols, b.cols); c++) nb[r * b.cols + c] = (p.buttons || [])[r * a.cols + c] || null;
    return Object.assign({}, p, { buttons: nb });
  });
  return esp;
}

function sanitizeConfig(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const settings = sanitizeSettings(r.settings);
  const n = settings.cols * settings.rows;
  const pages = Array.isArray(r.pages) && r.pages.length ? sanitizePages(r.pages, n) : defaultPages(n);
  return { version: 2, settings, pages, social: sanitizeSocial(r.social), esp32: sanitizeEsp(r.esp32) };
}

class Store {
  constructor(file) { this.file = file; this.cfg = null; this._timer = null; }
  load() {
    let raw = null;
    try { raw = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { /* primeira execução */ }
    if (raw) { try { fs.copyFileSync(this.file, this.file + '.bak'); } catch (_) { /* */ } }
    this.cfg = sanitizeConfig(raw);
    this.saveNow();
    return this.cfg;
  }
  get() { return this.cfg; }
  setPages(pages) {
    this.cfg.pages = sanitizePages(pages, this.cfg.settings.cols * this.cfg.settings.rows);
    this.saveSoon();
    return this.cfg;
  }
  setSocial(social) { this.cfg.social = sanitizeSocial(social); this.saveSoon(); return this.cfg; }
  // Atualiza configurações; se a grade mudou, reajusta as páginas de botões preservando posições (linha/coluna).
  setSettings(patch) {
    const old = this.cfg.settings;
    const merged = sanitizeSettings(Object.assign({}, old, patch));
    if (merged.cols !== old.cols || merged.rows !== old.rows) {
      this.cfg.pages = this.cfg.pages.map((p) => {
        if (p.type !== 'buttons') return p;
        const nb = new Array(merged.cols * merged.rows).fill(null);
        for (let r = 0; r < Math.min(old.rows, merged.rows); r++) {
          for (let c = 0; c < Math.min(old.cols, merged.cols); c++) nb[r * merged.cols + c] = p.buttons[r * old.cols + c] || null;
        }
        return Object.assign({}, p, { buttons: nb });
      });
    }
    this.cfg.settings = merged;
    this.saveSoon();
    return this.cfg;
  }
  replace(raw) { this.cfg = sanitizeConfig(Object.assign({ esp32: this.cfg && this.cfg.esp32 }, raw)); this.saveSoon(); return this.cfg; }
  // placa ESP32: grava a seção inteira (a grade nova reposiciona os botões)
  setEsp(raw) {
    const old = this.cfg.esp32;
    const r = Object.assign({}, raw);
    const grid = sanitizeEsp({ grid: r.grid, pages: [{}] }).grid;
    if (Array.isArray(r.pages)) r.pages = regridEsp(old, { grid, pages: r.pages.map((p) => Object.assign({}, p, { buttons: p && p.buttons ? p.buttons.slice() : p && p.buttons })) }).pages;
    this.cfg.esp32 = sanitizeEsp(r);
    this.saveSoon();
    return this.cfg.esp32;
  }
  saveSoon() { clearTimeout(this._timer); this._timer = setTimeout(() => this.saveNow(), 250); }
  saveNow() {
    clearTimeout(this._timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.cfg, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) { /* mantém em memória */ }
  }
}

module.exports = {
  Store, sanitizeConfig, sanitizeSettings, sanitizeEsp, sanitizeEspButton, ESP_PAGE_TYPES, ESP_HW, ESP_DASH_LAYOUTS, ESP_DASH_WIDGETS, ESP_ALERT_METRICS, sanitizePages, sanitizeButton, sanitizeAction, sanitizeSocial, sanitizeOpts, defaultPages, DEFAULT_SETTINGS, uid,
  PAGE_TYPES, ICON_STYLES, SHAPES, CLOCK_TEMPLATES, HW_TEMPLATES, HW_METRICS, SOCIAL_TEMPLATES, WIDGET_TYPES, WIDGET_SIZES
};
