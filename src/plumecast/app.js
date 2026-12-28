import { createApplication } from '../app/application.js';
import { createBoundaryService, geometryContains } from './data/boundaries.js';
import { createPhotonGeocoder } from '../keylessGeocoder.js';
import { createStackStore, validateStack } from './data/stacks.js';
import { fetchBuildings, fetchPlaces } from './data/surroundings.js';
import { loadTerrain } from './data/terrain.js';
import { currentIstHour, fetchWeather, fetchWindGrid } from './data/weather.js';
import { blendWind, createMotion } from './map/motion.js';
import { createMarkers } from './map/markers.js';
import { createMap, TN_BBOX } from './map/scene.js';
import { createZones } from './map/zones.js';
import { downwashBuildings } from './model/downwash.js';
import { avoidWindows, bestWindow, placeWarnings, solveHours, standardCheck } from './model/forecast.js';
import { distanceM, fromPlumeAxes, toLocal, toLonLat } from './model/geo.js';
import { rankSources, SEARCH_RADIUS_M } from './model/sourceFinder.js';
import { sensitivityCurve, stabilityStudy, STUDIES } from './model/sensitivity.js';
import { heightCheck } from './model/stackHeight.js';
import { cpcbStackHeight, POLLUTANT_ORDER, POLLUTANTS } from './model/standards.js';
import { ZONES, zoneFor } from './model/zones.js';
import { lineChart, pointTable } from './ui/chart.js';
import { escapeHtml as e, formatDistance, formatLevel, formatShare, icon } from './ui/format.js';
import {
  bestPanel,
  formPanel,
  heightPanel,
  homePanel,
  HOW_IT_WORKS,
  loadingPanel,
  nowPanel,
  sourcePanel,
  TABS,
  warningsPanel,
} from './ui/panels.js';
import { createTimeline } from './ui/timeline.js';

const $ = (id) => document.getElementById(id);
const FORECAST_HOURS = 48;
const TN_BIAS = `${TN_BBOX[1]},${TN_BBOX[0]}|${TN_BBOX[3]},${TN_BBOX[2]}`;

/** Compose PlumeCast on the shared application lifecycle. */
export function createPlumeCastApplication() {
  const status = $('pc-loading-text');
  return createApplication({
    createScene({ defer }) {
      const map = createMap({
        container: 'pc-map',
        creditContainer: $('pc-credits'),
        onError: (message) => toast(message),
      });
      defer(() => map.destroy());
      return map;
    },
    createControls({ scene: map, defer }) {
      const controller = createController(map);
      defer(() => controller.destroy());
      return controller;
    },
    async createData({ controls, scene: map }) {
      status.textContent = 'Drawing Tamil Nadu…';
      const states = await createBoundaryService().getStates();
      const tamilNadu = states.features.find((f) => f.properties.id === 'tamil-nadu');
      controls.setBoundary(tamilNadu.geometry);
      await map.sources.setStack('map', { silent: true });
      return tamilNadu;
    },
    createTools({ controls }) {
      controls.start();
      $('pc-loading').hidden = true;
      if (import.meta.env?.DEV) window.__plumecast = controls;
      return {};
    },
  });
}

/** The pollutant this chimney releases most of, compared with its limit. */
function mainPollutant({ emissions }) {
  const weight = (id) => (emissions[id] || 0) / POLLUTANTS[id].limit;
  return POLLUTANT_ORDER.reduce((a, b) => (weight(b) > weight(a) ? b : a));
}

