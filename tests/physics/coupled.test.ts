import { describe, expect, it } from 'vitest';
import {
  chainDispersion,
  chainMatrices,
  chainModeFrequencies,
  chainModeShapes,
  evolve,
  exchangeTime,
  modalEnergies,
  normalModeSolve,
  simulateCoupled,
  siteEnergies,
  twoMassMatrices,
} from '../../src/physics/coupled';

describe('coupled oscillators & chains physics', () => {
  it('matches exact two-mass normal modes and keeps omega_s = omega0 for any coupling', () => {
    const m = 0.5;
    const k = 8.0; // omega0 = 4
    const w0 = Math.sqrt(k / m);
    for (const kc of [0.05, 0.4, 8.0, 40.0]) {
      const { M, K } = twoMassMatrices(m, k, kc);
      const modes = normalModeSolve(M, K);
      expect(modes.frequencies[0]).toBeCloseTo(w0, 12);
      expect(modes.frequencies[1]).toBeCloseTo(Math.sqrt((k + 2 * kc) / m), 12);
      // M-orthonormality: a_p^T M a_q = delta_{pq}
      for (let p = 0; p < 2; p++) {
        for (let q = 0; q < 2; q++) {
          const inner = m * (modes.shapes[0][p] * modes.shapes[0][q] + modes.shapes[1][p] * modes.shapes[1][q]);
          expect(inner).toBeCloseTo(p === q ? 1 : 0, 12);
        }
      }
    }
  });

  it('weak coupling exchanges >99.9% of energy while modal energies stay constant under Verlet', () => {
    const m = 0.5;
    const k = 8.0;
    const kc = 0.4; // kc/k = 0.05
    const { M, K } = twoMassMatrices(m, k, kc);
    const modes = normalModeSolve(M, K);
    const tex = exchangeTime(modes.frequencies[0], modes.frequencies[1]);
    expect(tex).toBeCloseTo((2 * Math.PI) / (modes.frequencies[1] - modes.frequencies[0]), 12);

    const nSteps = 4000;
    const dt = tex / nSteps;
    const traj = simulateCoupled(M, K, [1, 0], [0, 0], dt, nSteps);

    const m0 = modalEnergies(modes, traj.positions[0], traj.velocities[0]);
    const eTotal = m0[0] + m0[1];
    let minShare1 = 1;
    let maxModalDrift = 0;
    for (let i = 0; i <= nSteps; i += 5) {
      const s = siteEnergies(M, K, traj.positions[i], traj.velocities[i]);
      const me = modalEnergies(modes, traj.positions[i], traj.velocities[i]);
      expect(s[0] + s[1]).toBeCloseTo(me[0] + me[1], 10);
      minShare1 = Math.min(minShare1, s[0] / eTotal);
      maxModalDrift = Math.max(maxModalDrift, Math.abs(me[0] - m0[0]) / eTotal, Math.abs(me[1] - m0[1]) / eTotal);
    }
    expect(minShare1).toBeLessThan(0.002);
    expect(maxModalDrift).toBeLessThan(2e-4);

    // Exact modal evolution agrees with Verlet at T_ex / 2
    const halfIdx = nSteps / 2;
    const exactHalf = evolve(modes, [1, 0], [0, 0], traj.times[halfIdx]);
    expect(Math.abs(exactHalf[0] - traj.positions[halfIdx][0])).toBeLessThan(5e-3);
    expect(Math.abs(exactHalf[1] - traj.positions[halfIdx][1])).toBeLessThan(5e-3);
  });

  it('exhibits an avoided crossing under detuning with positive minimum gap', () => {
    const m = 0.5;
    const k = 8.0;
    const kc = 0.8; // kc/k = 0.1
    let minGap = Infinity;
    for (let d = -0.4; d <= 0.4001; d += 0.02) {
      const { M, K } = twoMassMatrices(m, k, kc, d);
      const modes = normalModeSolve(M, K);
      minGap = Math.min(minGap, modes.frequencies[1] - modes.frequencies[0]);
    }
    expect(minGap).toBeGreaterThan(0.35);
    expect(minGap).toBeLessThan(0.42);
  });

  it('matches N-mass fixed chain closed form, zero modes for free/periodic, and dispersion limits', () => {
    const n = 8;
    const m = 0.5;
    const ks = 8.0;
    const { M, K } = chainMatrices(n, m, ks, 'fixed');
    const modes = normalModeSolve(M, K);
    const exactW = chainModeFrequencies(n, m, ks);
    const exactA = chainModeShapes(n);
    for (let p = 0; p < n; p++) {
      expect(modes.frequencies[p]).toBeCloseTo(exactW[p], 10);
      // Compare shapes up to overall sign (normalModeSolve normalizes by 1/sqrt(m))
      let dot = 0;
      for (let j = 0; j < n; j++) dot += Math.sqrt(m) * modes.shapes[j][p] * exactA[j][p];
      expect(Math.abs(dot)).toBeCloseTo(1, 10);
    }

    const freeModes = normalModeSolve(...Object.values(chainMatrices(6, m, ks, 'free')) as [number[][], number[][]]);
    expect(freeModes.frequencies[0]).toBeLessThan(1e-6);

    const per = chainMatrices(6, m, ks, 'periodic');
    const perModes = normalModeSolve(per.M, per.K);
    expect(perModes.frequencies[0]).toBeLessThan(1e-6);
    // Periodic non-zero non-Nyquist modes are doubly degenerate
    expect(perModes.frequencies[1]).toBeCloseTo(perModes.frequencies[2], 10);

    // Dispersion: small k -> c k, band edge k = pi/a -> 2 sqrt(ks/m)
    const a = 0.1;
    const c = a * Math.sqrt(ks / m);
    expect(chainDispersion(0.01, a, m, ks)).toBeCloseTo(c * 0.01, 6);
    expect(chainDispersion(Math.PI / a, a, m, ks)).toBeCloseTo(2 * Math.sqrt(ks / m), 12);
  });
});
