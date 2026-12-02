'use strict';
// Liga "celular conectado" -> túnel USB -> abrir painel no celular
const BROWSERS = new Set(['com.android.chrome', 'com.chrome.beta', 'com.sec.android.app.sbrowser', 'org.mozilla.firefox', 'com.microsoft.emmx', 'com.opera.browser', 'com.brave.browser', 'com.kiwibrowser.browser', 'com.duckduckgo.mobile.android']);

class Orchestrator {
  constructor({ adb, deck, store, sleep }) {
    this.adb = adb; this.deck = deck; this.store = store;
    this.sleep = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.lastResult = null;
    this.sending = false;
    this.closing = null;   // { until, timer } durante a contagem para desligar
  }

  attach() {
    this.adb.on('connected', (snap) => { this.onConnected(snap).catch(() => { /* ignora */ }); });
  }

  settings() { return this.store.get().settings; }

  async onConnected(snap) {
    const st = this.settings();
    if (st.deckOff) return;           // painel desligado de propósito: não abre nada
    await this.adb.ensureReverse(snap.serial, this.deck.port);
    if (st.adbStayAwake) await this.adb.stayAwake(snap.serial, true);
    if (!st.autoOpenOnPhone) return;
    await this.sleep(2200); // se o painel já estava aberto, ele reconecta sozinho pelo túnel
    if (this.deck.clientCount === 0) await this.sendToPhone();
  }

  waitHello(ms) {
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.deck.removeListener('hello', on); resolve(false); }, ms);
      const on = () => { clearTimeout(t); resolve(true); };
      this.deck.once('hello', on);
    });
  }

  async sendToPhone() {
    if (this.sending) return { ok: false, error: 'Já enviando…' };
    const a = this.adb; const st = this.settings();
    if (a.state.status !== 'connected') return { ok: false, error: 'Celular não conectado' };
    this.sending = true;
    try {
      const serial = a.state.serial;
      await a.ensureReverse(serial, this.deck.port);
      await a.wake(serial);
      const hello = this.waitHello(15000);
      const ok = await a.launch(serial, this.deck.port, st.phoneBrowser);
      if (!ok) { this.lastResult = { ok: false, error: 'Não foi possível abrir o navegador no celular' }; return this.lastResult; }
      if (st.autoTap) {
        const got = await hello;
        if (got) { await this.sleep(700); await a.tap(serial); }
      }
      this.lastResult = { ok: true };
      return this.lastResult;
    } finally { this.sending = false; }
  }

  powerState() { return { off: !!this.settings().deckOff, closing: !!this.closing, left: this.closing ? Math.max(0, Math.ceil((this.closing.until - Date.now()) / 1000)) : 0 }; }

  // Desligar o painel: contagem na tela do celular, depois fecha o navegador e apaga a tela
  async powerOff() {
    if (this.closing) return { ok: true, already: true };
    if (!this._viaAuto) this.autoMade = false;
    const st = this.settings(); const sec = Math.max(1, Math.min(30, st.offSeconds || 5));
    this.store.setSettings({ deckOff: true });
    this.deck.broadcast('bye', { sec });
    const until = Date.now() + sec * 1000;
    return new Promise((resolve) => {
      const timer = setTimeout(async () => {
        this.closing = null;
        try { await this.closePhone(); } catch (_) { /* */ }
        resolve({ ok: true });
      }, sec * 1000 + 400);
      this.closing = { until, timer, resolve };
    });
  }

  cancelPowerOff() {
    if (!this.closing) return { ok: false };
    clearTimeout(this.closing.timer); const r = this.closing.resolve; this.closing = null;
    this.store.setSettings({ deckOff: false });
    this.deck.broadcast('byecancel', {}); r && r({ ok: false, cancelled: true });
    return { ok: true };
  }

  async closePhone() {
    const a = this.adb; const st = this.settings();
    if (a.state.status !== 'connected') return { ok: true, usb: false };
    const serial = a.state.serial;
    if (st.adbStayAwake) await a.stayAwake(serial, false);          // senão a tela não apaga com o cabo ligado
    const fg = await a.foregroundPackage(serial);
    const mine = a.browserPackage(st.phoneBrowser);
    if (fg && (BROWSERS.has(fg) || fg === mine)) await a.forceStop(serial, fg);
    await a.home(serial);
    if (st.offSleepScreen !== false) await a.screenOff(serial);
    return { ok: true, usb: true, closed: fg };
  }

  // bloqueio/suspensão do PC: desliga sozinho e, ao voltar, liga de novo (só se foi o automático que desligou)
  async autoOff(reason) {
    const st = this.settings();
    if (st.autoOffLock === false || st.deckOff || this.closing) return { ok: false, skipped: true };
    this.autoMade = true; this._viaAuto = true;
    if (reason === 'suspend') {          // o PC vai dormir: sem contagem, melhor esforço
      this.store.setSettings({ deckOff: true });
      this.deck.broadcast('bye', { sec: 1 });
      try { await this.closePhone(); } catch (_) { /* */ }
      this._viaAuto = false;
      return { ok: true, quick: true };
    }
    try { return await this.powerOff(); } finally { this._viaAuto = false; }
  }
  async autoOn() {
    if (!this.autoMade) return { ok: false, skipped: true };
    this.autoMade = false;
    if (this.closing) { this.cancelPowerOff(); return { ok: true, cancelled: true }; }
    if (!this.settings().deckOff) return { ok: false, skipped: true };
    return this.powerOn();
  }

  // Ligar: acorda o celular e abre o painel
  async powerOn() {
    this.autoMade = false;
    if (this.closing) this.cancelPowerOff();
    this.store.setSettings({ deckOff: false });
    this.deck.broadcast('byecancel', {});
    const a = this.adb; const st = this.settings();
    if (a.state.status !== 'connected') return { ok: true, usb: false };
    const serial = a.state.serial;
    await a.ensureReverse(serial, this.deck.port);
    if (st.adbStayAwake) await a.stayAwake(serial, true);
    await a.wake(serial); await this.sleep(500);
    await a.dismissKeyguard(serial);
    const r = await this.sendToPhone();
    return Object.assign({ usb: true }, r);
  }

  async shutdown() {
    const st = this.settings();
    if (st.adbStayAwake && this.adb.state.status === 'connected') {
      await Promise.race([this.adb.stayAwake(this.adb.state.serial, false), this.sleep(1500)]);
    }
  }
}

module.exports = { Orchestrator };
