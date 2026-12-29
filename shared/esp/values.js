/* Cranko Deck ESP32 - valores ao vivo usados pelas listas de desenho ({chave} nos textos, barras, gráficos).
   timeVals() existe igual no firmware (firmware/src/values.cpp): a placa calcula a hora sozinha.
   ValueBook roda no PC: transforma hw/clima/mídia/Discord/mixer/rede em textos e números prontos (inteiros). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XESP = Object.assign(root.XESP || {}, factory());
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const DAYS_LONG = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MON3 = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const p2 = (n) => (n < 10 ? '0' : '') + n;

  // t = { mo (0-11), d, h, mi, s, dow (0=domingo) }
  function timeVals(t) {
    const h12 = t.h % 12 || 12;
    const hm = p2(t.h) + ':' + p2(t.mi);
    return {
      'time.hm': hm, 'time.hms': hm + ':' + p2(t.s), 'time.s': p2(t.s),
      'time.hm12': h12 + ':' + p2(t.mi), 'time.hms12': h12 + ':' + p2(t.mi) + ':' + p2(t.s), 'time.ampm': t.h < 12 ? 'AM' : 'PM',
      'time.dow': DAYS_LONG[t.dow], 'time.dm': t.d + ' de ' + MONTHS[t.mo],
      'time.date': DAYS[t.dow] + ', ' + t.d + ' ' + MON3[t.mo],
      // ângulos dos ponteiros do relógio analógico (graus, 0 = 12 horas)
      'time.ah': (t.h % 12) * 30 + (t.mi >> 1), 'time.am': t.mi * 6 + ((t.s / 10) | 0), 'time.as': t.s * 6
    };
  }
  // texto do rodapé da tela sem PC (o firmware monta o mesmo em core/device.cpp)
  function offSince(min) {
    if (min < 1) return 'Desligado há menos de 1 min';
    if (min < 60) return 'Desligado há ' + min + ' min';
    const h = Math.floor(min / 60);
    if (h < 24) { const m = min % 60; return 'Desligado há ' + h + ' h' + (m ? ' ' + m + ' min' : ''); }
    const d = Math.floor(h / 24); return 'Desligado há ' + d + (d === 1 ? ' dia' : ' dias');
  }
  function timeValsOf(date) { return timeVals({ mo: date.getMonth(), d: date.getDate(), h: date.getHours(), mi: date.getMinutes(), s: date.getSeconds(), dow: date.getDay() }); }

  // ---------- formatos ----------
  const R = (n) => Math.round(Number(n) || 0);
  function pm(v, max) { const x = Math.round((Number(v) || 0) * 1000 / (max || 1)); return x < 0 ? 0 : (x > 1000 ? 1000 : x); }
  function dec(n, d) { return Number(n).toFixed(d).replace('.', ','); }
  function rate(b) { b = Number(b) || 0; if (b >= 1048576) return dec(b / 1048576, b >= 104857600 ? 0 : 1) + ' MB/s'; if (b >= 1024) return R(b / 1024) + ' KB/s'; return R(b) + ' B/s'; }
  function rateN(b) { b = Number(b) || 0; if (b >= 1048576) return [dec(b / 1048576, b >= 104857600 ? 0 : 1), 'MB/s']; if (b >= 1024) return [String(R(b / 1024)), 'KB/s']; return [String(R(b)), 'B/s']; }
  // tamanho de disco em base 1024, como o Explorer mostra (ref: escala do total, para "312 de 931 GB" sair na mesma unidade)
  function size(b, ref) {
    b = Number(b) || 0; const r = Number(ref) || b; const G = 1073741824;
    if (r >= 1024 * G) return dec(b / (1024 * G), 2) + ' TB';
    const g = b / G; return (r < 10 * G ? dec(g, 1) : String(R(g))) + ' GB';
  }
  // "SSD NVMe · Samsung 980" / "Pendrive" / "Rede"
  function driveKind(d) {
    const kind = d.type === 'removable' ? 'Removível' : d.type === 'network' ? 'Rede' : d.type === 'optical' ? 'Óptico' : '';
    const media = d.media === 'SSD' || d.media === 'HDD' ? d.media : (d.bus === 'NVMe' ? 'SSD' : '');
    const bus = d.bus && /NVMe|USB/i.test(d.bus) ? d.bus : '';
    const head = kind || [media, bus].filter(Boolean).join(' ') || 'Disco';
    return d.model ? head + ' · ' + d.model : head;
  }
  function mmss(s) { s = Math.max(0, Math.floor(Number(s) || 0)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return (h ? h + ':' + p2(m) : String(m)) + ':' + p2(s % 60); }
  function wxKind(code, isDay) {
    let k = 'cloudy';
    if (code === 0 || code === 1) k = 'clear'; else if (code === 2) k = 'partly'; else if (code === 3) k = 'cloudy';
    else if (code === 45 || code === 48) k = 'fog'; else if (code >= 51 && code <= 57) k = 'drizzle';
    else if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) k = 'rain';
    else if ((code >= 71 && code <= 77) || code === 85 || code === 86) k = 'snow'; else if (code >= 95) k = 'storm';
    if ((k === 'clear' || k === 'partly') && isDay === false) k += '-n';
    return k;
  }
  const WX_TEXT = { 0: 'Céu limpo', 1: 'Quase limpo', 2: 'Parcialmente nublado', 3: 'Nublado', 45: 'Neblina', 48: 'Neblina', 51: 'Garoa fraca', 53: 'Garoa', 55: 'Garoa forte', 61: 'Chuva fraca', 63: 'Chuva', 65: 'Chuva forte', 71: 'Neve fraca', 73: 'Neve', 75: 'Neve forte', 80: 'Pancadas de chuva', 81: 'Pancadas fortes', 82: 'Pancadas violentas', 95: 'Trovoada', 96: 'Trovoada c/ granizo', 99: 'Trovoada c/ granizo' };

  const HIST = 40;
  function ValueBook() { this.h = {}; this.netMax = { netDown: 1048576, netUp: 262144 }; this.max = {}; this.last = {}; }
  // maior valor já visto (escala das barras de clock, consumo e ventoinha sem limite conhecido)
  ValueBook.prototype.peak = function (k, v, floor) { const m = Math.max(this.max[k] || 0, Number(v) || 0, floor || 1); this.max[k] = m; return m; };
  // "3 h 12 min" / "2 d 5 h"; n e u para os modelos de número grande
  function upTime(sec) {
    const m = Math.floor((Number(sec) || 0) / 60); const h = Math.floor(m / 60); const d = Math.floor(h / 24);
    if (d) return { t: d + ' d ' + (h % 24) + ' h', n: String(d), u: d === 1 ? 'dia' : 'dias' };
    return { t: h ? h + ' h ' + (m % 60) + ' min' : (m % 60) + ' min', n: h + ':' + p2(m % 60), u: 'horas' };
  }
  const CORE_BARS = 8;
  ValueBook.prototype.push = function (k, v) { const a = this.h[k] || (this.h[k] = []); a.push(v); if (a.length > HIST) a.shift(); return a.slice(); };

  // lê uma amostra do monitor de hardware (só quando chega uma nova)
  ValueBook.prototype.hw = function (s) {
    const out = {}; if (!s) return out;
    if (s.t && s.t === this.last.hwT) return this.last.hw; this.last.hwT = s.t;
    const put = (m, txt, p, n, u) => { out['hw.' + m + '.t'] = txt; out['hw.' + m + '.p'] = p; out['hw.' + m + '.n'] = n; out['hw.' + m + '.u'] = u; out['hw.' + m + '.h'] = this.push(m, p); };
    const pct = (m, v) => { if (v == null) put(m, '—', 0, '—', '%'); else put(m, R(v) + '%', pm(v, 100), String(R(v)), '%'); };
    const deg = (m, v) => { if (v == null) put(m, '—', 0, '—', '°C'); else put(m, R(v) + '°C', pm(v, 100), String(R(v)), '°C'); };
    pct('cpu', s.cpu && s.cpu.load); pct('ram', s.ram && s.ram.pct); deg('cpuTemp', s.cpu && s.cpu.temp);
    out['hw.cpu.name'] = (s.cpu && (s.cpu.short || s.cpu.name)) || '';
    // clock ao lado do nome: .clk sozinho, .clks já com o separador (vazio quando não há leitura)
    const clk = (p, mhz, ghz) => { const v = Number(mhz) > 0 ? (ghz ? dec(mhz / 1000, 2) + ' GHz' : R(mhz) + ' MHz') : ''; out[p + '.clk'] = v; out[p + '.clks'] = v ? ' · ' + v : ''; };
    clk('hw.cpu', s.cpu && s.cpu.clock, true);
    // placas de vídeo: a principal em hw.gpu/gpuTemp/vram, a segunda em hw.gpu2/gpuTemp2/vram2 (a página escolhe qual mostrar)
    const gpus = Array.isArray(s.gpus) ? s.gpus : (s.gpu ? [s.gpu] : []);
    [0, 1].forEach((i) => {
      const g = gpus[i]; const sf = i ? '2' : '';
      pct('gpu' + sf, g && g.load); deg('gpuTemp' + sf, g && g.temp);
      if (g && g.memTotal) { const v = g.memUsed / g.memTotal * 100; put('vram' + sf, R(v) + '%', pm(v, 100), String(R(v)), '%'); } else pct('vram' + sf, null);
      out['hw.gpu' + sf + '.name'] = g ? (g.short || g.name || '') : '';
      clk('hw.gpu' + sf, g && g.clock, false);
      // clock, consumo e ventoinha da placa de vídeo como medidas próprias
      const gc = g && Number(g.clock) > 0 ? Number(g.clock) : null;
      if (gc == null) put('gpuClk' + sf, '—', 0, '—', 'MHz'); else put('gpuClk' + sf, R(gc) + ' MHz', pm(gc, this.peak('gpuClk' + sf, gc, 500)), String(R(gc)), 'MHz');
      const gw = g && Number(g.power) > 0 ? Number(g.power) : null;
      if (gw == null) put('gpuPower' + sf, '—', 0, '—', 'W'); else put('gpuPower' + sf, R(gw) + ' W', pm(gw, Number(g.powerLimit) > 0 ? Number(g.powerLimit) : this.peak('gpuPower' + sf, gw, 60)), String(R(gw)), 'W');
      if (g && g.fan != null && Number(g.fan) >= 0) put('gpuFan' + sf, R(g.fan) + '%', pm(g.fan, 100), String(R(g.fan)), '%');
      else if (g && Number(g.fanRpm) > 0) put('gpuFan' + sf, R(g.fanRpm) + ' RPM', pm(g.fanRpm, this.peak('gpuFan' + sf, g.fanRpm, 2000)), String(R(g.fanRpm)), 'RPM');
      else put('gpuFan' + sf, '—', 0, '—', '%');
    });
    // clock da CPU em GHz (a barra usa o maior clock visto: o turbo passa do clock base)
    const cc = s.cpu && Number(s.cpu.clock) > 0 ? Number(s.cpu.clock) : null;
    if (cc == null) put('cpuClk', '—', 0, '—', 'GHz'); else put('cpuClk', dec(cc / 1000, 2) + ' GHz', pm(cc, this.peak('cpuClk', cc, Number(s.cpu.maxClock) || 1000)), dec(cc / 1000, 2), 'GHz');
    // RAM em GB (usado de total); o mesmo texto e a velocidade dos pentes vão ao lado do rótulo RAM
    clk('hw.ram', s.ram && s.ram.clock, false);
    if (s.ram && s.ram.total) {
      const G = 1073741824; const u = s.ram.used / G; const tot = s.ram.total / G;
      put('ramGb', dec(u, 1) + ' de ' + R(tot) + ' GB', pm(u, tot), dec(u, 1), 'de ' + R(tot) + ' GB');
      out['hw.ram.name'] = out['hw.ramGb.t'];
    } else { put('ramGb', '—', 0, '—', 'GB'); out['hw.ram.name'] = ''; }
    // há quanto tempo o PC está ligado
    if (s.uptime != null) { const u = upTime(s.uptime); out['hw.uptime.t'] = u.t; out['hw.uptime.n'] = u.n; out['hw.uptime.u'] = u.u; out['hw.uptime.p'] = 0; } else Object.assign(out, { 'hw.uptime.t': '—', 'hw.uptime.n': '—', 'hw.uptime.u': '', 'hw.uptime.p': 0 });
    // uso de cada núcleo em 8 barras (com mais de 8, cada barra é a média de um grupo)
    const cores = (s.cpu && Array.isArray(s.cpu.cores) ? s.cpu.cores : []).map(Number);
    const nb = Math.min(CORE_BARS, cores.length);
    for (let i = 0; i < CORE_BARS; i++) {
      const p = 'hw.core.' + i;
      if (i >= nb) { out[p + '.on'] = 0; out[p + '.p'] = 0; continue; }
      const a = Math.floor(i * cores.length / nb); const b = Math.max(a + 1, Math.floor((i + 1) * cores.length / nb));
      let sum = 0; for (let k = a; k < b; k++) sum += cores[k] || 0;
      out[p + '.on'] = 1; out[p + '.p'] = pm(sum / (b - a), 100);
    }
    out['hw.cores.t'] = s.cpu && s.cpu.load != null ? R(s.cpu.load) + '%' : '—';   // no modelo Gráficos: uso geral ao lado das barrinhas
    out['hw.cores.n'] = String(cores.length || '—'); out['hw.cores.u'] = 'núcleos'; out['hw.cores.p'] = s.cpu ? pm(s.cpu.load, 100) : 0;
    // armazenamento: atividade de cada unidade (dk.C.*), como no Gerenciador de Tarefas:
    // tempo ativo em % (lendo ou gravando) e velocidade de leitura e de escrita. A página escolhe quais letras mostrar.
    (s.disks || []).forEach((d) => {
      const L = String(d.letter || d.name || '').charAt(0).toUpperCase(); if (!/[A-Z]/.test(L)) return; const p = 'dk.' + L;
      const has = d.active != null; const act = has ? d.active : 0;
      out[p + '.on'] = 1; out[p + '.name'] = L + ':' + (d.label ? ' ' + d.label : ''); out[p + '.sub'] = driveKind(d);
      out[p + '.p'] = pm(act, 100); out[p + '.h'] = this.push('dk.' + L, pm(act, 100));
      out[p + '.pct'] = has ? R(act) + '%' : '—'; out[p + '.full'] = act >= 90 ? 1 : 0;
      out[p + '.rd'] = has ? rate(d.read) : '—'; out[p + '.wr'] = has ? rate(d.write) : '—';
      out[p + '.rw'] = has ? 'L ' + rate(d.read) + '  ·  E ' + rate(d.write) : 'medindo…';
    });
    for (const [m, v] of [['netDown', s.net && s.net.down], ['netUp', s.net && s.net.up]]) {
      const b = Number(v) || 0; this.netMax[m] = Math.max(this.netMax[m] * 0.995, b, 65536);
      const [n, u] = rateN(b); put(m, rate(b), pm(b, this.netMax[m]), n, u);
    }
    this.last.hw = out; return out;
  };

  ValueBook.prototype.weather = function (w, units) {
    const out = {}; if (!w || !w.ok || !w.now) return out;
    const deg = (v) => (v == null ? '—' : R(v) + '°');
    const n = w.now;
    out['wx.temp.t'] = deg(n.temp); out['wx.kind'] = wxKind(n.code, n.isDay !== false); out['wx.desc'] = WX_TEXT[n.code] || 'Tempo';
    out['wx.place'] = String(w.place || '').split(',')[0];
    const d0 = w.daily && w.daily[0];
    out['wx.mm.t'] = d0 ? 'Máx ' + deg(d0.max) + ' · Mín ' + deg(d0.min) : '';
    out['wx.extra.t'] = 'Sensação ' + deg(n.feels) + ' · Umid. ' + R(n.humidity) + '% · Vento ' + R(n.wind) + ' km/h';
    out['wx.hw.t'] = 'Umid. ' + R(n.humidity) + '% · ' + R(n.wind) + ' km/h';
    const hours = (w.hourly || []).filter((x) => new Date(x.t).getTime() >= Date.now() - 3600000).slice(0, 5);
    hours.forEach((x, i) => { out['wx.h' + i + '.lbl'] = p2(new Date(x.t).getHours()) + 'h'; out['wx.h' + i + '.kind'] = wxKind(x.code, x.isDay !== false); out['wx.h' + i + '.t'] = deg(x.temp); });
    (w.daily || []).slice(0, 4).forEach((x, i) => {
      const dt = new Date(x.date + 'T12:00:00');
      out['wx.d' + i + '.lbl'] = i === 0 ? 'Hoje' : DAYS[dt.getDay()].replace(/^./, (c) => c.toUpperCase());
      out['wx.d' + i + '.kind'] = wxKind(x.code, true); out['wx.d' + i + '.t'] = deg(x.max) + '/' + deg(x.min);
    });
    return out;
  };

  // chave curta da imagem do "Tocando agora" (capa ou, sem capa, o ícone do programa); muda quando a imagem muda
  function hashStr(s) { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); }
  function coverId(m) {
    if (!m || m.status === 'none' || !m.title) return '';
    if (m.cover && m.coverKey) return 'c' + hashStr(m.coverKey + '|' + m.cover.length + '|' + m.cover.slice(-32));
    if (m.appIcon && m.app) return 'a' + hashStr(m.app + '|' + m.appIcon.length);
    return '';
  }

  ValueBook.prototype.media = function (m) {
    const out = {};
    if (!m || m.status === 'none' || !m.title) {
      Object.assign(out, { 'media.title': 'Nada tocando', 'media.artist': 'Toque algo no PC', 'media.app': '', 'media.playing': 0, 'media.prog': 0, 'media.pos.t': '', 'media.dur.t': '', 'media.cover': '' });
      return out;
    }
    const playing = m.status === 'playing';
    const pos = Math.min(m.dur || 0, (m.pos || 0) + (playing && m.at ? (Date.now() - m.at) / 1000 : 0));
    out['media.title'] = m.title; out['media.artist'] = m.artist || ''; out['media.app'] = m.source === 'spotify' ? 'Spotify' : (m.app || '').replace(/\.exe$/i, '').split('!').pop().split('.').pop();
    out['media.playing'] = playing ? 1 : 0; out['media.prog'] = m.dur ? pm(pos, m.dur) : 0;
    out['media.pos.t'] = m.dur ? mmss(pos) : ''; out['media.dur.t'] = m.dur ? mmss(m.dur) : '';
    out['media.cover'] = coverId(m);
    return out;
  };

  ValueBook.prototype.discord = function (d) {
    const st = d && d.status;
    const txt = st === 'ready' || st === 'connected' ? 'Conectado' : st === 'connecting' ? 'Conectando…' : (d && d.error) || 'Desligado';
    return { 'dc.status.t': txt, 'dc.mute': d && d.mute ? 1 : 0, 'dc.deaf': d && d.deaf ? 1 : 0, 'dc.channel': (d && d.channel) || '' };
  };

  // mixer: [{name, vol 0-100, mute}] (o primeiro é o volume geral)
  ValueBook.prototype.mixer = function (list) {
    const out = {};
    for (let i = 0; i < 6; i++) {
      const s = list && list[i]; const p = 'mx.' + i;
      if (!s) { out[p + '.on'] = 0; continue; }
      out[p + '.on'] = 1; out[p + '.name'] = s.name; out[p + '.p'] = pm(s.vol, 100); out[p + '.vol.t'] = R(s.vol) + '%'; out[p + '.mute'] = s.mute ? 1 : 0;
    }
    return out;
  };

  // teste de velocidade (página Rede): st = { phase idle|ping|down|up|done|error, down, up (bytes/s), ping (ms), at, prog 0-1000, error }
  // base decimal nos dois modos (como Speedtest/fast.com): 1 MB/s = 8 Mb/s
  function speedN(b, bits) {
    b = Number(b) || 0;
    if (bits) { const v = b * 8; if (v >= 1e9) return [dec(v / 1e9, 2), 'Gb/s']; if (v >= 1e6) return [dec(v / 1e6, v >= 1e8 ? 0 : 1), 'Mb/s']; return [String(R(v / 1e3)), 'Kb/s']; }
    if (b >= 1e9) return [dec(b / 1e9, 2), 'GB/s']; if (b >= 1e6) return [dec(b / 1e6, b >= 1e8 ? 0 : 1), 'MB/s']; return [String(R(b / 1e3)), 'KB/s'];
  }
  const NT_PHASE = { ping: ['Medindo a latência…', 0, 50], down: ['Medindo o download…', 50, 520], up: ['Medindo o upload…', 520, 1000] };
  ValueBook.prototype.netTest = function (st, bits) {
    st = st || {}; const out = {}; const ph = NT_PHASE[st.phase];
    ['down', 'up'].forEach((k) => {
      const v = st[k]; const [n, u] = v == null ? ['-', bits ? 'Mb/s' : 'MB/s'] : speedN(v, bits);
      out['nt.' + k + '.n'] = n; out['nt.' + k + '.u'] = u; out['nt.' + k + '.on'] = st.phase === k ? 1 : 0;
    });
    out['nt.ping.t'] = st.ping == null ? 'Ping  -' : 'Ping  ' + R(st.ping) + ' ms';
    out['nt.run'] = ph ? 1 : 0;
    out['nt.prog'] = ph ? R(ph[1] + (ph[2] - ph[1]) * (Number(st.prog) || 0) / 1000) : 0;
    let s = 'Toque para medir';
    if (ph) s = ph[0];
    else if (st.phase === 'error') s = st.error || 'Falhou';
    else if (st.phase === 'done' && st.at) {
      const d = new Date(st.at); const today = new Date().toDateString() === d.toDateString();
      s = 'Medido ' + (today ? 'às ' : 'em ' + d.getDate() + '/' + (d.getMonth() + 1) + ' ') + p2(d.getHours()) + ':' + p2(d.getMinutes());
    }
    out['nt.state'] = s;
    return out;
  };

  return { upTime, coverId, timeVals, timeValsOf, offSince, ValueBook, wxKind, mmss, rate, speedN, size, driveKind, pm, WX_TEXT, DAYS, DAYS_LONG, MONTHS, MON3 };
});
