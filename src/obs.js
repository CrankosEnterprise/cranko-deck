'use strict';
// Cliente mínimo do OBS Studio (obs-websocket v5, porta 4455) sem dependências
const net = require('net');
const crypto = require('crypto');

const sha256b64 = (s) => crypto.createHash('sha256').update(s).digest('base64');

function frame(text) {
  const payload = Buffer.from(text, 'utf8'); const mask = crypto.randomBytes(4);
  let head;
  if (payload.length < 126) head = Buffer.from([0x81, 0x80 | payload.length]);
  else if (payload.length < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 0x80 | 126; head.writeUInt16BE(payload.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 0x80 | 127; head.writeBigUInt64BE(BigInt(payload.length), 2); }
  const body = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) body[i] = payload[i] ^ mask[i % 4];
  return Buffer.concat([head, mask, body]);
}

// lê quadros de texto do servidor (sem máscara)
function parseFrames(buf) {
  const out = []; let o = 0;
  while (buf.length - o >= 2) {
    const op = buf[o] & 15; let len = buf[o + 1] & 127; let p = o + 2;
    if (len === 126) { if (buf.length - p < 2) break; len = buf.readUInt16BE(p); p += 2; }
    else if (len === 127) { if (buf.length - p < 8) break; len = Number(buf.readBigUInt64BE(p)); p += 8; }
    if (buf.length - p < len) break;
    out.push({ op, data: buf.subarray(p, p + len) }); o = p + len;
  }
  return { frames: out, rest: buf.subarray(o) };
}

// Executa um pedido: conecta, autentica, envia, devolve a resposta e fecha.
function obsRequest({ host, port, password, type, data, timeoutMs }) {
  return new Promise((resolve) => {
    let done = false; let buf = Buffer.alloc(0); let upgraded = false; let reqId = 'xd' + Date.now();
    const sock = net.connect({ host: host || '127.0.0.1', port: port || 4455 });
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); try { sock.destroy(); } catch (_) { /* */ } resolve(r); };
    const timer = setTimeout(() => finish({ ok: false, error: 'OBS não respondeu' }), timeoutMs || 4000);
    sock.on('error', () => finish({ ok: false, error: 'Não consegui falar com o OBS (ele está aberto e o WebSocket ligado?)' }));
    sock.on('connect', () => {
      const key = crypto.randomBytes(16).toString('base64');
      sock.write('GET / HTTP/1.1\r\nHost: ' + (host || '127.0.0.1') + ':' + (port || 4455) + '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ' + key + '\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: obswebsocket.json\r\n\r\n');
    });
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const i = buf.indexOf('\r\n\r\n'); if (i < 0) return;
        if (!/^HTTP\/1\.1 101/.test(buf.subarray(0, 20).toString())) return finish({ ok: false, error: 'O OBS recusou a conexão' });
        upgraded = true; buf = buf.subarray(i + 4);
      }
      const { frames, rest } = parseFrames(buf); buf = rest;
      for (const f of frames) {
        if (f.op !== 1) continue;
        let m; try { m = JSON.parse(f.data.toString('utf8')); } catch (_) { continue; }
        if (m.op === 0) { // Hello
          const id = { op: 1, d: { rpcVersion: 1 } };
          if (m.d && m.d.authentication) {
            if (!password) return finish({ ok: false, error: 'O OBS pede senha: informe em Ajustes › OBS' });
            const secret = sha256b64(password + m.d.authentication.salt);
            id.d.authentication = sha256b64(secret + m.d.authentication.challenge);
          }
          sock.write(frame(JSON.stringify(id)));
        } else if (m.op === 2) { // Identified
          sock.write(frame(JSON.stringify({ op: 6, d: { requestType: type, requestId: reqId, requestData: data || {} } })));
        } else if (m.op === 7 && m.d && m.d.requestId === reqId) {
          const st = m.d.requestStatus || {};
          finish(st.result ? { ok: true, data: m.d.responseData || {} } : { ok: false, error: st.comment || 'O OBS recusou o comando' });
        }
      }
    });
    sock.on('close', () => finish({ ok: false, error: 'Conexão com o OBS fechada (senha incorreta?)' }));
  });
}

// comandos amigáveis → pedidos do OBS
async function obsCommand(opts, cmd, arg) {
  const req = (type, data) => obsRequest(Object.assign({}, opts, { type, data }));
  switch (cmd) {
    case 'scene': if (!arg) return { ok: false, error: 'Informe o nome da cena' }; return req('SetCurrentProgramScene', { sceneName: arg });
    case 'record': return req('ToggleRecord');
    case 'stream': return req('ToggleStream');
    case 'replay': return req('SaveReplayBuffer');
    case 'virtualcam': return req('ToggleVirtualCam');
    case 'mute': if (!arg) return { ok: false, error: 'Informe o nome da fonte de áudio' }; return req('ToggleInputMute', { inputName: arg });
    default: return { ok: false, error: 'Comando do OBS desconhecido' };
  }
}

module.exports = { obsRequest, obsCommand, frame, parseFrames, sha256b64 };
