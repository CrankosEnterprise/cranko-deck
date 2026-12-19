'use strict';
// Bateria dos aparelhos sem fio (fone, controle, mouse, teclado) para a página Baterias da placa.
// Quem lê é o worker nativo "bat" (src/helper/cranko-helper.cs): cada aparelho conhecido tem lá o próprio protocolo.
// Sem o worker nativo não há leitura: o Add-Type do PowerShell usaria o mesmo compilador que falhou.
const EventEmitter = require('events');
const { PsWorker } = require('./psworker');

const SLOTS = 4;   // linhas que a página mostra (shared/esp/layout.js, pageBattery)
const PS1 = "[Console]::Out.WriteLine('{\"error\":\"Leitor de bateria indisponível (o worker nativo não compilou)\"}')\nStart-Sleep -Seconds 86400\n";
const STATE = { discharge: 'Descarregando', charging: 'Carregando', full: 'Carga completa', sleep: 'Dormindo' };

class Batteries extends EventEmitter {
  constructor({ dir }) {
    super();
    this.w = new PsWorker({ dir, name: 'xd-battery', script: PS1, stream: true, native: 'bat' });
    this.devs = []; this.error = ''; this.active = false; this.at = 0;
    this.w.on('line', (l) => {
      let j; try { j = JSON.parse(l); } catch (_) { return; }
      if (j.error) { this.error = j.error; this.emit('change'); return; }
      this.error = ''; this.devs = Array.isArray(j.devs) ? j.devs : []; this.at = Date.now(); this.emit('change');
    });
    this.w.on('exit', () => { if (this.active) setTimeout(() => this.active && this.w.start(), 3000); });
  }
  setActive(on) {
    if (on === this.active) return; this.active = on;
    if (on) this.w.start(); else { this.w.stop(); this.devs = []; this.at = 0; }
  }
  stop() { this.setActive(false); }
  list() { return this.devs.slice(); }

  // valores bt.* da página: aparelhos ligados primeiro, na ordem da tabela do worker
  vals() {
    const v = {}; const list = this.devs.filter((d) => d.on).concat(this.devs.filter((d) => !d.on)).slice(0, SLOTS);
    for (let i = 0; i < SLOTS; i++) {
      const p = 'bt.' + i; const d = list[i];
      if (!d) { v[p + '.on'] = 0; continue; }
      const has = d.on && d.pct >= 0;
      v[p + '.on'] = 1; v[p + '.name'] = d.name; v[p + '.k'] = d.kind; v[p + '.conn'] = d.on ? 1 : 0; v[p + '.has'] = has ? 1 : 0;
      v[p + '.pct'] = has ? d.pct + '%' : ''; v[p + '.p'] = has ? d.pct * 10 : 0;
      v[p + '.low'] = has && d.pct <= 20 && d.st !== 'charging' ? 1 : 0; v[p + '.chg'] = has && (d.st === 'charging' || d.st === 'full') ? 1 : 0;
      v[p + '.st'] = !d.on ? 'Desligado' : (STATE[d.st] || (has ? 'Ligado' : 'Ligado · não informa bateria'));
    }
    v['bt.msg'] = list.length ? '' : (this.error || (this.at ? 'Nenhum aparelho sem fio conhecido' : 'Procurando aparelhos…'));
    return v;
  }
}

module.exports = { Batteries };
