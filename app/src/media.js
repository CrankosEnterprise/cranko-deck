'use strict';
// "Tocando agora": lê a mídia do Windows (YouTube no navegador, Spotify do PC, etc.) e junta com o Spotify oficial
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const { spawn } = require('child_process');
const nativeHelper = require('./native-helper');

// PowerShell fixo e persistente (SMTC = controles de mídia do Windows). Imprime uma linha JSON por segundo.
const WORKER_PS1 = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 6)); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  Add-Type -AssemblyName System.Drawing
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  function Await($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(4000); $t.Result }
  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
  [void][Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
  [void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  if (-not $mgr) { Out-Json @{ error = 'Controles de mídia do Windows indisponíveis' }; exit 0 }
} catch { Out-Json @{ error = ('Falha ao iniciar: ' + $_.Exception.Message) }; exit 0 }

function Get-Cover($p) {
  $st = Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
  if (-not $st -or $st.Size -eq 0) { return $null }
  $bytes = $null
  try {
    $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($st)
    $mem = New-Object System.IO.MemoryStream; $net.CopyTo($mem); $bytes = $mem.ToArray()
  } catch { $bytes = $null }
  if (-not $bytes -or $bytes.Length -eq 0) {
    $n = [uint32]$st.Size; $rd = New-Object Windows.Storage.Streams.DataReader($st)
    [void](Await ($rd.LoadAsync($n)) ([uint32])); $bytes = New-Object byte[] $n; $rd.ReadBytes($bytes)
  }
  if (-not $bytes -or $bytes.Length -eq 0) { return $null }
  try {
    $img = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream (,$bytes)))
    $bmp = New-Object System.Drawing.Bitmap 256, 256
    $g = [System.Drawing.Graphics]::FromImage($bmp); $g.InterpolationMode = 'HighQualityBicubic'
    $side = [math]::Min($img.Width, $img.Height); $sx = ($img.Width - $side) / 2; $sy = ($img.Height - $side) / 2
    $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, 256, 256), $sx, $sy, $side, $side, 'Pixel')
    $ms = New-Object System.IO.MemoryStream; $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)
    $out = [Convert]::ToBase64String($ms.ToArray()); $g.Dispose(); $bmp.Dispose(); $img.Dispose(); return $out
  } catch { if ($bytes.Length -lt 250000) { return [Convert]::ToBase64String($bytes) } else { return $null } }
}

# caminho do programa que está tocando (para o ícone): .exe do processo ou o logo do app da Loja
$apps = @{}
function Get-AppLogo($pkg) {
  $man = Join-Path $pkg.InstallLocation 'AppxManifest.xml'
  if (-not (Test-Path $man)) { return '' }
  $txt = [IO.File]::ReadAllText($man)
  $rel = ''
  foreach ($re in @('Square150x150Logo="([^"]+)"', 'Square44x44Logo="([^"]+)"', '<Logo>([^<]+)</Logo>')) { $m = [regex]::Match($txt, $re); if ($m.Success) { $rel = $m.Groups[1].Value; break } }
  if (-not $rel) { return '' }
  $full = Join-Path $pkg.InstallLocation $rel
  if (Test-Path $full) { return $full }
  $dir = Split-Path $full -Parent; $base = [IO.Path]::GetFileNameWithoutExtension($full)
  $f = Get-ChildItem -Path $dir -Filter ($base + '*.png') -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch 'contrast' } | Sort-Object Length -Descending | Select-Object -First 1
  if ($f) { return $f.FullName } else { return '' }
}
function Resolve-App($id) {
  if ($apps.ContainsKey($id)) { return $apps[$id] }
  $r = ''
  try {
    if ($id -match '!') {
      $fam = $id.Split('!')[0]
      $pkg = Get-AppxPackage | Where-Object { $_.PackageFamilyName -eq $fam } | Select-Object -First 1
      if ($pkg) { $r = Get-AppLogo $pkg }
    } else {
      $names = @([IO.Path]::GetFileNameWithoutExtension($id))
      if ($id -match '^[0-9A-Fa-f]{16}$') { $names = @('firefox') }
      $pr = Get-Process -Name $names -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1
      if ($pr) { $r = [string]$pr.Path }
    }
  } catch { $r = '' }
  $apps[$id] = $r
  return $r
}

