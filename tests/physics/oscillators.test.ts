import { describe, expect, it } from 'vitest';
import { cAbs, cConj } from '~/physics/phasors';
import {
  amplitudePhase,
  convolutionResponse,
  dampedPosition,
  dampingRegime,
  drivenTotalPosition,
  energies,
  frequencyResponse,
  impulseResponse,
  lorentzianPower,
  naturalFrequency,
  pendulumPeriodApprox,
  pendulumPeriodRatio,
  powerAbsorbed,
  qFromBandwidth,
  qFromPhaseSlope,
  qualityFactor,
  resonancePeakOmega,
  shoPosition,
  shoVelocity,
  simulateEuler,
  simulateVerlet,
  steadyStatePhaseLag,
  steadyStateResponse,
  stepOvershootFraction,
  stepResponse,
} from '~/physics/oscillators';

describe('oscillators physics (modules 01, 02, 05)', () => {
  it('reproduces free SHO position, velocity, energy conservation and Verlet bounded energy wobble', () => {
    const m = 1.5;
    const k = 24;
    const w0 = naturalFrequency(m, k);
    expect(w0).toBeCloseTo(4, 12);
    const { amplitude, phase } = amplitudePhase(0.3, 1.6, w0);
    expect(amplitude).toBeCloseTo(0.5, 12);
    expect(phase).toBeCloseTo(Math.atan2(-0.4, 0.3), 12);

    const T = (2 * Math.PI) / w0;
    const dt = T / 100;
    const traj = simulateVerlet({ mass: m, stiffness: k, x0: 0.3, v0: 1.6, dt, steps: 2000 });
    const e0 = energies(0.3, 1.6, m, k).total;
    let maxRelErr = 0;
    for (let i = 0; i < traj.times.length; i++) {
      const e = energies(traj.positions[i], traj.velocities[i], m, k).total;
      maxRelErr = Math.max(maxRelErr, Math.abs(e - e0) / e0);
    }
    // Bounded symplectic wobble ~ (w0 dt)^2 / 4 ≈ 9.87e-4 at 100 steps/period
    expect(maxRelErr).toBeLessThan(1.5e-3);
    expect(maxRelErr).toBeGreaterThan(5e-4);

    // Naive Euler at the same dt spirals outward visibly
    const euler = simulateEuler({ mass: m, stiffness: k, x0: 0.3, v0: 1.6, dt, steps: 500 });
    const eEulerEnd = energies(euler.positions[500], euler.velocities[500], m, k).total;
    expect(eEulerEnd / e0).toBeGreaterThan(1.2);
  });

  it('closed-form SHO matches Verlet to better than 1e-3 over 20 periods at 1000 steps/period', () => {
    const m = 1;
    const k = 16;
    const w0 = 4;
    const T = (2 * Math.PI) / w0;
    const dt = T / 1000;
    const traj = simulateVerlet({ mass: m, stiffness: k, x0: 1.0, v0: 0.0, dt, steps: 20000 });
    let maxDiff = 0;
    for (let i = 0; i < traj.times.length; i += 25) {
      maxDiff = Math.max(maxDiff, Math.abs(traj.positions[i] - shoPosition(traj.times[i], m, k, 1, 0)));
    }
    expect(maxDiff).toBeLessThan(1e-3);
    expect(shoVelocity(T / 4, m, k, 1, 0)).toBeCloseTo(-w0, 12);
  });

  it('pendulum period correction is <1% at 20 deg and ~18% at 90 deg', () => {
    expect(pendulumPeriodRatio((20 * Math.PI) / 180) - 1).toBeLessThan(0.01);
    expect(pendulumPeriodRatio(Math.PI / 2)).toBeCloseTo(1.18034, 4);
    expect(pendulumPeriodApprox((20 * Math.PI) / 180)).toBeCloseTo(pendulumPeriodRatio((20 * Math.PI) / 180), 5);
  });

  it('damped free oscillator is continuous across critical damping and matches Verlet in all three regimes', () => {
    const m = 1;
    const k = 16;
    const bCrit = 2 * Math.sqrt(m * k); // 8
    expect(dampingRegime(m, k, 1.0)).toBe('underdamped');
    expect(dampingRegime(m, k, bCrit)).toBe('critical');
    expect(dampingRegime(m, k, 12.0)).toBe('overdamped');

    const eps = 1e-5;
    const xUnder = dampedPosition(0.5, m, k, bCrit - eps, 1, 0);
    const xCrit = dampedPosition(0.5, m, k, bCrit, 1, 0);
    const xOver = dampedPosition(0.5, m, k, bCrit + eps, 1, 0);
    expect(Math.abs(xUnder - xCrit)).toBeLessThan(1e-6);
    expect(Math.abs(xOver - xCrit)).toBeLessThan(1e-6);

    for (const b of [1.0, bCrit, 12.0]) {
      const traj = simulateVerlet({ mass: m, stiffness: k, damping: b, x0: 1, v0: 0.5, dt: 0.001, steps: 2000 });
      for (let i = 0; i < traj.times.length; i += 200) {
        const analytic = dampedPosition(traj.times[i], m, k, b, 1, 0.5);
        expect(Math.abs(traj.positions[i] - analytic)).toBeLessThan(5e-4);
      }
    }
  });

  it('driven resonance: amplitude peaks below omega0 for Q > 1/sqrt(2), vanishes below, power peaks at omega0', () => {
    const m = 1;
    const k = 100; // w0 = 10
    const w0 = 10;
    // Q = 2 -> b = 5, gamma = 5 -> peak at 10 * sqrt(1 - 1/8) = 9.35414 (6.46% below w0)
    expect(qualityFactor(m, k, 5)).toBeCloseTo(2, 12);
    expect(resonancePeakOmega(m, k, 5)).toBeCloseTo(w0 * Math.sqrt(1 - 1 / 8), 10);
    // Q = 20 -> b = 0.5 -> peak at 0.999375 w0 (0.0625% below)
    expect(resonancePeakOmega(m, k, 0.5) / w0).toBeCloseTo(Math.sqrt(1 - 1 / 800), 10);
    // Q = 0.6 < 1/sqrt(2) -> no interior peak -> returns 0
    expect(resonancePeakOmega(m, k, w0 / 0.6)).toBe(0);

    // Phase lag: 0 -> pi/2 at w0 -> pi
    expect(steadyStatePhaseLag(0.01, m, k, 2)).toBeLessThan(0.01);
    expect(steadyStatePhaseLag(w0, m, k, 2)).toBeCloseTo(Math.PI / 2, 12);
    expect(steadyStatePhaseLag(1000, m, k, 2)).toBeGreaterThan(Math.PI - 0.01);

    // |X(w0)| = Q F0 / k
    expect(cAbs(steadyStateResponse(w0, m, k, 0.5, 3))).toBeCloseTo((20 * 3) / k, 12);

    // Power peaks at EXACTLY w0 even at Q = 2
    const pAt = powerAbsorbed(w0, m, k, 5, 2);
    expect(powerAbsorbed(w0 * 0.99, m, k, 5, 2)).toBeLessThan(pAt);
    expect(powerAbsorbed(w0 * 1.01, m, k, 5, 2)).toBeLessThan(pAt);

    // High-Q Lorentzian agrees to ~1.2% at Q = 20 at the half-power point
    expect(Math.abs(lorentzianPower(w0 + 0.25, m, k, 0.5, 1) / powerAbsorbed(w0 + 0.25, m, k, 0.5, 1) - 1)).toBeLessThan(0.02);
  });

  it('extracts Q via bandwidth and phase slope in agreement with sqrt(mk)/b', () => {
    const m = 1;
    const k = 100;
    const b = 0.5; // Q = 20
    const w0 = 10;
    const omegas = Array.from({ length: 2001 }, (_, i) => 5 + i * 0.005);
    const amps = omegas.map((w) => cAbs(steadyStateResponse(w, m, k, b, 1)));
    expect(qFromBandwidth(omegas, amps)).toBeCloseTo(20, 1);
    expect(qFromPhaseSlope(w0, m, k, b)).toBeCloseTo(20, 3);
  });

  it('driven total motion from rest satisfies x(0)=0, v(0)=0 and approaches steady state; impulse/step are causal', () => {
    const m = 1;
    const k = 16;
    const b = 0.4; // w0 = 4, Q = 10
    const start = drivenTotalPosition({ t: 0, omega: 4, mass: m, stiffness: k, damping: b, forceAmplitude: 2 });
    expect(start.total).toBeCloseTo(0, 12);
    const late = drivenTotalPosition({ t: 40, omega: 4, mass: m, stiffness: k, damping: b, forceAmplitude: 2 });
    expect(Math.abs(late.transient)).toBeLessThan(1e-3);

    expect(impulseResponse(-0.1, m, k, b)).toBe(0);
    expect(stepResponse(-0.1, m, k, b, 1)).toBe(0);
    // Step response overshoot at Q = 20 is ~92%, at Q = 2 is ~44%, at critical is 0%
    const tGrid = Array.from({ length: 1000 }, (_, i) => i * 0.01);
    const maxQ20 = Math.max(...tGrid.map((t) => stepResponse(t, 1, 16, 4 / 20, 16)));
    const maxQ2 = Math.max(...tGrid.map((t) => stepResponse(t, 1, 16, 4 / 2, 16)));
    const maxCrit = Math.max(...tGrid.map((t) => stepResponse(t, 1, 16, 8, 16)));
    expect(maxQ20 - 1).toBeCloseTo(0.924, 2);
    expect(maxQ2 - 1).toBeCloseTo(0.444, 2);
    expect(maxCrit).toBeLessThanOrEqual(1 + 1e-12);
    expect(stepOvershootFraction(1, 16, 4 / 10)).toBeCloseTo(0.854, 3);
    expect(stepOvershootFraction(1, 16, 4 / 2)).toBeCloseTo(0.444, 3);
    expect(stepOvershootFraction(1, 16, 8)).toBe(0);
  });

  it('frequencyResponse is the exact conjugate of steadyStateResponse and convolution matches stepResponse at O(dt^2)', () => {
    const m = 0.5;
    const k = 8.0; // w0 = 4
    const b = 0.4; // gamma = 0.8, Q = 5
    for (const w of [0.5, 2.5, 4.0, 6.5]) {
      const H = frequencyResponse(w, m, k, b);
      const X = steadyStateResponse(w, m, k, b, 1);
      const Xc = cConj(X);
      expect(H.re).toBeCloseTo(Xc.re, 12);
      expect(H.im).toBeCloseTo(Xc.im, 12);
    }

    const errAt = (dt: number) => {
      const n = Math.round(8.0 / dt);
      const force = new Array<number>(n).fill(1.0);
      const conv = convolutionResponse(force, dt, m, k, b);
      let maxErr = 0;
      for (let i = 0; i < n; i++) {
        maxErr = Math.max(maxErr, Math.abs(conv[i] - stepResponse(i * dt, m, k, b, 1.0)));
      }
      return maxErr;
    };
    const eCoarse = errAt(0.04);
    const eFine = errAt(0.02);
    expect(eFine).toBeLessThan(2e-4);
    expect(eCoarse / eFine).toBeGreaterThan(3.5);
  });
});
