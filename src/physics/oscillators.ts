/**
 * The harmonic oscillator: free, damped, driven, impulse & step response, and numerical integrators.
 * Ported from wavelab/src/wavelab/oscillators.py.
 *
 * Course phase convention:
 *   Driven steady state for F0 cos(omega t) under e^{-i omega t}:
 *     X(omega) = (F0 / m) / (omega0^2 - omega^2 - i gamma omega)
 *   where gamma = b / m, Q = omega0 / gamma = sqrt(m k) / b, and arg(X) is the phase lag
 *   (0 -> +pi/2 -> +pi as omega sweeps through omega0).
 */

import { cAbs, cAbs2, cArg, cDiv, complex, type Complex } from './phasors';
import { convolve } from './fourier';

export interface Trajectory {
  times: Float64Array;
  positions: Float64Array;
  velocities: Float64Array;
}

function validateOscillator(mass: number, stiffness: number): void {
  if (!(mass > 0)) throw new Error('mass must be positive');
  if (!(stiffness > 0)) throw new Error('stiffness must be positive');
}

/** Undamped natural angular frequency omega0 = sqrt(k / m) [rad/s]. */
export function naturalFrequency(mass: number, stiffness: number): number {
  validateOscillator(mass, stiffness);
  return Math.sqrt(stiffness / mass);
}

/** Convert initial conditions (x0, v0) to (A, phi) such that x(t) = A cos(omega0 t + phi). */
export function amplitudePhase(x0: number, v0: number, omega0: number): { amplitude: number; phase: number } {
  if (!(omega0 > 0)) throw new Error('omega0 must be positive');
  return { amplitude: Math.hypot(x0, v0 / omega0), phase: Math.atan2(-v0 / omega0, x0) };
}

/** Closed-form position of the undamped oscillator. */
export function shoPosition(t: number, mass: number, stiffness: number, x0: number, v0: number): number {
  const w0 = naturalFrequency(mass, stiffness);
  const { amplitude, phase } = amplitudePhase(x0, v0, w0);
  return amplitude * Math.cos(w0 * t + phase);
}

/** Closed-form velocity of the undamped oscillator. */
export function shoVelocity(t: number, mass: number, stiffness: number, x0: number, v0: number): number {
  const w0 = naturalFrequency(mass, stiffness);
  const { amplitude, phase } = amplitudePhase(x0, v0, w0);
  return -amplitude * w0 * Math.sin(w0 * t + phase);
}

/** Kinetic, potential and total energy [J]. */
export function energies(x: number, v: number, mass: number, stiffness: number): { kinetic: number; potential: number; total: number } {
  validateOscillator(mass, stiffness);
  const kinetic = 0.5 * mass * v * v;
  const potential = 0.5 * stiffness * x * x;
  return { kinetic, potential, total: kinetic + potential };
}

/** Velocity-Verlet integration of m x'' = -k x - b v + F(t). Symplectic when b = 0, F = 0. */
export function simulateVerlet(opts: {
  mass: number;
  stiffness: number;
  damping?: number;
  x0: number;
  v0: number;
  dt: number;
  steps: number;
  force?: (t: number) => number;
}): Trajectory {
  const { mass, stiffness, damping = 0, x0, v0, dt, steps, force } = opts;
  validateOscillator(mass, stiffness);
  if (damping < 0) throw new Error('damping must be non-negative');
  if (!(dt > 0)) throw new Error('dt must be positive');
  const n = steps + 1;
  const times = new Float64Array(n);
  const positions = new Float64Array(n);
  const velocities = new Float64Array(n);
  positions[0] = x0;
  velocities[0] = v0;
  const gamma = damping / mass;
  const w02 = stiffness / mass;
  const acc = (t: number, x: number, v: number) => -w02 * x - gamma * v + (force ? force(t) / mass : 0);

  let x = x0;
  let v = v0;
  let a = acc(0, x, v);
  for (let i = 0; i < steps; i++) {
    const tNext = (i + 1) * dt;
    const xNext = x + v * dt + 0.5 * a * dt * dt;
    // Half-step velocity for damping, then exact linear solve for v_{n+1}
    const vHalf = v + 0.5 * a * dt;
    const fNext = force ? force(tNext) / mass : 0;
    const vNext = (vHalf + 0.5 * dt * (-w02 * xNext + fNext)) / (1 + 0.5 * gamma * dt);
    const aNext = -w02 * xNext - gamma * vNext + fNext;
    x = xNext;
    v = vNext;
    a = aNext;
    times[i + 1] = tNext;
    positions[i + 1] = x;
    velocities[i + 1] = v;
  }
  return { times, positions, velocities };
}

