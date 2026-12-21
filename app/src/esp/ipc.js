'use strict';
// Canais IPC da aba "ESP32" (interface do PC <-> processo principal)
const { sanitizeEspButton, sanitizeEsp } = require('../store');
const { fnv1a } = require('../../../shared/esp/pack');
const INTRO = require('../../../shared/esp/intro');
const SPEC = require('../../../shared/esp/spec');

const uid = (p) => p + Math.random().toString(36).slice(2, 9);

// converte uma página do celular para a placa (a tela é menor: só cabe parte dos botões)
function fromPhonePage(p, esp) {
  const base = { id: uid('e'), name: String(p.name || 'Página').slice(0, 24), hidden: !!p.hidden };
  switch (p.type) {
    case 'buttons': {
      const n = esp.grid.cols * esp.grid.rows; const src = (p.buttons || []).filter(Boolean);
      return Object.assign(base, { type: 'buttons', opts: {}, buttons: Array.from({ length: n }, (_, i) => (src[i] ? sanitizeEspButton(Object.assign({}, src[i], { id: uid('b') })) : null)) });
    }
    case 'clock': return Object.assign(base, { type: 'clock', opts: { template: 'big', h24: p.opts && p.opts.h24 !== false, seconds: !!(p.opts && p.opts.seconds), date: !(p.opts && p.opts.date === false) } });
    case 'weather': return Object.assign(base, { type: 'weather', opts: { mode: 'hourly' } });
    case 'forecast': return Object.assign(base, { type: 'weather', opts: { mode: 'daily' } });
    case 'hardware': { const map = { gpuMem: 'vram' }; const m = ((p.opts && p.opts.metrics) || []).map((x) => map[x] || x); return Object.assign(base, { type: 'hardware', opts: { template: 'bars', metrics: m, gpu: (p.opts && p.opts.gpu) || 0 } }); }
    case 'nowplaying': return Object.assign(base, { type: 'media', opts: {} });
    case 'discord': return Object.assign(base, { type: 'discord', opts: {} });
    default: return null;
  }
}

