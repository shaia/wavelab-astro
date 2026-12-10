/**
 * Longitudinal waves and sound (Module 12): the bar speed of an elastic rod as the continuum limit
 * of a mass–spring chain, the speed of sound in a fluid and an ideal gas (adiabatic and isothermal),
 * the displacement / particle-velocity / pressure anatomy of a travelling sound wave, intensity and
 * decibels, normal modes of pipes and rods, and reflection at an acoustic interface.
 *
 * Model specification:
 * - System: small longitudinal displacement field xi(x, t) of a thin elastic rod (Young's modulus
 *   Y, density rho) or of a fluid at rest (density rho_0, pressure p_0, bulk modulus B).
 * - Dynamics: rho xi_tt = Y xi_xx (rod; stress sigma = Y xi_x) or rho_0 xi_tt = B xi_xx (fluid;
 *   acoustic pressure p = -B xi_x). Both are Module 08's wave equation with c = sqrt(stiffness / rho).
 * - Gas: ideal gas p = rho R T / M. Sound is adiabatic (p ∝ rho^gamma, so B = gamma p_0); Newton's
 *   isothermal assumption (p ∝ rho, so B = p_0) is kept for comparison.
 * - Travelling wave (course convention): xi = xi_0 cos(k x - omega t), so u = xi_t = omega xi_0 sin(k x - omega t)
 *   and p = -B xi_x = B k xi_0 sin(k x - omega t) = rho c u. Pressure is in phase with particle velocity and a
 *   quarter period out of step with displacement.
 * - Impedance: Z = rho c = sqrt(B rho) [Rayl = kg m^-2 s^-1], the pressure per unit particle velocity of a
 *   right-moving wave. Displacement coefficients follow Module 11 (`junctionCoefficients`); the pressure
 *   coefficients are r_p = -r_xi = (Z2 - Z1)/(Z1 + Z2) and t_p = (Z2/Z1) t_xi = 2 Z2/(Z1 + Z2).
 * - Ends: a rigid (closed) end is a displacement node and pressure antinode (Z2 -> infinity); an ideal open end is
 *   a pressure node and displacement antinode (Z2 -> 0). A real open end of radius a radiates from slightly
 *   beyond the pipe: the interior standing wave extrapolates to zero pressure at L + delta, with
 *   delta ≈ 0.6133 a (unflanged) or 0.8216 a (flanged) in the low-frequency limit k a -> 0.
 * - Valid for |xi_x| << 1 (equivalently |p| << B) over paths short of the shock-formation distance,
 *   wavelengths much longer than the lattice spacing or mean free path, and rods thin compared with the
 *   wavelength (a thicker rod's longitudinal mode is dispersive and slower, Pochhammer–Chree; a plane wave in an
 *   unbounded solid instead uses B + 4G/3). Ignores viscosity, heat conduction and wall losses.
 * - SI units throughout (temperatures in kelvin).
 */

import { chainDispersion } from './coupled';
import { junctionCoefficients, powerCoefficients } from './waves';

/** Molar gas constant [J mol^-1 K^-1] (exact SI value). */
export const R_GAS = 8.314462618;
/** Standard atmosphere [Pa]. */
export const P_ATM = 101325;
/** Reference intensity of the sound intensity level [W m^-2]. */
export const I_REF = 1e-12;
/** Reference RMS pressure of the sound pressure level [Pa]. */
export const P_REF = 20e-6;
/** 0 °C in kelvin. */
export const T0_KELVIN = 273.15;

export interface GasProperties {
  /** heat-capacity ratio gamma = c_p / c_v */
  gamma: number;
  /** molar mass [kg/mol] */
  molarMass: number;
}

export const AIR: GasProperties = { gamma: 1.4, molarMass: 0.02897 };
export const HELIUM: GasProperties = { gamma: 5 / 3, molarMass: 0.0040026 };

/** Media used by the lesson's figures and examples. Gas entries are at 20 °C and 1 atm. */
export type MediumId = 'air' | 'helium' | 'water' | 'steel';

export interface Medium {
  id: MediumId;
  /** density [kg/m^3] */
  rho: number;
  /** the stiffness in c = sqrt(stiffness / rho): adiabatic B for fluids, Young's modulus Y for the steel rod [Pa] */
  stiffness: number;
  /** isothermal stiffness (p_0 for a gas), or null for a liquid or solid */
  isothermalStiffness: number | null;
}

function validatePositive(x: number, name: string): void {
  if (!(x > 0) || !Number.isFinite(x)) throw new Error(`${name} must be positive and finite`);
}

