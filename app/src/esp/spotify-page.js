'use strict';
// Página Spotify da placa: guarda a seção aberta (Tocando, Letra, Playlists, Fila, Tocar em) e a página de cada lista,
// transforma o estado do Spotify em valores sp.* para o desenho (shared/esp/layout.js, pageSpotify) e trata os toques.
const SPEC = require('../../../shared/esp/spec');
const { SP } = require('../../../shared/esp/layout');
const { mmss, pm } = require('../../../shared/esp/values');
const { LIKED } = require('../spotify');
const { lineAt } = require('../lyrics');

const VIEWS = ['np', 'ly', 'pl', 'q', 'dev'];
const LY_LEAD = 0.3;   // mostra a linha um pouco antes (a tela atualiza ~1x por segundo)
const LY_GAP = '•  •  •';
// as fontes da placa têm ASCII + Latin-1: troca aspas tipográficas e afins pelos equivalentes simples
const lyTxt = (x) => String(x || '').replace(/[‘’ʼ′]/g, "'").replace(/[“”″]/g, '"').replace(/[\u2010\u2011]/g, '-').replace(/\u00A0|\u200B/g, ' ').trim();
const IMG_PL = 58; const IMG_NOW = 72;
function hashStr(s) { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); }

class SpotifyPage {
  // o: { spotify, lyrics, nativeImage, onChange }
  constructor(o) {
    this.o = o; this.sp = o.spotify; this.ly = o.lyrics || null;
    this.view = 'np'; this.plPage = 0; this.qTab = 'q'; this.qPage = 0; this.lyPage = 0; this.lyFor = ''; this.lyTimer = null;
    this.px = new Map();   // chave da imagem -> { key, w, h, data (RGB565) }
    this.sp.on('ext', () => o.onChange && o.onChange());
    this.sp.on('update', () => o.onChange && o.onChange());
    if (this.ly) this.ly.on('update', () => { if (this.view === 'ly') o.onChange && o.onChange(); });
  }
  // chamado a cada segundo enquanto a página existe: mantém a leitura ligada e busca a lista da seção aberta
  touch() {
    this.sp.touch();
    if (!this.sp.ready()) return;
    if (this.view === 'pl' || !this.sp.lib.at) this.sp.loadLibrary();
    if (this.view === 'q') { if (this.qTab === 'q') this.sp.loadQueue(); else this.sp.loadRecent(); }
    if (this.view === 'dev') this.sp.loadDevices();
    if (this.view === 'ly') this.lyricsOf(this.nowSp());
  }
  lyricsOf(n) {
    if (!this.ly || !n) return null;
    return this.ly.get({ id: this.sp.ext.trackId, title: n.title, artist: n.artist, album: n.album, dur: n.dur });
  }
  nowSp() { const n = this.sp.now; return n && n.source === 'spotify' && n.title ? n : null; }
  pages(n, per) { return Math.max(1, Math.ceil(n / per)); }