/** Explicit (naive) Euler integration of undamped m x'' = -k x, for comparing energy drift. */
export function simulateEuler(opts: { mass: number; stiffness: number; x0: number; v0: number; dt: number; steps: number }): Trajectory {
  const { mass, stiffness, x0, v0, dt, steps } = opts;
  validateOscillator(mass, stiffness);
  const n = steps + 1;
  const times = new Float64Array(n);
  const positions = new Float64Array(n);
  const velocities = new Float64Array(n);
  positions[0] = x0;
  velocities[0] = v0;
  const w02 = stiffness / mass;
  let x = x0;
  let v = v0;
  for (let i = 0; i < steps; i++) {
    const xNext = x + v * dt;
    const vNext = v - w02 * x * dt;
    x = xNext;
    v = vNext;
    times[i + 1] = (i + 1) * dt;
    positions[i + 1] = x;
    velocities[i + 1] = v;
  }
  return { times, positions, velocities };
}

/**
 * Exact ratio T(theta0) / T_small for a simple pendulum released from angle theta0 [rad],
 * computed via the arithmetic-geometric mean (AGM) for the complete elliptic integral K(sin(theta0/2)):
 *   T(theta0) / T_small = (2 / pi) K(sin(theta0 / 2)) = 1 / AGM(1, cos(theta0 / 2)).
 */
export function pendulumPeriodRatio(theta0Rad: number): number {
  const th = Math.abs(theta0Rad);
  if (th >= Math.PI) return Infinity;
  let a = 1;
  let b = Math.cos(th / 2);
  for (let i = 0; i < 20; i++) {
    const aNext = 0.5 * (a + b);
    const bNext = Math.sqrt(a * b);
    if (Math.abs(aNext - bNext) < 1e-15) {
      a = aNext;
      break;
    }
    a = aNext;
    b = bNext;
  }
  return 1 / a;
}

/** Perturbative pendulum period ratio 1 + theta0^2 / 16 + 11 theta0^4 / 3072. */
export function pendulumPeriodApprox(theta0Rad: number): number {
  const t2 = theta0Rad * theta0Rad;
  return 1 + t2 / 16 + (11 * t2 * t2) / 3072;
}

/** Damping rate gamma = b / m [1/s]. */
export function dampingRate(mass: number, damping: number): number {
  validateOscillator(mass, 1);
  if (damping < 0) throw new Error('damping must be non-negative');
  return damping / mass;
}

/** Quality factor Q = sqrt(m k) / b = omega0 / gamma. */
export function qualityFactor(mass: number, stiffness: number, damping: number): number {
  validateOscillator(mass, stiffness);
  if (!(damping > 0)) throw new Error('damping must be positive');
  return Math.sqrt(mass * stiffness) / damping;
}

export type DampingRegime = 'underdamped' | 'critical' | 'overdamped';

/** Classify damping against 2 sqrt(m k). */
export function dampingRegime(mass: number, stiffness: number, damping: number): DampingRegime {
  validateOscillator(mass, stiffness);
  if (damping < 0) throw new Error('damping must be non-negative');
  const crit = 2 * Math.sqrt(mass * stiffness);
  if (Math.abs(damping - crit) <= 1e-12 * crit) return 'critical';
  return damping < crit ? 'underdamped' : 'overdamped';
}

