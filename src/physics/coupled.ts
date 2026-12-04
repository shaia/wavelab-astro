/**
 * Coupled oscillators and N-mass chains: generalized eigenproblem K a = omega^2 M a,
 * normal coordinates, exact modal evolution, symplectic Verlet integration, site and modal
 * energies, and the discrete chain dispersion relation.
 * Ported from wavelab/src/wavelab/coupled.py.
 */

export const ZERO_MODE_RELATIVE_TOLERANCE = 1e-6;

export type ChainBoundary = 'fixed' | 'free' | 'periodic';

export interface Modes {
  /** Normal-mode angular frequencies [rad/s], sorted ascending. */
  frequencies: number[];
  /** M-orthonormal mode shapes: shapes[site][mode] corresponds to Python's shapes[:, p]. */
  shapes: number[][];
  massMatrix: number[][];
}

export interface CoupledTrajectory {
  times: number[];
  positions: number[][];
  velocities: number[][];
}

function zeros(rows: number, cols: number): number[][] {
  return Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
}

function eye(n: number, scale = 1): number[][] {
  const out = zeros(n, n);
  for (let i = 0; i < n; i++) out[i][i] = scale;
  return out;
}

function matMul(a: readonly (readonly number[])[], b: readonly (readonly number[])[]): number[][] {
  const m = a.length;
  const k = b.length;
  const n = b[0].length;
  const out = zeros(m, n);
  for (let i = 0; i < m; i++) {
    for (let r = 0; r < k; r++) {
      const air = a[i][r];
      if (air === 0) continue;
      for (let j = 0; j < n; j++) out[i][j] += air * b[r][j];
    }
  }
  return out;
}

function matTranspose(a: readonly (readonly number[])[]): number[][] {
  const m = a.length;
  const n = a[0].length;
  const out = zeros(n, m);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) out[j][i] = a[i][j];
  return out;
}

function matVec(a: readonly (readonly number[])[], v: readonly number[]): number[] {
  const m = a.length;
  const n = v.length;
  const out = new Array<number>(m).fill(0);
  for (let i = 0; i < m; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += a[i][j] * v[j];
    out[i] = s;
  }
  return out;
}

/** Lower-triangular Cholesky factor L such that L L^T = A (symmetric positive definite). */
function cholesky(a: readonly (readonly number[])[]): number[][] {
  const n = a.length;
  const l = zeros(n, n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = a[i][j];
      for (let k = 0; k < j; k++) sum -= l[i][k] * l[j][k];
      if (i === j) {
        if (!(sum > 0)) throw new Error('mass matrix must be positive definite');
        l[i][j] = Math.sqrt(sum);
      } else {
        l[i][j] = sum / l[j][j];
      }
    }
  }
  return l;
}

/** Invert a lower-triangular matrix L with positive diagonal entries. */
function invertLower(l: readonly (readonly number[])[]): number[][] {
  const n = l.length;
  const inv = zeros(n, n);
  for (let j = 0; j < n; j++) {
    inv[j][j] = 1 / l[j][j];
    for (let i = j + 1; i < n; i++) {
      let s = 0;
      for (let k = j; k < i; k++) s += l[i][k] * inv[k][j];
      inv[i][j] = -s / l[i][i];
    }
  }
  return inv;
}

/**
 * Cyclic Jacobi eigensolver for real symmetric matrices.
 * Returns ascending eigenvalues and orthonormal eigenvector columns V (V[row][col]).
 */
