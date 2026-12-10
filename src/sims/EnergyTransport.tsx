/**
 * Energy transport in a travelling wave versus a standing wave (lesson 10.1, figure fig-10-1b).
 *
 * Fixed string parameters: T = 4.0 N, mu = 0.01 kg/m => v = sqrt(T/mu) = 20.0 m/s, Z = sqrt(T*mu) = 0.20 kg/s.
 * Layout:
 *   - Top half (two stacked string sub-lanes on x in [0, 1.0] m):
 *       1. Travelling wave y_trav(x, t) = A sin(kx - omega t) with vertical dashed measurement gate x_g
 *          and animated blue energy-flux arrow always pointing right (P >= 0).
 *       2. Standing wave y_stand(x, t) = A sin(kx) cos(omega t) (same envelope amplitude A and frequency f)
 *          with vertical dashed measurement gate at an eighth wavelength past a node (sin(2 k x_g) = +1)
 *          and animated bidirectional orange sloshing flux arrow.
 *   - Bottom half: live phase-locked instantaneous power P(x_g, t) over two wave periods [0, 2T]:
 *       - Blue curve: P_trav(t) = Z omega^2 A^2 cos^2(k x_g - omega t) >= 0, dashed mean <P>_trav = (1/2) Z omega^2 A^2.
 *       - Orange curve: P_stand(t) = (1/4) Z omega^2 A^2 sin(2 k x_g) sin(2 omega t), swinging symmetrically
 *         between +P_stand,max and -P_stand,max (ratio 0.25, mean 0.00 mW), with shaded lobes showing cancellation.
 * Steps may set { A, f, playing } or use named step presets.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { energyFlux, impedance, sinusoidalMeanPower, waveSpeed } from '~/physics/waves';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type EnergyTransportTaskId =
  | 'standing-vs-travelling'
  | 'double-amplitude-power'
  | 'double-frequency-power';

export interface EnergyTransportProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  A?: number;
  f?: number;
  tasks?: EnergyTransportTaskId[];
}

const TENSION = 4.0; // N
const MU = 0.01; // kg/m
const V_WAVE = waveSpeed(TENSION, MU); // 20.0 m/s
const Z_STR = impedance(TENSION, MU); // 0.20 kg/s

const L_VIEW = 1.0; // m
const X_GATE_TRAV = 0.5; // m
const MM = 1e3; // m -> mm
const MW = 1e3; // W -> mW
const MS = 1e3; // s -> ms

const PERIODS_SHOWN = 2.0;
const INIT_PERIOD_FRAC = 1.125; // start at 1.125 T so both flux arrows and >1 full period are visible immediately
const TIME_SCALE = 0.011; // wall s -> physical s (40 Hz -> ~4.5 s per 2T sweep; 80 Hz -> 2x faster)

const GRID_X = 240;
const X_ARR = new Float64Array(GRID_X + 1);
for (let i = 0; i <= GRID_X; i++) X_ARR[i] = (i / GRID_X) * L_VIEW;

const TRACE_N = 280;

const STEP_PRESETS: Record<string, { A: number; f: number }> = {
  'standing-vs-travelling': { A: 2, f: 40 },
  'double-amplitude-power': { A: 4, f: 40 },
  'double-frequency-power': { A: 2, f: 80 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanA = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 1, 6) : d;

const cleanF = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / 5) * 5, 20, 80) : d;

/** Clean y-axis range & ticks for power P(t) [mW] covering [-P_stand,max, +P_trav,max]. */
function powerAxisScale(pTravMaxMw: number, pStandMaxMw: number): { yMin: number; yMax: number; ticks: number[] } {
  const rawPos = Math.max(2, pTravMaxMw * 1.12);
  const rawStep = rawPos / 3;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const f = rawStep / mag;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
  const yMax = Math.ceil(rawPos / step - 1e-9) * step;
  const yMin = -Math.max(1, Math.ceil((pStandMaxMw * 1.25) / step - 1e-9)) * step;
  const ticks: number[] = [];
  for (let v = yMin; v <= yMax + step * 1e-6; v += step) {
    ticks.push(Number(v.toPrecision(10)));
  }
  return { yMin, yMax, ticks };
}

