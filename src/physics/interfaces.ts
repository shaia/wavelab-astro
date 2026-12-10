/**
 * Reflection, refraction, Fresnel equations, total internal reflection, and evanescent waves
 * (refraction in geometrical optics, Module 17; Fresnel and TIR in the electromagnetic-waves part, Modules 34 and 35).
 *
 * Model specification:
 * - System: monochromatic plane EM wave meeting a planar interface between homogeneous, isotropic,
 *   non-magnetic media (mu = mu_0) of refractive indices n1, n2 (real or complex n + i kappa,
 *   kappa >= 0 under e^{-i omega t}).
 * - Dynamics: closed-form solutions of Maxwell's boundary conditions (tangential E and H
 *   continuous at z = 0). `ftirTransmission` solves the exact two-interface 3-layer stack
 *   (medium 1 / gap of thickness d / medium 3).
 * - Sign convention (course standard, Hecht):
 *     r_s = (n1 cos(theta1) - n2 cos(theta2)) / (n1 cos(theta1) + n2 cos(theta2)),  t_s = 1 + r_s
 *     r_p = (n2 cos(theta1) - n1 cos(theta2)) / (n2 cos(theta1) + n1 cos(theta2)),  t_p = 2 n1 cos(theta1) / (n2 cos(theta1) + n1 cos(theta2))
 *   At normal incidence: r_p(0) = -r_s(0) = (n2 - n1) / (n1 + n2), while r_s(0) = (n1 - n2) / (n1 + n2)
 *   matches Module 11's `junctionCoefficients(n1, n2)` identically.
 * - Branch convention: q_j = n_j cos(theta_j) = sqrt(n_j^2 - n_1^2 sin^2(theta_1)) chooses the
 *   branch with Im(q_j) > 0, or Im(q_j) == 0 and Re(q_j) >= 0, so transmitted waves decay as z -> +inf
 *   under exp(i(k_z z - omega t)).
 * - SI units (angles in radians, wavelengths and thicknesses in metres).
 */

import { C_LIGHT } from './em';
import { cAbs2, cAdd, cArg, cDiv, cMul, cSub, complex, type Complex } from './phasors';

export type Polarization = 's' | 'p';
export type IndexInput = number | Complex;

export function asComplex(n: IndexInput): Complex {
  if (typeof n === 'number') {
    if (!Number.isFinite(n)) throw new Error('refractive index must be finite');
    return complex(n, 0);
  }
  if (!Number.isFinite(n.re) || !Number.isFinite(n.im)) {
    throw new Error('complex refractive index components must be finite');
  }
  return n;
}

/**
 * Square root selecting the upper-half-plane branch: Im(w) > 0, or Im(w) == 0 and Re(w) >= 0.
 * Under e^{-i omega t}, this guarantees exp(i k_z z) decays (never blows up) as z -> +infinity.
 */
export function upperHalfSqrt(z: Complex): Complex {
  const r = Math.hypot(z.re, z.im);
  if (r === 0) return complex(0, 0);
  const re = Math.sqrt(Math.max(0, 0.5 * (r + z.re)));
  const imMag = Math.sqrt(Math.max(0, 0.5 * (r - z.re)));
  if (z.im > 0) return complex(re, imMag);
  if (z.im < 0) return complex(-re, imMag);
  // Real axis: z.re >= 0 -> (+sqrt(z.re), 0); z.re < 0 -> (0, +sqrt(-z.re))
  return z.re >= 0 ? complex(re, 0) : complex(0, imMag);
}

/** Complex exponential exp(z) = exp(re) * (cos(im) + i sin(im)). */
export function cExp(z: Complex): Complex {
  const e = Math.exp(z.re);
  return { re: e * Math.cos(z.im), im: e * Math.sin(z.im) };
}

function validateRealPositive(x: number, name: string): void {
  if (!(x > 0) || !Number.isFinite(x)) throw new Error(`${name} must be positive and finite`);
}

function validateIncidentAngle(theta1: number): void {
  if (!Number.isFinite(theta1) || theta1 < 0 || theta1 > Math.PI / 2 + 1e-12) {
    throw new Error('incident angle theta1 must lie in [0, pi/2]');
  }
}

