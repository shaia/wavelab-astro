/**
 * Convolution explorer: step response, ramp response, resonant burst buildup & ringdown,
 * and a train of mixed-sign kicks (lesson 5.1, figure fig-5-1b).
 *
 * Static computed figure (does not animate): redraws whenever drive, Q, burstCycles, size, or theme changes.
 * Physical parameters: m = 0.5 kg, k = 8.0 N/m (omega0 = 4.0 rad/s, T0 = pi/2 s, F0 = 1.0 N, F0/k = 0.125 m),
 * b = sqrt(m k) / Q (Q = 0.5 is exact critical damping).
 * Layout: two stacked panes sharing the time axis — top (32% height) shows applied force F(t) in --hot
 * (or 5 mixed-sign impulse arrows in 'kicks' mode); bottom (68% height) shows displacement x(t) in --cold.
 * Steps may set { drive, Q, burstCycles } or use named step presets.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  convolutionResponse,
  impulseResponse,
  stepOvershootFraction,
  stepResponse,
} from '~/physics/oscillators';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot, niceTicks, type Plot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type DriveKind = 'step' | 'ramp' | 'burst' | 'kicks';
export type ConvolutionExplorerTaskId = 'step-critical' | 'burst-saturation' | 'train-of-kicks';

export interface ConvolutionExplorerProps {
  id: string;
  lang: Lang;
  drive?: DriveKind;
  Q?: number;
  burstCycles?: number;
  tasks?: ConvolutionExplorerTaskId[];
}

const M = 0.5;
const K = 8.0;
const OMEGA0 = Math.sqrt(K / M); // 4.0 rad/s
const T0 = (2 * Math.PI) / OMEGA0; // pi / 2 s
const F0 = 1.0;
const X_EQ = F0 / K; // 0.125 m
const SQRT_MK = Math.sqrt(M * K); // 2.0

const DRIVES: readonly DriveKind[] = ['step', 'ramp', 'burst', 'kicks'];

const KICKS: readonly { tCycles: number; strength: number }[] = [
  { tCycles: 0.7, strength: 0.95 },
  { tCycles: 2.1, strength: 0.8 },
  { tCycles: 3.6, strength: -0.9 },
  { tCycles: 4.9, strength: -0.7 },
  { tCycles: 6.4, strength: 0.85 },
];

const STEP_PRESETS: Record<string, { drive: DriveKind; Q: number; burstCycles: number }> = {
  'step-overshoot': { drive: 'step', Q: 10, burstCycles: 3 },
  'step-critical': { drive: 'step', Q: 0.5, burstCycles: 3 },
  'burst-saturation': { drive: 'burst', Q: 10, burstCycles: 30 },
  'train-of-kicks': { drive: 'kicks', Q: 4, burstCycles: 3 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanDrive = (v: unknown, d: DriveKind): DriveKind =>
  v === 'step' || v === 'ramp' || v === 'burst' || v === 'kicks' ? v : d;
const cleanQ = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 0.5, 20) : d;
const cleanBurstCycles = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 2, 30) : d;

const TEXT = {
  en: {
    task: {
      'step-critical': 'Lower Q to 0.5 (critical damping) in Step mode and verify that the step overshoot drops to 0.0%.',
      'burst-saturation': 'Choose Resonant burst and increase N_cyc to 20 or more to watch the amplitude saturate at Q F₀/k.',
      'train-of-kicks': 'Switch to Train of kicks to see each causal ringdown begin beneath its orange impulse arrow and sum into x(t).',
    } satisfies Record<ConvolutionExplorerTaskId, string>,
    label:
      'Live figure: two stacked panels comparing applied force F(t) on top with oscillator displacement x(t) = (G * F)(t) below for step, ramp, resonant burst, and kick-train drives.',
    driveName: {
      step: 'Step',
      ramp: 'Ramp',
      burst: 'Resonant burst',
      kicks: 'Train of kicks',
    } satisfies Record<DriveKind, string>,
    qSlider: 'quality factor Q',
    cyclesSlider: 'burst cycles N_cyc',
    qReadout: 'Q',
    overshootReadout: 'step overshoot',
    tauReadout: 'decay τ = 2/γ',
    xAxisTime: 'time t (s)',
    yAxisForce: 'F(t) (N)',
    yAxisKick: 'J (N·s)',
    yAxisX: 'x(t) (m)',
    topTitle: {
      step: 'applied force F(t) — step',
      ramp: 'applied force F(t) — ramp',
      burst: 'applied force F(t) — resonant burst',
      kicks: 'applied impulses Jᵢ δ(t − tᵢ)',
    } satisfies Record<DriveKind, string>,
    botTitle: {
      step: 'step response x(t)',
      ramp: 'convolution response x(t) = (G * F)(t)',
      burst: 'resonant buildup & ringdown x(t)',
      kicks: 'superposed causal ringdowns x(t) = Σ Jᵢ G(t − tᵢ)',
    } satisfies Record<DriveKind, string>,
    eqLegend: 'equilibrium F₀/k',
    quasistaticLegend: 'F(t)/k',
    satLegend: '±Q F₀/k',
    totalLegend: 'total x(t)',
    indivLegend: 'individual Jᵢ G(t−tᵢ)',
    describe: (drive: DriveKind, qVal: number, overshootPct: number, tauSec: number, nCyc: number) =>
      `${drive} drive at Q = ${qVal.toFixed(1)}${drive === 'burst' ? ` (${nCyc} cycles)` : ''}: step overshoot ${overshootPct.toFixed(1)}%, decay time τ = ${tauSec.toFixed(2)} s.`,
  },
  he: {
    task: {
      'step-critical': `הנמיכו את ${iso('Q')} ל-${iso('0.5')} (ריסון קריטי) במצב מדרגה וודאו שחריגת המדרגה יורדת ל-${iso('0.0%')}.`,
      'burst-saturation': `בחרו במטח בתהודה והגדילו את ${iso('N_cyc')} ל-${iso('20')} או יותר כדי לצפות במשרעת מגיעה לרוויה ב-${iso('Q F₀/k')}.`,
      'train-of-kicks': `עברו לרכבת בעיטות כדי לראות כל תגובת מתקף סיבתית נולדת מתחת לחץ הכתום שלה ומסתכמת ל-${iso('x(t)')}.`,
    } satisfies Record<ConvolutionExplorerTaskId, string>,
    label: `איור חי: שני גרפים זה מעל זה המשווים בין הכוח המופעל ${iso('F(t)')} למעלה לבין העתק המתנד ${iso('x(t) = (G * F)(t)')} למטה עבור מדרגה, רמפה, מטח בתהודה ורכבת בעיטות.`,
    driveName: {
      step: 'מדרגה',
      ramp: 'רמפה',
      burst: 'מטח בתהודה',
      kicks: 'רכבת בעיטות',
    } satisfies Record<DriveKind, string>,
    qSlider: `מקדם טיב ${iso('Q')}`,
    cyclesSlider: `מחזורי מטח ${iso('N_cyc')}`,
    qReadout: iso('Q'),
    overshootReadout: 'חריגת מדרגה',
    tauReadout: `זמן דעיכה ${iso('τ = 2/γ')}`,
    xAxisTime: `זמן ${iso('t (s)')}`,
    yAxisForce: iso('F(t) (N)'),
    yAxisKick: iso('J (N·s)'),
    yAxisX: iso('x(t) (m)'),
    topTitle: {
      step: `כוח מופעל ${iso('F(t)')} — מדרגה`,
      ramp: `כוח מופעל ${iso('F(t)')} — רמפה`,
      burst: `כוח מופעל ${iso('F(t)')} — מטח בתהודה`,
      kicks: `מתקפים מופעלים ${iso('Jᵢ δ(t − tᵢ)')}`,
    } satisfies Record<DriveKind, string>,
    botTitle: {
      step: `תגובת מדרגה ${iso('x(t)')}`,
      ramp: `תגובת קונבולוציה ${iso('x(t) = (G * F)(t)')}`,
      burst: `בנייה ודעיכה בתהודה ${iso('x(t)')}`,
      kicks: `סכום תגובות מתקף ${iso('x(t) = Σ Jᵢ G(t − tᵢ)')}`,
    } satisfies Record<DriveKind, string>,
    eqLegend: `שיווי משקל ${iso('F₀/k')}`,
    quasistaticLegend: iso('F(t)/k'),
    satLegend: iso('±Q F₀/k'),
    totalLegend: `סה״כ ${iso('x(t)')}`,
    indivLegend: `תגובות בודדות ${iso('Jᵢ G(t−tᵢ)')}`,
    describe: (drive: DriveKind, qVal: number, overshootPct: number, tauSec: number, nCyc: number) => {
      const name =
        drive === 'step' ? 'מדרגה' : drive === 'ramp' ? 'רמפה' : drive === 'burst' ? 'מטח בתהודה' : 'רכבת בעיטות';
      return `אילוץ ${name} עבור ${iso(`Q = ${qVal.toFixed(1)}`)}${drive === 'burst' ? ` (${iso(`${nCyc}`)} מחזורים)` : ''}: חריגת מדרגה ${iso(`${overshootPct.toFixed(1)}%`)}, זמן דעיכה ${iso(`τ = ${tauSec.toFixed(2)} s`)}.`;
    },
  },
} satisfies Record<Lang, unknown>;

function drawSeries(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  xs: readonly number[],
  ys: readonly number[],
  opts: { color: string; width?: number; dash?: number[] },
) {
  if (xs.length < 2) return;
  const { box } = plot;
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y - 2, box.w, box.h + 4);
  ctx.clip();
  ctx.strokeStyle = opts.color;
  ctx.lineWidth = opts.width ?? 2.2;
  ctx.lineJoin = 'round';
  ctx.setLineDash(opts.dash ?? []);
  ctx.beginPath();
  ctx.moveTo(plot.px(xs[0]), plot.py(ys[0]));
  for (let i = 1; i < xs.length; i++) {
    ctx.lineTo(plot.px(xs[i]), plot.py(ys[i]));
  }
  ctx.stroke();
  ctx.restore();
}

export default function ConvolutionExplorer(props: ConvolutionExplorerProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    drive: cleanDrive(props.drive, 'step'),
    Q: cleanQ(props.Q, 10),
    burstCycles: cleanBurstCycles(props.burstCycles, 3),
  };

  const [drive, setDrive] = useState<DriveKind>(base.drive);
  const [Q, setQ] = useState(base.Q);
  const [burstCycles, setBurstCycles] = useState(base.burstCycles);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is ConvolutionExplorerTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextDrive = st.drive ?? preset?.drive;
        const nextQ = st.Q ?? st.q ?? preset?.Q;
        const nextCycles = st.burstCycles ?? st.nCyc ?? preset?.burstCycles;
        if (typeof nextDrive === 'string') setDrive(cleanDrive(nextDrive, base.drive));
        if (typeof nextQ === 'number') setQ(cleanQ(nextQ, base.Q));
        if (typeof nextCycles === 'number') setBurstCycles(cleanBurstCycles(nextCycles, base.burstCycles));
      }),
    [props.id],
  );

  const b = SQRT_MK / Q;
  const gamma = b / M;
  const tauDecay = 2 / gamma;
  const overshootFrac = stepOvershootFraction(M, K, b);
  const overshootPct = overshootFrac * 100;

  // Precompute convolved series for ramp and burst modes
  const convData = useMemo(() => {
    if (drive === 'ramp') {
      const tMax = 10 * T0;
      const tRamp = 1.5 * T0;
      const n = 640;
      const dt = tMax / (n - 1);
      const times = new Array<number>(n);
      const force = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        const t = i * dt;
        times[i] = t;
        force[i] = t < tRamp ? F0 * (t / tRamp) : F0;
      }
      const x = convolutionResponse(force, dt, M, K, b);
      return { times, force, x, tMin: -0.75 * T0, tMax, tMark: tRamp };
    }
    if (drive === 'burst') {
      const tBurst = burstCycles * T0;
      const tailCycles = Math.max(5, Math.min(8, Math.ceil((2 * tauDecay) / T0)));
      const totalCycles = burstCycles + tailCycles;
      const tMax = totalCycles * T0;
      const samplesPerCycle = 48;
      const n = totalCycles * samplesPerCycle + 1;
      const dt = T0 / samplesPerCycle;
      const nBurst = burstCycles * samplesPerCycle;
      const times = new Array<number>(n);
      const forcePlot = new Array<number>(n);
      const forceTrap = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        const t = i * dt;
        times[i] = t;
        if (i < nBurst) {
          const fv = F0 * Math.cos(OMEGA0 * t);
          forcePlot[i] = fv;
          forceTrap[i] = fv;
        } else if (i === nBurst) {
          const fv = F0 * Math.cos(OMEGA0 * t);
          forcePlot[i] = fv;
          forceTrap[i] = 0.5 * fv; // trapezoidal endpoint weight at switch-off edge
        } else {
          forcePlot[i] = 0;
          forceTrap[i] = 0;
        }
      }
      const x = convolutionResponse(forceTrap, dt, M, K, b);
      let maxAbsX = 0;
      for (let i = 0; i < n; i++) {
        const ax = Math.abs(x[i]);
        if (ax > maxAbsX) maxAbsX = ax;
      }
      return { times, force: forcePlot, x, tMin: 0, tMax, tMark: tBurst, maxAbsX };
    }
    return null;
  }, [drive, b, burstCycles, tauDecay]);

  useEffect(() => {
    setLive(L.describe(drive, Q, overshootPct, tauDecay, burstCycles));
    const t = props.tasks;
    if (t?.includes('step-critical') && drive === 'step' && Q <= 0.55) markTask(`${props.id}:step-critical`);
    if (t?.includes('burst-saturation') && drive === 'burst' && burstCycles >= 20) {
      markTask(`${props.id}:burst-saturation`);
    }
    if (t?.includes('train-of-kicks') && drive === 'kicks') markTask(`${props.id}:train-of-kicks`);
  }, [drive, Q, overshootPct, tauDecay, burstCycles]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    // 32% top pane (force F(t)) / 68% bottom pane (displacement x(t))
    const topH = vw.h * 0.32;
    const topBox = insetBox({ x: 0, y: 4, w: vw.w, h: topH - 4 }, { l: 54, r: 16, t: 20, b: 14 });
    const botBox = insetBox({ x: 0, y: topH + 2, w: vw.w, h: vw.h - topH - 2 }, { l: 54, r: 16, t: 22, b: 42 });

    const drawTitle = (box: { x: number; y: number; w: number }, text: string) => {
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(text, box.x + box.w / 2, box.y - 17);
      ctx.restore();
    };

    if (drive === 'step') {
      const tMin = -0.75 * T0;
      const tMax = 10 * T0;
      const xTicks = [0, 3, 6, 9, 12, 15];

      // Top pane: unit step force F(t)
      const fPlot = makePlot(
        topBox,
        { min: tMin, max: tMax, ticks: xTicks, format: () => '' },
        { min: -0.2, max: 1.35, ticks: [0, 1], label: L.yAxisForce },
      );
      drawAxes(ctx, fPlot, p, { dir });
      drawTitle(topBox, L.topTitle.step);

      // Zero baseline & step curve
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.38);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topBox.x, fPlot.py(0));
      ctx.lineTo(topBox.x + topBox.w, fPlot.py(0));
      ctx.stroke();

      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(fPlot.px(tMin), fPlot.py(0));
      ctx.lineTo(fPlot.px(0), fPlot.py(0));
      ctx.lineTo(fPlot.px(0), fPlot.py(F0));
      ctx.lineTo(fPlot.px(tMax), fPlot.py(F0));
      ctx.stroke();
      ctx.restore();

      // Bottom pane: step response x(t)
      const xPlot = makePlot(
        botBox,
        { min: tMin, max: tMax, ticks: xTicks, label: L.xAxisTime },
        { min: -0.02, max: 0.27, ticks: narrow ? [0, 0.1, 0.2] : [0, 0.05, 0.1, 0.15, 0.2, 0.25], label: L.yAxisX },
      );
      drawAxes(ctx, xPlot, p, { dir });
      drawTitle(botBox, L.botTitle.step);

      // Zero line & dashed equilibrium line F0 / k = 0.125 m
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.35);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(botBox.x, xPlot.py(0));
      ctx.lineTo(botBox.x + botBox.w, xPlot.py(0));
      ctx.stroke();

      const yEq = xPlot.py(X_EQ);
      ctx.strokeStyle = withAlpha(p.ink2, 0.72);
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(botBox.x, yEq);
      ctx.lineTo(botBox.x + botBox.w, yEq);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText('F₀/k = 0.125 m', botBox.x + botBox.w - 6, yEq - 3);
      ctx.restore();

      // Step response curve
      drawCurve(ctx, xPlot, (t) => stepResponse(t, M, K, b, F0), {
        color: p.cold,
        width: 2.5,
        samples: 440,
      });

      // Peak overshoot dot when underdamped
      const disc = OMEGA0 * OMEGA0 - (gamma * gamma) / 4;
      if (disc > 1e-9 && overshootFrac > 1e-4) {
        const omegaD = Math.sqrt(disc);
        const tPeak = Math.PI / omegaD;
        const xPeak = X_EQ * (1 + overshootFrac);
        drawMarker(ctx, xPlot, tPeak, xPeak, p.hot, { guides: false, radius: 4.8 });
        ctx.save();
        ctx.font = `600 10.5px ${p.fontUi}`;
        ctx.fillStyle = p.hot;
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`+${overshootPct.toFixed(1)}%`, xPlot.px(tPeak) + 7, xPlot.py(xPeak));
        ctx.restore();
      }
      return;
    }

    if (drive === 'ramp' && convData) {
      const { times, force, x, tMin, tMax } = convData;
      const xTicks = [0, 3, 6, 9, 12, 15];

      // Top pane: ramp force
      const fPlot = makePlot(
        topBox,
        { min: tMin, max: tMax, ticks: xTicks, format: () => '' },
        { min: -0.2, max: 1.35, ticks: [0, 1], label: L.yAxisForce },
      );
      drawAxes(ctx, fPlot, p, { dir });
      drawTitle(topBox, L.topTitle.ramp);

      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.38);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topBox.x, fPlot.py(0));
      ctx.lineTo(topBox.x + topBox.w, fPlot.py(0));
      ctx.stroke();
      ctx.restore();

      drawSeries(ctx, fPlot, [tMin, 0, ...times], [0, 0, ...force], { color: p.hot, width: 2.4 });

      // Bottom pane: convolved displacement x(t)
      const xPlot = makePlot(
        botBox,
        { min: tMin, max: tMax, ticks: xTicks, label: L.xAxisTime },
        { min: -0.02, max: 0.27, ticks: narrow ? [0, 0.1, 0.2] : [0, 0.05, 0.1, 0.15, 0.2, 0.25], label: L.yAxisX },
      );
      drawAxes(ctx, xPlot, p, { dir });
      drawTitle(botBox, L.botTitle.ramp);

      // Dashed equilibrium line F0/k
      const yEq = xPlot.py(X_EQ);
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.55);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(botBox.x, yEq);
      ctx.lineTo(botBox.x + botBox.w, yEq);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Faint quasistatic F(t)/k tracking curve
      const quasi = force.map((fv) => fv / K);
      drawSeries(ctx, xPlot, [tMin, 0, ...times], [0, 0, ...quasi], {
        color: withAlpha(p.hot, 0.55),
        width: 1.4,
        dash: [4, 3],
      });

      // Bold blue x(t)
      drawSeries(ctx, xPlot, [tMin, 0, ...times], [0, 0, ...x], {
        color: p.cold,
        width: 2.5,
      });

      // Legend
      ctx.save();
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      const lx = botBox.x + botBox.w - 6;
      const ly = botBox.y + 6;
      ctx.fillStyle = p.cold;
      ctx.fillText(`— ${L.totalLegend}`, lx, ly);
      ctx.fillStyle = p.hot;
      ctx.fillText(`--- ${L.quasistaticLegend}`, lx, ly + 15);
      ctx.restore();
      return;
    }

    if (drive === 'burst' && convData) {
      const { times, force, x, tMin, tMax, tMark } = convData;
      const xTicks = niceTicks(tMin, tMax, 6);

      // Top pane: resonant cosine burst F(t) = cos(omega0 t) for 0 <= t <= N_cyc T0
      const fPlot = makePlot(
        topBox,
        { min: tMin, max: tMax, ticks: xTicks, format: () => '' },
        { min: -1.3, max: 1.3, ticks: [-1, 0, 1], label: L.yAxisForce },
      );
      drawAxes(ctx, fPlot, p, { dir });
      drawTitle(topBox, L.topTitle.burst);

      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.38);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topBox.x, fPlot.py(0));
      ctx.lineTo(topBox.x + topBox.w, fPlot.py(0));
      ctx.stroke();

      // Switch-off dashed vertical marker
      const xOffTop = fPlot.px(tMark);
      ctx.strokeStyle = withAlpha(p.ink2, 0.45);
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(xOffTop, topBox.y);
      ctx.lineTo(xOffTop, topBox.y + topBox.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      drawSeries(ctx, fPlot, times, force, { color: p.hot, width: 1.8 });

      // Bottom pane: resonant buildup, saturation at ±Q F0/k, and free ringdown
      const qAmp = Q * X_EQ;
      const yLim = Math.max((convData.maxAbsX ?? 0) * 1.15, qAmp * 1.16, 0.22);
      const xPlot = makePlot(
        botBox,
        { min: tMin, max: tMax, ticks: xTicks, label: L.xAxisTime },
        { min: -yLim, max: yLim, label: L.yAxisX },
      );
      drawAxes(ctx, xPlot, p, { dir });
      drawTitle(botBox, L.botTitle.burst);

      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.35);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(botBox.x, xPlot.py(0));
      ctx.lineTo(botBox.x + botBox.w, xPlot.py(0));
      ctx.stroke();

      // Switch-off vertical line
      const xOffBot = xPlot.px(tMark);
      ctx.strokeStyle = withAlpha(p.ink2, 0.45);
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(xOffBot, botBox.y);
      ctx.lineTo(xOffBot, botBox.y + botBox.h);
      ctx.stroke();

      // Saturation asymptotes ±Q F0/k
      const ySatPos = xPlot.py(qAmp);
      const ySatNeg = xPlot.py(-qAmp);
      ctx.strokeStyle = withAlpha(p.hot, 0.72);
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(botBox.x, ySatPos);
      ctx.lineTo(botBox.x + botBox.w, ySatPos);
      ctx.moveTo(botBox.x, ySatNeg);
      ctx.lineTo(botBox.x + botBox.w, ySatNeg);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.fillStyle = p.hot;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`+Q F₀/k = ${qAmp.toFixed(2)} m`, botBox.x + botBox.w - 6, ySatPos - 2);
      ctx.restore();

      drawSeries(ctx, xPlot, times, x, { color: p.cold, width: 2.2 });
      return;
    }

    // --- Train of 5 mixed-sign kicks ---
    const tMin = 0;
    const tMax = 9 * T0;
    const xTicks = [0, 2, 4, 6, 8, 10, 12, 14];

    // Top pane: 5 mixed-sign orange impulse arrows
    const fPlot = makePlot(
      topBox,
      { min: tMin, max: tMax, ticks: xTicks, format: () => '' },
      { min: -1.25, max: 1.25, ticks: [-1, 0, 1], label: L.yAxisKick },
    );
    drawAxes(ctx, fPlot, p, { dir });
    drawTitle(topBox, L.topTitle.kicks);

    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.42);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topBox.x, fPlot.py(0));
    ctx.lineTo(topBox.x + topBox.w, fPlot.py(0));
    ctx.stroke();
    ctx.restore();

    for (const kick of KICKS) {
      const tk = kick.tCycles * T0;
      const sx = fPlot.px(tk);
      arrow(ctx, sx, fPlot.py(0), sx, fPlot.py(kick.strength), {
        color: p.hot,
        width: 2.3,
        head: 8,
      });
    }

    // Compute total & individual ringdowns to set crisp y bounds
    const nPts = 480;
    const ts = new Array<number>(nPts);
    const total = new Array<number>(nPts).fill(0);
    const contribs: number[][] = KICKS.map(() => new Array<number>(nPts).fill(0));
    let maxAbs = 0.25;
    for (let i = 0; i < nPts; i++) {
      const t = tMin + ((tMax - tMin) * i) / (nPts - 1);
      ts[i] = t;
      let sum = 0;
      for (let kIdx = 0; kIdx < KICKS.length; kIdx++) {
        const kick = KICKS[kIdx];
        const tk = kick.tCycles * T0;
        const c = kick.strength * impulseResponse(t - tk, M, K, b);
        contribs[kIdx][i] = c;
        sum += c;
      }
      total[i] = sum;
      if (Math.abs(sum) > maxAbs) maxAbs = Math.abs(sum);
    }
    const yLim = Math.max(0.55, Math.ceil(maxAbs * 1.22 * 10) / 10);

    const xPlot = makePlot(
      botBox,
      { min: tMin, max: tMax, ticks: xTicks, label: L.xAxisTime },
      { min: -yLim, max: yLim, label: L.yAxisX },
    );
    drawAxes(ctx, xPlot, p, { dir });
    drawTitle(botBox, L.botTitle.kicks);

    // Zero baseline & subtle vertical dotted markers aligned with each kick
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(botBox.x, xPlot.py(0));
    ctx.lineTo(botBox.x + botBox.w, xPlot.py(0));
    ctx.stroke();

    ctx.strokeStyle = withAlpha(p.hot, 0.28);
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    for (const kick of KICKS) {
      const sx = xPlot.px(kick.tCycles * T0);
      ctx.beginPath();
      ctx.moveTo(sx, botBox.y);
      ctx.lineTo(sx, botBox.y + botBox.h);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Faint grey individual causal ringdowns (starting strictly at (t_i, 0))
    for (let kIdx = 0; kIdx < KICKS.length; kIdx++) {
      const tk = KICKS[kIdx].tCycles * T0;
      const subX: number[] = [tk];
      const subY: number[] = [0];
      for (let i = 0; i < nPts; i++) {
        if (ts[i] > tk) {
          subX.push(ts[i]);
          subY.push(contribs[kIdx][i]);
        }
      }
      drawSeries(ctx, xPlot, subX, subY, {
        color: withAlpha(p.ink2, 0.45),
        width: 1.25,
      });
    }

    // Bold blue total displacement
    drawSeries(ctx, xPlot, ts, total, { color: p.cold, width: 2.5 });

    // Legend
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const lx = botBox.x + botBox.w - 6;
    const ly = botBox.y + 6;
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.totalLegend}`, lx, ly);
    ctx.fillStyle = p.ink2;
    ctx.fillText(`— ${L.indivLegend}`, lx, ly + 15);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [drive, Q, burstCycles, convData, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(drive, Q, overshootPct, tauDecay, burstCycles)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.9 : 1.52}
      live={live}
      tasks={tasks}
      onReset={() => {
        setDrive(base.drive);
        setQ(base.Q);
        setBurstCycles(base.burstCycles);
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
            {L.qReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{Q < 1 ? Q.toFixed(2) : Q.toFixed(1)}</b>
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
            {L.overshootReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{overshootPct.toFixed(1)}%</b>
            </bdi>
          </span>
          <span>
            {L.tauReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{tauDecay.toFixed(2)}</b> s
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {DRIVES.map((d) => (
              <Toggle
                key={d}
                label={L.driveName[d]}
                on={drive === d}
                onChange={() => setDrive(d)}
              />
            ))}
          </div>
          <Slider
            label={L.qSlider}
            min={0.5}
            max={20}
            step={0.5}
            value={Q}
            format={(v) => (v < 1 ? v.toFixed(2) : v.toFixed(1))}
            onChange={(v) => setQ(cleanQ(v, base.Q))}
          />
          {drive === 'burst' && (
            <Slider
              label={L.cyclesSlider}
              min={2}
              max={30}
              step={1}
              value={burstCycles}
              format={(v) => String(Math.round(v))}
              onChange={(v) => setBurstCycles(cleanBurstCycles(v, base.burstCycles))}
            />
          )}
        </>
      }
    />
  );
}
