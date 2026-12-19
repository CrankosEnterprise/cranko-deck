/* Cranko Deck - biblioteca de símbolos e montagem de ícones (usada no PC e no celular) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XD = Object.assign(root.XD || {}, factory());
})(typeof self !== 'undefined' ? self : this, function () {
  // s = traço (stroke), f = preenchido, n = preenchido sem contorno (logos com furos). Grade 24x24.
  const SPK = 'M4 9.8v4.4h3.4l4.6 3.8V6L7.4 9.8z';
  const GLYPHS = {
    play: { l: 'Play', f: 'M8.2 5.6v12.8c0 .8.9 1.3 1.6.9l10-6.4c.6-.4.6-1.3 0-1.7l-10-6.4c-.7-.4-1.6.1-1.6.8z' },
    pause: { l: 'Pausar', f: 'M7.2 5.5h3.2v13H7.2zM13.6 5.5h3.2v13h-3.2z' },
    playpause: { l: 'Play/Pause', f: 'M3.8 6.4v11.2c0 .6.7 1 1.2.6l7-5.6c.4-.3.4-.9 0-1.2L5 5.8c-.5-.4-1.2 0-1.2.6zM15 6h2.4v12H15zM19 6h2.4v12H19z' },
    next: { l: 'Próxima', f: 'M5 6.2v11.6c0 .7.8 1.1 1.4.7l8-5.8c.5-.4.5-1.1 0-1.4l-8-5.8C5.8 5.1 5 5.5 5 6.2z', s: 'M18.5 5.5v13' },
    prev: { l: 'Anterior', f: 'M19 6.2v11.6c0 .7-.8 1.1-1.4.7l-8-5.8c-.5-.4-.5-1.1 0-1.4l8-5.8c.6-.4 1.4 0 1.4.7z', s: 'M5.5 5.5v13' },
    stop: { l: 'Parar', f: 'M7 7h10v10H7z' },
    record: { l: 'Gravar', s: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17z', f: 'M12 8a4 4 0 100 8 4 4 0 000-8z' },
    live: { l: 'Ao vivo', s: 'M5.6 18.4a9 9 0 010-12.8M18.4 5.6a9 9 0 010 12.8M8.5 15.5a5 5 0 010-7M15.5 8.5a5 5 0 010 7', f: 'M12 10.4a1.6 1.6 0 100 3.2 1.6 1.6 0 000-3.2z' },
    volup: { l: 'Volume +', s: SPK + 'M15.6 9.2a4 4 0 010 5.6M18.3 6.6a7.6 7.6 0 010 10.8' },
    voldown: { l: 'Volume −', s: SPK + 'M15.6 9.2a4 4 0 010 5.6' },
    mute: { l: 'Mudo', s: SPK + 'M16 9.5l5 5M21 9.5l-5 5' },
    mic: { l: 'Microfone', s: 'M12 3.5a3 3 0 00-3 3v5.2a3 3 0 006 0V6.5a3 3 0 00-3-3zM6.2 11.2a5.8 5.8 0 0011.6 0M12 17v3.5M9 20.5h6' },
    micoff: { l: 'Mic mudo', s: 'M12 3.5a3 3 0 00-3 3v5.2a3 3 0 006 0V6.5a3 3 0 00-3-3zM6.2 11.2a5.8 5.8 0 0011.6 0M12 17v3.5M9 20.5h6M4 4l16 16' },
    headphones: { l: 'Fone', s: 'M4 15v-3a8 8 0 0116 0v3M4 15h3v5H5.5A1.5 1.5 0 014 18.5zM20 15h-3v5h1.5a1.5 1.5 0 001.5-1.5z' },
    music: { l: 'Música', s: 'M9 18V6l11-2v12M9 18a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM20 16a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z' },
    camera: { l: 'Câmera', s: 'M4 8h3l1.5-2.5h7L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1zM12 16.8a3.5 3.5 0 100-7 3.5 3.5 0 000 7z' },
    video: { l: 'Vídeo', s: 'M4 7h10a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V9a2 2 0 012-2zM16 10.5l5.5-3v9l-5.5-3' },
    image: { l: 'Imagem', s: 'M4 5h16v14H4zM4 16.5l5-5 4 4 3-3 4 4M8.5 9h.01' },
    screenshot: { l: 'Captura', s: 'M7 3v14h14M3 7h14v14' },
    monitor: { l: 'Monitor', s: 'M3 5h18v11.5H3zM8 20h8M12 16.5V20' },
    keyboard: { l: 'Teclado', s: 'M3 7h18v10H3zM7 11h.01M10 11h.01M13 11h.01M16 11h.01M7.5 14h9' },
    mouse: { l: 'Mouse', s: 'M12 3a6 6 0 00-6 6v6a6 6 0 0012 0V9a6 6 0 00-6-6zM12 3v6.5M6 9.5h12' },
    battery: { l: 'Bateria', s: 'M3.5 7.5h15a1 1 0 011 1v7a1 1 0 01-1 1h-15a1 1 0 01-1-1v-7a1 1 0 011-1zM21.5 10.5v3', f: 'M5 9.5h7v5H5z' },
    gamepad: { l: 'Jogos', s: 'M7 8h10a4 4 0 014 4.5l-.7 3.3a2.3 2.3 0 01-4 .8L15 15H9l-1.3 1.6a2.3 2.3 0 01-4-.8L3 12.5A4 4 0 017 8zM8 10.5v3M6.5 12h3M16 11.5h.01M18 13.5h.01' },
    rocket: { l: 'Foguete', s: 'M12 3c3 2 5 5 5 9l-2 3.5H9L7 12c0-4 2-7 5-9zM9 15.5L7 20l4-1.5M15 15.5l2 4.5-4-1.5M12 9a1.6 1.6 0 100 3.2A1.6 1.6 0 0012 9z' },
    folder: { l: 'Pasta', s: 'M3 7a2 2 0 012-2h4l2 2.5h7a2 2 0 012 2V17a2 2 0 01-2 2H5a2 2 0 01-2-2z' },
    file: { l: 'Arquivo', s: 'M7 3h7l5 5v11a2 2 0 01-2 2H7a2 2 0 01-2-2V5a2 2 0 012-2zM14 3v5h5' },
    globe: { l: 'Site', s: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z' },
    link: { l: 'Link', s: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1' },
    home: { l: 'Início', s: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5' },
    search: { l: 'Buscar', s: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L20 20' },
    star: { l: 'Estrela', f: 'M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z' },
    heart: { l: 'Coração', f: 'M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0112 7.2 4.3 4.3 0 0119.5 10c0 5.4-7.5 10-7.5 10z' },
    hearto: { l: 'Coração (contorno)', s: 'M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0112 7.2 4.3 4.3 0 0119.5 10c0 5.4-7.5 10-7.5 10z' },
    shuffle: { l: 'Aleatório', s: 'M16 4h4v4M4 20L20 4M20 16v4h-4M15 15l5 5M4 4l5 5' },
    repeat: { l: 'Repetir', s: 'M17 2l3 3-3 3M3 11V9a4 4 0 014-4h13M7 22l-3-3 3-3M21 13v2a4 4 0 01-4 4H4' },
    up: { l: 'Para cima', s: 'M6 15l6-6 6 6' },
    down: { l: 'Para baixo', s: 'M6 9l6 6 6-6' },
    bolt: { l: 'Raio', f: 'M13.2 3L5.5 13.4h5.3L9.8 21l7.7-10.4h-5.3z' },
    bell: { l: 'Notificação', s: 'M6 16v-5a6 6 0 0112 0v5l1.6 2H4.4zM10 20.6a2 2 0 004 0' },
    mail: { l: 'E-mail', s: 'M3 6h18v12H3zM3.5 7l8.5 6.5L20.5 7' },
    spotify: { l: 'Spotify', n: 1, f: 'M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.52 17.34c-.24.36-.66.48-1.02.24-2.82-1.74-6.36-2.1-10.56-1.14-.42.12-.78-.18-.9-.54-.12-.42.18-.78.54-.9 4.56-1.02 8.52-.6 11.64 1.32.42.18.48.66.3 1.02zm1.44-3.3c-.3.42-.84.6-1.26.3-3.24-1.98-8.16-2.58-11.94-1.38-.48.12-1.02-.12-1.14-.6-.12-.48.12-1.02.6-1.14C9.6 9.9 15 10.56 18.72 12.84c.36.18.54.78.24 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.3c-.6.18-1.2-.18-1.38-.72-.18-.6.18-1.2.72-1.38 4.26-1.26 11.28-1.02 15.72 1.62.54.3.72 1.02.42 1.56-.3.42-1.02.6-1.56.3z' },
    discord: { l: 'Discord', n: 1, f: 'M20.32 4.37a19.8 19.8 0 00-4.89-1.52.07.07 0 00-.08.04c-.21.38-.44.87-.61 1.25a18.3 18.3 0 00-5.49 0 12.6 12.6 0 00-.62-1.25.08.08 0 00-.08-.04 19.7 19.7 0 00-4.88 1.52.07.07 0 00-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 00.03.06 19.9 19.9 0 005.99 3.03.08.08 0 00.08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 00-.04-.11 13.1 13.1 0 01-1.87-.89.08.08 0 01-.01-.13l.37-.29a.07.07 0 01.08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 01.08.01l.37.29a.08.08 0 01-.01.13 12.3 12.3 0 01-1.87.89.08.08 0 00-.04.11c.36.7.77 1.36 1.22 1.99a.08.08 0 00.08.03 19.8 19.8 0 006-3.03.08.08 0 00.03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 00-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z' },
    chat: { l: 'Mensagem', s: 'M4 5h16v11H9.5L4 20z' },
    calendar: { l: 'Agenda', s: 'M4 6h16v14H4zM4 10.5h16M8 3.5v4M16 3.5v4' },
    clock: { l: 'Relógio', s: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2' },
    lock: { l: 'Bloquear', s: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3' },
    power: { l: 'Desligar', s: 'M12 3v8M7 6.3a8 8 0 1010 0' },
    moon: { l: 'Suspender', s: 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z' },
    refresh: { l: 'Reiniciar', s: 'M20 12a8 8 0 11-2.6-5.9M20 4v4.5h-4.5' },
    terminal: { l: 'Terminal', s: 'M4 5h16v14H4zM7.5 9.5l3 2.5-3 2.5M13 15h4' },
    code: { l: 'Código', s: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16' },
    cpu: { l: 'Hardware', s: 'M7 7h10v10H7zM10 10h4v4h-4zM9 3.5v3M15 3.5v3M9 17.5v3M15 17.5v3M3.5 9h3M3.5 15h3M17.5 9h3M17.5 15h3' },
    drive: { l: 'Disco', s: 'M3.5 14l2.6-8.2A2 2 0 018 4.4h8a2 2 0 011.9 1.4l2.6 8.2M3.5 14h17v4a2 2 0 01-2 2h-13a2 2 0 01-2-2zM16.5 17h.01M13.5 17h.01' },
    wifi: { l: 'Wi‑Fi', s: 'M3 9.5a14 14 0 0118 0M6 13a9.5 9.5 0 0112 0M9 16.5a5 5 0 016 0M12 20h.01' },
    cloud: { l: 'Nuvem', s: 'M7 18h10a4 4 0 00.6-8A6 6 0 006 11.5 3.3 3.3 0 007 18z' },
    download: { l: 'Baixar', s: 'M12 4v11M7.5 11L12 15.5 16.5 11M5 19.5h14' },
    upload: { l: 'Enviar', s: 'M12 15.5V4.5M7.5 9L12 4.5 16.5 9M5 19.5h14' },
    copy: { l: 'Copiar', s: 'M8 8h12v12H8zM5 16V4h12' },
    clipboard: { l: 'Colar', s: 'M8.5 4.5h7v3h-7zM6 6h12v14H6z' },
    trash: { l: 'Lixeira', s: 'M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6' },
    pen: { l: 'Editar', s: 'M4 20l1-4L16.5 4.5a2 2 0 013 3L8 19z' },
    back: { l: 'Voltar', s: 'M11 6l-6 6 6 6M5 12h14' },
    grid: { l: 'Grade', s: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
    layers: { l: 'Páginas', s: 'M12 3.5l9 4.5-9 4.5L3 8zM3 12.5l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5' },
    eye: { l: 'Ver', s: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z' },
    bulb: { l: 'Ideia', s: 'M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z' },
    shield: { l: 'Segurança', s: 'M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z' },
    calc: { l: 'Calculadora', s: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01' },
    sliders: { l: 'Ajustes', s: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5' },
    text: { l: 'Texto', s: 'M5 6.5V4.5h14v2M12 4.5v15M9 19.5h6' },
    windows: { l: 'Windows', f: 'M3 5.6l7.6-1v7H3zM12 4.4L21 3v8.6h-9zM3 12.4h7.6v7l-7.6-1zM12 12.4h9V21l-9-1.3z' }
  };

  const GLYPH_LIST = Object.keys(GLYPHS);

  // Cores no estilo macOS (modo escuro)
  const COLORS = [
    '#0A84FF', '#5E5CE6', '#BF5AF2', '#FF375F', '#FF453A', '#FF9F0A',
    '#FFD60A', '#30D158', '#00C7BE', '#64D2FF', '#8E8E93', '#3A3A3C'
  ];

  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function glyphSvg(name) {
    const g = GLYPHS[name] || GLYPHS.grid;
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (g.s ? '<path d="' + g.s + '"/>' : '') +
      (g.f ? '<path d="' + g.f + '" fill="currentColor"' + (g.n ? ' stroke="none"' : ' stroke-width="1.2"') + '/>' : '') + '</svg>';
  }

  // Cria o elemento visual de um botão (mesmo desenho no PC e no celular)
  function makeTile(btn, doc) {
    doc = doc || document;
    const el = doc.createElement('div');
    el.className = 'tile';
    el.style.setProperty('--c', /^#[0-9a-f]{6}$/i.test(btn.color || '') ? btn.color : '#3A3A3C');
    const ic = btn.icon || { type: 'glyph', value: 'grid' };
    const gl = doc.createElement('div');
    gl.className = 'gl';
    if (ic.type === 'image' && ic.value) {
      el.classList.add('has-img');
      const img = doc.createElement('img');
      img.src = ic.value; img.alt = ''; img.draggable = false;
      gl.appendChild(img);
    } else if (ic.type === 'emoji') {
      gl.classList.add('emoji');
      gl.textContent = ic.value || '⭐';
    } else {
      gl.innerHTML = glyphSvg(ic.value);
    }
    el.appendChild(gl);
    if (btn.showLabel !== false && btn.label) {
      el.classList.add('lbl');
      const lb = doc.createElement('div');
      lb.className = 'lb';
      lb.textContent = btn.label;
      el.appendChild(lb);
    }
    return el;
  }

  return { GLYPHS, GLYPH_LIST, COLORS, glyphSvg, makeTile, esc };
});