/**
 * Longitudinal wavevector factor q_2 = n_2 cos(theta_2) = sqrt(n_2^2 - (n_1 sin(theta_1))^2)
 * on the decaying branch (Im(q_2) >= 0).
 */
export function transmittedNormalFactor(n1: IndexInput, n2: IndexInput, theta1: number): Complex {
  validateIncidentAngle(theta1);
  const c1 = asComplex(n1);
  const c2 = asComplex(n2);
  const s1 = Math.sin(Math.min(theta1, Math.PI / 2));
  const kPar = complex(c1.re * s1, c1.im * s1);
  const radicand = cSub(cMul(c2, c2), cMul(kPar, kPar));
  return upperHalfSqrt(radicand);
}

/* ------------------------------------------- Module 17: Snell's law, Fermat & ray kinematics */

export interface SnellResult {
  /** Real refracted angle in radians, or null when in total internal reflection (n1 sin theta1 > n2). */
  theta2: number | null;
  /** True when n1 > n2 and n1 sin(theta1) > n2 (beyond the critical angle). */
  isTir: boolean;
  /** Ratio sin(theta2) = (n1 / n2) sin(theta1); exceeds 1 in TIR. */
  sinTheta2: number;
  /** Complex cos(theta2) on the decaying branch (purely imaginary +i a/n2 in TIR). */
  cosTheta2: Complex;
  /** Complex product n2 cos(theta2) = sqrt(n2^2 - n1^2 sin^2(theta1)) on the decaying branch. */
  n2CosTheta2: Complex;
}

/**
 * Complex-safe Snell's law for real lossless media n1, n2 > 0:
 *   n1 sin(theta1) = n2 sin(theta2).
 * Below critical, returns real theta2 in [0, pi/2]; above critical, flags `isTir = true`
 * and returns the analytic continuation cos(theta2) = +i sqrt(n1^2 sin^2(theta1) - n2^2) / n2.
 */
export function snellAngle(n1: number, n2: number, theta1: number): SnellResult {
  validateRealPositive(n1, 'n1');
  validateRealPositive(n2, 'n2');
  validateIncidentAngle(theta1);
  const sinT1 = Math.sin(Math.min(theta1, Math.PI / 2));
  const sinTheta2 = (n1 * sinT1) / n2;
  const n2CosTheta2 = transmittedNormalFactor(n1, n2, theta1);
  const cosTheta2 = complex(n2CosTheta2.re / n2, n2CosTheta2.im / n2);

  if (sinTheta2 > 1 + 1e-12) {
    return { theta2: null, isTir: true, sinTheta2, cosTheta2, n2CosTheta2 };
  }
  const clampedSin = Math.min(1, Math.max(-1, sinTheta2));
  return {
    theta2: Math.asin(clampedSin),
    isTir: false,
    sinTheta2,
    cosTheta2,
    n2CosTheta2,
  };
}

/** Critical angle theta_c = arcsin(n2 / n1) [rad] for internal incidence (n1 > n2). */
export function criticalAngle(n1: number, n2: number): number {
  validateRealPositive(n1, 'n1');
  validateRealPositive(n2, 'n2');
  if (n1 <= n2) {
    throw new Error('critical angle exists only when n1 > n2 (denser to rarer medium)');
  }
  return Math.asin(n2 / n1);
}

/** Brewster (polarizing) angle theta_B = arctan(n2 / n1) [rad] where r_p = 0. */
export function brewsterAngle(n1: number, n2: number): number {
  validateRealPositive(n1, 'n1');
  validateRealPositive(n2, 'n2');
  return Math.atan(n2 / n1);
}

/**
 * Optical travel time T(x) [s] from source (0, h1) in medium n1 to crossing point (x, 0)
 * on the interface and onward to receiver (d, -h2) in medium n2:
 *   T(x) = (n1 sqrt(h1^2 + x^2) + n2 sqrt(h2^2 + (d - x)^2)) / c.
 */
