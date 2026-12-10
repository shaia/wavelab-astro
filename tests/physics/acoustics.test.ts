import { describe, expect, it } from 'vitest';
import {
  AIR,
  HELIUM,
  MEDIA,
  P_ATM,
  acousticImpedance,
  acousticInterface,
  adiabaticityRatio,
  barSpeed,
  cents,
  chainContinuumSpeed,
  chainCutoff,
  chainStiffnessForSpeed,
  displacementAmplitude,
  effectiveLength,
  endCorrection,
  fluidSpeed,
  gasDensity,
  gasSpeedAdiabatic,
  gasSpeedIsothermal,
  intensityFromLevel,
  intensityFromPressure,
  intensityLevel,
  kundtRodSpeed,
  mediumSpeed,
  pRmsFromLevel,
  pipeFrequencies,
  pipeModeShape,
  pressureAmplitude,
  soundPressureLevel,
  travellingSound,
} from '~/physics/acoustics';
import { simulateString } from '~/physics/waves';

const T20 = 293.15;

describe('acoustics physics (Module 12)', () => {
  it('reproduces the reference sound speeds of air, helium, water and a steel rod', () => {
    expect(MEDIA.air.rho).toBeCloseTo(1.2043, 4);
    expect(mediumSpeed(MEDIA.air)).toBeCloseTo(343.2, 1);
    expect(gasSpeedAdiabatic(273.15, AIR)).toBeCloseTo(331.3, 1);
    expect(mediumSpeed(MEDIA.helium)).toBeCloseTo(1007.4, 1);
    expect(mediumSpeed(MEDIA.water)).toBeCloseTo(1481.2, 1);
    expect(mediumSpeed(MEDIA.steel)).toBeCloseTo(5047.5, 1);
    expect(barSpeed(100e9, 8500)).toBeCloseTo(3430.0, 1);
    expect(() => mediumSpeed(MEDIA.water, true)).toThrow();
  });

  it('gas speed from the medium table equals sqrt(gamma R T / M) and does not depend on pressure', () => {
    expect(mediumSpeed(MEDIA.air)).toBeCloseTo(gasSpeedAdiabatic(T20, AIR), 10);
    expect(mediumSpeed(MEDIA.helium)).toBeCloseTo(gasSpeedAdiabatic(T20, HELIUM), 10);
    for (const p of [0.5 * P_ATM, P_ATM, 3 * P_ATM]) {
      const rho = gasDensity(p, T20, AIR);
      expect(fluidSpeed(AIR.gamma * p, rho)).toBeCloseTo(343.204, 3);
    }
    // c ∝ sqrt(T): 20 °C -> 30 °C sharpens a pipe by 29 cents
    expect(cents(gasSpeedAdiabatic(T20, AIR), gasSpeedAdiabatic(303.15, AIR))).toBeCloseTo(29.04, 2);
  });

  it("Newton's isothermal speed is low by the factor sqrt(gamma)", () => {
    expect(mediumSpeed(MEDIA.air, true)).toBeCloseTo(290.06, 2);
    expect(gasSpeedIsothermal(273.15, AIR)).toBeCloseTo(279.99, 2);
    expect(mediumSpeed(MEDIA.air) / mediumSpeed(MEDIA.air, true)).toBeCloseTo(Math.sqrt(1.4), 12);
    // audible sound is adiabatic: thermal diffusion over a wavelength is a millionth of omega
    expect(adiabaticityRatio(1000, 343.2, 2.2e-5)).toBeLessThan(2e-6);
  });

  it('a mass–spring chain has the continuum speed a sqrt(K/m) and the Module 07 cutoff 2c/a', () => {
    const m = 55.845 * 1.66053907e-27;
    const a = 2.48e-10;
    const c = mediumSpeed(MEDIA.steel);
    const K = chainStiffnessForSpeed(c, m, a);
    expect(K).toBeCloseTo(38.41, 2);
    expect(chainContinuumSpeed(K, m, a)).toBeCloseTo(c, 8);
    expect(chainCutoff(K, m, a)).toBeCloseTo((2 * c) / a, -6);
    expect(chainCutoff(K, m, a) / (2 * Math.PI)).toBeCloseTo(6.479e12, -9);
  });

  it('the longitudinal string model with Y and rho gives the rod speed (same wave equation)', () => {
    // Module 08's solver with "tension" Y A and "mu" rho A is the rod: pulse front moves at sqrt(Y/rho).
    const Y = 200e9;
    const rho = 7850;
    const area = 1e-6;
    const c = barSpeed(Y, rho);
    const length = 10;
    const n = 401;
    const dx = length / (n - 1);
    const y0 = Array.from({ length: n }, (_, i) => Math.exp(-(((i * dx - 3) / 0.2) ** 2)));
    // right-moving pulse: xi_t = -c xi_x
    const v0 = y0.map((_, i) => (i === 0 || i === n - 1 ? 0 : (-c * (y0[i + 1] - y0[i - 1])) / (2 * dx)));
    const dt = (0.5 * dx) / c;
    const nSteps = Math.round(4 / c / dt);
    const run = simulateString({ y0, v0, dx, dt, tension: Y * area, mu: rho * area, nSteps, saveEvery: nSteps });
    const last = run.y[run.y.length - 1];
    let iMax = 0;
    for (let i = 1; i < n; i++) if (last[i] > last[iMax]) iMax = i;
    expect(iMax * dx).toBeCloseTo(7, 1);
  });

  it('pressure leads displacement by a quarter period and equals rho c u in a travelling wave', () => {
    const { rho, stiffness } = MEDIA.air;
    const c = fluidSpeed(stiffness, rho);
    const omega = 2 * Math.PI * 1000;
    const xi0 = 1e-6;
    const Z = acousticImpedance(rho, c);
    for (const x of [0, 0.03, 0.1, 0.2]) {
      const s = travellingSound(x, 1e-4, { xi0, omega, rho, stiffness });
      expect(s.p).toBeCloseTo(Z * s.u, 9);
      expect(s.densityFraction * stiffness).toBeCloseTo(s.p, 9);
    }
    // where xi is at its crest, p = 0; where xi crosses zero going down in x, p is maximal
    expect(travellingSound(0, 0, { xi0, omega, rho, stiffness }).p).toBeCloseTo(0, 12);
    const quarter = (Math.PI / 2) * (c / omega);
    const sq = travellingSound(quarter, 0, { xi0, omega, rho, stiffness });
    expect(sq.xi).toBeCloseTo(0, 12);
    expect(sq.p).toBeCloseTo(pressureAmplitude(xi0, omega, rho, c), 9);
  });

  it('threshold of hearing and threshold of pain at 1 kHz in air', () => {
    const { rho } = MEDIA.air;
    const c = mediumSpeed(MEDIA.air);
    const omega = 2 * Math.PI * 1000;
    const p0 = pRmsFromLevel(0) * Math.SQRT2;
    expect(p0).toBeCloseTo(28.28e-6, 8);
    expect(displacementAmplitude(p0, omega, rho, c)).toBeCloseTo(1.089e-11, 13);
    expect(intensityFromPressure(p0, rho, c)).toBeCloseTo(9.68e-13, 14);
    expect(intensityLevel(intensityFromPressure(p0, rho, c))).toBeCloseTo(-0.14, 2);
    const p120 = pRmsFromLevel(120) * Math.SQRT2;
    expect(displacementAmplitude(p120, omega, rho, c)).toBeCloseTo(10.89e-6, 8);
    expect(p120 / P_ATM).toBeCloseTo(2.79e-4, 6);
    expect(soundPressureLevel(1)).toBeCloseTo(93.98, 2);
    expect(intensityFromLevel(intensityLevel(0.5))).toBeCloseTo(0.5, 12);
  });

  it('pipe harmonics: all n for open-open and closed-closed, odd only for open-closed', () => {
    const c = mediumSpeed(MEDIA.air);
    const oo = pipeFrequencies('open-open', 0.5, c, 4);
    const oc = pipeFrequencies('open-closed', 0.5, c, 4);
    const cc = pipeFrequencies('closed-closed', 0.5, c, 4);
    expect(oo[0]).toBeCloseTo(343.2, 1);
    expect(oo.map((f) => f / oo[0])).toEqual([1, 2, 3, 4].map((v) => expect.closeTo(v, 12)));
    expect(cc).toEqual(oo.map((f) => expect.closeTo(f, 9)));
    expect(oc[0]).toBeCloseTo(171.6, 1);
    expect(oc.map((f) => f / oc[0])).toEqual([1, 3, 5, 7].map((v) => expect.closeTo(v, 12)));
    expect(pipeFrequencies('open-open', 0.5, mediumSpeed(MEDIA.helium), 1)[0]).toBeCloseTo(1007.4, 1);
  });

  it('end corrections lengthen the pipe and lower its pitch', () => {
    const c = mediumSpeed(MEDIA.air);
    expect(endCorrection(0.02)).toBeCloseTo(0.012266, 6);
    expect(effectiveLength('open-open', 0.5, 0.02)).toBeCloseTo(0.52453, 5);
    expect(effectiveLength('closed-closed', 0.5, 0.02)).toBe(0.5);
    expect(pipeFrequencies('open-open', 0.5, c, 1, 0.02)[0]).toBeCloseTo(327.15, 2);
    expect(pipeFrequencies('open-closed', 0.5, c, 1, 0.02)[0]).toBeCloseTo(167.49, 2);
    expect(pipeFrequencies('open-open', 1, c, 1, 0.05)[0]).toBeCloseTo(161.69, 2);
    expect(pipeFrequencies('open-closed', 1, c, 1, 0.05)[0]).toBeCloseTo(83.25, 2);
  });

  it('mode shapes meet the end conditions: open = pressure node, closed = displacement node', () => {
    const L = 0.5;
    for (let n = 1; n <= 4; n++) {
      const oo0 = pipeModeShape('open-open', n, L, 0);
      const ooL = pipeModeShape('open-open', n, L, L);
      expect(oo0.p).toBeCloseTo(0, 12);
      expect(ooL.p).toBeCloseTo(0, 12);
      expect(Math.abs(oo0.xi)).toBeCloseTo(1, 12);
      const ocL = pipeModeShape('open-closed', n, L, L);
      expect(pipeModeShape('open-closed', n, L, 0).p).toBeCloseTo(0, 12);
      expect(ocL.xi).toBeCloseTo(0, 12);
      expect(Math.abs(ocL.p)).toBeCloseTo(1, 12);
      expect(pipeModeShape('closed-closed', n, L, 0).xi).toBeCloseTo(0, 12);
      expect(pipeModeShape('closed-closed', n, L, L).xi).toBeCloseTo(0, 12);
    }
  });

  it('air-to-water: pressure nearly doubles, displacement nearly vanishes, 0.11% of the intensity crosses', () => {
    const zAir = acousticImpedance(MEDIA.air.rho, mediumSpeed(MEDIA.air));
    const zWater = acousticImpedance(MEDIA.water.rho, mediumSpeed(MEDIA.water));
    expect(zAir).toBeCloseTo(413.3, 1);
    expect(zWater).toBeCloseTo(1.4785e6, -2);
    const s = acousticInterface(zAir, zWater);
    expect(s.rP).toBeCloseTo(0.99944, 5);
    expect(s.tP).toBeCloseTo(1.99944, 5);
    expect(s.rXi).toBeCloseTo(-s.rP, 15);
    expect(1 + s.rP).toBeCloseTo(s.tP, 12);
    expect(s.R + s.T).toBeCloseTo(1, 12);
    expect(s.T).toBeCloseTo(1.1176e-3, 7);
    expect(10 * Math.log10(s.T)).toBeCloseTo(-29.52, 2);
    // intensity bookkeeping with pressure: T = (Z1/Z2) tP^2
    expect((zAir / zWater) * s.tP ** 2).toBeCloseTo(s.T, 12);
  });

  it("Kundt's tube recovers a brass rod's speed from the dust spacing", () => {
    const c = mediumSpeed(MEDIA.air);
    const cBrass = barSpeed(100e9, 8500);
    const d = (c * 1.0) / cBrass;
    expect(d).toBeCloseTo(0.10006, 5);
    expect(kundtRodSpeed(c, 1.0, d)).toBeCloseTo(cBrass, 9);
  });

  it('rejects unphysical input', () => {
    expect(() => barSpeed(0, 1)).toThrow();
    expect(() => fluidSpeed(1, -1)).toThrow();
    expect(() => pipeFrequencies('open-open', 0.5, 343, 0)).toThrow();
    expect(() => pipeModeShape('open-open', 0, 0.5, 0)).toThrow();
    expect(() => intensityLevel(0)).toThrow();
  });
});
