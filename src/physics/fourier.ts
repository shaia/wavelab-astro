/**
 * Harmonic analysis: Fourier series, continuous Fourier transform pairs, radix-2 FFT,
 * convolution, Gibbs overshoot and RMS time–bandwidth widths.
 * Ported from wavelab/src/wavelab/fourier.py.
 *
 * Sign convention:
 *   Forward (analysis):  F(omega) = integral f(t) e^{-i omega t} dt   (matches numpy.fft)
 *   Inverse (synthesis): f(t)     = (1 / 2pi) integral F(omega) e^{+i omega t} d omega
 *   Fourier series:      c_n      = (1 / T) integral_0^T f(t) e^{-i n omega0 t} dt
 *                        f(t)     = sum_n c_n e^{+i n omega0 t}
 *
 * Coefficient arrays have length 2 * nMax + 1 with index `nMax + n` holding c_n.
 */

import { cAbs, cAbs2, cMul, complex, type Complex } from './phasors';

/** Normalised sinc(x) = sin(pi x) / (pi x) with sinc(0) = 1 (matching numpy.sinc). */
export function sincNorm(x: number): number {
  if (Math.abs(x) < 1e-12) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

/** Complex Fourier coefficients c_n of one uniformly sampled period (endpoint excluded), |n| <= nMax. */
export function fourierCoefficients(samples: readonly number[] | Float64Array, nMax: number): Complex[] {
  const N = samples.length;
  if (nMax < 0) throw new Error('nMax must be non-negative');
  if (2 * nMax >= N) throw new Error('nMax must stay below N/2 (Nyquist)');
  const out: Complex[] = [];
  for (let n = -nMax; n <= nMax; n++) {
    let re = 0;
    let im = 0;
    const step = (-2 * Math.PI * n) / N;
    for (let j = 0; j < N; j++) {
      const ang = step * j;
      re += samples[j] * Math.cos(ang);
      im += samples[j] * Math.sin(ang);
    }
    out.push({ re: re / N, im: im / N });
  }
  return out;
}

/** Reconstruct real signal Re[sum_n c_n e^{+i n omega0 t}] from offset coefficient array of length 2*nMax + 1. */
export function partialSum(c: readonly Complex[], omega0: number, t: number): number {
  if (c.length % 2 === 0) throw new Error('coefficient array must have odd length 2*nMax + 1');
  if (!(omega0 > 0)) throw new Error('omega0 must be positive');
  const nMax = (c.length - 1) >> 1;
  let sum = 0;
  for (let k = 0; k < c.length; k++) {
    const n = k - nMax;
    const ang = n * omega0 * t;
    sum += c[k].re * Math.cos(ang) - c[k].im * Math.sin(ang);
  }
  return sum;
}

/** Unit square wave sign(sin(omega0 t)): c_n = 2/(i pi n) = -2i/(pi n) for odd n, 0 for even n. */
export function squareCoefficients(nMax: number): Complex[] {
  const c: Complex[] = [];
  for (let n = -nMax; n <= nMax; n++) {
    if (n % 2 !== 0) c.push({ re: 0, im: -2 / (Math.PI * n) });
    else c.push({ re: 0, im: 0 });
  }
  return c;
}

/** Unit triangle wave (2/pi) arcsin(sin(omega0 t)): odd harmonics decaying as 1/n^2. */
export function triangleCoefficients(nMax: number): Complex[] {
  const c: Complex[] = [];
  for (let n = -nMax; n <= nMax; n++) {
    if (n % 2 !== 0) {
      const sign = ((Math.abs(n) - 1) / 2) % 2 === 0 ? 1 : -1;
      const sgn = n > 0 ? 1 : -1;
      // 4 * (-1)^((|n|-1)/2) * sgn(n) / (i pi^2 n^2) = -i * 4 * sign * sgn / (pi^2 n^2)
      c.push({ re: 0, im: (-4 * sign * sgn) / (Math.PI * Math.PI * n * n) });
    } else {
      c.push({ re: 0, im: 0 });
    }
  }
  return c;
}

/** Unit sawtooth ramp t/(T/2) on (-T/2, T/2): c_n = i (-1)^n / (pi n) for n != 0. */
export function sawtoothCoefficients(nMax: number): Complex[] {
  const c: Complex[] = [];
  for (let n = -nMax; n <= nMax; n++) {
    if (n !== 0) {
      const alt = Math.abs(n) % 2 === 0 ? 1 : -1;
      c.push({ re: 0, im: alt / (Math.PI * n) });
    } else {
      c.push({ re: 0, im: 0 });
    }
  }
  return c;
}

/** Unit pulse train of duty cycle in (0, 1), pulses centred on t = 0: c_n = duty * sinc(n * duty). */
export function pulseTrainCoefficients(duty: number, nMax: number): Complex[] {
  if (!(duty > 0 && duty < 1)) throw new Error('duty must lie strictly between 0 and 1');
  const c: Complex[] = [];
  for (let n = -nMax; n <= nMax; n++) {
    c.push({ re: duty * sincNorm(n * duty), im: 0 });
  }
  return c;
}

/** Peak Gibbs overshoot of the square wave partial sum through nMax, as a fraction of the jump height (2). */
export function gibbsOvershoot(nMax: number): number {
  if (nMax < 1) throw new Error('nMax must be at least 1');
  const c = squareCoefficients(nMax);
  const edge = (4 * Math.PI) / (nMax + 1);
  const samples = 2000;
  let maxVal = 0;
  for (let i = 0; i <= samples; i++) {
    const val = partialSum(c, 1, (edge * i) / samples);
    if (val > maxVal) maxVal = val;
  }
  return (maxVal - 1) / 2;
}

/**
 * Steady-state Fourier coefficients of a damped oscillator (m, k, b) driven by periodic force
 * F(t) = sum_n c_n e^{+i n omega0 t}.
 * Note: because synthesis carries e^{+i n omega0 t}, each mode obeys
 *   X_n = (c_n / m) / (omega_nat^2 - (n omega0)^2 + i gamma (n omega0)).
 */
export function periodicDrivenCoefficients(
  forceCoeffs: readonly Complex[],
  driveOmega0: number,
  mass: number,
  stiffness: number,
  damping: number,
): Complex[] {
  const wNat2 = stiffness / mass;
  const gamma = damping / mass;
  const nMax = (forceCoeffs.length - 1) >> 1;
  return forceCoeffs.map((cn, k) => {
    const n = k - nMax;
    const w = n * driveOmega0;
    const denRe = wNat2 - w * w;
    const denIm = gamma * w;
    const den2 = denRe * denRe + denIm * denIm;
    if (den2 === 0) throw new Error('undamped resonance hit exactly by a drive harmonic');
    return {
      re: (cn.re * denRe + cn.im * denIm) / (mass * den2),
      im: (cn.im * denRe - cn.re * denIm) / (mass * den2),
    };
  });
}

/* ----------------------------------------------------- FFT / Transform pairs */

/** In-place iterative radix-2 Cooley-Tukey FFT (forward: e^{-2pi i k n / N}; inverse: e^{+2pi i k n / N} / N). */
export function fftRadix2(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (n === 0 || (n & (n - 1)) !== 0) throw new Error('FFT length must be a power of 2');
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * 2 * Math.PI) / len;
    const wStepRe = Math.cos(ang);
    const wStepIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

function shiftHalf(arr: Float64Array, inverse: boolean): Float64Array {
  const n = arr.length;
  const out = new Float64Array(n);
  const k = inverse ? Math.floor(n / 2) : Math.ceil(n / 2);
  for (let i = 0; i < n; i++) out[i] = arr[(i + k) % n];
  return out;
}

/**
 * Scaled continuous-integral Fourier spectrum of a power-of-2 record centred on t = 0:
 *   t[j] = (j - N/2) * dt,  F(omega) = fftshift(fft(ifftshift(f))) * dt.
 */
export function spectrum(samples: Float64Array | readonly number[], dt: number): { omega: Float64Array; re: Float64Array; im: Float64Array } {
  const n = samples.length;
  if (!(dt > 0)) throw new Error('dt must be positive');
  const src = samples instanceof Float64Array ? samples : Float64Array.from(samples);
  const re = shiftHalf(src, true);
  const im = new Float64Array(n);
  fftRadix2(re, im, false);
  const sRe = shiftHalf(re, false);
  const sIm = shiftHalf(im, false);
  const omega = new Float64Array(n);
  const dw = (2 * Math.PI) / (n * dt);
  for (let i = 0; i < n; i++) {
    sRe[i] *= dt;
    sIm[i] *= dt;
    omega[i] = (i - n / 2) * dw;
  }
  return { omega, re: sRe, im: sIm };
}

/** Exact inverse of `spectrum`, returning complex (re, im) on the t = (j - N/2) * dt grid. */
export function inverseSpectrum(FRe: Float64Array, FIm: Float64Array, dt: number): { re: Float64Array; im: Float64Array } {
  const n = FRe.length;
  const re = shiftHalf(FRe, true);
  const im = shiftHalf(FIm, true);
  fftRadix2(re, im, true);
  const oRe = shiftHalf(re, false);
  const oIm = shiftHalf(im, false);
  for (let i = 0; i < n; i++) {
    oRe[i] /= dt;
    oIm[i] /= dt;
  }
  return { re: oRe, im: oIm };
}

/** Circular FFT convolution scaled by dt so spectrum(convolve(f, g, dt)) = F * G. */
export function convolve(f: Float64Array, g: Float64Array, dt: number): Float64Array {
  const n = f.length;
  if (g.length !== n) throw new Error('f and g must have the same length');
  const fRe = shiftHalf(f, true);
  const fIm = new Float64Array(n);
  const gRe = shiftHalf(g, true);
  const gIm = new Float64Array(n);
  fftRadix2(fRe, fIm, false);
  fftRadix2(gRe, gIm, false);
  const pRe = new Float64Array(n);
  const pIm = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = cMul(complex(fRe[i], fIm[i]), complex(gRe[i], gIm[i]));
    pRe[i] = p.re;
    pIm[i] = p.im;
  }
  fftRadix2(pRe, pIm, true);
  const out = shiftHalf(pRe, false);
  for (let i = 0; i < n; i++) out[i] *= dt;
  return out;
}