  vals() {
    const sp = this.sp; const v = {}; const ready = sp.ready(); const scopes = ready && sp.hasLibScopes();
    for (const x of VIEWS) v['sp.v.' + x] = this.view === x ? 1 : 0;
    const view = (x) => this.view === x;

    // --- Tocando ---
    const n = this.nowSp(); const e = sp.ext;
    const lib = sp.lib.list;
    const ctxEntry = n && e.ctxUri ? lib.find((x) => x.uri === e.ctxUri || (x.uri === LIKED && /:collection$/.test(e.ctxUri))) : null;
    if (!ready) Object.assign(v, { 'sp.title': 'Spotify não conectado', 'sp.artist': 'Conecte em Ajustes no app', 'sp.ctx': 'Spotify' });
    else if (!n) Object.assign(v, { 'sp.title': 'Nada tocando no Spotify', 'sp.artist': 'Escolha uma playlist', 'sp.ctx': 'Spotify' });
    else Object.assign(v, { 'sp.title': n.title, 'sp.artist': n.artist || '', 'sp.ctx': ctxEntry ? ctxEntry.name : (/^spotify:album:/.test(e.ctxUri) ? (n.album || 'Álbum') : 'Spotify') });
    const playing = !!n && n.status === 'playing';
    const pos = n ? Math.min(n.dur || 0, (n.pos || 0) + (playing && n.at ? (Date.now() - n.at) / 1000 : 0)) : 0;
    v['sp.playing'] = playing ? 1 : 0; v['sp.prog'] = n && n.dur ? pm(pos, n.dur) : 0;
    v['sp.pos.t'] = n && n.dur ? mmss(pos) : ''; v['sp.dur.t'] = n && n.dur ? mmss(n.dur) : '';
    v['sp.cover'] = n && n.cover ? this.imgKey('n', n.coverKey + '|' + n.cover.length, n.cover, IMG_NOW) : '';
    v['sp.liked'] = n && e.liked ? 1 : 0; v['sp.shuffle'] = n && e.shuffle ? 1 : 0;
    v['sp.rep'] = n && e.repeat !== 'off' ? 1 : 0; v['sp.np.rep1'] = view('np') && n && e.repeat === 'track' ? 1 : 0;

    // --- Letra ---
    this.lyVals(v, view('ly'), ready, n, pos, playing);

    // --- Playlists ---
    const pp = this.pages(lib.length, SP.PL); if (this.plPage >= pp) this.plPage = pp - 1;
    for (let i = 0; i < SP.PL; i++) {
      const x = lib[this.plPage * SP.PL + i]; const p = 'sp.pl.' + i; const on = view('pl') && !!x;
      v[p + '.on'] = on ? 1 : 0; v[p + '.name'] = x ? x.name : '';
      v[p + '.cur'] = on && x === ctxEntry ? 1 : 0;
      const data = on ? sp.imageOf(x) : '';
      v[p + '.img'] = data ? this.imgKey('p', x.key, data, IMG_PL) : '';
    }
    v['sp.pl.page'] = (this.plPage + 1) + '/' + pp;
    v['sp.pl.msg'] = !view('pl') || lib.length ? '' : (!ready ? 'Conecte o Spotify no app' : !scopes ? 'Conecte o Spotify de novo no app' : sp.lib.error || (sp.lib.at ? 'Nenhuma playlist' : 'Carregando…'));

    // --- Fila / Recentes ---
    const slot = this.qTab === 'q' ? sp.q : sp.rec; const ql = slot.list;
    const qp = this.pages(ql.length, SP.Q); if (this.qPage >= qp) this.qPage = qp - 1;
    v['sp.qt.q'] = this.qTab === 'q' ? 1 : 0; v['sp.qt.rec'] = this.qTab === 'rec' ? 1 : 0;
    for (let i = 0; i < SP.Q; i++) {
      const x = ql[this.qPage * SP.Q + i]; const p = 'sp.q.' + i;
      v[p + '.on'] = view('q') && x ? 1 : 0; v[p + '.t'] = x ? x.t : ''; v[p + '.s'] = x ? x.s : '';
    }
    v['sp.q.msg'] = !view('q') || ql.length ? '' : (!ready ? 'Conecte o Spotify no app' : slot.error || (!slot.at ? 'Carregando…' : this.qTab === 'q' ? 'Fila vazia' : 'Nada tocado ainda'));

    // --- Tocar em ---
    const dl = sp.devs.list;
    for (let i = 0; i < SP.DEV; i++) {
      const x = dl[i]; const p = 'sp.d.' + i;
      v[p + '.on'] = view('dev') && x ? 1 : 0; v[p + '.name'] = x ? x.name : ''; v[p + '.kind'] = x ? x.kind : ''; v[p + '.cur'] = x && x.active ? 1 : 0;
    }
    v['sp.d.msg'] = !view('dev') || dl.length ? '' : (!ready ? 'Conecte o Spotify no app' : sp.devs.error || (!sp.devs.at ? 'Procurando aparelhos…' : 'Abra o Spotify em algum aparelho'));
    const vol = n && e.volume != null ? e.volume : null;
    v['sp.vol.p'] = vol == null ? 0 : pm(vol, 100); v['sp.vol.t'] = vol == null ? '—' : vol + '%';
    return v;
  }

