'use strict';
// electron-builder (afterPack): grava o ícone e os dados do programa no "Cranko Deck.exe".
// O build usa signAndEditExecutable: false (o passo oficial baixa o winCodeSign, que falha ao extrair no Windows
// sem modo desenvolvedor) e, sem isto, o .exe ficava com o ícone do Electron: na barra de tarefas, nos atalhos
// e na lista de ícones da bandeja do Windows.
const path = require('path');

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const mod = require('rcedit'); const rcedit = mod.rcedit || mod.default || mod;
  const info = context.packager.appInfo;
  const exe = path.join(context.appOutDir, info.productFilename + '.exe');
  const root = context.packager.projectDir;
  const v = /^\d+\.\d+\.\d+/.exec(info.version)[0] + '.0';
  await rcedit(exe, {
    icon: path.join(root, 'assets', 'icon.ico'),
    'file-version': v, 'product-version': v,
    'version-string': {
      ProductName: info.productName, FileDescription: info.productName, CompanyName: 'CrankosEnterprise',
      OriginalFilename: info.productFilename + '.exe', InternalName: info.productName, LegalCopyright: '© ' + new Date().getFullYear() + ' CrankosEnterprise'
    }
  });
  console.log('  • ícone e dados gravados em', path.basename(exe));
};
