import { cached, fetchJson } from '../../agriculture/data/http.js';
import { travelVector } from '../model/geo.js';

// Hourly weather from Open-Meteo (free, keyless, CC BY 4.0). Two past days feed
// the source finder; today plus two more cover the 48-hour forecast.
const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const TTL_MS = 30 * 60_000;

/**
 * Open-Meteo refuses parallel requests from one address, so ask for one thing
 * at a time and give a refused request a single second chance.
 */
let queue = Promise.resolve();
function requestJson(url) {
  const attempt = () => fetchJson(url);
  const result = queue.then(() =>
    attempt().catch(async (error) => {
      if (error.status !== 429 && error.status < 500) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return attempt();
    }),
  );
  queue = result.catch(() => {});
  return result;
}

const query = (params) =>
  `${ENDPOINT}?${new URLSearchParams({ past_days: '2', forecast_days: '3', timezone: 'Asia/Kolkata', wind_speed_unit: 'ms', ...params })}`;

export function weatherUrl({ lon, lat }) {
  return query({
    latitude: lat.toFixed(3),
    longitude: lon.toFixed(3),
    hourly:
      'temperature_2m,cloud_cover,shortwave_radiation,wind_speed_10m,wind_direction_10m,boundary_layer_height,is_day',
  });
}

/** Open-Meteo payload -> hourly model inputs. Hours with missing values are dropped. */
export function normalizeWeather(payload) {
  if (payload?.error) throw new Error(payload.reason || 'Weather service error');
  const h = payload?.hourly;
  if (!h?.time?.length) throw new Error('The weather service returned no hours');
  return h.time
    .map((time, i) => ({
      time,
      temperatureC: h.temperature_2m[i],
      cloud: h.cloud_cover[i],
      radiation: h.shortwave_radiation[i],
      windSpeed10: h.wind_speed_10m[i],
      windFrom: h.wind_direction_10m[i],
      mixingHeight: h.boundary_layer_height?.[i],
      isDay: h.is_day[i] === 1,
    }))
    .filter((hour) =>
      [hour.temperatureC, hour.cloud, hour.radiation, hour.windSpeed10, hour.windFrom].every(Number.isFinite),
    );
}

/** @returns {Promise<{hours:Array<object>, fetchedAt:number, stale:boolean}>} */
export async function fetchWeather(site, { force = false } = {}) {
  const key = `plumecast-weather:${site.lon.toFixed(3)},${site.lat.toFixed(3)}`;
  const { value, fetchedAt, stale } = await cached(key, force ? 0 : TTL_MS, async () =>
    normalizeWeather(await requestJson(weatherUrl(site))),
  );
  return { hours: value, fetchedAt, stale };
}

/** "2026-12-28T22:00" for the current hour in India, whatever the computer's zone. */
export function currentIstHour(now = Date.now()) {
  return new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 13) + ':00';
}

// ── Statewide wind for the map animation ──────────────────────────────────

const GRID = { west: 76, south: 7.8, stepLon: 0.92, stepLat: 0.86, cols: 6, rows: 8 };

/** [lon, lat] of every wind grid point covering Tamil Nadu. */
export function windGridPoints() {
  const points = [];
  for (let row = 0; row < GRID.rows; row += 1)
    for (let col = 0; col < GRID.cols; col += 1)
      points.push([GRID.west + col * GRID.stepLon, GRID.south + row * GRID.stepLat]);
  return points;
}

/** Multi-location payload -> `at(lon, lat, time)` in metres per second. */
export function normalizeWindGrid(payload) {
  const list = Array.isArray(payload) ? payload : [payload];
  if (list.length !== GRID.cols * GRID.rows) throw new Error('Incomplete wind grid');
  const times = new Map(list[0].hourly.time.map((time, i) => [time, i]));
  const field = list.map(({ hourly }) =>
    hourly.time.map((_, i) => {
      const t = travelVector(hourly.wind_direction_10m[i] ?? 0);
      const speed = hourly.wind_speed_10m[i] ?? 0;
      return [t.east * speed, t.north * speed];
    }),
  );
  return {
    at(lon, lat, time) {
      const hour = times.get(time);
      if (hour === undefined) return null;
      const x = Math.min(GRID.cols - 1.001, Math.max(0, (lon - GRID.west) / GRID.stepLon));
      const y = Math.min(GRID.rows - 1.001, Math.max(0, (lat - GRID.south) / GRID.stepLat));
      const col = Math.floor(x);
      const row = Math.floor(y);
      const fx = x - col;
      const fy = y - row;
      const mix = (axis) => {
        const value = (r, c) => field[r * GRID.cols + c][hour][axis];
        return (
          (value(row, col) * (1 - fx) + value(row, col + 1) * fx) * (1 - fy) +
          (value(row + 1, col) * (1 - fx) + value(row + 1, col + 1) * fx) * fy
        );
      };
      return { east: mix(0), north: mix(1) };
    },
  };
}

export async function fetchWindGrid() {
  const points = windGridPoints();
  const { value } = await cached('plumecast-wind-grid', TTL_MS, () =>
    requestJson(
      query({
        latitude: points.map(([, lat]) => lat.toFixed(2)).join(','),
        longitude: points.map(([lon]) => lon.toFixed(2)).join(','),
        hourly: 'wind_speed_10m,wind_direction_10m',
      }),
    ),
  );
  return normalizeWindGrid(value);
}
