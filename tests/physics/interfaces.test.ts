import { describe, expect, it } from 'vitest';
import {
  apparentDepthParaxial,
  brewsterAngle,
  criticalAngle,
  evanescentField,
  evanescentPenetrationDepth,
  fermatStationaryX,
  fermatTravelTime,
  fresnelRp,
  fresnelRs,
  fresnelTp,
  fresnelTs,
  ftirReflectance,
  ftirTransmission,
  reflectance,
  reflectedPhase,
  reflectedPolarizationDegree,
  slabLateralShift,
  snellAngle,
  transmittance,
  unpolarizedReflectance,
} from '~/physics/interfaces';
import { cAbs, complex } from '~/physics/phasors';
import { junctionCoefficients, powerCoefficients } from '~/physics/waves';

const DEG = Math.PI / 180;

describe('Part VI interfaces physics (Modules 17–19)', () => {
  it('Snell reversibility, Fermat stationary time, apparent depth, and slab lateral shift (Module 17)', () => {
    // Reversibility: air (1.0) -> BK7 (1.5185) -> air (1.0)
    for (const deg of [0, 15, 30, 45, 60, 78]) {
      const th1 = deg * DEG;
      const into = snellAngle(1.0, 1.5185, th1);
      expect(into.isTir).toBe(false);
      expect(into.theta2).not.toBeNull();
      const back = snellAngle(1.5185, 1.0, into.theta2!);
      expect(back.theta2!).toBeCloseTo(th1, 12);
    }

    // Fermat stationary crossing matches snellAngle to < 1e-11
    const h1 = 1.2;
    const h2 = 0.8;
    const d = 1.5;
    const stat = fermatStationaryX(h1, h2, d, 1.0, 1.333);
    const snellCheck = snellAngle(1.0, 1.333, stat.theta1);
    expect(stat.theta2).toBeCloseTo(snellCheck.theta2!, 11);
    // Strict minimum check
    expect(fermatTravelTime(stat.x + 1e-4, h1, h2, d, 1.0, 1.333)).toBeGreaterThan(stat.time);
    expect(fermatTravelTime(stat.x - 1e-4, h1, h2, d, 1.0, 1.333)).toBeGreaterThan(stat.time);

    // Spearfisher apparent depth in water (n = 1.333)
    expect(apparentDepthParaxial(1.0, 1.333, 1.0)).toBeCloseTo(0.750188, 5);

    // Parallel slab lateral shift: 10 mm glass (n=1.50) at 45 deg
    const th2 = Math.asin(Math.sin(45 * DEG) / 1.5);
    const expectedShift = (0.01 * Math.sin(45 * DEG - th2)) / Math.cos(th2);
    expect(slabLateralShift(0.01, 1.0, 1.5, 45 * DEG)).toBeCloseTo(expectedShift, 12);
  });

  it('Fresnel conservation (R + T = 1), Hecht sign convention, Brewster zero, and Module 10 unification (Module 18)', () => {
    const pairs: [number, number][] = [
      [1.0, 1.5],
      [1.5, 1.0],
      [1.0, 1.333],
      [1.5185, 1.7912],
    ];
    for (const [n1, n2] of pairs) {
      // Exact Module 10 string-junction unification at normal incidence
      const j = junctionCoefficients(n1, n2);
      const p = powerCoefficients(n1, n2);
      const rs0 = fresnelRs(n1, n2, 0);
      const ts0 = fresnelTs(n1, n2, 0);
      const rp0 = fresnelRp(n1, n2, 0);
      const tp0 = fresnelTp(n1, n2, 0);

      expect(rs0.re).toBeCloseTo(j.r, 14);
      expect(rs0.im).toBeCloseTo(0, 14);
      expect(ts0.re).toBeCloseTo(j.t, 14);
      // Hecht convention pinned: r_p(0) == -r_s(0)
      expect(rp0.re).toBeCloseTo(-rs0.re, 14);
      expect(tp0.re).toBeCloseTo(ts0.re, 14);
      expect(reflectance(n1, n2, 0, 's')).toBeCloseTo(p.R, 14);
      expect(transmittance(n1, n2, 0, 's')).toBeCloseTo(p.T, 14);

      // Brewster angle exact zero of r_p, theta_B + theta_2 = pi/2, and T_p = 1
      const thB = brewsterAngle(n1, n2);
      expect(cAbs(fresnelRp(n1, n2, thB))).toBeLessThan(1e-14);
      expect(reflectance(n1, n2, thB, 'p')).toBeLessThan(1e-28);
      expect(transmittance(n1, n2, thB, 'p')).toBeCloseTo(1, 14);
      expect(reflectedPolarizationDegree(n1, n2, thB)).toBeCloseTo(1, 14);
      expect(thB + snellAngle(n1, n2, thB).theta2!).toBeCloseTo(Math.PI / 2, 14);

      // Dense angular sweep: R + T = 1 and t_s = 1 + r_s everywhere
      for (let deg = 0; deg <= 89; deg += 1) {
        const th = deg * DEG;
        const rs = fresnelRs(n1, n2, th);
        const ts = fresnelTs(n1, n2, th);
        expect(ts.re).toBeCloseTo(1 + rs.re, 13);
        expect(ts.im).toBeCloseTo(rs.im, 13);

        for (const pol of ['s', 'p'] as const) {
          const R = reflectance(n1, n2, th, pol);
          const T = transmittance(n1, n2, th, pol);
          expect(R + T).toBeCloseTo(1, 13);
        }
      }
    }

    // Classic benchmark numbers: 4% glass at normal incidence, water Brewster ~53.12 deg, glass Brewster ~56.31 deg
    expect(unpolarizedReflectance(1.0, 1.5, 0)).toBeCloseTo(0.04, 12);
    expect(brewsterAngle(1.0, 1.333) / DEG).toBeCloseTo(53.123, 2);
    expect(brewsterAngle(1.0, 1.5) / DEG).toBeCloseTo(56.31, 2);

    // Complex absorbing medium (e.g. metal/lossy glass): |r| < 1 and finite
    const rMetal = fresnelRs(1.0, complex(0.2, 3.0), 30 * DEG);
    expect(cAbs(rMetal)).toBeGreaterThan(0.9);
    expect(cAbs(rMetal)).toBeLessThan(1.0);
  });

  it('TIR critical angle, exact R = 1, evanescent penetration depth scaling, and exact FTIR tunneling (Module 19)', () => {
    // Glass-air critical angle: arcsin(1/1.5) = 41.8103 deg; water-air: arcsin(1/1.333) = 48.606 deg
    const tcGlass = criticalAngle(1.5, 1.0);
    expect(tcGlass / DEG).toBeCloseTo(41.8103, 3);
    expect(criticalAngle(1.333, 1.0) / DEG).toBeCloseTo(48.606, 2);
    expect(() => criticalAngle(1.0, 1.5)).toThrow();

    // At critical angle, theta2 = pi/2 and delta = Infinity
    expect(snellAngle(1.5, 1.0, tcGlass).theta2!).toBeCloseTo(Math.PI / 2, 10);
    expect(evanescentPenetrationDepth(1.5, 1.0, tcGlass - 0.01, 550e-9)).toBe(Infinity);

    // Above critical: R = 1 to machine precision, T = 0, phase shifts continuous and negative under e^{-i omega t}
    const lam = 550e-9;
    for (const deg of [45, 50, 60, 75, 85]) {
      const th = deg * DEG;
      expect(snellAngle(1.5, 1.0, th).isTir).toBe(true);
      for (const pol of ['s', 'p'] as const) {
        expect(reflectance(1.5, 1.0, th, pol)).toBeCloseTo(1, 14);
        expect(transmittance(1.5, 1.0, th, pol)).toBe(0);
      }
      const phiS = reflectedPhase(1.5, 1.0, th, 's');
      const phiP = reflectedPhase(1.5, 1.0, th, 'p');
      expect(phiS).toBeLessThan(0);
      expect(phiP).toBeLessThan(0);
    }

    // Penetration depth scaling: proportional to lambda (exponent 1.00)
    const th45 = 45 * DEG;
    const d1 = evanescentPenetrationDepth(1.5, 1.0, th45, 500e-9);
    const d2 = evanescentPenetrationDepth(1.5, 1.0, th45, 1000e-9);
    expect(d2 / d1).toBeCloseTo(2.0, 14);
    expect(evanescentField(d1, 1.5, 1.0, th45, 500e-9)).toBeCloseTo(Math.E ** -1, 14);

    // FTIR limits: gap -> 0 gives T = 1 (symmetric prisms), R + T = 1 everywhere, large-gap log slope = -2/delta
    const delta45 = evanescentPenetrationDepth(1.5, 1.0, th45, lam);
    for (const pol of ['s', 'p'] as const) {
      expect(ftirTransmission(1.5, 1.0, 0, th45, lam, pol)).toBeCloseTo(1, 14);
      // Asymmetric n3 = 1.333 at gap = 0 matches bare 1.5 -> 1.333 transmittance
      expect(ftirTransmission(1.5, 1.0, 0, th45, lam, pol, 1.333)).toBeCloseTo(
        transmittance(1.5, 1.333, th45, pol),
        13,
      );
      for (const gLam of [0, 0.1, 0.25, 0.5, 1.0, 2.0]) {
        const T = ftirTransmission(1.5, 1.0, gLam * lam, th45, lam, pol);
        const R = ftirReflectance(1.5, 1.0, gLam * lam, th45, lam, pol);
        expect(R + T).toBeCloseTo(1, 13);
      }
      // Large-gap exponential slope: d(ln T)/d(gap) * delta -> -2
      const gA = 2.0 * lam;
      const gB = 3.0 * lam;
      const tA = ftirTransmission(1.5, 1.0, gA, th45, lam, pol);
      const tB = ftirTransmission(1.5, 1.0, gB, th45, lam, pol);
      const slope = Math.log(tB / tA) / (gB - gA);
      expect(slope * delta45).toBeCloseTo(-2, 3);
    }

    // Fresnel rhomb check: crown glass (n1 = 1.51, n2 = 1.00) at 54.6 deg gives |phi_p - phi_s| ~= 45.0 deg
    const thRhomb = 54.6 * DEG;
    const dPhiDeg =
      Math.abs(reflectedPhase(1.51, 1.0, thRhomb, 'p') - reflectedPhase(1.51, 1.0, thRhomb, 's')) / DEG;
    expect(dPhiDeg).toBeCloseTo(45.0, 1);
  });
});
