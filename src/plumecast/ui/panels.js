import { KIND_LABEL } from '../data/surroundings.js';
import { STACK_FIELDS } from '../data/stacks.js';
import { compassWord } from '../model/geo.js';
import { CPCB_MINIMUM_HEIGHT, POLLUTANT_ORDER, POLLUTANTS } from '../model/standards.js';
import { isStable, STABILITY_WORDS } from '../model/stability.js';
import { STUDIES } from '../model/sensitivity.js';
import {
  clockLabel,
  escapeHtml as e,
  formatDistance,
  formatLevel,
  formatShare,
  hourLabel,
  icon,
  ratingBadge,
  windowLabel,
} from './format.js';

// Panel contents. Each function takes plain data and returns HTML; the
// controller owns state and handles every `data-action`.

const UNIT = 'µg/m³';

export const TABS = [
  { id: 'now', label: 'Where it goes', icon: 'plume' },
  { id: 'best', label: 'Best time', icon: 'clock' },
  { id: 'warnings', label: 'Warnings', icon: 'bell' },
  { id: 'height', label: 'Chimney height', icon: 'height' },
  { id: 'source', label: 'Find source', icon: 'target' },
];

const pollutantPicker = (stack, active) => {
  const ids = POLLUTANT_ORDER.filter((id) => stack.emissions[id] > 0);
  if (ids.length < 2) return '';
  return `<div class="pc-segment" role="group" aria-label="Pollutant">${ids
    .map((id) => `<button type="button" data-action="pollutant" data-id="${id}" aria-pressed="${id === active}" title="${POLLUTANTS[id].name}">${POLLUTANTS[id].short}</button>`)
    .join('')}</div>`;
};

const exampleNote = (stack) =>
  stack.example ? '<p class="pc-note">Example numbers for trying PlumeCast. They do not describe a real plant.</p>' : '';

const limitWords = (pollutant) =>
  pollutant.hours === 1 ? 'the 1-hour national limit' : 'the 24-hour national limit';

export function homePanel(stacks) {
  const row = (stack) => `
    <li><button type="button" class="pc-row" data-action="open-stack" data-id="${e(stack.id)}">
      <span class="pc-row-main"><strong>${e(stack.name)}</strong><span>${e(stack.area || 'My chimney')}</span></span>
      <span class="pc-row-side">${stack.height} m</span>
    </button></li>`;
  const own = stacks.filter((s) => !s.example);
  const examples = stacks.filter((s) => s.example);
  return `
    <h2 class="pc-headline">See where chimney smoke will land over the next two days.</h2>
    <p class="pc-sub">Add your chimney, or open an example. The moving lines show the wind over Tamil Nadu right now.</p>
    <button type="button" class="pc-primary" data-action="add-stack">${icon('plus')}Add my chimney</button>
    ${own.length ? `<h3>My chimneys</h3><ul class="pc-list">${own.map(row).join('')}</ul>` : ''}
    <h3>Examples</h3>
    <ul class="pc-list">${examples.map(row).join('')}</ul>
    <p class="pc-note">Examples sit in real industrial areas but use made-up chimney sizes and emissions.</p>
    <p class="pc-note pc-built"><a href="https://esriel.com" target="_blank" rel="noopener">Built by Esriel</a></p>`;
}

export function loadingPanel(stack, error) {
  if (error)
    return `<h2 class="pc-headline">The weather forecast could not be loaded.</h2>
      <p class="pc-sub">${e(error)}. Check the internet connection and try again.</p>
      <button type="button" class="pc-primary" data-action="retry">Try again</button>`;
  return `<h2 class="pc-headline">${e(stack.name)}</h2><p class="pc-sub pc-busy">Getting the wind and weather forecast…</p>`;
}

