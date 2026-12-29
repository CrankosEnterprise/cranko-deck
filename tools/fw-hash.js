'use strict';
// Impressão digital do código do firmware. Vai no manifest.json junto dos .bin e o test:esp confere:
// assim não dá para mudar o firmware e esquecer de compilar e enviar os binários novos.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FW = path.join(__dirname, '..', 'firmware');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function walk(p) {
  if (fs.statSync(p).isFile()) return [p];
  return fs.readdirSync(p).sort().reduce((a, n) => a.concat(walk(path.join(p, n))), []);
}
// quebras de linha normalizadas: o git troca LF por CRLF conforme o PC
function sourceHash() {
  const files = ['include', 'src', 'partitions.csv', 'platformio.ini', 'strip-paths.py'].reduce((a, n) => a.concat(walk(path.join(FW, n))), []);
  return sha(files.map((f) => path.relative(FW, f).replace(/\\/g, '/') + '\n' + fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).join('\0'));
}

module.exports = { sourceHash, sha };
