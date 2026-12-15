'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const CHANNELS = new Set([
  'state:get', 'config:get', 'config:save', 'settings:set', 'phone:send', 'adb:repair', 'adb:download',
  'action:test', 'deck:toggle', 'log:get', 'pin:status', 'pin:set', 'obs:status', 'obs:password', 'obs:test', 'pick:app', 'app:describe', 'icon:favicon', 'config:export', 'config:import',
  'win:minimize', 'win:maximize', 'win:close', 'open:external', 'system:list',
  'media:status', 'spotify:connect', 'spotify:disconnect', 'discord:secret', 'discord:connect', 'discord:forget',
  'webcam:status', 'webcam:toggle', 'webcam:switch', 'webcam:driver:check', 'webcam:driver:install', 'webcam:driver:uninstall', 'webcam:apk:install', 'webcam:apk:build', 'webcam:apk:open', 'webcam:apk:copy', 'webcam:apk:qr', 'webcam:apk:check',
  'power:battery-save', 'power:restore', 'update:check', 'update:apply', 'update:rollback', 'update:dismiss',
  'data:get', 'weather:search', 'weather:refresh', 'social:status', 'social:save', 'social:refresh', 'lan:info', 'lan:newkey',
  'esp:get', 'esp:save', 'esp:state', 'esp:ports', 'esp:disks', 'esp:vals', 'esp:image', 'esp:press', 'esp:pcMac', 'esp:cmd', 'esp:gesture', 'esp:apply', 'esp:resync', 'esp:reboot', 'esp:calibrate',
  'esp:wifi', 'esp:flash', 'esp:esptool', 'esp:import-phone', 'esp:export', 'esp:import'
]);

contextBridge.exposeInMainWorld('api', {
  invoke: (channel, payload) => {
    if (!CHANNELS.has(channel)) return Promise.reject(new Error('Canal inválido: ' + channel));
    return ipcRenderer.invoke(channel, payload);
  },
  pathForFile: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch (_) { return ''; } }
});
