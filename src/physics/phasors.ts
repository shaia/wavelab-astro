/**
 * Rotating complex amplitudes — WaveLab's one representation of harmonic oscillation.
 * Ported from wavelab/src/wavelab/phasors.py.
 *
 * Course phase convention:
 *   x(t) = A cos(omega t + phi) = Re[A e^{-i phi} e^{-i omega t}]
 * So the phasor is z = A e^{-i phi}, rotating clockwise as e^{-i omega t}.
 */

import { uniform, type Rng } from './rng';

export interface Complex {
  re: number;
  im: number;
}

export const complex = (re: number, im = 0): Complex => ({ re, im });
export const cAdd = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
export const cSub = (a: Complex, b: Complex): Complex => ({ re: a.re - b.re, im: a.im - b.im });
export const cMul = (a: Complex, b: Complex): Complex => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re,
});
export const cDiv = (a: Complex, b: Complex): Complex => {
  const denom = b.re * b.re + b.im * b.im;
  if (denom === 0) throw new Error('complex division by zero');
  return { re: (a.re * b.re + a.im * b.im) / denom, im: (a.im * b.re - a.re * b.im) / denom };
};
export const cConj = (a: Complex): Complex => ({ re: a.re, im: -a.im });
export const cAbs = (a: Complex): number => Math.hypot(a.re, a.im);
export const cAbs2 = (a: Complex): number => a.re * a.re + a.im * a.im;
export const cArg = (a: Complex): number => Math.atan2(a.im, a.re);
export const cExpI = (theta: number): Complex => ({ re: Math.cos(theta), im: Math.sin(theta) });

/** Phasor A e^{-i phi} of the oscillation A cos(omega t + phi). */
export function phasor(amplitude: number, phase: number): Complex {
  if (amplitude < 0) throw new Error('amplitude must be non-negative; put sign flips into the phase');
  return { re: amplitude * Math.cos(phase), im: -amplitude * Math.sin(phase) };
}

/** Rotate phasor z in time: z * e^{-i omega t}. */
export function evaluate(z: Complex, omega: number, t: number): Complex {
  return cMul(z, cExpI(-omega * t));
}

/** Physical signal A cos(omega t + phi) evaluated via Re[phasor * e^{-i omega t}]. */
export function realSignal(amplitude: number, omega: number, phase: number, t: number): number {
  return evaluate(phasor(amplitude, phase), omega, t).re;
}

/** Complex sum of same-frequency phasors. */
export function superpose(phasors: readonly Complex[]): Complex {
  let re = 0;
  let im = 0;
  for (const z of phasors) {
    re += z.re;
    im += z.im;
  }
  return { re, im };
}

/** Amplitude and phase (A, phi) of a sum of same-frequency oscillations A_k cos(omega t + phi_k). */
export function resultant(amplitudes: readonly number[], phases: readonly number[]): { amplitude: number; phase: number } {
  if (amplitudes.length !== phases.length) throw new Error('amplitudes and phases must have the same length');
  const total = superpose(amplitudes.map((a, i) => phasor(a, phases[i])));
  // z = A e^{-i phi}, so phi = -arg(z)
  return { amplitude: cAbs(total), phase: -cArg(total) };
}

/** Two-oscillation interference law: A^2 = A1^2 + A2^2 + 2 A1 A2 cos(delta). */
export function interferenceAmplitude(a1: number, a2: number, delta: number): number {
  return Math.sqrt(Math.max(0, a1 * a1 + a2 * a2 + 2 * a1 * a2 * Math.cos(delta)));
}

/** Honest sum of two cosines of different frequencies: a1 cos(w1 t) + a2 cos(w2 t). */
export function beatSignal(a1: number, a2: number, omega1: number, omega2: number, t: number): number {
  return realSignal(a1, omega1, 0, t) + realSignal(a2, omega2, 0, t);
}

/** Signed beat envelope 2 a cos((w1 - w2) t / 2) for equal amplitudes a. */
export function beatEnvelope(a: number, omega1: number, omega2: number, t: number): number {
  return 2 * a * Math.cos(((omega1 - omega2) / 2) * t);
}

/** Resultant of N unit phasors with uniform phase step delta: |sin(N delta / 2) / sin(delta / 2)|. */
export function polygonAmplitude(n: number, delta: number): number {
  if (n < 1) throw new Error('n must be positive');
  const half = delta / 2;
  const s = Math.sin(half);
  if (Math.abs(s) < 1e-12) return n;
  return Math.abs(Math.sin((n * delta) / 2) / s);
}

/** Steps (cumulative complex positions) of a regular phasor polygon or random phasor walk. */
export function phasorWalkSteps(phases: readonly number[]): Complex[] {
  const pts: Complex[] = [{ re: 0, im: 0 }];
  let re = 0;
  let im = 0;
  for (const phi of phases) {
    re += Math.cos(phi);
    im -= Math.sin(phi);
    pts.push({ re, im });
  }
  return pts;
}

/** Sum of n unit phasors with independent uniform random phases on [0, 2pi). */
export function randomPhasorSum(n: number, rng: Rng): Complex {
  if (n < 1) throw new Error('n must be positive');
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const phi = rng() * 2 * Math.PI;
    re += Math.cos(phi);
    im -= Math.sin(phi);
  }
  return { re, im };
}

/** Measure RMS resultant amplitude and mean intensity over `seeds` independent random-phase runs. */
export function measureRandomWalk(n: number, seeds = 64, baseSeed = 1): { rms: number; meanIntensity: number; seIntensity: number } {
  const intensities: number[] = [];
  for (let s = 0; s < seeds; s++) {
    const z = randomPhasorSum(n, uniform(baseSeed * 997 + s * 37 + n));
    intensities.push(cAbs2(z));
  }
  const meanIntensity = intensities.reduce((a, b) => a + b, 0) / seeds;
  const variance = intensities.reduce((a, x) => a + (x - meanIntensity) ** 2, 0) / Math.max(1, seeds - 1);
  return { rms: Math.sqrt(meanIntensity), meanIntensity, seIntensity: Math.sqrt(variance / seeds) };
}

/** Ordinary least-squares slope of log(y) vs log(x). */
export function fitPowerLaw(xs: readonly number[], ys: readonly number[]): number {
  const lx = xs.map((x) => Math.log(x));
  const ly = ys.map((y) => Math.log(y));
  const mx = lx.reduce((a, b) => a + b, 0) / lx.length;
  const my = ly.reduce((a, b) => a + b, 0) / ly.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < lx.length; i++) {
    num += (lx[i] - mx) * (ly[i] - my);
    den += (lx[i] - mx) ** 2;
  }
  return num / den;
}
