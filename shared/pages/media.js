/* Cranko Deck - páginas "Tocando agora" (YouTube, Spotify, qualquer player) e "Discord" */
(function () {
  'use strict';
  const XD = window.XD; const h = XD.h; const T = XD.txt;
  const KIND = { youtube: ['YouTube', '#FF2D3D'], spotify: ['Spotify', '#1DB954'], browser: ['Navegador', '#0A84FF'], player: ['Player', '#BF5AF2'] };
  const ICON = {
    prev: '<svg viewBox="0 0 24 24"><path d="M6 5h2.2v14H6zM20 5.6v12.8a.8.8 0 01-1.3.6L9.6 12.6a.8.8 0 010-1.2L18.7 5a.8.8 0 011.3.6z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M15.8 5H18v14h-2.2zM4 5.6v12.8a.8.8 0 001.3.6l9.1-6.4a.8.8 0 000-1.2L5.3 5A.8.8 0 004 5.6z"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M8 5.2v13.6a.9.9 0 001.4.7l10.4-6.8a.9.9 0 000-1.4L9.4 4.5A.9.9 0 008 5.2z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M7 4.5h3.4v15H7zM13.6 4.5H17v15h-3.4z"/></svg>'
  };
  // toque de verdade: só vale se o dedo não andou (assim dá para deslizar começando em cima do botão)
  function onTap(el, fn) {
    let p0 = null;
    el.addEventListener('pointerdown', (e) => { p0 = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => { const p = p0; p0 = null; if (p && Math.hypot(e.clientX - p[0], e.clientY - p[1]) < 14) fn(e); });
  }
  const mmss = (s) => { s = Math.max(0, Math.round(s || 0)); const m = Math.floor(s / 60); return m + ':' + String(s % 60).padStart(2, '0'); };

  XD.registerPage('nowplaying', {
    mount(root, page, ctx) {
      const o = page.opts || {};
      root.classList.add('np', 'np-t-' + (o.template || 'cover'));
      root.innerHTML = '<div class="np-bg"></div><div class="np-empty"><div class="np-ei">♪</div><b>Nada tocando agora</b><span>Dê play em um vídeo do YouTube no navegador, no Spotify ou em outro player do PC.</span><em class="np-err"></em></div>' +
        '<div class="np-main"><div class="np-cover"><img alt=""><img class="np-appic" alt="" style="display:none"><span class="np-ph">♪</span></div><div class="np-info"><span class="np-src"></span><div class="np-title"></div><div class="np-artist"></div>' +
        '<div class="np-prog"><span class="np-t0">0:00</span><div class="np-bar"><i></i></div><span class="np-t1">0:00</span></div>' +
        '<div class="np-ctl"><button data-c="prev" aria-label="Anterior">' + ICON.prev + '</button><button data-c="playpause" class="np-pp" aria-label="Tocar ou pausar"></button><button data-c="next" aria-label="Próxima">' + ICON.next + '</button></div><div class="np-msg"></div></div></div>';
      const q = (s) => root.querySelector(s);
      const bg = q('.np-bg'); const img = q('.np-cover img'); const appic = q('.np-appic'); const ph = q('.np-ph'); const src = q('.np-src'); const title = q('.np-title'); const artist = q('.np-artist');
      const bar = q('.np-bar i'); const t0 = q('.np-t0'); const t1 = q('.np-t1'); const pp = q('.np-pp'); const msg = q('.np-msg'); const err = q('.np-err');
      let st = null; let got = 0; let cover = ''; let ckey = ''; let icon = ''; let iapp = ''; let msgT = 0;
      pp.innerHTML = ICON.play;

      function paint() {
        const has = st && st.status !== 'none' && st.title;
        root.classList.toggle('has', !!has);
        err.textContent = (!has && st && st.error) || '';
        if (!has) { bg.style.backgroundImage = ''; return; }
        const k = KIND[st.kind] || KIND.player;
        root.style.setProperty('--np', k[1]);
        src.textContent = k[0]; src.style.color = k[1];
        title.textContent = st.title; artist.textContent = [st.artist, st.album].filter(Boolean).join(' · ');
        if (st.cover) { cover = st.cover; ckey = st.coverKey; } else if (st.coverKey !== ckey) { cover = ''; ckey = st.coverKey; }
        if (st.appIcon) { icon = st.appIcon; iapp = st.app; } else if (st.app !== iapp) { icon = ''; iapp = st.app; }
        if (cover) { img.src = cover; img.style.display = ''; ph.style.display = 'none'; bg.style.backgroundImage = o.blur !== false ? 'url("' + cover + '")' : ''; }
        else { img.removeAttribute('src'); img.style.display = 'none'; ph.style.display = icon ? 'none' : ''; bg.style.backgroundImage = ''; }
        if (!cover && icon) { appic.src = icon; appic.style.display = ''; } else { appic.removeAttribute('src'); appic.style.display = 'none'; }
        pp.innerHTML = st.status === 'playing' ? ICON.pause : ICON.play;
        root.classList.toggle('playing', st.status === 'playing');
        t1.textContent = st.dur ? mmss(st.dur) : '';
      }
      function tick() {
        if (!st || !st.title) return;
        let pos = st.pos || 0; if (st.status === 'playing') pos += (Date.now() - got) / 1000;
        if (st.dur) pos = Math.min(pos, st.dur);
        t0.textContent = mmss(pos); bar.style.width = (st.dur ? Math.min(100, (pos / st.dur) * 100) : 0) + '%';
        bar.parentNode.style.opacity = st.dur ? '1' : '.25';
      }
      function onMedia(m) { if (!m) return; st = m; got = Date.now(); paint(); tick(); }
      root.querySelectorAll('.np-ctl button').forEach((b) => onTap(b, async () => {
        b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 160);
        if (!ctx.cmd) return;
        const r = await ctx.cmd('media:' + b.dataset.c).catch(() => null);
        if (r && r.ok === false && r.error) { msg.textContent = r.error; clearTimeout(msgT); msgT = setTimeout(() => { msg.textContent = ''; }, 3500); }
      }));
      const off = ctx.on('media', onMedia);
      onMedia(ctx.data.media);
      const iv = setInterval(tick, 250);
      return { destroy() { off(); clearInterval(iv); clearTimeout(msgT); } };
    }
  });

  const LABEL = { off: 'Abra o Discord no computador', connecting: 'Conectando ao Discord…', authorizing: 'Aprove o Cranko Deck na janela do Discord (no PC)', error: 'Não foi possível conectar', ready: '' };
  XD.registerPage('discord', {
    mount(root, page, ctx) {
      root.classList.add('dc');
      root.innerHTML = '<div class="dc-top"><b>Discord</b><span class="dc-st"></span></div><div class="dc-btns">' +
        '<button class="dc-b" data-c="mute"><span class="dc-ic"></span><span class="dc-l"></span><small></small></button>' +
        '<button class="dc-b" data-c="deafen"><span class="dc-ic"></span><span class="dc-l"></span><small></small></button></div><div class="dc-msg"></div>';
      const q = (s) => root.querySelector(s); const st = q('.dc-st'); const msg = q('.dc-msg');
      const bm = q('[data-c=mute]'); const bd = q('[data-c=deafen]');
      const MIC = '<svg viewBox="0 0 24 24"><path d="M12 3.5a3 3 0 00-3 3v5.2a3 3 0 006 0V6.5a3 3 0 00-3-3z"/><path d="M6.2 11.2a5.8 5.8 0 0011.6 0M12 17v3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
      const HEAD = '<svg viewBox="0 0 24 24"><path d="M4 13v-1a8 8 0 0116 0v1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M4 13h3v6H5.5A1.5 1.5 0 014 17.5zM20 13h-3v6h1.5a1.5 1.5 0 001.5-1.5z"/></svg>';
      bm.querySelector('.dc-ic').innerHTML = MIC; bd.querySelector('.dc-ic').innerHTML = HEAD;
      let msgT = 0;
      function paint(s) {
        s = s || ctx.data.discord || { status: 'off' };
        const ready = s.status === 'ready';
        root.classList.toggle('ready', ready);
        st.textContent = ready ? ('Conectado' + (s.user ? ' como ' + s.user : '') + (s.channel ? ' · ' + s.channel : ' · fora de canal de voz')) : (s.error || LABEL[s.status] || '');
        bm.classList.toggle('on', !!s.mute || !!s.deaf); bd.classList.toggle('on', !!s.deaf);
        bm.querySelector('.dc-l').textContent = s.mute || s.deaf ? 'Microfone mudo' : 'Microfone ligado';
        bm.querySelector('small').textContent = 'Toque para ' + (s.mute ? 'ativar' : 'silenciar');
        bd.querySelector('.dc-l').textContent = s.deaf ? 'Áudio desligado' : 'Áudio ligado';
        bd.querySelector('small').textContent = 'Toque para ' + (s.deaf ? 'ouvir' : 'ensurdecer');
      }
      [bm, bd].forEach((b) => onTap(b, async () => {
        b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 160);
        const r = await ctx.cmd('discord:' + b.dataset.c).catch(() => null);
        if (r && r.ok === false) { msg.textContent = r.error || 'Falhou'; clearTimeout(msgT); msgT = setTimeout(() => { msg.textContent = ''; }, 3500); }
      }));
      const off = ctx.on('discord', paint); paint();
      return { destroy() { off(); clearTimeout(msgT); } };
    }
  });
})();
