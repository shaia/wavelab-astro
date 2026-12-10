/**
 * Waves on a one-dimensional string and dispersive 1-D media:
 * - Travelling waves, energy and impedance (Modules 08, 10 and 11): leapfrog FDTD solver, d'Alembert exact solution, energy densities,
 *   energy flux, local conservation diagnostics, mean sinusoidal power, impedance, and junctions.
 * - Standing waves, packets and dispersion (Modules 09, 13 and 14): cavity standing modes, modal decomposition/synthesis, wave packets,
 *   dispersion-relation families, FFT spectral propagator, and envelope/spreading trackers.
 *
 * Sign convention: psi(x, t) = Re[A exp(i(k x - omega t))], so positive-k components travel toward +x.
 */

import { fftRadix2 } from './fourier';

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

/* ====================================== Modules 09, 13, 14: Standing waves, packets & dispersion */

export type CavityBoundary = 'fixed-fixed' | 'fixed-free' | 'free-free';
export type DispersionFn = (k: number) => number;

/**
 * Allowed wavenumbers k_m on [0, L] for each boundary family:
 * - fixed-fixed: k_n = n pi / L           (n = 1 .. nModes)
 * - fixed-free:  k_n = (n - 1/2) pi / L   (n = 1 .. nModes)
 * - free-free:   k_m = m pi / L           (m = 0 .. nModes - 1, including rigid-translation m = 0)
 */
export function modeWavenumbers(nModes: number, length: number, boundary: CavityBoundary): Float64Array {
  if (!Number.isInteger(nModes) || nModes < 1) throw new Error('nModes must be >= 1');
  if (!(length > 0)) throw new Error('length must be positive');
  const k = new Float64Array(nModes);
  const base = Math.PI / length;
  for (let i = 0; i < nModes; i++) {
    if (boundary === 'fixed-fixed') k[i] = (i + 1) * base;
    else if (boundary === 'fixed-free') k[i] = (i + 0.5) * base;
    else k[i] = i * base;
  }
  return k;
}

/**
 * L^2-orthonormal eigenfunction phi_n(x) on [0, L] (integral_0^L phi_n phi_m dx = delta_nm):
 * - fixed-fixed: mode n >= 1 -> sqrt(2/L) sin(n pi x / L)
 * - fixed-free:  mode n >= 1 -> sqrt(2/L) sin((n - 1/2) pi x / L)
 * - free-free:   mode n = 0  -> sqrt(1/L), mode n >= 1 -> sqrt(2/L) cos(n pi x / L)
 */
export function modeShape(
  x: readonly number[] | Float64Array,
  mode: number,
  length: number,
  boundary: CavityBoundary,
): Float64Array {
  if (!(length > 0)) throw new Error('length must be positive');
  if (!Number.isInteger(mode)) throw new Error('mode must be an integer');
  if (boundary !== 'free-free' && mode < 1) throw new Error('mode must be >= 1 for fixed-fixed / fixed-free');
  if (boundary === 'free-free' && mode < 0) throw new Error('mode must be >= 0 for free-free');

  const out = new Float64Array(x.length);
  if (boundary === 'free-free' && mode === 0) {
    out.fill(Math.sqrt(1 / length));
    return out;
  }
  const norm = Math.sqrt(2 / length);
  const k =
    boundary === 'fixed-fixed'
      ? (mode * Math.PI) / length
      : boundary === 'fixed-free'
        ? ((mode - 0.5) * Math.PI) / length
        : (mode * Math.PI) / length;
  const useCos = boundary === 'free-free';
  for (let i = 0; i < x.length; i++) {
    out[i] = norm * (useCos ? Math.cos(k * x[i]) : Math.sin(k * x[i]));
  }
  return out;
}

/** Triangular plucked-string profile of height h at x_p in (0, L), zero at x = 0 and x = L. */
export function pluckShape(
  x: readonly number[] | Float64Array,
  length: number,
  pluckPoint: number,
  height: number,
): Float64Array {
  if (!(length > 0)) throw new Error('length must be positive');
  if (!(pluckPoint > 0 && pluckPoint < length)) throw new Error('pluckPoint must lie strictly inside (0, length)');
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    if (xi <= 0 || xi >= length) out[i] = 0;
    else if (xi <= pluckPoint) out[i] = (height * xi) / pluckPoint;
    else out[i] = (height * (length - xi)) / (length - pluckPoint);
  }
  return out;
}

