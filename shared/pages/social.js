/* Cranko Deck - monitor de redes sociais (cards, destaque, letreiro) */
(function () {
  'use strict';
  const XD = window.XD; const h = XD.h; const T = XD.txt; const F = XD.fmt;

  function pinfo(a) { const p = (XD.PLATFORM_BY_ID && XD.PLATFORM_BY_ID[a.platform]) || { name: a.platform, unit: 'seguidores' }; return p; }
  function initials(a) { const p = pinfo(a); const n = (p.name || a.platform || '?').replace(/\(.*\)/, '').trim(); return n.length <= 2 ? n : n[0].toUpperCase() + (n.split(/\s+/)[1] ? n.split(/\s+/)[1][0].toUpperCase() : n[1].toLowerCase()); }
  function badge(a) { return '<span class="sb" style="--pc:' + T(a.color || pinfo(a).color || '#0A84FF') + '">' + T(initials(a)) + '</span>'; }
  function deltaHtml(v, label) {
    if (v == null) return '<span class="dl na">' + label + ' —</span>';
    const c = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
    return '<span class="dl ' + c + '">' + (v > 0 ? '▲ ' : v < 0 ? '▼ ' : '● ') + F.signed(v) + ' <i>' + label + '</i></span>';
  }
  function statusHtml(a) {
    if (a.count == null) return '<span class="st err">' + T(a.status === 'pending' ? 'Carregando…' : (a.error || 'Sem dados')) + '</span>';
    if (a.status === 'error') return '<span class="st err" title="' + T(a.error) + '">⚠ desatualizado</span>';
    return a.approx ? '<span class="st ap">≈ aproximado</span>' : '';
  }

  XD.registerPage('social', {
    mount(root, page, ctx) {
      const o = page.opts || {}; const tpl = o.template || 'cards';
      root.classList.add('so', 'so-' + tpl);
      root.innerHTML = '<div class="so-bg"></div><div class="so-head"><b>Redes sociais</b><span class="so-up"></span></div><div class="so-body"></div>';
      const body = root.querySelector('.so-body'); const upd = root.querySelector('.so-up');
      const odos = {}; let idx = 0; let timer = null; let sig = '';
      const pick = (data) => {
        let list = (data && data.accounts) || [];
        if (o.accounts && o.accounts.length) list = o.accounts.map((id) => list.find((a) => a.id === id)).filter(Boolean);
        return list;
      };
      function empty() { body.innerHTML = '<div class="so-empty"><div class="big">📈</div><b>Nenhuma conta ainda</b><span>Adicione contas em “Contas sociais” no programa do PC.</span></div>'; }

      function cardHtml(a, big) {
        const goal = a.goal > 0 && a.count != null ? Math.min(100, (a.count / a.goal) * 100) : null;
        return '<div class="sc" data-id="' + T(a.id) + '" style="--pc:' + T(a.color || pinfo(a).color) + '">' +
          '<div class="sc-top">' + badge(a) + '<div class="sc-n"><b>' + T(a.label) + '</b><span>' + T(pinfo(a).name) + (a.handle ? ' · ' + T(a.handle) : '') + '</span></div>' + statusHtml(a) + '</div>' +
          '<div class="sc-num"><span class="odo-host"></span></div><div class="sc-unit">' + T(pinfo(a).unit || 'seguidores') + '</div>' +
          (o.delta !== false ? '<div class="sc-d">' + deltaHtml(a.delta24, '24h') + deltaHtml(a.delta7, '7d') + '</div>' : '') +
          '<div class="sc-sp">' + XD.spark(a.spark, { w: 120, h: 34, color: a.color || pinfo(a).color || '#fff' }) + '</div>' +
          (goal != null ? '<div class="sc-g"><div><i style="width:' + goal.toFixed(1) + '%"></i></div><span>Meta ' + F.compact(a.goal) + ' · ' + goal.toFixed(0) + '%</span></div>' : '') + '</div>';
      }
      function setOdo(host, a) {
        if (!host) return;
        let od = host._od; if (!od) { od = host._od = XD.odometer(host); }
        if (a.count == null) { host.textContent = '—'; host._od = null; host.classList.remove('odo'); return; }
        od.set(a.count);
      }

      function render(data) {
        data = data || ctx.data.social; const list = pick(data);
        upd.textContent = data && data.updated ? 'atualizado ' + new Date(data.updated).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
        if (!list.length) { sig = ''; empty(); return; }
        const s = tpl + '|' + list.map((a) => a.id + a.status + (a.spark || []).length + (a.goal || 0) + a.label).join(',');
        if (s !== sig) {
          sig = s; clearInterval(timer); timer = null;
          if (tpl === 'spotlight') {
            body.innerHTML = '<div class="sp-stage"></div><div class="sp-dots">' + list.map((_, i) => '<i data-i="' + i + '"></i>').join('') + '</div>';
            show(list, idx % list.length, false);
            if (list.length > 1) timer = setInterval(() => { if (!document.hidden) show(ctx.data.social ? pick(ctx.data.social) : list, ++idx, true); }, Math.max(3, o.rotateSec || 8) * 1000);
          } else if (tpl === 'ticker') {
            const row = (a) => '<div class="tk" style="--pc:' + T(a.color || pinfo(a).color) + '">' + badge(a) + '<b>' + T(a.label) + '</b><span class="tn">' + (a.count == null ? '—' : F.num(a.count)) + '</span>' + (o.delta !== false && a.delta24 != null ? '<span class="dl ' + (a.delta24 > 0 ? 'up' : a.delta24 < 0 ? 'down' : 'flat') + '">' + (a.delta24 > 0 ? '▲' : a.delta24 < 0 ? '▼' : '●') + ' ' + F.signed(a.delta24) + '</span>' : '') + '</div>';
            body.innerHTML = '<div class="tk-big"></div><div class="tk-run"><div class="tk-track">' + list.map(row).join('') + list.map(row).join('') + '</div></div>';
            tkBig(list);
            if (list.length > 1) timer = setInterval(() => { if (!document.hidden) tkBig(pick(ctx.data.social)); idx++; }, Math.max(3, o.rotateSec || 8) * 1000);
            body.querySelector('.tk-track').style.animationDuration = Math.max(12, list.length * 6) + 's';
          } else {
            body.innerHTML = '<div class="so-grid" data-n="' + Math.min(list.length, 6) + '">' + list.map((a) => cardHtml(a)).join('') + '</div>';
            body.querySelectorAll('.sc').forEach((el, i) => { el.style.setProperty('--i', i); });
            fillOdos(list);
          }
        } else if (tpl === 'cards') {
          fillOdos(list);
          body.querySelectorAll('.sc').forEach((el) => { const a = list.find((x) => x.id === el.dataset.id); if (!a) return; const d = el.querySelector('.sc-d'); if (d) d.innerHTML = deltaHtml(a.delta24, '24h') + deltaHtml(a.delta7, '7d'); const sp = el.querySelector('.sc-sp'); sp.innerHTML = XD.spark(a.spark, { w: 120, h: 34, color: a.color || pinfo(a).color || '#fff' }); });
        } else if (tpl === 'spotlight') show(list, idx % list.length, false, true);
        else if (tpl === 'ticker') tkBig(list);
      }
      function fillOdos(list) { body.querySelectorAll('.sc').forEach((el) => { const a = list.find((x) => x.id === el.dataset.id); if (a) setOdo(el.querySelector('.odo-host'), a); }); }

      function show(list, i, anim, soft) {
        const a = list[i % list.length]; const st = body.querySelector('.sp-stage'); if (!st || !a) return;
        const same = st.dataset.id === a.id;
        if (!same || !soft) {
          st.dataset.id = a.id; st.innerHTML = '<div class="sp-card' + (anim ? ' in' : '') + '" style="--pc:' + T(a.color || pinfo(a).color) + '"><div class="sp-glow"></div>' + badge(a) + '<div class="sp-name">' + T(a.label) + '</div><div class="sp-plat">' + T(pinfo(a).name) + '</div><div class="sp-num"><span class="odo-host"></span></div><div class="sp-unit">' + T(pinfo(a).unit) + '</div>' + (o.delta !== false ? '<div class="sc-d">' + deltaHtml(a.delta24, '24h') + deltaHtml(a.delta7, '7d') + '</div>' : '') + '<div class="sc-sp big">' + XD.spark(a.spark, { w: 160, h: 40, color: a.color || '#fff' }) + '</div>' + statusHtml(a) + '</div>';
        }
        setOdo(st.querySelector('.odo-host'), a);
        body.querySelectorAll('.sp-dots i').forEach((d, k) => d.classList.toggle('on', k === i % list.length));
      }
      function tkBig(list) {
        const a = list[idx % list.length]; const el = body.querySelector('.tk-big'); if (!el || !a) return;
        el.style.setProperty('--pc', a.color || pinfo(a).color);
        if (el.dataset.id !== a.id) { el.dataset.id = a.id; el.innerHTML = badge(a) + '<div><span class="odo-host"></span><label>' + T(a.label) + ' · ' + T(pinfo(a).unit) + '</label></div>'; el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
        setOdo(el.querySelector('.odo-host'), a);
      }
      render();
      const off = ctx.on('social', render);
      return { destroy() { off(); clearInterval(timer); } };
    }
  });
})();
