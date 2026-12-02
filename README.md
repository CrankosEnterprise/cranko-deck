# Cranko Deck

**Cranko Enterprise**

O **Cranko Deck** é um aplicativo desktop para Windows que transforma seu celular Android em um **Stream Deck**, permitindo controlar ações, atalhos, programas, mídia e integrações diretamente no PC.

## Como funciona

O aplicativo executa um servidor local no computador e conecta o celular Android via **cabo USB (ADB)** — criando um túnel local seguro sem depender da internet — ou via **Wi-Fi**. O painel é aberto em tela cheia no navegador do celular e cada toque envia o comando instantaneamente para o PC.

## Principais funcionalidades

- **Botões e páginas personalizáveis**: organize múltiplos botões e páginas com ícones, cores e ações sob medida.
- **Execução de ações no PC**: dispare atalhos de teclado, abra programas, sites e comandos com um toque.
- **Conexão via USB (ADB) e Wi-Fi**: conexão automática por cabo USB ou acesso na rede local com QR Code.
- **Integrações e controles**: suporte a controle de mídia, áudio do PC, alto-falante, OBS, Spotify e Discord.
- **Widgets e painéis especiais**: relógio, previsão do tempo, monitoramento de hardware e acompanhamento de redes sociais.
- **Backup de configuração**: exportação e importação das páginas e botões configurados.

## Tecnologias utilizadas

- **Electron** — interface desktop para Windows.
- **Node.js** — servidor local, orquestração de ações e integrações.
- **HTML, CSS e JavaScript** — interface desktop e cliente web do painel no celular.
- **ADB (Android Debug Bridge)** — ponte USB local entre o PC e o dispositivo Android.
- **electron-builder** — empacotamento e geração de instalador e versão portátil.

## Como executar o projeto

### Pré-requisitos

- [Node.js](https://nodejs.org/) (LTS recomendado)
- Windows (x64)

### Passos

1. Instale as dependências:

```bash
npm install
```

2. Inicie o aplicativo:

```bash
npm start
```

> Também é possível iniciar com `npm run dev`.

## Como gerar o instalador

Os scripts de build utilizam o `electron-builder` e geram os artefatos na pasta `dist/`:

- **Instalador NSIS + Versão Portátil**:

```bash
npm run build
```

- **Apenas instalador Windows (NSIS)** (`dist/CrankoDeck-Setup-<versao>.exe`):

```bash
npm run build:nsis
```

- **Apenas executável portátil** (`dist/CrankoDeck-Portatil-<versao>.exe`):

```bash
npm run build:portable
```

---

**Cranko Enterprise**
