import { describe, expect, it } from 'vitest';
import {
  cflMaxDt,
  dalembertSolution,
  energyFlux,
  envelopeCentroid,
  envelopeRmsWidth,
  gaussianPacket,
  groupVelocity,
  groupVelocityDispersion,
  impedance,
  junctionCoefficients,
  kineticDensity,
  modalDecompose,
  modalEnergies,
  modalSynthesize,
  modeShape,
  modeWavenumbers,
  omegaDeepWater,
  omegaLattice,
  omegaMaterialSketch,
  omegaNondispersive,
  omegaPlasma,
  phaseVelocity,
  pluckShape,
  pluckSineCoeff,
  potentialDensity,
  powerCoefficients,
  propagateDispersive,
  simulateString,
  sinusoidalMeanPower,
  spatialGradient,
  spreadingTime,
  topGridModeAmplitude,
  totalEnergy,
  trackEnvelope,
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

describe('waves physics (Part IV: modules 11, 12, 13)', () => {
  it('computes cavity mode ladders, orthonormal shapes, and exact triangular pluck decomposition', () => {
    const L = 1.0;
    const kFF = modeWavenumbers(4, L, 'fixed-fixed');
    const kFO = modeWavenumbers(4, L, 'fixed-free');
    const kOO = modeWavenumbers(4, L, 'free-free');
    expect(kFF[0]).toBeCloseTo(Math.PI, 12);
    expect(kFO[0]).toBeCloseTo(0.5 * Math.PI, 12);
    expect(kFO[1]).toBeCloseTo(1.5 * Math.PI, 12);
    expect(kOO[0]).toBe(0);
    expect(kOO[1]).toBeCloseTo(Math.PI, 12);

    // Orthonormality on [0, L]
    const nPts = 401;
    const x = Float64Array.from({ length: nPts }, (_, i) => (i * L) / (nPts - 1));
    const dx = L / (nPts - 1);
    const p1 = modeShape(x, 1, L, 'fixed-free');
    const p2 = modeShape(x, 2, L, 'fixed-free');
    let norm1 = 0;
    let cross = 0;
    for (let j = 0; j < nPts - 1; j++) {
      norm1 += 0.5 * dx * (p1[j] * p1[j] + p1[j + 1] * p1[j + 1]);
      cross += 0.5 * dx * (p1[j] * p2[j] + p1[j + 1] * p2[j + 1]);
    }
    expect(norm1).toBeCloseTo(1, 5);
    expect(Math.abs(cross)).toBeLessThan(1e-5);

    // Triangular pluck at L/2 has zero even harmonics and matches closed-form coefficients & Parseval energy
    const h = 0.01;
    const T = 40;
    const mu = 0.01;
    const v = waveSpeed(T, mu);
    const psi0 = pluckShape(x, L, 0.5 * L, h);
    const coeffs = modalDecompose(psi0, x, L, 80, 'fixed-fixed');
    expect(Math.abs(coeffs[1])).toBeLessThan(1e-12); // n = 2 silent!
    expect(Math.abs(coeffs[3])).toBeLessThan(1e-12); // n = 4 silent!
    const exact1 = Math.sqrt(L / 2) * pluckSineCoeff(1, L, 0.5 * L, h);
    expect(coeffs[0]).toBeCloseTo(exact1, 5);

    // Modal energies sum to exact triangular pluck potential energy 2 T h^2 / L
    const k80 = modeWavenumbers(80, L, 'fixed-fixed');
    const eModes = modalEnergies(coeffs, k80, v, mu);
    const sumE = eModes.reduce((acc, val) => acc + val, 0);
    const exactE = (2 * T * h * h) / L;
    expect(Math.abs(sumE - exactE) / exactE).toBeLessThan(6e-3);

    // Modal synthesis reproduces FDTD evolution of the pluck
    const tCheck = 0.005;
    const synth = modalSynthesize(coeffs, x, tCheck, L, v, 'fixed-fixed');
    const dt = 0.5 * cflMaxDt(dx, v);
    const steps = Math.round(tCheck / dt);
    const fdtd = simulateString({ y0: psi0, v0: new Float64Array(nPts), dx, dt, tension: T, mu, nSteps: steps, saveEvery: steps });
    let l2 = 0;
    for (let i = 0; i < nPts; i++) l2 += (synth[i] - fdtd.y[1][i]) ** 2;
    expect(Math.sqrt(l2 / nPts) / h).toBeLessThan(5e-3);
  });

  it('verifies phase/group velocities across all dispersion families', () => {
    // Deep water: v_g = v_p / 2 identically
    const k0 = 4.0;
    const vpWater = phaseVelocity((k) => omegaDeepWater(k), k0);
    const vgWater = groupVelocity((k) => omegaDeepWater(k), k0);
    expect(vgWater / vpWater).toBeCloseTo(0.5, 8);

    // Plasma / waveguide: v_p > c, v_g < c, v_p * v_g = c^2
    const c = 3.0;
    const wc = 5.0;
    const vpPl = phaseVelocity((k) => omegaPlasma(k, wc, c), 2.0);
    const vgPl = groupVelocity((k) => omegaPlasma(k, wc, c), 2.0);
    expect(vpPl).toBeGreaterThan(c);
    expect(vgPl).toBeLessThan(c);
    expect(vpPl * vgPl).toBeCloseTo(c * c, 8);

    // Lattice: v_g -> 0 at Brillouin zone edge k = pi / a and v_p = v_g -> omega_max * a / 2 as k -> 0
    const a = 0.25;
    const wMax = 10;
    expect(groupVelocity((k) => omegaLattice(k, wMax, a), 1e-3)).toBeCloseTo(0.5 * wMax * a, 5);
    expect(Math.abs(groupVelocity((k) => omegaLattice(k, wMax, a), Math.PI / a - 1e-6, 1e-7))).toBeLessThan(1e-4);

    // Material sketch: low-k speed c / n0 and normal dispersion v_g < v_p < c
    const w0 = 10;
    const wp = 6;
    const n0 = Math.sqrt(1 + (wp * wp) / (w0 * w0));
    expect(phaseVelocity((k) => omegaMaterialSketch(k, w0, wp, 1), 1e-3)).toBeCloseTo(1 / n0, 5);
    const vpMat = phaseVelocity((k) => omegaMaterialSketch(k, w0, wp, 1), 6.0);
    const vgMat = groupVelocity((k) => omegaMaterialSketch(k, w0, wp, 1), 6.0);
    expect(vgMat).toBeLessThan(vpMat);
    expect(vpMat).toBeLessThan(1);
  });

  it('propagates packets unitarily, translates rigidly for nondispersive media, and matches exact Gaussian spreading', () => {
    const n = 2048;
    const L = 200;
    const dx = L / n;
    const x = Float64Array.from({ length: n }, (_, i) => i * dx);
    const x0 = 40;
    const k0 = 3.0;
    const sigma0 = 2.5;
    const pkt = gaussianPacket(x, k0, sigma0, x0);
    expect(envelopeCentroid(x, pkt.re, pkt.im)).toBeCloseTo(x0, 6);
    expect(envelopeRmsWidth(x, pkt.re, pkt.im)).toBeCloseTo(sigma0, 6);

    // Nondispersive propagation translates rigidly by v * t to machine precision
    const v = 5.0;
    const t = 4.0;
    const nonDisp = propagateDispersive(pkt.re, pkt.im, dx, (k) => omegaNondispersive(k, v), t);
    const shifted = gaussianPacket(x, k0, sigma0, x0 + v * t);
    let maxErr = 0;
    for (let i = 0; i < n; i++) {
      maxErr = Math.max(maxErr, Math.hypot(nonDisp.re[i] - shifted.re[i], nonDisp.im[i] - shifted.im[i]));
    }
    expect(maxErr).toBeLessThan(1e-10);

    // Quadratic dispersion omega(k) = alpha k^2 -> exact sigma(t) = sigma0 sqrt(1 + (t / tau)^2) and norm conserved
    const alpha = 0.8;
    const quad = (k: number) => alpha * k * k;
    expect(groupVelocityDispersion(quad, k0)).toBeCloseTo(2 * alpha, 6);
    const tau = spreadingTime(sigma0, quad, k0);
    expect(tau).toBeCloseTo((2 * sigma0 * sigma0) / (2 * alpha), 6);

    const times = [0, 0.5 * tau, tau, 2 * tau];
    const tracked = trackEnvelope(pkt.re, pkt.im, x, dx, quad, times);
    const vgQuad = 2 * alpha * k0;
    for (let i = 0; i < times.length; i++) {
      const ti = times[i];
      expect(tracked.centroid[i]).toBeCloseTo(x0 + vgQuad * ti, 3);
      expect(tracked.width[i]).toBeCloseTo(sigma0 * Math.sqrt(1 + (ti / tau) ** 2), 3);
    }

    // Parseval norm conservation to machine precision under dispersive propagation
    const norm = (re: Float64Array, im: Float64Array) => {
      let s = 0;
      for (let i = 0; i < re.length; i++) s += re[i] * re[i] + im[i] * im[i];
      return s * dx;
    };
    const dispState = propagateDispersive(pkt.re, pkt.im, dx, quad, 2 * tau);
    expect(norm(dispState.re, dispState.im)).toBeCloseTo(norm(pkt.re, pkt.im), 11);
  });
});
