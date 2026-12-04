/**
 * Waves on a one-dimensional string: leapfrog FDTD solver, d'Alembert exact solution,
 * energy densities, energy flux, local conservation diagnostics, mean sinusoidal power,
 * impedance, and lossless junction reflection/transmission coefficients.
 * Ported from wavelab/src/wavelab/waves.py (serves Modules 08, 09, and 10).
 */

export const COURANT_TOLERANCE = 1e-12;

export type StringBoundary = 'fixed' | 'free';

export interface StringEvolution {
  times: number[];
  x: Float64Array;
  y: Float64Array[];
  dydt: Float64Array[];
}

export interface SimulateStringOptions {
  y0: readonly number[] | Float64Array;
  v0: readonly number[] | Float64Array;
  dx: number;
  dt: number;
  tension: number;
  mu: number | readonly number[] | Float64Array;
  nSteps: number;
  boundary?: [StringBoundary, StringBoundary];
  allowUnstable?: boolean;
  saveEvery?: number;
}

/** Transverse wave speed v = sqrt(T / mu) [m/s]. */
export function waveSpeed(tension: number, mu: number): number {
  if (!(tension > 0)) throw new Error('tension must be positive');
  if (!(mu > 0)) throw new Error('mu must be positive');
  return Math.sqrt(tension / mu);
}

/** Mechanical wave impedance Z = sqrt(T * mu) = mu * v = T / v [kg/s]. */
export function impedance(tension: number, mu: number): number {
  if (!(tension > 0)) throw new Error('tension must be positive');
  if (!(mu > 0)) throw new Error('mu must be positive');
  return Math.sqrt(tension * mu);
}

/** Maximum stable leapfrog time step dt_max = dx / v_max [s] (Courant number S = 1). */
export function cflMaxDt(dx: number, vMax: number): number {
  if (!(dx > 0)) throw new Error('dx must be positive');
  if (!(vMax > 0)) throw new Error('vMax must be positive');
  return dx / vMax;
}

/** Von Neumann per-step amplification |g| of the shortest grid mode k dx = pi. */
export function vonNeumannGrowth(courant: number): number {
  if (!(courant > 0)) throw new Error('courant must be positive');
  if (courant <= 1) return 1;
  const b = 2 * courant * courant - 1;
  return b + Math.sqrt(b * b - 1);
}

/**
 * Integrate mu y_tt = T y_xx by symplectic kick-drift-kick velocity Verlet (equivalent to
 * leapfrog FDTD with exact velocity snapshots at every saved step).
 */
