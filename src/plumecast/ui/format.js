import { currentIstHour } from '../data/weather.js';

// Turns model numbers and forecast times into everyday words.

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function formatLevel(value) {
  if (!Number.isFinite(value)) return '–';
  if (value > 0 && value < 0.1) return 'under 0.1';
  return value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString('en-IN');
}

export function formatDistance(metres) {
  if (metres < 1000) return `${Math.round(metres / 50) * 50} m`;
  return `${(metres / 1000).toFixed(metres < 9950 ? 1 : 0)} km`;
}

export const formatShare = (share) => (share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);

/** "2026-12-29T06:00" -> "6 am" */
export function clockLabel(time) {
  const hour = Number(time.slice(11, 13));
  return `${hour % 12 || 12} ${hour < 12 ? 'am' : 'pm'}`;
}

const dayNumber = (time) => Date.parse(`${time.slice(0, 10)}T00:00Z`) / 86_400_000;

export function dayLabel(time, now = currentIstHour()) {
  const difference = dayNumber(time) - dayNumber(now);
  if (difference === 0) return 'Today';
  if (difference === 1) return 'Tomorrow';
  if (difference === -1) return 'Yesterday';
  return new Date(`${time.slice(0, 10)}T00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' });
}

export const hourLabel = (time, now) => `${dayLabel(time, now)}, ${clockLabel(time)}`;

/** A run of whole hours; the end shown is when the last hour finishes. */
export function windowLabel(start, end, now) {
  const finish = new Date(Date.parse(`${end}:00Z`) + 3_600_000).toISOString().slice(0, 16);
  const sameDay = finish.slice(0, 10) === start.slice(0, 10) || finish.slice(11, 13) === '00';
  return `${dayLabel(start, now)}, ${clockLabel(start)} to ${sameDay ? '' : `${dayLabel(finish, now).toLowerCase()} `}${
    finish.slice(11, 13) === '00' ? 'midnight' : clockLabel(finish)
  }`;
}

export const RATINGS = {
  good: { label: 'Good', icon: 'check' },
  fair: { label: 'Fair', icon: 'minus' },
  avoid: { label: 'Avoid', icon: 'alert' },
};

const PATHS = {
  check: '<path d="M4 10.5l4 4 8-9"/>',
  minus: '<path d="M4 10h12"/>',
  alert: '<path d="M10 4v7.5"/><path d="M10 15.4v.1"/>',
  plume: '<path d="M4 17V9l3-1v9M4 17h5"/><path d="M8 5c1.5-2 3.500-2 5-.8S16.500 5 18 3.500"/><path d="M11 9c1.500-1.300 3-1.300 4.200-.4S17 9.300 18 8.500"/>',
  clock: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4.300l2.800 1.700"/>',
  bell: '<path d="M5 14V9a5 5 0 0110 0v5l1.500 1.500h-13z"/><path d="M8.500 17.500h3"/>',
  height: '<path d="M7 17V5l3-1.500V17M5 17h7"/><path d="M15.500 4v13M13.800 5.800L15.500 4l1.700 1.800M13.800 15.200l1.700 1.800 1.700-1.800"/>',
  target: '<circle cx="10" cy="10" r="6.500"/><circle cx="10" cy="10" r="2"/><path d="M10 1.500v3M10 15.500v3M1.500 10h3M15.500 10h3"/>',
  school: '<path d="M2 8l8-4 8 4-8 4z"/><path d="M5.500 10v4c2.500 2 6.500 2 9 0v-4"/>',
  hospital: '<path d="M10 4v12M4 10h12"/>',
  homes: '<path d="M3 10l7-6 7 6"/><path d="M5 9v7h10V9"/>',
  pin: '<path d="M10 18s6-5.500 6-10a6 6 0 10-12 0c0 4.500 6 10 6 10z"/><circle cx="10" cy="8" r="2"/>',
  search: '<circle cx="9" cy="9" r="5.500"/><path d="M13.200 13.200L17 17"/>',
  plus: '<path d="M10 4v12M4 10h12"/>',
  play: '<path d="M6 4l10 6-10 6z" fill="currentColor"/>',
  pause: '<path d="M7 4v12M13 4v12" stroke-width="3"/>',
  close: '<path d="M5 5l10 10M15 5L5 15"/>',
  back: '<path d="M12 4l-6 6 6 6"/>',
  tilt: '<path d="M3 13l7-3.500 7 3.500-7 3.500z"/><path d="M10 9.500V3M7.800 5L10 3l2.200 2"/>',
  arrow: '<path d="M10 17V3M5 8l5-5 5 5"/>',
  edit: '<path d="M4 16l1-4 8-8 3 3-8 8z"/>',
  state: '<path d="M8 2l5 2-1 4 2 3-3 7-3-2-1-6-2-2z"/>',
};

export const icon = (name, size = 18) =>
  `<svg class="pc-icon" width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;

export const ratingBadge = (level) =>
  `<span class="pc-badge" data-level="${level}">${icon(RATINGS[level].icon, 12)}${RATINGS[level].label}</span>`;
