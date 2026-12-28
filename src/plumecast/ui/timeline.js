import { clockLabel, dayLabel, formatLevel, formatShare, hourLabel, icon, RATINGS } from './format.js';

// 48 hourly columns: taller means a riskier hour, and colour says whether it is
// good, fair or one to avoid. A real range input sits on top, so dragging, arrow
// keys and screen readers all work.

export function createTimeline(host, { onSelect, onPlay }) {
  host.innerHTML = `
    <div class="pc-time-head">
      <button type="button" class="pc-play" data-play aria-pressed="false">${icon('play', 16)}<span>Play</span></button>
      <div class="pc-time-now" aria-live="off"></div>
      <div class="pc-time-key" aria-label="Colour key"><small>Taller is worse</small>
        ${Object.entries(RATINGS).map(([level, r]) => `<span class="pc-badge" data-level="${level}">${icon(r.icon, 12)}${r.label}</span>`).join('')}
      </div>
    </div>
    <div class="pc-time-track">
      <div class="pc-time-bars" aria-hidden="true"></div>
      <input type="range" min="0" value="0" step="1" aria-label="Forecast hour" />
    </div>
    <div class="pc-time-axis" aria-hidden="true"></div>`;
  const bars = host.querySelector('.pc-time-bars');
  const axis = host.querySelector('.pc-time-axis');
  const range = host.querySelector('input');
  const now = host.querySelector('.pc-time-now');
  const play = host.querySelector('[data-play]');
  let hours = [];

  range.addEventListener('input', () => onSelect(Number(range.value)));
  play.addEventListener('click', () => onPlay());

  function select(index) {
    const hour = hours[index];
    if (!hour) return;
    range.value = index;
    range.setAttribute(
      'aria-valuetext',
      `${hourLabel(hour.time)}, ${RATINGS[hour.rating.level].label}, highest ${formatLevel(hour.level)} micrograms per cubic metre`,
    );
    bars.querySelector('[data-on]')?.removeAttribute('data-on');
    bars.children[index]?.setAttribute('data-on', '');
    now.innerHTML = `<strong>${hourLabel(hour.time)}</strong><span>Highest at ground ${formatLevel(hour.level)} µg/m³ (${formatShare(hour.share)} of limit)</span>`;
  }

  return {
    select,
    setPlaying(playing) {
      play.setAttribute('aria-pressed', String(playing));
      play.innerHTML = `${icon(playing ? 'pause' : 'play', 16)}<span>${playing ? 'Pause' : 'Play'}</span>`;
    },
    setHours(next, index) {
      hours = next;
      range.max = Math.max(0, hours.length - 1);
      // Each rating has its own height band, so taller is always worse. Within a
      // band the height follows the risk score.
      const floor = { good: 12, fair: 42, avoid: 74 };
      const barHeight = ({ rating }) => floor[rating.level] + 26 * Math.min(1, rating.score / 1.8);
      bars.style.setProperty('--count', hours.length);
      axis.style.setProperty('--count', hours.length);
      bars.innerHTML = hours
        .map((h) => `<i data-level="${h.rating.level}"${h.isDay ? '' : ' data-night'}><b style="height:${barHeight(h).toFixed(1)}%"></b></i>`)
        .join('');
      axis.innerHTML = hours
        .map((h, i) => {
          const hour = Number(h.time.slice(11, 13));
          // The first label would collide with a midnight label right after it.
          const startsDay = hour === 0 || (i === 0 && hour < 21);
          if (startsDay) return `<span style="--at:${i}" class="day">${dayLabel(h.time)}</span>`;
          // "6 am" is dropped on phones, where it would run into the day name.
          return hour % 6 === 0 && i > 3 ? `<span style="--at:${i}"${hour === 6 ? ' class="early"' : ''}>${clockLabel(h.time)}</span>` : '';
        })
        .join('');
      select(index);
    },
  };
}
