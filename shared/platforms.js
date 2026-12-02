/* Cranko Deck - catálogo de plataformas de redes sociais */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XD = Object.assign(root.XD || {}, factory());
})(typeof self !== 'undefined' ? self : this, function () {
  // mode: api = API oficial/pública estável · scrape = leitura da página pública (pode falhar) · manual = você digita · custom = qualquer endpoint JSON
  const PLATFORMS = [
    { id: 'youtube', name: 'YouTube', color: '#FF2D2D', ph: '@seucanal', mode: 'api', secrets: ['apiKey'], unit: 'inscritos', note: 'Com chave da YouTube Data API (grátis) o número é exato. Sem chave, lê a página pública (valor arredondado).' },
    { id: 'instagram', name: 'Instagram', color: '#E1306C', ph: 'usuario', mode: 'scrape', unit: 'seguidores', note: 'Não existe API pública gratuita: lê a página pública e pode falhar. Se bloquear, use Manual ou Endpoint.' },
    { id: 'tiktok', name: 'TikTok', color: '#FE2C55', ph: '@usuario', mode: 'scrape', unit: 'seguidores', note: 'Lê a página pública; pode falhar se o TikTok bloquear.' },
    { id: 'facebook', name: 'Facebook', color: '#1877F2', ph: 'nomedapagina', mode: 'scrape', unit: 'seguidores', note: 'Lê a página pública (curtidas/seguidores); pode falhar.' },
    { id: 'x', name: 'X (Twitter)', color: '#8B98A5', ph: 'usuario', mode: 'scrape', unit: 'seguidores', note: 'A API do X é paga. Tenta o endpoint público de seguidores; se falhar, use Manual.' },
    { id: 'twitch', name: 'Twitch', color: '#9146FF', ph: 'canal', mode: 'api', secrets: [], unit: 'seguidores', note: 'Usa um serviço público de contagem (decapi.me). Sem chave.' },
    { id: 'kick', name: 'Kick', color: '#53FC18', ph: 'canal', mode: 'scrape', unit: 'seguidores', note: 'API pública do Kick; pode ser bloqueada pelo Cloudflare.' },
    { id: 'github', name: 'GitHub', color: '#8B949E', ph: 'usuario', mode: 'api', unit: 'seguidores', note: 'API pública oficial, sem chave.' },
    { id: 'reddit', name: 'Reddit', color: '#FF4500', ph: 'r/subreddit ou u/usuario', mode: 'api', unit: 'membros', note: 'JSON público oficial.' },
    { id: 'bluesky', name: 'Bluesky', color: '#1185FE', ph: 'nome.bsky.social', mode: 'api', unit: 'seguidores', note: 'API pública oficial, sem chave.' },
    { id: 'mastodon', name: 'Mastodon', color: '#6364FF', ph: 'usuario@instancia.social', mode: 'api', unit: 'seguidores', note: 'API pública oficial da instância.' },
    { id: 'threads', name: 'Threads', color: '#B0B3B8', ph: '@usuario', mode: 'scrape', unit: 'seguidores', note: 'Lê a página pública; pode falhar.' },
    { id: 'telegram', name: 'Telegram', color: '#26A5E4', ph: 'canal_publico', mode: 'scrape', unit: 'inscritos', note: 'Lê a página pública t.me do canal/grupo.' },
    { id: 'discord', name: 'Discord', color: '#5865F2', ph: 'código do convite (ex.: abc123)', mode: 'api', unit: 'membros', note: 'Usa o convite público do servidor (membros aproximados).' },
    { id: 'pinterest', name: 'Pinterest', color: '#E60023', ph: 'usuario', mode: 'scrape', unit: 'seguidores', note: 'Lê a página pública; pode falhar.' },
    { id: 'spotify', name: 'Spotify', color: '#1DB954', ph: 'ID do artista', mode: 'api', secrets: ['clientId', 'clientSecret'], unit: 'seguidores', note: 'Precisa de Client ID/Secret (grátis no Spotify for Developers).' },
    { id: 'soundcloud', name: 'SoundCloud', color: '#FF5500', ph: 'usuario', mode: 'scrape', unit: 'seguidores', note: 'Lê a página pública; pode falhar.' },
    { id: 'linkedin', name: 'LinkedIn', color: '#0A66C2', ph: 'perfil', mode: 'manual', unit: 'seguidores', note: 'Sem API aberta: digite o número manualmente (ou use Endpoint).' },
    { id: 'kwai', name: 'Kwai', color: '#FF5000', ph: '@usuario', mode: 'manual', unit: 'seguidores', note: 'Sem API aberta: digite o número manualmente.' },
    { id: 'custom', name: 'Endpoint próprio', color: '#0A84FF', ph: 'Nome', mode: 'custom', unit: 'seguidores', note: 'Qualquer URL que devolva JSON. Informe o caminho do número, ex.: data.followers.' },
    { id: 'manual', name: 'Manual', color: '#8E8E93', ph: 'Nome', mode: 'manual', unit: 'seguidores', note: 'Você digita o número quando quiser; o app guarda o histórico.' }
  ];
  const byId = {}; PLATFORMS.forEach((p) => { byId[p.id] = p; });
  return { PLATFORMS, PLATFORM_BY_ID: byId };
});