function headline(hour, nearest) {
  const toward = `<span class="pc-nowrap">${compassWord(hour.windFrom + 180)}</span>`;
  if (hour.share < 0.05)
    return `Smoke blows ${toward} and ${isStable(hour.cls) ? 'stays high above the ground' : 'spreads out well'}. Very little reaches people.`;
  if (hour.peak.distance > 9500) return `Smoke blows ${toward} and stays high. It reaches the ground 10 km away or farther.`;
  const where = nearest ? `, near ${e(nearest)}` : '';
  return `Smoke blows ${toward} and is strongest at the ground ${formatDistance(hour.peak.distance)} away${where}.`;
}

export function nowPanel({ stack, pollutantId, hour, nearest, check, layer, downwash, status, fetchedAt }) {
  const pollutant = POLLUTANTS[pollutantId];
  const air = STABILITY_WORDS[hour.cls];
  const tone = check.share > 1 ? 'avoid' : check.share > 0.5 ? 'fair' : 'good';
  return `
    ${pollutantPicker(stack, pollutantId)}
    <p class="pc-when">${hourLabel(hour.time)} ${ratingBadge(hour.rating.level)}</p>
    <h2 class="pc-headline">${headline(hour, nearest)}</h2>
    <p class="pc-sub">${air.text}${hour.calm || hour.plume.calm ? ' There is almost no wind, so the direction is uncertain.' : ''}</p>
    <dl class="pc-stats">
      <div><dt>Highest at the ground</dt><dd>${formatLevel(hour.level)} <small>${UNIT}</small></dd><p>${formatShare(hour.share)} of ${limitWords(pollutant)}</p></div>
      <div><dt>Wind</dt><dd>${hour.windSpeed10.toFixed(1)} <small>m/s</small><span class="pc-wind" style="--turn:${hour.windFrom + 180}deg">${icon('arrow', 20)}</span></dd><p>From the ${compassWord(hour.windFrom)}</p></div>
      <div><dt>Smoke climbs to</dt><dd>${Math.round(hour.plume.rise.effectiveHeight)} <small>m</small></dd><p>${Math.round(hour.plume.rise.finalRise)} m above the chimney top</p></div>
      <div><dt>Air</dt><dd class="pc-word">${air.short}</dd><p>Stability class ${hour.cls}</p></div>
    </dl>
    ${pollutant.hours === 24 ? '<p class="pc-note">The national limit is a 24-hour average, so one high hour is a warning sign, not a breach.</p>' : ''}

    <section class="pc-card" data-tone="${tone}">
      <h3>${pollutant.hours === 1 ? 'Worst hour in the next two days' : 'Average over the next 24 hours'}</h3>
      <div class="pc-meter" role="img" aria-label="${formatShare(check.share)} of the limit"><i style="width:${Math.min(100, check.share * 100).toFixed(1)}%"></i></div>
      <p><strong>${check.within ? 'Within the limit.' : 'Over the limit.'}</strong> The worst spot reaches ${formatLevel(check.total)} of the ${check.limit.toLocaleString('en-IN')} ${UNIT} allowed for ${pollutant.short}${check.background ? `, including ${formatLevel(check.background)} already in the air` : ''}.</p>
      ${check.background ? '' : '<p class="pc-note">This counts only smoke from this chimney. Add the existing pollution level under Edit to include it.</p>'}
    </section>

    ${
      pollutant.hours === 24
        ? `<div class="pc-field"><span class="pc-label" id="pc-layer-label">Colours on the map show</span>
      <div class="pc-segment" role="group" aria-labelledby="pc-layer-label">
        <button type="button" data-action="layer" data-id="hour" aria-pressed="${layer === 'hour'}">This hour</button>
        <button type="button" data-action="layer" data-id="average" aria-pressed="${layer === 'average'}">24-hour average</button>
      </div></div>`
        : ''
    }
    ${downwashNote(downwash, stack)}
    ${chimneyCard(stack)}
    <p class="pc-note">${statusLine(status, fetchedAt)}</p>`;
}

