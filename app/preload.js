'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const CHANNELS = new Set([
  'state:get', 'config:get', 'config:save', 'settings:set', 'phone:send', 'adb:repair', 'adb:download',
  'action:test', 'deck:toggle', 'log:get', 'pin:status', 'pin:set', 'obs:status', 'obs:password', 'obs:test', 'pick:app', 'app:describe', 'icon:favicon', 'config:export', 'config:import',
  'win:minimize', 'win:maximize', 'win:close', 'open:external', 'system:list',
  'media:status', 'spotify:connect', 'spotify:disconnect', 'discord:secret', 'discord:connect', 'discord:forget',
  'webcam:status', 'webcam:toggle', 'webcam:switch', 'webcam:driver:check', 'webcam:driver:install', 'webcam:driver:uninstall', 'webcam:apk:install', 'webcam:apk:build', 'webcam:apk:open', 'webcam:apk:copy', 'webcam:apk:qr', 'webcam:apk:check',
  'power:battery-save', 'power:restore', 'update:check', 'update:apply', 'update:rollback', 'update:dismiss',
  'mini:open', 'mini:close', 'mini:toggle-ontop', 'mini:set-density', 'mini:config', 'mini:press', 'mini:cmd',
  'data:get', 'weather:search', 'weather:refresh', 'social:status', 'social:save', 'social:refresh', 'lan:info', 'lan:newkey',
  'esp:get', 'esp:save', 'esp:state', 'esp:ports', 'esp:disks', 'esp:vals', 'esp:image', 'esp:press', 'esp:pcMac', 'esp:cmd', 'esp:gesture', 'esp:apply', 'esp:resync', 'esp:reboot', 'esp:calibrate',
  'esp:wifi', 'esp:intro-get', 'esp:intro-save', 'esp:intro-play', 'esp:flash', 'esp:esptool', 'esp:import-phone', 'esp:export', 'esp:import'
]);
const LISTEN_CHANNELS = new Set(['mini:config', 'mini:data', 'mini:state', 'hub:config']);

contextBridge.exposeInMainWorld('api', {
  invoke: (channel, payload) => {
    if (!CHANNELS.has(channel)) return Promise.reject(new Error('Canal inválido: ' + channel));
    return ipcRenderer.invoke(channel, payload);
  },
  on: (channel, fn) => {
    if (!LISTEN_CHANNELS.has(channel) || typeof fn !== 'function') return () => {};
    const wrap = (_e, data) => fn(data);
    ipcRenderer.on(channel, wrap);
    return () => ipcRenderer.removeListener(channel, wrap);
  },
  pathForFile: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch (_) { return ''; } }
});