/** Exact sine-basis coefficient c_n (so psi0 = sum c_n sin(n pi x / L)) for a triangular pluck. */
export function pluckSineCoeff(n: number, length: number, pluckPoint: number, height: number): number {
  if (!Number.isInteger(n) || n < 1) throw new Error('n must be >= 1');
  if (!(pluckPoint > 0 && pluckPoint < length)) throw new Error('pluckPoint must lie strictly inside (0, length)');
  const denom = n * n * Math.PI * Math.PI * pluckPoint * (length - pluckPoint);
  return ((2 * height * length * length) / denom) * Math.sin((n * Math.PI * pluckPoint) / length);
}

/** Project initial profile psi0(x) onto the first nModes orthonormal eigenfunctions by trapezoid rule. */
export function modalDecompose(
  psi0: readonly number[] | Float64Array,
  x: readonly number[] | Float64Array,
  length: number,
  nModes: number,
  boundary: CavityBoundary,
): Float64Array {
  const nPts = x.length;
  if (nPts < 2 || psi0.length !== nPts) throw new Error('psi0 and x must match with length >= 2');
  const coeffs = new Float64Array(nModes);
  for (let i = 0; i < nModes; i++) {
    const mode = boundary === 'free-free' ? i : i + 1;
    const phi = modeShape(x, mode, length, boundary);
    let integral = 0;
    for (let j = 0; j < nPts - 1; j++) {
      const dx = x[j + 1] - x[j];
      integral += 0.5 * dx * (psi0[j] * phi[j] + psi0[j + 1] * phi[j + 1]);
    }
    coeffs[i] = integral;
  }
  return coeffs;
}

/**
 * Reconstruct psi(x, t) = sum_n [a_n cos(omega_n t) + (b_n / omega_n) sin(omega_n t)] phi_n(x)
 * (with b_0 * t for the free-free zero mode), where omega_n = v k_n.
 */
export function modalSynthesize(
  coeffs: readonly number[] | Float64Array,
  x: readonly number[] | Float64Array,
  t: number,
  length: number,
  v: number,
  boundary: CavityBoundary,
  velCoeffs?: readonly number[] | Float64Array,
): Float64Array {
  if (!(v > 0)) throw new Error('v must be positive');
  const nModes = coeffs.length;
  const k = modeWavenumbers(nModes, length, boundary);
  const out = new Float64Array(x.length);
  for (let i = 0; i < nModes; i++) {
    const mode = boundary === 'free-free' ? i : i + 1;
    const phi = modeShape(x, mode, length, boundary);
    const omega = v * k[i];
    const bn = velCoeffs ? velCoeffs[i] : 0;
    const amp =
      omega === 0 ? coeffs[i] + bn * t : coeffs[i] * Math.cos(omega * t) + (bn / omega) * Math.sin(omega * t);
    for (let j = 0; j < x.length; j++) out[j] += amp * phi[j];
  }
  return out;
}

/** Time-independent energy E_n = (1/2) mu (omega_n^2 a_n^2 + b_n^2) in each orthonormal mode [J]. */
export function modalEnergies(
  coeffs: readonly number[] | Float64Array,
  k: readonly number[] | Float64Array,
  v: number,
  mu: number,
  velCoeffs?: readonly number[] | Float64Array,
): Float64Array {
  if (coeffs.length !== k.length) throw new Error('coeffs and k must match in length');
  if (!(v > 0) || !(mu > 0)) throw new Error('v and mu must be positive');
  const out = new Float64Array(coeffs.length);
  for (let i = 0; i < coeffs.length; i++) {
    const omega = v * k[i];
    const bn = velCoeffs ? velCoeffs[i] : 0;
    out[i] = 0.5 * mu * (omega * omega * coeffs[i] * coeffs[i] + bn * bn);
  }
  return out;
}

/* ------------------------------------------- Dispersion families & wave packets */

/** Nondispersive linear medium: omega(k) = v |k|. */
export function omegaNondispersive(k: number, v: number): number {
  if (!(v > 0)) throw new Error('v must be positive');
  return v * Math.abs(k);
}

