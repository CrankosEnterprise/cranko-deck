'use strict';
// Transportes até a placa: cabo USB (serial, principal) e Wi-Fi (TCP, reserva). Os dois levam os mesmos quadros.
const EventEmitter = require('events');
const net = require('net');
const dgram = require('dgram');

// conversores USB-serial usados nas CYD e placas ESP32 comuns
const USB_IDS = [['1a86', '7523'], ['1a86', '55d4'], ['10c4', 'ea60'], ['0403', '6001'], ['303a', '1001']];
function isEspPort(p) {
  const v = String(p.vendorId || '').toLowerCase(); const d = String(p.productId || '').toLowerCase();
  return USB_IDS.some(([a, b]) => a === v && b === d) || /CH340|CH910|CP210|USB-SERIAL/i.test(String(p.manufacturer || '') + ' ' + String(p.friendlyName || ''));
}

let SerialPort = null;
function serialLib() {
  if (SerialPort) return SerialPort;
  try { SerialPort = require('serialport').SerialPort; } catch (e) { SerialPort = null; }
  return SerialPort;
}

async function listPorts() {
  const SP = serialLib(); if (!SP) return [];
  try { return (await SP.list()).map((p) => ({ path: p.path, vendorId: p.vendorId || '', productId: p.productId || '', manufacturer: p.manufacturer || p.friendlyName || '', esp: isEspPort(p) })); } catch (_) { return []; }
}

class SerialTransport extends EventEmitter {
  constructor(path, baud) { super(); this.kind = 'usb'; this.path = path; this.baud = baud; this.port = null; }
  open() {
    const SP = serialLib(); if (!SP) return Promise.reject(new Error('Módulo serialport ausente (rode npm install)'));
    return new Promise((resolve, reject) => {
      // hupcl:false e DTR/RTS desligados logo ao abrir: a CYD reinicia se esses sinais mudarem
      const p = new SP({ path: this.path, baudRate: this.baud, autoOpen: false, hupcl: false, rtscts: false });
      p.open((err) => {
        if (err) return reject(err);
        p.set({ dtr: false, rts: false }, () => { /* algumas placas não aceitam: segue */ });
        this.port = p;
        p.on('data', (d) => this.emit('data', d));
        p.on('close', () => this.emit('close'));
        p.on('error', (e) => this.emit('error', e));
        resolve();
      });
    });
  }
  write(buf) { return new Promise((resolve) => { if (!this.port) return resolve(false); this.port.write(buf, (e) => (e ? resolve(false) : this.port && this.port.drain(() => resolve(true)))); }); }
  setBaud(baud) { return new Promise((resolve) => { if (!this.port) return resolve(false); this.port.update({ baudRate: baud }, (e) => { if (!e) this.baud = baud; resolve(!e); }); }); }
  close() { const p = this.port; this.port = null; if (p) { try { p.close(); } catch (_) { /* */ } } }
  // reinicia a placa pelos sinais do cabo (EN), como o botão RST
  reset() { const p = this.port; if (!p) return; p.set({ dtr: false, rts: true }, () => setTimeout(() => p.set({ dtr: false, rts: false }), 120)); }
}

// conexão TCP aceita do lado do PC (a placa é quem conecta, achando o PC pelo anúncio UDP)
class TcpTransport extends EventEmitter {
  constructor(sock) {
    super(); this.kind = 'wifi'; this.sock = sock; this.path = sock.remoteAddress;
    sock.setNoDelay(true);
    sock.on('data', (d) => this.emit('data', d)); sock.on('close', () => this.emit('close')); sock.on('error', (e) => this.emit('error', e));
  }
  open() { return Promise.resolve(); }
  write(buf) { return new Promise((resolve) => { if (!this.sock || this.sock.destroyed) return resolve(false); this.sock.write(buf, (e) => resolve(!e)); }); }
  close() { try { this.sock.destroy(); } catch (_) { /* */ } }
  reset() { /* sem sinal de reset pela rede */ }
}

// servidor Wi-Fi: escuta conexões da placa e anuncia o PC na rede (UDP 47800)
class WifiServer extends EventEmitter {
  constructor() { super(); this.server = null; this.udp = null; this.beacon = null; this.port = 0; }
  start(port, name) {
    if (this.server) return;
    this.port = port;
    this.server = net.createServer((sock) => this.emit('connection', new TcpTransport(sock)));
    this.server.on('error', (e) => { this.emit('error', e); this.stop(); });
    this.server.listen(port, '0.0.0.0');
    try {
      this.udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      this.udp.on('error', () => { /* sem anúncio */ });
      this.udp.bind(() => { try { this.udp.setBroadcast(true); } catch (_) { /* */ } });
      const msg = Buffer.from(JSON.stringify({ cd: 1, port, name: name || 'Cranko Deck' }));
      this.beacon = setInterval(() => { try { this.udp.send(msg, 47800, '255.255.255.255'); } catch (_) { /* */ } }, 2000);
    } catch (_) { /* */ }
  }
  stop() {
    clearInterval(this.beacon); this.beacon = null;
    if (this.udp) { try { this.udp.close(); } catch (_) { /* */ } this.udp = null; }
    if (this.server) { try { this.server.close(); } catch (_) { /* */ } this.server = null; }
  }
}

module.exports = { listPorts, isEspPort, SerialTransport, TcpTransport, WifiServer };