/** Ideal-gas density rho = p M / (R T) [kg/m^3]. */
export function gasDensity(pressure: number, temperature: number, gas: GasProperties): number {
  validatePositive(pressure, 'pressure');
  validatePositive(temperature, 'temperature');
  validatePositive(gas.molarMass, 'molar mass');
  return (pressure * gas.molarMass) / (R_GAS * temperature);
}

const T20 = T0_KELVIN + 20;

export const MEDIA: Record<MediumId, Medium> = {
  air: {
    id: 'air',
    rho: gasDensity(P_ATM, T20, AIR),
    stiffness: AIR.gamma * P_ATM,
    isothermalStiffness: P_ATM,
  },
  helium: {
    id: 'helium',
    rho: gasDensity(P_ATM, T20, HELIUM),
    stiffness: HELIUM.gamma * P_ATM,
    isothermalStiffness: P_ATM,
  },
  water: { id: 'water', rho: 998.2, stiffness: 2.19e9, isothermalStiffness: null },
  steel: { id: 'steel', rho: 7850, stiffness: 200e9, isothermalStiffness: null },
};

/** Longitudinal (bar) speed of a thin elastic rod, c = sqrt(Y / rho) [m/s]. */
export function barSpeed(youngsModulus: number, rho: number): number {
  validatePositive(youngsModulus, "Young's modulus");
  validatePositive(rho, 'density');
  return Math.sqrt(youngsModulus / rho);
}

/** Speed of sound in a fluid, c = sqrt(B / rho) [m/s]. */
export function fluidSpeed(bulkModulus: number, rho: number): number {
  validatePositive(bulkModulus, 'bulk modulus');
  validatePositive(rho, 'density');
  return Math.sqrt(bulkModulus / rho);
}

/** Adiabatic speed of sound in an ideal gas, c = sqrt(gamma R T / M) [m/s] (independent of pressure). */
export function gasSpeedAdiabatic(temperature: number, gas: GasProperties): number {
  validatePositive(temperature, 'temperature');
  validatePositive(gas.gamma, 'gamma');
  validatePositive(gas.molarMass, 'molar mass');
  return Math.sqrt((gas.gamma * R_GAS * temperature) / gas.molarMass);
}

/** Newton's isothermal speed of sound, c = sqrt(R T / M) = sqrt(p_0 / rho_0) [m/s]. */
export function gasSpeedIsothermal(temperature: number, gas: GasProperties): number {
  validatePositive(temperature, 'temperature');
  validatePositive(gas.molarMass, 'molar mass');
  return Math.sqrt((R_GAS * temperature) / gas.molarMass);
}

/** Speed of sound in a preset medium; `isothermal` applies Newton's assumption (gases only). */
export function mediumSpeed(medium: Medium, isothermal = false): number {
  if (isothermal) {
    if (medium.isothermalStiffness === null) throw new Error(`${medium.id} has no isothermal sound speed in this model`);
    return Math.sqrt(medium.isothermalStiffness / medium.rho);
  }
  return Math.sqrt(medium.stiffness / medium.rho);
}

/** Specific acoustic impedance Z = rho c [Rayl = kg m^-2 s^-1]. */
export function acousticImpedance(rho: number, c: number): number {
  validatePositive(rho, 'density');
  validatePositive(c, 'sound speed');
  return rho * c;
}

/**
 * Continuum limit of a longitudinal mass–spring chain (masses m, springs K, spacing a):
 * xi_tt = (K a^2 / m) xi_xx, so c = a sqrt(K / m). For a rod of cross-section A the same chain has
 * rho = m / (A a) and Y = K a / A, so Y / rho = K a^2 / m.
 */
export function chainContinuumSpeed(stiffness: number, mass: number, spacing: number): number {
  validatePositive(stiffness, 'spring constant');
  validatePositive(mass, 'mass');
  validatePositive(spacing, 'spacing');
  return spacing * Math.sqrt(stiffness / mass);
}

/** Spring constant of the chain that reproduces sound speed c with masses m at spacing a: K = m c^2 / a^2 [N/m]. */
export function chainStiffnessForSpeed(c: number, mass: number, spacing: number): number {
  validatePositive(c, 'sound speed');
  validatePositive(mass, 'mass');
  validatePositive(spacing, 'spacing');
  return (mass * c * c) / (spacing * spacing);
}

