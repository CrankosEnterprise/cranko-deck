/* Cranko Deck - página "Vídeo do YouTube": vídeo, playlist ou live tocando como fundo (com relógio opcional) */
(function () {
  'use strict';
  const XD = window.XD; const YT = window.XDYT;
  const SND_ON = '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.4l4.6 3.8V5.7L7.4 9.5zM15.2 8.6a4.8 4.8 0 010 6.8M17.6 6a8.3 8.3 0 010 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SND_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.4l4.6 3.8V5.7L7.4 9.5zM16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  XD.registerPage('video', {
    mount(root, page, ctx) {
      const o = page.opts || {}; const p = YT.parse(o.url);
      const preview = location.protocol === 'file:';          // no programa do PC só mostra a miniatura; o vídeo toca no celular
      root.classList.add('vd', 'vd-' + (o.fit === 'contain' ? 'contain' : 'cover'));
      const rt = String(o.ratio || 'auto').split(':'); const rv = rt.length === 2 ? Number(rt[0]) / Number(rt[1]) : 0;
      if (rv > 0.5 && rv < 4) { root.classList.add('vd-r'); root.style.setProperty('--r', String(rv)); }
      root.innerHTML = '<div class="vd-ph"><b></b><span></span></div><div class="vd-stage"></div><div class="vd-dim"></div><div class="vd-shield"></div><div class="vd-clock"><b></b><small></small></div><button class="vd-snd" aria-label="Som"></button>';
      const q = (s) => root.querySelector(s);
      const ph = q('.vd-ph'); const stage = q('.vd-stage'); const dim = q('.vd-dim'); const snd = q('.vd-snd'); const clk = q('.vd-clock');
      dim.style.background = 'rgba(0,0,0,' + ((o.dim == null ? 25 : o.dim) / 100) + ')';
      let frame = null; let sound = o.mute === false; let timer = 0; let loadedKey = ''; let real = null; let lastSeek = 0; let media = null; let mediaAt = 0;
      const follow = o.follow !== false;
      const setPh = (t, d) => { ph.querySelector('b').textContent = t; ph.querySelector('span').textContent = d; };
      const thumb = (id) => { stage.textContent = ''; if (!id) return; const im = document.createElement('img'); im.alt = ''; im.src = 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg'; im.className = 'vd-th'; im.onerror = () => im.remove(); stage.append(im); };
      const live = () => !!(follow && media && media.kind === 'youtube' && media.videoId && (media.status === 'playing' || media.status === 'paused'));
      // o que deve aparecer agora: o vídeo do YouTube do PC (se estiver tocando) ou o vídeo fixo das opções
      function target() {
        if (live()) {
          const playing = media.status === 'playing';
          const pos = Math.max(0, (media.pos || 0) + (playing ? (Date.now() - mediaAt) / 1000 : 0));
          return { key: 'pc:' + media.videoId, parsed: { kind: 'video', id: media.videoId, start: Math.floor(pos) }, pos, playing, pc: true };
        }
        return p ? { key: 'fixed', parsed: p, playing: true, pc: false } : null;
      }
      function post(func, args) { try { frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args == null ? '' : args }), 'https://www.youtube-nocookie.com'); } catch (_) { /* */ } }
      function listen() { try { frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), 'https://www.youtube-nocookie.com'); } catch (_) { /* */ } }
      function dropFrame() { ph.style.opacity = ''; if (frame) { frame.src = 'about:blank'; frame.remove(); frame = null; } real = null; stage.textContent = ''; }
      function load(t) {
        dropFrame(); loadedKey = t.key;
        setPh('Carregando vídeo…', 'O celular precisa estar com internet (Wi‑Fi ou dados).');
        frame = document.createElement('iframe');
        frame.className = 'vd-fr'; frame.title = 'Vídeo'; frame.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture'); frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        frame.setAttribute('tabindex', '-1'); frame.src = YT.embedUrl(t.parsed, { mute: !sound, loop: !t.pc && o.loop !== false, origin: location.origin });
        frame.addEventListener('load', () => { listen(); setTimeout(listen, 1200); });
        stage.append(frame);
      }
      function apply() {
        const t = target();
        if (!t) { if (loadedKey) { dropFrame(); loadedKey = ''; } setPh('Vídeo do YouTube', follow ? 'Nenhum vídeo do YouTube tocando no PC. Abra um no navegador e ele aparece aqui.' : 'Cole o link de um vídeo, playlist ou live nas opções desta página.'); return; }
        if (preview) { if (loadedKey !== t.key) { loadedKey = t.key; thumb(t.parsed.id); } setPh('Vídeo do YouTube', t.pc ? 'Acompanhando o YouTube do PC.' : 'A prévia do vídeo aparece no celular (ele precisa de internet).'); return; }
        if (loadedKey !== t.key) { load(t); return; }
        if (!frame) return;
        if (!t.pc) return;
        if (!real) { listen(); return; }
        const now = Date.now();
        if (t.playing && real.state === 2) post('playVideo');
        if (!t.playing && real.state === 1) post('pauseVideo');
        const here = real.t + (real.state === 1 ? (now - real.at) / 1000 : 0);
        if (Math.abs(here - t.pos) > (t.playing ? 3 : 1.5) && now - lastSeek > 4000) { lastSeek = now; post('seekTo', [t.pos, true]); }
      }
      function onMsg(e) {
        if (!frame || e.source !== frame.contentWindow || e.origin !== 'https://www.youtube-nocookie.com') return;
        let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (_) { return; }
        if (!d || d.event !== 'infoDelivery' || !d.info) return;
        const i = d.info; real = real || { t: 0, state: -1, at: 0 };
        if (typeof i.currentTime === 'number') { real.t = i.currentTime; real.at = Date.now(); }
        if (typeof i.playerState === 'number') real.state = i.playerState;
        if (frame && !frame.dataset.ok && real.state >= 0) { frame.dataset.ok = '1'; ph.style.opacity = '0'; }
      }
      function onMedia(m) { media = m; mediaAt = Date.now(); apply(); }
      window.addEventListener('message', onMsg);
      const offMedia = follow ? ctx.on('media', onMedia) : null;
      let syncTimer = 0;
      if (!p && !follow) snd.style.display = 'none';
      if (preview) snd.style.display = 'none';
      if (follow) { media = ctx.data.media || null; mediaAt = Date.now(); }
      apply(); syncTimer = setInterval(apply, 2000);
      const paintSnd = () => { snd.innerHTML = sound ? SND_ON : SND_OFF; snd.classList.toggle('on', sound); };
      paintSnd();
      const send = (func) => post(func, func === 'setVolume' ? [100] : '');
      let p0 = null;
      snd.addEventListener('pointerdown', (e) => { p0 = [e.clientX, e.clientY]; });
      snd.addEventListener('pointerup', (e) => {
        const a = p0; p0 = null; if (!a || Math.hypot(e.clientX - a[0], e.clientY - a[1]) > 14 || !frame) return;
        sound = !sound; paintSnd(); if (sound) { send('unMute'); send('setVolume'); } else send('mute');
      });

      // relógio opcional sobre o vídeo
      const mode = o.clock || 'none';
      function tick() {
        const d = new Date();
        clk.querySelector('b').textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        clk.querySelector('small').textContent = mode === 'timedate' ? d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
      }
      if (mode === 'none') clk.style.display = 'none'; else { tick(); timer = setInterval(tick, 5000); }
      return { destroy() { clearInterval(timer); clearInterval(syncTimer); window.removeEventListener('message', onMsg); if (offMedia) offMedia(); dropFrame(); } };
    }
  });
})();
