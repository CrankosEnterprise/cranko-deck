'use strict';
// Ponte mínima da janela oculta de captura de áudio: só envia barras e status
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('audioApi', {
  frame: (arr) => { if (Array.isArray(arr) && arr.length <= 128) ipcRenderer.send('audio:frame', arr); },
  pcm: (buf) => { if (Object.prototype.toString.call(buf) === '[object ArrayBuffer]' && buf.byteLength <= 65536) ipcRenderer.send('audio:pcm', buf); },
  getConfig: () => ipcRenderer.invoke('audio:cfg'),
  onConfig: (fn) => ipcRenderer.on('audio:config', (e, c) => { try { fn(c || {}); } catch (_) { /* */ } }),
  status: (s) => ipcRenderer.send('audio:status', { ok: !!(s && s.ok), error: String((s && s.error) || '').slice(0, 200) })
});