/** Highest angular frequency the chain carries, omega_max = 2 sqrt(K / m) = 2 c / a [rad/s] (Module 07). */
export function chainCutoff(stiffness: number, mass: number, spacing: number): number {
  return chainDispersion(Math.PI / spacing, spacing, mass, stiffness);
}

/** Pressure amplitude of a travelling wave of displacement amplitude xi_0: p_0 = rho c omega xi_0 [Pa]. */
export function pressureAmplitude(xi0: number, omega: number, rho: number, c: number): number {
  if (!(xi0 >= 0) || !(omega >= 0)) throw new Error('amplitude and frequency must be non-negative');
  return acousticImpedance(rho, c) * omega * xi0;
}

/** Displacement amplitude of a travelling wave of pressure amplitude p_0: xi_0 = p_0 / (rho c omega) [m]. */
export function displacementAmplitude(p0: number, omega: number, rho: number, c: number): number {
  if (!(p0 >= 0)) throw new Error('pressure amplitude must be non-negative');
  validatePositive(omega, 'angular frequency');
  return p0 / (acousticImpedance(rho, c) * omega);
}

/** Time-averaged intensity of a travelling sound wave, I = p_0^2 / (2 rho c) = (1/2) rho c omega^2 xi_0^2 [W/m^2]. */
export function intensityFromPressure(p0: number, rho: number, c: number): number {
  if (!(p0 >= 0)) throw new Error('pressure amplitude must be non-negative');
  return (p0 * p0) / (2 * acousticImpedance(rho, c));
}

/** Sound intensity level L_I = 10 log10(I / 1e-12 W m^-2) [dB]. */
export function intensityLevel(intensity: number): number {
  validatePositive(intensity, 'intensity');
  return 10 * Math.log10(intensity / I_REF);
}

/** Intensity for a given intensity level [W/m^2]. */
export function intensityFromLevel(levelDb: number): number {
  if (!Number.isFinite(levelDb)) throw new Error('level must be finite');
  return I_REF * 10 ** (levelDb / 10);
}

/** Sound pressure level L_p = 20 log10(p_rms / 20 µPa) [dB]. */
export function soundPressureLevel(pRms: number): number {
  validatePositive(pRms, 'RMS pressure');
  return 20 * Math.log10(pRms / P_REF);
}

/** RMS pressure for a given sound pressure level [Pa]. */
export function pRmsFromLevel(levelDb: number): number {
  if (!Number.isFinite(levelDb)) throw new Error('level must be finite');
  return P_REF * 10 ** (levelDb / 20);
}

export interface SoundSample {
  /** displacement xi [m] */
  xi: number;
  /** particle velocity u = xi_t [m/s] */
  u: number;
  /** acoustic (excess) pressure p = -B xi_x [Pa] */
  p: number;
  /** fractional density change (rho - rho_0)/rho_0 = -xi_x */
  densityFraction: number;
}

/**
 * Right-moving harmonic sound wave xi = xi_0 cos(k x - omega t) in a medium of density rho and stiffness B
 * (k = omega / c). Returns displacement, particle velocity, pressure and fractional density at (x, t).
 */
export function travellingSound(
  x: number,
  t: number,
  opts: { xi0: number; omega: number; rho: number; stiffness: number },
): SoundSample {
  const c = fluidSpeed(opts.stiffness, opts.rho);
  const k = opts.omega / c;
  const phase = k * x - opts.omega * t;
  const strain = -k * opts.xi0 * Math.sin(phase); // xi_x
  return {
    xi: opts.xi0 * Math.cos(phase),
    u: opts.omega * opts.xi0 * Math.sin(phase),
    p: -opts.stiffness * strain,
    densityFraction: -strain,
  };
}

/** Pipe or rod boundary pair at x = 0 and x = L. 'open' is a pressure node; 'closed' is a displacement node. */
export type PipeEnds = 'open-open' | 'open-closed' | 'closed-closed';

/** End correction of an open, unflanged (default) or flanged circular pipe of radius a [m]. */
export function endCorrection(radius: number, flanged = false): number {
  if (!(radius >= 0) || !Number.isFinite(radius)) throw new Error('radius must be non-negative and finite');
  return (flanged ? 0.8216 : 0.6133) * radius;
}

/** Number of open ends of a pipe. */
export function openEnds(ends: PipeEnds): number {
  return ends === 'open-open' ? 2 : ends === 'open-closed' ? 1 : 0;
}

/** Effective acoustic length L + (number of open ends) × end correction [m]. */
export function effectiveLength(ends: PipeEnds, length: number, radius = 0, flanged = false): number {
  validatePositive(length, 'length');
  return length + openEnds(ends) * endCorrection(radius, flanged);
}

