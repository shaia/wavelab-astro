/**
 * Fourier series partial-sum synthesis and discrete harmonic spectrum (lesson 3.1, figure fig-3-1a).
 *
 * Static computed figure (does not animate): redraws whenever wave, nMax, duty, size, or theme changes.
 * Left panel: target periodic waveform (dashed grey) and partial sum S_N(t) (--cold) over t/T in [-0.5, 1.5]
 * with omega0 = 2 pi, highlighting the Gibbs overshoot peak horn in --hot for the square wave.
 * Right panel: discrete bar spectrum |c_n| vs harmonic n = 0..min(nMax, 25) (--hot bars) with dashed
 * 1/n (square/sawtooth), 1/n^2 (triangle), or duty*|sinc(n*duty)| (pulse) envelope.
 * Steps may set { wave, nMax, duty }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  cAbs,
  gibbsOvershoot,
  partialSum,
  pulseTrainCoefficients,
  sawtoothCoefficients,
  sincNorm,
  squareCoefficients,
  triangleCoefficients,
} from '~/physics/fourier';
import type { Complex } from '~/physics/phasors';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type FourierWave = 'square' | 'triangle' | 'sawtooth' | 'pulse';
export type FourierSynthesisTaskId = 'gibbs' | 'triangle-fast' | 'pulse-sinc';

export interface FourierSynthesisProps {
  id: string;
  lang: Lang;
  wave?: FourierWave;
  nMax?: number;
  duty?: number;
  tasks?: FourierSynthesisTaskId[];
}

const OMEGA0 = 2 * Math.PI;
const WAVES: readonly FourierWave[] = ['square', 'triangle', 'sawtooth', 'pulse'];

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanWave = (v: unknown, d: FourierWave): FourierWave =>
  v === 'square' || v === 'triangle' || v === 'sawtooth' || v === 'pulse' ? v : d;

const cleanNMax = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 1, 49) : d;

const cleanDuty = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 20) / 20, 0.1, 0.5) : d;

function getCoefficients(wave: FourierWave, nMax: number, duty: number): Complex[] {
  switch (wave) {
    case 'square':
      return squareCoefficients(nMax);
    case 'triangle':
      return triangleCoefficients(nMax);
    case 'sawtooth':
      return sawtoothCoefficients(nMax);
    case 'pulse':
      return pulseTrainCoefficients(duty, nMax);
  }
}

function targetWaveValue(wave: FourierWave, u: number, duty: number): number {
  const frac = ((u % 1) + 1) % 1;
  switch (wave) {
    case 'square':
      if (frac === 0 || Math.abs(frac - 0.5) < 1e-12) return 0;
      return frac < 0.5 ? 1 : -1;
    case 'triangle':
      return (2 / Math.PI) * Math.asin(Math.sin(OMEGA0 * u));
    case 'sawtooth': {
      const centered = ((u + 0.5) % 1 + 1) % 1 - 0.5;
      return 2 * centered;
    }
    case 'pulse': {
      const centered = ((u + 0.5) % 1 + 1) % 1 - 0.5;
      return Math.abs(centered) < duty / 2 ? 1 : 0;
    }
  }
}

const TEXT = {
  en: {
    task: {
      gibbs: 'Keep the square wave and raise N to 35 or more: the Gibbs overshoot horn narrows, yet its peak height refuses to shrink below ~8.95%.',
      'triangle-fast': 'Switch to the triangle wave with N ≥ 5 and watch how its 1/n² spectrum locks onto the target with almost no error.',
      'pulse-sinc': 'Select the pulse train and notice how the harmonic bars trace the |sinc(n·d)| envelope.',
    } satisfies Record<FourierSynthesisTaskId, string>,
    label: 'Live figure: Fourier series partial sum S_N(t) compared against the target periodic waveform beside its discrete harmonic spectrum |c_n| and decay envelope.',
    waveName: {
      square: 'Square',
      triangle: 'Triangle',
      sawtooth: 'Sawtooth',
      pulse: 'Pulse train',
    } satisfies Record<FourierWave, string>,
    nMaxSlider: 'max harmonic N',
    dutySlider: 'duty cycle d',
    nMaxReadout: 'harmonics N',
    overshootReadoutSquare: 'Gibbs overshoot',
    overshootReadoutOther: 'max error',
    ratioReadout: '|c₃| / |c₁|',
    timeTitle: 'partial sum S_N(t)',
    specTitle: 'spectrum |c_n|',
    xAxisTime: 't / T',
    yAxisTime: 'f(t), S_N(t)',
    xAxisSpec: 'harmonic n',
    yAxisSpec: '|c_n|',
    targetLegend: 'target',
    sumLegend: 'S_N(t)',
    gibbsTag: 'Gibbs',
    envLabel: {
      square: '∝ 1/n',
      sawtooth: '∝ 1/n',
      triangle: '∝ 1/n²',
      pulse: 'd·|sinc(nd)|',
    } satisfies Record<FourierWave, string>,
    describe: (wave: FourierWave, nMax: number, overshootPct: number, ratio31: number) =>
      `${wave} wave with N = ${nMax}: ${wave === 'square' ? 'Gibbs overshoot' : 'max pointwise error'} ${overshootPct.toFixed(2)}%, |c₃|/|c₁| = ${ratio31.toFixed(3)}.`,
  },
  he: {
    task: {
      gibbs: `השאירו גל מרובע והגדילו את ${iso('N')} ל-${iso('35')} או יותר: שיא תופעת גיבס נהיה צר יותר, אך גובהו אינו יורד מתחת ל-${iso('~8.95%')}.`,
      'triangle-fast': `עברו לגל משולש עם ${iso('N ≥ 5')} וראו כיצד דעיכת הספקטרום כ-${iso('1/n²')} מצמידה את הסכום החלקי למטרה כמעט ללא שגיאה.`,
      'pulse-sinc': `בחרו ברכבת פולסים וראו כיצד עמודות ההרמונים עוקבות אחר מעטפת ${iso('|sinc(n·d)|')}.`,
    } satisfies Record<FourierSynthesisTaskId, string>,
    label: 'איור חי: סכום חלקי של טור פורייה מול צורת הגל המחזורית לצד הספקטרום הבדיד |c_n| ומעטפת הדעיכה של ההרמונים.',
    waveName: {
      square: 'מרובע',
      triangle: 'משולש',
      sawtooth: 'שן מסור',
      pulse: 'רכבת פולסים',
    } satisfies Record<FourierWave, string>,
    nMaxSlider: `הרמוני מרבי ${iso('N')}`,
    dutySlider: `מחזור פעולה ${iso('d')}`,
    nMaxReadout: `הרמונים ${iso('N')}`,
    overshootReadoutSquare: 'תופעת גיבס',
    overshootReadoutOther: 'שגיאה מרבית',
    ratioReadout: iso('|c₃| / |c₁|'),
    timeTitle: `סכום חלקי ${iso('S_N(t)')}`,
    specTitle: `ספקטרום ${iso('|c_n|')}`,
    xAxisTime: iso('t / T'),
    yAxisTime: iso('f(t), S_N(t)'),
    xAxisSpec: `הרמוני ${iso('n')}`,
    yAxisSpec: iso('|c_n|'),
    targetLegend: 'מטרה',
    sumLegend: iso('S_N(t)'),
    gibbsTag: 'גיבס',
    envLabel: {
      square: iso('∝ 1/n'),
      sawtooth: iso('∝ 1/n'),
      triangle: iso('∝ 1/n²'),
      pulse: iso('d·|sinc(nd)|'),
    } satisfies Record<FourierWave, string>,
    describe: (wave: FourierWave, nMax: number, overshootPct: number, ratio31: number) => {
      const wName = wave === 'square' ? 'גל מרובע' : wave === 'triangle' ? 'גל משולש' : wave === 'sawtooth' ? 'גל שן מסור' : 'רכבת פולסים';
      const metric = wave === 'square' ? 'תופעת גיבס' : 'שגיאה נקודתית מרבית';
      return `${wName} עם ${iso(`N = ${nMax}`)}: ${metric} ${iso(`${overshootPct.toFixed(2)}%`)}, יחס ${iso(`|c₃|/|c₁| = ${ratio31.toFixed(3)}`)}.`;
    },
  },
} satisfies Record<Lang, unknown>;

export default function FourierSynthesis(props: FourierSynthesisProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    wave: cleanWave(props.wave, 'square'),
    nMax: cleanNMax(props.nMax, 7),
    duty: cleanDuty(props.duty, 0.25),
  };

  const [wave, setWave] = useState<FourierWave>(base.wave);
  const [nMax, setNMax] = useState(base.nMax);
  const [duty, setDuty] = useState(base.duty);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.wave === 'string') setWave(cleanWave(st.wave, base.wave));
        if (typeof st.nMax === 'number') setNMax(cleanNMax(st.nMax, base.nMax));
        if (typeof st.duty === 'number') setDuty(cleanDuty(st.duty, base.duty));
      }),
    [props.id],
  );

  const { coeffs, overshootPct, ratio31, gibbsPeak } = useMemo(() => {
    const c = getCoefficients(wave, nMax, duty);
    const cRatio = nMax >= 3 ? c : getCoefficients(wave, 3, duty);
    const rCenter = (cRatio.length - 1) >> 1;
    const mag1 = cAbs(cRatio[rCenter + 1]);
    const mag3 = cAbs(cRatio[rCenter + 3]);
    const r31 = mag1 > 1e-12 ? mag3 / mag1 : 0;

    let ovPct = 0;
    let peak: { u: number; y: number } | null = null;

    if (wave === 'square') {
      ovPct = gibbsOvershoot(nMax) * 100;
      const uEnd = Math.min(0.45, 2 / (nMax + 1));
      const steps = 400;
      let bestU = 0;
      let bestY = 1;
      for (let i = 1; i <= steps; i++) {
        const u = (uEnd * i) / steps;
        const val = partialSum(c, OMEGA0, u);
        if (val > bestY) {
          bestY = val;
          bestU = u;
        }
      }
      peak = { u: bestU, y: bestY };
    } else {
      const samples = 800;
      let maxErr = 0;
      for (let i = 0; i < samples; i++) {
        const u = (i + 0.5) / samples;
        const err = Math.abs(partialSum(c, OMEGA0, u) - targetWaveValue(wave, u, duty));
        if (err > maxErr) maxErr = err;
      }
      ovPct = maxErr * 100;
    }

    return { coeffs: c, overshootPct: ovPct, ratio31: r31, gibbsPeak: peak };
  }, [wave, nMax, duty]);

  useEffect(() => {
    setLive(L.describe(wave, nMax, overshootPct, ratio31));
    const t = props.tasks;
    if (t?.includes('gibbs') && wave === 'square' && nMax >= 35) markTask(`${props.id}:gibbs`);
    if (t?.includes('triangle-fast') && wave === 'triangle' && nMax >= 5) markTask(`${props.id}:triangle-fast`);
    if (t?.includes('pulse-sinc') && wave === 'pulse') markTask(`${props.id}:pulse-sinc`);
  }, [wave, nMax, duty, overshootPct, ratio31]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const stacked = narrow || vw.w < 520;

    let leftBox: { x: number; y: number; w: number; h: number };
    let rightBox: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const splitX = vw.w * 0.54;
      leftBox = insetBox({ x: 0, y: 12, w: splitX, h: vw.h - 12 }, { l: 48, r: 16, t: 20, b: 44 });
      rightBox = insetBox({ x: splitX, y: 12, w: vw.w - splitX, h: vw.h - 12 }, { l: 48, r: 16, t: 20, b: 44 });
    } else {
      const topH = vw.h * 0.5;
      leftBox = insetBox({ x: 0, y: 10, w: vw.w, h: topH - 10 }, { l: 48, r: 16, t: 20, b: 42 });
      rightBox = insetBox({ x: 0, y: topH + 6, w: vw.w, h: vw.h - topH - 6 }, { l: 48, r: 16, t: 20, b: 42 });
    }

    // --- Left panel: target waveform + partial sum S_N(t) over t/T in [-0.5, 1.5] ---
    const isPulse = wave === 'pulse';
    const yMin = isPulse ? -0.35 : -1.42;
    const yMax = isPulse ? 1.35 : 1.42;
    const yTicks = isPulse ? [0, 0.5, 1] : [-1, 0, 1];

    const timePlot = makePlot(
      leftBox,
      { min: -0.5, max: 1.5, ticks: [-0.5, 0, 0.5, 1, 1.5], label: L.xAxisTime },
      { min: yMin, max: yMax, ticks: yTicks, label: L.yAxisTime },
    );
    drawAxes(ctx, timePlot, p, { dir });

    // Left panel title
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${L.timeTitle} — ${L.waveName[wave]}`, leftBox.x + leftBox.w / 2, leftBox.y - 19);
    ctx.restore();

    // Zero baseline
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftBox.x, timePlot.py(0));
    ctx.lineTo(leftBox.x + leftBox.w, timePlot.py(0));
    ctx.stroke();
    ctx.restore();

    // Target periodic waveform (dashed grey, piecewise exact for sharp jumps)
    ctx.save();
    ctx.beginPath();
    ctx.rect(leftBox.x, leftBox.y - 2, leftBox.w, leftBox.h + 4);
    ctx.clip();
    ctx.strokeStyle = withAlpha(p.ink2, 0.65);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.lineJoin = 'miter';
    ctx.beginPath();

    if (wave === 'square') {
      const pts: [number, number][] = [
        [-0.5, -1],
        [0, -1],
        [0, 1],
        [0.5, 1],
        [0.5, -1],
        [1, -1],
        [1, 1],
        [1.5, 1],
      ];
      pts.forEach(([u, y], idx) => {
        if (idx === 0) ctx.moveTo(timePlot.px(u), timePlot.py(y));
        else ctx.lineTo(timePlot.px(u), timePlot.py(y));
      });
    } else if (wave === 'triangle') {
      const pts: [number, number][] = [
        [-0.5, 0],
        [-0.25, -1],
        [0.25, 1],
        [0.75, -1],
        [1.25, 1],
        [1.5, 0],
      ];
      pts.forEach(([u, y], idx) => {
        if (idx === 0) ctx.moveTo(timePlot.px(u), timePlot.py(y));
        else ctx.lineTo(timePlot.px(u), timePlot.py(y));
      });
    } else if (wave === 'sawtooth') {
      const pts: [number, number][] = [
        [-0.5, -1],
        [0.5, 1],
        [0.5, -1],
        [1.5, 1],
      ];
      pts.forEach(([u, y], idx) => {
        if (idx === 0) ctx.moveTo(timePlot.px(u), timePlot.py(y));
        else ctx.lineTo(timePlot.px(u), timePlot.py(y));
      });
    } else {
      const hd = duty / 2;
      const pts: [number, number][] = [
        [-0.5, 0],
        [-hd, 0],
        [-hd, 1],
        [hd, 1],
        [hd, 0],
        [1 - hd, 0],
        [1 - hd, 1],
        [1 + hd, 1],
        [1 + hd, 0],
        [1.5, 0],
      ];
      pts.forEach(([u, y], idx) => {
        if (idx === 0) ctx.moveTo(timePlot.px(u), timePlot.py(y));
        else ctx.lineTo(timePlot.px(u), timePlot.py(y));
      });
    }
    ctx.stroke();
    ctx.restore();

    // Partial sum S_N(t) in --cold
    const curveSamples = Math.max(420, nMax * 26);
    drawCurve(ctx, timePlot, (u) => partialSum(coeffs, OMEGA0, u), {
      color: p.cold,
      width: 2.3,
      samples: curveSamples,
    });

    // Highlight Gibbs overshoot horn in --hot when wave === 'square'
    if (wave === 'square' && gibbsPeak && gibbsPeak.y > 1) {
      const y1 = timePlot.py(1);
      // Shade first overshoot horn after u = 0 where S_N(u) > 1
      const hornEnd = Math.min(0.45, 2.5 / (nMax + 1));
      const hornSamples = 140;
      const hornPts: [number, number][] = [];
      let inHorn = false;
      for (let i = 0; i <= hornSamples; i++) {
        const u = (hornEnd * i) / hornSamples;
        const y = partialSum(coeffs, OMEGA0, u);
        if (y >= 1) {
          inHorn = true;
          hornPts.push([u, y]);
        } else if (inHorn) {
          break;
        }
      }

      if (hornPts.length >= 2) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
        ctx.clip();

        // Filled translucent horn above y = 1
        ctx.fillStyle = withAlpha(p.hot, 0.25);
        ctx.beginPath();
        ctx.moveTo(timePlot.px(hornPts[0][0]), y1);
        for (const [u, y] of hornPts) {
          ctx.lineTo(timePlot.px(u), timePlot.py(y));
        }
        ctx.lineTo(timePlot.px(hornPts[hornPts.length - 1][0]), y1);
        ctx.closePath();
        ctx.fill();

        // Highlighted --hot outline of the horn
        ctx.strokeStyle = p.hot;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        hornPts.forEach(([u, y], idx) => {
          if (idx === 0) ctx.moveTo(timePlot.px(u), timePlot.py(y));
          else ctx.lineTo(timePlot.px(u), timePlot.py(y));
        });
        ctx.stroke();

        // Subtle horizontal dashed guide at overshoot peak
        const pyPeak = timePlot.py(gibbsPeak.y);
        ctx.strokeStyle = withAlpha(p.hot, 0.55);
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(timePlot.px(0), pyPeak);
        ctx.lineTo(timePlot.px(0.5), pyPeak);
        ctx.stroke();
        ctx.restore();
      }

      drawMarker(ctx, timePlot, gibbsPeak.u, gibbsPeak.y, p.hot, { radius: 4.5 });

      // Peak label next to horn
      ctx.save();
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.fillStyle = p.hot;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const lx = Math.min(leftBox.x + leftBox.w - 64, timePlot.px(gibbsPeak.u) + 7);
      const ly = Math.max(leftBox.y + 13, timePlot.py(gibbsPeak.y) - 3);
      ctx.fillText(`+${overshootPct.toFixed(1)}%`, lx, ly);
      ctx.restore();
    }

    // Legend inside top-right of left plot
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const legX = leftBox.x + leftBox.w - 6;
    let legY = leftBox.y + 6;
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.sumLegend}`, legX, legY);
    legY += 14;
    ctx.fillStyle = p.ink2;
    ctx.fillText(`--- ${L.targetLegend}`, legX, legY);
    ctx.restore();

    // --- Right panel: discrete bar spectrum |c_n| for n = 0..min(nMax, 25) ---
    const maxDisplayN = Math.min(nMax, 25);
    const axisMaxN = Math.max(5, maxDisplayN);
    const xTickStep = axisMaxN <= 7 ? 1 : axisMaxN <= 15 ? 2 : 5;
    const xTicks: number[] = [];
    for (let n = 0; n <= axisMaxN; n += xTickStep) xTicks.push(n);

    const specYMax =
      wave === 'square'
        ? 0.72
        : wave === 'pulse'
          ? Math.max(0.2, Math.ceil(duty * 12.5) / 10)
          : 0.48;
    const specYTicks =
      specYMax >= 0.65
        ? [0, 0.2, 0.4, 0.6]
        : specYMax >= 0.45
          ? [0, 0.15, 0.3, 0.45]
          : specYMax >= 0.3
            ? [0, 0.1, 0.2, 0.3]
            : [0, 0.05, 0.1, 0.15, 0.2];

    const specPlot = makePlot(
      rightBox,
      {
        min: -0.6,
        max: axisMaxN + 0.7,
        ticks: xTicks,
        format: (v) => String(Math.round(v)),
        label: L.xAxisSpec,
      },
      {
        min: 0,
        max: specYMax,
        ticks: specYTicks,
        format: (v) => v.toFixed(2).replace(/\.?0+$/, '') || '0',
        label: L.yAxisSpec,
      },
    );
    drawAxes(ctx, specPlot, p, { dir });

    // Right panel title
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.specTitle, rightBox.x + rightBox.w / 2, rightBox.y - 19);
    ctx.restore();

    // Dashed envelope curve
    const envFn = (x: number): number => {
      if (wave === 'pulse') return x >= 0 ? duty * Math.abs(sincNorm(x * duty)) : Number.NaN;
      if (x < 0.85) return Number.NaN;
      if (wave === 'square') return 2 / (Math.PI * x);
      if (wave === 'sawtooth') return 1 / (Math.PI * x);
      return 4 / (Math.PI * Math.PI * x * x);
    };

    drawCurve(ctx, specPlot, envFn, {
      color: withAlpha(p.ink2, 0.78),
      width: 1.5,
      dash: [5, 4],
      samples: 260,
    });

    // Discrete harmonic bars (--hot)
    const barW = Math.min(18, Math.max(3, (rightBox.w / (axisMaxN + 2)) * 0.56));
    const yBase = specPlot.py(0);
    const center = (coeffs.length - 1) >> 1;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rightBox.x, rightBox.y, rightBox.w, rightBox.h);
    ctx.clip();

    for (let n = 0; n <= maxDisplayN; n++) {
      const mag = cAbs(coeffs[center + n]);
      if (mag < 1e-6) continue;
      const sx = specPlot.px(n);
      const sy = specPlot.py(mag);
      const h = Math.max(1.5, yBase - sy);

      ctx.fillStyle = withAlpha(p.hot, 0.82);
      ctx.fillRect(sx - barW / 2, sy, barW, h);

      ctx.fillStyle = p.hot;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.min(3.5, Math.max(2, barW * 0.32)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Envelope legend inside top-right of spectrum plot
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.ink2;
    ctx.fillText(`--- ${L.envLabel[wave]}`, rightBox.x + rightBox.w - 6, rightBox.y + 6);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [wave, nMax, duty, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(wave, nMax, overshootPct, ratio31)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.86 : 1.95}
      live={live}
      tasks={tasks}
      onReset={() => {
        setWave(base.wave);
        setNMax(base.nMax);
        setDuty(base.duty);
      }}
      readout={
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
            {L.nMaxReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{String(nMax)}</b>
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
            {wave === 'square' ? L.overshootReadoutSquare : L.overshootReadoutOther}:{' '}
            <bdi class="ltr">
              <b class="q">{overshootPct.toFixed(2)}</b>%
            </bdi>
          </span>
          <span>
            {L.ratioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{ratio31.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {WAVES.map((w) => (
              <Toggle
                key={w}
                label={L.waveName[w]}
                on={wave === w}
                onChange={() => setWave(w)}
                swatch={wave === w ? 'var(--cold)' : undefined}
              />
            ))}
          </div>
          <Slider
            label={L.nMaxSlider}
            min={1}
            max={49}
            step={2}
            value={nMax}
            format={(v) => String(Math.round(v))}
            onChange={(v) => setNMax(cleanNMax(v, base.nMax))}
          />
          {wave === 'pulse' && (
            <Slider
              label={L.dutySlider}
              min={0.1}
              max={0.5}
              step={0.05}
              value={duty}
              format={(v) => v.toFixed(2)}
              onChange={(v) => setDuty(cleanDuty(v, base.duty))}
            />
          )}
        </>
      }
    />
  );
}