/** Closed-form free damped oscillator position in all three regimes (smooth across critical). */
export function dampedPosition(t: number, mass: number, stiffness: number, damping: number, x0: number, v0: number): number {
  const w0 = naturalFrequency(mass, stiffness);
  const gamma = dampingRate(mass, damping);
  const disc = w0 * w0 - (gamma * gamma) / 4;
  if (Math.abs(disc) <= 1e-12 * w0 * w0) {
    return (x0 + (v0 + (gamma / 2) * x0) * t) * Math.exp(-(gamma / 2) * t);
  }
  if (disc > 0) {
    const wd = Math.sqrt(disc);
    const c1 = x0;
    const c2 = (v0 + (gamma * x0) / 2) / wd;
    return Math.exp(-(gamma * t) / 2) * (c1 * Math.cos(wd * t) + c2 * Math.sin(wd * t));
  }
  const root = Math.sqrt(-disc);
  const rPlus = -gamma / 2 + root;
  const rMinus = -gamma / 2 - root;
  const cPlus = (v0 - rMinus * x0) / (rPlus - rMinus);
  const cMinus = x0 - cPlus;
  return cPlus * Math.exp(rPlus * t) + cMinus * Math.exp(rMinus * t);
}

/** Closed-form free damped oscillator velocity in all three regimes. */
export function dampedVelocity(t: number, mass: number, stiffness: number, damping: number, x0: number, v0: number): number {
  const w0 = naturalFrequency(mass, stiffness);
  const gamma = dampingRate(mass, damping);
  const disc = w0 * w0 - (gamma * gamma) / 4;
  if (Math.abs(disc) <= 1e-12 * w0 * w0) {
    const g2 = gamma / 2;
    const c2 = v0 + g2 * x0;
    return (c2 - g2 * (x0 + c2 * t)) * Math.exp(-g2 * t);
  }
  if (disc > 0) {
    const wd = Math.sqrt(disc);
    const g2 = gamma / 2;
    const c1 = x0;
    const c2 = (v0 + g2 * x0) / wd;
    return Math.exp(-g2 * t) * ((-g2 * c1 + wd * c2) * Math.cos(wd * t) + (-g2 * c2 - wd * c1) * Math.sin(wd * t));
  }
  const root = Math.sqrt(-disc);
  const rPlus = -gamma / 2 + root;
  const rMinus = -gamma / 2 - root;
  const cPlus = (v0 - rMinus * x0) / (rPlus - rMinus);
  const cMinus = x0 - cPlus;
  return cPlus * rPlus * Math.exp(rPlus * t) + cMinus * rMinus * Math.exp(rMinus * t);
}

/** Steady-state complex amplitude X(omega) = (F0/m) / (omega0^2 - omega^2 - i gamma omega). */
export function steadyStateResponse(omega: number, mass: number, stiffness: number, damping: number, forceAmplitude = 1): Complex {
  const w0 = naturalFrequency(mass, stiffness);
  const gamma = dampingRate(mass, damping);
  if (omega < 0) throw new Error('drive frequency must be non-negative');
  const denom = complex(w0 * w0 - omega * omega, -gamma * omega);
  if (denom.re === 0 && denom.im === 0) throw new Error('undamped oscillator driven at exact resonance has no steady state');
  return cDiv(complex(forceAmplitude / mass, 0), denom);
}

/** Phase lag phi_lag in [0, pi] by which steady-state displacement trails F0 cos(omega t). */
export function steadyStatePhaseLag(omega: number, mass: number, stiffness: number, damping: number): number {
  const z = steadyStateResponse(omega, mass, stiffness, damping, 1);
  const lag = cArg(z);
  return lag < 0 ? lag + 2 * Math.PI : lag;
}