/** 1-D monatomic lattice dispersion: omega(k) = omega_max |sin(k a / 2)|. */
export function omegaLattice(k: number, omegaMax: number, a: number): number {
  if (!(omegaMax > 0) || !(a > 0)) throw new Error('omegaMax and a must be positive');
  return omegaMax * Math.abs(Math.sin(0.5 * k * a));
}

/** Deep-water gravity-wave dispersion: omega(k) = sqrt(g |k|) (exact v_g = v_p / 2). */
export function omegaDeepWater(k: number, g = 9.81): number {
  if (!(g > 0)) throw new Error('g must be positive');
  return Math.sqrt(g * Math.abs(k));
}

/** Plasma / hollow-waveguide / Klein-Gordon dispersion: omega(k) = sqrt(omega_c^2 + c^2 k^2) (v_p v_g = c^2). */
export function omegaPlasma(k: number, omegaC: number, c = 1): number {
  if (omegaC < 0 || !(c > 0)) throw new Error('omegaC must be >= 0 and c must be positive');
  return Math.sqrt(omegaC * omegaC + c * c * k * k);
}

/**
 * Lossless Lorentz-oscillator lower polariton branch (transparent normal-dispersion band omega < omega0),
 * solving c^2 k^2 = omega^2 (1 + omega_p^2 / (omega0^2 - omega^2)) exactly for omega(k).
 */
export function omegaMaterialSketch(k: number, omega0: number, omegaP: number, c = 1): number {
  if (!(omega0 > 0) || !(omegaP >= 0) || !(c > 0)) throw new Error('omega0, c > 0 and omegaP >= 0 required');
  const ck2 = c * c * k * k;
  const w02 = omega0 * omega0;
  const sum = w02 + omegaP * omegaP + ck2;
  const disc = Math.max(0, sum * sum - 4 * w02 * ck2);
  const w2 = 0.5 * (sum - Math.sqrt(disc));
  return Math.sqrt(Math.max(0, w2));
}

/** Phase velocity v_p(k) = omega(k) / k for k != 0. */
export function phaseVelocity(omegaOfK: DispersionFn, k: number): number {
  if (k === 0) throw new Error('phase velocity is undefined at k = 0');
  return omegaOfK(k) / k;
}

/** Group velocity v_g(k) = d omega / dk by centred O(dk^2) finite difference. */
export function groupVelocity(omegaOfK: DispersionFn, k: number, dk = 1e-4): number {
  if (!(dk > 0)) throw new Error('dk must be positive');
  return (omegaOfK(k + dk) - omegaOfK(k - dk)) / (2 * dk);
}

/** Group-velocity dispersion omega''(k) = d^2 omega / dk^2 by centred O(dk^2) second difference. */
export function groupVelocityDispersion(omegaOfK: DispersionFn, k: number, dk = 1e-3): number {
  if (!(dk > 0)) throw new Error('dk must be positive');
  return (omegaOfK(k + dk) - 2 * omegaOfK(k) + omegaOfK(k - dk)) / (dk * dk);
}

/**
 * Characteristic Gaussian spreading time tau = 2 sigma0^2 / |omega''(k0)|, where sigma0 is the
 * initial RMS intensity width of |psi|^2 so sigma(t) = sigma0 sqrt(1 + (t / tau)^2).
 */
export function spreadingTime(sigma0: number, omegaOfK: DispersionFn, k0: number, dk = 1e-3): number {
  if (!(sigma0 > 0)) throw new Error('sigma0 must be positive');
  const w2 = Math.abs(groupVelocityDispersion(omegaOfK, k0, dk));
  if (w2 === 0) return Infinity;
  return (2 * sigma0 * sigma0) / w2;
}

/**
 * Complex narrowband Gaussian wave packet:
 *   psi(x) = exp(-(x - x0)^2 / (4 sigma0^2)) * exp(i k0 (x - x0))
 * Normalized so |psi(x)|^2 = exp(-(x - x0)^2 / (2 sigma0^2)) has exact RMS intensity width sigma0.
 */
