/* Cranko Deck - captura o som do PC na thread de áudio (não perde bloco quando a janela está ocupada) */
class XdPcm extends AudioWorkletProcessor {
  constructor() {
    super(); this.N = 2048; this.buf = new Int16Array(this.N * 2); this.i = 0; this.peak = 0; this.tail = 0; this.on = false;
    this.port.onmessage = (e) => { this.on = !!(e.data && e.data.on); this.i = 0; };
  }
  process(inputs) {
    const inp = inputs[0]; if (!inp || !inp.length || !this.on) return true;
    const l = inp[0]; const r = inp[1] || l;
    for (let k = 0; k < l.length; k++) {
      const a = Math.max(-1, Math.min(1, l[k])); const b = Math.max(-1, Math.min(1, r[k]));
      const pa = a < 0 ? -a : a; if (pa > this.peak) this.peak = pa;
      this.buf[this.i * 2] = a < 0 ? a * 32768 : a * 32767; this.buf[this.i * 2 + 1] = b < 0 ? b * 32768 : b * 32767;
      if (++this.i >= this.N) {
        if (this.peak > 0.0008) this.tail = 12; else if (this.tail > 0) this.tail--;
        if (this.peak > 0.0008 || this.tail > 0) { this.port.postMessage(this.buf.buffer, [this.buf.buffer]); this.buf = new Int16Array(this.N * 2); }
        this.i = 0; this.peak = 0;
      }
    }
    return true;
  }
}
registerProcessor('xd-pcm', XdPcm);