function symmetricEigen(sym: readonly (readonly number[])[]): { values: number[]; vectors: number[][] } {
  const n = sym.length;
  const a = sym.map((r) => r.slice());
  const v = eye(n, 1);

  const maxSweeps = Math.max(50, 12 * n);
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = Math.abs(a[p][q]);
        if (apq > maxOff) maxOff = apq;
      }
    }
    if (maxOff <= 1e-14) break;

    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = a[p][q];
        if (Math.abs(apq) <= 1e-15) continue;
        const diff = a[q][q] - a[p][p];
        const tau = diff / (2 * apq);
        const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;

        a[p][p] -= t * apq;
        a[q][q] += t * apq;
        a[p][q] = 0;
        a[q][p] = 0;

        for (let r = 0; r < n; r++) {
          if (r === p || r === q) continue;
          const arp = a[r][p];
          const arq = a[r][q];
          a[r][p] = c * arp - s * arq;
          a[p][r] = a[r][p];
          a[r][q] = s * arp + c * arq;
          a[q][r] = a[r][q];
        }
        for (let r = 0; r < n; r++) {
          const vrp = v[r][p];
          const vrq = v[r][q];
          v[r][p] = c * vrp - s * vrq;
          v[r][q] = s * vrp + c * vrq;
        }
      }
    }
  }

  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[i][i] - a[j][j]);
  const values = order.map((i) => a[i][i]);
  const vectors = zeros(n, n);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) vectors[row][col] = v[row][order[col]];
  }
  return { values, vectors };
}

/** Mass and stiffness matrices of two masses anchored by springs k and k(1 + detune), joined by coupling k_c. */
export function twoMassMatrices(
  mass: number,
  stiffness: number,
  coupling: number,
  detune = 0,
): { M: number[][]; K: number[][] } {
  if (!(mass > 0)) throw new Error('mass must be positive');
  if (!(stiffness > 0)) throw new Error('stiffness must be positive');
  if (coupling < 0) throw new Error('coupling must be non-negative');
  if (detune <= -1) throw new Error('detune must exceed -1');

  return {
    M: eye(2, mass),
    K: [
      [stiffness + coupling, -coupling],
      [-coupling, stiffness * (1 + detune) + coupling],
    ],
  };
}

/** Mass and stiffness matrices of an N-mass uniform chain with fixed, free, or periodic boundaries. */
export function chainMatrices(
  n: number,
  mass: number,
  stiffness: number,
  boundary: ChainBoundary = 'fixed',
): { M: number[][]; K: number[][] } {
  if (!Number.isInteger(n) || n < 1) throw new Error('a chain needs at least one mass');
  if (!(mass > 0)) throw new Error('mass must be positive');
  if (!(stiffness > 0)) throw new Error('stiffness must be positive');
  if (boundary !== 'fixed' && n < 2) throw new Error(`a ${boundary} chain needs at least two masses`);

  const K = zeros(n, n);
  for (let i = 0; i < n - 1; i++) {
    K[i][i + 1] = -stiffness;
    K[i + 1][i] = -stiffness;
  }
  if (boundary === 'periodic') {
    K[0][n - 1] -= stiffness;
    K[n - 1][0] -= stiffness;
  }
  for (let i = 0; i < n; i++) {
    let rowSum = 0;
    for (let j = 0; j < n; j++) rowSum += K[i][j];
    K[i][i] = -rowSum;
  }
  if (boundary === 'fixed') {
    K[0][0] += stiffness;
    K[n - 1][n - 1] += stiffness;
  }
  return { M: eye(n, mass), K };
}

/** Solve the generalized eigenproblem K a = omega^2 M a with ascending frequencies and M-orthonormal shapes. */
export function normalModeSolve(massMatrix: readonly (readonly number[])[], stiffnessMatrix: readonly (readonly number[])[]): Modes {
  const n = massMatrix.length;
  if (n === 0 || massMatrix.some((r) => r.length !== n)) throw new Error('mass matrix must be square');
  if (stiffnessMatrix.length !== n || stiffnessMatrix.some((r) => r.length !== n)) {
    throw new Error('stiffness matrix must match mass matrix shape');
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(massMatrix[i][j] - massMatrix[j][i]) > 1e-10) throw new Error('mass matrix must be symmetric');
      if (Math.abs(stiffnessMatrix[i][j] - stiffnessMatrix[j][i]) > 1e-10) throw new Error('stiffness matrix must be symmetric');
    }
  }

  const L = cholesky(massMatrix);
  const invL = invertLower(L);
  const invLT = matTranspose(invL);
  const raw = matMul(matMul(invL, stiffnessMatrix), invLT);
  const reduced = zeros(n, n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) reduced[i][j] = 0.5 * (raw[i][j] + raw[j][i]);
  }

  const { values, vectors } = symmetricEigen(reduced);
  const frequencies = values.map((v) => Math.sqrt(Math.max(0, v)));
  const shapes = matMul(invLT, vectors);

  // Fix column sign so largest-magnitude entry is positive (matching wavelab.coupled).
  for (let col = 0; col < n; col++) {
    let bestRow = 0;
    let bestAbs = Math.abs(shapes[0][col]);
    for (let row = 1; row < n; row++) {
      const val = Math.abs(shapes[row][col]);
      if (val > bestAbs) {
        bestAbs = val;
        bestRow = row;
      }
    }
    if (shapes[bestRow][col] < 0) {
      for (let row = 0; row < n; row++) shapes[row][col] = -shapes[row][col];
    }
  }

  return {
    frequencies,
    shapes,
    massMatrix: massMatrix.map((r) => r.slice()),
  };
}

