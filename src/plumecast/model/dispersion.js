// Gaussian spreading. Briggs (1973) curves give the plume's half-width (sigma y)
// and half-thickness (sigma z) in metres at a distance x downwind. They are
// fitted for roughly 100 m to 10 km, which is also the distance PlumeCast maps.

const RURAL = {
  A: [(x) => 0.22 * x * (1 + 0.0001 * x) ** -0.5, (x) => 0.2 * x],
  B: [(x) => 0.16 * x * (1 + 0.0001 * x) ** -0.5, (x) => 0.12 * x],
  C: [(x) => 0.11 * x * (1 + 0.0001 * x) ** -0.5, (x) => 0.08 * x * (1 + 0.0002 * x) ** -0.5],
  D: [(x) => 0.08 * x * (1 + 0.0001 * x) ** -0.5, (x) => 0.06 * x * (1 + 0.0015 * x) ** -0.5],
  E: [(x) => 0.06 * x * (1 + 0.0001 * x) ** -0.5, (x) => (0.03 * x) / (1 + 0.0003 * x)],
  F: [(x) => 0.04 * x * (1 + 0.0001 * x) ** -0.5, (x) => (0.016 * x) / (1 + 0.0003 * x)],
};

const urbanUnstable = [(x) => 0.32 * x * (1 + 0.0004 * x) ** -0.5, (x) => 0.24 * x * (1 + 0.001 * x) ** 0.5];
const urbanStable = [(x) => 0.11 * x * (1 + 0.0004 * x) ** -0.5, (x) => 0.08 * x * (1 + 0.0015 * x) ** -0.5];
const URBAN = {
  A: urbanUnstable,
  B: urbanUnstable,
  C: [(x) => 0.22 * x * (1 + 0.0004 * x) ** -0.5, (x) => 0.2 * x],
  D: [(x) => 0.16 * x * (1 + 0.0004 * x) ** -0.5, (x) => 0.14 * x * (1 + 0.0003 * x) ** -0.5],
  E: urbanStable,
  F: urbanStable,
};

const CURVES = { rural: RURAL, urban: URBAN };

/** [sigmaY(x), sigmaZ(x)] functions for a stability class. */
export function dispersionCurves(cls, surface = 'rural') {
  return CURVES[surface][cls];
}

/**
 * Vertical spreading term, including smoke reflected up from the ground and,
 * when a mixing lid is given, back down from it.
 */
export function verticalTerm(z, H, sigmaZ, lid = Infinity) {
  const k = -0.5 / (sigmaZ * sigmaZ);
  // Once the plume fills the layer, repeated reflections equal a uniform mix.
  if (lid < Infinity && sigmaZ > 1.6 * lid) return (Math.sqrt(2 * Math.PI) * sigmaZ) / lid;
  let sum = Math.exp(k * (z - H) ** 2) + Math.exp(k * (z + H) ** 2);
  if (lid < Infinity) {
    for (let j = 1; j <= 4; j += 1) {
      const image = 2 * j * lid;
      sum +=
        Math.exp(k * (z - H - image) ** 2) +
        Math.exp(k * (z + H - image) ** 2) +
        Math.exp(k * (z - H + image) ** 2) +
        Math.exp(k * (z + H + image) ** 2);
    }
  }
  return sum;
}

/**
 * The Gaussian plume equation.
 * @returns {number} concentration in the unit of `q` per cubic metre
 */
export function gaussianPlume({ q, u, sigmaY, sigmaZ, y = 0, z = 0, H, lid = Infinity }) {
  return (
    (q / (2 * Math.PI * u * sigmaY * sigmaZ)) *
    Math.exp((-0.5 * y * y) / (sigmaY * sigmaY)) *
    verticalTerm(z, H, sigmaZ, lid)
  );
}