/**
 * Wavenumber of mode n = 1, 2, ... for a pipe of (effective) length L:
 * open-open and closed-closed: k_n = n pi / L; open-closed: k_n = (2n - 1) pi / (2 L).
 */
export function pipeWavenumber(ends: PipeEnds, n: number, length: number): number {
  if (!Number.isInteger(n) || n < 1) throw new Error('mode number must be a positive integer');
  validatePositive(length, 'length');
  return ends === 'open-closed' ? ((2 * n - 1) * Math.PI) / (2 * length) : (n * Math.PI) / length;
}

/** Cyclic frequencies f_1 ... f_nMax [Hz] of a pipe of length L, sound speed c, optional open-end radius. */
export function pipeFrequencies(
  ends: PipeEnds,
  length: number,
  c: number,
  nMax: number,
  radius = 0,
  flanged = false,
): number[] {
  validatePositive(c, 'sound speed');
  if (!Number.isInteger(nMax) || nMax < 1) throw new Error('nMax must be a positive integer');
  const L = effectiveLength(ends, length, radius, flanged);
  return Array.from({ length: nMax }, (_, i) => (c * pipeWavenumber(ends, i + 1, L)) / (2 * Math.PI));
}

/**
 * Standing-wave shapes of mode n at position x in [0, L] (unit amplitude):
 * xi is the displacement profile, p the pressure profile (p ∝ -xi_x, so the two are a quarter wavelength apart).
 * The open end of an open-closed pipe is at x = 0, its closed end at x = L.
 */
export function pipeModeShape(ends: PipeEnds, n: number, length: number, x: number): { xi: number; p: number } {
  const k = pipeWavenumber(ends, n, length);
  if (ends === 'closed-closed') return { xi: Math.sin(k * x), p: -Math.cos(k * x) };
  // open-open and open-closed (open at x = 0): displacement antinode, pressure node at x = 0
  return { xi: Math.cos(k * x), p: Math.sin(k * x) };
}

export interface AcousticInterface {
  /** displacement (and particle-velocity) reflection coefficient (Z1 - Z2)/(Z1 + Z2) */
  rXi: number;
  /** displacement transmission coefficient 2 Z1/(Z1 + Z2) */
  tXi: number;
  /** pressure reflection coefficient (Z2 - Z1)/(Z1 + Z2) = -rXi */
  rP: number;
  /** pressure transmission coefficient 2 Z2/(Z1 + Z2) = 1 + rP */
  tP: number;
  /** reflected intensity fraction r^2 */
  R: number;
  /** transmitted intensity fraction 4 Z1 Z2 / (Z1 + Z2)^2 */
  T: number;
}

/** Normal-incidence reflection and transmission at an interface between acoustic impedances Z1 and Z2. */
export function acousticInterface(z1: number, z2: number): AcousticInterface {
  const { r, t } = junctionCoefficients(z1, z2);
  const { R, T } = powerCoefficients(z1, z2);
  return { rXi: r, tXi: t, rP: -r, tP: (z2 / z1) * t, R, T };
}

/**
 * Kundt's tube: a rod clamped at its midpoint rings at its fundamental (lambda_rod = 2 L_rod) and drives an air
 * column whose dust piles up every half wavelength d = lambda_air / 2. Equal frequency gives c_rod = c_air L_rod / d.
 */
export function kundtRodSpeed(cAir: number, rodLength: number, nodeSpacing: number): number {
  validatePositive(cAir, 'sound speed in air');
  validatePositive(rodLength, 'rod length');
  validatePositive(nodeSpacing, 'node spacing');
  return (cAir * rodLength) / nodeSpacing;
}

/** Ratio of the thermal diffusion rate D k^2 to omega for a sound wave; << 1 means the compressions are adiabatic. */
export function adiabaticityRatio(frequency: number, c: number, thermalDiffusivity: number): number {
  validatePositive(frequency, 'frequency');
  validatePositive(c, 'sound speed');
  validatePositive(thermalDiffusivity, 'thermal diffusivity');
  const omega = 2 * Math.PI * frequency;
  const k = omega / c;
  return (thermalDiffusivity * k * k) / omega;
}

/** Pitch change in cents between frequencies f_a and f_b: 1200 log2(f_b / f_a). */
export function cents(fA: number, fB: number): number {
  validatePositive(fA, 'frequency');
  validatePositive(fB, 'frequency');
  return 1200 * Math.log2(fB / fA);
}