function wireEspIpc({ ipcMain, dialog, BrowserWindow, store, secrets, esp, onChange }) {
  const winOf = (e) => BrowserWindow.fromWebContents(e.sender);
  const h = (ch, fn) => ipcMain.handle(ch, (e, p) => fn(p || {}, e));

  h('esp:get', () => store.get().esp32);
  h('esp:save', (p) => { const r = store.setEsp(p); onChange(); return r; });
  h('esp:state', () => ({ link: esp.link.snapshot(), flasher: esp.flasher.info(), mixerError: esp.mixer.error, wifiPass: secrets.has('esp', 'wifiPass') }));
  h('esp:ports', () => esp.ports());
  // unidades do PC para a página Armazenamento (letra, nome, tipo, modelo, espaço)
  h('esp:disks', () => { esp.o.hw.touch(); return esp.o.hw.diskList().map((d) => ({ letter: d.letter, name: d.name, label: d.label, type: d.type, model: d.model, media: d.media, bus: d.bus, total: d.total, free: d.free, pct: d.pct })); });
  // valores ao vivo para o simulador (e mantém os serviços ligados enquanto a aba está aberta)
  h('esp:vals', () => { esp.simSeen = Date.now(); const n = esp.sync(); const vals = esp.vals(); return { vals, nav: esp.nav, images: esp.images(n, vals).map((x) => x.key) }; });
  h('esp:image', (p) => { const c = esp.image(String(p.key || '')); return c ? { key: c.key, w: c.w, h: c.h, b64: c.data.toString('base64') } : null; });
  h('esp:pcMac', () => ({ mac: esp.link.pcMac() }));
  h('esp:press', (p) => esp.press(String(p.page || ''), p.i | 0, !!p.long));
  h('esp:cmd', (p) => esp.cmd(String(p.n || ''), p.a));
  h('esp:gesture', (p) => esp.gesture(String(p.g || '')));
  h('esp:apply', async (p) => {
    if (!p.layout || !p.pack) return { ok: false, error: 'Nada para aplicar' };
    const pack = Buffer.from(p.pack);
    const cur = store.get().esp32;
    const board = esp.link.makeBoard(p.layout, cur, fnv1a(pack, 16) >>> 0 === pack.readUInt32LE(12) ? pack.readUInt32LE(12) : 0, String(p.sig || ''));
    if (!board.packHash) return { ok: false, error: 'Pacote inválido' };
    esp.link.saveBundle(board, pack);
    if (!esp.boardOn()) return { ok: true, saved: true, sent: false };
    const r = await esp.link.sync(false);
    return Object.assign({ saved: true, sent: !!r.ok }, r);
  });
  // vídeos da placa (k = 'intro' abertura, 'susp' descanso): a interface converte e manda o arquivo pronto; vai para a placa no próximo Aplicar.
  // Os dois dividem o mesmo espaço (SPEC.INTRO_MAX).
  const vk = (p) => (p.k === 'susp' ? 'susp' : 'intro');
  h('esp:intro-get', (p) => esp.link.loadIntro(vk(p)));
  h('esp:intro-save', (p) => {
    const k = vk(p); const buf = p.bin ? Buffer.from(p.bin) : null;
    const other = esp.link.loadIntro(k === 'susp' ? 'intro' : 'susp');
    if (buf && (buf.length + (other ? other.length : 0) > SPEC.INTRO_MAX || !INTRO.valid(buf))) return { ok: false, error: 'Vídeo inválido ou sem espaço na placa' };
    esp.link.saveIntro(buf, k); return { ok: true };
  });
  h('esp:intro-play', (p) => esp.link.playIntro(vk(p)));
  h('esp:resync', () => esp.link.sync(true));
  h('esp:reboot', () => { esp.link.reboot(); return { ok: true }; });
  h('esp:calibrate', () => { esp.link.calibrate(); return { ok: true }; });
  h('esp:wifi', (p) => {
    const ssid = String(p.ssid || '').slice(0, 32); const pass = p.pass == null ? null : String(p.pass).slice(0, 64);
    if (pass !== null && !secrets.set('esp', 'wifiPass', pass)) return { ok: false, error: 'O cofre do Windows não está disponível' };
    const cur = store.get().esp32; store.setEsp(Object.assign({}, cur, { wifi: Object.assign({}, cur.wifi, { ssid, on: true }) })); onChange();
    return esp.link.setWifi(ssid, secrets.get('esp', 'wifiPass'), cur.wifi.tcpPort);
  });
  h('esp:flash', async (p) => {
    const port = String(p.port || store.get().esp32.port || (esp.link.state.port || ''));
    await esp.link.release();
    try { return await esp.flasher.flash(port); } finally { esp.link.resume(); }
  });
  h('esp:esptool', async () => { try { return { ok: true, path: await esp.flasher.download() }; } catch (err) { return { ok: false, error: String(err && err.message || err) }; } });
  h('esp:import-phone', (p) => {
    const ph = store.get().pages.find((x) => x.id === p.id); const cur = store.get().esp32;
    if (!ph) return { ok: false, error: 'Página não encontrada' };
    if (cur.pages.length >= 12) return { ok: false, error: 'Máximo de 12 páginas na placa' };
    const pg = fromPhonePage(ph, cur); if (!pg) return { ok: false, error: 'Esse tipo de página não existe na placa' };
    const next = store.setEsp(Object.assign({}, cur, { pages: cur.pages.concat(pg) })); onChange();
    return { ok: true, esp: next, id: pg.id };
  });
  h('esp:export', async (p, e) => {
    const r = await dialog.showSaveDialog(winOf(e) || undefined, { title: 'Exportar configuração da placa', defaultPath: 'cranko-deck-esp32.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: false };
    require('fs').writeFileSync(r.filePath, JSON.stringify({ esp32: store.get().esp32 }, null, 2)); return { ok: true };
  });
  h('esp:import', async (p, e) => {
    const r = await dialog.showOpenDialog(winOf(e) || undefined, { title: 'Importar configuração da placa', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    try { const raw = JSON.parse(require('fs').readFileSync(r.filePaths[0], 'utf8')); const next = store.setEsp(sanitizeEsp(raw.esp32 || raw)); onChange(); return { ok: true, esp: next }; } catch (_) { return { ok: false, error: 'Arquivo inválido' }; }
  });
}

module.exports = { wireEspIpc, fromPhonePage };