export function simulateString(opts: SimulateStringOptions): StringEvolution {
  const {
    y0,
    v0,
    dx,
    dt,
    tension,
    mu,
    nSteps,
    boundary = ['fixed', 'fixed'],
    allowUnstable = false,
    saveEvery = 1,
  } = opts;

  const n = y0.length;
  if (n < 3) throw new Error('y0 must have at least 3 grid points');
  if (v0.length !== n) throw new Error('v0 must have the same length as y0');
  if (!(dx > 0)) throw new Error('dx must be positive');
  if (!(dt > 0)) throw new Error('dt must be positive');
  if (!(tension > 0)) throw new Error('tension must be positive');
  if (!Number.isInteger(nSteps) || nSteps < 1) throw new Error('nSteps must be >= 1');
  if (!Number.isInteger(saveEvery) || saveEvery < 1) throw new Error('saveEvery must be >= 1');

  const density = new Float64Array(n);
  if (typeof mu === 'number') {
    if (!(mu > 0)) throw new Error('mu must be positive');
    density.fill(mu);
  } else {
    if (mu.length !== n) throw new Error('mu array must match grid length');
    for (let i = 0; i < n; i++) {
      if (!(mu[i] > 0)) throw new Error('mu must be positive everywhere');
      density[i] = mu[i];
    }
  }

  let vMax = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.sqrt(tension / density[i]);
    if (v > vMax) vMax = v;
  }
  const courant = (vMax * dt) / dx;
  if (courant > 1 + COURANT_TOLERANCE && !allowUnstable) {
    throw new Error(`Courant number ${courant.toFixed(4)} exceeds 1: scheme is unstable`);
  }

  const coeff = new Float64Array(n);
  const invDx2 = 1 / (dx * dx);
  for (let i = 0; i < n; i++) coeff[i] = (tension * invDx2) / density[i];

  const y = Float64Array.from(y0);
  const vel = Float64Array.from(v0);
  const leftFixed = boundary[0] === 'fixed';
  const rightFixed = boundary[1] === 'fixed';
  if (leftFixed) {
    y[0] = 0;
    vel[0] = 0;
  }
  if (rightFixed) {
    y[n - 1] = 0;
    vel[n - 1] = 0;
  }

  const acc = new Float64Array(n);
  const computeAcc = () => {
    for (let i = 1; i < n - 1; i++) {
      acc[i] = coeff[i] * (y[i + 1] - 2 * y[i] + y[i - 1]);
    }
    acc[0] = leftFixed ? 0 : 2 * coeff[0] * (y[1] - y[0]);
    acc[n - 1] = rightFixed ? 0 : 2 * coeff[n - 1] * (y[n - 2] - y[n - 1]);
  };

  const saved = Math.floor(nSteps / saveEvery) + 1;
  const times = new Array<number>(saved);
  const savedY = new Array<Float64Array>(saved);
  const savedV = new Array<Float64Array>(saved);
  times[0] = 0;
  savedY[0] = y.slice();
  savedV[0] = vel.slice();

  computeAcc();
  const halfDt = 0.5 * dt;
  for (let step = 1; step <= nSteps; step++) {
    for (let i = 0; i < n; i++) vel[i] += halfDt * acc[i];
    for (let i = 0; i < n; i++) y[i] += dt * vel[i];
    computeAcc();
    for (let i = 0; i < n; i++) vel[i] += halfDt * acc[i];
    if (step % saveEvery === 0) {
      const idx = step / saveEvery;
      times[idx] = step * dt;
      savedY[idx] = y.slice();
      savedV[idx] = vel.slice();
    }
  }

  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = i * dx;
  return { times, x, y: savedY, dydt: savedV };
}

/**
 * Exact d'Alembert solution on an unbounded string at time t:
 *   y(x, t) = [y0(x - v t) + y0(x + v t)] / 2 + [W(x + v t) - W(x - v t)] / (2 v)
 * where W' = v0 is an antiderivative of the initial velocity profile.
 */
export function dalembertSolution(
  y0Func: (s: number) => number,
  v: number,
  x: readonly number[] | Float64Array,
  t: number,
  v0Integral?: (s: number) => number,
): Float64Array {
  if (!(v > 0)) throw new Error('v must be positive');
  const out = new Float64Array(x.length);
  const shift = v * t;
  const inv2v = 0.5 / v;
  for (let i = 0; i < x.length; i++) {
    const behind = x[i] - shift;
    const ahead = x[i] + shift;
    let val = 0.5 * (y0Func(behind) + y0Func(ahead));
    if (v0Integral) val += inv2v * (v0Integral(ahead) - v0Integral(behind));
    out[i] = val;
  }
  return out;
}

/** Centred spatial derivative dy/dx on a uniform grid (one-sided at boundaries, matching numpy.gradient). */
export function spatialGradient(y: readonly number[] | Float64Array, dx: number): Float64Array {
  const n = y.length;
  if (n < 2) throw new Error('need at least 2 points for gradient');
  if (!(dx > 0)) throw new Error('dx must be positive');
  const out = new Float64Array(n);
  out[0] = (y[1] - y[0]) / dx;
  out[n - 1] = (y[n - 1] - y[n - 2]) / dx;
  const inv2dx = 0.5 / dx;
  for (let i = 1; i < n - 1; i++) out[i] = (y[i + 1] - y[i - 1]) * inv2dx;
  return out;
}

