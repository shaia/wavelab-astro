/**
 * Wave energy density and point-by-point equipartition on a taut string (lesson 10.1, figure fig-10-1a).
 *
 * Fixed string parameters: T = 4.0 N, mu = 0.01 kg/m => v = sqrt(T/mu) = 20.0 m/s, Z = sqrt(T*mu) = 0.20 kg/s.
 * Modes:
 *   - 'sine': right-travelling sine wave y(x, t) = A sin(kx - omega t) on [0, 1.5] m above total energy
 *     density u(x, t) = u_K + u_P (with half-height u_K = u_P guide and dashed mean energy density <P>/v).
 *     An orange marker rides a tracked crest (y = +A, u = 0) and a green marker rides the zero-crossing
 *     a quarter wavelength behind it (y = 0, u = u_max), linked across both panels by vertical dashed guides.
 *   - 'pulse': right-travelling Gaussian pulse y(x, t) = A exp(-(x - x0 - vt)^2 / (2 sigma^2)) with
 *     sigma = 0.12 m wrapping smoothly across [0, 1.5] m; bottom panel overlays thick orange u_P, thin
 *     blue u_K (proving point-by-point equipartition u_K = u_P), and dotted green P/v on top of the total
 *     energy fill (proving P = v u, with twin energy peaks flanking the empty pulse peak).
 * Steps may set { mode, A, f, playing } or use named step presets.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  energyFlux,
  impedance,
  kineticDensity,
  potentialDensity,
  sinusoidalMeanPower,
  waveSpeed,
} from '~/physics/waves';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type WaveEnergyPaintMode = 'sine' | 'pulse';
export type WaveEnergyPaintTaskId = 'crest-is-empty' | 'pulse-equipartition' | 'power-scaling';

export interface WaveEnergyPaintProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  mode?: WaveEnergyPaintMode;
  A?: number;
  f?: number;
  tasks?: WaveEnergyPaintTaskId[];
}

const TENSION = 4.0; // N
const MU = 0.01; // kg/m
const V_WAVE = waveSpeed(TENSION, MU); // 20.0 m/s
const Z_STR = impedance(TENSION, MU); // 0.20 kg/s

const L_VIEW = 1.5; // m
const SIGMA = 0.12; // m (Gaussian pulse width)
const X0_PULSE = 0.55; // m (initial pulse centre)
const MM = 1e3; // m -> mm
const MJ = 1e3; // J/m -> mJ/m

const TIME_SCALE_SINE = 0.012; // wall s -> physical s (v_vis = 0.24 m/s, f=40 Hz -> ~0.48 cycles/s)
const TIME_SCALE_PULSE = 0.018; // wall s -> physical s (v_vis = 0.36 m/s)

const GRID_N = 300;
const X_GRID = new Float64Array(GRID_N + 1);
for (let i = 0; i <= GRID_N; i++) X_GRID[i] = (i / GRID_N) * L_VIEW;

const MODES: readonly WaveEnergyPaintMode[] = ['sine', 'pulse'];

const STEP_PRESETS: Record<string, { mode: WaveEnergyPaintMode; A: number; f: number }> = {
  'crest-is-empty': { mode: 'sine', A: 2, f: 40 },
  'pulse-equipartition': { mode: 'pulse', A: 4, f: 40 },
  'power-scaling': { mode: 'sine', A: 4, f: 40 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanMode = (v: unknown, d: WaveEnergyPaintMode): WaveEnergyPaintMode =>
  v === 'sine' || v === 'pulse' ? v : d;

const cleanA = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 1, 6) : d;

const cleanF = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / 5) * 5, 20, 80) : d;

/** Signed shortest displacement on the periodic interval [0, L_VIEW). */
function wrapDiff(dx: number, span: number): number {
  let d = ((dx % span) + span) % span;
  if (d > span * 0.5) d -= span;
  return d;
}

/** Choose a clean upper y-axis bound and tick array for non-negative energy densities. */
function energyScale(uMaxMj: number, narrow: boolean): { yMax: number; ticks: number[] } {
  const rawTop = Math.max(0.2, uMaxMj * 1.18);
  const rawTicks = niceTicks(0, rawTop, narrow ? 3 : 4);
  const step = rawTicks.length >= 2 ? rawTicks[1] - rawTicks[0] : rawTop;
  const yMax = Math.ceil(rawTop / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let k = 0; k * step <= yMax + step * 1e-6; k++) {
    ticks.push(Number((k * step).toPrecision(10)));
  }
  return { yMax, ticks };
}

