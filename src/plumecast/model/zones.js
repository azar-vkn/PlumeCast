// Coloured ground zones: how much smoke reaches people, as a share of the limit.

export const ZONES = [
  { from: 1, label: 'Over limit', detail: 'Above the limit level', color: '#8f1d14', alpha: 0.78 },
  { from: 0.5, label: 'High', detail: '50% to 100% of the limit', color: '#c9480f', alpha: 0.7 },
  { from: 0.25, label: 'Medium', detail: '25% to 50% of the limit', color: '#ee7426', alpha: 0.62 },
  { from: 0.05, label: 'Low', detail: '5% to 25% of the limit', color: '#f7a35c', alpha: 0.52 },
];

export function zoneFor(share) {
  return ZONES.find((zone) => share >= zone.from) || null;
}