export function fermatTravelTime(
  x: number,
  h1: number,
  h2: number,
  d: number,
  n1: number,
  n2: number,
  c = C_LIGHT,
): number {
  validateRealPositive(h1, 'h1');
  validateRealPositive(h2, 'h2');
  validateRealPositive(n1, 'n1');
  validateRealPositive(n2, 'n2');
  validateRealPositive(c, 'c');
  if (d < 0 || !Number.isFinite(d)) throw new Error('horizontal separation d must be non-negative');
  const L1 = Math.hypot(h1, x);
  const L2 = Math.hypot(h2, d - x);
  return (n1 * L1 + n2 * L2) / c;
}

/**
 * Derivative d(c T)/dx = n1 sin(theta1(x)) - n2 sin(theta2(x)).
 * Strictly increasing on [0, d], with a unique zero at the Snell crossing point.
 */
export function fermatGradient(x: number, h1: number, h2: number, d: number, n1: number, n2: number): number {
  const L1 = Math.hypot(h1, x);
  const L2 = Math.hypot(h2, d - x);
  return (n1 * x) / L1 - (n2 * (d - x)) / L2;
}

/**
 * Stationary crossing coordinate x* in [0, d] minimizing Fermat's travel time T(x),
 * computed to machine precision via safeguarded Newton-bisection on dT/dx = 0.
 */
export function fermatStationaryX(
  h1: number,
  h2: number,
  d: number,
  n1: number,
  n2: number,
): { x: number; theta1: number; theta2: number; time: number } {
  validateRealPositive(h1, 'h1');
  validateRealPositive(h2, 'h2');
  validateRealPositive(n1, 'n1');
  validateRealPositive(n2, 'n2');
  if (d < 0 || !Number.isFinite(d)) throw new Error('horizontal separation d must be non-negative');
  if (d === 0) {
    return { x: 0, theta1: 0, theta2: 0, time: fermatTravelTime(0, h1, h2, 0, n1, n2) };
  }
  let lo = 0;
  let hi = d;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    const g = fermatGradient(mid, h1, h2, d, n1, n2);
    if (Math.abs(g) < 1e-15 || hi - lo < 1e-15 * Math.max(1, d)) {
      lo = hi = mid;
      break;
    }
    if (g < 0) lo = mid;
    else hi = mid;
  }
  const x = 0.5 * (lo + hi);
  const theta1 = Math.atan2(x, h1);
  const theta2 = Math.atan2(d - x, h2);
  return { x, theta1, theta2, time: fermatTravelTime(x, h1, h2, d, n1, n2) };
}

/**
 * Lateral shift Delta_x = thickness * sin(theta1 - theta2) / cos(theta2) [m] of a ray
 * passing through a parallel-sided slab of index n2 embedded in medium n1.
 */
export function slabLateralShift(thickness: number, n1: number, n2: number, theta1: number): number {
  validateRealPositive(thickness, 'thickness');
  const res = snellAngle(n1, n2, theta1);
  if (res.isTir || res.theta2 === null) {
    throw new Error('ray undergoes total internal reflection at the first face');
  }
  return (thickness * Math.sin(theta1 - res.theta2)) / Math.cos(res.theta2);
}

/**
 * Paraxial apparent depth d_app = realDepth * (nObserver / nMedium) [m]
 * (e.g. a fish in water nMedium = 1.333 viewed from air nObserver = 1.000 appears at 0.75 * realDepth).
 */
export function apparentDepthParaxial(realDepth: number, nMedium: number, nObserver = 1.0): number {
  validateRealPositive(realDepth, 'realDepth');
  validateRealPositive(nMedium, 'nMedium');
  validateRealPositive(nObserver, 'nObserver');
  return realDepth * (nObserver / nMedium);
}

/* ------------------------------------------- Module 34: Fresnel equations & Brewster */

/**
 * Complex s-polarization (TE) amplitude reflection coefficient (Hecht/course convention):
 *   r_s = (n1 cos(theta1) - n2 cos(theta2)) / (n1 cos(theta1) + n2 cos(theta2)).
 */
export function fresnelRs(n1: IndexInput, n2: IndexInput, theta1: number): Complex {
  const c1 = asComplex(n1);
  const cos1 = Math.cos(Math.min(theta1, Math.PI / 2));
  const q1 = complex(c1.re * cos1, c1.im * cos1);
  const q2 = transmittedNormalFactor(n1, n2, theta1);
  return cDiv(cSub(q1, q2), cAdd(q1, q2));
}