function downwashNote(downwash, stack) {
  if (!downwash) return '';
  const { flagged, counted, assumed } = downwash;
  if (flagged.length) {
    const worst = flagged[0];
    const who = worst.manual ? 'The tallest nearby building you entered' : worst.name ? e(worst.name) : 'A building';
    const where = worst.manual ? '' : `, ${formatDistance(Math.max(50, worst.distance))} from the chimney,`;
    return `<section class="pc-card" data-tone="fair"><h3>${icon('alert', 16)} A building may pull smoke down</h3>
      <p>${who}${where} is about ${Math.round(worst.height)} m tall. A ${stack.height} m chimney would need to be ${Math.ceil(worst.clearHeight)} m to stay clear of the air tumbling over it. Real levels close to the chimney could be higher than shown.</p></section>`;
  }
  if (!counted) return '<p class="pc-note">OpenStreetMap shows no buildings within 700 m. Add the tallest one under Edit if that is wrong.</p>';
  return `<p class="pc-note">No building nearby looks tall enough to pull smoke down (${counted} checked${assumed ? `, ${assumed} without a recorded height counted as 6 m` : ''}).</p>`;
}

function chimneyCard(stack) {
  return `<section class="pc-card pc-chimney"><header><h3>${e(stack.name)}</h3>
      <button type="button" class="pc-link" data-action="edit-stack">${icon('edit', 15)}${stack.example ? 'Copy and edit' : 'Edit'}</button></header>
    <p>${stack.height} m tall, ${stack.diameter} m wide, smoke at ${stack.gasTempC} °C and ${stack.exitVelocity} m/s</p>
    <p>Releases ${POLLUTANT_ORDER.filter((id) => stack.emissions[id] > 0).map((id) => `${stack.emissions[id]} kg/h of ${POLLUTANTS[id].short}`).join(', ')}</p>
    ${exampleNote(stack)}</section>`;
}

function statusLine(status, fetchedAt) {
  const parts = [];
  if (fetchedAt)
    parts.push(`Weather from ${new Date(fetchedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}${status.weather === 'stale' ? ' (could not refresh)' : ''}`);
  if (status.terrain === 'loading') parts.push('adding ground height…');
  if (status.terrain === 'error') parts.push('ground height unavailable, so flat ground is assumed');
  if (status.buildings === 'loading') parts.push('looking up nearby buildings…');
  const missing = [status.places === 'error' && 'schools and hospitals', status.buildings === 'error' && 'building heights'].filter(Boolean);
  const retry = missing.length
    ? `<br>Could not load ${missing.join(' and ')}. <button type="button" class="pc-link" data-action="retry-places">Try again</button>`
    : '';
  return `${parts.join(' · ')} <button type="button" class="pc-link" data-action="refresh">Refresh</button>${retry}`;
}

