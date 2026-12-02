'use strict';
// Clima via Open-Meteo (grátis, sem chave)
const EventEmitter = require('events');

const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const API = 'https://api.open-meteo.com/v1/forecast';

function normalize(j, place, units) {
  const c = j.current || {}; const h = j.hourly || {}; const d = j.daily || {};
  const nowIso = c.time || '';
  const hourly = [];
  const times = h.time || [];
  let start = times.findIndex((t) => t >= nowIso.slice(0, 13));
  if (start < 0) start = 0;
  for (let i = start; i < Math.min(times.length, start + 24); i++) {
    hourly.push({ t: times[i], temp: h.temperature_2m[i], pop: h.precipitation_probability ? h.precipitation_probability[i] : 0, code: h.weather_code[i], isDay: h.is_day ? h.is_day[i] === 1 : true });
  }
  const daily = (d.time || []).map((t, i) => ({
    date: t, code: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i],
    pop: d.precipitation_probability_max ? d.precipitation_probability_max[i] : 0, sunrise: d.sunrise ? d.sunrise[i] : '', sunset: d.sunset ? d.sunset[i] : '', uv: d.uv_index_max ? d.uv_index_max[i] : null
  }));
  return {
    ok: true, updated: Date.now(), place, units,
    now: { temp: c.temperature_2m, feels: c.apparent_temperature, humidity: c.relative_humidity_2m, wind: c.wind_speed_10m, windDir: c.wind_direction_10m, pressure: c.surface_pressure, precip: c.precipitation, code: c.weather_code, isDay: c.is_day === 1, time: nowIso },
    hourly, daily
  };
}

class WeatherService extends EventEmitter {
  constructor({ fetchFn, getSettings, intervalMs }) {
    super();
    this.fetchFn = fetchFn; this.getSettings = getSettings; this.intervalMs = intervalMs || 10 * 60 * 1000;
    this.data = { ok: false, error: 'Cidade não configurada' };
    this.timer = null; this.busy = false; this.lastKey = '';
  }

  async search(q) {
    q = String(q || '').trim().slice(0, 80);
    if (q.length < 2) return [];
    const r = await this.fetchFn(GEO + '?name=' + encodeURIComponent(q) + '&count=6&language=pt&format=json');
    if (!r.ok) throw new Error('Busca falhou (HTTP ' + r.status + ')');
    const j = await r.json();
    return (j.results || []).map((x) => ({ name: [x.name, x.admin1, x.country].filter(Boolean).join(', '), lat: x.latitude, lon: x.longitude }));
  }

  start() { this.stop(); this.timer = setInterval(() => this.refresh(), this.intervalMs); if (this.timer.unref) this.timer.unref(); return this.refresh(); }
  stop() { clearInterval(this.timer); this.timer = null; }
  get() { return this.data; }

  async refresh(force) {
    const s = this.getSettings();
    if (s.weatherLat == null || s.weatherLon == null) { this.data = { ok: false, error: 'Escolha a cidade em Ajustes › Clima' }; return this.data; }
    const key = [s.weatherLat, s.weatherLon, s.units].join('|');
    if (this.busy) return this.data;
    if (!force && this.data.ok && key === this.lastKey && Date.now() - this.data.updated < this.intervalMs - 1000) return this.data;
    this.busy = true;
    try {
      const f = s.units === 'f';
      const url = API + '?latitude=' + s.weatherLat + '&longitude=' + s.weatherLon +
        '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure' +
        '&hourly=temperature_2m,precipitation_probability,weather_code,is_day' +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max' +
        '&timezone=auto&forecast_days=7&wind_speed_unit=kmh&temperature_unit=' + (f ? 'fahrenheit' : 'celsius');
      const r = await this.fetchFn(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      this.data = normalize(await r.json(), s.weatherName || 'Local', f ? 'f' : 'c');
      this.lastKey = key;
      this.emit('update', this.data);
    } catch (e) {
      if (!this.data.ok) this.data = { ok: false, error: 'Sem dados de clima: ' + (e && e.message || e) };
      else this.data = Object.assign({}, this.data, { stale: true });
    } finally { this.busy = false; }
    return this.data;
  }
}

module.exports = { WeatherService, normalize };