/**
 * Complex s-polarization (TE) amplitude transmission coefficient:
 *   t_s = 2 n1 cos(theta1) / (n1 cos(theta1) + n2 cos(theta2)) = 1 + r_s.
 */
export function fresnelTs(n1: IndexInput, n2: IndexInput, theta1: number): Complex {
  const c1 = asComplex(n1);
  const cos1 = Math.cos(Math.min(theta1, Math.PI / 2));
  const q1 = complex(c1.re * cos1, c1.im * cos1);
  const q2 = transmittedNormalFactor(n1, n2, theta1);
  return cDiv(complex(2 * q1.re, 2 * q1.im), cAdd(q1, q2));
}

/**
 * Complex p-polarization (TM) amplitude reflection coefficient in Hecht's sign convention:
 *   r_p = (n2 cos(theta1) - n1 cos(theta2)) / (n2 cos(theta1) + n1 cos(theta2))
 *       = (n2^2 q1 - n1^2 q2) / (n2^2 q1 + n1^2 q2),
 * where q_j = n_j cos(theta_j). At normal incidence, r_p(0) = -r_s(0).
 */
export function fresnelRp(n1: IndexInput, n2: IndexInput, theta1: number): Complex {
  const c1 = asComplex(n1);
  const c2 = asComplex(n2);
  const cos1 = Math.cos(Math.min(theta1, Math.PI / 2));
  const q1 = complex(c1.re * cos1, c1.im * cos1);
  const q2 = transmittedNormalFactor(n1, n2, theta1);
  const n1Sq = cMul(c1, c1);
  const n2Sq = cMul(c2, c2);
  const termA = cMul(n2Sq, q1);
  const termB = cMul(n1Sq, q2);
  return cDiv(cSub(termA, termB), cAdd(termA, termB));
}

/**
 * Complex p-polarization (TM) amplitude transmission coefficient (Hecht convention):
 *   t_p = 2 n1 cos(theta1) / (n2 cos(theta1) + n1 cos(theta2))
 *       = 2 n1 n2 q1 / (n2^2 q1 + n1^2 q2).
 */
export function fresnelTp(n1: IndexInput, n2: IndexInput, theta1: number): Complex {
  const c1 = asComplex(n1);
  const c2 = asComplex(n2);
  const cos1 = Math.cos(Math.min(theta1, Math.PI / 2));
  const q1 = complex(c1.re * cos1, c1.im * cos1);
  const q2 = transmittedNormalFactor(n1, n2, theta1);
  const n1Sq = cMul(c1, c1);
  const n2Sq = cMul(c2, c2);
  const num = cMul(complex(2, 0), cMul(cMul(c1, c2), q1));
  const den = cAdd(cMul(n2Sq, q1), cMul(n1Sq, q2));
  return cDiv(num, den);
}

/** Power reflectance R = |r|^2 for s or p polarization (equals 1 identically in TIR). */
export function reflectance(n1: IndexInput, n2: IndexInput, theta1: number, pol: Polarization): number {
  const r = pol === 's' ? fresnelRs(n1, n2, theta1) : fresnelRp(n1, n2, theta1);
  return cAbs2(r);
}

/**
 * Power transmittance T = [Re(n2 cos(theta2)) / (n1 cos(theta1))] |t|^2 for lossless incident medium n1 > 0.
 * Satisfies R + T = 1 identically for lossless n2, and T = 0 in total internal reflection.
 */
export function transmittance(n1: number, n2: IndexInput, theta1: number, pol: Polarization): number {
  validateRealPositive(n1, 'n1');
  validateIncidentAngle(theta1);
  const cos1 = Math.cos(Math.min(theta1, Math.PI / 2));
  if (cos1 < 1e-14) return 0;
  const q2 = transmittedNormalFactor(n1, n2, theta1);
  if (q2.re <= 0) return 0;
  const t = pol === 's' ? fresnelTs(n1, n2, theta1) : fresnelTp(n1, n2, theta1);
  return (q2.re / (n1 * cos1)) * cAbs2(t);
}

/** Unpolarized reflectance R_unpol = (R_s + R_p) / 2. */
export function unpolarizedReflectance(n1: IndexInput, n2: IndexInput, theta1: number): number {
  return 0.5 * (reflectance(n1, n2, theta1, 's') + reflectance(n1, n2, theta1, 'p'));
}

