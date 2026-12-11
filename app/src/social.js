'use strict';
// Monitor de redes sociais: provedores por plataforma + histórico de seguidores
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');

const UA_BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_CRAWLER = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
const UA_API = 'CrankoDeck/1.0';

// "1.2M", "12,3 mil", "1,2 mi", "45K", "3 456", "12.345" -> número
function parseCount(s) {
  if (s == null) return NaN;
  const t = String(s).toLowerCase().replace(/ | /g, ' ').trim();
  const m = t.match(/(\d[\d.,\s]*)\s*(bilh(?:ões|ão|oes|ao)|bi|billion|b|milh(?:ões|ão|oes|ao)|mi|million|m|mil|thousand|k)?(?![a-zà-ú])/);
  if (!m) return NaN;
  const suffix = m[2];
  let num = m[1].trim();
  if (!suffix) return parseInt(num.replace(/[.,\s]/g, ''), 10);
  num = num.replace(/\s/g, '').replace(',', '.');
  const f = parseFloat(num);
  const mult = /^(bi|b)/.test(suffix) ? 1e9 : /^(milh|mi$|million|m$)/.test(suffix) ? 1e6 : 1e3;
  return Math.round(f * mult);
}

function normHandle(h) {
  let s = String(h || '').trim();
  s = s.replace(/^https?:\/\/(www\.)?[^/]+\//i, '').replace(/[/?#].*$/, '');
  return s.replace(/^@/, '');
}

function decodeEntities(s) {
  return String(s).replace(/&quot;/g, '"').replace(/&#039;|&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}
function metaContent(html, prop) {
  const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + prop.replace(/[:.]/g, '\\$&') + '["\'][^>]*content=["\']([^"\']*)["\']', 'i');
  const re2 = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']' + prop.replace(/[:.]/g, '\\$&') + '["\']', 'i');
  const m = html.match(re) || html.match(re2);
  return m ? decodeEntities(m[1]) : '';
}
function jsonPath(obj, p) {
  let cur = obj;
  for (const k of String(p || '').split('.').filter(Boolean)) { if (cur == null) return undefined; cur = cur[/^\d+$/.test(k) ? Number(k) : k]; }
  return cur;
}

const need = (ok, msg) => { if (!ok) throw new Error(msg); };

function makeProviders(ctx) {
  const get = async (url, headers) => {
    const r = await ctx.fetchFn(url, { headers: Object.assign({ 'User-Agent': UA_BROWSER, 'Accept-Language': 'en-US,en;q=0.9,pt-BR;q=0.8' }, headers || {}) });
    return r;
  };
  const getJson = async (url, headers) => {
    const r = await get(url, Object.assign({ Accept: 'application/json', 'User-Agent': UA_API }, headers || {}));
    need(r.ok, 'HTTP ' + r.status);
    return r.json();
  };
  const getHtml = async (url, ua) => {
    const r = await get(url, ua ? { 'User-Agent': ua } : {});
    need(r.ok, 'HTTP ' + r.status);
    return r.text();
  };
  const fromMeta = (html, re) => {
    const d = metaContent(html, 'og:description') || metaContent(html, 'description');
    const m = d.match(re);
    need(m, 'Não achei o número na página (bloqueio ou layout mudou)');
    const n = parseCount(m[1]);
    need(Number.isFinite(n), 'Número ilegível');
    return { count: n, approx: /[kmb]|mil|mi\b/i.test(m[1]) };
  };

  return {
    async youtube(a) {
      const h = normHandle(a.handle);
      need(h, 'Informe o @ do canal');
      const key = ctx.getSecret(a.id, 'apiKey');
      if (key) {
        const q = /^UC[\w-]{22}$/.test(h) ? 'id=' + h : 'forHandle=' + encodeURIComponent('@' + h);
        const j = await getJson('https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&' + q + '&key=' + encodeURIComponent(key));
        const it = j.items && j.items[0];
        need(it, 'Canal não encontrado');
        const st = it.statistics || {};
        need(!st.hiddenSubscriberCount, 'O canal esconde o número de inscritos');
        return { count: Number(st.subscriberCount), name: it.snippet && it.snippet.title, extra: { views: Number(st.viewCount), posts: Number(st.videoCount) } };
      }
      const html = await getHtml('https://www.youtube.com/@' + encodeURIComponent(h), UA_BROWSER).catch((e) => { throw e; });
      const m = html.match(/"subscriberCountText":\{[\s\S]{0,400}?"simpleText":"([^"]+?)"/i) || html.match(/([\d.,]+\s*(?:K|M|mil|mi)?)\s*(?:subscribers|inscritos)/i);
      need(m, 'Não achei os inscritos na página. Use uma chave da API do YouTube.');
      const n = parseCount(m[1]);
      need(Number.isFinite(n), 'Número ilegível');
      return { count: n, approx: true };
    },
    async github(a) {
      const h = normHandle(a.handle); need(h, 'Informe o usuário');
      const j = await getJson('https://api.github.com/users/' + encodeURIComponent(h));
      return { count: j.followers, name: j.name || j.login, extra: { posts: j.public_repos } };
    },
    async reddit(a) {
      let h = String(a.handle || '').trim().replace(/^https?:\/\/(www\.)?reddit\.com\//i, '').replace(/\/+$/, '');
      need(h, 'Informe r/subreddit ou u/usuario');
      const isUser = /^(u|user)\//i.test(h);
      h = h.replace(/^(r|u|user)\//i, '');
      const j = await getJson('https://www.reddit.com/' + (isUser ? 'user/' : 'r/') + encodeURIComponent(h) + '/about.json');
      const d = j.data || {};
      if (isUser) return { count: d.subreddit ? d.subreddit.subscribers : d.total_karma, name: d.name, extra: { posts: d.total_karma } };
      return { count: d.subscribers, name: d.display_name_prefixed, extra: { online: d.accounts_active } };
    },
    async bluesky(a) {
      const h = normHandle(a.handle); need(h, 'Informe o handle (nome.bsky.social)');
      const j = await getJson('https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=' + encodeURIComponent(h));
      return { count: j.followersCount, name: j.displayName || j.handle, extra: { posts: j.postsCount } };
    },
    async mastodon(a) {
      const m = String(a.handle || '').replace(/^@/, '').split('@');
      need(m.length === 2 && /^[a-z0-9.-]+$/i.test(m[1]), 'Use usuario@instancia.social');
      const j = await getJson('https://' + m[1] + '/api/v1/accounts/lookup?acct=' + encodeURIComponent(m[0]));
      return { count: j.followers_count, name: j.display_name || j.username, extra: { posts: j.statuses_count } };
    },
    async telegram(a) {
      const h = normHandle(a.handle); need(h, 'Informe o canal');
      const html = await getHtml('https://t.me/' + encodeURIComponent(h), UA_BROWSER);
      const m = html.match(/tgme_page_extra">\s*([\d\s., KMkm]+?)\s*(?:subscribers|members|inscritos|membros)/i);
      need(m, 'Canal/grupo público não encontrado');
      return { count: parseCount(m[1]), name: (html.match(/tgme_page_title[^>]*>\s*<span[^>]*>([^<]+)</i) || [])[1] };
    },
    async discord(a) {
      const code = normHandle(a.handle).replace(/^discord\.gg\//, '').replace(/^invite\//, ''); need(code, 'Informe o código do convite');
      const j = await getJson('https://discord.com/api/v10/invites/' + encodeURIComponent(code) + '?with_counts=true');
      return { count: j.approximate_member_count, name: j.guild && j.guild.name, approx: true, extra: { online: j.approximate_presence_count } };
    },
    async twitch(a) {
      const h = normHandle(a.handle).toLowerCase(); need(h, 'Informe o canal');
      const r = await get('https://decapi.me/twitch/followcount/' + encodeURIComponent(h), { 'User-Agent': UA_API });
      need(r.ok, 'HTTP ' + r.status);
      const n = parseInt(String(await r.text()).trim().replace(/[.,\s]/g, ''), 10);
      need(Number.isFinite(n), 'Canal não encontrado');
      return { count: n };
    },
    async kick(a) {
      const h = normHandle(a.handle).toLowerCase(); need(h, 'Informe o canal');
      const j = await getJson('https://kick.com/api/v2/channels/' + encodeURIComponent(h), { 'User-Agent': UA_BROWSER });
      const n = j.followers_count != null ? j.followers_count : j.followersCount;
      need(n != null, 'Sem contagem de seguidores'); return { count: n, name: j.user && j.user.username };
    },
    async instagram(a) {
      const h = normHandle(a.handle); need(h, 'Informe o usuário');
      return fromMeta(await getHtml('https://www.instagram.com/' + encodeURIComponent(h) + '/', UA_CRAWLER), /([\d.,\s]+[KMBkmb]?)\s*(?:Followers|seguidores)/i);
    },
    async threads(a) {
      const h = normHandle(a.handle); need(h, 'Informe o usuário');
      return fromMeta(await getHtml('https://www.threads.net/@' + encodeURIComponent(h), UA_CRAWLER), /([\d.,\s]+[KMBkmb]?)\s*(?:Followers|seguidores)/i);
    },
    async facebook(a) {
      const h = normHandle(a.handle); need(h, 'Informe o nome da página');
      const html = await getHtml('https://www.facebook.com/' + encodeURIComponent(h), UA_CRAWLER);
      try { return fromMeta(html, /([\d.,\s]+[KMBkmb]?)\s*(?:followers|seguidores)/i); } catch (_) { return fromMeta(html, /([\d.,\s]+[KMBkmb]?)\s*(?:likes|curtidas)/i); }
    },
    async tiktok(a) {
      const h = normHandle(a.handle); need(h, 'Informe o usuário');
      const html = await getHtml('https://www.tiktok.com/@' + encodeURIComponent(h), UA_BROWSER);
      const m = html.match(/"followerCount":(\d+)/);
      need(m, 'Não achei os seguidores (o TikTok bloqueou ou mudou o layout)');
      return { count: Number(m[1]) };
    },
    async x(a) {
      const h = normHandle(a.handle); need(h, 'Informe o usuário');
      const j = await getJson('https://cdn.syndication.twimg.com/widgets/followbutton/info.json?screen_names=' + encodeURIComponent(h));
      need(Array.isArray(j) && j[0] && j[0].followers_count != null, 'O X não liberou a contagem. Use Manual.');
      return { count: j[0].followers_count, name: j[0].name };
    },
    async pinterest(a) {
      const h = normHandle(a.handle); need(h, 'Informe o usuário');
      const html = await getHtml('https://www.pinterest.com/' + encodeURIComponent(h) + '/', UA_BROWSER);
      const f = metaContent(html, 'pinterestapp:followers');
      if (f) return { count: parseCount(f) };
      return fromMeta(html, /([\d.,\s]+[KMBkmb]?)\s*(?:followers|seguidores)/i);
    },
    async soundcloud(a) {
      const h = normHandle(a.handle); need(h, 'Informe o usuário');
      const html = await getHtml('https://soundcloud.com/' + encodeURIComponent(h), UA_BROWSER);
      const m = html.match(/"followers_count":(\d+)/);
      need(m, 'Não achei os seguidores na página'); return { count: Number(m[1]) };
    },
    async spotify(a) {
      const id = normHandle(a.handle).replace(/^artist\//, ''); need(id, 'Informe o ID do artista');
      const cid = ctx.getSecret(a.id, 'clientId'); const sec = ctx.getSecret(a.id, 'clientSecret');
      need(cid && sec, 'Informe Client ID e Client Secret do Spotify');
      const tr = await ctx.fetchFn('https://accounts.spotify.com/api/token', { method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(cid + ':' + sec).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' });
      need(tr.ok, 'Spotify recusou as chaves (HTTP ' + tr.status + ')');
      const tok = (await tr.json()).access_token;
      const j = await getJson('https://api.spotify.com/v1/artists/' + encodeURIComponent(id), { Authorization: 'Bearer ' + tok });
      return { count: j.followers.total, name: j.name };
    },
    async custom(a) {
      need(a.customUrl, 'Informe a URL do endpoint');
      const j = await getJson(a.customUrl);
      const v = jsonPath(j, a.customPath);
      const n = typeof v === 'number' ? v : parseCount(v);
      need(Number.isFinite(n), 'Não achei um número em "' + (a.customPath || '(raiz)') + '"');
      return { count: n };
    },
    async manual(a) {
      need(a.manualValue != null, 'Digite o número atual');
      return { count: a.manualValue };
    }
  };
}

class SocialService extends EventEmitter {
  constructor({ fetchFn, getAccounts, getSecret, getIntervalMin, historyFile }) {
    super();
    this.fetchFn = fetchFn; this.getAccounts = getAccounts; this.getSecret = getSecret || (() => '');
    this.getIntervalMin = getIntervalMin || (() => 15);
    this.historyFile = historyFile || '';
    this.state = new Map(); this.history = {}; this.timer = null; this.busy = false; this.saveTimer = null;
    this.providers = makeProviders({ fetchFn: (u, o) => this.fetchFn(u, o), getSecret: (id, n) => this.getSecret(id, n) });
    this._loadHistory();
  }

  _loadHistory() { try { if (this.historyFile) this.history = JSON.parse(fs.readFileSync(this.historyFile, 'utf8')) || {}; } catch (_) { this.history = {}; } }
  _saveSoon() {
    if (!this.historyFile) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { try { fs.mkdirSync(path.dirname(this.historyFile), { recursive: true }); fs.writeFileSync(this.historyFile, JSON.stringify(this.history)); } catch (_) { /* */ } }, 1500);
  }

  _record(id, value, now) {
    const h = this.history[id] || (this.history[id] = []);
    const last = h[h.length - 1];
    if (!last || last[1] !== value || now - last[0] >= 3600e3) h.push([now, value]);
    const cut = now - 120 * 86400e3;
    while (h.length > 3000 || (h.length && h[0][0] < cut)) h.shift();
    this._saveSoon();
  }

  start() { this.stop(); this.timer = setInterval(() => this.refreshAll(), Math.max(1, this.getIntervalMin()) * 60e3); if (this.timer.unref) this.timer.unref(); return this.refreshAll(true); }
  stop() { clearInterval(this.timer); this.timer = null; }

  async refreshOne(acc) {
    const fn = this.providers[acc.platform] || this.providers.manual;
    const prev = this.state.get(acc.id) || {};
    const now = Date.now();
    try {
      const r = await Promise.race([fn(acc), new Promise((_, rej) => setTimeout(() => rej(new Error('Tempo esgotado')), 20000))]);
      need(Number.isFinite(Number(r.count)), 'Resposta sem número');
      const count = Math.round(Number(r.count));
      this._record(acc.id, count, now);
      this.state.set(acc.id, { count, status: 'ok', error: '', approx: !!r.approx, name: r.name || prev.name || '', extra: r.extra || {}, updated: now, prevCount: prev.count });
    } catch (e) {
      this.state.set(acc.id, Object.assign({}, prev, { status: 'error', error: String(e && e.message || e).slice(0, 160), updated: prev.updated || 0, tried: now }));
    }
    return this.state.get(acc.id);
  }

  async refreshAll(force) {
    if (this.busy) return;
    this.busy = true;
    try {
      const accs = this.getAccounts();
      for (const a of accs) {
        const st = this.state.get(a.id);
        if (!force && st && st.tried && Date.now() - st.tried < 60e3) continue;
        await this.refreshOne(a);
      }
      const ids = new Set(accs.map((a) => a.id));
      for (const id of [...this.state.keys()]) if (!ids.has(id)) this.state.delete(id);
    } finally { this.busy = false; }
    this.emit('update', this.snapshot());
  }

  _valueAgo(id, ms, now) {
    const h = this.history[id] || [];
    if (!h.length) return null;
    const t = now - ms;
    let v = null;
    for (const p of h) { if (p[0] <= t) v = p[1]; else break; }
    return v == null ? h[0][1] : v;
  }

  _spark(id, now) {
    const h = this.history[id] || [];
    const out = [];
    for (let d = 13; d >= 0; d--) {
      const t = now - d * 86400e3;
      let v = null;
      for (const p of h) { if (p[0] <= t) v = p[1]; else break; }
      if (v != null) out.push(v);
    }
    const last = h.length ? h[h.length - 1][1] : null;
    if (last != null && out[out.length - 1] !== last) out.push(last);
    return out;
  }

  snapshot() {
    const now = Date.now();
    const accounts = this.getAccounts().map((a) => {
      const st = this.state.get(a.id) || { status: 'pending' };
      const has = st.count != null;
      const histSpan = (this.history[a.id] && this.history[a.id].length) ? now - this.history[a.id][0][0] : 0;
      return {
        id: a.id, platform: a.platform, label: a.label || st.name || a.handle || a.platform, handle: a.handle, color: a.color, goal: a.goal || 0, icon: a.icon || null,
        count: has ? st.count : null, status: st.status, error: st.error || '', approx: !!st.approx, name: st.name || '', extra: st.extra || {}, updated: st.updated || 0,
        grew: has && st.prevCount != null ? st.count - st.prevCount : 0,
        delta24: has ? st.count - this._valueAgo(a.id, 86400e3, now) : null,
        delta7: has ? st.count - this._valueAgo(a.id, 7 * 86400e3, now) : null,
        histDays: Math.round(histSpan / 86400e3 * 10) / 10,
        spark: this._spark(a.id, now)
      };
    });
    return { updated: now, accounts };
  }
}

module.exports = { SocialService, parseCount, normHandle, jsonPath, metaContent, makeProviders };