let toastTimer = null;
function toast(message) {
  const element = $('pc-toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 4200);
}

function createController(map) {
  const store = createStackStore();
  const zones = createZones(map.viewer);
  const markers = createMarkers({ map, layer: $('pc-markers') });
  const motion = createMotion({ map, windCanvas: $('pc-wind'), smokeCanvas: $('pc-smoke') });
  const geocoder = createPhotonGeocoder();
  const panel = $('pc-panel');
  const cleanups = [];

  let boundary = null;
  let windGrid = null;
  let loadAbort = null;
  let playTimer = null;
  let heightCache = { key: null };

  const state = {
    stack: null,
    pollutant: null,
    tab: 'now',
    layer: 'hour',
    index: 0,
    study: 'exitVelocity',
    weather: null,
    weatherError: null,
    status: {},
    terrain: null,
    places: null,
    buildings: null,
    hours: [],
    check: null,
    warnings: [],
    draft: null,
    errors: {},
    report: null,
    reportTime: null,
    results: null,
  };

  const timeline = createTimeline($('pc-time'), {
    onSelect: (index) => {
      stopPlaying();
      selectHour(index);
    },
    onPlay: () => (playTimer ? stopPlaying() : startPlaying()),
  });

  // ── Calculation ─────────────────────────────────────────────────────────

  function recompute() {
    const { stack, weather, pollutant, terrain } = state;
    if (!stack || !weather) return;
    const all = weather.hours;
    const found = all.findIndex((hour) => hour.time >= currentIstHour());
    const start = found < 0 ? Math.max(0, all.length - FORECAST_HOURS) : found;
    // Two earlier hours let the morning break-up check see last night's air.
    const lead = Math.min(2, start);
    state.hours = solveHours(stack, all.slice(start - lead, start + FORECAST_HOURS), pollutant, terrain?.at).slice(lead);
    state.index = Math.min(state.index, state.hours.length - 1);
    state.check = standardCheck(stack, state.hours, pollutant, terrain?.at);
    if (state.places) {
      for (const place of state.places) {
        const { east, north } = toLocal(stack, place.lon, place.lat);
        place.terrain = terrain ? terrain.at(east, north) : 0;
      }
      state.warnings = placeWarnings(stack, state.hours, pollutant, state.places);
    } else state.warnings = [];
  }

  function downwash() {
    const { stack, buildings } = state;
    const manual = stack.nearbyBuilding > 0 ? [{ manual: true, height: stack.nearbyBuilding, width: stack.nearbyBuilding, distance: 0 }] : [];
    if (!buildings && !manual.length) return null;
    return {
      flagged: downwashBuildings(stack.height, [...manual, ...(buildings || [])]),
      counted: buildings?.length || 0,
      assumed: buildings?.filter((b) => b.assumed).length || 0,
    };
  }

  const currentHour = () => state.hours[state.index];

  /** Level at a point for whatever the map is showing now. */
  function levelAt(spot) {
    const { east, north } = toLocal(state.stack, spot.lon, spot.lat);
    if (Math.max(Math.abs(east), Math.abs(north)) > 10_000) return null;
    const ground = state.terrain ? state.terrain.at(east, north) : 0;
    const plumes = shownPlumes();
    const unit = plumes.reduce((sum, plume) => sum + plume.unitAt(east, north, ground), 0) / plumes.length;
    return unit * (state.stack.emissions[state.pollutant] || 0);
  }

  const averaging = () => state.layer === 'average' && POLLUTANTS[state.pollutant].hours === 24;
  const shownPlumes = () => (averaging() ? state.hours.slice(0, 24).map((h) => h.plume) : [currentHour().plume]);

  function nearestName(spot, kinds = ['homes'], radius = 2500) {
    let best = null;
    for (const place of state.places || []) {
      if (!kinds.includes(place.kind)) continue;
      const distance = distanceM(spot, place);
      if (distance < radius && (!best || distance < best.distance)) best = { ...place, distance };
    }
    return best;
  }

  // ── Map drawing ─────────────────────────────────────────────────────────

  function drawMap() {
    const { stack, pollutant } = state;
    const hour = currentHour();
    if (!stack || !hour) return;
    const { limit } = POLLUTANTS[pollutant];
    const rate = stack.emissions[pollutant] || 0;
    zones.draw(stack, shownPlumes(), rate / limit, state.terrain);
    motion.set({ site: stack, plume: averaging() ? null : hour.plume, windAt: blendWind(windGrid, hour.time, stack, hour) });

    const peak = averaging() ? state.check.spot : hour.peak;
    const level = peak.unit * rate;
    if (level / limit >= 0.05) {
      const at = toLonLat(stack, peak.east, peak.north);
      markers.set('peak', {
        ...at,
        className: 'pc-peak',
        sides: ['below', 'above', 'right', 'left'],
        rank: 1,
        html: `<i></i><span>Highest here: <strong>${formatLevel(level)} µg/m³</strong></span>`,
      });
    } else markers.remove('peak');

    markers.removeGroup('place:');
    if (state.places) {
      const affected = state.places
        .map((place) => ({ place, share: (levelAt(place) || 0) / limit }))
        .filter((p) => p.share >= 0.25)
        .sort((a, b) => b.share - a.share)
        .slice(0, 10);
      for (const { place, share } of affected)
        markers.set(`place:${place.id}`, {
          lon: place.lon,
          lat: place.lat,
          className: 'pc-place-marker',
          label: `${place.name}, ${formatShare(share)} of the limit`,
          html: `<b style="--zone:${zoneFor(share).color}">${icon(place.kind, 13)}</b>`,
          onClick: () => showSpot(place),
        });
    }
    if (state.spot) showSpot(state.spot, { quiet: true });
    drawLegend();
  }

  function drawLegend() {
    const { short, limit } = POLLUTANTS[state.pollutant];
    $('pc-legend').innerHTML = `
      <strong>${averaging() ? '24-hour average' : 'Smoke at the ground'}, ${short}</strong>
      <ul>${[...ZONES].reverse().map((z) => `<li title="${z.detail}"><i style="background:${z.color}"></i>${z.label}</li>`).join('')}</ul>
      <small>Limit is ${limit.toLocaleString('en-IN')} µg/m³ over ${POLLUTANTS[state.pollutant].hours === 24 ? '24 hours' : '1 hour'}</small>`;
  }

  function drawPins() {
    markers.removeGroup('stack:');
    for (const stack of store.all()) {
      const active = stack.id === state.stack?.id;
      if (state.draft && stack.id === state.draft.id) continue;
      markers.set(`stack:${stack.id}`, {
        lon: stack.lon,
        lat: stack.lat,
        className: `pc-pin${active ? ' active' : ''}${state.stack ? ' small' : ''}`,
        sides: active ? ['below'] : ['right', 'left', 'above', 'below'],
        rank: active ? 0 : 5,
        label: `Open ${stack.name}`,
        html: `<i></i><span>${e(stack.name)}</span>`,
        // Not clickable while a form is open: that would lose what was typed.
        onClick: active || state.draft ? undefined : () => openStack(stack.id),
      });
    }
  }

  function showSpot(spot, { quiet = false } = {}) {
    const level = levelAt(spot);
    if (level === null) {
      markers.remove('spot');
      state.spot = null;
      if (!quiet) toast('That is more than 10 km from the chimney, beyond what this model covers.');
      return;
    }
    state.spot = { lon: spot.lon, lat: spot.lat, name: spot.name };
    const { limit } = POLLUTANTS[state.pollutant];
    const name = spot.name || nearestName(spot, ['school', 'hospital'], 150)?.name || nearestName(spot)?.name;
    markers.set('spot', {
      lon: spot.lon,
      lat: spot.lat,
      className: 'pc-spot',
      html: `<div>${name ? `<strong>${e(name)}</strong>` : ''}<span>${formatLevel(level)} µg/m³, ${formatShare(level / limit)} of the limit</span><small>${formatDistance(distanceM(state.stack, spot))} from the chimney</small></div><i></i>`,
    });
  }

  function clearSpot() {
    state.spot = null;
    markers.remove('spot');
  }

  // ── Panel ───────────────────────────────────────────────────────────────

  let lastPanel = '';
  function render() {
    const site = Boolean(state.stack);
    document.body.dataset.view = state.draft ? 'form' : site ? 'site' : 'home';
    $('pc-tabs').hidden = !site || Boolean(state.draft);
    $('pc-time').hidden = !site || Boolean(state.draft) || !state.hours.length;
    $('pc-legend').hidden = $('pc-time').hidden;
    $('pc-title').textContent = state.draft ? 'Chimney details' : site ? state.stack.name : 'Tamil Nadu';
    $('pc-back').hidden = !site && !state.draft;

    let html;
    let key;
    if (state.draft) {
      html = formPanel(state.draft, state.errors);
      key = 'form';
    } else if (!site) {
      html = homePanel(store.all());
      key = 'home';
    } else if (!state.hours.length) {
      html = loadingPanel(state.stack, state.weatherError);
      key = 'loading';
    } else {
      html = tabHtml();
      key = `${state.stack.id}:${state.tab}`;
    }
    const open = [...panel.querySelectorAll('details')].map((d) => d.open);
    const scroll = panel.scrollTop;
    panel.innerHTML = html;
    if (key === lastPanel) {
      panel.scrollTop = scroll;
      [...panel.querySelectorAll('details')].forEach((d, i) => {
        if (open[i]) d.open = true;
      });
    } else panel.scrollTop = 0;
    lastPanel = key;
    if (key.endsWith(':height')) drawCharts();

    for (const tab of $('pc-tabs').querySelectorAll('button')) {
      const active = tab.dataset.tab === state.tab;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    const count = new Set(state.warnings.filter((w) => w.kind === 'smoke').map((w) => w.place.id)).size;
    const badge = $('pc-tabs').querySelector('[data-tab="warnings"] em');
    badge.textContent = count > 99 ? '99+' : count;
    badge.hidden = !count;
  }

  function tabHtml() {
    const { stack, hours } = state;
    const common = { stack, pollutantId: state.pollutant, hours };
    const day = hours.slice(0, 24);
    switch (state.tab) {
      case 'best':
        return bestPanel({ ...common, best: bestWindow(day), leastBad: bestWindow(day, 3, { leastBad: true }), avoid: avoidWindows(day) });
      case 'warnings':
        return warningsPanel({ ...common, warnings: state.warnings, places: state.places, status: state.status });
      case 'height':
        return heightPanel({ ...common, check: heights(), guideline: cpcbStackHeight(stack.emissions), study: state.study });
      case 'source':
        return sourcePanel({
          ...common,
          report: state.report,
          results: state.results,
          time: state.reportTime,
          times: state.weather.hours.slice(1).map((h) => h.time),
        });
      default: {
        const hour = currentHour();
        const nearest = nearestName(toLonLat(stack, hour.peak.east, hour.peak.north))?.name;
        return nowPanel({
          ...common,
          hour,
          nearest,
          check: state.check,
          layer: averaging() ? 'average' : 'hour',
          downwash: downwash(),
          status: state.status,
          fetchedAt: state.weather.fetchedAt,
        });
      }
    }
  }

  function heights() {
    const key = JSON.stringify([state.stack, state.pollutant]);
    if (heightCache.key !== key) heightCache = { key, value: heightCheck(state.stack, state.pollutant) };
    return heightCache.value;
  }

  function drawCharts() {
    const { stack, pollutant } = state;
    const p = POLLUTANTS[pollutant];
    const check = heights();
    // Very short chimneys are so bad that they would flatten the useful part.
    const longest = Math.max(120, stack.height * 2, (check.needed || 0) * 1.5);
    const curve = check.curve.filter((c) => c.height <= longest && (c.level <= p.limit * 4 || c.height >= stack.height - 10));
    lineChart(panel.querySelector('[data-chart="height"]'), {
      points: curve.map((c) => ({ x: c.height, y: c.level, note: `<strong>${c.height} m tall</strong><br>${formatLevel(c.level)} µg/m³` })),
      xLabel: 'Chimney height (m)',
      yLabel: `${p.short} at the worst spot (µg/m³)`,
      limit: { value: p.limit, label: `Limit ${p.limit.toLocaleString('en-IN')}` },
      current: { x: stack.height, label: 'Yours' },
      table: pointTable(
        ['Height (m)', 'Worst level (µg/m³)'],
        check.curve.filter((_, i) => i % 3 === 0).map((c) => [c.height, formatLevel(c.level)]),
      ),
    });

    const host = panel.querySelector('[data-chart="study"]');
    const hour = currentHour();
    if (state.study === 'stability') {
      const rows = stabilityStudy(stack, hour, pollutant);
      const top = Math.max(...rows.map((r) => r.level), 1e-6);
      host.innerHTML = `<ul class="pc-bars" aria-label="Highest level in each kind of air">${rows
        .map((r) => `<li title="Class ${r.cls}: ${formatLevel(r.level)} µg/m³, ${formatDistance(r.distance)} from the chimney"><span>${r.cls}${r.cls === 'A' ? ' turbulent' : r.cls === 'F' ? ' still' : ''}</span><i><b style="width:${((r.level / top) * 100).toFixed(1)}%"></b></i><em>${formatLevel(r.level)}</em><small>${formatDistance(r.distance)} away</small></li>`)
        .join('')}</ul><p class="pc-note">Highest ${p.short} at the ground in µg/m³, and how far away it lands.</p>`;
      return;
    }
    const study = STUDIES[state.study];
    const points = sensitivityCurve(stack, hour, pollutant, state.study);
    lineChart(host, {
      points: points.map((c) => ({
        x: c.value,
        y: c.level,
        note: `<strong>${Number(c.value.toFixed(1))} ${study.unit}</strong><br>${formatLevel(c.level)} µg/m³, ${formatDistance(c.distance)} away`,
      })),
      xLabel: `${study.title} (${study.unit})`,
      yLabel: `Highest ${p.short} at the ground (µg/m³)`,
      current: { x: study.current(stack, hour), label: 'Now' },
      table: pointTable(
        [`${study.title} (${study.unit})`, 'Highest (µg/m³)', 'Distance'],
        points.filter((_, i) => i % 6 === 0).map((c) => [Number(c.value.toFixed(1)), formatLevel(c.level), formatDistance(c.distance)]),
      ),
    });
  }

  function refreshAll() {
    render();
    if (state.stack && state.hours.length && !state.draft) {
      timeline.setHours(state.hours, state.index);
      drawMap();
    }
  }

  // ── Moving through time ─────────────────────────────────────────────────

  function selectHour(index) {
    state.index = index;
    timeline.select(index);
    if (state.tab === 'now' || state.tab === 'height') render();
    drawMap();
  }

  function startPlaying() {
    timeline.setPlaying(true);
    playTimer = setInterval(() => selectHour((state.index + 1) % state.hours.length), 1300);
  }

  function stopPlaying() {
    clearInterval(playTimer);
    playTimer = null;
    timeline.setPlaying(false);
  }

  // ── Opening and closing a site ──────────────────────────────────────────

  function remember() {
    const url = new URL(location.href);
    if (state.stack) url.searchParams.set('chimney', state.stack.id);
    else url.searchParams.delete('chimney');
    history.replaceState(null, '', url);
  }

  function goHome({ fly = true } = {}) {
    loadAbort?.abort();
    stopPlaying();
    Object.assign(state, { stack: null, hours: [], weather: null, draft: null, report: null, results: null, places: null, buildings: null, warnings: [] });
    clearSpot();
    for (const id of ['peak', 'draft', 'report']) markers.remove(id);
    markers.removeGroup('place:');
    markers.setPlaces([]);
    markers.setBuildings([], new Set());
    zones.hide();
    motion.set({ site: null, plume: null, windAt: blendWind(windGrid, currentIstHour(), null, null) });
    drawPins();
    render();
    remember();
    if (fly) map.showState();
  }

  function flyToSite(duration) {
    const hour = currentHour();
    // Lean the view downwind so both the chimney and its smoke are visible.
    const reach = hour ? Math.min(3200, Math.max(1200, hour.peak.distance * 0.55)) : 0;
    const lean = hour ? fromPlumeAxes(reach, 0, hour.windFrom) : null;
    map.showSite(state.stack, { lean, radius: Math.max(3200, reach * 1.6), duration });
  }

  async function loadWeather(force = false) {
    const { stack } = state;
    const weather = await fetchWeather(stack, { force });
    if (state.stack !== stack) return false;
    state.weather = weather;
    state.weatherError = null;
    state.status.weather = weather.stale ? 'stale' : 'ok';
    recompute();
    return true;
  }

  function loadExtra(key, promise, apply) {
    const { signal } = loadAbort;
    state.status[key] = 'loading';
    promise
      .then((value) => {
        if (signal.aborted) return;
        state.status[key] = 'ok';
        apply(value);
      })
      .catch((error) => {
        if (signal.aborted) return;
        console.warn(`[PlumeCast] ${key}:`, error);
        state.status[key] = 'error';
      })
      .finally(() => {
        if (signal.aborted || !state.weather) return;
        recompute();
        // Never redraw under someone who is filling in the form.
        if (!state.draft) refreshAll();
      });
  }

  function loadSurroundings() {
    const { stack } = state;
    const { signal } = loadAbort;
    if (!state.places)
      loadExtra('places', fetchPlaces(stack, { signal }), (places) => {
        state.places = places;
        markers.setPlaces(places);
      });
    if (!state.buildings)
      loadExtra('buildings', fetchBuildings(stack, { signal }), (buildings) => {
        state.buildings = buildings;
        markers.setBuildings(buildings, new Set(downwashBuildings(stack.height, buildings).map((b) => b.id)));
      });
  }

  async function openStack(id, { fly = true } = {}) {
    const stack = store.get(id);
    if (!stack) return goHome();
    goHome({ fly: false });
    loadAbort = new AbortController();
    const { signal } = loadAbort;
    Object.assign(state, {
      stack,
      pollutant: mainPollutant(stack),
      index: 0,
      layer: 'hour',
      terrain: null,
      status: {},
      weatherError: null,
      reportTime: null,
    });
    drawPins();
    render();
    remember();
    if (fly) map.showSite(stack, { radius: 5000 });

    loadExtra('terrain', loadTerrain(stack, { signal }), (terrain) => (state.terrain = terrain));
    loadSurroundings();

    try {
      if (!(await loadWeather())) return;
    } catch (error) {
      if (signal.aborted) return;
      state.weatherError = error.message;
      render();
      return;
    }
    state.reportTime = state.hours[0].time;
    refreshAll();
    if (fly) flyToSite();
  }

  // ── Adding and editing ──────────────────────────────────────────────────

  function openForm(draft) {
    stopPlaying();
    clearSpot();
    state.draft = draft;
    state.errors = {};
    zones.hide();
    motion.set({ site: null, plume: null });
    for (const id of ['peak', 'report']) markers.remove(id);
    markers.removeGroup('place:');
    drawPins();
    drawDraft();
    render();
  }

  function drawDraft() {
    if (state.draft && Number.isFinite(state.draft.lon))
      markers.set('draft', { ...state.draft, className: 'pc-draft', html: `${icon('pin', 30)}` });
    else markers.remove('draft');
  }

  /** Copy what has been typed into the draft, so re-rendering loses nothing. */
  function readForm() {
    const form = panel.querySelector('[data-form="stack"]');
    if (!form) return;
    const data = new FormData(form);
    const value = (name) => {
      const text = String(data.get(name) ?? '').trim();
      return text === '' ? null : Number(text);
    };
    const group = (prefix) =>
      Object.fromEntries(POLLUTANT_ORDER.map((id) => [id, value(`${prefix}-${id}`)]).filter(([, v]) => v !== null));
    Object.assign(state.draft, {
      name: String(data.get('name') || '').trim(),
      height: value('height'),
      diameter: value('diameter'),
      gasTempC: value('gasTempC'),
      exitVelocity: value('exitVelocity'),
      surface: data.get('surface'),
      nearbyBuilding: value('nearbyBuilding'),
      emissions: group('emit'),
      background: group('back'),
    });
  }

  function saveForm() {
    readForm();
    state.errors = validateStack(state.draft);
    if (Object.keys(state.errors).length) {
      render();
      panel.querySelector('[aria-invalid], .pc-error')?.scrollIntoView({ block: 'center' });
      toast('A few details need fixing first.');
      return;
    }
    const { stack, saved } = store.put(state.draft);
    if (!saved) toast('This browser would not save the chimney, so it will be gone when you close the page.');
    state.tab = 'now';
    openStack(stack.id);
  }

  function closeForm() {
    const back = state.stack;
    state.draft = null;
    markers.remove('draft');
    if (!back) return goHome({ fly: false });
    drawPins();
    refreshAll();
  }

  function setDraftLocation(spot) {
    if (!geometryContains(boundary, [spot.lon, spot.lat])) {
      toast('PlumeCast covers Tamil Nadu only. Choose a spot inside the state line.');
      return;
    }
    readForm();
    state.draft.lon = spot.lon;
    state.draft.lat = spot.lat;
    delete state.errors.location;
    drawDraft();
    render();
  }

  // ── Source finder ───────────────────────────────────────────────────────

  async function findSource(spot = state.report) {
    if (!spot) return;
    const { reportTime, pollutant } = state;
    state.report = spot;
    markers.set('report', { ...spot, className: 'pc-draft', html: icon('pin', 30) });
    // Weather barely changes over a few km; only fetch it again further away.
    const weather =
      distanceM(state.stack, spot) < SEARCH_RADIUS_M ? state.weather : await fetchWeather(spot).catch(() => state.weather);
    const at = weather.hours.findIndex((h) => h.time === reportTime);
    if (at < 0) return;
    state.results = rankSources(store.all(), weather.hours.slice(Math.max(0, at - 1), at + 1), spot, pollutant);
    render();
  }

  // ── Events ──────────────────────────────────────────────────────────────

  function setTab(tab) {
    state.tab = tab;
    clearSpot();
    if (tab !== 'source') {
      state.report = null;
      state.results = null;
      markers.remove('report');
    }
    render();
  }

  const actions = {
    'open-stack': (el) => openStack(el.dataset.id),
    'add-stack': () => openForm({ emissions: {}, background: {}, surface: 'rural' }),
    'edit-stack': () => {
      const copy = structuredClone(state.stack);
      if (copy.example) Object.assign(copy, { id: null, example: false, name: `${copy.name} (my copy)`, area: null });
      openForm(copy);
    },
    'cancel-form': closeForm,
    'delete-stack': () => {
      if (!window.confirm(`Delete "${state.draft.name}"? This cannot be undone.`)) return;
      store.remove(state.draft.id);
      markers.remove('draft');
      goHome();
    },
    pollutant: (el) => {
      state.pollutant = el.dataset.id;
      recompute();
      refreshAll();
      if (state.report) findSource();
    },
    layer: (el) => {
      state.layer = el.dataset.id;
      render();
      drawMap();
    },
    study: (el) => {
      state.study = el.dataset.id;
      render();
    },
    'go-hour': (el) => {
      stopPlaying();
      state.tab = 'now';
      state.layer = 'hour';
      selectHour(Number(el.dataset.index));
      flyToSite(1.2);
    },
    'go-warning': (el) => {
      stopPlaying();
      state.layer = 'hour';
      selectHour(Number(el.dataset.index));
      const spot = { lon: Number(el.dataset.lon), lat: Number(el.dataset.lat), name: el.dataset.name };
      showSpot(spot);
      const local = toLocal(state.stack, spot.lon, spot.lat);
      const distance = Math.hypot(local.east, local.north);
      map.showSite(state.stack, { lean: { east: local.east / 2, north: local.north / 2 }, radius: Math.max(1800, distance * 0.95) });
    },
    retry: () => openStack(state.stack.id, { fly: false }),
    'retry-places': () => {
      loadSurroundings();
      render();
    },
    refresh: async () => {
      try {
        await loadWeather(true);
        refreshAll();
        toast(state.status.weather === 'stale' ? 'The weather service did not answer. Showing the last forecast.' : 'Forecast updated.');
      } catch (error) {
        toast(`Could not update the forecast: ${error.message}`);
      }
    },
    home: () => (state.draft ? closeForm() : goHome()),
    how: () => $('pc-how').showModal(),
    'close-how': () => $('pc-how').close(),
    'zoom-in': () => map.zoom(0.55),
    'zoom-out': () => map.zoom(1.7),
    tilt: (el) => {
      const flat = map.toggleTilt();
      el.setAttribute('aria-pressed', String(!flat));
      el.querySelector('span').textContent = flat ? 'Flat' : '3D';
    },
    state: () => map.showState(),
    'show-chimney': () => flyToSite(),
    basemap: async (el) => {
      await map.sources.setStack(el.dataset.id);
      const active = map.sources.getActiveId();
      motion.set({ basemap: active });
      document.body.dataset.basemap = active;
      for (const b of document.querySelectorAll('[data-action="basemap"]')) b.setAttribute('aria-pressed', String(b.dataset.id === active));
    },
  };

  function onClick(event) {
    const tab = event.target.closest('[data-tab]');
    if (tab) return setTab(tab.dataset.tab);
    const element = event.target.closest('[data-action]');
    if (element && element.tagName !== 'SELECT') actions[element.dataset.action]?.(element);
  }

  function onChange(event) {
    if (event.target.matches('[data-action="report-time"]')) {
      state.reportTime = event.target.value;
      findSource();
    }
    if (event.target.id === 'pc-show-wind') motion.set({ showWind: event.target.checked });
    if (event.target.id === 'pc-show-smoke') motion.set({ showSmoke: event.target.checked });
  }

  async function onSubmit(event) {
    if (event.target.matches('[data-form="stack"]')) {
      event.preventDefault();
      saveForm();
    } else if (event.target.id === 'pc-search') {
      event.preventDefault();
      const text = $('pc-search-input').value.trim();
      if (!text) return;
      const { place, answered } = await geocoder.geocode(text, { bias: TN_BIAS }).catch(() => ({ place: null, answered: false }));
      if (!place) return toast(answered ? `Could not find “${text}”.` : 'Place search is not answering. Move the map by hand instead.');
      const spot = { lon: place.lng, lat: place.lat };
      if (!geometryContains(boundary, [spot.lon, spot.lat])) return toast(`${place.label} is outside Tamil Nadu.`);
      map.showSite(spot, { radius: 2500 });
      $('pc-search-input').blur();
    }
  }

  function onTabKey(event) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const at = TABS.findIndex((t) => t.id === state.tab);
    const next = TABS[(at + step + TABS.length) % TABS.length];
    setTab(next.id);
    $('pc-tabs').querySelector(`[data-tab="${next.id}"]`).focus();
  }

  $('pc-tabs').innerHTML = TABS.map(
    (t) => `<button type="button" role="tab" data-tab="${t.id}" aria-controls="pc-panel">${icon(t.icon, 22)}<span>${t.label}</span><em hidden></em></button>`,
  ).join('');
  $('pc-tabs').addEventListener('keydown', onTabKey);
  $('pc-how-body').innerHTML = HOW_IT_WORKS;
  for (const element of document.querySelectorAll('[data-icon]')) element.insertAdjacentHTML('afterbegin', icon(element.dataset.icon));
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('submit', onSubmit);
  cleanups.push(
    () => document.removeEventListener('click', onClick),
    () => document.removeEventListener('change', onChange),
    () => document.removeEventListener('submit', onSubmit),
    map.onClick((spot) => {
      if (state.draft) setDraftLocation(spot);
      else if (!state.stack || !state.hours.length) return;
      else if (state.tab === 'source') findSource(spot);
      else showSpot(spot);
    }),
  );
  // Roll the forecast forward while the page stays open.
  const hourly = setInterval(() => {
    if (state.stack && state.weather && !state.draft && !playTimer && !document.hidden)
      loadWeather().then(refreshAll).catch(() => {});
  }, 10 * 60_000);
  cleanups.push(() => clearInterval(hourly));

  return {
    state,
    map,
    openStack,
    setTab,
    setBoundary(geometry) {
      boundary = geometry;
      map.setBoundary(geometry);
    },
    start() {
      const id = new URLSearchParams(location.search).get('chimney');
      if (id && store.get(id)) openStack(id);
      else goHome();
      fetchWindGrid()
        .then((grid) => {
          windGrid = grid;
          if (state.stack && state.hours.length) drawMap();
          else if (!state.stack) motion.set({ windAt: blendWind(grid, currentIstHour(), null, null) });
        })
        .catch((error) => {
          console.warn('[PlumeCast] wind grid:', error);
          if (!state.stack) toast('The statewide wind picture could not be loaded.');
        });
    },
    destroy() {
      stopPlaying();
      loadAbort?.abort();
      for (const cleanup of cleanups) cleanup();
      motion.destroy();
      markers.destroy();
    },
  };
}
