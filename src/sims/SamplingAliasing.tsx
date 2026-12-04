/**
 * Sampling, aliasing, spectral leakage, and phase importance (lesson 4.1, figure fig-4-1b).
 *
 * Static computed 2-panel figure (does not animate): redraws whenever mode, fSig, fS, cycles,
 * padFactor, size, or theme changes.
 * - 'aliasing': true cos(2pi fSig t) (dashed --ink2), samples at fS (--cold), and reconstructed
 *   aliased cos(2pi fApparent t) (--hot) on [0, 1] s; right shows DFT magnitude over [0, fS]
 *   with dashed Nyquist line at fS/2.
 * - 'leakage': finite-window cosine over T = 1 s with `cycles` cycles; right shows zero-padded
 *   (padFactor * 64 pts) FFT magnitude vs frequency bins, proving zero-padding interpolates the
 *   exact same sinc lobe without narrowing its width.
 * - 'phase': asymmetric two-pulse signal (narrow peak at t = +1.5, smaller peak at t = -2.2) in
 *   --cold vs its magnitude-only reconstruction (symmetric collapse onto t = 0) in --hot; right
 *   shows their identical |F(omega)| magnitude spectrum.
 * Steps may set { mode, fSig, fS, cycles, padFactor }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  aliasedFrequency,
  cAbs,
  gaussianPulse,
  reconstructMagnitudeOnly,
  spectrum,
} from '~/physics/fourier';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type SamplingMode = 'aliasing' | 'leakage' | 'phase';
export type SamplingAliasingTaskId = 'alias-fold' | 'leakage-sinc' | 'phase-destroy';

export interface SamplingAliasingProps {
  id: string;
  lang: Lang;
  mode?: SamplingMode;
  fSig?: number;
  fS?: number;
  cycles?: number;
  padFactor?: number;
  tasks?: SamplingAliasingTaskId[];
}

const MODES: readonly SamplingMode[] = ['aliasing', 'leakage', 'phase'];
const ALIAS_FFT_N = 256;
const LEAK_N0 = 64;
const LEAK_F_MAX = 16;
const PHASE_N = 512;
const PHASE_DT = 0.025;
const PHASE_T_LIM = 5;
const PHASE_W_LIM = 12;

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanMode = (v: unknown, d: SamplingMode): SamplingMode =>
  v === 'aliasing' || v === 'leakage' || v === 'phase' ? v : d;
const cleanFSig = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 1, 14) : d;
const cleanFS = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 6, 20) : d;
const cleanCycles = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 4, 12) : d;
const cleanPadFactor = (v: unknown, d: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return d;
  if (v >= 12) return 16;
  if (v >= 6) return 8;
  if (v >= 3) return 4;
  if (v >= 1.5) return 2;
  return 1;
};

const TEXT = {
  en: {
    task: {
      'alias-fold': 'In Aliasing mode, push the signal frequency f_sig above the Nyquist frequency f_s/2 so it folds to a lower apparent frequency.',
      'leakage-sinc': 'Switch to Spectral leakage and turn on 8× zero-padding to reveal the underlying sinc lobe without narrowing its width.',
      'phase-destroy': 'Switch to Phase destruction to see two signals with identical |F(ω)| collapse symmetrically onto t = 0 once phase is discarded.',
    } satisfies Record<SamplingAliasingTaskId, string>,
    label:
      'Live figure exploring discrete Fourier artifacts across three modes: sampling and aliasing across the Nyquist frequency, finite-window spectral leakage with zero-padding, and magnitude-only reconstruction after discarding spectral phase.',
    modeName: {
      aliasing: 'Aliasing',
      leakage: 'Spectral leakage',
      phase: 'Phase destruction',
    } satisfies Record<SamplingMode, string>,
    fSigSlider: 'signal frequency f_sig (Hz)',
    fSSlider: 'sampling rate f_s (Hz)',
    cyclesSlider: 'cycles in 1 s window',
    padLabel: 'zero-padding',
    pad1x: '1× (64 pts)',
    pad8x: '8× (512 pts)',
    phaseHint: 'Both signals share the exact same magnitude spectrum |F(ω)|; discarding phase collapses every pulse symmetrically onto t = 0.',
    // Readout labels
    fSigReadout: 'signal f_sig (Hz)',
    fNyqReadout: 'Nyquist f_s / 2 (Hz)',
    fAppReadout: 'apparent f_app (Hz)',
    cyclesReadout: 'cycles',
    padReadout: 'zero-pad',
    dfReadout: 'bin spacing Δf (Hz)',
    origPeakReadout: 'original peak t (s)',
    reconPeakReadout: 'zero-phase peak t (s)',
    magDiffReadout: 'max |Δ|F||',
    // Plot labels
    xAxisTime: 'time t (s)',
    yAxisSig: 'signal',
    xAxisFreqHz: 'frequency f (Hz)',
    xAxisOmega: 'angular frequency ω (rad/s)',
    yAxisSpec: '|F|',
    aliasTimeTitle: 'sampled signal (0..1 s)',
    aliasSpecTitle: 'DFT magnitude over [0, f_s]',
    leakTimeTitle: 'finite window T = 1 s',
    leakSpecTitle: 'zero-padded FFT spectrum',
    phaseTimeTitle: 'original vs zero-phase',
    phaseSpecTitle: 'identical magnitude |F(ω)|',
    trueLegend: 'true',
    aliasLegend: 'alias',
    samplesLegend: 'samples',
    sincLegend: 'sinc envelope',
    binsLegend: 'FFT bins',
    origLegend: 'original',
    zeroPhaseLegend: 'zero-phase',
    describeAlias: (fSig: number, fNyq: number, fApp: number) =>
      `Aliasing mode: signal ${fSig.toFixed(1)} Hz, Nyquist ${fNyq.toFixed(1)} Hz, apparent frequency ${fApp.toFixed(1)} Hz.`,
    describeLeak: (cycles: number, pad: number, df: number) =>
      `Spectral leakage mode: ${cycles.toFixed(1)} cycles in 1 s, ${pad}× zero-padding, bin spacing ${df.toFixed(3)} Hz.`,
    describePhase: (origT: number, reconT: number, diff: number) =>
      `Phase mode: original peak at t = ${origT.toFixed(2)} s, zero-phase peak at t = ${reconT.toFixed(2)} s, max spectrum difference ${diff.toFixed(2)}.`,
  },
  he: {
    task: {
      'alias-fold': `במצב קיפול תדרים, העלו את תדר האות ${iso('f_sig')} מעל תדר נייקוויסט ${iso('f_s/2')} וצפו בקיפול לתדר נצפה נמוך יותר.`,
      'leakage-sinc': `עברו למצב זליגה ספקטרלית והפעילו ריפוד באפסים ${iso('8×')} כדי לחשוף את אונת ה-${iso('sinc')} בלי להצר את רוחבה.`,
      'phase-destroy': `עברו למצב הרס מופע כדי לראות שני אותות בעלי ספקטרום ${iso('|F(ω)|')} זהה לחלוטין כשהשמטת המופע מכווצת את הפולסים בסימטריה ל-${iso('t = 0')}.`,
    } satisfies Record<SamplingAliasingTaskId, string>,
    label: `איור חי של תופעות דגימה והתמרת פורייה בדידה בשלושה מצבים: קיפול תדרים מעבר לתדר נייקוויסט, זליגה ספקטרלית עם ריפוד באפסים, ושחזור ללא מופע.`,
    modeName: {
      aliasing: 'קיפול תדרים',
      leakage: 'זליגה ספקטרלית',
      phase: 'הרס מופע',
    } satisfies Record<SamplingMode, string>,
    fSigSlider: `תדר האות ${iso('f_sig (Hz)')}`,
    fSSlider: `קצב דגימה ${iso('f_s (Hz)')}`,
    cyclesSlider: `מחזורים בחלון ${iso('1 s')}`,
    padLabel: 'ריפוד באפסים',
    pad1x: iso('1× (64)'),
    pad8x: iso('8× (512)'),
    phaseHint: `לשני האותות ספקטרום ${iso('|F(ω)|')} זהה לחלוטין; השמטת המופע מכווצת את כל הפולסים בסימטריה סביב ${iso('t = 0')}.`,
    // Readout labels
    fSigReadout: `תדר אות ${iso('f_sig (Hz)')}`,
    fNyqReadout: `תדר נייקוויסט ${iso('f_s / 2 (Hz)')}`,
    fAppReadout: `תדר נצפה ${iso('f_app (Hz)')}`,
    cyclesReadout: 'מחזורים',
    padReadout: 'ריפוד באפסים',
    dfReadout: `ריווח ספקטרום ${iso('Δf (Hz)')}`,
    origPeakReadout: `שיא מקורי ${iso('t (s)')}`,
    reconPeakReadout: `שיא ללא מופע ${iso('t (s)')}`,
    magDiffReadout: `הפרש ${iso('max |Δ|F||')}`,
    // Plot labels
    xAxisTime: `זמן ${iso('t (s)')}`,
    yAxisSig: 'אות',
    xAxisFreqHz: `תדר ${iso('f (Hz)')}`,
    xAxisOmega: `תדירות זוויתית ${iso('ω (rad/s)')}`,
    yAxisSpec: iso('|F|'),
    aliasTimeTitle: `אות דגום (${iso('0..1 s')})`,
    aliasSpecTitle: `ספקטרום ${iso('DFT')} בתחום ${iso('[0, f_s]')}`,
    leakTimeTitle: `חלון סופי ${iso('T = 1 s')}`,
    leakSpecTitle: `ספקטרום ${iso('FFT')} עם ריפוד באפסים`,
    phaseTimeTitle: 'אות מקורי מול אפס-מופע',
    phaseSpecTitle: `ספקטרום זהה ${iso('|F(ω)|')}`,
    trueLegend: 'מקורי',
    aliasLegend: 'מקופל',
    samplesLegend: 'דגימות',
    sincLegend: `מעטפת ${iso('sinc')}`,
    binsLegend: `תאי ${iso('FFT')}`,
    origLegend: 'מקורי',
    zeroPhaseLegend: 'ללא מופע',
    describeAlias: (fSig: number, fNyq: number, fApp: number) =>
      `מצב קיפול תדרים: תדר אות ${iso(`${fSig.toFixed(1)} Hz`)}, תדר נייקוויסט ${iso(`${fNyq.toFixed(1)} Hz`)}, תדר נצפה ${iso(`${fApp.toFixed(1)} Hz`)}.`,
    describeLeak: (cycles: number, pad: number, df: number) =>
      `מצב זליגה ספקטרלית: ${iso(cycles.toFixed(1))} מחזורים ב-${iso('1 s')}, ריפוד באפסים ${iso(`${pad}×`)}, ריווח ${iso(`${df.toFixed(3)} Hz`)}.`,
    describePhase: (origT: number, reconT: number, diff: number) =>
      `מצב הרס מופע: שיא מקורי ב-${iso(`t = ${origT.toFixed(2)} s`)}, שיא ללא מופע ב-${iso(`t = ${reconT.toFixed(2)} s`)}, הפרש ספקטרום מרבי ${iso(diff.toFixed(2))}.`,
  },
} satisfies Record<Lang, unknown>;

export default function SamplingAliasing(props: SamplingAliasingProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    mode: cleanMode(props.mode, 'aliasing'),
    fSig: cleanFSig(props.fSig, 3),
    fS: cleanFS(props.fS, 10),
    cycles: cleanCycles(props.cycles, 8.5),
    padFactor: cleanPadFactor(props.padFactor, 1),
  };

  const [mode, setMode] = useState<SamplingMode>(base.mode);
  const [fSig, setFSig] = useState(base.fSig);
  const [fS, setFS] = useState(base.fS);
  const [cycles, setCycles] = useState(base.cycles);
  const [padFactor, setPadFactor] = useState(base.padFactor);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.mode === 'string') setMode(cleanMode(st.mode, base.mode));
        if (typeof st.fSig === 'number') setFSig(cleanFSig(st.fSig, base.fSig));
        if (typeof st.fS === 'number') setFS(cleanFS(st.fS, base.fS));
        if (typeof st.cycles === 'number') setCycles(cleanCycles(st.cycles, base.cycles));
        if (typeof st.padFactor === 'number') setPadFactor(cleanPadFactor(st.padFactor, base.padFactor));
      }),
    [props.id],
  );

  // Mode 1 data: aliasing
  const aliasData = useMemo(() => {
    const fNyq = fS / 2;
    const fApparent = aliasedFrequency(fSig, fS);
    const dt = 1 / fS;
    const samples = new Float64Array(ALIAS_FFT_N);
    for (let i = 0; i < ALIAS_FFT_N; i++) {
      const t = (i - ALIAS_FFT_N / 2) * dt;
      const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / ALIAS_FFT_N));
      samples[i] = Math.cos(2 * Math.PI * fSig * t) * win;
    }
    const spec = spectrum(samples, dt);
    const scale = (ALIAS_FFT_N * dt) / 4; // Hann mean 0.5 -> cosine peak normalizes to 1
    const pts: [number, number][] = [];
    let maxMag = 1;
    const half = ALIAS_FFT_N >> 1;
    for (let k = 0; k <= ALIAS_FFT_N; k++) {
      const idx = k < half ? half + k : k === ALIAS_FFT_N ? half : k - half;
      const f = (k / ALIAS_FFT_N) * fS;
      const m = cAbs({ re: spec.re[idx], im: spec.im[idx] }) / scale;
      pts.push([f, m]);
      if (m > maxMag) maxMag = m;
    }
    return { fNyq, fApparent, pts, maxMag };
  }, [fSig, fS]);

  // Mode 2 data: spectral leakage & zero-padding
  const leakData = useMemo(() => {
    const dt = 1 / LEAK_N0;
    const buildMag = (factor: number) => {
      const n = factor * LEAK_N0;
      const padded = new Float64Array(n);
      for (let i = 0; i < LEAK_N0; i++) {
        padded[i] = Math.cos(2 * Math.PI * cycles * i * dt);
      }
      const spec = spectrum(padded, dt);
      const pts: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        const f = spec.omega[i] / (2 * Math.PI);
        if (f >= -1e-9 && f <= LEAK_F_MAX + 1e-9) {
          pts.push([Math.max(0, f), 2 * cAbs({ re: spec.re[i], im: spec.im[i] })]);
        }
      }
      return pts;
    };
    const activePts = buildMag(padFactor);
    const envPts = padFactor >= 8 ? activePts : buildMag(8);
    let maxMag = 1;
    for (const [, m] of envPts) if (m > maxMag) maxMag = m;
    return { activePts, envPts, binSpacing: 1 / padFactor, maxMag };
  }, [cycles, padFactor]);

  // Mode 3 data: phase destruction (computed once, independent of sliders)
  const phaseData = useMemo(() => {
    const tArr = new Float64Array(PHASE_N);
    const orig = new Float64Array(PHASE_N);
    let origPeakIdx = 0;
    let origMax = -Infinity;
    for (let i = 0; i < PHASE_N; i++) {
      const t = (i - PHASE_N / 2) * PHASE_DT;
      tArr[i] = t;
      const v = gaussianPulse(t - 1.5, 0.25) + 0.55 * gaussianPulse(t + 2.2, 0.45);
      orig[i] = v;
      if (v > origMax) {
        origMax = v;
        origPeakIdx = i;
      }
    }
    const recon = reconstructMagnitudeOnly(orig, PHASE_DT);
    let reconPeakIdx = 0;
    let reconMax = -Infinity;
    for (let i = 0; i < PHASE_N; i++) {
      if (recon[i] > reconMax) {
        reconMax = recon[i];
        reconPeakIdx = i;
      }
    }
    const specOrig = spectrum(orig, PHASE_DT);
    const specRecon = spectrum(recon, PHASE_DT);
    let maxMagDiff = 0;
    let maxSpec = 0;
    const origSpecPts: [number, number][] = [];
    const reconSpecPts: [number, number][] = [];
    for (let i = 0; i < PHASE_N; i++) {
      const m1 = cAbs({ re: specOrig.re[i], im: specOrig.im[i] });
      const m2 = cAbs({ re: specRecon.re[i], im: specRecon.im[i] });
      const d = Math.abs(m1 - m2);
      if (d > maxMagDiff) maxMagDiff = d;
      const w = specOrig.omega[i];
      if (w >= -PHASE_W_LIM && w <= PHASE_W_LIM) {
        origSpecPts.push([w, m1]);
        reconSpecPts.push([w, m2]);
        if (m1 > maxSpec) maxSpec = m1;
      }
    }
    return {
      tArr,
      orig,
      recon,
      origPeakT: tArr[origPeakIdx],
      reconPeakT: tArr[reconPeakIdx],
      maxMagDiff,
      maxTimeY: Math.max(origMax, reconMax),
      origSpecPts,
      reconSpecPts,
      maxSpec,
    };
  }, []);

  const description =
    mode === 'aliasing'
      ? L.describeAlias(fSig, aliasData.fNyq, aliasData.fApparent)
      : mode === 'leakage'
        ? L.describeLeak(cycles, padFactor, leakData.binSpacing)
        : L.describePhase(phaseData.origPeakT, phaseData.reconPeakT, phaseData.maxMagDiff);

  useEffect(() => {
    setLive(description);
    const t = props.tasks;
    if (t?.includes('alias-fold') && mode === 'aliasing' && fSig > fS / 2) {
      markTask(`${props.id}:alias-fold`);
    }
    if (t?.includes('leakage-sinc') && mode === 'leakage' && padFactor >= 4) {
      markTask(`${props.id}:leakage-sinc`);
    }
    if (t?.includes('phase-destroy') && mode === 'phase') {
      markTask(`${props.id}:phase-destroy`);
    }
  }, [mode, fSig, fS, cycles, padFactor, description]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const stacked = narrow || vw.w < 500;

    let leftBox: { x: number; y: number; w: number; h: number };
    let rightBox: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const splitX = vw.w * 0.5;
      leftBox = insetBox({ x: 0, y: 12, w: splitX, h: vw.h - 12 }, { l: 48, r: 14, t: 18, b: 44 });
      rightBox = insetBox({ x: splitX, y: 12, w: vw.w - splitX, h: vw.h - 12 }, { l: 50, r: 16, t: 18, b: 44 });
    } else {
      const topH = vw.h * 0.49;
      leftBox = insetBox({ x: 0, y: 10, w: vw.w, h: topH - 10 }, { l: 48, r: 16, t: 18, b: 42 });
      rightBox = insetBox({ x: 0, y: topH + 6, w: vw.w, h: vw.h - topH - 6 }, { l: 48, r: 16, t: 18, b: 42 });
    }

    const drawTitle = (box: { x: number; y: number; w: number }, text: string) => {
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(text, box.x + box.w / 2, box.y - 18);
      ctx.restore();
    };

    if (mode === 'aliasing') {
      // --- Left: time domain [0, 1] s ---
      const timePlot = makePlot(
        leftBox,
        { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1], label: L.xAxisTime },
        { min: -1.35, max: 1.35, ticks: [-1, 0, 1], label: L.yAxisSig },
      );
      drawAxes(ctx, timePlot, p, { dir });
      drawTitle(leftBox, L.aliasTimeTitle);

      // Zero line
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.42);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(leftBox.x, timePlot.py(0));
      ctx.lineTo(leftBox.x + leftBox.w, timePlot.py(0));
      ctx.stroke();
      ctx.restore();

      // True signal (dashed --ink2)
      drawCurve(ctx, timePlot, (t) => Math.cos(2 * Math.PI * fSig * t), {
        color: withAlpha(p.ink2, 0.72),
        width: 1.5,
        dash: [5, 4],
        samples: 360,
      });

      // Reconstructed aliased signal (--hot)
      drawCurve(ctx, timePlot, (t) => Math.cos(2 * Math.PI * aliasData.fApparent * t), {
        color: p.hot,
        width: 2.3,
        samples: 300,
      });

      // Sample stems + dots at rate fS (--cold)
      const nSamples = Math.floor(fS + 1e-9);
      const yZero = timePlot.py(0);
      ctx.save();
      for (let n = 0; n <= nSamples; n++) {
        const tn = n / fS;
        if (tn > 1 + 1e-9) break;
        const yn = Math.cos(2 * Math.PI * fSig * tn);
        const sx = timePlot.px(tn);
        const sy = timePlot.py(yn);
        ctx.strokeStyle = withAlpha(p.cold, 0.45);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx, yZero);
        ctx.lineTo(sx, sy);
        ctx.stroke();

        ctx.fillStyle = p.cold;
        ctx.beginPath();
        ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();

      // Legend inside top-right
      ctx.save();
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      const lx = leftBox.x + leftBox.w - 6;
      const ly = leftBox.y + 5;
      ctx.fillStyle = p.ink2;
      ctx.fillText(`--- ${L.trueLegend}`, lx, ly);
      ctx.fillStyle = p.hot;
      ctx.fillText(`— ${L.aliasLegend}`, lx, ly + 13);
      ctx.fillStyle = p.cold;
      ctx.fillText(`• ${L.samplesLegend}`, lx, ly + 26);
      ctx.restore();

      // --- Right: DFT magnitude over [0, fS] ---
      const yMax = Math.max(1.25, aliasData.maxMag * 1.18);
      const specPlot = makePlot(
        rightBox,
        { min: 0, max: fS, label: L.xAxisFreqHz },
        { min: 0, max: yMax, ticks: [0, 0.5, 1], label: L.yAxisSpec },
      );
      drawAxes(ctx, specPlot, p, { dir });
      drawTitle(rightBox, L.aliasSpecTitle);

      // Subtle tint on folded mirror zone [fS/2, fS]
      const xNyq = specPlot.px(aliasData.fNyq);
      ctx.save();
      ctx.fillStyle = withAlpha(p.hot, 0.055);
      ctx.fillRect(xNyq, rightBox.y, rightBox.x + rightBox.w - xNyq, rightBox.h);

      // Clipped DFT spectrum curve + fill
      ctx.save();
      ctx.beginPath();
      ctx.rect(rightBox.x, rightBox.y - 2, rightBox.w, rightBox.h + 4);
      ctx.clip();

      ctx.fillStyle = withAlpha(p.cold, 0.16);
      ctx.beginPath();
      ctx.moveTo(specPlot.px(0), specPlot.py(0));
      for (const [f, m] of aliasData.pts) {
        ctx.lineTo(specPlot.px(f), specPlot.py(m));
      }
      ctx.lineTo(specPlot.px(fS), specPlot.py(0));
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.1;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      aliasData.pts.forEach(([f, m], idx) => {
        const sx = specPlot.px(f);
        const sy = specPlot.py(m);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.restore();

      // Dashed Nyquist vertical line at fS/2
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(xNyq, rightBox.y);
      ctx.lineTo(xNyq, rightBox.y + rightBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.fillStyle = p.hot;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('f_s/2', xNyq + 5, rightBox.y + 6);

      // Apparent peak marker in --hot
      const xApp = specPlot.px(aliasData.fApparent);
      const peakAmp = aliasData.fApparent < 1e-6 || Math.abs(aliasData.fApparent - aliasData.fNyq) < 1e-6 ? 2 : 1;
      const yApp = specPlot.py(Math.min(yMax * 0.96, peakAmp));
      ctx.fillStyle = p.hot;
      ctx.beginPath();
      ctx.arc(xApp, yApp, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (mode === 'leakage') {
      // --- Left: finite-window cosine over T = 1 s ---
      const timePlot = makePlot(
        leftBox,
        { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1], label: L.xAxisTime },
        { min: -1.35, max: 1.35, ticks: [-1, 0, 1], label: L.yAxisSig },
      );
      drawAxes(ctx, timePlot, p, { dir });
      drawTitle(leftBox, L.leakTimeTitle);

      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.42);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(leftBox.x, timePlot.py(0));
      ctx.lineTo(leftBox.x + leftBox.w, timePlot.py(0));
      ctx.stroke();

      // Window edges at t = 0 and t = 1
      ctx.strokeStyle = withAlpha(p.hot, 0.55);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(timePlot.px(0), leftBox.y);
      ctx.lineTo(timePlot.px(0), leftBox.y + leftBox.h);
      ctx.moveTo(timePlot.px(1), leftBox.y);
      ctx.lineTo(timePlot.px(1), leftBox.y + leftBox.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      drawCurve(ctx, timePlot, (t) => Math.cos(2 * Math.PI * cycles * t), {
        color: p.cold,
        width: 2.2,
        samples: 360,
      });

      // Highlight boundary values (seamless when integer cycles, mismatch when half-integer)
      const yStart = timePlot.py(1);
      const yEnd = timePlot.py(Math.cos(2 * Math.PI * cycles));
      ctx.save();
      ctx.fillStyle = p.hot;
      ctx.beginPath();
      ctx.arc(timePlot.px(0), yStart, 4, 0, Math.PI * 2);
      ctx.arc(timePlot.px(1), yEnd, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // --- Right: zero-padded FFT magnitude over [0, 16] Hz ---
      const yMax = Math.max(1.2, leakData.maxMag * 1.18);
      const specPlot = makePlot(
        rightBox,
        { min: 0, max: LEAK_F_MAX, ticks: [0, 4, 8, 12, 16], label: L.xAxisFreqHz },
        { min: 0, max: yMax, ticks: [0, 0.5, 1], label: L.yAxisSpec },
      );
      drawAxes(ctx, specPlot, p, { dir });
      drawTitle(rightBox, L.leakSpecTitle);

      ctx.save();
      ctx.beginPath();
      ctx.rect(rightBox.x, rightBox.y - 2, rightBox.w, rightBox.h + 4);
      ctx.clip();

      // Underlying continuous sinc lobe envelope (dashed --ink2)
      ctx.strokeStyle = withAlpha(p.ink2, 0.65);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      leakData.envPts.forEach(([f, m], idx) => {
        const sx = specPlot.px(f);
        const sy = specPlot.py(m);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      // Active padded FFT bins (--hot)
      if (padFactor === 1) {
        const y0 = specPlot.py(0);
        for (const [f, m] of leakData.activePts) {
          const sx = specPlot.px(f);
          const sy = specPlot.py(m);
          ctx.strokeStyle = p.hot;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sx, y0);
          ctx.lineTo(sx, sy);
          ctx.stroke();

          ctx.fillStyle = p.hot;
          ctx.beginPath();
          ctx.arc(sx, sy, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.strokeStyle = p.hot;
        ctx.lineWidth = 2.2;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        leakData.activePts.forEach(([f, m], idx) => {
          const sx = specPlot.px(f);
          const sy = specPlot.py(m);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();

        ctx.fillStyle = p.hot;
        for (const [f, m] of leakData.activePts) {
          ctx.beginPath();
          ctx.arc(specPlot.px(f), specPlot.py(m), 2.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // Legend inside top-right
      ctx.save();
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      const lx = rightBox.x + rightBox.w - 6;
      const ly = rightBox.y + 5;
      ctx.fillStyle = p.ink2;
      ctx.fillText(`--- ${L.sincLegend}`, lx, ly);
      ctx.fillStyle = p.hot;
      ctx.fillText(`• ${L.binsLegend}`, lx, ly + 14);
      ctx.restore();
    } else {
      // --- Mode 'phase': asymmetric two-pulse signal vs magnitude-only reconstruction ---
      const yTimeMax = Math.max(1.25, phaseData.maxTimeY * 1.18);
      const timePlot = makePlot(
        leftBox,
        { min: -PHASE_T_LIM, max: PHASE_T_LIM, ticks: [-4, -2, 0, 2, 4], label: L.xAxisTime },
        { min: -0.25, max: yTimeMax, ticks: [0, 0.5, 1], label: L.yAxisSig },
      );
      drawAxes(ctx, timePlot, p, { dir });
      drawTitle(leftBox, L.phaseTimeTitle);

      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.42);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(leftBox.x, timePlot.py(0));
      ctx.lineTo(leftBox.x + leftBox.w, timePlot.py(0));
      ctx.moveTo(timePlot.px(0), leftBox.y);
      ctx.lineTo(timePlot.px(0), leftBox.y + leftBox.h);
      ctx.stroke();

      ctx.beginPath();
      ctx.rect(leftBox.x, leftBox.y - 2, leftBox.w, leftBox.h + 4);
      ctx.clip();

      // Original asymmetric two-pulse signal (--cold)
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < PHASE_N; i++) {
        const t = phaseData.tArr[i];
        if (t < -PHASE_T_LIM || t > PHASE_T_LIM) continue;
        const sx = timePlot.px(t);
        const sy = timePlot.py(phaseData.orig[i]);
        if (!started) {
          ctx.moveTo(sx, sy);
          started = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      ctx.stroke();

      // Magnitude-only (zero-phase) reconstruction (--hot)
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      started = false;
      for (let i = 0; i < PHASE_N; i++) {
        const t = phaseData.tArr[i];
        if (t < -PHASE_T_LIM || t > PHASE_T_LIM) continue;
        const sx = timePlot.px(t);
        const sy = timePlot.py(phaseData.recon[i]);
        if (!started) {
          ctx.moveTo(sx, sy);
          started = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Legend inside top-right
      ctx.save();
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      const lx = leftBox.x + leftBox.w - 6;
      const ly = leftBox.y + 5;
      ctx.fillStyle = p.cold;
      ctx.fillText(`— ${L.origLegend}`, lx, ly);
      ctx.fillStyle = p.hot;
      ctx.fillText(`— ${L.zeroPhaseLegend}`, lx, ly + 14);
      ctx.restore();

      // --- Right: identical |F(omega)| magnitude spectrum ---
      const ySpecMax = Math.max(1.0, phaseData.maxSpec * 1.18);
      const specPlot = makePlot(
        rightBox,
        { min: -PHASE_W_LIM, max: PHASE_W_LIM, ticks: [-12, -6, 0, 6, 12], label: L.xAxisOmega },
        { min: 0, max: ySpecMax, label: L.yAxisSpec },
      );
      drawAxes(ctx, specPlot, p, { dir });
      drawTitle(rightBox, L.phaseSpecTitle);

      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.45);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(specPlot.px(0), rightBox.y);
      ctx.lineTo(specPlot.px(0), rightBox.y + rightBox.h);
      ctx.stroke();

      ctx.beginPath();
      ctx.rect(rightBox.x, rightBox.y - 2, rightBox.w, rightBox.h + 4);
      ctx.clip();

      // Original |F(omega)| (--cold thick solid)
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 3.0;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      phaseData.origSpecPts.forEach(([w, m], idx) => {
        const sx = specPlot.px(w);
        const sy = specPlot.py(m);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();

      // Magnitude-only |F(omega)| (--hot dashed overlaid right on top)
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 1.9;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      phaseData.reconSpecPts.forEach(([w, m], idx) => {
        const sx = specPlot.px(w);
        const sy = specPlot.py(m);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Legend inside top-right
      ctx.save();
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      const rlx = rightBox.x + rightBox.w - 6;
      const rly = rightBox.y + 5;
      ctx.fillStyle = p.cold;
      ctx.fillText(`— ${L.origLegend}`, rlx, rly);
      ctx.fillStyle = p.hot;
      ctx.fillText(`--- ${L.zeroPhaseLegend}`, rlx, rly + 14);
      ctx.restore();
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [mode, fSig, fS, cycles, padFactor, aliasData, leakData, narrow, props.lang]);

  const readout =
    mode === 'aliasing' ? (
      <div class="gas-readout">
        <span>
          <span
            class="swatch"
            style={{
              display: 'inline-block',
              width: '0.7em',
              height: '0.7em',
              borderRadius: '50%',
              background: 'var(--cold)',
              marginInlineEnd: '0.35em',
            }}
            aria-hidden="true"
          />
          {L.fSigReadout}:{' '}
          <bdi class="ltr">
            <b class="q">{fSig.toFixed(1)}</b>
          </bdi>
        </span>
        <span>
          {L.fNyqReadout}:{' '}
          <bdi class="ltr">
            <b class="q">{aliasData.fNyq.toFixed(1)}</b>
          </bdi>
        </span>
        <span>
          <span
            class="swatch"
            style={{
              display: 'inline-block',
              width: '0.7em',
              height: '0.7em',
              borderRadius: '50%',
              background: 'var(--hot)',
              marginInlineEnd: '0.35em',
            }}
            aria-hidden="true"
          />
          {L.fAppReadout}:{' '}
          <bdi class="ltr">
            <b class="q">{aliasData.fApparent.toFixed(1)}</b>
          </bdi>
        </span>
      </div>
    ) : mode === 'leakage' ? (
      <div class="gas-readout">
        <span>
          <span
            class="swatch"
            style={{
              display: 'inline-block',
              width: '0.7em',
              height: '0.7em',
              borderRadius: '50%',
              background: 'var(--cold)',
              marginInlineEnd: '0.35em',
            }}
            aria-hidden="true"
          />
          {L.cyclesReadout}:{' '}
          <bdi class="ltr">
            <b class="q">{cycles.toFixed(1)}</b>
          </bdi>
        </span>
        <span>
          <span
            class="swatch"
            style={{
              display: 'inline-block',
              width: '0.7em',
              height: '0.7em',
              borderRadius: '50%',
              background: 'var(--hot)',
              marginInlineEnd: '0.35em',
            }}
            aria-hidden="true"
          />
          {L.padReadout}:{' '}
          <bdi class="ltr">
            <b class="q">{padFactor.toFixed(0)}</b>×
          </bdi>
        </span>
        <span>
          {L.dfReadout}:{' '}
          <bdi class="ltr">
            <b class="q">{leakData.binSpacing.toFixed(3)}</b>
          </bdi>
        </span>
      </div>
    ) : (
      <div class="gas-readout">
        <span>
          <span
            class="swatch"
            style={{
              display: 'inline-block',
              width: '0.7em',
              height: '0.7em',
              borderRadius: '50%',
              background: 'var(--cold)',
              marginInlineEnd: '0.35em',
            }}
            aria-hidden="true"
          />
          {L.origPeakReadout}:{' '}
          <bdi class="ltr">
            <b class="q">{phaseData.origPeakT.toFixed(2)}</b>
          </bdi>
        </span>
        <span>
          <span
            class="swatch"
            style={{
              display: 'inline-block',
              width: '0.7em',
              height: '0.7em',
              borderRadius: '50%',
              background: 'var(--hot)',
              marginInlineEnd: '0.35em',
            }}
            aria-hidden="true"
          />
          {L.reconPeakReadout}:{' '}
          <bdi class="ltr">
            <b class="q">{phaseData.reconPeakT.toFixed(2)}</b>
          </bdi>
        </span>
        <span>
          {L.magDiffReadout}:{' '}
          <bdi class="ltr">
            <b class="q">{phaseData.maxMagDiff.toFixed(2)}</b>
          </bdi>
        </span>
      </div>
    );

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${description}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.86 : 1.95}
      live={live}
      tasks={tasks}
      onReset={() => {
        setMode(base.mode);
        setFSig(base.fSig);
        setFS(base.fS);
        setCycles(base.cycles);
        setPadFactor(base.padFactor);
      }}
      readout={readout}
      controls={
        <>
          <div class="group">
            {MODES.map((m) => (
              <Toggle
                key={m}
                label={L.modeName[m]}
                on={mode === m}
                onChange={() => setMode(m)}
              />
            ))}
          </div>
          {mode === 'aliasing' && (
            <>
              <Slider
                label={L.fSigSlider}
                min={1}
                max={14}
                step={0.5}
                value={fSig}
                format={(v) => v.toFixed(1)}
                onChange={(v) => setFSig(cleanFSig(v, base.fSig))}
              />
              <Slider
                label={L.fSSlider}
                min={6}
                max={20}
                step={1}
                value={fS}
                format={(v) => v.toFixed(1)}
                onChange={(v) => setFS(cleanFS(v, base.fS))}
              />
            </>
          )}
          {mode === 'leakage' && (
            <>
              <Slider
                label={L.cyclesSlider}
                min={4}
                max={12}
                step={0.5}
                value={cycles}
                format={(v) => v.toFixed(1)}
                onChange={(v) => setCycles(cleanCycles(v, base.cycles))}
              />
              <div class="group">
                <span class="slider-label">{L.padLabel}:</span>
                <Toggle
                  label={L.pad1x}
                  on={padFactor === 1}
                  onChange={() => setPadFactor(1)}
                />
                <Toggle
                  label={L.pad8x}
                  on={padFactor >= 4}
                  onChange={() => setPadFactor(8)}
                />
              </div>
            </>
          )}
          {mode === 'phase' && <p class="hint">{L.phaseHint}</p>}
        </>
      }
    />
  );
}