/** Amplitude resonance peak frequency omega0 sqrt(1 - 1/(2 Q^2)), or 0 when Q <= 1/sqrt(2). */
export function resonancePeakOmega(mass: number, stiffness: number, damping: number): number {
  const w0 = naturalFrequency(mass, stiffness);
  const gamma = dampingRate(mass, damping);
  const disc = w0 * w0 - (gamma * gamma) / 2;
  return disc > 0 ? Math.sqrt(disc) : 0;
}

/** Cycle-averaged power absorbed in steady state: (1/2) gamma m omega^2 |X(omega)|^2 [W]. */
export function powerAbsorbed(omega: number, mass: number, stiffness: number, damping: number, forceAmplitude = 1): number {
  const gamma = dampingRate(mass, damping);
  const z = steadyStateResponse(omega, mass, stiffness, damping, forceAmplitude);
  return 0.5 * gamma * mass * omega * omega * cAbs2(z);
}

/** High-Q Lorentzian approximation to power absorbed around omega0. */
export function lorentzianPower(omega: number, mass: number, stiffness: number, damping: number, forceAmplitude = 1): number {
  const w0 = naturalFrequency(mass, stiffness);
  const gamma = dampingRate(mass, damping);
  const pMax = (forceAmplitude * forceAmplitude) / (2 * mass * gamma);
  const half = gamma / 2;
  return pMax * ((half * half) / ((omega - w0) * (omega - w0) + half * half));
}

/** Exact full driven motion x(t) = steady(t) + transient(t) starting from (x0, v0) under F0 cos(omega t). */
export function drivenTotalPosition(opts: {
  t: number;
  omega: number;
  mass: number;
  stiffness: number;
  damping: number;
  forceAmplitude?: number;
  x0?: number;
  v0?: number;
}): { total: number; steady: number; transient: number } {
  const { t, omega, mass, stiffness, damping, forceAmplitude = 1, x0 = 0, v0 = 0 } = opts;
  const z = steadyStateResponse(omega, mass, stiffness, damping, forceAmplitude);
  const amp = cAbs(z);
  const lag = steadyStatePhaseLag(omega, mass, stiffness, damping);
  const steady = amp * Math.cos(omega * t - lag);
  const steady0 = amp * Math.cos(-lag);
  const steadyV0 = amp * omega * Math.sin(lag);
  const transient = dampedPosition(t, mass, stiffness, damping, x0 - steady0, v0 - steadyV0);
  return { total: steady + transient, steady, transient };
}

/** Causal Green function G(t): response to a unit impulse at t = 0 [m / (N s)]. */
export function impulseResponse(t: number, mass: number, stiffness: number, damping: number): number {
  if (t < 0) return 0;
  return dampedPosition(t, mass, stiffness, damping, 0, 1 / mass);
}

/** Causal step response: motion from rest after a constant force F0 switches on at t = 0 [m]. */
export function stepResponse(t: number, mass: number, stiffness: number, damping: number, forceAmplitude = 1): number {
  if (t < 0) return 0;
  return (forceAmplitude / stiffness) * (1 - dampedPosition(t, mass, stiffness, damping, 1, 0));
}

/**
 * Complex frequency response H(omega) = G_hat(omega) = (1/m) / (omega0^2 - omega^2 + i gamma omega).
 * Under WaveLab's forward Fourier kernel e^{-i omega t}, X(omega) = F0 * H(omega)^* = F0 * H(-omega).
 */
export function frequencyResponse(omega: number, mass: number, stiffness: number, damping: number): Complex {
  const w0 = naturalFrequency(mass, stiffness);
  const gamma = dampingRate(mass, damping);
  const denom = complex(w0 * w0 - omega * omega, gamma * omega);
  if (denom.re === 0 && denom.im === 0) {
    throw new Error('undamped oscillator frequency response diverges at resonance');
  }
  return cDiv(complex(1 / mass, 0), denom);
}