/** Kinetic energy density u_K = (1/2) mu (dy/dt)^2 [J/m]. */
export function kineticDensity(dydt: number, mu: number): number {
  if (!(mu > 0)) throw new Error('mu must be positive');
  return 0.5 * mu * dydt * dydt;
}

/** Potential energy density u_P = (1/2) T (dy/dx)^2 [J/m]. */
export function potentialDensity(dydx: number, tension: number): number {
  if (!(tension > 0)) throw new Error('tension must be positive');
  return 0.5 * tension * dydx * dydx;
}

/** Instantaneous energy flux toward +x: P = -T (dy/dx)(dy/dt) [W]. */
export function energyFlux(dydx: number, dydt: number, tension: number): number {
  if (!(tension > 0)) throw new Error('tension must be positive');
  return -tension * dydx * dydt;
}

/**
 * Total mechanical energy of a discrete string [J], using trapezoid kinetic weights at grid points
 * and cell-centred potential energy so it matches the Hamiltonian conserved by `simulateString`.
 */
export function totalEnergy(
  y: readonly number[] | Float64Array,
  dydt: readonly number[] | Float64Array,
  dx: number,
  tension: number,
  mu: number | readonly number[] | Float64Array,
): number {
  const n = y.length;
  if (n < 2 || dydt.length !== n) throw new Error('y and dydt must match with length >= 2');
  if (!(dx > 0) || !(tension > 0)) throw new Error('dx and tension must be positive');

  let kinetic = 0;
  for (let i = 0; i < n; i++) {
    const w = i === 0 || i === n - 1 ? 0.5 * dx : dx;
    const rho = typeof mu === 'number' ? mu : mu[i];
    kinetic += 0.5 * rho * w * dydt[i] * dydt[i];
  }
  let potential = 0;
  const potScale = (0.5 * tension) / dx;
  for (let i = 0; i < n - 1; i++) {
    const dy = y[i + 1] - y[i];
    potential += potScale * dy * dy;
  }
  return kinetic + potential;
}

/** Cycle-averaged power carried by a sinusoidal travelling wave: (1/2) mu v omega^2 A^2 [W]. */
export function sinusoidalMeanPower(amplitude: number, omega: number, tension: number, mu: number): number {
  if (omega < 0) throw new Error('omega must be non-negative');
  const v = waveSpeed(tension, mu);
  return 0.5 * mu * v * omega * omega * amplitude * amplitude;
}

/** Displacement amplitude reflection and transmission coefficients at a massless lossless junction. */
export function junctionCoefficients(z1: number, z2: number): { r: number; t: number } {
  if (!(z1 > 0) || !(z2 > 0) || !Number.isFinite(z1) || !Number.isFinite(z2)) {
    throw new Error('impedances must be positive and finite');
  }
  return {
    r: (z1 - z2) / (z1 + z2),
    t: (2 * z1) / (z1 + z2),
  };
}

/** Reflected and transmitted power fractions R = r^2, T = (Z2/Z1) t^2 (satisfying R + T = 1). */
export function powerCoefficients(z1: number, z2: number): { R: number; T: number } {
  const { r, t } = junctionCoefficients(z1, z2);
  return {
    R: r * r,
    T: (z2 / z1) * t * t,
  };
}

/** Amplitude of the shortest Nyquist sawtooth grid mode (-1)^(i+1) sin(pi i / cells) on a snapshot. */
export function topGridModeAmplitude(y: readonly number[] | Float64Array): number {
  const cells = y.length - 1;
  let proj = 0;
  for (let i = 1; i < cells; i++) {
    const sign = (i + 1) % 2 === 0 ? 1 : -1;
    proj += y[i] * sign * Math.sin((Math.PI * i) / cells);
  }
  return Math.abs(proj) * (2 / cells);
}
