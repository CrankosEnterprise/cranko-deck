/* Cranko Deck - entende links do YouTube (vídeo, playlist, live, shorts) e monta o endereço do player */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.XDYT = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ID = /^[\w-]{11}$/; const LIST = /^[\w-]{10,64}$/;
  function secs(t) {
    t = String(t || '').trim(); if (!t) return 0;
    if (/^\d+$/.test(t)) return Math.min(86400, +t);
    const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
    return m ? Math.min(86400, (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0)) : 0;
  }
  // devolve { kind: 'video'|'playlist', id, list, start } ou null se não for um link válido do YouTube
  function parse(input) {
    input = String(input == null ? '' : input).trim().slice(0, 300);
    if (!input) return null;
    if (ID.test(input)) return { kind: 'video', id: input, list: '', start: 0 };
    let u; try { u = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input); } catch (_) { return null; }
    const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    if (!['youtube.com', 'youtube-nocookie.com', 'youtu.be'].includes(host)) return null;
    let id = ''; let list = u.searchParams.get('list') || '';
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else { const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})(?:[/?]|$)/); if (m) id = m[1]; else if (u.pathname === '/watch') id = u.searchParams.get('v') || ''; }
    if (!ID.test(id)) id = '';
    if (!LIST.test(list)) list = '';
    if (!id && !list) return null;
    return { kind: id ? 'video' : 'playlist', id, list, start: id ? secs(u.searchParams.get('t') || u.searchParams.get('start')) : 0 };
  }
  // o: { mute (padrão true), loop (padrão true), origin }
  function embedUrl(p, o) {
    if (!p) return '';
    o = o || {};
    const q = new URLSearchParams({ autoplay: '1', mute: o.mute === false ? '0' : '1', controls: '0', playsinline: '1', rel: '0', modestbranding: '1', iv_load_policy: '3', disablekb: '1', fs: '0', enablejsapi: '1' });
    if (o.origin) q.set('origin', o.origin);
    const loop = o.loop !== false;
    let path;
    if (p.id) {
      path = '/embed/' + p.id;
      if (p.list) { q.set('list', p.list); if (loop) q.set('loop', '1'); }
      else if (loop) { q.set('loop', '1'); q.set('playlist', p.id); }      // repetir um vídeo só exige playlist=<o próprio id>
      if (p.start) q.set('start', String(p.start));
    } else { path = '/embed/videoseries'; q.set('list', p.list); if (loop) q.set('loop', '1'); }
    return 'https://www.youtube-nocookie.com' + path + '?' + q.toString();
  }
  return { parse: parse, embedUrl: embedUrl };
});