/** Fractional overshoot of the step response above F0/k: exp(-pi gamma / (2 omega_d)) when underdamped, 0 otherwise. */
export function stepOvershootFraction(mass: number, stiffness: number, damping: number): number {
  const w0 = naturalFrequency(mass, stiffness);
  const gamma = dampingRate(mass, damping);
  const disc = w0 * w0 - (gamma * gamma) / 4;
  if (disc <= 1e-12 * w0 * w0) return 0;
  const wd = Math.sqrt(disc);
  return Math.exp((-Math.PI * gamma) / (2 * wd));
}

/**
 * Causal convolution x(t) = (G * F)(t) for a sampled force F(i dt), i = 0 .. N-1.
 * Zero-padded to next power of 2 >= 2N to avoid circular wraparound, with trapezoidal
 * half-weight on force[0] to achieve second-order O(dt^2) accuracy.
 */
export function convolutionResponse(
  force: readonly number[],
  dt: number,
  mass: number,
  stiffness: number,
  damping: number,
): number[] {
  validateOscillator(mass, stiffness);
  if (damping < 0) throw new Error('damping must be non-negative');
  if (!(dt > 0)) throw new Error('dt must be positive');
  const n = force.length;
  if (n < 2) throw new Error('force must hold at least two points');

  let padded = 1;
  while (padded < 2 * n) padded <<= 1;
  const origin = padded >> 1;

  const green = new Float64Array(padded);
  const paddedForce = new Float64Array(padded);
  for (let i = 0; i < padded; i++) {
    green[i] = impulseResponse((i - origin) * dt, mass, stiffness, damping);
  }
  for (let i = 0; i < n; i++) paddedForce[origin + i] = force[i];
  paddedForce[origin] *= 0.5;

  const full = convolve(green, paddedForce, dt);
  return Array.from(full.subarray(origin, origin + n));
}

/** Extract Q from a swept amplitude curve via half-power (max / sqrt(2)) linear interpolation. */
export function qFromBandwidth(omegas: readonly number[], amplitudes: readonly number[]): number {
  let peak = 0;
  for (let i = 1; i < amplitudes.length; i++) if (amplitudes[i] > amplitudes[peak]) peak = i;
  const half = amplitudes[peak] / Math.SQRT2;
  if (amplitudes[0] > half || amplitudes[amplitudes.length - 1] > half) {
    throw new Error('sweep does not bracket both half-power points');
  }
  let lo = omegas[0];
  for (let i = peak; i > 0; i--) {
    if (amplitudes[i - 1] <= half && amplitudes[i] >= half) {
      const f = (half - amplitudes[i - 1]) / (amplitudes[i] - amplitudes[i - 1]);
      lo = omegas[i - 1] + f * (omegas[i] - omegas[i - 1]);
      break;
    }
  }
  let hi = omegas[omegas.length - 1];
  for (let i = peak; i < amplitudes.length - 1; i++) {
    if (amplitudes[i] >= half && amplitudes[i + 1] <= half) {
      const f = (amplitudes[i] - half) / (amplitudes[i] - amplitudes[i + 1]);
      hi = omegas[i] + f * (omegas[i + 1] - omegas[i]);
      break;
    }
  }
  return omegas[peak] / (hi - lo);
}

/** Extract Q from phase slope at resonance: Q = (omega0 / 2) * d(phi_lag)/d(omega)|_{omega0}. */
export function qFromPhaseSlope(omega0: number, mass: number, stiffness: number, damping: number): number {
  const dw = 1e-4 * omega0;
  const pPlus = steadyStatePhaseLag(omega0 + dw, mass, stiffness, damping);
  const pMinus = steadyStatePhaseLag(omega0 - dw, mass, stiffness, damping);
  const slope = (pPlus - pMinus) / (2 * dw);
  return (omega0 / 2) * slope;
}
