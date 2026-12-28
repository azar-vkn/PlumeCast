import { findPeak, solvePlume } from './plume.js';

// "What if" study: change one thing at a time and see how the worst
// ground-level value, and the distance where it lands, respond.

const range = (from, to, count) => Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));

export const STUDIES = {
  height: {
    title: 'Chimney height',
    unit: 'm',
    values: range(10, 200, 39),
    current: (stack) => stack.height,
    apply: (stack, met, value) => [{ ...stack, height: value }, met],
  },
  exitVelocity: {
    title: 'Smoke exit speed',
    unit: 'm/s',
    values: range(2, 40, 39),
    current: (stack) => stack.exitVelocity,
    apply: (stack, met, value) => [{ ...stack, exitVelocity: value }, met],
  },
  windSpeed: {
    title: 'Wind speed',
    unit: 'm/s',
    values: range(1, 15, 43),
    current: (_, met) => Math.max(1, met.windSpeed10),
    apply: (stack, met, value) => [stack, { ...met, windSpeed10: value }],
  },
};

/** Peak level and distance for each value of one input; the rest stay fixed. */
export function sensitivityCurve(stack, met, pollutantId, studyId) {
  const study = STUDIES[studyId];
  const rate = stack.emissions[pollutantId] || 0;
  return study.values.map((value) => {
    const peak = findPeak(solvePlume(...study.apply(stack, met, value)));
    return { value, level: peak.unit * rate, distance: peak.distance };
  });
}

/** The same chimney and wind under each stability class. */
export function stabilityStudy(stack, met, pollutantId) {
  const rate = stack.emissions[pollutantId] || 0;
  return ['A', 'B', 'C', 'D', 'E', 'F'].map((cls) => {
    const peak = findPeak(solvePlume(stack, { ...met, cls }));
    return { cls, level: peak.unit * rate, distance: peak.distance };
  });
}