export function bestPanel({ stack, pollutantId, hours, best, leastBad, avoid }) {
  const day = hours.slice(0, 24);
  const label = (w) => windowLabel(day[w.start].time, day[w.end].time);
  const peakIn = (w) => Math.max(...day.slice(w.start, w.end + 1).map((h) => h.level));
  const worst = day.reduce((a, b) => (b.rating.score > a.rating.score ? b : a));
  let top;
  if (best) {
    const bestPeak = peakIn(best);
    const times = worst.level / Math.max(bestPeak, 1e-6);
    const run = day.slice(best.start, best.end + 1);
    const weak = run.find((h) => h.rating.level !== 'good');
    top = `<p class="pc-when">Best 3 hours in the next 24 ${ratingBadge(weak ? 'fair' : 'good')}</p>
      <h2 class="pc-headline">${label(best)}</h2>
      <p class="pc-sub">Do boiler start-up, soot blowing and other smoky jobs then. ${
        weak ? `No hours are ideal, but these are the safest. ${weak.rating.reasons[0]}` : run[0].rating.reasons[0]
      }.</p>
      ${times >= 1.5 && worst.level > 0.5 ? `<p class="pc-sub">At ${clockLabel(worst.time)} the same work would put about <strong>${times >= 10 ? Math.round(times) : times.toFixed(1)} times</strong> as much smoke at the ground.</p>` : ''}
      <button type="button" class="pc-primary" data-action="go-hour" data-index="${best.start}">Show on the map</button>`;
  } else {
    top = `<p class="pc-when">Next 24 hours</p><h2 class="pc-headline">No good 3-hour gap. Put smoky jobs off if you can.</h2>
      <p class="pc-sub">Every 3-hour stretch has at least one hour to avoid. The forecast updates through the day, so check again later.</p>
      <p class="pc-sub">If the work cannot wait, the least bad time is <strong>${label(leastBad).replace(/^\w/, (c) => c.toLowerCase())}</strong>, with up to ${formatLevel(peakIn(leastBad))} ${UNIT} at the ground.</p>
      <button type="button" class="pc-secondary" data-action="go-hour" data-index="${leastBad.start}">Show on the map</button>`;
  }
  return `
    ${pollutantPicker(stack, pollutantId)}
    ${top}
    <h3>Hours to avoid</h3>
    ${
      avoid.length
        ? `<ul class="pc-list">${avoid.map((w) => `<li><button type="button" class="pc-row" data-action="go-hour" data-index="${w.start}"><span class="pc-row-main"><strong>${label(w)}</strong><span>${day[w.start].rating.reasons[0]}</span></span>${icon('alert', 16)}</button></li>`).join('')}</ul>`
        : '<p class="pc-sub">None in the next 24 hours.</p>'
    }
    <details class="pc-details"><summary>See all 24 hours</summary>
      <table class="pc-table"><thead><tr><th scope="col">Hour</th><th scope="col">Rating</th><th scope="col">Highest (${UNIT})</th></tr></thead>
      <tbody>${day.map((h, i) => `<tr><td><button type="button" class="pc-link" data-action="go-hour" data-index="${i}">${hourLabel(h.time)}</button></td><td>${ratingBadge(h.rating.level)}</td><td>${formatLevel(h.level)}</td></tr>`).join('')}</tbody></table>
    </details>
    <p class="pc-note">Ratings use the highest ground-level value from normal running, plus the state of the air. An hour is marked Avoid when smoke would pass the limit level, or when the air is still and layered.</p>`;
}

export function warningsPanel({ stack, pollutantId, hours, warnings, places, status }) {
  // One row per place: its worst spell first, then any others.
  const groups = new Map();
  for (const w of warnings) groups.set(w.place.id, [...(groups.get(w.place.id) || []), w]);
  const shown = [...groups.values()].slice(0, 12);
  const smoke = warnings.filter((w) => w.kind === 'smoke');
  const count = new Set((smoke.length ? smoke : warnings).map((w) => w.place.id)).size;
  let title;
  if (status.places === 'loading') title = 'Finding schools, hospitals and housing nearby…';
  else if (status.places === 'error') title = 'Nearby places could not be loaded.';
  else if (smoke.length) title = `${count} ${count === 1 ? 'place' : 'places'} may get heavy smoke in the next two days.`;
  else if (warnings.length) title = `Still air may let smoke settle near ${count} ${count === 1 ? 'place' : 'places'}.`;
  else title = 'No school, hospital or housing area is expected to get heavy smoke.';
  const spell = (w) => windowLabel(hours[w.start].time, hours[w.end].time);
  const item = ([w, ...others]) => {
    const why =
      w.kind === 'smoke'
        ? `Up to ${formatLevel(w.level)} ${UNIT}, ${formatShare(w.share)} of the limit`
        : 'Still, layered air. Smoke may linger, and its direction is hard to predict';
    return `<li><button type="button" class="pc-row" data-action="go-warning" data-index="${w.peakIndex}" data-lon="${w.place.lon}" data-lat="${w.place.lat}" data-name="${e(w.place.name)}">
      <span class="pc-kind" data-kind="${w.place.kind}">${icon(w.place.kind, 16)}</span>
      <span class="pc-row-main"><strong>${e(w.place.name)}</strong><span>${KIND_LABEL[w.place.kind]}, ${formatDistance(w.distance)} away</span>
      <span>${spell(w)}</span><span>${why}</span>${
        others.length ? `<span>Also ${others.length > 1 ? `${others.length} other times` : spell(others[0]).replace(/^\w/, (c) => c.toLowerCase())}</span>` : ''
      }</span>
      ${w.kind === 'smoke' && w.share >= 1 ? '<span class="pc-badge" data-level="avoid">Over</span>' : ''}
    </button></li>`;
  };
  return `
    ${pollutantPicker(stack, pollutantId)}
    <p class="pc-when">Next 48 hours</p>
    <h2 class="pc-headline">${title}</h2>
    ${status.places === 'error' ? '<p class="pc-sub">The list of places did not load. The smoke map still works.</p><button type="button" class="pc-primary" data-action="retry-places">Try again</button>' : ''}
    ${shown.length ? `<p class="pc-sub">Select a place to see that hour on the map.</p><ul class="pc-list">${shown.map(item).join('')}</ul>` : ''}
    ${groups.size > shown.length ? `<p class="pc-note">Showing the 12 most serious of ${groups.size} places.</p>` : ''}
    ${places ? `<p class="pc-note">${places.length} schools, hospitals and housing areas within 10 km checked. A place is listed when smoke there would pass half the limit level. OpenStreetMap may be missing some places.</p>` : ''}`;
}

