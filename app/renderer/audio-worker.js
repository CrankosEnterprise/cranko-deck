/* Cranko Deck - captura o áudio que sai do PC (loopback) e manda só as barras para o celular */
(function () {
  'use strict';
  const api = window.audioApi; const B = window.XDAudioBands;
  const BANDS = 48; const FPS = 30;
  let ctx = null; let stream = null; let timer = 0; let pcmOn = false; let wl = null;
  const setOn = (v) => { pcmOn = !!v; if (wl) { try { wl.port.postMessage({ on: pcmOn }); } catch (_) { /* */ } } };
  if (api.getConfig) { api.getConfig().then((c) => setOn(c && c.pcm)).catch(() => { /* */ }); api.onConfig((c) => setOn(c.pcm)); }

  async function start() {
    try {
      // o processo principal responde com o áudio do sistema (loopback); o vídeo é só exigência da API e é descartado
      // sem eco/ruído/ganho automático: esses filtros do Chrome são feitos para voz e estragam música (chiado, "bombeamento")
      const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000 };
      try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: raw }); } catch (_) { stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }); }
      stream.getVideoTracks().forEach((t) => { t.stop(); stream.removeTrack(t); });
      if (!stream.getAudioTracks().length) throw new Error('sem trilha de áudio');
      stream.getAudioTracks().forEach((t) => { try { t.applyConstraints({ echoCancellation: false, noiseSuppression: false, autoGainControl: false }).catch(() => { /* */ }); } catch (_) { /* */ } });
      ctx = new AudioContext({ sampleRate: 48000 });
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0.6; an.minDecibels = -85; an.maxDecibels = -20;
      src.connect(an);
      // caixa de som: manda o áudio inteiro (PCM 16 bits estéreo) quando o PC pedir; o processador não escreve saída, então não dobra o som
      // 1º: lê o som direto da trilha (sem depender do relógio da saída do WebAudio: era isso que gerava falha e chiado). 2º: AudioWorklet. 3º: ScriptProcessor.
      let direct = false;
      if (window.XDTrackPcm && !window.__xdNoTrack) {
        direct = window.XDTrackPcm.start(stream.getAudioTracks()[0], () => pcmOn, (b) => api.pcm(b), () => { direct = false; });
      }
      try {
        if (direct) throw new Error('captura direta ativa');
        await ctx.audioWorklet.addModule('audio-pcm-worklet.js');
        wl = new AudioWorkletNode(ctx, 'xd-pcm', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
        wl.port.onmessage = (e) => { if (pcmOn && e.data && e.data.byteLength) api.pcm(e.data); };
        src.connect(wl); wl.connect(ctx.destination); wl.port.postMessage({ on: pcmOn });
      } catch (_) { wl = null; }
      const sp = ctx.createScriptProcessor(direct || wl ? 16384 : 4096, 2, 2);
      let tail = 0;
      sp.onaudioprocess = (e) => {
        if (wl || direct) return;
        if (!pcmOn) return;
        const l = e.inputBuffer.getChannelData(0); const r = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : l;
        const n = l.length; const out = new Int16Array(n * 2); let peak = 0;
        for (let i = 0; i < n; i++) {
          const a = Math.max(-1, Math.min(1, l[i])); const b = Math.max(-1, Math.min(1, r[i]));
          if (a > peak) peak = a; else if (-a > peak) peak = -a;
          out[i * 2] = a < 0 ? a * 32768 : a * 32767; out[i * 2 + 1] = b < 0 ? b * 32768 : b * 32767;
        }
        if (peak > 0.0008) tail = 12; else if (tail > 0) tail--; else return;      // silêncio longo não é enviado
        api.pcm(out.buffer);
      };
      if (!wl && !direct) { src.connect(sp); sp.connect(ctx.destination); }
      const buf = new Uint8Array(an.frequencyBinCount);
      timer = setInterval(() => {
        an.getByteFrequencyData(buf);
        api.frame(B.bands(buf, BANDS, ctx.sampleRate));
      }, Math.round(1000 / FPS));
      window.__xdMode = direct ? 'trilha' : (wl ? 'worklet' : 'script');
      api.status({ ok: true });
    } catch (e) { api.status({ ok: false, error: String(e && e.message || e) }); }
  }
  addEventListener('beforeunload', () => { clearInterval(timer); try { stream && stream.getTracks().forEach((t) => t.stop()); ctx && ctx.close(); } catch (_) { /* */ } });
  start();
})();
