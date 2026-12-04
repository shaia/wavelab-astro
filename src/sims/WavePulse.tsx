/**
 * Traveling wave pulse & dust speck, d'Alembert triangular pluck split, and rectangular velocity
 * strike plateau on a fixed string (lesson 8.1, figure fig-8-1a).
 *
 * Fixed physical parameters: L = 4.0 m, mu = 0.01 kg/m (so T = 4.0 N -> v = 20.0 m/s, T = 16.0 N -> v = 40.0 m/s).
 * Modes:
 *   - 'speck': right-moving Gaussian pulse crossing an orange dust speck at x_s = 2.0 m;
 *     top pane (60%) shows string + speck + strictly vertical trail; bottom pane (40%) shows y(x_s, t) returning to 0.
 *   - 'pluck': symmetric triangular pluck released from rest at x = 2.0 m, splitting into translucent blue
 *     y0(x - v t)/2 and orange y0(x + v t)/2 under the bold string sum y(x, t) and dashed initial triangle.
 *   - 'strike': rectangular velocity strike (w0 = 0.4 * (h / 10) m/s over [1.6, 2.4] m) evaluated via
 *     dalembertSolution with exact antiderivative W(s), spreading into a flat plateau of height w0 * l / v.
 * Steps may set { mode, T, h } or use named step presets.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { dalembertSolution, waveSpeed } from '~/physics/waves';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type WavePulseMode = 'speck' | 'pluck' | 'strike';
export type WavePulseTaskId = 'speck-returns' | 'speed-of-medium' | 'pluck-splits' | 'strike-plateau';

export interface WavePulseProps {
  id: string;
  lang: Lang;
  mode?: WavePulseMode;
  T?: number;
  h?: number;
  tasks?: WavePulseTaskId[];
}

const L_STR = 4.0; // m
const MU = 0.01; // kg/m
const MM = 1e3; // m -> mm

// Gaussian pulse & dust speck parameters
const X0_SPECK = 0.7; // m
const W_SPECK = 0.15; // m
const X_SPECK = 2.0; // m
const DIST_SPECK = 2.6; // m (0.7 -> 3.3 m, clear of both walls)

// Pluck & velocity strike parameters
const X_CENTER = 2.0; // m
const HALF_W = 0.4; // m ([1.6, 2.4] m)
const W0_BASE = 0.4; // m/s at h = 10 mm
const DIST_SPLIT = 1.45; // m each way (fronts reach 0.15 m and 3.85 m)

// Slow-motion factor mapping wall seconds to physical seconds (keeps v=40 visibly 2x faster than v=20)
const TIME_SCALE_SPECK = 0.036;
const TIME_SCALE_SPLIT = 0.022;

const GRID_N = 320;
const X_GRID = new Float64Array(GRID_N + 1);
for (let i = 0; i <= GRID_N; i++) X_GRID[i] = (i / GRID_N) * L_STR;

const MODES: readonly WavePulseMode[] = ['speck', 'pluck', 'strike'];

const STEP_PRESETS: Record<string, { mode: WavePulseMode; T: number; h: number }> = {
  'speck-returns': { mode: 'speck', T: 4, h: 10 },
  'speed-of-medium': { mode: 'speck', T: 16, h: 20 },
  'pluck-splits': { mode: 'pluck', T: 4, h: 10 },
  'strike-plateau': { mode: 'strike', T: 4, h: 10 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanMode = (v: unknown, d: WavePulseMode): WavePulseMode =>
  v === 'speck' || v === 'pluck' || v === 'strike' ? v : d;

const cleanT = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 1.0, 16.0) : d;

const cleanH = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 4, 20) : d;

const initialPhaseFor = (m: WavePulseMode): number => (m === 'speck' ? 0.55 : 0.45);

const TEXT = {
  en: {
    task: {
      'speck-returns': 'Watch the orange dust speck as the pulse crosses x = 2.0 m: its trail is strictly vertical and it returns to y = 0.',
      'speed-of-medium': 'Quadruple tension to T = 16.0 N and raise pulse height to h = 20 mm: wave speed doubles to 40.0 m/s regardless of h.',
      'pluck-splits': 'Switch to Triangular pluck and see d’Alembert’s two half-height copies run apart in opposite directions.',
      'strike-plateau': 'Switch to Velocity strike and watch the rectangular kick build a widening flat plateau of height w₀ℓ / v.',
    } satisfies Record<WavePulseTaskId, string>,
    label:
      'Live figure: traveling pulse crossing a dust speck on a taut string, triangular pluck splitting into two half-height pulses, and velocity strike spreading into a flat plateau.',
    modeName: {
      speck: 'Pulse & dust speck',
      pluck: 'Triangular pluck',
      strike: 'Velocity strike',
    } satisfies Record<WavePulseMode, string>,
    tensionSlider: 'tension T (N)',
    heightSlider: 'pulse height h (mm)',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    speedReadout: 'wave speed v',
    transverseReadout: 'peak |y_t|_max',
    driftReadout: 'speck drift Δx',
    xAxisPos: 'position x (m)',
    yAxisDisp: 'y (mm)',
    xAxisTime: 'time t (s)',
    yAxisSpeck: 'speck y (mm)',
    speckTopTitle: 'traveling pulse & dust speck at x = 2.0 m',
    speckBotTitle: 'speck height y(x_s, t)',
    pluckTitle: 'triangular pluck splits: y(x, t) = ½ y₀(x − vt) + ½ y₀(x + vt)',
    strikeTitle: 'velocity strike over [1.6, 2.4] m → flat plateau',
    speckTag: 'dust speck',
    sumLegend: 'y(x, t)',
    rightLegend: '½ y₀(x − vt)',
    leftLegend: '½ y₀(x + vt)',
    initLegend: 'y₀(x)',
    plateauLabel: (mm: string) => `plateau w₀ℓ/v = ${mm} mm`,
    strikeZoneTag: 'v₀ = w₀',
    describe: (mode: WavePulseMode, T: number, h: number, v: number, peakVt: number) =>
      `Mode ${mode}, tension T = ${T.toFixed(1)} N, pulse height h = ${h} mm: wave speed v = ${v.toFixed(1)} m/s, peak transverse speed ${peakVt.toFixed(2)} m/s, speck horizontal drift 0.00 mm.`,
  },
  he: {
    task: {
      'speck-returns': `עקבו אחר גרגיר האבק הכתום בזמן שהפולס חוצה את ${iso('x = 2.0 m')}: העקבה אנכית לחלוטין והגרגיר חוזר ל־${iso('y = 0')}.`,
      'speed-of-medium': `הכפילו פי ארבעה את המתיחות ל־${iso('T = 16.0 N')} והגדילו את גובה הפולס ל־${iso('h = 20 mm')}: מהירות הגל מוכפלת ל־${iso('40.0 m/s')} בלי תלות בגובה.`,
      'pluck-splits': 'עברו לפריטה משולשת וראו כיצד שני העותקים של ד׳אלמבר בחצי הגובה נפרדים ונעים בכיוונים מנוגדים.',
      'strike-plateau': `עברו למכת מהירות וצפו במכת המהירות המלבנית בונה רמה שטוחה ומתרחבת בגובה ${iso('w₀ℓ / v')}.`,
    } satisfies Record<WavePulseTaskId, string>,
    label:
      'איור חי: גל מתקדם ופולס החוצה גרגיר אבק על מיתר מתוח, פריטה משולשת המתפצלת לשני פולסים בחצי הגובה, ומכת מהירות היוצרת רמה שטוחה.',
    modeName: {
      speck: 'פולס וגרגיר אבק',
      pluck: 'פריטה משולשת',
      strike: 'מכת מהירות',
    } satisfies Record<WavePulseMode, string>,
    tensionSlider: `מתיחות ${iso('T (N)')}`,
    heightSlider: `גובה הפולס ${iso('h (mm)')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    speedReadout: `מהירות הגל ${iso('v')}`,
    transverseReadout: `שיא ${iso('|y_t|_max')}`,
    driftReadout: `סחיפת הגרגיר ${iso('Δx')}`,
    xAxisPos: `מיקום ${iso('x (m)')}`,
    yAxisDisp: iso('y (mm)'),
    xAxisTime: `זמן ${iso('t (s)')}`,
    yAxisSpeck: `גובה הגרגיר ${iso('(mm)')}`,
    speckTopTitle: `גל מתקדם וגרגיר אבק ב־${iso('x = 2.0 m')}`,
    speckBotTitle: `גובה הגרגיר ${iso('y(x_s, t)')}`,
    pluckTitle: `פיצול פריטה משולשת: ${iso('y(x, t) = ½ y₀(x − vt) + ½ y₀(x + vt)')}`,
    strikeTitle: `מכת מהירות על ${iso('[1.6, 2.4] m')} ← רמה שטוחה`,
    speckTag: 'גרגיר אבק',
    sumLegend: iso('y(x, t)'),
    rightLegend: iso('½ y₀(x − vt)'),
    leftLegend: iso('½ y₀(x + vt)'),
    initLegend: iso('y₀(x)'),
    plateauLabel: (mm: string) => `רמה ${iso(`w₀ℓ/v = ${mm} mm`)}`,
    strikeZoneTag: iso('v₀ = w₀'),
    describe: (mode: WavePulseMode, T: number, h: number, v: number, peakVt: number) =>
      `מצב ${mode === 'speck' ? 'פולס וגרגיר אבק' : mode === 'pluck' ? 'פריטה משולשת' : 'מכת מהירות'}, מתיחות ${iso(`T = ${T.toFixed(1)} N`)}, גובה פולס ${iso(`h = ${h} mm`)}: מהירות הגל ${iso(`v = ${v.toFixed(1)} m/s`)}, שיא מהירות רוחבית ${iso(`${peakVt.toFixed(2)} m/s`)}, סחיפה אופקית של הגרגיר ${iso('0.00 mm')}.`,
  },
} satisfies Record<Lang, unknown>;

export default function WavePulse(props: WavePulseProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    mode: cleanMode(props.mode, 'speck'),
    T: cleanT(props.T, 4.0),
    h: cleanH(props.h, 10),
  };

  const [mode, setMode] = useState<WavePulseMode>(base.mode);
  const [T, setT] = useState<number>(base.T);
  const [h, setH] = useState<number>(base.h);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);
  const phaseFracRef = useRef<number>(initialPhaseFor(base.mode));

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is WavePulseTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextMode = st.mode !== undefined ? cleanMode(st.mode, base.mode) : preset?.mode;
        const rawT = st.T ?? st.tension;
        const rawH = st.h ?? st.height;
        const nextT = typeof rawT === 'number' ? cleanT(rawT, base.T) : preset?.T;
        const nextH = typeof rawH === 'number' ? cleanH(rawH, base.h) : preset?.h;
        if (nextMode !== undefined) {
          setMode(nextMode);
          tAnchorRef.current = lastRawTRef.current;
          phaseFracRef.current = initialPhaseFor(nextMode);
        }
        if (nextT !== undefined) setT(nextT);
        if (nextH !== undefined) setH(nextH);
      }),
    [props.id],
  );

  const model = useMemo(() => {
    const v = waveSpeed(T, MU);
    const hM = h / MM;
    const w0 = W0_BASE * (h / 10);
    const dist = mode === 'speck' ? DIST_SPECK : DIST_SPLIT;
    const windowT = dist / v;
    const timeScale = mode === 'speck' ? TIME_SCALE_SPECK : TIME_SCALE_SPLIT;

    // Exact peak transverse speed |y_t|_max [m/s]
    const peakVt =
      mode === 'speck'
        ? v * (hM / W_SPECK) * Math.sqrt(2 / Math.E)
        : mode === 'pluck'
          ? v * (hM / HALF_W)
          : w0;

    const plateauMm = ((w0 * HALF_W) / v) * MM;

    // Exact initial profiles & antiderivatives for dalembertSolution
    const gaussY0 = (s: number) => {
      const u = (s - X0_SPECK) / W_SPECK;
      return hM * Math.exp(-u * u);
    };
    // Pure right-mover: v0(s) = -v y0'(s) -> antiderivative W(s) = -v y0(s)
    const gaussW = (s: number) => -v * gaussY0(s);

    const triY0 = (s: number) => {
      const d = Math.abs(s - X_CENTER) / HALF_W;
      return d < 1 ? hM * (1 - d) : 0;
    };

    const strikeA = X_CENTER - HALF_W;
    const strikeB = X_CENTER + HALF_W;
    const strikeW = (s: number) => {
      if (s <= strikeA) return 0;
      if (s >= strikeB) return w0 * (strikeB - strikeA);
      return w0 * (s - strikeA);
    };

    // Precompute speck height trace y(x_s, t) across [0, windowT] for 'speck' mode
    const nTrace = 240;
    const traceT = new Float64Array(nTrace + 1);
    const traceYmm = new Float64Array(nTrace + 1);
    const speckArr = [X_SPECK];
    for (let i = 0; i <= nTrace; i++) {
      const tau = (i / nTrace) * windowT;
      traceT[i] = tau;
      traceYmm[i] = dalembertSolution(gaussY0, v, speckArr, tau, gaussW)[0] * MM;
    }

    return {
      v,
      hM,
      w0,
      windowT,
      timeScale,
      peakVt,
      plateauMm,
      gaussY0,
      gaussW,
      triY0,
      strikeA,
      strikeB,
      strikeW,
      nTrace,
      traceT,
      traceYmm,
    };
  }, [mode, T, h]);

  useEffect(() => {
    setLive(L.describe(mode, T, h, model.v, model.peakVt));
    const t = props.tasks;
    if (t?.includes('speck-returns') && mode === 'speck') {
      markTask(`${props.id}:speck-returns`);
    }
    if (t?.includes('speed-of-medium') && T >= 15.5 && h >= 18) {
      markTask(`${props.id}:speed-of-medium`);
    }
    if (t?.includes('pluck-splits') && mode === 'pluck') {
      markTask(`${props.id}:pluck-splits`);
    }
    if (t?.includes('strike-plateau') && mode === 'strike') {
      markTask(`${props.id}:strike-plateau`);
    }
  }, [mode, T, h, model.v, model.peakVt]);

  const handleSelectMode = (next: WavePulseMode) => {
    setMode(next);
    tAnchorRef.current = lastRawTRef.current;
    phaseFracRef.current = initialPhaseFor(next);
  };

  const handleReset = () => {
    setMode(base.mode);
    setT(base.T);
    setH(base.h);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    phaseFracRef.current = initialPhaseFor(base.mode);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsedWall = Math.max(0, t - tAnchorRef.current);
    const physElapsed = elapsedWall * model.timeScale;
    const simT = (physElapsed + phaseFracRef.current * model.windowT) % model.windowT;
    const yMaxMm = mode === 'strike' ? Math.max(24, Math.ceil((model.plateauMm + 4) / 5) * 5) : 24;
    const leftPad = narrow ? 50 : 54;

    if (mode === 'speck') {
      // Two stacked panes: top string (60%), bottom speck trace y(x_s, t) (40%)
      const splitY = vw.h * 0.6;
      const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 16, t: 26, b: 38 });
      const botBox = insetBox({ x: 0, y: splitY + 2, w: vw.w, h: vw.h - splitY - 2 }, { l: leftPad, r: 16, t: 22, b: 40 });

      const strPlot = makePlot(
        topBox,
        { min: 0, max: L_STR, ticks: [0, 1, 2, 3, 4], format: (v) => v.toFixed(0), label: L.xAxisPos },
        { min: -3, max: yMaxMm, ticks: [0, 10, 20], format: (v) => v.toFixed(0), label: L.yAxisDisp },
      );
      drawAxes(ctx, strPlot, p, { dir });

      // Title aligned left (x = 14) with maxWidth so it never collides with top-right SimShell tool buttons
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.speckTopTitle, 14, 12, Math.max(80, vw.w - 104));
      ctx.restore();

      const y0Px = strPlot.py(0);
      const xSpeckPx = strPlot.px(X_SPECK);

      // Rest line, rigid end caps, and vertical speck guide
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.38);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topBox.x, y0Px);
      ctx.lineTo(topBox.x + topBox.w, y0Px);
      ctx.stroke();

      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = withAlpha(p.heat, 0.38);
      ctx.beginPath();
      ctx.moveTo(xSpeckPx, topBox.y);
      ctx.lineTo(xSpeckPx, topBox.y + topBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Small end-wall ticks at x = 0 and x = L
      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 2.4;
      for (const wx of [strPlot.px(0), strPlot.px(L_STR)]) {
        ctx.beginPath();
        ctx.moveTo(wx, y0Px - 9);
        ctx.lineTo(wx, y0Px + 9);
        ctx.stroke();
      }
      ctx.restore();

      // Exact pulse via dalembertSolution
      const yArr = dalembertSolution(model.gaussY0, model.v, X_GRID, simT, model.gaussW);

      // Clip and stroke string
      ctx.save();
      ctx.beginPath();
      ctx.rect(topBox.x, topBox.y - 2, topBox.w, topBox.h + 4);
      ctx.clip();
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= GRID_N; i++) {
        const sx = strPlot.px(X_GRID[i]);
        const sy = strPlot.py(yArr[i] * MM);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Velocity arrow near pulse peak
      const pulseCenter = X0_SPECK + model.v * simT;
      if (pulseCenter > 0.3 && pulseCenter < L_STR - 0.55) {
        const ax1 = strPlot.px(pulseCenter + 0.14);
        const ax2 = strPlot.px(Math.min(L_STR - 0.12, pulseCenter + 0.44));
        const ay = strPlot.py(Math.min(yMaxMm - 2, h + 1.8));
        arrow(ctx, ax1, ay, ax2, ay, { color: p.cold, width: 1.8, head: 7 });
      }
      ctx.restore();

      // Strictly vertical orange trail of the dust speck up to simT
      let maxSeenMm = 0;
      const curIdx = Math.min(model.nTrace, Math.floor((simT / model.windowT) * model.nTrace));
      for (let i = 0; i <= curIdx; i++) {
        if (model.traceYmm[i] > maxSeenMm) maxSeenMm = model.traceYmm[i];
      }
      const speckNowMm = dalembertSolution(model.gaussY0, model.v, [X_SPECK], simT, model.gaussW)[0] * MM;
      if (speckNowMm > maxSeenMm) maxSeenMm = speckNowMm;

      ctx.save();
      if (maxSeenMm > 0.15) {
        ctx.strokeStyle = withAlpha(p.heat, 0.45);
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(xSpeckPx, strPlot.py(0));
        ctx.lineTo(xSpeckPx, strPlot.py(maxSeenMm));
        ctx.stroke();
      }
      // Orange dust speck dot
      ctx.fillStyle = p.heat;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(xSpeckPx, strPlot.py(speckNowMm), 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // --- Bottom pane: speck height y(x_s, t) vs t ---
      const tMax = model.windowT;
      const tracePlot = makePlot(
        botBox,
        {
          min: 0,
          max: tMax,
          ticks: [0, 0.25 * tMax, 0.5 * tMax, 0.75 * tMax, tMax],
          format: (v) => (v === 0 ? '0' : v.toFixed(3)),
          label: L.xAxisTime,
        },
        { min: -3, max: yMaxMm, ticks: [0, 10, 20], format: (v) => v.toFixed(0), label: L.yAxisSpeck },
      );
      drawAxes(ctx, tracePlot, p, { dir });

      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.speckBotTitle, botBox.x + 2, botBox.y - 18);

      // Zero baseline
      ctx.strokeStyle = withAlpha(p.ink2, 0.38);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(botBox.x, tracePlot.py(0));
      ctx.lineTo(botBox.x + botBox.w, tracePlot.py(0));
      ctx.stroke();

      // Faint full preview trace so return to zero is always readable
      ctx.strokeStyle = withAlpha(p.heat, 0.22);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i <= model.nTrace; i++) {
        const sx = tracePlot.px(model.traceT[i]);
        const sy = tracePlot.py(model.traceYmm[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Solid recorded trace up to simT
      ctx.strokeStyle = p.heat;
      ctx.lineWidth = 2.3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= curIdx; i++) {
        const sx = tracePlot.px(model.traceT[i]);
        const sy = tracePlot.py(model.traceYmm[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.lineTo(tracePlot.px(simT), tracePlot.py(speckNowMm));
      ctx.stroke();

      // Current time cursor & dot
      const curX = tracePlot.px(simT);
      ctx.strokeStyle = withAlpha(p.ink2, 0.5);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(curX, botBox.y);
      ctx.lineTo(curX, botBox.y + botBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = p.heat;
      ctx.beginPath();
      ctx.arc(curX, tracePlot.py(speckNowMm), 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // --- Single-pane modes: 'pluck' and 'strike' ---
    const box = insetBox({ x: 0, y: 12, w: vw.w, h: vw.h - 12 }, { l: leftPad, r: 18, t: 34, b: 42 });
    const plot = makePlot(
      box,
      { min: 0, max: L_STR, ticks: [0, 1, 2, 3, 4], format: (v) => v.toFixed(0), label: L.xAxisPos },
      { min: -3, max: yMaxMm, ticks: [0, 5, 10, 15, 20], format: (v) => v.toFixed(0), label: L.yAxisDisp },
    );
    drawAxes(ctx, plot, p, { dir });

    // Title top-left (x = 14) with maxWidth so it never collides with top-right SimShell tools
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(mode === 'pluck' ? L.pluckTitle : L.strikeTitle, 14, 14, Math.max(80, vw.w - 104));

    // Rest line & end walls
    const y0Px = plot.py(0);
    ctx.strokeStyle = withAlpha(p.ink2, 0.38);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(box.x, y0Px);
    ctx.lineTo(box.x + box.w, y0Px);
    ctx.stroke();

    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 2.4;
    for (const wx of [plot.px(0), plot.px(L_STR)]) {
      ctx.beginPath();
      ctx.moveTo(wx, y0Px - 9);
      ctx.lineTo(wx, y0Px + 9);
      ctx.stroke();
    }
    ctx.restore();

    if (mode === 'pluck') {
      const ySum = dalembertSolution(model.triY0, model.v, X_GRID, simT);
      const shift = model.v * simT;

      ctx.save();
      ctx.beginPath();
      ctx.rect(box.x, box.y - 2, box.w, box.h + 4);
      ctx.clip();

      // Translucent blue fill: right-moving half y0(x - v t) / 2
      ctx.fillStyle = withAlpha(p.cold, 0.3);
      ctx.beginPath();
      ctx.moveTo(plot.px(0), y0Px);
      for (let i = 0; i <= GRID_N; i++) {
        ctx.lineTo(plot.px(X_GRID[i]), plot.py(0.5 * model.triY0(X_GRID[i] - shift) * MM));
      }
      ctx.lineTo(plot.px(L_STR), y0Px);
      ctx.closePath();
      ctx.fill();

      // Translucent orange fill: left-moving half y0(x + v t) / 2
      ctx.fillStyle = withAlpha(p.heat, 0.3);
      ctx.beginPath();
      ctx.moveTo(plot.px(0), y0Px);
      for (let i = 0; i <= GRID_N; i++) {
        ctx.lineTo(plot.px(X_GRID[i]), plot.py(0.5 * model.triY0(X_GRID[i] + shift) * MM));
      }
      ctx.lineTo(plot.px(L_STR), y0Px);
      ctx.closePath();
      ctx.fill();

      // Dashed initial triangle y0(x)
      ctx.strokeStyle = withAlpha(p.ink2, 0.45);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (let i = 0; i <= GRID_N; i++) {
        const sx = plot.px(X_GRID[i]);
        const sy = plot.py(model.triY0(X_GRID[i]) * MM);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Bold string sum y(x, t)
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= GRID_N; i++) {
        const sx = plot.px(X_GRID[i]);
        const sy = plot.py(ySum[i] * MM);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Direction arrows on the two halves once moving apart
      if (shift > 0.15) {
        const arrowY = plot.py(Math.min(yMaxMm - 2, h * 0.5 + 2.2));
        const rCx = X_CENTER + shift;
        const lCx = X_CENTER - shift;
        if (rCx < L_STR - 0.35) {
          arrow(ctx, plot.px(rCx - 0.12), arrowY, plot.px(rCx + 0.24), arrowY, { color: p.cold, width: 1.8, head: 7 });
        }
        if (lCx > 0.35) {
          arrow(ctx, plot.px(lCx + 0.12), arrowY, plot.px(lCx - 0.24), arrowY, { color: p.heat, width: 1.8, head: 7 });
        }
      }
      ctx.restore();

      // Compact legend inside top-left of plot box
      ctx.save();
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lx = box.x + 8;
      const ly = box.y + 6;
      ctx.fillStyle = p.ink;
      ctx.fillText(`— ${L.sumLegend}`, lx, ly);
      ctx.fillStyle = p.cold;
      ctx.fillText(`■ ${L.rightLegend}`, lx, ly + 15);
      ctx.fillStyle = p.heat;
      ctx.fillText(`■ ${L.leftLegend}`, lx, ly + 30);
      ctx.fillStyle = p.ink2;
      ctx.fillText(`--- ${L.initLegend}`, lx, ly + 45);
      ctx.restore();
      return;
    }

    // --- 'strike' mode: rectangular velocity strike via dalembertSolution ---
    const zeroY0 = () => 0;
    const yStrike = dalembertSolution(zeroY0, model.v, X_GRID, simT, model.strikeW);
    const shift = model.v * simT;

    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y - 2, box.w, box.h + 4);
    ctx.clip();

    // Highlight initial strike interval [1.6, 2.4] m
    const xA = plot.px(model.strikeA);
    const xB = plot.px(model.strikeB);
    ctx.fillStyle = withAlpha(p.work, 0.1);
    ctx.fillRect(xA, box.y, xB - xA, box.h);

    // Small upward velocity kick arrows along the strike interval
    for (let k = 0; k < 5; k++) {
      const kx = plot.px(model.strikeA + ((k + 0.5) / 5) * (model.strikeB - model.strikeA));
      arrow(ctx, kx, y0Px, kx, y0Px - 16, { color: withAlpha(p.work, 0.7), width: 1.4, head: 5.5 });
    }

    // Dashed ceiling at exact plateau height w0 * l / v
    const platY = plot.py(clamp(model.plateauMm, 0, yMaxMm));
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(box.x, platY);
    ctx.lineTo(box.x + box.w, platY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Translucent fill under the expanding plateau
    ctx.fillStyle = withAlpha(p.cold, 0.18);
    ctx.beginPath();
    ctx.moveTo(plot.px(0), y0Px);
    for (let i = 0; i <= GRID_N; i++) {
      ctx.lineTo(plot.px(X_GRID[i]), plot.py(yStrike[i] * MM));
    }
    ctx.lineTo(plot.px(L_STR), y0Px);
    ctx.closePath();
    ctx.fill();

    // Bold blue string curve
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const sx = plot.px(X_GRID[i]);
      const sy = plot.py(yStrike[i] * MM);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Outward wavefront arrows
    const arrowY = plot.py(Math.min(yMaxMm - 2, model.plateauMm + 2.2));
    const frontR = model.strikeB + shift;
    const frontL = model.strikeA - shift;
    if (frontR < L_STR - 0.18) {
      arrow(ctx, plot.px(frontR - 0.3), arrowY, plot.px(frontR), arrowY, { color: p.cold, width: 1.8, head: 7 });
    }
    if (frontL > 0.18) {
      arrow(ctx, plot.px(frontL + 0.3), arrowY, plot.px(frontL), arrowY, { color: p.cold, width: 1.8, head: 7 });
    }
    ctx.restore();

    // Plateau height label & strike zone label
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      L.plateauLabel(model.plateauMm.toFixed(1)),
      box.x + 8,
      Math.max(box.y + 14, platY - 4),
    );
    ctx.fillStyle = p.work;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.strikeZoneTag, (xA + xB) / 2, box.y + 6);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [model, playing, narrow, props.lang]);

  const stageAspect =
    mode === 'speck' ? (narrow ? 0.84 : 1.46) : narrow ? 1.15 : 1.82;

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(mode, T, h, model.v, model.peakVt)}`}
      canvasRef={canvasRef}
      aspect={stageAspect}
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
            {L.speedReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.v.toFixed(1)}</b> m/s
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
            {L.transverseReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.peakVt.toFixed(2)}</b> m/s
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
            {L.driftReadout}:{' '}
            <bdi class="ltr">
              <b class="q">0.00</b> mm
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
                swatch={m === 'speck' ? 'var(--heat)' : m === 'pluck' ? 'var(--cold)' : 'var(--work)'}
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
            label={L.tensionSlider}
            min={1.0}
            max={16.0}
            step={0.5}
            value={T}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setT(cleanT(v, base.T))}
          />
          <Slider
            label={L.heightSlider}
            min={4}
            max={20}
            step={1}
            value={h}
            format={(v) => `${Math.round(v)}`}
            onChange={(v) => setH(cleanH(v, base.h))}
          />
        </>
      }
    />
  );
}