export function heightPanel({ stack, pollutantId, check, guideline, study }) {
  const pollutant = POLLUTANTS[pollutantId];
  const target = Math.max(Math.ceil(guideline.height), check.needed ?? Infinity);
  const ok = stack.height >= target;
  let title;
  if (check.needed === null) title = `Even a ${check.tallest} m chimney would not stay within the limit. Cut emissions first.`;
  else if (ok) title = `Your ${stack.height} m chimney is tall enough.`;
  else title = `This chimney should be about ${target} m tall. It is ${stack.height} m now.`;
  const basis = {
    so2: `from ${stack.emissions.so2} kg/h of SO₂`,
    particles: `from ${Math.max(stack.emissions.pm10 || 0, stack.emissions.pm25 || 0)} kg/h of dust`,
    minimum: `the ${CPCB_MINIMUM_HEIGHT} m minimum`,
  }[guideline.basis];
  return `
    ${pollutantPicker(stack, pollutantId)}
    <h2 class="pc-headline">${title}</h2>
    <dl class="pc-stats pc-stats-3">
      <div><dt>Your chimney</dt><dd>${stack.height} <small>m</small></dd></div>
      <div><dt>CPCB guideline</dt><dd>${Math.ceil(guideline.height)} <small>m</small></dd><p>${basis}</p></div>
      <div><dt>To stay in limit</dt><dd>${check.needed ?? `${check.tallest}+`} <small>m</small></dd><p>in the worst weather</p></div>
    </dl>
    <h3>Worst ${pollutant.hours === 1 ? 'hour' : 'day'} at each chimney height</h3>
    <div data-chart="height"></div>
    <p class="pc-note">This tests every realistic mix of wind and air layers, not just this week's forecast.${pollutant.hours === 24 ? ' The worst hour is turned into a 24-hour value with the US EPA screening factor of 0.4.' : ''} The formal CPCB guideline uses SO₂ and dust only.</p>

    <h3>What else changes the result?</h3>
    <div class="pc-segment" role="group" aria-label="Thing to change">${[...Object.entries(STUDIES).map(([id, s]) => [id, s.title]), ['stability', 'Air layers']]
      .map(([id, name]) => `<button type="button" data-action="study" data-id="${id}" aria-pressed="${id === study}">${name}</button>`)
      .join('')}</div>
    <div data-chart="study"></div>
    <p class="pc-note">Only the selected thing changes. Everything else stays as it is in the hour chosen on the timeline.</p>`;
}

