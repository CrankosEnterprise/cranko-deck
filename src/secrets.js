'use strict';
// Guarda chaves de API cifradas (Electron safeStorage / DPAPI do Windows)
const fs = require('fs');
const path = require('path');

class Secrets {
  constructor({ file, safeStorage }) { this.file = file; this.ss = safeStorage; this.map = {}; this._load(); }
  _load() { try { this.map = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (_) { this.map = {}; } }
  _save() { try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.map)); } catch (_) { /* */ } }
  available() { return !!(this.ss && this.ss.isEncryptionAvailable && this.ss.isEncryptionAvailable()); }
  set(id, name, value) {
    const k = id + ':' + name;
    if (!value) { delete this.map[k]; this._save(); return true; }
    if (!this.available()) return false; // nunca grava chave em texto puro
    this.map[k] = this.ss.encryptString(String(value)).toString('base64');
    this._save(); return true;
  }
  get(id, name) {
    const v = this.map[id + ':' + name];
    if (!v || !this.available()) return '';
    try { return this.ss.decryptString(Buffer.from(v, 'base64')); } catch (_) { return ''; }
  }
  has(id, name) { return !!this.map[id + ':' + name]; }
  clearAccount(id) { for (const k of Object.keys(this.map)) if (k.startsWith(id + ':')) delete this.map[k]; this._save(); }
}

module.exports = { Secrets };