/** Project a state (x, v) onto the M-orthonormal normal modes: q = shapes^T M x. */
export function modeCoordinates(modes: Modes, x: readonly number[], v: readonly number[]): { q: number[]; qdot: number[] } {
  const n = modes.frequencies.length;
  if (x.length !== n || v.length !== n) throw new Error('state vectors must match number of masses');
  const weighted = matMul(matTranspose(modes.shapes), modes.massMatrix);
  return { q: matVec(weighted, x), qdot: matVec(weighted, v) };
}

/** Exact modal evolution at time t, handling zero modes linearly as q0 + qdot0 * t. */
export function evolveState(modes: Modes, x0: readonly number[], v0: readonly number[], t: number): { x: number[]; v: number[] } {
  const { q: q0, qdot: qdot0 } = modeCoordinates(modes, x0, v0);
  const n = modes.frequencies.length;
  const fastest = Math.max(0, ...modes.frequencies);
  const threshold = ZERO_MODE_RELATIVE_TOLERANCE * fastest;
  const q = new Array<number>(n);
  const qdot = new Array<number>(n);
  for (let p = 0; p < n; p++) {
    const w = modes.frequencies[p];
    if (w > threshold) {
      const c = Math.cos(w * t);
      const s = Math.sin(w * t);
      q[p] = q0[p] * c + (qdot0[p] / w) * s;
      qdot[p] = -q0[p] * w * s + qdot0[p] * c;
    } else {
      q[p] = q0[p] + qdot0[p] * t;
      qdot[p] = qdot0[p];
    }
  }
  return { x: matVec(modes.shapes, q), v: matVec(modes.shapes, qdot) };
}

/** Exact modal positions at time t. */
export function evolve(modes: Modes, x0: readonly number[], v0: readonly number[], t: number): number[] {
  return evolveState(modes, x0, v0, t).x;
}

/** Energy held by each normal mode: (qdot_p^2 + omega_p^2 q_p^2) / 2 [J]. */
export function modalEnergies(modes: Modes, x: readonly number[], v: readonly number[]): number[] {
  const { q, qdot } = modeCoordinates(modes, x, v);
  return modes.frequencies.map((w, p) => 0.5 * (qdot[p] * qdot[p] + w * w * q[p] * q[p]));
}

/**
 * Site energies attributed to each mass: kinetic + anchor potential + half of each attached bond.
 * Sums to the exact total mechanical energy of the system.
 */
export function siteEnergies(
  massMatrix: readonly (readonly number[])[],
  stiffnessMatrix: readonly (readonly number[])[],
  x: readonly number[],
  v: readonly number[],
): number[] {
  const n = massMatrix.length;
  if (x.length !== n || v.length !== n) throw new Error('state vectors must match number of masses');
  const energy = new Array<number>(n);
  const anchor = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    energy[i] = 0.5 * massMatrix[i][i] * v[i] * v[i];
    anchor[i] = stiffnessMatrix[i][i];
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const bond = -stiffnessMatrix[i][j];
      if (bond === 0) continue;
      const stored = 0.5 * bond * (x[i] - x[j]) * (x[i] - x[j]);
      energy[i] += 0.5 * stored;
      energy[j] += 0.5 * stored;
      anchor[i] -= bond;
      anchor[j] -= bond;
    }
  }
  for (let i = 0; i < n; i++) energy[i] += 0.5 * anchor[i] * x[i] * x[i];
  return energy;
}

