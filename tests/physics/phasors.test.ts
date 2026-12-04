import { describe, expect, it } from 'vitest';
import {
  beatEnvelope,
  beatSignal,
  cAbs,
  fitPowerLaw,
  interferenceAmplitude,
  measureRandomWalk,
  phasor,
  polygonAmplitude,
  realSignal,
  resultant,
  superpose,
} from '~/physics/phasors';

describe('phasors physics (module 00)', () => {
  it('reproduces A cos(omega t + phi) to machine precision under clockwise convention e^{-i omega t}', () => {
    const A = 3.7;
    const omega = 2 * Math.PI * 5;
    const phi = 1.15;
    for (let i = 0; i < 100; i++) {
      const t = i * 0.013;
      const viaPhasor = realSignal(A, omega, phi, t);
      const direct = A * Math.cos(omega * t + phi);
      expect(viaPhasor).toBeCloseTo(direct, 12);
    }
  });

  it('rejects negative amplitudes', () => {
    expect(() => phasor(-1, 0)).toThrow();
  });

  it('maps 3 cos(wt), 3 sin(wt), and -2i correctly under clockwise convention', () => {
    // 3 cos(wt) -> 3
    const zCos = phasor(3, 0);
    expect(zCos.re).toBeCloseTo(3, 12);
    expect(zCos.im).toBeCloseTo(0, 12);
    // 3 sin(wt) = 3 cos(wt - pi/2) -> 3 e^{+i pi/2} = +3i
    const zSin = phasor(3, -Math.PI / 2);
    expect(zSin.re).toBeCloseTo(0, 12);
    expect(zSin.im).toBeCloseTo(3, 12);
    // z = -2i = 2 e^{-i pi/2} -> 2 cos(wt + pi/2) = -2 sin(wt), first peak at t = 3T/4
    const omega = 2 * Math.PI;
    expect(realSignal(2, omega, Math.PI / 2, 0)).toBeCloseTo(0, 12);
    expect(realSignal(2, omega, Math.PI / 2, 0.75)).toBeCloseTo(2, 12);
  });

  it('satisfies the interference law A^2 = A1^2 + A2^2 + 2 A1 A2 cos(delta) against brute-force cosine sum', () => {
    const cases: [number, number, number][] = [
      [3, 4, 0],
      [3, 4, Math.PI / 2],
      [3, 4, Math.PI],
      [2.5, 2.5, (2 * Math.PI) / 3],
      [1.8, 3.1, 1.23],
    ];
    for (const [a1, a2, delta] of cases) {
      const { amplitude, phase } = resultant([a1, a2], [delta, 0]);
      expect(amplitude).toBeCloseTo(interferenceAmplitude(a1, a2, delta), 12);
      const omega = 4.2;
      for (let i = 0; i < 40; i++) {
        const t = i * 0.07;
        const sum = a1 * Math.cos(omega * t + delta) + a2 * Math.cos(omega * t);
        expect(amplitude * Math.cos(omega * t + phase)).toBeCloseTo(sum, 12);
      }
    }
  });

  it('equal amplitudes match 2a|cos(delta/2)| and equal one original at delta = 2pi/3 and 4pi/3', () => {
    for (const delta of [0, Math.PI / 3, (2 * Math.PI) / 3, Math.PI, (4 * Math.PI) / 3]) {
      const { amplitude } = resultant([1, 1], [delta, 0]);
      expect(amplitude).toBeCloseTo(2 * Math.abs(Math.cos(delta / 2)), 12);
    }
    expect(resultant([1, 1], [(2 * Math.PI) / 3, 0]).amplitude).toBeCloseTo(1, 12);
    expect(resultant([1, 1], [(4 * Math.PI) / 3, 0]).amplitude).toBeCloseTo(1, 12);
  });

  it('reproduces the beat identity a cos(w1 t) + a cos(w2 t) = 2a cos((w1-w2)t/2) cos((w1+w2)t/2)', () => {
    const a = 1.5;
    const w1 = 2 * Math.PI * 440;
    const w2 = 2 * Math.PI * 441;
    for (let i = 0; i < 50; i++) {
      const t = i * 0.017;
      const honest = beatSignal(a, a, w1, w2, t);
      const factored = beatEnvelope(a, w1, w2, t) * Math.cos(((w1 + w2) / 2) * t);
      expect(honest).toBeCloseTo(factored, 11);
    }
  });

  it('regular N-phasor polygon matches |sin(N delta/2)/sin(delta/2)| and closes at multiples of 2pi/N', () => {
    const N = 6;
    for (let k = 1; k < N; k++) {
      const delta = (2 * Math.PI * k) / N;
      const sum = superpose(Array.from({ length: N }, (_, j) => phasor(1, j * delta)));
      expect(cAbs(sum)).toBeCloseTo(0, 12);
      expect(polygonAmplitude(N, delta)).toBeCloseTo(0, 12);
    }
    for (const delta of [0, 0.37, 1.4, 2.5]) {
      const sum = superpose(Array.from({ length: N }, (_, j) => phasor(1, j * delta)));
      expect(cAbs(sum)).toBeCloseTo(polygonAmplitude(N, delta), 12);
    }
  });

  it('random-phase unit phasors scale in RMS amplitude as N^(1/2) and coherent sum reaches N', () => {
    const ns = [10, 100, 1000];
    const stats = ns.map((n) => measureRandomWalk(n, 256, 7));
    const slope = fitPowerLaw(ns, stats.map((s) => s.rms));
    expect(slope).toBeGreaterThan(0.46);
    expect(slope).toBeLessThan(0.54);
    for (let i = 0; i < ns.length; i++) {
      // Expected intensity is N; mean over 256 seeds should lie within 3 standard errors
      expect(Math.abs(stats[i].meanIntensity - ns[i])).toBeLessThan(3.5 * stats[i].seIntensity);
    }
    // Coherent sum of 100 unit phasors reaches 100
    expect(cAbs(superpose(Array.from({ length: 100 }, () => phasor(1, 0))))).toBeCloseTo(100, 12);
  });
});
