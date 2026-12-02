'use strict';
// Cotações (dólar, euro, bitcoin) via AwesomeAPI, grátis e sem chave
const EventEmitter = require('events');
const URL_ = 'https://economia.awesomeapi.com.br/last/USD-BRL,EUR-BRL,BTC-BRL';
const LABELS = { USDBRL: ['USD', 'Dólar'], EURBRL: ['EUR', 'Euro'], BTCBRL: ['BTC', 'Bitcoin'] };

function parseQuotes(j) {
  const items = [];
  for (const k of Object.keys(LABELS)) {
    const q = j && j[k]; if (!q) continue;
    const price = Number(q.bid); const pct = Number(q.pctChange);
    if (!Number.isFinite(price)) continue;
    items.push({ id: LABELS[k][0], label: LABELS[k][1], price, pct: Number.isFinite(pct) ? pct : 0 });
  }
  return items;
}

class QuotesService extends EventEmitter {
  constructor({ fetchFn, intervalMs }) { super(); this.fetchFn = fetchFn; this.intervalMs = intervalMs || 5 * 60 * 1000; this.last = { ok: false, items: [], updated: 0 }; this.timer = null; }
  get() { return this.last; }
  async refresh() {
    try {
      const r = await this.fetchFn(URL_);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const items = parseQuotes(await r.json());
      if (!items.length) throw new Error('resposta vazia');
      this.last = { ok: true, items, updated: Date.now() };
    } catch (e) { this.last = Object.assign({}, this.last, { ok: this.last.items.length > 0, error: String(e && e.message || e) }); }
    this.emit('update', this.last); return this.last;
  }
  start() { this.refresh(); this.timer = setInterval(() => this.refresh(), this.intervalMs); }
  stop() { clearInterval(this.timer); }
}
module.exports = { QuotesService, parseQuotes };
