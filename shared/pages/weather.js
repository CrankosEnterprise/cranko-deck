/* Cranko Deck - páginas de clima e previsão da semana (animadas) */
(function () {
  'use strict';
  const XD = window.XD; const h = XD.h; const T = XD.txt;

  function dayName(iso, i) { if (i === 0) return 'Hoje'; const d = new Date(iso + 'T12:00:00'); return XD.DAYS[d.getDay()]; }
  function hourLabel(iso) { return iso.slice(11, 13) + 'h'; }
  function hhmm(iso) { return iso ? iso.slice(11, 16) : '—'; }

  function empty(root, w) {
    root.innerHTML = '<div class="wx-empty"><div class="big">☁️</div><b>Clima indisponível</b><span>' + T((w && w.error) || 'Aguardando dados…') + '</span></div>';
  }

  XD.registerPage('weather', {
    mount(root, page, ctx) {
      const o = page.opts || {};
      root.classList.add('wx');
      root.innerHTML = '<canvas class="sky"></canvas><div class="wx-body"></div>';
      const canvas = root.querySelector('canvas'); const body = root.querySelector('.wx-body');
      let sky = null; let lastKey = '';
      function render(w) {
        w = w || ctx.data.weather;
        if (!w || !w.ok) { if (sky) { sky.stop(); sky = null; } lastKey = ''; canvas.style.display = 'none'; empty(body, w); return; }
        canvas.style.display = '';
        const n = w.now; const k = XD.kind(n.code); const u = w.units;
        if (!sky) sky = XD.fx.sky(canvas, k, n.isDay); else sky.set(k, n.isDay);
        const key = JSON.stringify([w.updated, o.details, o.hourly]);
        if (key === lastKey) return; lastKey = key;
        const today = w.daily[0] || {};
        let html = '<div class="top"><span class="place">' + T(w.place) + '</span>' + (w.stale ? '<span class="stale">offline</span>' : '') + '</div>' +
          '<div class="hero">' + XD.wxIcon(k, n.isDay) + '<div class="deg">' + Math.round(n.temp) + '<sup>°' + (u === 'f' ? 'F' : 'C') + '</sup></div></div>' +
          '<div class="desc">' + T(XD.describe(n.code)) + '</div>' +
          '<div class="hl">Máx ' + XD.fmt.temp(today.max, u) + ' · Mín ' + XD.fmt.temp(today.min, u) + ' · Sensação ' + XD.fmt.temp(n.feels, u) + '</div>';
        if (o.details !== false) {
          html += '<div class="det"><div><label>Umidade</label><b>' + Math.round(n.humidity) + '%</b></div><div><label>Vento</label><b>' + Math.round(n.wind) + (u === 'f' ? ' mph' : ' km/h') + ' ' + XD.windDir(n.windDir) + '</b></div><div><label>Chuva</label><b>' + (today.pop != null ? today.pop : 0) + '%</b></div><div><label>Pressão</label><b>' + Math.round(n.pressure) + ' hPa</b></div></div>';
        }
        if (o.hourly !== false && w.hourly.length) {
          html += '<div class="hours">' + w.hourly.slice(0, 12).map((x, i) => '<div class="hr"><span>' + (i === 0 ? 'Agora' : hourLabel(x.t)) + '</span>' + XD.wxIcon(XD.kind(x.code), x.isDay) + '<b>' + Math.round(x.temp) + '°</b>' + (x.pop > 20 ? '<em>' + x.pop + '%</em>' : '<em></em>') + '</div>').join('') + '</div>';
        }
        html += '<div class="sun"><span>🌅 ' + hhmm(today.sunrise) + '</span><span>🌇 ' + hhmm(today.sunset) + '</span></div>';
        body.innerHTML = html;
      }
      render();
      const off = ctx.on('weather', render);
      return { destroy() { off(); if (sky) sky.stop(); } };
    }
  });

  XD.registerPage('forecast', {
    mount(root, page, ctx) {
      const o = page.opts || {}; const layout = o.layout || 'cards'; const nDays = Math.max(3, Math.min(7, o.days || 7));
      root.classList.add('fc', 'fl-' + layout);
      root.innerHTML = '<div class="fc-bg"></div><div class="fc-head"></div><div class="fc-list"></div>';
      const head = root.querySelector('.fc-head'); const list = root.querySelector('.fc-list');
      function render(w) {
        w = w || ctx.data.weather;
        if (!w || !w.ok) { head.innerHTML = ''; empty(list, w); return; }
        const u = w.units; const days = w.daily.slice(0, nDays);
        const lo = Math.min.apply(null, days.map((d) => d.min)); const hi = Math.max.apply(null, days.map((d) => d.max)); const span = hi - lo || 1;
        head.innerHTML = '<b>Previsão da semana</b><span>' + T(w.place) + '</span>';
        if (layout === 'chart') {
          const bw = list.clientWidth || 300; const bh = Math.max(60, (list.clientHeight || 200) - 90); const W = 100; const Hh = Math.max(18, Math.min(90, W * bh / bw)); const X = (i) => 6 + (i / (days.length - 1)) * (W - 12); const Y = (v) => 8 + (1 - (v - lo) / span) * (Hh - 16);
          const path = (key) => days.map((d, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(d[key]).toFixed(1)).join(' ');
          const dots = (key, cls) => days.map((d, i) => '<circle class="' + cls + '" cx="' + X(i).toFixed(1) + '" cy="' + Y(d[key]).toFixed(1) + '" r="1.1"/><text class="t ' + cls + '" x="' + X(i).toFixed(1) + '" y="' + (Y(d[key]) + (key === 'max' ? -3 : 5.5)).toFixed(1) + '">' + Math.round(d[key]) + '°</text>').join('');
          list.innerHTML = '<svg class="fc-chart" viewBox="0 0 ' + W + ' ' + Hh + '" ><path class="lmax" d="' + path('max') + '" pathLength="1"/><path class="lmin" d="' + path('min') + '" pathLength="1"/>' + dots('max', 'cmax') + dots('min', 'cmin') + '</svg><div class="fc-icons">' + days.map((d, i) => '<div><span>' + dayName(d.date, i) + '</span>' + XD.wxIcon(XD.kind(d.code), true) + '<em>' + (d.pop > 15 ? d.pop + '%' : '') + '</em></div>').join('') + '</div>';
        } else {
          list.innerHTML = days.map((d, i) => {
            const l = ((d.min - lo) / span) * 100; const wd = ((d.max - d.min) / span) * 100;
            return '<div class="fd" style="--i:' + i + '"><span class="dn">' + dayName(d.date, i) + '</span>' + XD.wxIcon(XD.kind(d.code), true) + '<span class="ds">' + T(XD.describe(d.code)) + '</span><em class="pp">' + (d.pop > 10 ? '💧' + d.pop + '%' : '') + '</em><span class="mn">' + Math.round(d.min) + '°</span><div class="rng"><i style="left:' + l.toFixed(1) + '%;width:' + Math.max(wd, 6).toFixed(1) + '%"></i></div><span class="mx">' + Math.round(d.max) + '°' + (u === 'f' ? '' : '') + '</span></div>';
          }).join('');
        }
      }
      render();
      const off = ctx.on('weather', render);
      return { destroy() { off(); } };
    }
  });
})();