/** Full energy-exchange period T_ex = 2 pi / |omega_a - omega_b| [s]. */
export function exchangeTime(omegaA: number, omegaB: number): number {
  const gap = Math.abs(omegaA - omegaB);
  if (gap === 0) throw new Error('degenerate frequencies never exchange');
  return (2 * Math.PI) / gap;
}

/** Symplectic velocity-Verlet integrator for M x'' + K x = 0 (mode-agnostic check). */
export function simulateCoupled(
  massMatrix: readonly (readonly number[])[],
  stiffnessMatrix: readonly (readonly number[])[],
  x0: readonly number[],
  v0: readonly number[],
  dt: number,
  nSteps: number,
): CoupledTrajectory {
  const n = massMatrix.length;
  if (!(dt > 0)) throw new Error('dt must be positive');
  if (!Number.isInteger(nSteps) || nSteps < 1) throw new Error('nSteps must be >= 1');
  if (x0.length !== n || v0.length !== n) throw new Error('x0 and v0 must match number of masses');

  // Form M^{-1} K once via Cholesky solve.
  const L = cholesky(massMatrix);
  const invL = invertLower(L);
  const invM = matMul(matTranspose(invL), invL);
  const dynamics = matMul(invM, stiffnessMatrix);

  const times = new Array<number>(nSteps + 1);
  const positions = new Array<number[]>(nSteps + 1);
  const velocities = new Array<number[]>(nSteps + 1);

  let x = x0.slice();
  let v = v0.slice();
  times[0] = 0;
  positions[0] = x.slice();
  velocities[0] = v.slice();

  let acc = matVec(dynamics, x).map((val) => -val);
  for (let step = 1; step <= nSteps; step++) {
    const vHalf = v.map((vi, i) => vi + 0.5 * dt * acc[i]);
    x = x.map((xi, i) => xi + dt * vHalf[i]);
    acc = matVec(dynamics, x).map((val) => -val);
    v = vHalf.map((vi, i) => vi + 0.5 * dt * acc[i]);
    times[step] = step * dt;
    positions[step] = x.slice();
    velocities[step] = v.slice();
  }

  return { times, positions, velocities };
}

/** Closed-form mode frequencies of an N-mass fixed-end chain [rad/s], ascending. */
export function chainModeFrequencies(n: number, mass: number, stiffness: number): number[] {
  if (!Number.isInteger(n) || n < 1) throw new Error('a chain needs at least one mass');
  if (!(mass > 0) || !(stiffness > 0)) throw new Error('mass and stiffness must be positive');
  const scale = 2 * Math.sqrt(stiffness / mass);
  return Array.from({ length: n }, (_, idx) => scale * Math.sin(((idx + 1) * Math.PI) / (2 * (n + 1))));
}

/** Closed-form unit-length mode shapes of an N-mass fixed-end chain: shapes[site][mode]. */
export function chainModeShapes(n: number): number[][] {
  if (!Number.isInteger(n) || n < 1) throw new Error('a chain needs at least one mass');
  const norm = Math.sqrt(2 / (n + 1));
  return Array.from({ length: n }, (_, site) =>
    Array.from({ length: n }, (_, mode) => norm * Math.sin(((site + 1) * (mode + 1) * Math.PI) / (n + 1))),
  );
}

/** Discrete chain dispersion relation omega(k) = 2 sqrt(k_s / m) |sin(k a / 2)| [rad/s]. */
export function chainDispersion(k: number, spacing: number, mass: number, stiffness: number): number {
  if (!(spacing > 0) || !(mass > 0) || !(stiffness > 0)) {
    throw new Error('spacing, mass, and stiffness must be positive');
  }
  return 2 * Math.sqrt(stiffness / mass) * Math.abs(Math.sin((k * spacing) / 2));
}