export function gaussianPacket(
  x: readonly number[] | Float64Array,
  k0: number,
  sigma0: number,
  x0 = 0,
): { re: Float64Array; im: Float64Array } {
  if (!(sigma0 > 0)) throw new Error('sigma0 must be positive');
  const n = x.length;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const inv4s2 = 1 / (4 * sigma0 * sigma0);
  for (let i = 0; i < n; i++) {
    const dx = x[i] - x0;
    const env = Math.exp(-dx * dx * inv4s2);
    const phi = k0 * dx;
    re[i] = env * Math.cos(phi);
    im[i] = env * Math.sin(phi);
  }
  return { re, im };
}

/**
 * Exact spectral propagator on a periodic power-of-2 grid of spacing dx:
 *   FFT(psi0) -> multiply each wavenumber k_m by exp(-i omega(k_m) t) -> IFFT.
 * Preserves L^2 norm and |A(k)| to machine precision; positive-k waves travel toward +x.
 */
export function propagateDispersive(
  psiRe: Float64Array,
  psiIm: Float64Array,
  dx: number,
  omegaOfK: DispersionFn,
  t: number,
): { re: Float64Array; im: Float64Array } {
  const n = psiRe.length;
  if (n === 0 || (n & (n - 1)) !== 0) throw new Error('grid length must be a power of 2');
  if (psiIm.length !== n) throw new Error('psiRe and psiIm must have the same length');
  if (!(dx > 0)) throw new Error('dx must be positive');

  const re = psiRe.slice();
  const im = psiIm.slice();
  fftRadix2(re, im, false);

  const dk = (2 * Math.PI) / (n * dx);
  const half = n >> 1;
  for (let m = 0; m < n; m++) {
    const k = (m <= half ? m : m - n) * dk;
    const phase = -omegaOfK(k) * t;
    const c = Math.cos(phase);
    const s = Math.sin(phase);
    const fr = re[m];
    const fi = im[m];
    re[m] = fr * c - fi * s;
    im[m] = fr * s + fi * c;
  }

  fftRadix2(re, im, true);
  return { re, im };
}

/** Envelope magnitude |psi(x)| = sqrt(re^2 + im^2). */
export function envelopeMagnitude(re: Float64Array, im: Float64Array): Float64Array {
  const out = new Float64Array(re.length);
  for (let i = 0; i < re.length; i++) out[i] = Math.hypot(re[i], im[i]);
  return out;
}

/** Intensity-weighted centroid <x> = sum(x |psi|^2) / sum(|psi|^2). */
export function envelopeCentroid(
  x: readonly number[] | Float64Array,
  re: Float64Array,
  im: Float64Array,
): number {
  let wSum = 0;
  let xSum = 0;
  for (let i = 0; i < x.length; i++) {
    const p = re[i] * re[i] + im[i] * im[i];
    wSum += p;
    xSum += x[i] * p;
  }
  return wSum > 0 ? xSum / wSum : 0;
}

/** Intensity-weighted RMS width sigma = sqrt(<(x - <x>)^2>) of |psi|^2. */
export function envelopeRmsWidth(
  x: readonly number[] | Float64Array,
  re: Float64Array,
  im: Float64Array,
): number {
  const xc = envelopeCentroid(x, re, im);
  let wSum = 0;
  let vSum = 0;
  for (let i = 0; i < x.length; i++) {
    const p = re[i] * re[i] + im[i] * im[i];
    const d = x[i] - xc;
    wSum += p;
    vSum += d * d * p;
  }
  return wSum > 0 ? Math.sqrt(vSum / wSum) : 0;
}

/** Propagate a packet over `times` and record its envelope centroid x_c(t) and RMS width sigma(t). */
export function trackEnvelope(
  psiRe: Float64Array,
  psiIm: Float64Array,
  x: readonly number[] | Float64Array,
  dx: number,
  omegaOfK: DispersionFn,
  times: readonly number[],
): { centroid: Float64Array; width: Float64Array } {
  const centroid = new Float64Array(times.length);
  const width = new Float64Array(times.length);
  for (let i = 0; i < times.length; i++) {
    const state = propagateDispersive(psiRe, psiIm, dx, omegaOfK, times[i]);
    centroid[i] = envelopeCentroid(x, state.re, state.im);
    width[i] = envelopeRmsWidth(x, state.re, state.im);
  }
  return { centroid, width };
}
