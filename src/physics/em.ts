/**
 * Electromagnetic waves in vacuum and linear isotropic media (electromagnetic-waves part: Modules 31, 32, and 33).
 *
 * Model specification:
 * - System: monochromatic plane EM waves (E, B) in vacuum and linear, homogeneous, isotropic
 *   non-magnetic media (mu = mu_0) described by a complex scalar Lorentz susceptibility chi(omega).
 * - Dynamics: closed-form plane-wave algebra from Maxwell's equations (no FDTD field solver).
 * - Convention: E(r, t) = Re[E_0 exp(i(k . r - omega t))], complex index n_c = n + i kappa
 *   (kappa >= 0 for passive absorption under e^{-i omega t}).
 * - SI units throughout.
 */

import type { Complex } from './phasors';

export const C_LIGHT = 299_792_458; // m/s (exact SI)
export const MU_0 = 4 * Math.PI * 1e-7; // N/A^2
export const EPS_0 = 1 / (MU_0 * C_LIGHT * C_LIGHT); // F/m (exact c = 1/sqrt(mu0 eps0))
export const Z_0 = MU_0 * C_LIGHT; // Ohm (~376.730313)
export const E_CHARGE = 1.602_176_634e-19; // C (exact SI)
export const M_ELECTRON = 9.109_383_7015e-31; // kg

export type Vec3 = readonly [number, number, number];

