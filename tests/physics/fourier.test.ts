import { describe, expect, it } from 'vitest';
import {
  aliasedFrequency,
  cAbs,
  convolve,
  expDecay,
  fourierCoefficients,
  gaussianPulse,
  gaussianSpectrum,
  gibbsOvershoot,
  inverseSpectrum,
  lorentzianSpectrum,
  partialSum,
  periodicDrivenCoefficients,
  pulseTrainCoefficients,
  reconstructMagnitudeOnly,
  rectPulse,
  rmsWidths,
  sawtoothCoefficients,
  sincSpectrum,
  spectrum,
  squareCoefficients,
  triangleCoefficients,
} from '~/physics/fourier';

describe('fourier physics (modules 03 & 04)', () => {
  it('computes square, triangle, sawtooth and pulse-train coefficients matching sampled DFT', () => {
    const N = 256;
    const sq = Array.from({ length: N }, (_, j) => (Math.sin((2 * Math.PI * j) / N) >= 0 ? 1 : -1));
    const cNum = fourierCoefficients(sq, 9);
    const cAna = squareCoefficients(9);
    // Odd harmonics match to ~1/N quadrature error of the jump; even harmonics vanish
    expect(cAbs(cAna[9 + 2])).toBe(0);
    expect(cAbs(cAna[9 + 1])).toBeCloseTo(2 / Math.PI, 12);
    expect(cAbs(cAna[9 + 3]) / cAbs(cAna[9 + 1])).toBeCloseTo(1 / 3, 12);
    expect(cAbs(cNum[9 + 1])).toBeCloseTo(cAbs(cAna[9 + 1]), 2);

    // Triangle decays as 1/n^2
    const cTri = triangleCoefficients(9);
    expect(cAbs(cTri[9 + 3]) / cAbs(cTri[9 + 1])).toBeCloseTo(1 / 9, 12);

    // Sawtooth contains even harmonics and decays as 1/n
    const cSaw = sawtoothCoefficients(9);
    expect(cAbs(cSaw[9 + 2]) / cAbs(cSaw[9 + 1])).toBeCloseTo(1 / 2, 12);

    // Pulse train duty = 0.25 vanishes at n = 4
    const cPulse = pulseTrainCoefficients(0.25, 8);
    expect(cPulse[8].re).toBeCloseTo(0.25, 12);
    expect(cAbs(cPulse[8 + 4])).toBeCloseTo(0, 12);
  });

  it('Gibbs overshoot approaches ~8.95% and does not shrink as nMax grows', () => {
    const g15 = gibbsOvershoot(15);
    const g51 = gibbsOvershoot(51);
    const g151 = gibbsOvershoot(151);
    expect(g15).toBeGreaterThan(0.088);
    expect(g51).toBeCloseTo(0.0895, 3);
    expect(g151).toBeCloseTo(0.0895, 3);
  });

  it('periodic driven oscillator amplifies the 3rd harmonic of a square wave when tuned to 3 omega0', () => {
    const cForce = squareCoefficients(15);
    // Drive fundamental omega0 = 1; resonator omega_nat = 3 (k = 9, m = 1), Q = 20 -> b = 3/20 = 0.15
    const xCoeffs = periodicDrivenCoefficients(cForce, 1, 1, 9, 0.15);
    const amp1 = 2 * cAbs(xCoeffs[15 + 1]);
    const amp3 = 2 * cAbs(xCoeffs[15 + 3]);
    expect(amp3 / amp1).toBeGreaterThan(5);
    // Output at t = 0.2 is real and finite
    expect(Number.isFinite(partialSum(xCoeffs, 1, 0.2))).toBe(true);
  });

  it('FFT spectrum & inverseSpectrum invert to machine precision and match analytic Gaussian/rect/exp pairs', () => {
    const N = 1024;
    const dt = 0.05;
    const t = Array.from({ length: N }, (_, i) => (i - N / 2) * dt);
    const sigma = 0.8;
    const g = Float64Array.from(t, (ti) => gaussianPulse(ti, sigma));
    const sp = spectrum(g, dt);
    const back = inverseSpectrum(sp.re, sp.im, dt);
    for (let i = 0; i < N; i += 16) {
      expect(back.re[i]).toBeCloseTo(g[i], 12);
      expect(back.im[i]).toBeCloseTo(0, 12);
    }
    // Analytic Gaussian transform matches FFT to 1e-10
    for (let i = N / 2 - 40; i <= N / 2 + 40; i += 5) {
      expect(sp.re[i]).toBeCloseTo(gaussianSpectrum(sp.omega[i], sigma), 8);
      expect(sp.im[i]).toBeCloseTo(0, 8);
    }
    // Rect <-> sinc & exp <-> Lorentzian check (endpoint inclusion adds dt = 0.05 to rectangle sum)
    const r = Float64Array.from(t, (ti) => rectPulse(ti, 2.0));
    const spR = spectrum(r, dt);
    expect(Math.abs(spR.re[N / 2] - sincSpectrum(0, 2.0))).toBeLessThanOrEqual(dt + 1e-12);

    const e = Float64Array.from(t, (ti) => expDecay(ti, 1.5));
    const spE = spectrum(e, dt);
    const lor = lorentzianSpectrum(spE.omega[N / 2 + 10], 1.5);
    expect(spE.re[N / 2 + 10]).toBeCloseTo(lor.re, 1);
    expect(spE.im[N / 2 + 10]).toBeCloseTo(lor.im, 1);
  });

  it('satisfies the bandwidth theorem Delta t * Delta omega >= 1/2 with equality for a Gaussian', () => {
    const N = 1024;
    const dt = 0.04;
    const sigma = 0.7;
    const g = Float64Array.from({ length: N }, (_, i) => gaussianPulse((i - N / 2) * dt, sigma));
    const wG = rmsWidths(g, dt);
    expect(wG.deltaT * wG.deltaOmega).toBeCloseTo(0.5, 4);

    const r = Float64Array.from({ length: N }, (_, i) => rectPulse((i - N / 2) * dt, 2.0));
    const wR = rmsWidths(r, dt);
    expect(wR.deltaT * wR.deltaOmega).toBeGreaterThan(0.55);
  });

  it('satisfies convolution theorem (spectrum of convolve equals product of spectra) and aliasing fold', () => {
    const N = 512;
    const dt = 0.05;
    const f = Float64Array.from({ length: N }, (_, i) => gaussianPulse((i - N / 2) * dt, 0.5));
    const g = Float64Array.from({ length: N }, (_, i) => gaussianPulse((i - N / 2) * dt, 0.8));
    const conv = convolve(f, g, dt);
    const spConv = spectrum(conv, dt);
    const spF = spectrum(f, dt);
    const spG = spectrum(g, dt);
    for (let i = N / 2 - 20; i <= N / 2 + 20; i++) {
      const prodRe = spF.re[i] * spG.re[i] - spF.im[i] * spG.im[i];
      expect(spConv.re[i]).toBeCloseTo(prodRe, 10);
    }
    // Aliasing: 8 Hz sampled at 10 Hz folds to 2 Hz
    expect(aliasedFrequency(8, 10)).toBeCloseTo(2, 12);
    expect(aliasedFrequency(3, 10)).toBeCloseTo(3, 12);
    // Magnitude-only reconstruction shifts an off-centre pulse back to t = 0
    const shifted = Float64Array.from({ length: N }, (_, i) => gaussianPulse((i - N / 2) * dt - 3.0, 0.4));
    const magOnly = reconstructMagnitudeOnly(shifted, dt);
    expect(magOnly[N / 2]).toBeGreaterThan(0.95);
  });
});