/** Degree of linear polarization of reflected unpolarized light: (R_s - R_p) / (R_s + R_p) in [0, 1]. */
export function reflectedPolarizationDegree(n1: IndexInput, n2: IndexInput, theta1: number): number {
  const rs = reflectance(n1, n2, theta1, 's');
  const rp = reflectance(n1, n2, theta1, 'p');
  const sum = rs + rp;
  if (sum === 0) return 0;
  return Math.abs(rs - rp) / sum;
}

/* ------------------------------------------- Module 35: TIR, evanescent decay & FTIR */

/**
 * Evanescent field 1/e amplitude penetration depth [m]:
 *   delta = lambdaVac / (2 pi sqrt(n1^2 sin^2(theta1) - n2^2)).
 * Returns Infinity at or below the critical angle (no evanescent decay).
 */
export function evanescentPenetrationDepth(
  n1: number,
  n2: number,
  theta1: number,
  lambdaVac: number,
): number {
  validateRealPositive(n1, 'n1');
  validateRealPositive(n2, 'n2');
  validateIncidentAngle(theta1);
  validateRealPositive(lambdaVac, 'lambdaVac');
  const s1 = Math.sin(Math.min(theta1, Math.PI / 2));
  const diff = n1 * n1 * s1 * s1 - n2 * n2;
  if (diff <= 0) return Infinity;
  return lambdaVac / (2 * Math.PI * Math.sqrt(diff));
}

/**
 * Normalized evanescent field amplitude profile |E(z)| / |E(0+)| = exp(-z / delta) for z >= 0.
 * Returns 1 when theta1 <= theta_c (propagating transmitted wave, delta = Infinity).
 */
export function evanescentField(
  z: number,
  n1: number,
  n2: number,
  theta1: number,
  lambdaVac: number,
): number {
  if (z < 0 || !Number.isFinite(z)) throw new Error('depth z must be non-negative and finite');
  const delta = evanescentPenetrationDepth(n1, n2, theta1, lambdaVac);
  if (!Number.isFinite(delta)) return 1;
  return Math.exp(-z / delta);
}

/**
 * Reflected phase arg(r) in [-pi, pi] for s or p polarization.
 * In TIR (n1 > n2, theta1 > theta_c), |r| = 1 and arg(r) varies smoothly from 0 at theta_c to -pi at grazing.
 */
export function reflectedPhase(n1: IndexInput, n2: IndexInput, theta1: number, pol: Polarization): number {
  const r = pol === 's' ? fresnelRs(n1, n2, theta1) : fresnelRp(n1, n2, theta1);
  return cArg(r);
}

/**
 * Exact three-layer (medium 1 / gap of index n2 and thickness gap / medium 3) power transmittance
 * T_FTIR, valid both below and above the critical angle (optical tunneling when n1 sin theta1 > n2
 * and n1 sin theta1 < n3). Defaults to symmetric prisms (n3 = n1).
 *
 * Uses the exact Airy summation:
 *   t_tot = t_12 t_23 exp(i beta) / (1 + r_12 r_23 exp(2 i beta)),   beta = (2 pi / lambdaVac) q_2 gap,
 *   T = [Re(q_3) / (n1 cos theta1)] |t_tot|^2.
 */
