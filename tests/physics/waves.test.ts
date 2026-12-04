import { describe, expect, it } from 'vitest';
import {
  cflMaxDt,
  dalembertSolution,
  energyFlux,
  impedance,
  junctionCoefficients,
  kineticDensity,
  potentialDensity,
  powerCoefficients,
  simulateString,
  sinusoidalMeanPower,
  spatialGradient,
  topGridModeAmplitude,
  totalEnergy,
  vonNeumannGrowth,
  waveSpeed,
} from '~/physics/waves';

describe('waves physics (modules 08, 09, 10)', () => {
  it('computes wave speed, impedance, CFL bound, and mean power accurately', () => {
    expect(waveSpeed(4.0, 0.01)).toBeCloseTo(20.0, 12);
    expect(impedance(4.0, 0.01)).toBeCloseTo(0.2, 12);
    expect(cflMaxDt(0.002, 100)).toBeCloseTo(2e-5, 12);
    // Exact mean power for mu=0.08, T=120, f=8 Hz, A=0.025 m is 2.446 W (WaveLab Q-09-4 had 6.1 W typo)
    const p = sinusoidalMeanPower(0.025, 2 * Math.PI * 8, 120, 0.08);
    expect(p).toBeCloseTo(2.4464, 3);
  });

  it('reproduces dAlembert pluck exactly at S = 1 and converges at O(dx^2) for S = 0.5', () => {
    const T = 4.0;
    const mu = 0.01;
    const v = waveSpeed(T, mu); // 20 m/s
    const L = 4.0;
    const tri = (s: number) => 0.01 * Math.max(0, 1 - Math.abs(s - 2.0) / 0.4);

    // Magic step S = 1 reproduces a pluck to machine precision
    const cells = 400;
    const dx = L / cells;
    const x = Float64Array.from({ length: cells + 1 }, (_, i) => i * dx);
    const y0 = Float64Array.from(x, (xi) => tri(xi));
    const v0 = new Float64Array(cells + 1);
    const run1 = simulateString({ y0, v0, dx, dt: cflMaxDt(dx, v), tension: T, mu, nSteps: 100, saveEvery: 100 });
    const exact1 = dalembertSolution(tri, v, x, run1.times[1]);
    let maxDiff = 0;
    for (let i = 0; i < x.length; i++) maxDiff = Math.max(maxDiff, Math.abs(run1.y[1][i] - exact1[i]));
    expect(maxDiff).toBeLessThan(1e-13);

    // S = 0.5 converges second-order on a smooth Gaussian
    const gauss = (s: number) => 0.01 * Math.exp(-(((s - 2.0) / 0.2) ** 2));
    const errFor = (nCells: number) => {
      const h = L / nCells;
      const xg = Float64Array.from({ length: nCells + 1 }, (_, i) => i * h);
      const dt = 0.5 * h / v;
      const steps = Math.round(0.04 / dt);
      const run = simulateString({
        y0: Float64Array.from(xg, (xi) => gauss(xi)),
        v0: new Float64Array(nCells + 1),
        dx: h,
        dt,
        tension: T,
        mu,
        nSteps: steps,
        saveEvery: steps,
      });
      const ex = dalembertSolution(gauss, v, xg, run.times[1]);
      let sq = 0;
      for (let i = 0; i < xg.length; i++) sq += (run.y[1][i] - ex[i]) ** 2;
      return Math.sqrt(sq / xg.length);
    };
    const eCoarse = errFor(200);
    const eFine = errFor(400);
    expect(eCoarse / eFine).toBeGreaterThan(3.9);
    expect(eCoarse / eFine).toBeLessThan(4.1);
  });

  it('rejects S > 1 by default and matches von Neumann growth factor when allowUnstable is true', () => {
    const T = 4.0;
    const mu = 0.01;
    const v = waveSpeed(T, mu);
    const cells = 200;
    const dx = 1.0 / cells;
    const x = Float64Array.from({ length: cells + 1 }, (_, i) => i * dx);
    const y0 = Float64Array.from(x, (xi) => 0.01 * Math.exp(-(((xi - 0.5) / 0.05) ** 2)));
    const v0 = new Float64Array(cells + 1);

    expect(() =>
      simulateString({ y0, v0, dx, dt: 1.01 * cflMaxDt(dx, v), tension: T, mu, nSteps: 10 }),
    ).toThrow(/Courant/);

    expect(vonNeumannGrowth(1.0)).toBe(1);
    expect(vonNeumannGrowth(1.01)).toBeCloseTo(1.3266, 3);

    const unstable = simulateString({
      y0,
      v0,
      dx,
      dt: 1.01 * cflMaxDt(dx, v),
      tension: T,
      mu,
      nSteps: 145,
      allowUnstable: true,
    });
    expect(topGridModeAmplitude(unstable.y[145])).toBeGreaterThan(0.01);
  });

  it('satisfies pointwise equipartition u_K = u_P, P = v u, and total energy conservation on reflection', () => {
    const T = 4.0;
    const mu = 0.01;
    const v = waveSpeed(T, mu);
    const L = 4.0;
    const cells = 800;
    const dx = L / cells;
    const x = Float64Array.from({ length: cells + 1 }, (_, i) => i * dx);
    const w = 0.15;
    const y0 = Float64Array.from(x, (xi) => 0.01 * Math.exp(-(((xi - 1.0) / w) ** 2)));
    const slope0 = Float64Array.from(x, (xi, i) => (-2 * (xi - 1.0) * y0[i]) / (w * w));
    const v0 = Float64Array.from(slope0, (s) => -v * s);

    const dt = 0.5 * cflMaxDt(dx, v);
    const run = simulateString({ y0, v0, dx, dt, tension: T, mu, nSteps: 200, saveEvery: 200 });
    const yEnd = run.y[1];
    const vEnd = run.dydt[1];
    const dydx = spatialGradient(yEnd, dx);

    let maxU = 0;
    let maxGap = 0;
    let maxFluxGap = 0;
    for (let i = 2; i < cells - 2; i++) {
      const uk = kineticDensity(vEnd[i], mu);
      const up = potentialDensity(dydx[i], T);
      const u = uk + up;
      const p = energyFlux(dydx[i], vEnd[i], T);
      if (u > maxU) maxU = u;
      maxGap = Math.max(maxGap, Math.abs(uk - up));
      maxFluxGap = Math.max(maxFluxGap, Math.abs(p / v - u));
    }
    expect(maxGap / maxU).toBeLessThan(1e-3);
    expect(maxFluxGap / maxU).toBeLessThan(1e-4);

    const e0 = totalEnergy(run.y[0], run.dydt[0], dx, T, mu);
    const e1 = totalEnergy(yEnd, vEnd, dx, T, mu);
    expect(Math.abs(e1 - e0) / e0).toBeLessThan(1e-3);
  });

  it('obeys junction matching 1 + r = t, energy conservation R + T = 1, and sign inversion at Z2 > Z1', () => {
    const heavyToLight = junctionCoefficients(2.0, 1.0);
    expect(heavyToLight.r).toBeCloseTo(1 / 3, 12);
    expect(heavyToLight.t).toBeCloseTo(4 / 3, 12);
    expect(1 + heavyToLight.r).toBeCloseTo(heavyToLight.t, 12);

    const lightToHeavy = junctionCoefficients(1.0, 2.0);
    expect(lightToHeavy.r).toBeCloseTo(-1 / 3, 12);
    expect(lightToHeavy.t).toBeCloseTo(2 / 3, 12);

    // Power split is symmetric in direction and sums to 1 even when t > 1
    const pHL = powerCoefficients(10, 1);
    const pLH = powerCoefficients(1, 10);
    expect(pHL.R + pHL.T).toBeCloseTo(1, 14);
    expect(pHL.R).toBeCloseTo(pLH.R, 14);
    expect(pHL.T).toBeCloseTo(pLH.T, 14);
    expect(pHL.T).toBeLessThan(0.35); // t = 1.818 > 1 yet T = 0.331
  });
});
