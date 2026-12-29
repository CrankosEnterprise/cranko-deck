/* Cranko Deck ESP32 - especificação única da tela da CYD 2.8" (320x240).
   Usada pelo app do PC (layout, simulador, pacote de fontes/ícones) e convertida em firmware/include/spec.h
   por tools/gen-spec-header.js. Mudou algo aqui? Rode `npm run spec:gen` e regrave o firmware. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XESP = Object.assign(root.XESP || {}, { SPEC: factory() });
})(typeof self !== 'undefined' ? self : this, function () {
  const ASCII = (() => { let s = ''; for (let c = 32; c < 127; c++) s += String.fromCharCode(c); return s; })();
  const LATIN1 = (() => { let s = ''; for (let c = 160; c < 256; c++) s += String.fromCharCode(c); return s; })();
  const EXTRA = '…•−–—↑↓·';
  const FULL = ASCII + LATIN1 + EXTRA;
  const DIGITS = ' 0123456789:%°-.,/AMP+';

  return {
    W: 320, H: 240,
    STATUS_H: 18,          // barra de status no topo
    PAD: 6, GAP: 5,        // margem da tela e espaço entre botões
    DOTS_H: 6,             // indicador de páginas (pontinhos) na base
    FW_VERSION: 18,         // versão do protocolo/firmware esperada pelo app
    BAUD: 921600,          // velocidade ao ligar
    BAUD_RUN: 460800,      // pedida pelo app ao conectar (quadro BAUD): a 921600 o CH340 perde bytes no sentido placa > PC
    COVER: 84,             // capa do "Tocando agora" (quadrada, em pixels)
    IMG_SLOTS: 8,          // capas guardadas na placa ao mesmo tempo (a mais antiga sai primeiro; o PC espelha a fila)
    IMG_BYTES: 52 * 1024,  // total de capas na placa: cabe a página Spotify inteira (6 playlists + a música) sem faltar memória
    PACK_MAX: 1024 * 1024, // partição "assets" do firmware (fontes + ícones)
    INTRO_MAX: 720 * 1024, // abertura + vídeo de descanso juntos (quadros JPEG) no LittleFS da placa; o resto fica para as páginas
    INTRO_FPS: [10, 12, 15],
    PAGE_MAX: 12,
    MENU_ID: '__menu',     // página extra com todas as outras (menu de páginas); o destino '@back' volta para a de antes
    SLEEP_ID: '@sleep',    // destino especial do GOTO: suspende a tela (mostra a tela de descanso na hora; um toque acorda)
    NOTE_MAX: 600,         // letras de uma nota
    GRID: { minCols: 1, maxCols: 5, minRows: 1, maxRows: 4 },
    // relógio quicando na tela de descanso (como o logo do DVD): pixels por segundo de cada nível de velocidade e as cores das batidas
    BOUNCE_PX: 12, BOUNCE_MAX: 10,
    BOUNCE_COLORS: ['#FF453A', '#FFD60A', '#30D158', '#22D3EE', '#0A84FF', '#BF5AF2', '#FF375F', '#FF9F0A'],
    LONG_MS: 550, DOUBLE_MS: 300, SWIPE_PX: 40,

    // fontes rasterizadas no PC (Montserrat) e enviadas à placa; id = índice
    FONTS: [
      { size: 10, weight: 500, chars: FULL },
      { size: 12, weight: 500, chars: FULL },
      { size: 14, weight: 500, chars: FULL },
      { size: 16, weight: 700, chars: FULL },
      { size: 20, weight: 700, chars: FULL },
      { size: 28, weight: 700, chars: FULL },
      { size: 40, weight: 700, chars: DIGITS },
      { size: 56, weight: 700, chars: DIGITS }
    ],

    // temas prontos: cores em #RRGGBB
    THEMES: {
      dark:   { name: 'Escuro',  bg: '#0E0F13', bg2: '#16181F', surface: '#1F2229', text: '#F2F3F5', muted: '#8B90A0', accent: '#0A84FF', ok: '#30D158', warn: '#FF9F0A', bad: '#FF453A', status: '#000000', tile: 'gradient', radius: 10, border: 0 },
      light:  { name: 'Claro',   bg: '#EEF0F4', bg2: '#E2E5EC', surface: '#FFFFFF', text: '#14161B', muted: '#5D6372', accent: '#0A64D8', ok: '#1E9E45', warn: '#D97A00', bad: '#D6322A', status: '#D5D9E2', tile: 'solid', radius: 10, border: 0 },
      neon:   { name: 'Neon',    bg: '#05010D', bg2: '#0B0420', surface: '#140A2E', text: '#F5EEFF', muted: '#9A86C8', accent: '#FF2BD6', ok: '#2BFF88', warn: '#FFD12B', bad: '#FF3B6B', status: '#000000', tile: 'outline', radius: 12, border: 2 },
      retro:  { name: 'Retrô / terminal', bg: '#000000', bg2: '#020A02', surface: '#031503', text: '#33FF66', muted: '#1C9A3C', accent: '#33FF66', ok: '#33FF66', warn: '#E5FF33', bad: '#FF5533', status: '#000000', tile: 'outline', radius: 0, border: 1 },
      ocean:  { name: 'Oceano',  bg: '#031A2B', bg2: '#06263D', surface: '#0B3554', text: '#E6F6FF', muted: '#7FB2CF', accent: '#22D3EE', ok: '#34D399', warn: '#FBBF24', bad: '#F87171', status: '#010D17', tile: 'gradient', radius: 14, border: 0 },
      sunset: { name: 'Pôr do sol', bg: '#1A0B12', bg2: '#2A0F1A', surface: '#3A1424', text: '#FFF1EA', muted: '#D19A8E', accent: '#FF7A45', ok: '#7CD992', warn: '#FFC24B', bad: '#FF4D6D', status: '#0F060A', tile: 'gradient', radius: 12, border: 0 }
    },

    // tamanhos de rótulo -> id da fonte
    LABEL_FONT: { sm: 0, md: 1, lg: 2 },
    ICON_SCALE: { sm: 46, md: 58, lg: 70 },   // % do lado menor do botão

    // tipos de quadro do protocolo (PC <-> placa)
    FRAME: {
      SYNC: 0xA5, BAUD: 0x3E,
      HELLO: 0x01, PRESS: 0x02, CMD: 0x03, GESTURE: 0x04, PING: 0x05, ACK: 0x06, LOG: 0x07, PAGEVIEW: 0x08,
      CFG_BEGIN: 0x10, PAGE: 0x11, CFG_END: 0x12, VALS: 0x13, PACK_BEGIN: 0x14, PACK_DATA: 0x15, PACK_END: 0x16,
      COVER: 0x17, GOTO: 0x18, TOAST: 0x19, TIME: 0x1A, WIFI: 0x1B, PONG: 0x1C, REBOOT: 0x1D, CALIBRATE: 0x1E, AUTH: 0x1F,
      INTRO_BEGIN: 0x20, INTRO_DATA: 0x21, INTRO_END: 0x22, INTRO_PLAY: 0x23
    },
    MAX_FRAME: 64 * 1024
  };
});
