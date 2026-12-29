'use strict';
// Testes rápidos do protocolo da placa e do pacote de fontes/ícones: node tools/test-protocol.js
const assert = require('assert');
const { T, encode, Decoder, crc16 } = require('../app/src/esp/protocol');
const { buildPack, parsePack } = require('../shared/esp/pack');

// CRC16-CCITT (FALSE) de "123456789" = 0x29B1
assert.strictEqual(crc16(Buffer.from('123456789'), 0, 9), 0x29B1);

// ida e volta, com lixo no meio e quadro corrompido
const d = new Decoder(); const got = [];
d.on('frame', (f) => got.push(f));
const a = encode(T.HELLO, { fw: 1 }); const b = encode(T.PACK_DATA, Buffer.alloc(5000, 7)); const c = encode(T.PING, null);
const broken = Buffer.from(b); broken[100] ^= 0xFF;
const stream = Buffer.concat([Buffer.from('ets Jun  8 2016 boot\r\n'), a, broken, c, b]);
for (let i = 0; i < stream.length; i += 37) d.feed(stream.subarray(i, i + 37));
assert.deepStrictEqual(got.map((f) => f.type), [T.HELLO, T.PING, T.PACK_DATA]);
assert.strictEqual(JSON.parse(got[0].payload).fw, 1);
assert.strictEqual(got[2].payload.length, 5000);

// pacote: fonte + ícone
const glyph = { cp: 65, w: 3, h: 2, xoff: 0, yoff: -2, adv: 4, bits: new Uint8Array([0xF0, 0x80, 0x0F, 0x10]) };
const pack = buildPack([{ size: 12, asc: 10, desc: 3, glyphs: [glyph] }], [{ id: 7, w: 2, h: 1, data: new Uint8Array([1, 2, 255, 3, 4, 128]) }]);
const p = parsePack(pack);
assert.strictEqual(p.fonts[0].map.get(65).adv, 4);
assert.strictEqual(p.fonts[0].bits[0], 0xF0);
assert.strictEqual(p.icons.get(7).data[5], 128);
assert.strictEqual(pack.length % 4, 0);
// abertura: quadros JPEG com tabela de posições e hash
const INTRO = require('../shared/esp/intro');
const fr = [new Uint8Array([0xFF, 0xD8, 1, 2, 0xFF, 0xD9]), new Uint8Array([0xFF, 0xD8, 3, 0xFF, 0xD9])];
const ib = INTRO.build(fr, 12); const ii = INTRO.parse(ib);
assert.strictEqual(ii.n, 2); assert.strictEqual(ii.fps, 12); assert.strictEqual(ii.offs[0], 16 + 3 * 4); assert.strictEqual(ii.offs[2], ib.length);
assert.deepStrictEqual(Array.from(INTRO.frame(ib, ii, 1)), Array.from(fr[1]));
assert.ok(INTRO.valid(ib));
const ibad = Uint8Array.from(ib); ibad[ibad.length - 2] ^= 1; assert.ok(!INTRO.valid(ibad));
assert.strictEqual(INTRO.parse(ib.subarray(0, ib.length - 1)), null);
console.log('protocolo, pacote e abertura: ok');

// firmware do botão Atualizar (assets/firmware): binários inteiros e compilados do código atual
const fs = require('fs'); const os = require('os'); const path = require('path');
const { sourceHash, sha } = require('./fw-hash');
const FWD = path.join(__dirname, '..', 'assets', 'firmware');
const man = JSON.parse(fs.readFileSync(path.join(FWD, 'manifest.json'), 'utf8'));
assert.strictEqual(man.version, require('../shared/esp/spec').FW_VERSION, 'assets/firmware é de outra versão: rode npm run fw:build');
assert.strictEqual(man.source, sourceHash(), 'o código do firmware mudou depois da compilação: rode npm run fw:build e faça commit de assets/firmware');
for (const q of man.parts) assert.strictEqual(sha(fs.readFileSync(path.join(FWD, q.file))), q.sha256, q.file + ' não confere com o manifest');
// o gravador fica com o firmware mais novo que achar, e nunca com o que está dentro do app.asar
const { Flasher } = require('../app/src/esp/flasher');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cranko-fw-'));
try {
  const mk = (n, version, built, bin) => { const d = path.join(tmp, n); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'manifest.json'), JSON.stringify({ version, built, parts: [{ offset: '0x0', file: 'a.bin' }] })); if (bin !== false) fs.writeFileSync(path.join(d, 'a.bin'), 'x'); return d; };
  const pick = (...dirs) => { const f = new Flasher({ candidates: [], toolsDir: tmp, firmwareDirs: dirs }).firmware(); return f && path.relative(tmp, f.dir); };
  const v18 = mk('v18', 18, '2026-12-01T00:00:00Z'); const v18b = mk('v18b', 18, '2026-12-02T00:00:00Z'); const v19 = mk('v19', 19, '2026-11-01T00:00:00Z');
  assert.strictEqual(pick(v18, v19), 'v19'); assert.strictEqual(pick(v19, v18), 'v19');
  assert.strictEqual(pick(v18, v18b), 'v18b'); assert.strictEqual(pick(v18, mk('v20', 20, '', false)), 'v18');
  assert.strictEqual(pick(v18, mk('app.asar/assets/firmware', 21, '')), 'v18'); assert.strictEqual(pick(path.join(tmp, 'nada')), null);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log('firmware do app (v' + man.version + '): ok');