export function sourcePanel({ pollutantId, stack, report, results, time, times }) {
  const pollutant = POLLUTANTS[pollutantId];
  const top = results?.[0];
  let answer = '';
  if (report && results) {
    if (!results.length) answer = '<h2 class="pc-headline">None of your chimneys is within 25 km of that place.</h2>';
    else if (!top.share) answer = '<h2 class="pc-headline">None of the listed chimneys was upwind at that time.</h2><p class="pc-sub">The smoke probably came from somewhere else, such as traffic, burning, or a chimney that is not listed here.</p>';
    else
      answer = `<h2 class="pc-headline">Most likely source: ${e(top.stack.name)}</h2>
        <p class="pc-sub">It is ${formatDistance(top.distance)} to the ${top.direction}, upwind at that time.</p>`;
    if (results.length)
      answer += `<ul class="pc-shares">${results
        .map((r) => `<li><span><strong>${e(r.stack.name)}</strong><em>${r.share ? formatShare(r.share) : '0%'}</em></span><i><b style="width:${(r.share * 100).toFixed(1)}%"></b></i><small>${r.emits ? `${formatDistance(r.distance)} to the ${r.direction}, about ${formatLevel(r.level)} ${UNIT} there` : `Does not release ${pollutant.short}`}</small></li>`)
        .join('')}</ul>`;
  }
  return `
    ${pollutantPicker(stack, pollutantId)}
    ${report ? '' : '<h2 class="pc-headline">Bad air somewhere? Find the likely chimney.</h2>'}
    ${report ? '' : `<p class="pc-sub">${icon('pin', 16)} Click the place on the map where people noticed smoke.</p>`}
    <label class="pc-field"><span class="pc-label">When was the air bad?</span>
      <select data-action="report-time">${times.map((t) => `<option value="${t}"${t === time ? ' selected' : ''}>${hourLabel(t)}</option>`).join('')}</select></label>
    ${answer}
    ${report ? '<p class="pc-note">Click another place on the map to check it.</p>' : ''}
    <p class="pc-note">Shares compare only the chimneys listed in PlumeCast, using their usual ${pollutant.short} emissions and the wind at that hour. Treat this as a lead to follow up, not proof.</p>`;
}

const number = (value) => (value === null || value === undefined || Number.isNaN(value) ? '' : value);