export function vecDot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vecCross(a: Vec3, b: Vec3): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function vecNorm(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function vecUnit(a: Vec3): [number, number, number] {
  const n = vecNorm(a);
  if (!(n > 0)) throw new Error('vector must be non-zero');
  return [a[0] / n, a[1] / n, a[2] / n];
}

/* ------------------------------------------- Module 31: Maxwell & vacuum plane waves */

/** Electromagnetic wave speed c = 1 / sqrt(mu0 * eps0) [m/s]. */
export function speedFromConstants(mu0 = MU_0, eps0 = EPS_0): number {
  if (!(mu0 > 0) || !(eps0 > 0)) throw new Error('mu0 and eps0 must be positive');
  return 1 / Math.sqrt(mu0 * eps0);
}

/**
 * Real vacuum plane-wave fields (E, B) at position r and time t:
 *   E(r, t) = e0 * cos(k . r - omega * t + phase0) * polHat
 *   B(r, t) = (kHat x E(r, t)) / c
 * Validates vacuum dispersion omega == c |k| and transversality pol . k == 0.
 */
export function planeWaveFields(
  r: Vec3,
  t: number,
  e0: number,
  kVec: Vec3,
  omega: number,
  pol: Vec3,
  phase0 = 0,
): { E: [number, number, number]; B: [number, number, number] } {
  const kMag = vecNorm(kVec);
  if (!(kMag > 0)) throw new Error('wavevector kVec must be non-zero');
  if (!(omega > 0)) throw new Error('omega must be positive');
  if (Math.abs(omega - C_LIGHT * kMag) / omega > 1e-6) {
    throw new Error('vacuum plane wave must satisfy omega = c |k|');
  }
  const kHat = vecUnit(kVec);
  const pHat = vecUnit(pol);
  if (Math.abs(vecDot(kHat, pHat)) > 1e-9) {
    throw new Error('polarization vector must be transverse to kVec (k . pol = 0)');
  }
  const cPhase = Math.cos(vecDot(kVec, r) - omega * t + phase0);
  const eVal = e0 * cPhase;
  const E: [number, number, number] = [eVal * pHat[0], eVal * pHat[1], eVal * pHat[2]];
  const kCrossE = vecCross(kHat, E);
  const B: [number, number, number] = [kCrossE[0] / C_LIGHT, kCrossE[1] / C_LIGHT, kCrossE[2] / C_LIGHT];
  return { E, B };
}

/* ------------------------------------------- Module 32: Energy, Poynting & irradiance */

/** Instantaneous Poynting vector S = (E x B) / mu0 [W/m^2]. */
export function poynting(E: Vec3, B: Vec3): [number, number, number] {
  const cr = vecCross(E, B);
  return [cr[0] / MU_0, cr[1] / MU_0, cr[2] / MU_0];
}

/** Instantaneous electric, magnetic, and total EM energy densities in vacuum [J/m^3]. */
export function energyDensities(E: Vec3, B: Vec3): { uE: number; uB: number; u: number } {
  const e2 = vecDot(E, E);
  const b2 = vecDot(B, B);
  const uE = 0.5 * EPS_0 * e2;
  const uB = b2 / (2 * MU_0);
  return { uE, uB, u: uE + uB };
}

/** Time-averaged irradiance I = (1/2) c eps0 n E0^2 [W/m^2] in a transparent medium of real index n. */
export function intensityFromAmplitude(e0: number, n = 1.0): number {
  if (!(n > 0)) throw new Error('refractive index n must be positive and real');
  return 0.5 * C_LIGHT * EPS_0 * n * e0 * e0;
}

/** Electric field amplitude E0 = sqrt(2 I / (c eps0 n)) [V/m] from irradiance I [W/m^2]. */
export function amplitudeFromIntensity(intensity: number, n = 1.0): number {
  if (intensity < 0) throw new Error('intensity must be non-negative');
  if (!(n > 0)) throw new Error('refractive index n must be positive and real');
  return Math.sqrt((2 * intensity) / (C_LIGHT * EPS_0 * n));
}

/** Magnetic field amplitude B0 = n E0 / c [T] in a transparent non-magnetic medium. */
export function magneticAmplitude(e0: number, n = 1.0): number {
  if (!(n > 0)) throw new Error('refractive index n must be positive');
  return (n * Math.abs(e0)) / C_LIGHT;
}

/** Radiation pressure P = (1 + R) I / c [Pa] for normal incidence on a surface of reflectivity R in [0, 1]. */
export function radiationPressure(intensity: number, reflectivity = 0.0): number {
  if (intensity < 0) throw new Error('intensity must be non-negative');
  if (reflectivity < 0 || reflectivity > 1) throw new Error('reflectivity must lie in [0, 1]');
  return ((1 + reflectivity) * intensity) / C_LIGHT;
}

/** Electromagnetic momentum density in vacuum g = S / c^2 [N s / m^3]. */
export function momentumDensity(S: Vec3): [number, number, number] {
  const invC2 = 1 / (C_LIGHT * C_LIGHT);
  return [S[0] * invC2, S[1] * invC2, S[2] * invC2];
}

/* ------------------------------------------- Module 33: Light in matter & Lorentz index */

/** Squared plasma frequency omega_p^2 = N e^2 / (eps0 m_e) [(rad/s)^2] from electron number density N [m^-3]. */
export function plasmaFrequencySq(nDensity: number): number {
  if (nDensity < 0) throw new Error('electron number density must be non-negative');
  return (nDensity * E_CHARGE * E_CHARGE) / (EPS_0 * M_ELECTRON);
}

/**
 * Lorentz-oscillator electric susceptibility under e^{-i omega t}:
 *   chi(omega) = omega_p^2 / (omega0^2 - omega^2 - i gamma omega)
 * Identical denominator to Module 02's damped driven oscillator steady-state response.
 */
export function lorentzSusceptibility(
  omega: number,
  omega0: number,
  gamma: number,
  omegaPSq: number,
): Complex {
  if (omega < 0 || !(omega0 > 0) || gamma < 0 || omegaPSq < 0) {
    throw new Error('require omega >= 0, omega0 > 0, gamma >= 0, omegaPSq >= 0');
  }
  const dRe = omega0 * omega0 - omega * omega;
  const dIm = -gamma * omega;
  const denom = dRe * dRe + dIm * dIm;
  if (denom === 0) throw new Error('undamped pole hit exactly at omega = omega0');
  return {
    re: (omegaPSq * dRe) / denom,
    im: (-omegaPSq * dIm) / denom, // + omegaPSq * gamma * omega / denom >= 0
  };
}

/**
 * Complex refractive index n + i kappa = sqrt(1 + chi(omega)) with kappa >= 0 (absorption under e^{-i omega t}).
 */
export function refractiveIndex(
  omega: number,
  omega0: number,
  gamma: number,
  omegaPSq: number,
): { n: number; kappa: number; chiRe: number; chiIm: number } {
  const chi = lorentzSusceptibility(omega, omega0, gamma, omegaPSq);
  const epsRe = 1 + chi.re;
  const epsIm = chi.im;
  const r = Math.hypot(epsRe, epsIm);
  const n = Math.sqrt(Math.max(0, 0.5 * (r + epsRe)));
  const kappa = Math.sqrt(Math.max(0, 0.5 * (r - epsRe)));
  return { n, kappa, chiRe: chi.re, chiIm: chi.im };
}

export interface SellmeierMaterial {
  id: 'bk7' | 'silica' | 'sf11';
  b: readonly [number, number, number];
  c: readonly [number, number, number]; // in um^2
}

/** Verified Schott / Malitson 3-term Sellmeier coefficients (wavelength in micrometres). */
export const SELLMEIER_MATERIALS: Record<SellmeierMaterial['id'], SellmeierMaterial> = {
  bk7: {
    id: 'bk7',
    b: [1.03961212, 0.231792344, 1.01046945],
    c: [0.00600069867, 0.0200179144, 103.560653],
  },
  silica: {
    id: 'silica',
    b: [0.6961663, 0.4079426, 0.8974794],
    c: [0.00467914826, 0.0135120631, 97.9340025],
  },
  sf11: {
    id: 'sf11',
    b: [1.73759695, 0.313747346, 1.89878101],
    c: [0.013188707, 0.0623068142, 155.23629],
  },
};

/**
 * Transparent-window Sellmeier refractive index:
 *   n(lambda) = sqrt(1 + sum_i B_i lambda^2 / (lambda^2 - C_i))
 * Wavelength `lambdaUm` in micrometres, `cCoeffs` in um^2. Throws inside a resonance pole window.
 */
export function sellmeier(
  lambdaUm: number,
  bCoeffs: readonly number[],
  cCoeffs: readonly number[],
): number {
  if (!(lambdaUm > 0)) throw new Error('wavelength must be positive');
  if (bCoeffs.length !== cCoeffs.length || bCoeffs.length === 0) {
    throw new Error('bCoeffs and cCoeffs must have equal positive length');
  }
  const l2 = lambdaUm * lambdaUm;
  let n2 = 1;
  for (let i = 0; i < bCoeffs.length; i++) {
    const diff = l2 - cCoeffs[i];
    if (Math.abs(diff) < 1e-6) {
      throw new Error('Sellmeier evaluated inside a resonance pole window');
    }
    n2 += (bCoeffs[i] * l2) / diff;
  }
  if (!(n2 > 0)) throw new Error('Sellmeier returned non-positive n^2 (outside transparent window)');
  return Math.sqrt(n2);
}

/** Beer-Lambert intensity absorption coefficient alpha = 4 pi kappa / lambda_vac [1/m]. */
export function absorptionCoefficient(kappa: number, lambdaVac: number): number {
  if (kappa < 0) throw new Error('extinction coefficient kappa must be non-negative');
  if (!(lambdaVac > 0)) throw new Error('vacuum wavelength must be positive');
  return (4 * Math.PI * kappa) / lambdaVac;
}

/** Intensity 1/e penetration depth delta_I = 1 / alpha = lambda_vac / (4 pi kappa) [m]. */
export function penetrationDepth(kappa: number, lambdaVac: number): number {
  const alpha = absorptionCoefficient(kappa, lambdaVac);
  return alpha > 0 ? 1 / alpha : Infinity;
}

/** Group index n_g(omega) = n(omega) + omega * dn/domega by O(dOmega^2) centred difference. */
export function groupIndex(omega: number, nOfOmega: (w: number) => number, dOmega = 1e-5 * omega): number {
  if (!(omega > 0) || !(dOmega > 0)) throw new Error('omega and dOmega must be positive');
  const d = Math.min(dOmega, 0.1 * omega);
  const dndw = (nOfOmega(omega + d) - nOfOmega(omega - d)) / (2 * d);
  return nOfOmega(omega) + omega * dndw;
}

/** Group index n_g(lambda) = n(lambda) - lambda * dn/dlambda by O(dLambda^2) centred difference. */
export function groupIndexFromLambda(
  lambda: number,
  nOfLambda: (lam: number) => number,
  dLambda = 1e-4 * lambda,
): number {
  if (!(lambda > 0) || !(dLambda > 0)) throw new Error('lambda and dLambda must be positive');
  const d = Math.min(dLambda, 0.1 * lambda);
  const dndl = (nOfLambda(lambda + d) - nOfLambda(lambda - d)) / (2 * d);
  return nOfLambda(lambda) - lambda * dndl;
}
