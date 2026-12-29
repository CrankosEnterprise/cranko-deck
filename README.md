# Cranko Deck — Stream Deck no Android para Windows

[![Electron](https://img.shields.io/badge/Electron-33.4.11-47848F.svg?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Plataforma](https://img.shields.io/badge/Plataforma-Windows%20x64-0078D6.svg?logo=windows&logoColor=white)](https://www.microsoft.com/windows)
[![Android](https://img.shields.io/badge/Cliente-Android%20(USB%20%7C%20Wi--Fi)-3DDC84.svg?logo=android&logoColor=white)](https://developer.android.com/tools/adb)
[![Versão](https://img.shields.io/badge/Vers%C3%A3o-1.0.0-22D3EE.svg)](https://github.com/CrankosEnterprise/cranko-deck)
[![CrankosEnterprise](https://img.shields.io/badge/CrankosEnterprise-Cranko%20Deck-0F172A.svg)](https://github.com/CrankosEnterprise/cranko-deck)

O **Cranko Deck** é um aplicativo desktop para Windows desenvolvido pela **CrankosEnterprise** que transforma qualquer celular Android em um **Stream Deck** completo e personalizável. Conectado pelo **cabo USB via ADB** (em um túnel local sem depender da internet) ou pela rede **Wi-Fi com autenticação por chave e QR Code**, o painel roda em tela cheia no navegador do celular e dispara ações, atalhos, macros, integrações e controles em tempo real no PC.

---

## 🖼️ Capturas de Tela

### Painel Principal e Cranko Deck Mini
<p align="center">
  <img src="docs/images/desktop-home.png" alt="Painel Principal do Cranko Deck" width="49%" />
  <img src="docs/images/mini-floating.png" alt="Janela Flutuante Cranko Deck Mini" width="49%" />
</p>

### Editor de Botões e Páginas
<p align="center">
  <img src="docs/images/desktop-editor.png" alt="Editor de Botões e Páginas" width="98%" />
</p>

### Webcam Android (Cranko Cam) e Placa ESP32 CYD
<p align="center">
  <img src="docs/images/desktop-camera.png" alt="Aba Câmera — Webcam Android via USB" width="49%" />
  <img src="docs/images/desktop-esp32.png" alt="Aba Placa ESP32 CYD com Simulador" width="49%" />
</p>

---

## 🎯 Principais Funcionalidades

### 1. Conexão Flexível: Cabo USB (ADB) e Wi-Fi Local
- **Túnel USB via ADB (`adb reverse`):** Cria uma ponte local segura entre o PC e o celular pelo cabo USB, sem tráfego pela internet e com `platform-tools` (`adb.exe`) já empacotado no aplicativo.
- **Abertura Automática no Celular:** Pode abrir o painel automaticamente ao conectar o cabo USB, entrar em tela cheia e manter a tela ligada durante o uso.
- **Modo Wi-Fi (LAN) com QR Code:** Permite conectar o celular pela rede local usando endereço e chave exclusiva exibidos via QR Code nas configurações.
- **Atualização em Tempo Real (SSE):** Alterações de layout, botões e dados chegam instantaneamente ao celular via *Server-Sent Events*.

### 2. Painéis de Botões, Macros e Personalização Visual
- **Grade e Estilo Configuráveis:** Ajuste de colunas, linhas, orientação, estilo e formato dos ícones, rótulos, fundo, cor de destaque (*accent*) e feedback háptico.
- **Toque Curto e Toque Longo:** Cada botão pode executar uma ação principal no toque simples e uma ação secundária ao segurar.
- **Ações no Windows:**
  - **Atalhos de Teclado (`hotkey`):** Combinações de teclas com baixa latência via worker PowerShell persistente (`user32.dll` / `keybd_event`).
  - **Programas e Arquivos (`app`):** Execução de aplicativos com suporte a argumentos personalizados e extração de ícones.
  - **Sites e Links (`url`):** Abertura direta de endereços no navegador padrão.
  - **Macros (`macro`):** Sequências de até 12 passos combinando ações com intervalos configuráveis entre elas.
  - **Texto Rápido (`text`):** Cola textos pré-definidos na área de transferência com envio opcional de `Enter`.
  - **Webhooks (`webhook`):** Requisições HTTP `GET` e `POST` (JSON ou texto) para automações externas.
  - **Comandos de Sistema e Terminal (`system` / `command`):** Bloquear PC, suspender, desligar/reiniciar com cancelamento, captura de tela, Gerenciador de Tarefas, Terminal, Explorador de Arquivos e comandos personalizados no `cmd.exe`.
- **Rotação Automática e Modo Noturno:** Alternância automática entre páginas com efeitos de transição e escurecimento programado por horário.
- **Backup de Configuração:** Exportação e importação das páginas e botões configurados.

### 3. Páginas Especiais e Widgets em Tempo Real
Além das páginas de botões tradicionais, o Cranko Deck oferece telas dedicadas no celular:
- **Relógio (`clock`):** Exibição em tela cheia para uso como painel de mesa.
- **Clima (`weather`):** Previsão atual, horária e diária via API gratuita **Open-Meteo** (sem necessidade de chave de API).
- **Monitor de Hardware (`hardware`):** Acompanhamento em tempo real de CPU, memória RAM, GPU (NVIDIA via `nvidia-smi`, AMD via ADL do driver Adrenalin, sem admin, e contadores do Windows), disco, rede e temperaturas. Com duas placas de vídeo, a página escolhe uma ou mostra as duas; o nome do processador e da placa aparece ao lado de CPU e GPU.
- **Tocando Agora (`media`):** Exibe capa, título, artista e controles de reprodução lendo as sessões nativas de mídia do Windows (**SMTC**) e integrando com a API oficial do **Spotify**.
- **Monitor de Redes Sociais (`social`):** Acompanhamento de seguidores/inscritos com histórico e metas para diversas plataformas (YouTube, Twitch, GitHub, Reddit, Bluesky, Mastodon, Discord, Spotify, Instagram, TikTok, X, Facebook, Kick, Threads, Telegram, Pinterest, SoundCloud, LinkedIn, Kwai, endpoint JSON próprio e modo manual).
- **Widgets e Cotações (`widgets`):** Painel combinado incluindo cotações de Dólar (USD), Euro (EUR) e Bitcoin (BTC) via **AwesomeAPI**.
- **Vídeo e Visualizador de Áudio (`video` / `audio`):** Suporte a vídeo embarcado e espectro de áudio em tempo real capturado do PC.

### 4. Celular como Caixa de Som do PC
- **Streaming de Áudio Local (PCM):** Captura o áudio do computador (PCM 16 bits, 48 kHz, estéreo) e transmite diretamente para o celular pela conexão local.
- **Controle Integrado:** Permite ativar/desativar rapidamente pela interface ou bandeja do sistema, ajustar volume e latência e silenciar automaticamente a saída de áudio do PC enquanto o celular reproduz o som.

### 5. Integrações Nativas (OBS Studio, Spotify e Discord)
- **OBS Studio:** Cliente WebSocket próprio (`obs-websocket v5`, porta `4455`) sem dependências externas para acionar comandos diretamente pelos botões do deck.
- **Spotify:** Autenticação oficial via **OAuth 2.0 PKCE** local para exibir o que está tocando e controlar reprodução (play, pausa, próxima e anterior).
  - **Página Spotify na placa ESP32:** quatro seções numa barra fixa (Tocando, Playlists, Fila e Tocar em): curtir, aleatório, repetir, suas playlists com capa (incluindo Músicas curtidas), fila e tocadas recentemente, troca de aparelho e volume do Spotify. Controlar a reprodução exige Premium; contas conectadas antes desta versão precisam clicar em **Conectar** de novo para liberar playlists e curtidas.
- **Discord:** Comunicação local via **Discord RPC (IPC pipe)** para visualizar status de voz e alternar microfone (**Mudo**) e áudio (**Surdo**) direto pelo celular.

### 6. Execução Discreta na Bandeja do Sistema (System Tray)
- Funciona em segundo plano com controle de instância única (*Single Instance Lock*).
- Menu rápido na bandeja do Windows para abrir o aplicativo, reenviar o painel ao celular, ligar/desligar a tela do painel, alternar o modo caixa de som e habilitar inicialização automática com o Windows.

### 7. Janela Flutuante — Cranko Deck Mini
- **Stream Deck Virtual no Windows:** Janela independente, compacta e sem barra de título tradicional, permitindo usar todos os botões e páginas do Hub diretamente no PC sem precisar de celular ou ESP32.
- **Sempre no Topo e Barra Retrátil:** Suporte nativo a *Sempre no topo* (`setAlwaysOnTop`), barra superior dinâmica que desliza ao aproximar o mouse do topo, redimensionamento livre com grade responsiva (modos *Compacta* e *Espaçada*) e botão rápido de pasta para voltar à página Principal.
- **Sincronização Única e Rotação Automática:** Compartilha exatamente o mesmo Hub do celular e do app principal (incluindo modo edição direto no Mini), rotação automática configurável em segundos com opção **"Ocultar na transição automática"** por tela, persistência de posição/tamanho e opção **"Iniciar janela flutuante com o Windows"**.

### 8. Webcam Android via USB (Cranko Cam + UnityCapture)
- **Câmera do Celular como Webcam do Windows:** Transmite a câmera frontal ou traseira do Android via USB usando o aplicativo auxiliar nativo **Cranko Cam** (`Camera2`) conectado ao driver virtual DirectShow **UnityCapture** (compatível com Discord, OBS, Zoom e outros programas).
- **Instalação Simplificada:** Geração manual de APK assinado (`CrankoCam-1.2.0.apk`) com botão para abrir pasta, copiar e baixar pelo celular via QR Code Wi-Fi.
- **Gerenciamento Automático de Tela e Energia:** Ao desligar o PC ou perder a conexão (com tolerância de 12 s), encerra o painel/câmera e ativa economia de bateria; ao religar o PC, restaura a energia, desperta a tela (`WakeActivity`) e reabre o painel.

### 9. Tela Física ESP32 (CYD 2.8" — "placa amarela")
A aba **Placa ESP32** transforma uma ESP32-2432S028R (320×240, toque resistivo) em um deck físico ligado ao PC pelo cabo USB ou pelo Wi-Fi.
- **Simulador fiel:** a tela da placa aparece dentro do app com os mesmos pixels que a placa vai mostrar. No modo *Usar*, o simulador funciona como um deck de verdade (toques executam as ações no PC).
- **Páginas:** Botões, Apps (ícone real do programa), Relógio, Clima, Monitor de hardware, Armazenamento (atividade de cada disco como no Gerenciador de Tarefas: % de tempo ativo, leitura e escrita por segundo), Tocando agora (com capa), Discord, Mixer de volume por app, Rede (teste de velocidade da internet como o fast.com: download, upload e ping, em Mb/s ou MB/s) e **Painel** (relógio, clima, música, Discord e medidas de hardware juntos numa tela, em 5 modelos de divisão) e **Nota** (um texto seu fixo na tela, com título, tamanho e cor; muda na placa enquanto você escreve, sem Aplicar). Também dá para importar uma página do celular.
- **Menu de páginas:** tocar na barra do topo (ou deslizar para cima) mostra todas as páginas num quadro só; um toque abre a escolhida e tocar na barra de novo volta.
- **Pastas:** páginas de botões escondidas que abrem por um botão, com "Voltar" no topo e a opção de voltar sozinha depois de usar um botão. Dá para criar a pasta direto pelo botão ("Nova pasta").
- **Hardware:** além de uso, temperatura, VRAM e rede, mostra clock da CPU e da GPU, consumo e ventoinha da GPU, RAM em GB, uso por núcleo (barrinhas) e há quanto tempo o PC está ligado.
- **Personalização:** 6 temas prontos + ajustes finos (cores, cantos, tamanhos, barra de status, transição) e estilo por botão; botões com estado (ex.: muda quando o Discord está mudo).
- **Gestos e perfis:** deslizar para cima/baixo e toque duplo com ações próprias, inclusive suspender a tela da placa na hora (um toque acorda); troca automática de página conforme o programa em foco no PC.
- **Placa:** brilho, brilho automático pelo sensor de luz, agenda de brilho (vários horários, com dias da semana; pode clarear ou escurecer), LED RGB de status (com brilho ajustável) e clique sonoro.
- **Alertas:** temperatura, uso ou consumo passou do limite por alguns segundos? A placa pisca o LED na cor escolhida, apita, mostra o aviso na barra de status e pode abrir uma página.
- **Abertura:** um vídeo curto (.webm ou .mp4, como as aberturas do Steam Deck) que a placa toca ao ligar e/ou quando o PC conecta. O app corta o trecho, converte em quadros JPEG de 320×240 e ajusta a qualidade sozinho para caber nos ~720 KB da memória interna (uns 5 a 8 segundos); um toque na tela pula.
- **Vídeo de descanso:** como os vídeos de suspensão do Steam Deck: toca quando a tela de descanso começa e depois entra o descanso escolhido (ou repete o vídeo). Divide a memória com a abertura; dá para ver os dois na placa virtual.
- **Tela de descanso:** relógio digital, com segundos, analógico ou minimalista, formato 12/24 h, cor, data, temperatura e brilho próprio. O relógio pode ficar parado, mudar de lugar a cada 30 s ou quicar nas bordas como o logo do DVD, com velocidade ajustável e troca de cor a cada batida. O cartão tem prévia ao vivo.
- **Sem PC:** relógio (digital ou analógico) e clima com previsão de 3 dias direto pelo Wi-Fi da placa, há quanto tempo o PC está desligado, tela de descanso e botão **Ligar o PC** (Wake-on-LAN). A hora vem da internet (NTP), então volta sozinha depois de faltar energia; o app testa a rede ao enviar. O Wi-Fi da placa só liga quando não há PC no cabo, para sobrar memória para as páginas.
- **Aplicar na placa:** envia ícones, fontes e páginas pela serial; o firmware também é gravado pelo próprio app (esptool).

---

## 🏗️ Arquitetura do Projeto

O projeto é organizado de forma modular, separando o processo principal Electron, os serviços de backend, a interface desktop, o cliente web do celular, o firmware da placa e os módulos compartilhados.

### Mapa rápido

| Onde mexer | Pasta | Linguagem |
|---|---|---|
| App do PC: ADB, servidor, integrações, placa | `app/` (`main.js`, `preload*.js`, `src/`) | JavaScript (Node/Electron) |
| Telas do app do PC | `app/renderer/` | HTML, CSS, JavaScript |
| Painel que abre no celular | `phone/` | HTML, CSS, JavaScript |
| Código usado pelo PC, pelo celular e pelo simulador da placa | `shared/` | JavaScript |
| Firmware da placa ESP32 | `firmware/` | C++ (Arduino + PlatformIO) |
| Scripts de build, geração e testes | `tools/` | JavaScript |
| Ícones, fontes e binários de terceiros | `assets/`, `vendor/` | — |

**Pastas geradas (fora do git, podem ser apagadas):** `node_modules/` (`npm install`), `dist/` (`npm run build`), `firmware/.pio/` e `firmware-dist/` (compilação do firmware). O VS Code (`.vscode/settings.json`) e o Visual Studio em "Abrir Pasta" (`.vs/VSWorkspaceSettings.json`) já vêm configurados para escondê-las.

**Firmware e app andam juntos:** `firmware/include/spec.h` é gerado a partir de `shared/esp/spec.js` (`npm run spec:gen`), e o instalador leva o firmware compilado. Mudou o protocolo ou as medidas da tela, mude em `shared/esp/` e gere o header de novo.

### Árvore completa


```text
cranko-deck/
├── app/                        # App do PC (Electron): tudo que roda no Windows
│   ├── main.js                 # Ponto de entrada do processo principal Electron
│   ├── preload.js              # Ponte segura IPC da janela principal
│   ├── preload-audio.js        # Ponte segura IPC da janela oculta de áudio
│   ├── renderer/               # Interface gráfica desktop (Electron Renderer)
│   │   ├── app.js              # Lógica principal da interface desktop e tela Sobre
│   │   ├── audio-pcm-worklet.js # AudioWorklet para captura PCM do áudio do PC
│   │   ├── audio-worker.html   # Janela oculta de captura de áudio
│   │   ├── audio-worker.js     # Processamento de espectro e stream PCM
│   │   ├── esp32-ui.js         # Aba da placa ESP32 (editor, simulador e conexão)
│   │   ├── esp32.css           # Estilos da aba da placa ESP32
│   │   ├── extras-ui.js        # Componentes extras de configuração e integrações
│   │   ├── index.html          # Estrutura HTML da janela principal
│   │   ├── pages-ui.js         # Editor de páginas especiais e widgets
│   │   ├── pcm-track.js        # Manipulação de trilha PCM
│   │   └── style.css           # Estilos da interface desktop
│   └── src/                    # Serviços e integrações do processo principal (Node.js)
│       ├── esp/                # Serviço da placa ESP32: conexão serial, gravação do firmware, mixer, rede
│       ├── actions.js          # Executor de ações (teclas, apps, URLs, macros, webhooks, OBS)
│       ├── adb.js              # Gerenciador ADB (detecção, túnel reverse e download)
│       ├── audio.js            # Controle da janela oculta de captura de áudio
│       ├── deck-server.js      # Servidor HTTP/SSE/PCM local e autenticação de sessão
│       ├── discord.js          # Cliente Discord RPC local (IPC pipe)
│       ├── hwmon.js            # Monitoramento de hardware (CPU, RAM, GPU, rede, temp)
│       ├── icon-extract.js     # Extração de ícones de executáveis no Windows
│       ├── media.js            # Leitura de mídia do Windows (SMTC)
│       ├── obs.js              # Cliente obs-websocket v5 sem dependências externas
│       ├── orchestrator.js     # Orquestração entre ADB, servidor e abertura no celular
│       ├── pcmute.js           # Controle de mudo do PC durante uso como caixa de som
│       ├── quotes.js           # Serviço de cotações (AwesomeAPI)
│       ├── secrets.js          # Cofre local de credenciais via Electron safeStorage (DPAPI)
│       ├── social.js           # Serviço de contagem e histórico de redes sociais
│       ├── spotify.js          # Integração oficial Spotify OAuth 2.0 PKCE
│       ├── store.js            # Persistência de configurações e páginas
│       └── weather.js          # Serviço de previsão do tempo (Open-Meteo)
├── assets/                     # Ícones da aplicação e da bandeja do sistema
│   ├── fonts/                  # Fontes usadas no painel e na placa
│   ├── icon-512.png
│   ├── icon.ico
│   ├── icon.svg
│   └── tray.png
├── docs/
│   └── images/                 # Diretório reservado para capturas de tela reais
├── firmware/                   # Firmware C++ da placa ESP32 CYD (PlatformIO)
│   ├── include/spec.h          # Constantes de tela e protocolo (gerado: npm run spec:gen)
│   ├── src/                    # main.cpp, link (serial), store (LittleFS) e core/ (modelo, desenho, ícones)
│   ├── test/native/            # Testes que rodam no PC, sem a placa
│   ├── partitions.csv          # Partições da flash
│   └── platformio.ini          # Configuração de compilação
├── phone/                      # Cliente web exibido em tela cheia no celular Android
│   ├── deck.css                # Estilos do painel no navegador móvel
│   ├── deck.js                 # Lógica do cliente (SSE, ações, páginas e áudio)
│   ├── index.html              # Página principal servida ao celular
│   └── manifest.webmanifest    # Manifesto Web App (PWA) para tela cheia
├── shared/                     # Módulos compartilhados entre desktop e cliente Android
│   ├── esp/                    # Protocolo, layout, rasterização e simulador da placa ESP32
│   ├── pages/                  # Renderizadores das páginas especiais (clock, weather,
│   │                           # hardware, media, social, audio, speaker, video, widgets, fx)
│   ├── audio-bands.js          # Cálculo de bandas do espectro de áudio
│   ├── glyphs.js               # Catálogo de ícones/glifos dos botões
│   ├── pcm-player.js           # Reprodutor PCM no navegador do celular
│   ├── platforms.js            # Catálogo de plataformas de redes sociais
│   ├── qr.js                   # Gerador local de QR Code para conexão Wi-Fi
│   ├── tile.css                # Estilos compartilhados dos botões/tiles
│   ├── wx.js                   # Mapeamento de códigos climáticos
│   └── youtube-url.js          # Utilitário para links de vídeo do YouTube
├── tools/                      # Build do firmware, geração do spec.h e testes do protocolo
├── vendor/
│   └── platform-tools/         # Binários ADB embutidos para empacotamento no Windows
├── package.json                # Metadados, scripts e configuração do electron-builder
└── README.md                   # Documentação do projeto
```

---

## 🛠️ Tecnologias Utilizadas

- **Runtime Desktop:** [Electron](https://www.electronjs.org/) `33.4.11`
- **Backend Local:** Node.js (módulos nativos `http`, `net`, `crypto`, `child_process`, `os`, `fs`) — sem dependências de runtime externas
- **Frontend (Desktop e Celular):** HTML5, CSS3 e JavaScript puro (*Vanilla JS*), com *Server-Sent Events* (SSE) e *Web Audio API / AudioWorklet*
- **Ponte USB Android:** Android Debug Bridge (**ADB** / `platform-tools`)
- **APIs Nativas do Windows:**
  - `user32.dll` (`keybd_event`) via PowerShell worker para simulação de atalhos e teclas de mídia
  - `Windows.Media.Control` (SMTC) para controle e leitura de mídia em reprodução
  - `Win32_Processor`, `MSAcpi_ThermalZoneTemperature`, contadores de GPU e `nvidia-smi` para monitoramento de hardware
  - `Electron safeStorage` (**Windows DPAPI**) para criptografia de credenciais e chaves
- **Empacotamento e Distribuição:** [electron-builder](https://www.electron.build/) `^25.1.8` (NSIS e Portable x64)

---

## 💻 Requisitos do Sistema

- **Sistema Operacional:** Windows (arquitetura **x64**).
- **Dispositivo Móvel:** Celular Android com navegador moderno (Chrome ou equivalente).
  - Para uso via **USB:** Depuração USB ativada nas Opções do Desenvolvedor do Android e cabo USB de dados.
  - Para uso via **Wi-Fi:** PC e celular conectados na mesma rede local.
- **Para Desenvolvimento e Compilação:** [Node.js](https://nodejs.org/) e `npm` instalados.

---

## 🚀 Como Executar em Desenvolvimento

### 1. Clonar o Repositório
```powershell
git clone https://github.com/CrankosEnterprise/cranko-deck.git
cd cranko-deck
```

### 2. Instalar as Dependências
```powershell
npm install
```

### 3. Iniciar o Cranko Deck
```powershell
npm start
```
*(O script `npm run dev` também executa `electron .`.)*

> **Dica no PowerShell:** Caso a política de execução do Windows bloqueie `npm.ps1`, utilize `npm.cmd` no lugar de `npm` (ex.: `npm.cmd install`, `npm.cmd start`).

---

## 🔌 Firmware da Placa ESP32

O firmware fica em `firmware/` (PlatformIO + Arduino + LovyanGFX). A tela não usa LVGL: o app monta cada página como uma lista de desenho e o firmware a desenha com o **mesmo rasterizador** do simulador (`shared/esp/raster.js` ⇄ `firmware/src/core/raster.cpp`), por isso o simulador mostra exatamente os pixels da placa. Fontes (Montserrat) e ícones são gerados no PC e gravados numa partição própria da placa.

```powershell
npm run spec:gen   # gera firmware/include/spec.h a partir de shared/esp/spec.js
npm run fw:build   # compila (precisa do PlatformIO) e copia os .bin para firmware-dist/ e assets/firmware/
npm run test:fw    # confere no PC que o C++ da placa gera os mesmos pixels do simulador (precisa de g++ ou Visual Studio C++)
npm run test:esp   # testa o protocolo serial, o pacote de ícones/fontes e se assets/firmware está em dia com o código
```

**Firmware pelo botão Atualizar:** a pasta `assets/firmware/` (os `.bin` e o `manifest.json`) vai no git, e o atualizador do app a baixa junto com o código. Mudou algo em `firmware/`? Rode `npm run fw:build` e faça commit de `assets/firmware/` junto. Quem já tem o app clica em **Atualizar** e depois em **Gravar na placa** (Ajustes › Atualizações), sem reinstalar.

**Primeira gravação:** conecte a placa no USB (driver CH340 se a porta COM não aparecer), abra **Placa ESP32 › Conexão**, clique em **Baixar** (esptool) e depois em **Instalar / atualizar firmware**. Na primeira inicialização a placa pede a calibração do toque. Depois disso é só clicar em **Aplicar na placa**.

> O firmware detecta sozinho o controlador da tela (ILI9341 ou ST7789, comum na CYD de **duas portas USB**). Se a detecção falhar, descomente `-DCYD_ST7789` em `firmware/platformio.ini`.

---

## 📦 Como Gerar o Instalador (.exe)

O empacotamento para Windows é configurado diretamente no campo `"build"` do [`package.json`](package.json) utilizando o **electron-builder**, incluindo automaticamente os binários do ADB (`vendor/platform-tools`) em `resources/platform-tools`.

### Gerar Instalador NSIS + Versão Portátil
```powershell
npm run build
```

### Gerar Apenas o Instalador Windows (NSIS)
```powershell
npm run build:nsis
```

### Gerar Apenas o Executável Portátil
```powershell
npm run build:portable
```

### Artefatos Gerados
Os arquivos finais são gerados na pasta `dist/`:

- **Instalador NSIS (x64):** `dist/CrankoDeck-Setup-1.0.0.exe`
  - Permite escolher o diretório de instalação (`oneClick: false`).
  - Cria atalhos na Área de Trabalho e no Menu Iniciar (`Cranko Deck`).
- **Executável Portátil (x64):** `dist/CrankoDeck-Portatil-1.0.0.exe`

---

## 🔒 Segurança e Privacidade

O Cranko Deck foi projetado para operar localmente com isolamento estrito:

- **Servidor Local por Padrão:** Escuta apenas em `127.0.0.1` e `::1` quando o modo Wi-Fi está desativado, validando explicitamente o cabeçalho `Host`.
- **Autenticação de Sessão e LAN:** Todas as rotas `/api/*` exigem um token aleatório por execução (`X-Deck-Token`) validado com comparação em tempo constante (`crypto.timingSafeEqual`). No modo Wi-Fi, o acesso exige a chave de rede (`xdk`), armazenada em cookie `HttpOnly; SameSite=Strict`.
- **Isolamento no Electron:** A janela principal opera com `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, bloqueio de navegação externa e *Content Security Policy* (CSP) restrita.
- **Proteção de Credenciais:** Chaves de API, tokens do Spotify/Discord e segredos são criptografados localmente via `safeStorage` (**Windows DPAPI**) em `secrets.js` e nunca são salvos em texto puro.
- **Proteção por PIN:** Suporte a PIN para proteger ações sensíveis, armazenado com hash `scrypt` e sal aleatório.

---

## 📄 Licença

Copyright © 2026 **CrankosEnterprise**. **Todos os direitos reservados.**

O código-fonte deste repositório é disponibilizado publicamente para visualização, estudo e uso pessoal. Qualquer redistribuição, uso comercial ou publicação de versões derivadas requer autorização prévia por escrito. Consulte o arquivo [`LICENSE`](LICENSE) para os termos completos.

---

Desenvolvido por **CrankosEnterprise**.