$sent = @{}
$tries = @{}
$i = 0
$titles = @()
while ($true) {
  try {
    if ($i % 2 -eq 0) { $titles = @(Get-Process chrome, msedge, firefox, brave, opera, vivaldi -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.MainWindowTitle }) }
    $cur = $mgr.GetCurrentSession()
    $curId = if ($cur) { $cur.SourceAppUserModelId } else { '' }
    $list = @()
    foreach ($s in $mgr.GetSessions()) {
      $id = $s.SourceAppUserModelId
      $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      if (-not $p) { continue }
      $pb = $s.GetPlaybackInfo(); $tl = $s.GetTimelineProperties()
      $e = @{ app = $id; title = [string]$p.Title; artist = [string]$p.Artist; album = [string]$p.AlbumTitle; status = [string]$pb.PlaybackStatus; pos = [math]::Round($tl.Position.TotalSeconds, 1); dur = [math]::Round(($tl.EndTime - $tl.StartTime).TotalSeconds, 1); cur = ($id -eq $curId); upd = $tl.LastUpdatedTime.ToUnixTimeMilliseconds(); exe = (Resolve-App $id) }
      $key = $id + '|' + $e.title + '|' + $e.artist
      if ($p.Thumbnail -and $sent[$id] -ne $key) {
        $b64 = $null
        try { $b64 = Get-Cover $p } catch { $e.coverErr = [string]$_.Exception.Message }
        if ($b64) { $e.cover = $b64; $sent[$id] = $key; $tries[$key] = 0 }
        else { $tries[$key] = 1 + [int]$tries[$key]; if ($tries[$key] -ge 8) { $sent[$id] = $key } }
      }
      $list += $e
    }
    Out-Json @{ t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); sessions = $list; win = $titles }
  } catch { Out-Json @{ error = $_.Exception.Message } }
  $i++
  Start-Sleep -Milliseconds 1000
}
`;

const BROWSER_RE = /(chrome|msedge|edge|firefox|brave|opera|vivaldi)/i;
const SPOTIFY_RE = /spotify/i;
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n || 200);

// Decide de onde vem a mídia: YouTube (janela do navegador com o mesmo título), Spotify do PC, outro navegador ou player.
function classify(sess, windowTitles) {
  const app = String(sess.app || '');
  if (SPOTIFY_RE.test(app)) return 'spotify';
  if (BROWSER_RE.test(app)) {
    const t = clean(sess.title, 300).toLowerCase();
    const yt = (windowTitles || []).some((w) => /youtube/i.test(w) && t && String(w).toLowerCase().includes(t));
    return yt ? 'youtube' : 'browser';
  }
  return 'player';
}
const normStatus = (s) => (/play/i.test(s) ? 'playing' : /paus/i.test(s) ? 'paused' : /stop|clos|clos/i.test(s) ? 'stopped' : 'none');

function fromLine(line, covers) {
  let j; try { j = JSON.parse(line); } catch (_) { return null; }
  if (!j || typeof j !== 'object') return null;
  if (j.error) return { error: clean(j.error, 200) };
  const sessions = Array.isArray(j.sessions) ? j.sessions : [];
  const wins = Array.isArray(j.win) ? j.win : (typeof j.win === 'string' ? [j.win] : []);
  const list = sessions.filter((s) => s && (s.title || s.artist)).map((s) => {
    const kind = classify(s, wins);
    const key = clean(s.app, 80) + '|' + clean(s.title, 200) + '|' + clean(s.artist, 120);
    if (s.cover && typeof s.cover === 'string' && s.cover.length < 400000) covers.set(key, 'data:image/jpeg;base64,' + s.cover);
    if (covers.size > 24) covers.delete(covers.keys().next().value);
    const status = normStatus(s.status); const dur = Math.max(0, Number(s.dur) || 0); const now = Date.now();
    // o Windows dá a posição no instante "upd"; navegadores só atualizam isso ao pausar/tocar/pular, então a posição de agora é pos + (agora - upd)
    let pos = Math.max(0, Number(s.pos) || 0); const upd = Number(s.upd) || 0;
    if (status === 'playing' && upd > 946684800000 && upd <= now + 5000) pos += Math.max(0, now - upd) / 1000;
    if (dur) pos = Math.min(pos, dur);
    return { source: 'windows', kind, app: clean(s.app, 80), exe: clean(s.exe, 400), title: clean(s.title, 200), artist: clean(s.artist, 120), album: clean(s.album, 120), status, pos, dur, at: now, cur: !!s.cur, coverKey: key };
  });
  return { list };
}

// escolhe a sessão mais relevante: tocando e "atual" > tocando > atual > primeira
function pickSession(list) {
  if (!list.length) return null;
  const score = (s) => (s.status === 'playing' ? 4 : 0) + (s.cur ? 2 : 0) + (s.kind === 'youtube' ? 0.5 : 0);
  return list.slice().sort((a, b) => score(b) - score(a))[0];
}

// Reserva para o YouTube: acha o vídeo pelo título e usa a miniatura dele (só aceita se o título conferir)
const normT = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
function parseYoutubeSearch(html, title) {
  const want = normT(title); if (!want) return null;
  const re = /"videoRenderer":\{"videoId":"([\w-]{11})"/g; let m;
  while ((m = re.exec(String(html || '')))) {
    const seg = html.slice(m.index, m.index + 3000);
    const t = seg.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
    if (!t) continue;
    let text = t[1]; try { text = JSON.parse('"' + t[1] + '"'); } catch (_) { /* */ }
    const got = normT(text);
    if (got && (got === want || got.includes(want) || want.includes(got))) return m[1];
  }
  return null;
}

// Reserva para música sem capa: busca a faixa (Spotify, iTunes, Deezer) e só aceita se título e artista conferirem
const baseTitle = (t) => normT(String(t || '').replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*\b(remaster(ed)?|version|vers[aã]o|ao vivo|live|edit|mix|mono|stereo)\b.*$/i, ''));
const artistsOf = (a) => String(a || '').split(/\s*(?:,|&|\/|;|\bfeat\.?|\bft\.?|\bx\b|\be\b|\band\b)\s*/i).map(normT).filter(Boolean);
function sameSong(wantTitle, wantArtist, gotTitle, gotArtist) {
  const a = baseTitle(wantTitle); const b = baseTitle(gotTitle); if (!a || !b) return false;
  const tOk = a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a)));
  if (!tOk) return false;
  const wa = artistsOf(wantArtist); const ga = artistsOf(gotArtist); if (!wa.length || !ga.length) return false;
  return wa.some((x) => ga.some((y) => x === y || (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x)))));
}
async function jsonOf(r) { if (!r || !r.ok) return null; try { return JSON.parse(await r.text()); } catch (_) { return null; } }
async function itunesCandidates(fetchFn, title, artist) {
  const j = await jsonOf(await fetchFn('https://itunes.apple.com/search?media=music&entity=song&limit=10&term=' + encodeURIComponent(artist + ' ' + title)));
  return ((j && j.results) || []).filter((x) => x.artworkUrl100).map((x) => ({ title: x.trackName, artist: x.artistName, url: String(x.artworkUrl100).replace(/\/\d+x\d+bb\./, '/300x300bb.') }));
}
async function deezerCandidates(fetchFn, title, artist) {
  const j = await jsonOf(await fetchFn('https://api.deezer.com/search?limit=10&q=' + encodeURIComponent(artist + ' ' + title)));
  return ((j && j.data) || []).filter((x) => x.album && x.album.cover_medium).map((x) => ({ title: x.title, artist: x.artist && x.artist.name, url: x.album.cover_medium }));
}

class MediaService extends EventEmitter {
  constructor({ dir, spawnFn, getSettings, platform, spotify, sendCmd, fetchFn, ytDelayMs, iconFn, readFile }) {
    super();
    this.iconFn = iconFn || null; this.readFile = readFile || fs.promises.readFile; this.icons = new Map();
    this.mcBusy = new Set(); this.mcFail = new Map();
    this.ytDelay = ytDelayMs == null ? 2500 : ytDelayMs;
    this.fetchFn = fetchFn || null; this.ytBusy = new Set(); this.ytFail = new Map(); this.ytIds = new Map(); this.ytSeen = new Map(); this.ytFinding = new Map(); this.wantVideoId = false;
    this.dir = dir || require('os').tmpdir(); this.spawnFn = spawnFn || spawn; this.getSettings = getSettings || (() => ({}));
    this.platform = platform || process.platform; this.spotify = spotify || null; this.sendCmd = sendCmd || (async () => ({ ok: false }));
    this.child = null; this.buf = ''; this.covers = new Map();
    this.win = null; this.winError = ''; this.touched = 0; this.last = ''; this.restartAt = 0;
    this.state = { status: 'none', source: 'none', kind: 'none', title: '', artist: '', album: '', pos: 0, dur: 0, at: 0, coverKey: '', cover: '', error: '' };
  }
  touch() { this.touched = Date.now() + 15000; }
  active(clients, wantPage) { return (clients > 0 && wantPage) || Date.now() < this.touched; }

  update(on) { if (on) this._start(); else this._stop(); if (this.spotify) this.spotify.setActive(on); }

  _start() {
    if (this.child || this.platform !== 'win32') return;
    if (Date.now() < this.restartAt) return;
    let c;
    const nat = nativeHelper.spec('media');   // worker nativo (mesmo JSON); sem ele, o PowerShell de sempre
    if (nat) {
      try { c = this.spawnFn(nat.file, nat.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { c = null; }
    }
    if (!c) {
      let file = '';
      try { fs.mkdirSync(this.dir, { recursive: true }); file = path.join(this.dir, 'xd-media.ps1'); fs.writeFileSync(file, '﻿' + WORKER_PS1, 'utf8'); } catch (e) { this.winError = 'Não consegui preparar o leitor de mídia'; return; }
      try { c = this.spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); }
      catch (e) { this.winError = 'PowerShell indisponível'; return; }
    }
    this.child = c; this.buf = '';
    c.stdout.on('data', (d) => this._data(String(d)));
    c.on('error', () => { this.winError = 'PowerShell indisponível'; this.child = null; });
    c.on('exit', () => { if (this.child === c) { this.child = null; this.restartAt = Date.now() + 5000; } });
  }
  _stop() {
    const c = this.child; this.child = null;
    if (c) { try { c.kill(); } catch (_) { /* */ } }
  }
  stop() { this._stop(); if (this.spotify) this.spotify.setActive(false); }

  _data(chunk) {
    this.buf += chunk;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
      if (line) this.ingestLine(line);
    }
    if (this.buf.length > 2e6) this.buf = '';
  }
  ingestLine(line) {
    const r = fromLine(line, this.covers);
    if (!r) return;
    if (r.error) { this.winError = r.error; this.win = null; return this.recompute(); }
    // o título da janela só mostra a guia ativa: ao trocar de guia ou minimizar, o vídeo do YouTube continua sendo YouTube
    for (const it of r.list) {
      if (it.kind === 'youtube') { this.ytSeen.set(it.coverKey, 1); if (this.ytSeen.size > 48) this.ytSeen.delete(this.ytSeen.keys().next().value); }
      else if (it.kind === 'browser' && this.ytSeen.has(it.coverKey)) it.kind = 'youtube';
    }
    this.winError = ''; this.win = pickSession(r.list); this.recompute();
  }
  // chamado pelo Spotify oficial quando muda
  setSpotify(s) { this.spo = s; this.recompute(); }

  choose() {
    const mode = (this.getSettings().mediaSource) || 'auto';
    const w = this.win; const sp = this.spo && this.spo.title ? this.spo : null;
    if (mode === 'windows') return w;
    if (mode === 'spotify') return sp;
    if (sp && sp.status === 'playing') return sp;
    if (w && w.status === 'playing') return w;
    if (w && sp) return (this.state && this.state.source === 'spotify') ? sp : w;
    return w || sp;
  }
  recompute() {
    const c = this.choose();
    const prev = this.state;
    let next;
    if (!c) next = { status: 'none', source: 'none', kind: 'none', title: '', artist: '', album: '', pos: 0, dur: 0, at: Date.now(), coverKey: '', cover: '', appIcon: '', error: this.winError };
    else next = { status: c.status, source: c.source, kind: c.kind, app: c.app || '', title: c.title, artist: c.artist, album: c.album || '', pos: c.pos, dur: c.dur, at: c.at || Date.now(), coverKey: c.coverKey, cover: (c.source === 'spotify' && c.cover) || this.covers.get(c.coverKey) || '', appIcon: this._appIcon(c), videoId: c.kind === 'youtube' ? (this.ytIds.get(c.coverKey) || '') : '', error: this.winError };
    const sig = [next.status, next.source, next.kind, next.title, next.artist, Math.round(next.pos / 5), next.cover ? next.cover.length : 0, next.appIcon ? 1 : 0, next.videoId || '', next.error].join('|');
    this.state = next;
    if (next.kind === 'youtube' && next.title && this.wantVideoId && !next.videoId) this._ytFind(next);
    if (next.kind === 'youtube' && !next.cover && next.title) this._ytCover(next);
    else if (next.status !== 'none' && !next.cover && next.title && next.artist) this._musicCover(next);
    if (sig !== this.last) {
      this.last = sig;
      const light = Object.assign({}, next); if (prev.coverKey === next.coverKey && prev.cover && next.cover === prev.cover) light.cover = '';   // capa só quando muda (ou quando acabou de chegar)
      if (prev.app === next.app && prev.appIcon && next.appIcon === prev.appIcon) light.appIcon = '';
      this.emit('update', light);
    }
  }
  async _ytCover(st) {
    const key = st.coverKey;
    if (!this.fetchFn || this.ytBusy.has(key) || (this.ytFail.get(key) || 0) > Date.now()) return;
    if (!this.ytSince) this.ytSince = new Map();
    const first = this.ytSince.get(key) || Date.now(); this.ytSince.set(key, first);
    if (Date.now() - first < this.ytDelay) { setTimeout(() => { if (this.state.coverKey === key && !this.state.cover) this.recompute(); }, this.ytDelay + 100); return; }   // dá tempo da capa do Windows chegar
    this.ytBusy.add(key);
    try {
      const id = await this._ytFind(st);
      let data = '';
      if (id) { const ir = await this.fetchFn('https://i.ytimg.com/vi/' + id + '/mqdefault.jpg'); if (ir.ok) { const buf = Buffer.from(await ir.arrayBuffer()); if (buf.length > 500 && buf.length < 300000) data = 'data:image/jpeg;base64,' + buf.toString('base64'); } }
      if (data) { this.covers.set(key, data); if (this.covers.size > 24) this.covers.delete(this.covers.keys().next().value); }
      else this.ytFail.set(key, Date.now() + 60000);
    } catch (_) { this.ytFail.set(key, Date.now() + 60000); }
    finally { this.ytBusy.delete(key); if (this.state.coverKey === key) this.recompute(); }
  }
  // ícone do programa que está tocando (usado quando não há capa); carrega uma vez por programa
  _appIcon(c) {
    const app = c.app || ''; if (!app) return '';
    if (this.icons.has(app)) return this.icons.get(app).data;   // já carregado, carregando ou sem ícone: não tenta de novo
    if (!c.exe) return '';
    const it = { data: '' }; this.icons.set(app, it);
    if (this.icons.size > 32) this.icons.delete(this.icons.keys().next().value);
    (async () => {
      try {
        if (/\.png$/i.test(c.exe)) { const buf = await this.readFile(c.exe); if (buf.length > 100 && buf.length < 1024 * 1024) it.data = 'data:image/png;base64,' + buf.toString('base64'); }
        else if (this.iconFn) it.data = (await this.iconFn(c.exe)) || '';
      } catch (_) { it.data = ''; }
      finally { if (this.state.app === app && it.data) this.recompute(); }
    })();
    return '';
  }
  // capa de reserva para música (player do PC, navegador fora do YouTube, Spotify sem capa)
  async _musicCover(st) {
    const key = st.coverKey;
    if (!this.fetchFn || this.mcBusy.has(key) || (this.mcFail.get(key) || 0) > Date.now()) return;
    if (!this.mcSince) this.mcSince = new Map();
    const first = this.mcSince.get(key) || Date.now(); this.mcSince.set(key, first);
    if (this.mcSince.size > 48) this.mcSince.delete(this.mcSince.keys().next().value);
    if (Date.now() - first < this.ytDelay) { setTimeout(() => { if (this.state.coverKey === key && !this.state.cover) this.recompute(); }, this.ytDelay + 100); return; }   // dá tempo da capa do Windows chegar
    this.mcBusy.add(key);
    let data = '';
    try {
      const sources = [];
      if (this.spotify && this.spotify.ready && this.spotify.ready() && this.spotify.searchTracks) sources.push(() => this.spotify.searchTracks(st.title, st.artist));
      sources.push(() => itunesCandidates(this.fetchFn, st.title, st.artist), () => deezerCandidates(this.fetchFn, st.title, st.artist));
      for (const src of sources) {
        let list = []; try { list = (await src()) || []; } catch (_) { list = []; }
        const hit = list.find((x) => x && x.url && sameSong(st.title, st.artist, x.title, x.artist));
        if (!hit) continue;
        try {
          const r = await this.fetchFn(hit.url);
          if (r && r.ok) {
            const buf = Buffer.from(await r.arrayBuffer());
            const type = ((r.headers && r.headers.get && r.headers.get('content-type')) || 'image/jpeg').split(';')[0];
            if (buf.length > 500 && buf.length < 400000 && /^image\//.test(type)) data = 'data:' + type + ';base64,' + buf.toString('base64');
          }
        } catch (_) { data = ''; }
        if (data) break;
      }
    } catch (_) { data = ''; }
    finally {
      this.mcBusy.delete(key);
      if (data && !this.covers.has(key)) { this.covers.set(key, data); if (this.covers.size > 24) this.covers.delete(this.covers.keys().next().value); }
      else if (!data) this.mcFail.set(key, Date.now() + 5 * 60000);
      if (this.state.coverKey === key) this.recompute();
    }
  }
  // acha o id do vídeo que está tocando no navegador (pelo título) e guarda; serve para a miniatura e para a página de vídeo do celular
  _ytFind(st) {
    const key = st.coverKey;
    if (this.ytIds.has(key)) return Promise.resolve(this.ytIds.get(key));
    if (this.ytFinding.has(key)) return this.ytFinding.get(key);
    if (!this.fetchFn || (this.ytIdFail && (this.ytIdFail.get(key) || 0) > Date.now())) return Promise.resolve('');
    if (!this.ytIdFail) this.ytIdFail = new Map();
    const pr = (async () => {
      try {
        const q = encodeURIComponent((st.title + ' ' + (st.artist || '')).trim());
        const r = await this.fetchFn('https://www.youtube.com/results?search_query=' + q, { headers: { 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8', Cookie: 'CONSENT=YES+1' } });
        const id = r && r.ok ? parseYoutubeSearch(await r.text(), st.title) : null;
        if (id) { this.ytIds.set(key, id); if (this.ytIds.size > 48) this.ytIds.delete(this.ytIds.keys().next().value); return id; }
      } catch (_) { /* */ }
      this.ytIdFail.set(key, Date.now() + 60000); return '';
    })().finally(() => { this.ytFinding.delete(key); if (this.state.coverKey === key) this.recompute(); });
    this.ytFinding.set(key, pr); return pr;
  }
  get() { return this.state; }

  // play/pause, próxima, anterior
  async command(cmd) {
    if (!['playpause', 'next', 'prev'].includes(cmd)) return { ok: false, error: 'Comando inválido' };
    const mode = (this.getSettings().mediaSource) || 'auto';
    if (this.spotify && this.spotify.ready() && this.state.source === 'spotify' && mode !== 'windows') {
      const r = await this.spotify.command(cmd);
      if (r.ok || !r.fallback) return r;
    }
    return this.sendCmd(cmd);
  }
}

module.exports = { sameSong, baseTitle, parseYoutubeSearch, MediaService, WORKER_PS1, classify, pickSession, fromLine, normStatus };
