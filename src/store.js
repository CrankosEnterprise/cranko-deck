'use strict';
// Configuração do Cranko Deck (v2): leitura, validação, migração e gravação segura
const YT = require('../shared/youtube-url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PLATFORM_BY_ID } = require('../shared/platforms');

const MAX_IMG = 450 * 1024;
const ACTION_TYPES = ['none', 'app', 'url', 'hotkey', 'text', 'media', 'system', 'command', 'page', 'webhook', 'obs', 'macro'];
const OBS_CMDS = ['scene', 'record', 'stream', 'replay', 'virtualcam', 'mute'];
const ICON_TYPES = ['glyph', 'emoji', 'image'];
const PAGE_TYPES = ['buttons', 'clock', 'weather', 'forecast', 'hardware', 'social', 'widgets', 'nowplaying', 'audio', 'discord', 'video', 'speaker'];
const ICON_STYLES = ['glossy', 'flat', 'glass', 'neon', 'outline', 'aurora', 'minimal', 'retro', 'soft', 'cyber', 'pastel', 'mono'];
const SHAPES = ['squircle', 'circle', 'rounded', 'square'];
const CLOCK_TEMPLATES = ['neon', 'flip', 'analog', 'minimal', 'matrix', 'world'];
const HW_TEMPLATES = ['rings', 'bars', 'graphs', 'hud', 'compact'];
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
  obsHost: '127.0.0.1', obsPort: 4455, nightOn: false, nightFrom: 22, nightTo: 7, nightDim: 35,
  autoRotate: false, rotateSec: 15, rotateFx: 'fade', rotatePauseSec: 20, rotateIdleSec: 60
};

function uid(prefix) { return prefix + crypto.randomBytes(5).toString('hex'); }
function str(v, max) { return typeof v === 'string' ? v.slice(0, max == null ? 500 : max) : ''; }
function oneOf(v, list, def) { return list.includes(v) ? v : def; }
function int(v, min, max, def) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; }
function num(v, min, max, def) { const n = Number(v); return Number.isFinite(n) && v !== null && v !== '' ? Math.min(max, Math.max(min, n)) : def; }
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
    spotifyOn: bool('spotifyOn'), spotifyClientId: str(r.spotifyClientId, 64).trim(), discordOn: bool('discordOn'), discordClientId: str(r.discordClientId, 32).replace(/\D/g, ''),
    deckOff: bool('deckOff'), offSeconds: int(r.offSeconds, 1, 30, d.offSeconds), offSleepScreen: r.offSleepScreen === undefined ? d.offSleepScreen : bool('offSleepScreen'),
    obsHost: str(r.obsHost, 80) || d.obsHost, obsPort: int(r.obsPort, 1, 65535, d.obsPort), nightOn: bool('nightOn'),
    nightFrom: int(r.nightFrom, 0, 23, d.nightFrom), nightTo: int(r.nightTo, 0, 23, d.nightTo), nightDim: int(r.nightDim, 10, 90, d.nightDim),
    autoRotate: bool('autoRotate'), rotateSec: int(r.rotateSec, 3, 3600, d.rotateSec), rotateFx: oneOf(r.rotateFx, ROTATE_FX, d.rotateFx),
    rotatePauseSec: int(r.rotatePauseSec, 3, 600, d.rotatePauseSec), rotateIdleSec: int(r.rotateIdleSec, 0, 3600, d.rotateIdleSec)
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
      return { template: oneOf(r.template, HW_TEMPLATES, 'rings'), metrics: m.length ? m : ['cpu', 'gpu', 'ram', 'gpuTemp', 'netDown', 'netUp'], accent: hex(r.accent, '#30D158'), drive: str(r.drive, 3) };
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
      auto: p && typeof p.auto === 'boolean' ? p.auto : true, hidden: !!(p && p.hidden), secs: int(p && p.secs, 0, 3600, 0) };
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

function sanitizeConfig(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const settings = sanitizeSettings(r.settings);
  const n = settings.cols * settings.rows;
  const pages = Array.isArray(r.pages) && r.pages.length ? sanitizePages(r.pages, n) : defaultPages(n);
  return { version: 2, settings, pages, social: sanitizeSocial(r.social) };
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
  replace(raw) { this.cfg = sanitizeConfig(raw); this.saveSoon(); return this.cfg; }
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
  Store, sanitizeConfig, sanitizeSettings, sanitizePages, sanitizeButton, sanitizeAction, sanitizeSocial, sanitizeOpts, defaultPages, DEFAULT_SETTINGS, uid,
  PAGE_TYPES, ICON_STYLES, SHAPES, CLOCK_TEMPLATES, HW_TEMPLATES, HW_METRICS, SOCIAL_TEMPLATES, WIDGET_TYPES, WIDGET_SIZES
};
