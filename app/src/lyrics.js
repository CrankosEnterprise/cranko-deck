'use strict';
// Letras de música pelo LRCLIB (lrclib.net: aberto, gratuito, sem chave). A API do Spotify não fornece letras.
// get(track) devolve na hora o que já se sabe e busca em segundo plano; quando chega, emite 'update'.
//   { state: 'loading' | 'ok' | 'none' | 'instrumental' | 'error', synced: [{ t (s), s }] | null, plain: [linhas] | null }
const EventEmitter = require('events');

const BASE = 'https://lrclib.net/api';
const UA = 'Cranko Deck (https://github.com/CrankosEnterprise/cranko-deck)';
const MAX = 40;              // faixas guardadas em memória
const RETRY_MS = 60000;      // depois de erro de rede, tenta de novo após 1 min

// "[01:23.45] verso" (pode ter vários tempos na mesma linha) -> [{ t, s }] em ordem
function parseLrc(txt) {
  const out = [];
  for (const raw of String(txt || '').split(/\r?\n/)) {
    const tags = []; let rest = raw; let m;
    while ((m = /^\s*\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/.exec(rest))) {
      tags.push(Number(m[1]) * 60 + Number(m[2].replace(':', '.')));
      rest = rest.slice(m[0].length);
    }
    const s = rest.trim();
    for (const t of tags) if (Number.isFinite(t)) out.push({ t, s });
  }
  return out.sort((a, b) => a.t - b.t);
}
function plainLines(txt) {
  const lines = String(txt || '').split(/\r?\n/).map((s) => s.trim());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines.filter((s, i) => s || lines[i - 1]);   // no máximo uma linha vazia seguida (separa estrofes)
}
// índice da linha que está sendo cantada em pos (segundos); -1 antes da primeira
function lineAt(synced, pos) {
  let lo = 0; let hi = synced.length - 1; let r = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (synced[mid].t <= pos) { r = mid; lo = mid + 1; } else hi = mid - 1; }
  return r;
}
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s*[([].*?[)\]]\s*/g, ' ').replace(/\s+-\s+.*$/, '').replace(/[^a-z0-9]+/g, ' ').trim();

class Lyrics extends EventEmitter {
  constructor({ fetchFn }) { super(); this.fetch = fetchFn; this.cache = new Map(); }

  // track: { id, title, artist (vários separados por ", "), album, dur (s) }
  get(track) {
    if (!track || !track.title) return null;
    const key = track.id || (track.title + '|' + track.artist);
    let e = this.cache.get(key);
    if (e && e.state === 'error' && Date.now() - e.at > RETRY_MS) e = null;
    if (!e) {
      e = { state: 'loading', synced: null, plain: null, at: Date.now() };
      this.cache.set(key, e);
      if (this.cache.size > MAX) this.cache.delete(this.cache.keys().next().value);
      this._load(track).then((r) => { Object.assign(e, r, { at: Date.now() }); this.emit('update', key); });
    }
    return e;
  }

  async _json(path, params) {
    const r = await this.fetch(BASE + path + '?' + new URLSearchParams(params).toString(), { headers: { 'User-Agent': UA, 'Lrclib-Client': UA } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  async _load(track) {
    const artist = String(track.artist || '').split(', ')[0];
    try {
      // 1) busca exata (nome, artista, álbum e duração ±2 s)
      let hit = null;
      if (track.dur) hit = await this._json('/get', { track_name: track.title, artist_name: artist, album_name: track.album || '', duration: String(Math.round(track.dur)) });
      // 2) senão, pesquisa e fica com o resultado de mesmo nome/artista com a duração mais próxima
      if (!hit || (!hit.syncedLyrics && !hit.plainLyrics && !hit.instrumental)) {
        const list = await this._json('/search', { track_name: track.title, artist_name: artist });
        const nt = norm(track.title); const na = norm(artist);
        const ok = (Array.isArray(list) ? list : []).filter((x) => norm(x.trackName) === nt && norm(x.artistName).includes(na) && (!track.dur || Math.abs((x.duration || 0) - track.dur) <= 8));
        ok.sort((a, b) => (!!b.syncedLyrics - !!a.syncedLyrics) || Math.abs(a.duration - track.dur) - Math.abs(b.duration - track.dur));
        hit = ok[0] || hit;
      }
      if (!hit) return { state: 'none' };
      if (hit.instrumental) return { state: 'instrumental' };
      const synced = hit.syncedLyrics ? parseLrc(hit.syncedLyrics) : [];
      const plain = plainLines(hit.plainLyrics || (synced.length ? synced.map((x) => x.s).join('\n') : ''));
      if (!synced.length && !plain.length) return { state: 'none' };
      return { state: 'ok', synced: synced.length ? synced : null, plain };
    } catch (_) { return { state: 'error' }; }
  }
}

module.exports = { Lyrics, parseLrc, plainLines, lineAt };