  lyVals(v, on, ready, n, pos, playing) {
    for (const k of ['p', 'c']) v['sp.ly.' + k] = '';
    for (let i = 0; i < SP.LYN; i++) v['sp.ly.n' + i] = '';
    for (let i = 0; i < SP.LY; i++) v['sp.ly.l' + i] = '';
    v['sp.ly.sync'] = 0; v['sp.ly.plain'] = 0; v['sp.ly.page'] = ''; v['sp.ly.msg'] = ''; v['sp.ly.head'] = '';
    clearTimeout(this.lyTimer); this.lyTimer = null;
    if (!on) return;
    const trk = n ? this.sp.ext.trackId || n.title : '';
    if (trk !== this.lyFor) { this.lyFor = trk; this.lyPage = 0; }
    if (!ready) { v['sp.ly.msg'] = 'Conecte o Spotify no app'; return; }
    if (!n) { v['sp.ly.msg'] = 'Nada tocando no Spotify'; return; }
    v['sp.ly.head'] = lyTxt(n.title) + (n.artist ? ' · ' + lyTxt(n.artist) : '');
    const L = this.lyricsOf(n);
    const msg = { loading: 'Buscando a letra…', none: 'Letra não encontrada', instrumental: 'Música instrumental', error: 'Sem conexão com o LRCLIB' };
    if (!L || L.state !== 'ok') { v['sp.ly.msg'] = L ? msg[L.state] || '' : 'Letras indisponíveis'; return; }
    if (L.synced) {
      const s = L.synced; const i = lineAt(s, pos + LY_LEAD);
      const at = (k) => (k < 0 || k >= s.length ? '' : lyTxt(s[k].s) || LY_GAP);
      v['sp.ly.sync'] = 1; v['sp.ly.p'] = at(i - 1); v['sp.ly.c'] = i < 0 ? LY_GAP : at(i);
      for (let k = 0; k < SP.LYN; k++) v['sp.ly.n' + k] = at(i + 1 + k);
      // atualiza a tela na hora da próxima linha, sem esperar o próximo segundo
      const next = s[i + 1];
      if (playing && next) {
        const ms = (next.t - LY_LEAD - pos) * 1000 + 30;
        if (ms > 0 && ms < 1000) { this.lyTimer = setTimeout(() => this.o.onChange && this.o.onChange(), ms); if (this.lyTimer.unref) this.lyTimer.unref(); }
      }
      return;
    }
    const lines = L.plain; const pp = this.pages(lines.length, SP.LY); if (this.lyPage >= pp) this.lyPage = pp - 1;
    v['sp.ly.plain'] = 1; v['sp.ly.page'] = (this.lyPage + 1) + '/' + pp;
    for (let k = 0; k < SP.LY; k++) v['sp.ly.l' + k] = lyTxt(lines[this.lyPage * SP.LY + k] || '');
  }

