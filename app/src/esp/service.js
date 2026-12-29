'use strict';
// Serviço da placa ESP32 no processo principal: valores ao vivo, toques, gestos, perfis por app, mixer, rede e gravação.
const path = require('path');
const { EspLink } = require('./esp-link');
const { Mixer } = require('./mixer');
const { Foreground } = require('./foreground');
const { SpeedTest } = require('./speedtest');
const { SpotifyPage } = require('./spotify-page');
const { Batteries } = require('./battery');
const { Flasher } = require('./flasher');
const { listPorts } = require('./transports');
const { ValueBook, coverId } = require('../../../shared/esp/values');
const SPEC = require('../../../shared/esp/spec');
const { dashWidgets, folderParent } = require('../../../shared/esp/layout');
const DASH_HW = ['cpu', 'gpu', 'ram', 'vram', 'cpuTemp', 'gpuTemp', 'netDown', 'netUp', 'cpuClk', 'gpuClk', 'gpuPower', 'gpuFan', 'ramGb', 'uptime'];
// alertas: nome, unidade e leitura de cada medida (nas placas de vídeo vale a maior entre as duas)
const ALERT_INFO = {
  cpuTemp: ['Temp. CPU', '°C', (s) => s.cpu && s.cpu.temp], cpu: ['CPU', '%', (s) => s.cpu && s.cpu.load], ram: ['RAM', '%', (s) => s.ram && s.ram.pct],
  gpuTemp: ['Temp. GPU', '°C', (s) => gpuMax(s, (g) => g.temp)], gpu: ['GPU', '%', (s) => gpuMax(s, (g) => g.load)],
  vram: ['VRAM', '%', (s) => gpuMax(s, (g) => (g.memTotal ? g.memUsed / g.memTotal * 100 : null))], gpuPower: ['Consumo GPU', ' W', (s) => gpuMax(s, (g) => g.power)]
};
// a placa só tem as letras do pacote: troca aspas curvas, tabulação e hífen especial pelos comuns
const noteText = (s) => String(s || '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2010\u2011]/g, '-').replace(/[\u200B-\u200D\uFE0F]/g, '').trimEnd();
function gpuMax(s, f) { let m = null; for (const g of (s.gpus || (s.gpu ? [s.gpu] : []))) { const v = f(g); if (v != null && Number.isFinite(Number(v)) && (m == null || v > m)) m = Number(v); } return m; }

class EspService {
  constructor(o) {
    // o: { dir, toolsDir, appDir, resourcesPath, store, hw, weather, media, spotify, lyrics, discord, actions, secrets, nativeImage, runPress, obsCfg, obsRequest, log }
    this.o = o; const getEsp = () => o.store.get().esp32;
    this.link = new EspLink({ dir: o.dir, getEsp, getLanKey: () => o.store.get().settings.lanKey, getWeatherPos: () => ({ lat: o.store.get().settings.weatherLat, lon: o.store.get().settings.weatherLon }) });
    this.mixer = new Mixer({ dir: o.toolsDir });
    this.fg = new Foreground({ dir: o.toolsDir });
    this.bat = new Batteries({ dir: o.toolsDir }); this.bat.on('change', () => this.soon());
    this.speed = new SpeedTest(); this.speedBase = Date.now();
    this.flasher = new Flasher({
      candidates: [path.join(o.resourcesPath || '', 'esptool'), path.join(o.appDir, 'vendor', 'esptool'), path.join(o.toolsDir, 'esptool')],
      toolsDir: o.toolsDir, firmwareDirs: [path.join(o.resourcesPath || '', 'firmware'), path.join(o.appDir, 'assets', 'firmware'), path.join(o.appDir, 'firmware-dist')]
    });
    const fw = this.flasher.firmware(); this.fwVersion = fw ? fw.manifest.version : 0;   // não muda com o app aberto
    this.book = new ValueBook(); this.simSeen = 0; this.timer = null; this.obs = { rec: 0, str: 0, at: 0 };
    this.cover = { key: '', w: 0, h: 0, data: null };
    // capas que a placa tem: a mesma fila de vagas do firmware (Assets::putImage), para não reenviar nem achar que ainda está lá
    this.imgSlots = []; this.imgNext = 0; this.imgs = new Map(); this.imgWait = new Map();
    this.spPage = new SpotifyPage({ spotify: o.spotify, lyrics: o.lyrics, nativeImage: o.nativeImage, onChange: () => this.soon() });
    this.nav = { seq: 0, id: '' }; this.boardPage = '';   // boardPage: página aberta na placa (o menu também conta)
    this.lastPage = '';                                   // a última que não é o menu
    this.profile = null;
    this.alerts = {}; this.alertBeep = 0;   // estado de cada alerta (id -> { since, on, msg }) e marca do último bipe
    this.link.on('press', (m) => this.press(m.page, m.i, !!m.long).then((r) => { if (!r.ok) this.link.toast(r.error || 'Falhou', true); }));
    this.link.on('cmd', (m) => this.cmd(m.n, m.a).then((r) => { if (r && r.ok === false && r.error) this.link.toast(r.error, true); }));
    this.link.on('gesture', (m) => this.gesture(m.g).then((r) => { if (r && r.ok === false && r.error) this.link.toast(r.error, true); }));
    this.link.on('pageview', (id) => { this.setBoardPage(id); this.soon(); });
    this.link.on('need-vals', () => this.tick());   // as capas continuam na placa depois de Aplicar
    this.link.on('connected', (b) => { if (b && b.page) this.setBoardPage(b.page); this.resetImages(); });
    this.link.on('wifi-tested', () => { this.resetImages(); this.soon(); });   // a placa solta as capas para ligar o Wi-Fi
    this.link.on('cover-failed', (k) => { this.imgs.delete(k); this.imgWait.set(k, Date.now() + 5000); });
    this.fg.on('change', (exe) => this.onForeground(exe));
  }
  esp() { return this.o.store.get().esp32; }
  setBoardPage(id) { this.boardPage = id; if (id !== SPEC.MENU_ID) this.lastPage = id; }
  start() { this.link.start(); this.timer = setInterval(() => this.tick(), 1000); }
  stop() { clearInterval(this.timer); this.link.stop(); this.mixer.stop(); this.fg.stop(); this.bat.stop(); this.speed.stop(); }
  boardOn() { return this.link.state.status === 'connected'; }
  simOn() { return Date.now() - this.simSeen < 4000; }
  active() { return this.esp().enabled && (this.boardOn() || this.simOn()); }

  // que dados as páginas da placa usam
  needs() {
    const esp = this.esp(); const on = this.active(); const types = new Set(esp.pages.map((p) => p.type));
    const states = new Set(); for (const p of esp.pages) for (const b of p.buttons || []) if (b && b.stateFrom) states.add(b.stateFrom.split('.')[0]);
    const st = esp.status || {}; const statusUses = (w) => st.on !== false && [st.left, st.center, st.right].includes(w);
    const dash = new Set(); for (const p of esp.pages) if (p.type === 'dash') dashWidgets(p).forEach((w) => dash.add(w));
    return {
      hw: on && (types.has('hardware') || types.has('storage') || statusUses('cpu') || statusUses('ram') || DASH_HW.some((m) => dash.has(m)) || (esp.alerts.on && esp.alerts.items.length > 0)),
      media: on && (types.has('media') || states.has('media') || dash.has('media')),
      spotify: on && types.has('spotify'),
      discord: on && (types.has('discord') || states.has('discord') || dash.has('discord')),
      mixer: on && types.has('mixer'), obs: on && states.has('obs'), battery: on && types.has('battery'),
      fg: on && esp.profiles.length > 0
    };
  }
  sync() {
    const n = this.needs(); const esp = this.esp();
    const mx = esp.pages.find((p) => p.type === 'mixer'); if (mx) this.mixer.configure(mx.opts.count, mx.opts.apps);
    this.mixer.setActive(n.mixer); this.fg.setActive(n.fg); this.bat.setActive(n.battery);
    if (n.hw) this.o.hw.touch();
    if (n.media) this.o.media.touch();
    if (n.spotify) this.spPage.touch();
    return n;
  }

  // ---------- valores ----------
  states() {
    const out = {}; const d = this.o.discord.get() || {}; const m = this.o.media.get() || {};
    for (const p of this.esp().pages) for (const b of p.buttons || []) {
      if (!b || !b.stateFrom) continue;
      const v = { 'discord.mute': d.mute, 'discord.deaf': d.deaf, 'media.playing': m.status === 'playing', 'obs.recording': this.obs.rec, 'obs.streaming': this.obs.str }[b.stateFrom];
      out['st.' + b.id] = v ? 1 : 0;
    }
    return out;
  }
  // texto das páginas de nota: vai como valor ao vivo
  notes() {
    const out = {};
    for (const p of this.esp().pages) if (p.type === 'notes') { const k = 'note.' + p.id; const t = noteText(p.opts.text); const h = noteText(p.opts.title); out[k + '.t'] = t; out[k + '.h'] = h; out[k + '.on'] = t || h ? 1 : 0; }
    return out;
  }
  async pollObs() {
    if (Date.now() - this.obs.at < 3000) return; this.obs.at = Date.now();
    const c = this.o.obsCfg();
    const [r, s] = await Promise.all([this.o.obsRequest(Object.assign({}, c, { type: 'GetRecordStatus', timeoutMs: 1500 })), this.o.obsRequest(Object.assign({}, c, { type: 'GetStreamStatus', timeoutMs: 1500 }))]);
    this.obs.rec = r.ok && r.data.outputActive ? 1 : 0; this.obs.str = s.ok && s.data.outputActive ? 1 : 0;
  }
  vals() {
    const n = this.needs(); const b = this.book; const o = this.o;
    const no = this.netOpts() || {};                  // sem página Rede: unidade padrão (Mb/s)
    const v = Object.assign({}, b.hw(o.hw.latest), b.weather(o.weather.get()), b.media(o.media.get()), b.discord(o.discord.get()), b.mixer(this.mixer.list()), b.netTest(this.speed.snapshot(), no.unit !== 'bytes'), this.states(), this.notes(), n.spotify ? this.spPage.vals() : {}, n.battery ? this.bat.vals() : {});
    const act = this.activeAlerts();
    v.alert = act.length ? act[0].msg : '';
    const ledA = act.find((x) => x.a.led); v['alert.led'] = ledA ? (parseInt(ledA.a.color.slice(1), 16) || 0xFF0000) : 0;
    v['alert.beep'] = this.alertBeep;
    if (this.mixer.error && n.mixer) v['mx.err'] = this.mixer.error;
    return v;
  }

  // ---------- alertas ----------
  // dispara quando a medida passa do limite por "secs" segundos; só desarma quando volta com folga (evita liga-desliga)
  checkAlerts() {
    const al = this.esp().alerts; const s = this.o.hw.latest; const now = Date.now(); const seen = new Set();
    if (!al.on || !s) { this.alerts = {}; return; }
    for (const a of al.items) {
      seen.add(a.id); const info = ALERT_INFO[a.metric]; if (!info) continue;
      const st = this.alerts[a.id] || (this.alerts[a.id] = { since: 0, on: false, msg: '' });
      const raw = info[2](s); const v = raw == null || !Number.isFinite(Number(raw)) ? null : Number(raw);
      const hys = Math.max(2, Math.abs(a.value) * 0.03);
      const over = v != null && (a.op === '<' ? v < a.value : v > a.value);
      st.msg = info[0] + ' ' + (v == null ? '—' : Math.round(v) + info[1]);
      if (st.on) {
        const back = v == null || (a.op === '<' ? v >= a.value + hys : v <= a.value - hys);
        if (back) { st.on = false; st.since = 0; }
        continue;
      }
      if (!over) { st.since = 0; continue; }
      if (!st.since) st.since = now;
      if (now - st.since < a.secs * 1000) continue;
      st.on = true;
      if (a.beep) this.alertBeep = Math.floor(now / 1000) % 2000000000;   // muda a cada alerta: a placa apita
      if (a.toast && this.boardOn()) this.link.toast(st.msg, true);
      if (a.page && this.esp().pages.some((p) => p.id === a.page)) this.goto(a.page);
      this.o.log && this.o.log('alerta: ' + st.msg);
    }
    for (const id of Object.keys(this.alerts)) if (!seen.has(id)) delete this.alerts[id];
  }
  activeAlerts() { const al = this.esp().alerts; if (!al.on) return []; return al.items.filter((a) => this.alerts[a.id] && this.alerts[a.id].on).map((a) => ({ a, msg: this.alerts[a.id].msg })); }
  netOpts() { const np = this.esp().pages.find((p) => p.type === 'net'); return (np && np.opts) || null; }
  // teste de velocidade: toque na placa (ou "Testar agora" no editor) liga; tocar de novo durante o teste cancela
  speedTest() {
    if (this.speed.running()) { this.speed.stop(); return Promise.resolve({ ok: true }); }
    const p = this.speed.run(); setTimeout(() => this.tick(), 50); return p;
  }
  autoSpeed() {
    const no = this.netOpts(); if (!no || !no.auto || !this.boardOn() || this.speed.running()) return;
    if (Date.now() - (this.speed.state.at || this.speedBase) >= no.auto * 60000) this.speedTest().catch(() => { /* */ });
  }
  // imagem do "Tocando agora" em RGB565: a capa ou, sem capa, o ícone do programa sobre um fundo na cor dele
  coverPixels() {
    const m = this.o.media.get(); const key = coverId(m);
    if (!key) return null;
    if (this.cover.key === key) return this.cover;
    try {
      const C = SPEC.COVER; const out = Buffer.alloc(C * C * 2);
      const put = (i, r, g, b) => out.writeUInt16LE(((Math.min(255, r) >> 3) << 11) | ((Math.min(255, g) >> 2) << 5) | (Math.min(255, b) >> 3), i * 2);
      if (key[0] === 'c') {
        let img = this.o.nativeImage.createFromDataURL(m.cover); const sz = img.getSize();
        const side = Math.min(sz.width, sz.height); if (!side) return null;
        img = img.crop({ x: Math.floor((sz.width - side) / 2), y: Math.floor((sz.height - side) / 2), width: side, height: side }).resize({ width: C, height: C, quality: 'best' });
        const bgra = img.toBitmap();
        for (let i = 0; i < C * C; i++) put(i, bgra[i * 4 + 2], bgra[i * 4 + 1], bgra[i * 4]);
      } else {
        const I = 52; let img = this.o.nativeImage.createFromDataURL(m.appIcon); const sz = img.getSize();
        if (!sz.width || !sz.height) return null;
        img = img.resize({ width: I, height: I, quality: 'best' }); const px = img.toBitmap();
        // cor média do ícone (só pixels opacos) para o fundo
        let sr = 0, sg = 0, sb = 0, n = 0;
        for (let i = 0; i < I * I; i++) { const a = px[i * 4 + 3]; if (a < 200) continue; sr += px[i * 4 + 2]; sg += px[i * 4 + 1]; sb += px[i * 4]; n++; }
        const avg = n ? [sr / n, sg / n, sb / n] : [90, 90, 110];
        const o0 = (C - I) >> 1;
        for (let y = 0; y < C; y++) {
          const k = 0.55 - 0.3 * (y / C);   // degradê: mais claro em cima
          for (let x = 0; x < C; x++) {
            let r = avg[0] * k + 18, g = avg[1] * k + 18, b = avg[2] * k + 22;
            const ix = x - o0, iy = y - o0;
            if (ix >= 0 && iy >= 0 && ix < I && iy < I) {
              const q = (iy * I + ix) * 4; const a = px[q + 3] / 255;   // bitmap pré-multiplicado
              r = px[q + 2] + r * (1 - a); g = px[q + 1] + g * (1 - a); b = px[q] + b * (1 - a);
            }
            put(y * C + x, r | 0, g | 0, b | 0);
          }
        }
      }
      this.cover = { key, w: C, h: C, data: out };
      return this.cover;
    } catch (_) { return null; }
  }
  tick() {
    if (!this.active()) return;
    const n = this.sync();
    this.checkAlerts();
    if (n.obs) this.pollObs().catch(() => { /* */ });
    this.autoSpeed();
    if (this.boardOn()) {
      const v = this.vals(); this.link.sendVals(v);
      this.syncImages(this.images(n, v));
    }
  }
  // depois de um toque ou de dados novos do Spotify: manda logo (sem esperar o próximo segundo)
  soon() { if (this.soonT) return; this.soonT = setTimeout(() => { this.soonT = null; this.tick(); }, 30); }
  // imagens que a tela usa agora: capa do "Tocando agora" e capas da página Spotify
  images(n, v) {
    if (this.boardPage === SPEC.MENU_ID && this.link.state.fw >= 15) return [];   // o menu não mostra capas
    const out = []; const pg = this.esp().pages.find((p) => p.id === this.boardPage); const onSp = !!pg && pg.type === 'spotify';
    // firmware v15+: só as capas da página aberta (as outras ficam guardadas até o espaço fazer falta); antes disso, todas
    const all = !(this.link.state.fw >= 15) || !pg;
    const c = n.media && (all || !onSp) ? this.coverPixels() : null; if (c) out.push(c);
    if (n.spotify && (all || onSp)) out.push(...this.spPage.images(v));
    return out.slice(0, SPEC.IMG_SLOTS);
  }
  image(key) { if (this.cover.key === key && this.cover.data) return this.cover; return this.spPage.image(key); }
  resetImages() { this.imgSlots = []; this.imgNext = 0; this.imgs.clear(); this.imgWait.clear(); if (this.link.state.fw >= 15) this.link.dropCover(''); }
  // firmware v15+: o PC decide o que fica na placa (até IMG_BYTES) e manda soltar o resto. A lista vem em ordem de prioridade
  syncImages(list) {
    if (!(this.link.state.fw >= 15)) { for (const im of list) this.sendImage(im); return; }
    const rank = new Map(list.map((im, i) => [im.key, i])); const now = Date.now();
    list.forEach((im, i) => {
      if (this.imgs.has(im.key) || this.imgWait.get(im.key) > now) return;
      const size = im.w * im.h * 2; const used = () => [...this.imgs.values()].reduce((a, b) => a + b, 0);
      const drop = [];   // primeiro as que ninguém usa (mais antigas antes), depois as menos importantes que esta
      let free = SPEC.IMG_BYTES - used(); let left = this.imgs.size;
      const cand = [...this.imgs.keys()].filter((k) => !rank.has(k)).concat([...this.imgs.keys()].filter((k) => rank.get(k) > i).sort((a, b) => rank.get(b) - rank.get(a)));
      while ((free < size || left >= SPEC.IMG_SLOTS) && cand.length) { const k = cand.shift(); drop.push(k); free += this.imgs.get(k); left--; }
      if (free < size || left >= SPEC.IMG_SLOTS || this.link.state.status !== 'connected' || this.link.syncing) return;
      for (const k of drop) { this.link.dropCover(k); this.imgs.delete(k); }
      if (this.link.sendCover(im.key, im.w, im.h, im.data)) this.imgs.set(im.key, size);
    });
  }
  sendImage(im) {
    if (this.imgSlots.includes(im.key)) return;
    if (!this.link.sendCover(im.key, im.w, im.h, im.data)) return;
    this.imgSlots[this.imgNext] = im.key; this.imgNext = (this.imgNext + 1) % SPEC.IMG_SLOTS;
  }

  // ---------- toques ----------
  async press(pageId, i, long) {
    const esp = this.esp();
    const r = await this.o.runPress(esp.pages, pageId, i, { long, from: 'ESP32' });
    if (r && r.needPin) return { ok: false, error: 'Botão com PIN: use pelo celular' };
    // pasta com "voltar sozinha": usou um botão, a placa volta para a página de onde veio
    const pg = esp.pages.find((p) => p.id === pageId);
    if (r && r.ok && pg && pg.hidden && pg.opts && pg.opts.autoBack) { const back = folderParent(esp, pg); if (back) this.goto(back); }
    return r;
  }
  async cmd(name, arg) {
    const o = this.o;
    if (name === 'media:playpause' || name === 'media:next' || name === 'media:prev') return o.media.command(name.slice(6));
    if (name === 'discord:mute') return o.discord.toggle('mute');
    if (name === 'discord:deafen') return o.discord.toggle('deaf');
    if (name === 'mixer:set') { const a = arg || {}; return this.mixer.set(a.i | 0, Math.max(0, Math.min(100, a.v | 0))); }
    if (name === 'mixer:mute') return this.mixer.mute(arg | 0);
    if (name === 'net:test') return this.speedTest();
    if (name === 'pc:wake') return { ok: true };
    if (name.startsWith('sp:')) { const r = await this.spPage.cmd(name, arg); this.soon(); return r; }   // só faz sentido na placa, com o PC desligado
    return { ok: false, error: 'Comando desconhecido' };
  }
  async gesture(g) {
    const act = this.esp().gestures[g];
    if (!act || act.type === 'none') return { ok: true };
    if (act.type === 'menu') { this.goto(SPEC.MENU_ID); return { ok: true }; }
    if (act.type === 'sleep') {   // suspender a tela: o firmware antigo não conhece
      if (this.link.state.status === 'connected' && !(this.link.state.fw >= 17)) return { ok: false, error: 'Atualize o firmware da placa' };
      this.goto(SPEC.SLEEP_ID); return { ok: true };
    }
    if (act.type === 'page') { this.goto(act.page); return { ok: true }; }
    return this.o.actions.run(act);
  }
  goto(id) { if (!id) return; this.nav = { seq: this.nav.seq + 1, id }; this.link.goto(id); }

  // perfil por app: o programa em foco tem uma página? vai para ela; saiu dele, volta para onde estava
  onForeground(exe) {
    const esp = this.esp(); const prof = esp.profiles.find((p) => p.exe === exe || p.exe === exe.replace(/\.exe$/, ''));
    if (prof && esp.pages.some((p) => p.id === prof.page)) {
      if (!this.profile) this.profile = { back: this.lastPage || (this.nav.id === SPEC.SLEEP_ID ? '' : this.nav.id) };
      this.profile.page = prof.page; this.goto(prof.page);
    } else if (this.profile) {
      const back = this.profile.back; this.profile = null;
      if (esp.profileBack && back) this.goto(back);
    }
  }

  async ports() { return listPorts(); }
}

module.exports = { EspService };
