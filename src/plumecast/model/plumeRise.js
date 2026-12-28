import { isStable } from './stability.js';

// Briggs plume rise, as used by the EPA ISC3 and SCREEN3 models: how far hot,
// fast smoke climbs above the chimney top before it levels off.

export const GRAVITY = 9.80665;
const KELVIN = 273.15;
/** Potential-temperature gradient (K/m) assumed for the stable classes. */
const THETA_GRADIENT = { E: 0.02, F: 0.035 };

/** Buoyancy flux (m4/s3) and momentum flux (m4/s2) of the exhaust. */
export function stackFluxes({ diameter, exitVelocity, gasTempC }, ambientC) {
  const Ts = gasTempC + KELVIN;
  const Ta = ambientC + KELVIN;
  const d2 = diameter * diameter;
  return {
    Ts,
    Ta,
    buoyancy: Ts > Ta ? (GRAVITY * exitVelocity * d2 * (Ts - Ta)) / (4 * Ts) : 0,
    momentum: (exitVelocity * exitVelocity * d2 * Ta) / (4 * Ts),
  };
}

/**
 * @param {object} stack height, diameter (m), exitVelocity (m/s), gasTempC
 * @param {{us:number, ambientC:number, cls:string}} air wind at stack top
 * @returns {{releaseHeight:number, finalRise:number, finalDistance:number,
 *   effectiveHeight:number, kind:string, tipDownwash:boolean, riseAt:(x:number)=>number}}
 */
export function plumeRise(stack, { us, ambientC, cls }) {
  const { diameter: d, exitVelocity: vs, height } = stack;
  const { Ts, Ta, buoyancy: Fb, momentum: Fm } = stackFluxes(stack, ambientC);

  // Slow exhaust gets sucked into the low pressure behind the chimney.
  const tipDownwash = vs < 1.5 * us;
  const releaseHeight = tipDownwash ? Math.max(0, height + 2 * d * (vs / us - 1.5)) : height;

  const small = Fb < 55;
  const neutralBuoyant = small ? (21.425 * Fb ** 0.75) / us : (38.71 * Fb ** 0.6) / us;
  const neutralMomentum = (3 * d * vs) / us;
  const deltaT = Ts - Ta;
  let kind;
  let finalRise;
  let finalDistance;

  if (isStable(cls)) {
    const s = (GRAVITY * THETA_GRADIENT[cls]) / Ta;
    const crossover = 0.019582 * Ts * vs * Math.sqrt(s);
    if (deltaT >= crossover && Fb > 0) {
      kind = 'buoyant';
      finalRise = Math.min(2.6 * (Fb / (us * s)) ** (1 / 3), neutralBuoyant);
      finalDistance = (2.0715 * us) / Math.sqrt(s);
    } else {
      kind = 'momentum';
      finalRise = Math.min(1.5 * (Fm / (us * Math.sqrt(s))) ** (1 / 3), neutralMomentum);
      finalDistance = 0;
    }
  } else {
    const crossover = small
      ? (0.0297 * Ts * vs ** (1 / 3)) / d ** (2 / 3)
      : (0.00575 * Ts * vs ** (2 / 3)) / d ** (1 / 3);
    if (deltaT >= crossover && Fb > 0) {
      kind = 'buoyant';
      finalRise = neutralBuoyant;
      finalDistance = small ? 49 * Fb ** 0.625 : 119 * Fb ** 0.4;
    } else {
      kind = 'momentum';
      finalRise = neutralMomentum;
      finalDistance = 0;
    }
  }

  const climb = (1.6 * Math.cbrt(Fb)) / us;
  return {
    releaseHeight,
    finalRise,
    finalDistance,
    effectiveHeight: releaseHeight + finalRise,
    kind,
    tipDownwash,
    /** Rise at a downwind distance: smoke climbs gradually before levelling. */
    riseAt: (x) =>
      kind === 'buoyant' ? Math.min(finalRise, climb * Math.cbrt(x) ** 2) : finalRise,
  };
}