  // imagem em RGB565 no tamanho do desenho; a chave muda quando a imagem muda
  imgKey(kind, id, dataUrl, size) {
    const key = kind + hashStr(id + '|' + size);
    if (this.px.has(key)) return this.px.get(key) ? key : '';
    const px = this.toPixels(dataUrl, size);
    this.px.set(key, px ? { key, w: size, h: size, data: px } : null);
    if (this.px.size > 60) this.px.delete(this.px.keys().next().value);
    return px ? key : '';
  }
  toPixels(dataUrl, C) {
    try {
      let img = this.o.nativeImage.createFromDataURL(dataUrl); const sz = img.getSize();
      const side = Math.min(sz.width, sz.height); if (!side) return null;
      img = img.crop({ x: Math.floor((sz.width - side) / 2), y: Math.floor((sz.height - side) / 2), width: side, height: side }).resize({ width: C, height: C, quality: 'best' });
      const bgra = img.toBitmap(); const out = Buffer.alloc(C * C * 2);
      for (let i = 0; i < C * C; i++) out.writeUInt16LE(((bgra[i * 4 + 2] >> 3) << 11) | ((bgra[i * 4 + 1] >> 2) << 5) | (bgra[i * 4] >> 3), i * 2);
      return out;
    } catch (_) { return null; }
  }
  // imagens que a tela mostra agora (para enviar à placa)
  images(vals) {
    const keys = [vals['sp.cover']]; for (let i = 0; i < SP.PL; i++) keys.push(vals['sp.pl.' + i + '.img']);
    return keys.filter(Boolean).map((k) => this.px.get(k)).filter(Boolean);
  }
  image(key) { return this.px.get(key) || null; }

  async cmd(name, arg) {
    const sp = this.sp;
    switch (name) {
      case 'sp:view': if (VIEWS.includes(arg)) { this.view = arg; if (arg === 'q') sp.loadQueue(true); if (arg === 'dev') sp.loadDevices(true); this.touch(); } return { ok: true };
      case 'sp:playpause': case 'sp:next': case 'sp:prev': {
        if (!sp.ready()) return { ok: false, error: 'Conecte o Spotify no app' };
        const r = await sp.command(name.slice(3)); if (r.ok && name !== 'sp:playpause') sp.q.at = 0; return r;
      }
      case 'sp:lypage': { const L = this.lyricsOf(this.nowSp()); const pp = L && L.plain ? this.pages(L.plain.length, SP.LY) : 1; this.lyPage = (this.lyPage + (Number(arg) < 0 ? -1 : 1) + pp) % pp; return { ok: true }; }
      case 'sp:like': return sp.toggleLike();
      case 'sp:shuffle': return sp.shuffle();
      case 'sp:repeat': return sp.repeat();
      case 'sp:vol': return sp.volumeStep(Number(arg) || 1);
      case 'sp:plpage': { const pp = this.pages(sp.lib.list.length, SP.PL); this.plPage = (this.plPage + (Number(arg) < 0 ? -1 : 1) + pp) % pp; return { ok: true }; }
      case 'sp:pl': {
        const e = sp.lib.list[this.plPage * SP.PL + (arg | 0)];
        const r = await sp.playEntry(e); if (r.ok) { this.view = 'np'; sp.q.at = 0; } return r;
      }
      case 'sp:qtab': if (arg === 'q' || arg === 'rec') { this.qTab = arg; this.qPage = 0; if (arg === 'q') sp.loadQueue(true); else sp.loadRecent(true); } return { ok: true };
      case 'sp:qpage': { const slot = this.qTab === 'q' ? sp.q : sp.rec; const qp = this.pages(slot.list.length, SP.Q); this.qPage = (this.qPage + (Number(arg) < 0 ? -1 : 1) + qp) % qp; return { ok: true }; }
      case 'sp:q': {
        if (this.qTab !== 'rec') return { ok: true };   // a fila só mostra o que vem
        const r = await sp.playRecent(sp.rec.list[this.qPage * SP.Q + (arg | 0)]); if (r.ok) this.view = 'np'; return r;
      }
      case 'sp:dev': { const d = sp.devs.list[arg | 0]; if (!d) return { ok: false, error: 'Aparelho não encontrado' }; return d.active ? { ok: true } : sp.transfer(d.id); }
      default: return { ok: false, error: 'Comando desconhecido' };
    }
  }
}

module.exports = { SpotifyPage, IMG_SLOTS: SPEC.IMG_SLOTS };