export function formPanel(draft, errors) {
  const err = (key) => (errors[key] ? `<span class="pc-error" id="err-${key}">${e(errors[key])}</span>` : '');
  const flag = (key) => (errors[key] ? ` aria-invalid="true" aria-describedby="err-${key}"` : '');
  const placed = Number.isFinite(draft.lon);
  return `
    <form data-form="stack" novalidate>
      <h2 class="pc-headline">${draft.id && !draft.example ? 'Edit chimney' : 'Add a chimney'}</h2>
      <label class="pc-field"><span class="pc-label">Name</span><input name="name" value="${e(draft.name || '')}" maxlength="60" autocomplete="off"${flag('name')} />${err('name')}</label>

      <h3>1. Where is it?</h3>
      <p class="pc-place" data-placed="${placed}">${icon('pin', 16)} ${placed ? `Marked at ${draft.lat.toFixed(4)}, ${draft.lon.toFixed(4)}. Click the map to move it.` : 'Click the chimney’s position on the map. Use the search box to get close.'}</p>
      ${err('location')}

      <h3>2. The chimney</h3>
      <div class="pc-grid2">${Object.entries(STACK_FIELDS)
        .map(([key, f]) => `<label class="pc-field"><span class="pc-label">${f.label}</span><span class="pc-input"><input type="number" inputmode="decimal" name="${key}" min="${f.min}" max="${f.max}" step="any" value="${number(draft[key])}"${flag(key)} /><em>${f.unit}</em></span><small>${f.hint}</small>${err(key)}</label>`)
        .join('')}</div>

      <h3>3. What comes out?</h3>
      <p class="pc-note">Fill in the ones you know, from your stack test report. Leave the rest empty.</p>
      <div class="pc-grid2">${POLLUTANT_ORDER.map((id) => `<label class="pc-field"><span class="pc-label">${POLLUTANTS[id].name}</span><span class="pc-input"><input type="number" inputmode="decimal" name="emit-${id}" min="0" step="any" value="${number(draft.emissions?.[id])}" /><em>kg/h</em></span></label>`).join('')}</div>
      ${err('emissions')}

      <details class="pc-details"${draft.nearbyBuilding || Object.values(draft.background || {}).some(Boolean) || draft.surface === 'urban' ? ' open' : ''}><summary>More detail (optional)</summary>
        <label class="pc-field"><span class="pc-label">Land around the chimney</span><select name="surface"><option value="rural"${draft.surface !== 'urban' ? ' selected' : ''}>Open land or water</option><option value="urban"${draft.surface === 'urban' ? ' selected' : ''}>Built-up town or industry</option></select></label>
        <label class="pc-field"><span class="pc-label">Tallest building beside the chimney</span><span class="pc-input"><input type="number" inputmode="decimal" name="nearbyBuilding" min="0" max="200" step="any" value="${number(draft.nearbyBuilding)}"${flag('nearbyBuilding')} /><em>m</em></span><small>Tall buildings can pull smoke down</small>${err('nearbyBuilding')}</label>
        <p class="pc-label">Pollution already in the air (24-hour average)</p>
        <div class="pc-grid2">${POLLUTANT_ORDER.map((id) => `<label class="pc-field"><span class="pc-label">${POLLUTANTS[id].short}</span><span class="pc-input"><input type="number" inputmode="decimal" name="back-${id}" min="0" step="any" value="${number(draft.background?.[id])}" /><em>${UNIT}</em></span></label>`).join('')}</div>
        ${err('background')}
      </details>

      <div class="pc-actions"><button type="submit" class="pc-primary">Save and show smoke</button><button type="button" class="pc-secondary" data-action="cancel-form">Cancel</button></div>
      ${draft.id && !draft.example ? '<button type="button" class="pc-link pc-danger" data-action="delete-stack">Delete this chimney</button>' : ''}
      <p class="pc-note">Saved in this browser only.</p>
    </form>`;
}

export const HOW_IT_WORKS = `
  <h2>How PlumeCast works</h2>
  <ol>
    <li><strong>Weather.</strong> Hourly wind, temperature, cloud, sunlight and mixing height for the chimney's location, from Open-Meteo.</li>
    <li><strong>Air layers.</strong> Each hour gets a Pasquill-Gifford class from A (very turbulent) to F (very still).</li>
    <li><strong>Smoke rise.</strong> Briggs equations estimate how far hot, fast smoke climbs above the chimney.</li>
    <li><strong>Spread.</strong> The Gaussian plume equation gives the level at the ground, including smoke reflected off the ground and off the top of the mixed layer.</li>
    <li><strong>Ground and buildings.</strong> SRTM height raises hills towards the plume. Tall buildings from OpenStreetMap are flagged, but their effect is not added to the numbers.</li>
    <li><strong>Limits.</strong> Results are compared with the National Ambient Air Quality Standards (CPCB, 2009).</li>
  </ol>
  <h3>Good to know</h3>
  <ul>
    <li>This is a screening tool. It does not replace an AERMOD study for environmental clearance.</li>
    <li>It is least certain in calm air (below 1 m/s), right at the coast where sea breezes turn, and within 100 m of the chimney.</li>
    <li>Near hills it usually reads too high, because it assumes smoke hits raised ground instead of flowing around it.</li>
    <li>The model passes hand-calculated Gaussian plume cases. It has not yet been compared with AERMOD or with CPCB station readings.</li>
    <li>The moving smoke is sped up 150 times. When you are zoomed out, heights are stretched so you can see them.</li>
  </ul>
  <p class="pc-note">Made by Team Esriel (Azar &amp; Selvin) · <a class="pc-link" href="https://esriel.com" target="_blank" rel="noopener">esriel.com</a></p>`;