function formatMsTick(v: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  return Number(v.toFixed(1)).toString();
}

function formatMwTick(v: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  return Math.abs(v) >= 10 ? v.toFixed(0) : Number(v.toFixed(1)).toString();
}

const TEXT = {
  en: {
    task: {
      'standing-vs-travelling':
        'Compare the two gates at A = 2.0 mm, f = 40 Hz: the travelling wave delivers 25.27 mW forward while the standing wave sloshes symmetrically with 0.00 mW net power.',
      'double-amplitude-power':
        'Double amplitude A from 2.0 mm to 4.0 mm: mean travelling power quadruples from 25.27 mW to 101.06 mW (P ∝ A²).',
      'double-frequency-power':
        'Reset A to 2.0 mm and double frequency f from 40 Hz to 80 Hz: wavelength halves and mean travelling power again quadruples to 101.06 mW (P ∝ f²).',
    } satisfies Record<EnergyTransportTaskId, string>,
    label:
      'Live figure: travelling wave and standing wave of equal amplitude and frequency, with measurement gates and a live plot of instantaneous energy flux P(x_g, t) over two wave periods.',
    ampSlider: 'amplitude A (mm)',
    freqSlider: 'frequency f (Hz)',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    travMeanReadout: '⟨P⟩_trav',
    standMeanReadout: '⟨P⟩_stand',
    ratioReadout: 'P_stand,max / P_trav,max',
    travLaneTitle: (A: number, f: number) =>
      `travelling wave: A = ${A.toFixed(1)} mm, f = ${f} Hz (gate x_g)`,
    standLaneTitle: 'standing wave: same A, f (gate at λ/8 past node)',
    botTitle: (Z: number) => `instantaneous power P(x_g, t) over 2T (Z = ${Z.toFixed(2)} kg/s)`,
    xAxisTime: 'time t (ms) [0 → 2T]',
    yAxisPower: 'P (mW)',
    yAxisDisp: 'y (mm)',
    gateTag: 'x_g',
    meanTag: (mw: string) => `⟨P⟩ = ${mw} mW`,
    travLegend: 'P_trav(t) ≥ 0',
    standLegend: 'P_stand(t) (net 0)',
    describe: (A: number, f: number, meanTravMw: number) =>
      `Amplitude A = ${A.toFixed(1)} mm, frequency f = ${f} Hz: mean travelling power ${meanTravMw.toFixed(2)} mW, mean standing power 0.00 mW, peak flux ratio 0.25.`,
  },
  he: {
    task: {
      'standing-vs-travelling': `השוו בין שני השערים ב־${iso('A = 2.0 mm')}, ${iso('f = 40 Hz')}: הגל המתקדם מזרים ${iso('25.27 mW')} קדימה, ואילו הגל העומד מטלטל אנרגיה הלוך ושוב עם הספק ממוצע ${iso('0.00 mW')}.`,
      'double-amplitude-power': `הכפילו את המשרעת ${iso('A')} מ־${iso('2.0 mm')} ל־${iso('4.0 mm')}: ההספק הממוצע של הגל המתקדם גדל פי ארבעה מ־${iso('25.27 mW')} ל־${iso('101.06 mW')} (${iso('P ∝ A²')}).`,
      'double-frequency-power': `החזירו ${iso('A = 2.0 mm')} והכפילו את התדירות ${iso('f')} מ־${iso('40 Hz')} ל־${iso('80 Hz')}: אורך הגל מתקצר בחצי וההספק הממוצע שוב גדל פי ארבעה ל־${iso('101.06 mW')} (${iso('P ∝ f²')}).`,
    } satisfies Record<EnergyTransportTaskId, string>,
    label:
      'איור חי: גל מתקדם וגל עומד בעלי משרעת ותדירות זהות, עם שערי מדידה וגרף חי של שטף האנרגיה הרגעי לאורך שני מחזורים.',
    ampSlider: `משרעת ${iso('A (mm)')}`,
    freqSlider: `תדירות ${iso('f (Hz)')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    travMeanReadout: `הספק ממוצע (מתקדם) ${iso('⟨P⟩_trav')}`,
    standMeanReadout: `הספק ממוצע (עומד) ${iso('⟨P⟩_stand')}`,
    ratioReadout: `יחס שיאי שטף אנרגיה ${iso('P_stand,max / P_trav,max')}`,
    travLaneTitle: (A: number, f: number) =>
      `גל מתקדם: משרעת ${iso(`${A.toFixed(1)} mm`)}, תדירות ${iso(`${f} Hz`)} (שער ${iso('x_g')})`,
    standLaneTitle: `גל עומד: אותה משרעת ותדירות (שער במרחק ${iso('λ/8')} מנקודת צומת)`,
    botTitle: (Z: number) => `שטף אנרגיה רגעי ${iso('P(x_g, t)')} לאורך ${iso('2T')} (עכבה ${iso(`${Z.toFixed(2)} kg/s`)})`,
    xAxisTime: `זמן ${iso('t (ms)')} [${iso('0 → 2T')}]`,
    yAxisPower: `הספק ${iso('P (mW)')}`,
    yAxisDisp: iso('y (mm)'),
    gateTag: iso('x_g'),
    meanTag: (mw: string) => iso(`⟨P⟩ = ${mw} mW`),
    travLegend: iso('P_trav(t) ≥ 0'),
    standLegend: `גל עומד (${iso('⟨P⟩ = 0')})`,
    describe: (A: number, f: number, meanTravMw: number) =>
      `משרעת ${iso(`A = ${A.toFixed(1)} mm`)}, תדירות ${iso(`f = ${f} Hz`)}: הספק ממוצע בגל מתקדם ${iso(`${meanTravMw.toFixed(2)} mW`)}, הספק ממוצע בגל עומד ${iso('0.00 mW')}, יחס שיאי שטף אנרגיה ${iso('0.25')}.`,
  },
} satisfies Record<Lang, unknown>;

export default function EnergyTransport(props: EnergyTransportProps) {
  const figId = props.figureId ?? props.id ?? 'fig-10-1b';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    A: cleanA(props.A, 2),
    f: cleanF(props.f, 40),
  };

  const [A, setA] = useState<number>(base.A);
  const [f, setF] = useState<number>(base.f);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is EnergyTransportTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const rawA = st.A ?? st.amplitude;
        const rawF = st.f ?? st.frequency;
        const nextA = typeof rawA === 'number' ? cleanA(rawA, base.A) : preset?.A;
        const nextF = typeof rawF === 'number' ? cleanF(rawF, base.f) : preset?.f;
        if (nextA !== undefined) setA(nextA);
        if (nextF !== undefined) setF(nextF);
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  const model = useMemo(() => {
    const aM = A / MM;
    const omega = 2 * Math.PI * f;
    const k = omega / V_WAVE;
    const lambda = V_WAVE / f;
    const period = 1 / f;
    const windowT = PERIODS_SHOWN * period;

    // Standing gate placed at (m/2 + 1/8) * lambda closest to 0.50 m so sin(2 k x_g) = +1 identically
    const mHalf = Math.max(0, Math.round((0.5 / lambda - 0.125) * 2));
    const xGateStand = (0.5 * mHalf + 0.125) * lambda;

    // Exact cycle-averaged power & peak fluxes using ~/physics/waves helpers
    const meanTravW = sinusoidalMeanPower(aM, omega, TENSION, MU);
    const meanTravMw = meanTravW * MW;
    const meanStandMw = 0;

    // Peak travelling flux (at cos(k x_g - omega t) = 1) and peak standing flux (at omega t = pi/4)
    const pTravMaxW = energyFlux(k * aM, -omega * aM, TENSION);
    const pStandMaxW = energyFlux(
      k * aM * Math.cos(k * xGateStand) * Math.SQRT1_2,
      -omega * aM * Math.sin(k * xGateStand) * Math.SQRT1_2,
      TENSION,
    );
    const peakRatio = pTravMaxW > 0 ? Math.abs(pStandMaxW) / pTravMaxW : 0.25;

    // Precompute exact 0..2T flux traces at both gates via energyFlux
    const tMs = new Float64Array(TRACE_N + 1);
    const pTravMw = new Float64Array(TRACE_N + 1);
    const pStandMw = new Float64Array(TRACE_N + 1);
    const sinKg = Math.sin(k * xGateStand);
    const cosKg = Math.cos(k * xGateStand);

    for (let i = 0; i <= TRACE_N; i++) {
      const tau = (i / TRACE_N) * windowT;
      tMs[i] = tau * MS;

      const cTrav = Math.cos(k * X_GATE_TRAV - omega * tau);
      const yxTrav = k * aM * cTrav;
      const ytTrav = -omega * aM * cTrav;
      pTravMw[i] = energyFlux(yxTrav, ytTrav, TENSION) * MW;

      const cosWt = Math.cos(omega * tau);
      const sinWt = Math.sin(omega * tau);
      const yxStand = k * aM * cosKg * cosWt;
      const ytStand = -omega * aM * sinKg * sinWt;
      pStandMw[i] = energyFlux(yxStand, ytStand, TENSION) * MW;
    }

    return {
      aM,
      omega,
      k,
      lambda,
      period,
      windowT,
      xGateStand,
      sinKg,
      cosKg,
      meanTravMw,
      meanStandMw,
      pTravMaxMw: pTravMaxW * MW,
      pStandMaxMw: Math.abs(pStandMaxW) * MW,
      peakRatio,
      tMs,
      pTravMw,
      pStandMw,
    };
  }, [A, f]);

  useEffect(() => {
    setLive(L.describe(A, f, model.meanTravMw));
    const t = props.tasks;
    if (t?.includes('standing-vs-travelling') && Math.abs(A - 2) < 0.1 && f === 40) {
      markTask(`${figId}:standing-vs-travelling`);
    }
    if (t?.includes('double-amplitude-power') && A >= 4) {
      markTask(`${figId}:double-amplitude-power`);
    }
    if (t?.includes('double-frequency-power') && f >= 80) {
      markTask(`${figId}:double-frequency-power`);
    }
  }, [A, f, model.meanTravMw, figId]);

  const handleReset = () => {
    setA(base.A);
    setF(base.f);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsedWall = Math.max(0, t - tAnchorRef.current);
    const simT = (elapsedWall * TIME_SCALE + INIT_PERIOD_FRAC * model.period) % model.windowT;
    const simTms = simT * MS;

    const leftPad = narrow ? 50 : 58;
    const lane1H = vw.h * 0.255;
    const lane2H = vw.h * 0.255;
    const botY = lane1H + lane2H;

    const travBox = insetBox({ x: 0, y: 6, w: vw.w, h: lane1H - 6 }, { l: leftPad, r: 16, t: 26, b: 10 });
    const standBox = insetBox({ x: 0, y: lane1H, w: vw.w, h: lane2H }, { l: leftPad, r: 16, t: 22, b: 12 });
    const botBox = insetBox({ x: 0, y: botY + 2, w: vw.w, h: vw.h - botY - 2 }, { l: leftPad, r: 16, t: 24, b: 40 });

    const yLimMm = 6.8;
    const travPlot = makePlot(
      travBox,
      { min: 0, max: L_VIEW, ticks: [0, 0.5, 1.0], format: () => '' },
      { min: -yLimMm, max: yLimMm, ticks: [-5, 0, 5], format: (v) => v.toFixed(0), label: '' },
    );
    const standPlot = makePlot(
      standBox,
      { min: 0, max: L_VIEW, ticks: [0, 0.5, 1.0], format: () => '' },
      { min: -yLimMm, max: yLimMm, ticks: [-5, 0, 5], format: (v) => v.toFixed(0), label: '' },
    );

    drawAxes(ctx, travPlot, p, { dir, grid: false });
    drawAxes(ctx, standPlot, p, { dir, grid: false });

    // Shared compact y-label for the two string lanes
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const bx of [travBox, standBox]) {
      ctx.save();
      ctx.translate(bx.x - (narrow ? 42 : 46), bx.y + bx.h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(L.yAxisDisp, 0, 0);
      ctx.restore();
    }

    // Lane titles (keep top title clear of top-right SimShell tools)
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(L.travLaneTitle(A, f), 14, 10, Math.max(80, vw.w - 104));
    ctx.fillStyle = p.heat;
    ctx.fillText(L.standLaneTitle, standBox.x + 2, standBox.y - 18, Math.max(80, standBox.w - 4));
    ctx.restore();

    const { aM, k, omega, xGateStand, sinKg, cosKg, pTravMaxMw } = model;
    const wt = omega * simT;

    // Instantaneous gate values via energyFlux
    const cTravNow = Math.cos(k * X_GATE_TRAV - wt);
    const pTravNowMw = energyFlux(k * aM * cTravNow, -omega * aM * cTravNow, TENSION) * MW;
    const yTravGateMm = aM * Math.sin(k * X_GATE_TRAV - wt) * MM;

    const cosWtNow = Math.cos(wt);
    const sinWtNow = Math.sin(wt);
    const pStandNowMw =
      energyFlux(k * aM * cosKg * cosWtNow, -omega * aM * sinKg * sinWtNow, TENSION) * MW;
    const yStandGateMm = aM * sinKg * cosWtNow * MM;

    // --- Top lane 1: Travelling wave ---
    const travY0 = travPlot.py(0);
    const xGateTravPx = travPlot.px(X_GATE_TRAV);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.34);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(travBox.x, travY0);
    ctx.lineTo(travBox.x + travBox.w, travY0);
    ctx.stroke();

    // Vertical dashed measurement gate
    ctx.strokeStyle = withAlpha(p.ink2, 0.58);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xGateTravPx, travBox.y);
    ctx.lineTo(xGateTravPx, travBox.y + travBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Travelling string curve
    ctx.save();
    ctx.beginPath();
    ctx.rect(travBox.x, travBox.y - 2, travBox.w, travBox.h + 4);
    ctx.clip();
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_X; i++) {
      const x = X_ARR[i];
      const yMm = aM * Math.sin(k * x - wt) * MM;
      const sx = travPlot.px(x);
      const sy = travPlot.py(yMm);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Animated rightward energy-flux arrow at travelling gate
    const maxArrowPx = narrow ? 48 : 64;
    const travArrowLen = pTravMaxMw > 0 ? (pTravNowMw / pTravMaxMw) * maxArrowPx : 0;
    if (travArrowLen > 3) {
      arrow(ctx, xGateTravPx, travY0, xGateTravPx + travArrowLen, travY0, {
        color: p.cold,
        width: 2.6,
        head: 7.5,
      });
    }

    // Dot riding string at gate
    ctx.fillStyle = p.cold;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(xGateTravPx, travPlot.py(yTravGateMm), 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.gateTag, xGateTravPx + 4, travBox.y + 2);
    ctx.restore();

    // --- Top lane 2: Standing wave ---
    const standY0 = standPlot.py(0);
    const xGateStandPx = standPlot.px(xGateStand);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.34);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(standBox.x, standY0);
    ctx.lineTo(standBox.x + standBox.w, standY0);
    ctx.stroke();

    // Vertical dashed measurement gate at x_g (lambda/8 past a node)
    ctx.strokeStyle = withAlpha(p.ink2, 0.58);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xGateStandPx, standBox.y);
    ctx.lineTo(xGateStandPx, standBox.y + standBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Faint standing-wave envelope +/- A sin(kx)
    ctx.save();
    ctx.beginPath();
    ctx.rect(standBox.x, standBox.y - 2, standBox.w, standBox.h + 4);
    ctx.clip();
    ctx.strokeStyle = withAlpha(p.heat, 0.24);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const sgn of [1, -1]) {
      ctx.beginPath();
      for (let i = 0; i <= GRID_X; i++) {
        const x = X_ARR[i];
        const yMm = sgn * aM * Math.sin(k * x) * MM;
        const sx = standPlot.px(x);
        const sy = standPlot.py(yMm);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Standing string curve
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_X; i++) {
      const x = X_ARR[i];
      const yMm = aM * Math.sin(k * x) * cosWtNow * MM;
      const sx = standPlot.px(x);
      const sy = standPlot.py(yMm);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Small node ticks along x = m * lambda / 2
    ctx.fillStyle = p.ink2;
    const halfLam = 0.5 * model.lambda;
    for (let m = 0; m * halfLam <= L_VIEW + 1e-6; m++) {
      const nx = standPlot.px(m * halfLam);
      ctx.beginPath();
      ctx.arc(nx, standY0, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Animated bidirectional sloshing flux arrow at standing gate (same scale as travelling arrow!)
    const standArrowSignedPx = pTravMaxMw > 0 ? (pStandNowMw / pTravMaxMw) * maxArrowPx : 0;
    if (Math.abs(standArrowSignedPx) > 2.5) {
      arrow(ctx, xGateStandPx, standY0, xGateStandPx + standArrowSignedPx, standY0, {
        color: p.heat,
        width: 2.6,
        head: 6.5,
      });
    }

    // Dot riding standing string at gate
    ctx.fillStyle = p.heat;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(xGateStandPx, standPlot.py(yStandGateMm), 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.gateTag, xGateStandPx + 4, standBox.y + 2);
    ctx.restore();

    // --- Bottom panel: instantaneous power P(x_g, t) over [0, 2T] ---
    const winMs = model.windowT * MS;
    const timeTicks = narrow
      ? [0, 0.5 * winMs, winMs]
      : [0, 0.25 * winMs, 0.5 * winMs, 0.75 * winMs, winMs];
    const { yMin, yMax, ticks: pTicks } = powerAxisScale(model.pTravMaxMw, model.pStandMaxMw);

    const botPlot = makePlot(
      botBox,
      { min: 0, max: winMs, ticks: timeTicks, format: formatMsTick, label: L.xAxisTime },
      { min: yMin, max: yMax, ticks: pTicks, format: formatMwTick, label: L.yAxisPower },
    );
    drawAxes(ctx, botPlot, p, { dir });

    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.botTitle(Z_STR), botBox.x + 2, botBox.y - 19, Math.max(80, botBox.w - 4));

    // Solid zero power baseline
    const pZeroPx = botPlot.py(0);
    ctx.strokeStyle = withAlpha(p.ink2, 0.58);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(botBox.x, pZeroPx);
    ctx.lineTo(botBox.x + botBox.w, pZeroPx);
    ctx.stroke();

    // Dashed blue horizontal mean line at <P>_trav
    const meanPx = botPlot.py(model.meanTravMw);
    ctx.strokeStyle = withAlpha(p.cold, 0.75);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(botBox.x, meanPx);
    ctx.lineTo(botBox.x + botBox.w, meanPx);
    ctx.stroke();
    ctx.setLineDash([]);

    const curIdx = Math.min(TRACE_N, Math.floor((simT / model.windowT) * TRACE_N));
    const curXPx = botPlot.px(simTms);

    // Clipped power traces & fills
    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Faint full 0..2T preview curves
    const strokeFull = (arr: Float64Array, color: string) => {
      ctx.strokeStyle = withAlpha(color, 0.24);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let i = 0; i <= TRACE_N; i++) {
        const sx = botPlot.px(model.tMs[i]);
        const sy = botPlot.py(arr[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    };
    strokeFull(model.pTravMw, p.cold);
    strokeFull(model.pStandMw, p.heat);

    // Light shaded positive fill under travelling power up to simT
    ctx.fillStyle = withAlpha(p.cold, 0.14);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), pZeroPx);
    for (let i = 0; i <= curIdx; i++) {
      ctx.lineTo(botPlot.px(model.tMs[i]), botPlot.py(model.pTravMw[i]));
    }
    ctx.lineTo(curXPx, botPlot.py(pTravNowMw));
    ctx.lineTo(curXPx, pZeroPx);
    ctx.closePath();
    ctx.fill();

    // Light shaded positive & negative lobes of standing power up to simT (shows exact +/- cancellation)
    ctx.fillStyle = withAlpha(p.heat, 0.22);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), pZeroPx);
    for (let i = 0; i <= curIdx; i++) {
      ctx.lineTo(botPlot.px(model.tMs[i]), botPlot.py(model.pStandMw[i]));
    }
    ctx.lineTo(curXPx, botPlot.py(pStandNowMw));
    ctx.lineTo(curXPx, pZeroPx);
    ctx.closePath();
    ctx.fill();

    // Bold travelling power curve up to simT
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= curIdx; i++) {
      const sx = botPlot.px(model.tMs[i]);
      const sy = botPlot.py(model.pTravMw[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.lineTo(curXPx, botPlot.py(pTravNowMw));
    ctx.stroke();

    // Bold standing power curve up to simT
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= curIdx; i++) {
      const sx = botPlot.px(model.tMs[i]);
      const sy = botPlot.py(model.pStandMw[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.lineTo(curXPx, botPlot.py(pStandNowMw));
    ctx.stroke();
    ctx.restore();

    // Vertical dashed time cursor + marker dots
    ctx.strokeStyle = withAlpha(p.ink2, 0.5);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curXPx, botBox.y);
    ctx.lineTo(curXPx, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const [sy, col] of [
      [botPlot.py(pTravNowMw), p.cold],
      [botPlot.py(pStandNowMw), p.heat],
    ] as const) {
      ctx.fillStyle = col;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(curXPx, sy, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Compact labels inside bottom panel
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.cold;
    ctx.fillText(L.meanTag(model.meanTravMw.toFixed(2)), botBox.x + botBox.w - 6, meanPx - 3);

    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.travLegend}`, botBox.x + 6, botBox.y + 4);
    ctx.fillStyle = p.heat;
    ctx.fillText(`— ${L.standLegend}`, botBox.x + 6, botBox.y + 18);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [model, playing, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(A, f, model.meanTravMw)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.78 : 1.24}
      live={live}
      tasks={tasks}
      onReset={handleReset}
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
            {L.travMeanReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.meanTravMw.toFixed(2)}</b> mW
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
                background: 'var(--heat)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.standMeanReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.meanStandMw.toFixed(2)}</b> mW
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
                background: 'var(--work)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.ratioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.peakRatio.toFixed(2)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            <Toggle
              label={playing ? `⏸ ${L.pause}` : `▶ ${L.play}`}
              on={!playing}
              onChange={() => setPlaying((v) => !v)}
            />
            <button type="button" class="toggle" onClick={handleReset}>
              ↺ {L.reset}
            </button>
          </div>
          <Slider
            label={L.ampSlider}
            min={1}
            max={6}
            step={0.5}
            value={A}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setA(cleanA(v, base.A))}
          />
          <Slider
            label={L.freqSlider}
            min={20}
            max={80}
            step={5}
            value={f}
            format={(v) => `${Math.round(v)}`}
            onChange={(v) => setF(cleanF(v, base.f))}
          />
        </>
      }
    />
  );
}
