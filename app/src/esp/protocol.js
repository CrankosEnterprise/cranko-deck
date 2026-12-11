'use strict';
// Quadros entre o PC e a placa (cabo USB serial ou Wi-Fi TCP), iguais em firmware/src/link.cpp:
//   [0xA5][tipo u8][tamanho u32 LE][dados][CRC16-CCITT u16 LE (sobre tipo+tamanho+dados)]
const { EventEmitter } = require('events');
const SPEC = require('../../../shared/esp/spec');

const T = SPEC.FRAME; const SYNC = T.SYNC; const MAX = SPEC.MAX_FRAME;

function crc16(buf, start, end, crc) {
  crc = crc === undefined ? 0xFFFF : crc;
  for (let i = start; i < end; i++) {
    crc ^= buf[i] << 8;
    for (let b = 0; b < 8; b++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
  }
  return crc;
}

function encode(type, payload) {
  let data = payload;
  if (data == null) data = Buffer.alloc(0);
  else if (!Buffer.isBuffer(data)) data = Buffer.from(typeof data === 'string' ? data : JSON.stringify(data), 'utf8');
  if (data.length > MAX) throw new Error('Quadro grande demais (' + data.length + ' bytes)');
  const out = Buffer.alloc(1 + 1 + 4 + data.length + 2);
  out[0] = SYNC; out[1] = type; out.writeUInt32LE(data.length, 2); data.copy(out, 6);
  out.writeUInt16LE(crc16(out, 1, 6 + data.length), 6 + data.length);
  return out;
}

// lê quadros de um fluxo de bytes; ressincroniza sozinho se vier lixo (ex.: mensagens de boot da placa)
class Decoder extends EventEmitter {
  constructor() { super(); this.buf = Buffer.alloc(0); this.bad = 0; }
  feed(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : Buffer.from(chunk);
    for (;;) {
      const s = this.buf.indexOf(SYNC);
      if (s < 0) { if (this.buf.length) this.emit('noise', this.buf); this.buf = Buffer.alloc(0); return; }
      if (s > 0) { this.emit('noise', this.buf.subarray(0, s)); this.buf = this.buf.subarray(s); }
      if (this.buf.length < 6) return;
      const len = this.buf.readUInt32LE(2);
      if (len > MAX) { this.bad++; this.buf = this.buf.subarray(1); continue; }
      if (this.buf.length < 8 + len) return;
      const crc = this.buf.readUInt16LE(6 + len);
      if (crc16(this.buf, 1, 6 + len) !== crc) { this.bad++; this.buf = this.buf.subarray(1); continue; }
      const type = this.buf[1]; const payload = Buffer.from(this.buf.subarray(6, 6 + len));
      this.buf = this.buf.subarray(8 + len);
      this.emit('frame', { type, payload });
    }
  }
}

function json(payload) { try { return JSON.parse(payload.toString('utf8')); } catch (_) { return null; } }

module.exports = { T, encode, Decoder, crc16, json };
