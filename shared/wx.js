/* Cranko Deck - códigos de clima (WMO) em português */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XD = Object.assign(root.XD || {}, factory());
})(typeof self !== 'undefined' ? self : this, function () {
  const TEXT = {
    0: 'Céu limpo', 1: 'Predominantemente limpo', 2: 'Parcialmente nublado', 3: 'Nublado', 45: 'Neblina', 48: 'Neblina com geada',
    51: 'Garoa fraca', 53: 'Garoa', 55: 'Garoa forte', 56: 'Garoa congelante', 57: 'Garoa congelante forte',
    61: 'Chuva fraca', 63: 'Chuva', 65: 'Chuva forte', 66: 'Chuva congelante', 67: 'Chuva congelante forte',
    71: 'Neve fraca', 73: 'Neve', 75: 'Neve forte', 77: 'Grãos de neve', 80: 'Pancadas de chuva', 81: 'Pancadas fortes', 82: 'Pancadas violentas',
    85: 'Pancadas de neve', 86: 'Pancadas de neve fortes', 95: 'Trovoada', 96: 'Trovoada com granizo', 99: 'Trovoada com granizo forte'
  };
  function describe(code) { return TEXT[code] || 'Tempo indefinido'; }
  // clear | partly | cloudy | fog | drizzle | rain | snow | storm
  function kind(code) {
    if (code === 0 || code === 1) return 'clear';
    if (code === 2) return 'partly';
    if (code === 3) return 'cloudy';
    if (code === 45 || code === 48) return 'fog';
    if (code >= 51 && code <= 57) return 'drizzle';
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 95) return 'storm';
    return 'cloudy';
  }
  const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const DAYS_LONG = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const WIND = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
  function windDir(deg) { return WIND[Math.round((((deg % 360) + 360) % 360) / 45) % 8]; }
  return { describe, kind, DAYS, DAYS_LONG, MONTHS, windDir };
});
