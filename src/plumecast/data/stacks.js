import { POLLUTANT_ORDER } from '../model/standards.js';
import { EXAMPLE_STACKS } from './examples.js';

// The user's own chimneys live in this browser only (localStorage).
const KEY = 'plumecast:stacks:v1';

export const STACK_FIELDS = {
  height: { label: 'Chimney height', unit: 'm', min: 5, max: 300, step: 1, hint: 'From the ground to the top' },
  diameter: { label: 'Inside width at the top', unit: 'm', min: 0.1, max: 12, step: 0.1, hint: 'Inner diameter of the opening' },
  gasTempC: { label: 'Smoke temperature', unit: '°C', min: 25, max: 900, step: 1, hint: 'Where the smoke leaves the chimney' },
  exitVelocity: { label: 'Smoke speed', unit: 'm/s', min: 0.5, max: 60, step: 0.1, hint: 'How fast smoke leaves the top' },
};

/** Field name -> message for every problem; an empty object means valid. */
export function validateStack(stack) {
  const errors = {};
  if (!String(stack.name || '').trim()) errors.name = 'Give the chimney a name';
  if (!Number.isFinite(stack.lon) || !Number.isFinite(stack.lat)) errors.location = 'Mark the chimney on the map';
  for (const [key, field] of Object.entries(STACK_FIELDS)) {
    const value = stack[key];
    if (!Number.isFinite(value)) errors[key] = `Enter a number in ${field.unit}`;
    else if (value < field.min || value > field.max)
      errors[key] = `Enter a value from ${field.min} to ${field.max} ${field.unit}`;
  }
  const rates = POLLUTANT_ORDER.map((id) => stack.emissions?.[id]).filter((v) => v != null);
  if (!rates.some((rate) => rate > 0)) errors.emissions = 'Enter how much of at least one pollutant is released';
  else if (rates.some((rate) => !Number.isFinite(rate) || rate < 0 || rate > 100_000))
    errors.emissions = 'Emission rates must be from 0 to 100,000 kg per hour';
  const outside = (value, max) => value != null && !(Number.isFinite(value) && value >= 0 && value <= max);
  if (POLLUTANT_ORDER.some((id) => outside(stack.background?.[id], 50_000)))
    errors.background = 'Existing pollution cannot be below 0';
  if (outside(stack.nearbyBuilding, 200)) errors.nearbyBuilding = 'Enter a height from 0 to 200 m';
  return errors;
}

export function createStackStore(storage = globalThis.localStorage) {
  let own = [];
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || '[]');
    if (Array.isArray(saved)) own = saved.filter((stack) => !Object.keys(validateStack(stack)).length);
  } catch {
    /* Unreadable storage: start with the examples only. */
  }
  const save = () => {
    try {
      storage?.setItem(KEY, JSON.stringify(own));
      return true;
    } catch {
      return false;
    }
  };
  return {
    all: () => [...own, ...EXAMPLE_STACKS],
    own: () => [...own],
    get: (id) => own.find((s) => s.id === id) || EXAMPLE_STACKS.find((s) => s.id === id) || null,
    /** Insert or replace a chimney of the user's own. Returns {stack, saved}. */
    put(stack) {
      const id = stack.id && !stack.example ? stack.id : `own-${Date.now().toString(36)}`;
      const next = { ...stack, id, example: false };
      const index = own.findIndex((s) => s.id === id);
      if (index >= 0) own[index] = next;
      else own.unshift(next);
      return { stack: next, saved: save() };
    },
    remove(id) {
      own = own.filter((s) => s.id !== id);
      save();
    },
  };
}