export function ftirTransmission(
  n1: number,
  n2: number,
  gap: number,
  theta1: number,
  lambdaVac: number,
  pol: Polarization,
  n3 = n1,
): number {
  validateRealPositive(n1, 'n1');
  validateRealPositive(n2, 'n2');
  validateRealPositive(n3, 'n3');
  validateIncidentAngle(theta1);
  validateRealPositive(lambdaVac, 'lambdaVac');
  if (gap < 0 || !Number.isFinite(gap)) throw new Error('gap must be non-negative and finite');

  const cos1 = Math.cos(Math.min(theta1, Math.PI / 2));
  if (cos1 < 1e-14) return 0;

  const q1 = complex(n1 * cos1, 0);
  const q2 = transmittedNormalFactor(n1, n2, theta1);
  const q3 = transmittedNormalFactor(n1, n3, theta1);
  if (q3.re <= 0) return 0;

  const n1Sq = complex(n1 * n1, 0);
  const n2Sq = complex(n2 * n2, 0);
  const n3Sq = complex(n3 * n3, 0);

  let r12: Complex;
  let t12: Complex;
  let r23: Complex;
  let t23: Complex;

  if (pol === 's') {
    r12 = cDiv(cSub(q1, q2), cAdd(q1, q2));
    t12 = cDiv(complex(2 * q1.re, 0), cAdd(q1, q2));
    r23 = cDiv(cSub(q2, q3), cAdd(q2, q3));
    t23 = cDiv(complex(2 * q2.re, 2 * q2.im), cAdd(q2, q3));
  } else {
    const a12 = cMul(n2Sq, q1);
    const b12 = cMul(n1Sq, q2);
    r12 = cDiv(cSub(a12, b12), cAdd(a12, b12));
    t12 = cDiv(complex(2 * n1 * n2 * q1.re, 0), cAdd(a12, b12));

    const a23 = cMul(n3Sq, q2);
    const b23 = cMul(n2Sq, q3);
    r23 = cDiv(cSub(a23, b23), cAdd(a23, b23));
    t23 = cDiv(complex(2 * n2 * n3 * q2.re, 2 * n2 * n3 * q2.im), cAdd(a23, b23));
  }

  const k0 = (2 * Math.PI) / lambdaVac;
  // i * beta = i * k0 * (q2.re + i q2.im) * gap = (-k0 * q2.im * gap) + i (k0 * q2.re * gap)
  const iBeta = complex(-k0 * q2.im * gap, k0 * q2.re * gap);
  const expIBeta = cExp(iBeta);
  const exp2IBeta = cExp(complex(2 * iBeta.re, 2 * iBeta.im));

  const num = cMul(cMul(t12, t23), expIBeta);
  const den = cAdd(complex(1, 0), cMul(cMul(r12, r23), exp2IBeta));
  const tTot = cDiv(num, den);

  return (q3.re / q1.re) * cAbs2(tTot);
}

/** Exact three-layer power reflectance R_FTIR (satisfies R_FTIR + T_FTIR = 1 for lossless media). */
export function ftirReflectance(
  n1: number,
  n2: number,
  gap: number,
  theta1: number,
  lambdaVac: number,
  pol: Polarization,
  n3 = n1,
): number {
  validateRealPositive(n1, 'n1');
  validateRealPositive(n2, 'n2');
  validateRealPositive(n3, 'n3');
  validateIncidentAngle(theta1);
  validateRealPositive(lambdaVac, 'lambdaVac');
  if (gap < 0 || !Number.isFinite(gap)) throw new Error('gap must be non-negative and finite');

  const cos1 = Math.cos(Math.min(theta1, Math.PI / 2));
  if (cos1 < 1e-14) return 1;

  const q1 = complex(n1 * cos1, 0);
  const q2 = transmittedNormalFactor(n1, n2, theta1);
  const q3 = transmittedNormalFactor(n1, n3, theta1);

  const n1Sq = complex(n1 * n1, 0);
  const n2Sq = complex(n2 * n2, 0);
  const n3Sq = complex(n3 * n3, 0);

  let r12: Complex;
  let r23: Complex;

  if (pol === 's') {
    r12 = cDiv(cSub(q1, q2), cAdd(q1, q2));
    r23 = cDiv(cSub(q2, q3), cAdd(q2, q3));
  } else {
    const a12 = cMul(n2Sq, q1);
    const b12 = cMul(n1Sq, q2);
    r12 = cDiv(cSub(a12, b12), cAdd(a12, b12));

    const a23 = cMul(n3Sq, q2);
    const b23 = cMul(n2Sq, q3);
    r23 = cDiv(cSub(a23, b23), cAdd(a23, b23));
  }

  const k0 = (2 * Math.PI) / lambdaVac;
  const exp2IBeta = cExp(complex(-2 * k0 * q2.im * gap, 2 * k0 * q2.re * gap));
  const num = cAdd(r12, cMul(r23, exp2IBeta));
  const den = cAdd(complex(1, 0), cMul(cMul(r12, r23), exp2IBeta));
  return cAbs2(cDiv(num, den));
}