/** Analytic transform pairs matching wavelab.fourier. */
export const rectPulse = (t: number, width: number): number => (Math.abs(t) <= width / 2 ? 1 : 0);
export const sincSpectrum = (omega: number, width: number): number => width * sincNorm((omega * width) / (2 * Math.PI));
export const gaussianPulse = (t: number, sigma: number): number => Math.exp(-(t * t) / (2 * sigma * sigma));
export const gaussianSpectrum = (omega: number, sigma: number): number =>
  Math.sqrt(2 * Math.PI) * sigma * Math.exp(-(sigma * sigma * omega * omega) / 2);
export const expDecay = (t: number, tau: number): number => (t >= 0 ? Math.exp(-t / tau) : 0);
export const lorentzianSpectrum = (omega: number, tau: number): Complex => {
  const a = 1 / tau;
  const den = a * a + omega * omega;
  return { re: a / den, im: -omega / den };
};

/** RMS duration and RMS angular bandwidth of a real sampled signal (Delta t * Delta omega >= 1/2). */
export function rmsWidths(samples: Float64Array, dt: number): { deltaT: number; deltaOmega: number } {
  const n = samples.length;
  const { omega, re, im } = spectrum(samples, dt);
  let wT = 0;
  let cT = 0;
  for (let i = 0; i < n; i++) {
    const p = samples[i] * samples[i];
    const t = (i - n / 2) * dt;
    wT += p;
    cT += t * p;
  }
  cT /= wT;
  let vT = 0;
  for (let i = 0; i < n; i++) {
    const t = (i - n / 2) * dt;
    vT += (t - cT) * (t - cT) * samples[i] * samples[i];
  }

  let wW = 0;
  let cW = 0;
  for (let i = 0; i < n; i++) {
    const p = re[i] * re[i] + im[i] * im[i];
    wW += p;
    cW += omega[i] * p;
  }
  cW /= wW;
  let vW = 0;
  for (let i = 0; i < n; i++) {
    const p = re[i] * re[i] + im[i] * im[i];
    vW += (omega[i] - cW) * (omega[i] - cW) * p;
  }
  return { deltaT: Math.sqrt(vT / wT), deltaOmega: Math.sqrt(vW / wW) };
}

/** Alias frequency folded into [0, fS / 2] when sampling a real tone fSig at rate fS. */
export function aliasedFrequency(fSig: number, fS: number): number {
  const f = Math.abs(fSig) % fS;
  return f <= fS / 2 ? f : fS - f;
}

/** Reconstruct a real signal after discarding all spectral phase (keeping |F(omega)| only). */
export function reconstructMagnitudeOnly(samples: Float64Array, dt: number): Float64Array {
  const { re, im } = spectrum(samples, dt);
  const mag = new Float64Array(re.length);
  const zero = new Float64Array(re.length);
  for (let i = 0; i < re.length; i++) mag[i] = cAbs(complex(re[i], im[i]));
  return inverseSpectrum(mag, zero, dt).re;
}

export { cAbs, cAbs2 };