function formatTick(v: number): string {
  if (Math.abs(v) < 1e-12) return '0';
  if (Math.abs(v) >= 10) return v.toFixed(0);
  if (Math.abs(v) >= 1) return Number(v.toFixed(1)).toString();
  return Number(v.toFixed(2)).toString();
}

const TEXT = {
  en: {
    task: {
      'crest-is-empty':
        'Follow the orange crest marker and green zero-crossing marker: the crest sits in the u = 0 trough while the zero-crossing holds peak energy.',
      'pulse-equipartition':
        'Switch to Gaussian pulse (A = 4 mm): u_K and u_P coincide everywhere and P/v lies on top of total energy u, forming two peaks around the empty crest.',
      'power-scaling':
        'Return to Travelling sine and double A from 2 mm to 4 mm: peak transverse speed doubles and peak energy density quadruples.',
    } satisfies Record<WaveEnergyPaintTaskId, string>,
    label:
      'Live figure: travelling sine wave or Gaussian pulse above its kinetic, potential, and total energy densities, showing zero energy at the crest and peak energy at maximum slope.',
    modeName: {
      sine: 'Travelling sine',
      pulse: 'Gaussian pulse',
    } satisfies Record<WaveEnergyPaintMode, string>,
    ampSlider: 'amplitude A (mm)',
    freqSlider: 'frequency f (Hz)',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    crestRatioReadout: 'u_crest / u_zero',
    transportVelReadout: 'energy speed P / u',
    transverseReadout: 'peak |y_t|_max',
    xAxisPos: 'position x (m)',
    yAxisDisp: 'y (mm)',
    yAxisEnergy: 'u (mJ/m)',
    sineTopTitle: (A: number, f: number) =>
      `travelling sine: A = ${A.toFixed(1)} mm, f = ${f} Hz, Z = ${Z_STR.toFixed(2)} kg/s`,
    sineBotTitle: 'energy density u(x, t) = u_K + u_P (crest empty, zero-crossing full)',
    pulseTopTitle: (A: number) =>
      `Gaussian pulse: A = ${A.toFixed(1)} mm, σ = ${SIGMA.toFixed(2)} m, Z = ${Z_STR.toFixed(2)} kg/s`,
    pulseBotTitle: 'equipartition & flux: u_K = u_P and P / v = u_K + u_P',
    crestTag: 'crest (u = 0)',
    zeroTag: 'zero (u_max)',
    meanTag: '⟨u⟩ = ⟨P⟩/v',
    halfLegend: 'u_K = u_P = ½u',
    totalLegend: 'u = u_K + u_P',
    upLegend: 'u_P = ½Ty_x²',
    ukLegend: 'u_K = ½μy_t²',
    pvLegend: 'P / v',
    describe: (mode: WaveEnergyPaintMode, A: number, f: number, peakVt: number, uMaxMj: number) =>
      mode === 'sine'
        ? `Mode sine, amplitude A = ${A.toFixed(1)} mm, frequency f = ${f} Hz: u_crest / u_zero = 0.000, energy transport speed P/u = ${V_WAVE.toFixed(1)} m/s, peak transverse speed ${peakVt.toFixed(2)} m/s, peak energy density ${uMaxMj.toFixed(2)} mJ/m.`
        : `Mode Gaussian pulse, amplitude A = ${A.toFixed(1)} mm, width σ = ${SIGMA.toFixed(2)} m: u_crest / u_zero = 0.000, energy transport speed P/u = ${V_WAVE.toFixed(1)} m/s, peak transverse speed ${peakVt.toFixed(2)} m/s, peak energy density ${uMaxMj.toFixed(2)} mJ/m.`,
  },
  he: {
    task: {
      'crest-is-empty': `עקבו אחר הסמן הכתום על הפסגה והסמן הירוק בחציית האפס: הפסגה יושבת בשקע ${iso('u = 0')} ואילו חציית האפס נושאת את שיא צפיפות האנרגיה.`,
      'pulse-equipartition': `עברו לפולס גאוסי (${iso('A = 4 mm')}): ${iso('u_K')} ו־${iso('u_P')} מתלכדות בכל נקודה ו־${iso('P/v')} חופף לצפיפות האנרגיה הכוללת ${iso('u')}, עם שני שיאי אנרגיה משני צדי הפסגה הריקה.`,
      'power-scaling': `חזרו לגל סינוס מתקדם והכפילו את המשרעת מ־${iso('2 mm')} ל־${iso('4 mm')}: שיא המהירות הרוחבית מוכפל ושיא צפיפות האנרגיה גדל פי ארבעה.`,
    } satisfies Record<WaveEnergyPaintTaskId, string>,
    label:
      'איור חי: גל סינוס מתקדם או פולס גאוסי מעל צפיפות האנרגיה הקינטית, הפוטנציאלית והכוללת, המראה צפיפות אנרגיה אפס בפסגה ושיא אנרגיה בשיפוע המרבי.',
    modeName: {
      sine: 'גל סינוס מתקדם',
      pulse: 'פולס גאוסי',
    } satisfies Record<WaveEnergyPaintMode, string>,
    ampSlider: `משרעת ${iso('A (mm)')}`,
    freqSlider: `תדירות ${iso('f (Hz)')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    crestRatioReadout: `יחס פסגה לחציית אפס ${iso('u_crest / u_zero')}`,
    transportVelReadout: `מהירות הסעת אנרגיה ${iso('P / u')}`,
    transverseReadout: `שיא מהירות רוחבית ${iso('|y_t|_max')}`,
    xAxisPos: `מיקום ${iso('x (m)')}`,
    yAxisDisp: iso('y (mm)'),
    yAxisEnergy: `צפיפות אנרגיה ${iso('u (mJ/m)')}`,
    sineTopTitle: (A: number, f: number) =>
      `גל מתקדם: משרעת ${iso(`${A.toFixed(1)} mm`)}, תדירות ${iso(`${f} Hz`)}, עכבה ${iso(`${Z_STR.toFixed(2)} kg/s`)}`,
    sineBotTitle: `צפיפות אנרגיה ${iso('u(x, t) = u_K + u_P')} (פסגה ריקה, חציית אפס מלאה)`,
    pulseTopTitle: (A: number) =>
      `פולס גאוסי: משרעת ${iso(`${A.toFixed(1)} mm`)}, ${iso(`σ = ${SIGMA.toFixed(2)} m`)}, עכבה ${iso(`${Z_STR.toFixed(2)} kg/s`)}`,
    pulseBotTitle: `חלוקה שווה ושטף אנרגיה: ${iso('u_K = u_P')} וגם ${iso('P / v = u_K + u_P')}`,
    crestTag: `פסגה (${iso('u = 0')})`,
    zeroTag: `חציית אפס (${iso('u_max')})`,
    meanTag: iso('⟨u⟩ = ⟨P⟩/v'),
    halfLegend: iso('u_K = u_P = ½u'),
    totalLegend: iso('u = u_K + u_P'),
    upLegend: iso('u_P = ½Ty_x²'),
    ukLegend: iso('u_K = ½μy_t²'),
    pvLegend: iso('P / v'),
    describe: (mode: WaveEnergyPaintMode, A: number, f: number, peakVt: number, uMaxMj: number) =>
      mode === 'sine'
        ? `מצב גל סינוס מתקדם, משרעת ${iso(`A = ${A.toFixed(1)} mm`)}, תדירות ${iso(`f = ${f} Hz`)}: יחס פסגה לחציית אפס ${iso('0.000')}, מהירות הסעת אנרגיה ${iso(`${V_WAVE.toFixed(1)} m/s`)}, שיא מהירות רוחבית ${iso(`${peakVt.toFixed(2)} m/s`)}, שיא צפיפות אנרגיה ${iso(`${uMaxMj.toFixed(2)} mJ/m`)}.`
        : `מצב פולס גאוסי, משרעת ${iso(`A = ${A.toFixed(1)} mm`)}, רוחב ${iso(`σ = ${SIGMA.toFixed(2)} m`)}: יחס פסגה לחציית אפס ${iso('0.000')}, מהירות הסעת אנרגיה ${iso(`${V_WAVE.toFixed(1)} m/s`)}, שיא מהירות רוחבית ${iso(`${peakVt.toFixed(2)} m/s`)}, שיא צפיפות אנרגיה ${iso(`${uMaxMj.toFixed(2)} mJ/m`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function WaveEnergyPaint(props: WaveEnergyPaintProps) {
  const figId = props.figureId ?? props.id ?? 'fig-10-1a';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    mode: cleanMode(props.mode, 'sine'),
    A: cleanA(props.A, 2),
    f: cleanF(props.f, 40),
  };

  const [mode, setMode] = useState<WaveEnergyPaintMode>(base.mode);
  const [A, setA] = useState<number>(base.A);
  const [f, setF] = useState<number>(base.f);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is WaveEnergyPaintTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextMode = st.mode !== undefined ? cleanMode(st.mode, base.mode) : preset?.mode;
        const rawA = st.A ?? st.amplitude;
        const rawF = st.f ?? st.frequency;
        const nextA = typeof rawA === 'number' ? cleanA(rawA, base.A) : preset?.A;
        const nextF = typeof rawF === 'number' ? cleanF(rawF, base.f) : preset?.f;
        if (nextMode !== undefined) {
          setMode(nextMode);
          tAnchorRef.current = lastRawTRef.current;
        }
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

    // Reference max-slope point for exact readout verification via ~/physics/waves helpers
    const refSlope = mode === 'sine' ? k * aM : -(aM / SIGMA) * Math.exp(-0.5);
    const refVel = -V_WAVE * refSlope; // right-travelling relation y_t = -v y_x
    const uKRef = kineticDensity(refVel, MU);
    const uPRef = potentialDensity(refSlope, TENSION);
    const uMax = uKRef + uPRef;
    const pRef = energyFlux(refSlope, refVel, TENSION);

    // Crest / pulse peak has y_x = 0 and y_t = 0 identically
    const uCrest = kineticDensity(0, MU) + potentialDensity(0, TENSION);
    const crestRatio = uMax > 0 ? uCrest / uMax : 0;
    const transportSpeed = uMax > 0 ? pRef / uMax : V_WAVE;

    // Exact peak transverse speed |y_t|_max [m/s]
    const peakVt = mode === 'sine' ? omega * aM : V_WAVE * (aM / SIGMA) * Math.exp(-0.5);

    // Sinusoidal cycle-averaged power & mean energy density <u_sine> = <P>/v
    const meanPowerW = sinusoidalMeanPower(aM, omega, TENSION, MU);
    const meanUMj = (meanPowerW / V_WAVE) * MJ;
    const uMaxMj = uMax * MJ;

    return {
      aM,
      omega,
      k,
      lambda,
      crestRatio,
      transportSpeed,
      peakVt,
      meanUMj,
      uMaxMj,
    };
  }, [mode, A, f]);

  useEffect(() => {
    setLive(L.describe(mode, A, f, model.peakVt, model.uMaxMj));
    const t = props.tasks;
    if (t?.includes('crest-is-empty') && mode === 'sine') {
      markTask(`${figId}:crest-is-empty`);
    }
    if (t?.includes('pulse-equipartition') && mode === 'pulse') {
      markTask(`${figId}:pulse-equipartition`);
    }
    if (t?.includes('power-scaling') && mode === 'sine' && A >= 4) {
      markTask(`${figId}:power-scaling`);
    }
  }, [mode, A, f, model.peakVt, model.uMaxMj, figId]);

  const handleSelectMode = (next: WaveEnergyPaintMode) => {
    setMode(next);
    tAnchorRef.current = lastRawTRef.current;
  };

  const handleReset = () => {
    setMode(base.mode);
    setA(base.A);
    setF(base.f);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsedWall = Math.max(0, t - tAnchorRef.current);
    const simT = elapsedWall * (mode === 'sine' ? TIME_SCALE_SINE : TIME_SCALE_PULSE);

    const splitY = vw.h * 0.49;
    const leftPad = narrow ? 50 : 56;
    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 16, t: 28, b: 22 });
    const botBox = insetBox({ x: 0, y: splitY + 2, w: vw.w, h: vw.h - splitY - 2 }, { l: leftPad, r: 16, t: 24, b: 40 });

    const yLimMm = 7.0;
    const yTicksTop = mode === 'pulse' ? [0, 2, 4, 6] : [-6, -3, 0, 3, 6];
    const yMinTop = mode === 'pulse' ? -1.2 : -yLimMm;

    const topPlot = makePlot(
      topBox,
      { min: 0, max: L_VIEW, ticks: [0, 0.5, 1.0, 1.5], format: () => '' },
      { min: yMinTop, max: yLimMm, ticks: yTicksTop, format: (v) => v.toFixed(0), label: L.yAxisDisp },
    );
    drawAxes(ctx, topPlot, p, { dir });

    const { yMax: uAxisMax, ticks: uTicks } = energyScale(model.uMaxMj, narrow);
    const botPlot = makePlot(
      botBox,
      {
        min: 0,
        max: L_VIEW,
        ticks: [0, 0.5, 1.0, 1.5],
        format: (v) => (v === 0 ? '0' : v.toFixed(1)),
        label: L.xAxisPos,
      },
      { min: 0, max: uAxisMax, ticks: uTicks, format: formatTick, label: L.yAxisEnergy },
    );
    drawAxes(ctx, botPlot, p, { dir });

    // Panel titles (keep top title clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(
      mode === 'sine' ? L.sineTopTitle(A, f) : L.pulseTopTitle(A),
      14,
      11,
      Math.max(80, vw.w - 104),
    );
    ctx.fillText(
      mode === 'sine' ? L.sineBotTitle : L.pulseBotTitle,
      botBox.x + 2,
      botBox.y - 19,
      Math.max(80, botBox.w - 4),
    );
    ctx.restore();

    // Rest line on top panel
    const y0Px = topPlot.py(0);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.36);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topBox.x, y0Px);
    ctx.lineTo(topBox.x + topBox.w, y0Px);
    ctx.stroke();
    ctx.restore();

    if (mode === 'sine') {
      const { aM, k, omega, lambda } = model;
      const phaseShift = omega * simT;

      // Tracked crest (exact y = +A, u = 0) and zero-crossing a quarter wavelength behind (y = 0, u = u_max)
      const lo = 0.5 * (L_VIEW - lambda) + 0.125 * lambda;
      const offset = (((0.25 * lambda + V_WAVE * simT - lo) % lambda) + lambda) % lambda;
      const xCrest = lo + offset;
      const xZero = xCrest - 0.25 * lambda;

      const xCrestPx = topPlot.px(xCrest);
      const xZeroPx = topPlot.px(xZero);

      // Vertical dashed guide lines linking top & bottom panels at crest (orange) and zero-crossing (green)
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = withAlpha(p.heat, 0.72);
      ctx.beginPath();
      ctx.moveTo(xCrestPx, topPlot.py(A));
      ctx.lineTo(xCrestPx, botPlot.py(0));
      ctx.stroke();

      ctx.strokeStyle = withAlpha(p.work, 0.72);
      ctx.beginPath();
      ctx.moveTo(xZeroPx, topPlot.py(0));
      ctx.lineTo(xZeroPx, botPlot.py(model.uMaxMj));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Top panel: travelling sine wave y(x, t) = A sin(kx - omega t)
      ctx.save();
      ctx.beginPath();
      ctx.rect(topBox.x, topBox.y - 2, topBox.w, topBox.h + 4);
      ctx.clip();
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= GRID_N; i++) {
        const x = X_GRID[i];
        const yMm = aM * Math.sin(k * x - phaseShift) * MM;
        const sx = topPlot.px(x);
        const sy = topPlot.py(yMm);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Direction arrow indicating rightward wave speed v
      const arrowY = topBox.y + 12;
      arrow(ctx, topBox.x + topBox.w - 48, arrowY, topBox.x + topBox.w - 10, arrowY, {
        color: p.cold,
        width: 1.7,
        head: 6.5,
      });
      ctx.restore();

      // Bottom panel: total energy density u = u_K + u_P plus equal-half u_K = u_P band & mean line
      const uArr = new Float64Array(GRID_N + 1);
      const uHalfArr = new Float64Array(GRID_N + 1);
      for (let i = 0; i <= GRID_N; i++) {
        const phi = k * X_GRID[i] - phaseShift;
        const dydx = k * aM * Math.cos(phi);
        const dydt = -omega * aM * Math.cos(phi);
        const uk = kineticDensity(dydt, MU);
        const up = potentialDensity(dydx, TENSION);
        uHalfArr[i] = uk * MJ;
        uArr[i] = (uk + up) * MJ;
      }

      const botY0 = botPlot.py(0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
      ctx.clip();

      // Subtle orange fill for lower half (u_P = u/2) and blue fill for total energy u
      ctx.fillStyle = withAlpha(p.cold, 0.22);
      ctx.beginPath();
      ctx.moveTo(botPlot.px(0), botY0);
      for (let i = 0; i <= GRID_N; i++) {
        ctx.lineTo(botPlot.px(X_GRID[i]), botPlot.py(uArr[i]));
      }
      ctx.lineTo(botPlot.px(L_VIEW), botY0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = withAlpha(p.heat, 0.16);
      ctx.beginPath();
      ctx.moveTo(botPlot.px(0), botY0);
      for (let i = 0; i <= GRID_N; i++) {
        ctx.lineTo(botPlot.px(X_GRID[i]), botPlot.py(uHalfArr[i]));
      }
      ctx.lineTo(botPlot.px(L_VIEW), botY0);
      ctx.closePath();
      ctx.fill();

      // Subtle dashed line marking u_K = u_P = 0.5 u
      ctx.strokeStyle = withAlpha(p.heat, 0.55);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      for (let i = 0; i <= GRID_N; i++) {
        const sx = botPlot.px(X_GRID[i]);
        const sy = botPlot.py(uHalfArr[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Dashed horizontal mean energy density line <u_sine> = <P>/v
      const yMeanPx = botPlot.py(model.meanUMj);
      ctx.strokeStyle = withAlpha(p.ink2, 0.52);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(botBox.x, yMeanPx);
      ctx.lineTo(botBox.x + botBox.w, yMeanPx);
      ctx.stroke();
      ctx.setLineDash([]);

      // Total energy density curve u(x, t)
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.1;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= GRID_N; i++) {
        const sx = botPlot.px(X_GRID[i]);
        const sy = botPlot.py(uArr[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();

      // Prominent markers on BOTH panels (orange at crest / energy trough, green at zero-crossing / energy peak)
      const drawDot = (sx: number, sy: number, color: string) => {
        ctx.save();
        ctx.fillStyle = color;
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      };
      drawDot(xCrestPx, topPlot.py(A), p.heat);
      drawDot(xZeroPx, topPlot.py(0), p.work);
      drawDot(xCrestPx, botPlot.py(0), p.heat);
      drawDot(xZeroPx, botPlot.py(model.uMaxMj), p.work);

      // Compact top-left legend on bottom panel & marker chips on top panel
      ctx.save();
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = p.heat;
      ctx.fillText(`● ${L.crestTag}`, topBox.x + 6, topBox.y + 4);
      ctx.fillStyle = p.work;
      ctx.fillText(`● ${L.zeroTag}`, topBox.x + 6, topBox.y + 18);

      ctx.direction = 'ltr';
      ctx.fillStyle = p.cold;
      ctx.fillText(`— ${L.totalLegend}`, botBox.x + 6, botBox.y + 4);
      ctx.fillStyle = p.heat;
      ctx.fillText(`--- ${L.halfLegend}`, botBox.x + 6, botBox.y + 18);
      if (!narrow) {
        ctx.fillStyle = p.ink2;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(L.meanTag, botBox.x + botBox.w - 6, yMeanPx - 3);
      }
      ctx.restore();
      return;
    }

    // --- 'pulse' mode: right-travelling Gaussian pulse wrapping across [0, 1.5] m ---
    const { aM } = model;
    const xCenter = (X0_PULSE + V_WAVE * simT) % L_VIEW;
    const xCenterPx = topPlot.px(xCenter);

    const yMmArr = new Float64Array(GRID_N + 1);
    const uPArr = new Float64Array(GRID_N + 1);
    const uKArr = new Float64Array(GRID_N + 1);
    const uTotArr = new Float64Array(GRID_N + 1);
    const pvArr = new Float64Array(GRID_N + 1);

    const invSig2 = 1 / (SIGMA * SIGMA);
    for (let i = 0; i <= GRID_N; i++) {
      const d = wrapDiff(X_GRID[i] - xCenter, L_VIEW);
      const y = aM * Math.exp(-0.5 * d * d * invSig2);
      const dydx = -d * invSig2 * y;
      const dydt = -V_WAVE * dydx;
      const up = potentialDensity(dydx, TENSION);
      const uk = kineticDensity(dydt, MU);
      const pFlux = energyFlux(dydx, dydt, TENSION);
      yMmArr[i] = y * MM;
      uPArr[i] = up * MJ;
      uKArr[i] = uk * MJ;
      uTotArr[i] = (up + uk) * MJ;
      pvArr[i] = (pFlux / V_WAVE) * MJ;
    }

    // Vertical dashed orange guide from pulse peak down to the u = 0 trough between the two energy humps
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = withAlpha(p.heat, 0.72);
    ctx.beginPath();
    ctx.moveTo(xCenterPx, topPlot.py(A));
    ctx.lineTo(xCenterPx, botPlot.py(0));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Top panel: Gaussian pulse curve
    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x, topBox.y - 2, topBox.w, topBox.h + 4);
    ctx.clip();
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2.3;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const sx = topPlot.px(X_GRID[i]);
      const sy = topPlot.py(yMmArr[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Rightward velocity arrow near pulse peak
    if (xCenter < L_VIEW - 0.25) {
      const ay = topPlot.py(Math.min(yLimMm - 0.7, A + 0.7));
      arrow(ctx, topPlot.px(xCenter + 0.06), ay, topPlot.px(Math.min(L_VIEW - 0.06, xCenter + 0.24)), ay, {
        color: p.cold,
        width: 1.8,
        head: 6.5,
      });
    }
    ctx.restore();

    // Bottom panel: grey fill u = u_K + u_P, thick orange u_P, thin blue u_K, dotted green P/v
    const botY0 = botPlot.py(0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Total energy density translucent fill (u = u_K + u_P)
    ctx.fillStyle = withAlpha(p.ink2, 0.16);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), botY0);
    for (let i = 0; i <= GRID_N; i++) {
      ctx.lineTo(botPlot.px(X_GRID[i]), botPlot.py(uTotArr[i]));
    }
    ctx.lineTo(botPlot.px(L_VIEW), botY0);
    ctx.closePath();
    ctx.fill();

    // Thick translucent orange curve: u_P(x, t)
    ctx.strokeStyle = withAlpha(p.heat, 0.58);
    ctx.lineWidth = 6.0;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const sx = botPlot.px(X_GRID[i]);
      const sy = botPlot.py(uPArr[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Thin crisp blue curve right on top of orange: u_K(x, t) = u_P(x, t)
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 1.9;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const sx = botPlot.px(X_GRID[i]);
      const sy = botPlot.py(uKArr[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Dotted green curve right on top of total energy u: P(x, t) / v = u_K + u_P
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([2.5, 4]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const sx = botPlot.px(X_GRID[i]);
      const sy = botPlot.py(pvArr[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Orange markers at pulse peak (y = A) and central energy zero (u = 0)
    for (const [sx, sy] of [
      [xCenterPx, topPlot.py(A)],
      [xCenterPx, botPlot.py(0)],
    ]) {
      ctx.save();
      ctx.fillStyle = p.heat;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(sx, sy, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Compact legend inside top-left of bottom plot
    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const lx = botBox.x + 6;
    const ly = botBox.y + 4;
    ctx.fillStyle = p.work;
    ctx.fillText(`··· ${L.pvLegend} = u`, lx, ly);
    ctx.fillStyle = p.heat;
    ctx.fillText(`▬ ${L.upLegend}`, lx, ly + 14);
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.ukLegend}`, lx, ly + 28);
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
      label={`${L.label} ${L.describe(mode, A, f, model.peakVt, model.uMaxMj)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.82 : 1.38}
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
                background: 'var(--heat)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.crestRatioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.crestRatio.toFixed(3)}</b>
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
            {L.transportVelReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.transportSpeed.toFixed(1)}</b> m/s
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
                background: 'var(--cold)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.transverseReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.peakVt.toFixed(2)}</b> m/s
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {MODES.map((m) => (
              <Toggle
                key={m}
                label={L.modeName[m]}
                on={mode === m}
                onChange={() => handleSelectMode(m)}
                swatch={m === 'sine' ? 'var(--cold)' : 'var(--work)'}
              />
            ))}
          </div>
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
