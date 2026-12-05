import { describe, expect, it } from 'vitest';
import {
  C_LIGHT,
  EPS_0,
  MU_0,
  SELLMEIER_MATERIALS,
  Z_0,
  absorptionCoefficient,
  amplitudeFromIntensity,
  energyDensities,
  groupIndex,
  groupIndexFromLambda,
  intensityFromAmplitude,
  lorentzSusceptibility,
  magneticAmplitude,
  momentumDensity,
  penetrationDepth,
  planeWaveFields,
  plasmaFrequencySq,
  poynting,
  radiationPressure,
  refractiveIndex,
  sellmeier,
  speedFromConstants,
  vecDot,
  vecNorm,
} from '~/physics/em';
import { omegaMaterialSketch } from '~/physics/waves';

describe('em physics (Part V: modules 14, 15, 16)', () => {
  it('reproduces c = 1/sqrt(mu0 eps0), vacuum impedance Z0, and exact plane-wave triad', () => {
    expect(speedFromConstants(MU_0, EPS_0)).toBeCloseTo(C_LIGHT, 6);
    expect(Z_0).toBeCloseTo(376.7303, 3);

    const kMag = 2 * Math.PI / 500e-9;
    const omega = C_LIGHT * kMag;
    const kVec: [number, number, number] = [0, 0, kMag];
    const pol: [number, number, number] = [1, 0, 0];
    const e0 = 870;
    const { E, B } = planeWaveFields([0.1, -0.3, 0], 0, e0, kVec, omega, pol);

    // Transversality, orthogonality, right-handedness, and B0 = E0 / c
    expect(vecDot(E, kVec)).toBeCloseTo(0, 12);
    expect(vecDot(B, kVec)).toBeCloseTo(0, 12);
    expect(vecDot(E, B)).toBeCloseTo(0, 12);
    expect(E[0]).toBeCloseTo(e0, 10);
    expect(B[1]).toBeCloseTo(e0 / C_LIGHT, 12);
    expect(vecNorm(B) / vecNorm(E)).toBeCloseTo(1 / C_LIGHT, 12);

    // Rejects longitudinal polarization and off-dispersion omega
    expect(() => planeWaveFields([0, 0, 0], 0, 1, [0, 0, kMag], omega, [0, 0, 1])).toThrow(/transverse/);
    expect(() => planeWaveFields([0, 0, 0], 0, 1, [0, 0, kMag], omega * 1.1, [1, 0, 0])).toThrow(/omega = c/);
  });

  it('satisfies pointwise equipartition uE = uB, S = c u kHat, Poynting continuity, and sunlight calibration', () => {
    const kMag = 10;
    const omega = C_LIGHT * kMag;
    const e0 = amplitudeFromIntensity(1000); // sunlight ~ 868.0 V/m
    expect(e0).toBeCloseTo(868.02, 1);
    expect(magneticAmplitude(e0)).toBeCloseTo(2.8954e-6, 9);
    expect(intensityFromAmplitude(e0)).toBeCloseTo(1000, 10);

    // Pointwise equipartition & S = c u kHat + whole-period mean <S> = I
    const period = (2 * Math.PI) / omega;
    const nSamples = 200;
    let sumS = 0;
    let sumU = 0;
    for (let i = 0; i < nSamples; i++) {
      const t = (i * period) / nSamples;
      const { E, B } = planeWaveFields([0, 0, 0.13], t, e0, [0, 0, kMag], omega, [1, 0, 0]);
      const { uE, uB, u } = energyDensities(E, B);
      const S = poynting(E, B);
      expect(uE).toBeCloseTo(uB, 14);
      expect(S[2]).toBeCloseTo(C_LIGHT * u, 8);
      expect(momentumDensity(S)[2]).toBeCloseTo(S[2] / (C_LIGHT * C_LIGHT), 16);
      sumS += S[2];
      sumU += u;
    }
    expect(sumS / nSamples).toBeCloseTo(1000, 8);
    expect((C_LIGHT * sumU) / nSamples).toBeCloseTo(1000, 8);

    // Radiation pressure at 1 AU (1361 W/m^2) on a perfect mirror (R = 1)
    expect(radiationPressure(1361, 0)).toBeCloseTo(1361 / C_LIGHT, 12);
    expect(radiationPressure(1361, 1)).toBeCloseTo((2 * 1361) / C_LIGHT, 12);
  });

  it('matches lossless Lorentz index to Part IV omegaMaterialSketch, Sellmeier glass values, and group index', () => {
    const w0 = 8.0;
    const wp = 6.0;
    const wp2 = wp * wp;

    // Cross-part consistency: gamma -> 0 limit of refractiveIndex matches omegaMaterialSketch!
    const kTest = 2.5;
    const wFromSketch = omegaMaterialSketch(kTest, w0, wp, 1);
    const { n: nLorentz, kappa: kLorentz } = refractiveIndex(wFromSketch, w0, 0, wp2);
    expect(kLorentz).toBeCloseTo(0, 12);
    expect(nLorentz * wFromSketch).toBeCloseTo(kTest, 10);

    // Passive loss sign under e^{-i omega t}: chiIm > 0 and kappa > 0 near resonance
    const res = refractiveIndex(w0, w0, 0.5, wp2);
    expect(res.chiIm).toBeGreaterThan(0);
    expect(res.kappa).toBeGreaterThan(0);
    expect(lorentzSusceptibility(w0, w0, 0.5, wp2).re).toBeCloseTo(0, 12);

    // Dilute high-frequency X-ray limit: n < 1 above resonance
    const above = refractiveIndex(20, w0, 0.1, 4.0);
    expect(above.n).toBeLessThan(1);

    // Beer-Lambert alpha = 4 pi kappa / lambda and penetration depth 1 / alpha
    const alpha = absorptionCoefficient(1e-4, 500e-9);
    expect(alpha).toBeCloseTo((4 * Math.PI * 1e-4) / 500e-9, 6);
    expect(penetrationDepth(1e-4, 500e-9)).toBeCloseTo(1 / alpha, 12);

    // Plasma frequency scale check
    expect(plasmaFrequencySq(1e12)).toBeGreaterThan(0);

    // Verified Sellmeier d-line (587.6 nm = 0.5876 um) glass indices & group index n_g > n
    const bk7 = SELLMEIER_MATERIALS.bk7;
    const silica = SELLMEIER_MATERIALS.silica;
    const sf11 = SELLMEIER_MATERIALS.sf11;
    expect(sellmeier(0.5876, bk7.b, bk7.c)).toBeCloseTo(1.5168, 4);
    expect(sellmeier(0.5876, silica.b, silica.c)).toBeCloseTo(1.4585, 4);
    expect(sellmeier(0.5876, sf11.b, sf11.c)).toBeCloseTo(1.7847, 4);

    // Group index by omega (with default relative step at SI optical frequency!) vs by lambda agree identically
    const lamUm = 0.5876;
    const omegaVis = (2 * Math.PI * C_LIGHT) / (lamUm * 1e-6);
    const ngLam = groupIndexFromLambda(lamUm, (l) => sellmeier(l, bk7.b, bk7.c));
    const ngOm = groupIndex(omegaVis, (w) => sellmeier(((2 * Math.PI * C_LIGHT) / w) * 1e6, bk7.b, bk7.c));
    expect(ngLam).toBeGreaterThan(1.5168);
    expect(ngLam).toBeCloseTo(ngOm, 5);
  });
});
