/**
 * Wave pulse at a string impedance junction, fixed vs. free end reflection, and quarter-wave
 * impedance matching layer (lesson 11.1, figure fig-11-1a).
 *
 * Physical parameters: uniform tension T = 4.0 N, left density mu1 = 0.01 kg/m
 *   => Z1 = sqrt(T * mu1) = 0.20 kg/s, v1 = sqrt(T / mu1) = 20.0 m/s.
 * For any impedance ratio z = Z2 / Z1 in [0.10, 5.00]:
 *   mu2 = mu1 * z^2, Z2 = Z1 * z, v2 = v1 / z.
 *
 * Modes:
 *   - 'junction': exact piecewise d'Alembert Gaussian pulse hitting x_J = 2.0 m on [0, 4.0] m,
 *     splitting into reflected r*f(2*x_J - x - v1*t) and transmitted t*f(x_J + (x - x_J)*(v1/v2) - v1*t)
 *     with exact displacement and slope continuity at x_J across the full ratio range [0.10, 5.00].
 *   - 'ends': stacked two-lane FDTD (`simulateString`) comparison of a fixed end (wall, r = -1, t = 0)
 *     above a free end (frictionless ring on rod, r = +1, t = 2, peaking at 2A during reflection).
 *   - 'match': stacked two-lane continuous harmonic comparison of a bare junction Z1 -> Z3 (standing-wave
 *     ripple on the left) above a quarter-wave matching section Z2 = sqrt(Z1*Z3) of length L2 = lambda2/4
 *     eliminating the reflection completely (R = 0, T = 100%).
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  impedance,
  junctionCoefficients,
  powerCoefficients,
  simulateString,
  waveSpeed,
} from '~/physics/waves';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type JunctionMode = 'junction' | 'ends' | 'match';
export type JunctionPulseTaskId =
  | 'fixed-vs-free'
  | 'heavy-to-light'
  | 'light-to-heavy'
  | 'quarter-wave-match';

export interface JunctionPulseProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  mode?: JunctionMode;
  zRatio?: number;
  tasks?: JunctionPulseTaskId[];
}

const DEFAULT_FIG_ID = 'fig-11-1a';
const TENSION = 4.0; // N
const MU1 = 0.01; // kg/m
const V1 = waveSpeed(TENSION, MU1); // 20.0 m/s
const Z1 = impedance(TENSION, MU1); // 0.20 kg/s
const MM = 1e3; // m -> mm

// Junction mode geometry
const L_JUNC = 4.0; // m
const X_JUNC = 2.0; // m
const PULSE_A = 0.006; // m (6 mm)
const PULSE_W = 0.16; // m
const PULSE_X0 = 0.65; // m
const DIST_JUNC = 2 * (X_JUNC - PULSE_X0); // 2.70 m total travel in medium 1
const WINDOW_JUNC = DIST_JUNC / V1; // 0.135 s
const GRID_N = 480;
const X_GRID = new Float64Array(GRID_N + 1);
for (let i = 0; i <= GRID_N; i++) X_GRID[i] = (i / GRID_N) * L_JUNC;

// Ends mode FDTD geometry (runs real leapfrog solver via simulateString)
const L_ENDS = 2.0; // m
const ENDS_CELLS = 240;
const ENDS_DX = L_ENDS / ENDS_CELLS;
const ENDS_X0 = 0.7; // m
const ENDS_W = 0.15; // m
const ENDS_DIST = 2.6; // m (0.7 -> 2.0 -> 0.7 m)
const ENDS_DT = (0.5 * ENDS_DX) / V1;
const ENDS_STEPS = Math.round(ENDS_DIST / V1 / ENDS_DT);
const ENDS_SAVE = 4;

// Quarter-wave matching geometry (harmonic wave, lambda1 = 0.80 m)
const MATCH_LAMBDA1 = 0.8; // m
const MATCH_K1 = (2 * Math.PI) / MATCH_LAMBDA1;
const MATCH_A_MM = 4.0; // mm
const MATCH_OMEGA = 2 * Math.PI * 0.9; // rad/s visual animation speed

// Visual slow-motion factors
const TIME_SCALE_JUNC = 0.032;
const TIME_SCALE_ENDS = 0.032;

const MODES: readonly JunctionMode[] = ['junction', 'ends', 'match'];

const STEP_PRESETS: Record<string, { mode: JunctionMode; zRatio: number }> = {
  'fixed-vs-free': { mode: 'ends', zRatio: 2.0 },
  'heavy-to-light': { mode: 'junction', zRatio: 0.5 },
  'light-to-heavy': { mode: 'junction', zRatio: 2.0 },
  'quarter-wave-match': { mode: 'match', zRatio: 3.0 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanMode = (v: unknown, d: JunctionMode): JunctionMode =>
  v === 'junction' || v === 'ends' || v === 'match' ? v : d;

const cleanZRatio = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 20) / 20, 0.1, 5.0) : d;

const initialPhaseFor = (m: JunctionMode): number =>
  m === 'junction' ? 0.72 : m === 'ends' ? 0.72 : 0.15;

function formatSigned(v: number): string {
  if (Math.abs(v) < 5e-4) return '0.000';
  return v > 0 ? `+${v.toFixed(3)}` : `−${Math.abs(v).toFixed(3)}`;
}

const TEXT = {
  en: {
    task: {
      'fixed-vs-free':
        'Switch to Fixed vs. free end: the wall inverts the pulse (r = −1), while the free ring swings to 2A and sends it back upright (r = +1).',
      'heavy-to-light':
        'Set Z₂/Z₁ = 0.50 (heavy → light): the reflection stays upright (r = +0.333) and the transmitted pulse grows taller (t = 1.333) and wider.',
      'light-to-heavy':
        'Set Z₂/Z₁ = 2.00 (light → heavy): the reflection inverts (r = −0.333) while the transmitted pulse shrinks (t = 0.667) and compresses.',
      'quarter-wave-match':
        'Switch to Quarter-wave match at Z₃/Z₁ = 3.00: inserting a λ₂/4 layer of impedance √(Z₁Z₃) cancels the standing-wave ripple (R = 0, T = 100%).',
    } satisfies Record<JunctionPulseTaskId, string>,
    label:
      'Live figure: wave pulse reflecting and transmitting at an impedance junction, fixed versus free string ends, and quarter-wave impedance matching.',
    benchTitle: 'Impedance junction bench',
    modeName: {
      junction: 'Junction',
      ends: 'Fixed vs. free end',
      match: 'Quarter-wave match',
    } satisfies Record<JunctionMode, string>,
    ratioSlider: 'impedance ratio Z₂ / Z₁',
    ratioSliderMatch: 'impedance step Z₃ / Z₁',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    rReadout: 'reflection r',
    tReadout: 'transmission t',
    RReadout: 'reflected power R',
    TReadout: 'transmitted power T',
    bareSuffix: ' (bare step)',
    xAxisPos: 'position x (m)',
    yAxisDisp: 'y (mm)',
    juncTitle: (z: number) =>
      Math.abs(z - 1) < 0.005
        ? 'Matched junction (Z₂ / Z₁ = 1.00 — no reflection)'
        : z < 1
          ? `Heavy → light junction (Z₂ / Z₁ = ${z.toFixed(2)}, v₂ > v₁)`
          : `Light → heavy junction (Z₂ / Z₁ = ${z.toFixed(2)}, v₂ < v₁)`,
    heavyTag: 'heavier',
    lightTag: 'lighter',
    fixedTitle: 'Fixed end (Z₂ → ∞): r = −1, t = 0 — inverted echo',
    freeTitle: 'Free end (Z₂ → 0): r = +1, t = 2 — upright echo, ring peaks at 2A',
    bareTitle: (z: number, R: number) =>
      `Bare step Z₁ → Z₃ (Z₃/Z₁ = ${z.toFixed(2)}): standing ripple, R = ${(R * 100).toFixed(1)}%`,
    matchTitle: (z: number) =>
      `Quarter-wave layer Z₂ = √(Z₁Z₃) = ${Math.sqrt(z).toFixed(2)} Z₁, L₂ = λ₂/4: R = 0%, T = 100%`,
    layerTag: 'λ₂/4',
    describe: (mode: JunctionMode, z: number, r: number, t: number, R: number, T: number) =>
      `Mode ${mode}, impedance ratio Z₂/Z₁ = ${z.toFixed(2)}: reflection r = ${formatSigned(r)}, transmission t = ${t.toFixed(3)}, reflected power R = ${R.toFixed(3)}, transmitted power T = ${T.toFixed(3)}.`,
  },
  he: {
    task: {
      'fixed-vs-free': `עברו אל קצה קבוע מול קצה חופשי: הקיר הופך את הפולס (${iso('r = −1')}), בעוד הטבעת החופשית עולה עד ${iso('2A')} ומחזירה אותו זקוף (${iso('r = +1')}).`,
      'heavy-to-light': `קבעו ${iso('Z₂/Z₁ = 0.50')} (כבד ← קל): הפולס המוחזר נשאר זקוף (${iso('r = +0.333')}) והפולס המועבר גבוה יותר (${iso('t = 1.333')}) ורחב יותר.`,
      'light-to-heavy': `קבעו ${iso('Z₂/Z₁ = 2.00')} (קל ← כבד): הפולס המוחזר מתהפך (${iso('r = −0.333')}) והפולס המועבר נמוך יותר (${iso('t = 0.667')}) ומתכווץ.`,
      'quarter-wave-match': `עברו אל שכבת רבע אורך גל ב־${iso('Z₃/Z₁ = 3.00')}: הוספת שכבה באורך ${iso('λ₂/4')} ובעכבה ${iso('√(Z₁Z₃)')} מבטלת את הגל העומד (${iso('R = 0, T = 100%')}).`,
    } satisfies Record<JunctionPulseTaskId, string>,
    label:
      'איור חי: פולס גל הפוגע בצומת בין שני מיתרים בעלי עכבה שונה, השוואה בין קצה קבוע לקצה חופשי, ותיאום עכבות באמצעות שכבת רבע אורך גל.',
    benchTitle: 'עמדת ניסוי לצומת עכבות',
    modeName: {
      junction: 'צומת',
      ends: 'קצה קבוע מול חופשי',
      match: 'שכבת רבע אורך גל',
    } satisfies Record<JunctionMode, string>,
    ratioSlider: `יחס עכבות ${iso('Z₂ / Z₁')}`,
    ratioSliderMatch: `מדרגת עכבה ${iso('Z₃ / Z₁')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    rReadout: `מקדם החזרה ${iso('r')}`,
    tReadout: `מקדם העברה ${iso('t')}`,
    RReadout: `הספק מוחזר ${iso('R')}`,
    TReadout: `הספק מועבר ${iso('T')}`,
    bareSuffix: ' (ללא שכבה)',
    xAxisPos: `מיקום ${iso('x (m)')}`,
    yAxisDisp: iso('y (mm)'),
    juncTitle: (z: number) =>
      Math.abs(z - 1) < 0.005
        ? `תיאום עכבות מלא (${iso('Z₂ / Z₁ = 1.00')} — ללא החזרה)`
        : z < 1
          ? `צומת כבד ← קל (${iso(`Z₂ / Z₁ = ${z.toFixed(2)}, v₂ > v₁`)})`
          : `צומת קל ← כבד (${iso(`Z₂ / Z₁ = ${z.toFixed(2)}, v₂ < v₁`)})`,
    heavyTag: 'כבד יותר',
    lightTag: 'קל יותר',
    fixedTitle: `קצה קבוע (${iso('Z₂ → ∞')}): ${iso('r = −1, t = 0')} — החזרה הפוכה`,
    freeTitle: `קצה חופשי (${iso('Z₂ → 0')}): ${iso('r = +1, t = 2')} — החזרה זקופה, הטבעת מגיעה ל־${iso('2A')}`,
    bareTitle: (z: number, R: number) =>
      `מדרגת עכבה חשופה ${iso(`Z₃/Z₁ = ${z.toFixed(2)}`)}: גל עומד חלקי, ${iso(`R = ${(R * 100).toFixed(1)}%`)}`,
    matchTitle: (z: number) =>
      `שכבת רבע אורך גל ${iso(`Z₂ = ${Math.sqrt(z).toFixed(2)} Z₁, L₂ = λ₂/4`)}: ${iso('R = 0%, T = 100%')}`,
    layerTag: iso('λ₂/4'),
    describe: (mode: JunctionMode, z: number, r: number, t: number, R: number, T: number) =>
      `מצב ${mode === 'junction' ? 'צומת' : mode === 'ends' ? 'קצה קבוע מול קצה חופשי' : 'שכבת רבע אורך גל'}, יחס עכבות ${iso(`Z₂/Z₁ = ${z.toFixed(2)}`)}: מקדם החזרה ${iso(`r = ${formatSigned(r)}`)}, מקדם העברה ${iso(`t = ${t.toFixed(3)}`)}, הספק מוחזר ${iso(`R = ${R.toFixed(3)}`)}, הספק מועבר ${iso(`T = ${T.toFixed(3)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function JunctionPulse(props: JunctionPulseProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    mode: cleanMode(props.mode, 'junction'),
    zRatio: cleanZRatio(props.zRatio, 0.5),
  };

  const [mode, setMode] = useState<JunctionMode>(base.mode);
  const [zRatio, setZRatio] = useState<number>(base.zRatio);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);
  const phaseFracRef = useRef<number>(initialPhaseFor(base.mode));

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is JunctionPulseTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextMode = st.mode !== undefined ? cleanMode(st.mode, base.mode) : preset?.mode;
        const rawZ = st.zRatio ?? st.ratio;
        const nextZ = typeof rawZ === 'number' ? cleanZRatio(rawZ, base.zRatio) : preset?.zRatio;
        if (nextMode !== undefined) {
          setMode(nextMode);
          tAnchorRef.current = lastRawTRef.current;
          phaseFracRef.current = initialPhaseFor(nextMode);
        }
        if (nextZ !== undefined) setZRatio(nextZ);
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  // Precompute the fixed vs. free end FDTD evolution once using simulateString
  const endsSim = useMemo(() => {
    const y0 = new Float64Array(ENDS_CELLS + 1);
    const v0 = new Float64Array(ENDS_CELLS + 1);
    for (let i = 0; i <= ENDS_CELLS; i++) {
      const x = i * ENDS_DX;
      const u = (x - ENDS_X0) / ENDS_W;
      const g = PULSE_A * Math.exp(-u * u);
      const slope = ((-2 * (x - ENDS_X0)) / (ENDS_W * ENDS_W)) * g;
      y0[i] = g;
      v0[i] = -V1 * slope;
    }
    const fixed = simulateString({
      y0,
      v0,
      dx: ENDS_DX,
      dt: ENDS_DT,
      tension: TENSION,
      mu: MU1,
      nSteps: ENDS_STEPS,
      boundary: ['free', 'fixed'],
      saveEvery: ENDS_SAVE,
    });
    const free = simulateString({
      y0,
      v0,
      dx: ENDS_DX,
      dt: ENDS_DT,
      tension: TENSION,
      mu: MU1,
      nSteps: ENDS_STEPS,
      boundary: ['free', 'free'],
      saveEvery: ENDS_SAVE,
    });
    return { fixed, free, windowT: fixed.times[fixed.times.length - 1] };
  }, []);

  // Exact physics for current zRatio
  const physics = useMemo(() => {
    const mu2 = MU1 * zRatio * zRatio;
    const z2 = impedance(TENSION, mu2);
    const v2 = waveSpeed(TENSION, mu2);
    const { r, t } = junctionCoefficients(Z1, z2);
    const { R, T } = powerCoefficients(Z1, z2);
    // Guarantee R + T display sums to 1.000 to the last printed digit
    const rDisp = Math.round(R * 1000) / 1000;
    const tDisp = Math.round((1 - rDisp) * 1000) / 1000;
    return { mu2, z2, v2, r, t, R, T, rDisp, tDisp };
  }, [zRatio]);

  useEffect(() => {
    setLive(L.describe(mode, zRatio, physics.r, physics.t, physics.rDisp, physics.tDisp));
    const t = props.tasks;
    if (t?.includes('fixed-vs-free') && mode === 'ends') {
      markTask(`${figId}:fixed-vs-free`);
    }
    if (t?.includes('heavy-to-light') && mode === 'junction' && zRatio <= 0.55) {
      markTask(`${figId}:heavy-to-light`);
    }
    if (t?.includes('light-to-heavy') && mode === 'junction' && zRatio >= 1.95) {
      markTask(`${figId}:light-to-heavy`);
    }
    if (t?.includes('quarter-wave-match') && mode === 'match') {
      markTask(`${figId}:quarter-wave-match`);
    }
  }, [mode, zRatio, physics.r, physics.t, physics.rDisp, physics.tDisp]);

  const handleSelectMode = (next: JunctionMode) => {
    setMode(next);
    tAnchorRef.current = lastRawTRef.current;
    phaseFracRef.current = initialPhaseFor(next);
  };

  const handleReset = () => {
    setMode(base.mode);
    setZRatio(base.zRatio);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    phaseFracRef.current = initialPhaseFor(base.mode);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsedWall = Math.max(0, t - tAnchorRef.current);
    const leftPad = narrow ? 46 : 52;

    if (mode === 'junction') {
      const simT = (elapsedWall * TIME_SCALE_JUNC + phaseFracRef.current * WINDOW_JUNC) % WINDOW_JUNC;
      const box = insetBox({ x: 0, y: 12, w: vw.w, h: vw.h - 12 }, { l: leftPad, r: 16, t: 34, b: 42 });
      const plot = makePlot(
        box,
        { min: 0, max: L_JUNC, ticks: [0, 1, 2, 3, 4], format: (v) => v.toFixed(0), label: L.xAxisPos },
        { min: -9, max: 13, ticks: [-6, 0, 6, 12], format: (v) => v.toFixed(0), label: L.yAxisDisp },
      );
      drawAxes(ctx, plot, p, { dir });

      // Title top-left with maxWidth clear of top-right SimShell tools
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.juncTitle(zRatio), 14, 14, Math.max(80, vw.w - 104));

      const xJpx = plot.px(X_JUNC);
      const y0Px = plot.py(0);

      // Softly shade the heavier side
      if (Math.abs(zRatio - 1) >= 0.005) {
        const heavyAlpha = clamp(0.06 + 0.07 * Math.abs(Math.log10(zRatio)), 0.06, 0.14);
        ctx.fillStyle = withAlpha(p.ink2, heavyAlpha);
        if (zRatio > 1) {
          ctx.fillRect(xJpx, box.y, box.x + box.w - xJpx, box.h);
        } else {
          ctx.fillRect(box.x, box.y, xJpx - box.x, box.h);
        }
      }

      // Dotted amplitude reference lines at +-A (6 mm) and +2A (12 mm)
      ctx.strokeStyle = withAlpha(p.ink2, 0.25);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      for (const lvl of [-6, 6, 12]) {
        const ly = plot.py(lvl);
        ctx.beginPath();
        ctx.moveTo(box.x, ly);
        ctx.lineTo(box.x + box.w, ly);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Zero rest line
      ctx.strokeStyle = withAlpha(p.ink2, 0.4);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(box.x, y0Px);
      ctx.lineTo(box.x + box.w, y0Px);
      ctx.stroke();

      // Vertical junction line at x_J = 2.0 m
      ctx.strokeStyle = withAlpha(p.ink, 0.55);
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(xJpx, box.y);
      ctx.lineTo(xJpx, box.y + box.h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Exact piecewise d'Alembert Gaussian pulse
      const gauss = (s: number) => {
        const u = (s - PULSE_X0) / PULSE_W;
        return PULSE_A * Math.exp(-u * u);
      };
      const v1t = V1 * simT;
      const vRatio = V1 / physics.v2; // equals zRatio

      ctx.save();
      ctx.beginPath();
      ctx.rect(box.x, box.y - 2, box.w, box.h + 4);
      ctx.clip();

      // Draw medium 1 (x <= x_J) and medium 2 (x >= x_J) with slightly heavier stroke on heavier medium
      const wLeft = zRatio < 0.995 ? 2.9 : 2.1;
      const wRight = zRatio > 1.005 ? 2.9 : 2.1;

      // Left string segment
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = wLeft;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= GRID_N; i++) {
        const x = X_GRID[i];
        if (x > X_JUNC) break;
        const yMm = (gauss(x - v1t) + physics.r * gauss(2 * X_JUNC - x - v1t)) * MM;
        const sx = plot.px(x);
        const sy = plot.py(yMm);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Right string segment
      ctx.strokeStyle = p.heat;
      ctx.lineWidth = wRight;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let startedRight = false;
      for (let i = 0; i <= GRID_N; i++) {
        const x = X_GRID[i];
        if (x < X_JUNC) continue;
        const yMm = physics.t * gauss(X_JUNC + (x - X_JUNC) * vRatio - v1t) * MM;
        const sx = plot.px(x);
        const sy = plot.py(yMm);
        if (!startedRight) {
          ctx.moveTo(sx, sy);
          startedRight = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      ctx.stroke();

      // Junction bead marker
      const yJuncMm = physics.t * gauss(X_JUNC - v1t) * MM;
      ctx.fillStyle = p.ink;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(xJpx, plot.py(yJuncMm), 4.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Motion arrows on incident, reflected, and transmitted pulses
      const incCx = PULSE_X0 + v1t;
      if (incCx > 0.25 && incCx < X_JUNC - 0.22) {
        const ay = plot.py(8.4);
        arrow(ctx, plot.px(incCx - 0.14), ay, plot.px(incCx + 0.18), ay, { color: p.cold, width: 1.7, head: 6.5 });
      }
      const refCx = 2 * X_JUNC - PULSE_X0 - v1t;
      if (refCx > 0.28 && refCx < X_JUNC - 0.22 && Math.abs(physics.r) > 0.05) {
        const peakY = physics.r * 6.0;
        const ay = plot.py(peakY >= 0 ? Math.min(11.5, peakY + 2.2) : Math.max(-7.6, peakY - 2.2));
        arrow(ctx, plot.px(refCx + 0.16), ay, plot.px(refCx - 0.16), ay, { color: p.cold, width: 1.7, head: 6.5 });
      }
      const trCx = X_JUNC + (v1t - (X_JUNC - PULSE_X0)) / vRatio;
      if (trCx > X_JUNC + 0.18 && trCx < L_JUNC - 0.22 && physics.t > 0.08) {
        const ay = plot.py(Math.min(11.6, physics.t * 6.0 + 2.0));
        arrow(ctx, plot.px(trCx - 0.14), ay, plot.px(trCx + 0.18), ay, { color: p.heat, width: 1.7, head: 6.5 });
      }
      ctx.restore();

      // Medium badges in top corners of each half
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.textBaseline = 'top';
      ctx.direction = dir;
      ctx.fillStyle = p.cold;
      ctx.textAlign = 'left';
      const leftTag =
        zRatio < 0.995 ? `${iso('Z₁')} (${L.heavyTag})` : zRatio > 1.005 ? `${iso('Z₁')} (${L.lightTag})` : iso('Z₁');
      ctx.fillText(leftTag, box.x + 8, box.y + 6, Math.max(40, xJpx - box.x - 16));

      ctx.fillStyle = p.heat;
      ctx.textAlign = 'left';
      const rightTag =
        zRatio > 1.005
          ? `${iso(`Z₂ = ${zRatio.toFixed(2)} Z₁`)} (${L.heavyTag})`
          : zRatio < 0.995
            ? `${iso(`Z₂ = ${zRatio.toFixed(2)} Z₁`)} (${L.lightTag})`
            : iso('Z₂ = Z₁');
      ctx.fillText(rightTag, xJpx + 8, box.y + 6, Math.max(40, box.x + box.w - xJpx - 16));
      ctx.restore();
      return;
    }

    if (mode === 'ends') {
      // Stacked two-lane view: Fixed end (top) vs. Free end (bottom) driven by simulateString
      const simT = (elapsedWall * TIME_SCALE_ENDS + phaseFracRef.current * endsSim.windowT) % endsSim.windowT;
      const nFrames = endsSim.fixed.times.length;
      const fracIdx = clamp((simT / endsSim.windowT) * (nFrames - 1), 0, nFrames - 1);
      const i0 = Math.floor(fracIdx);
      const i1 = Math.min(nFrames - 1, i0 + 1);
      const alpha = fracIdx - i0;

      const splitY = vw.h * 0.5;
      const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 22, t: 26, b: 22 });
      const botBox = insetBox({ x: 0, y: splitY + 2, w: vw.w, h: vw.h - splitY - 2 }, { l: leftPad, r: 22, t: 24, b: 40 });

      const lanes = [
        {
          box: topBox,
          run: endsSim.fixed,
          color: p.cold,
          title: L.fixedTitle,
          isFixed: true,
          showXLabel: false,
        },
        {
          box: botBox,
          run: endsSim.free,
          color: p.heat,
          title: L.freeTitle,
          isFixed: false,
          showXLabel: true,
        },
      ] as const;

      for (const lane of lanes) {
        const plot = makePlot(
          lane.box,
          {
            min: 0,
            max: L_ENDS,
            ticks: [0, 0.5, 1.0, 1.5, 2.0],
            format: (v) => (v === 0 || v === 1 || v === 2 ? v.toFixed(0) : v.toFixed(1)),
            label: lane.showXLabel ? L.xAxisPos : undefined,
          },
          { min: -8.5, max: 13.5, ticks: [-6, 0, 6, 12], format: (v) => v.toFixed(0), label: L.yAxisDisp },
        );
        drawAxes(ctx, plot, p, { dir });

        // Lane title
        ctx.save();
        ctx.font = `600 10.5px ${p.fontUi}`;
        ctx.fillStyle = p.ink2;
        ctx.direction = dir;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const titleMaxW = lane.isFixed ? Math.max(80, vw.w - 104) : Math.max(80, vw.w - 28);
        ctx.fillText(lane.title, lane.isFixed ? 14 : lane.box.x + 2, lane.isFixed ? 10 : lane.box.y - 18, titleMaxW);

        // Dotted guide lines at -A, +A, +2A
        ctx.strokeStyle = withAlpha(p.ink2, 0.25);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        for (const lvl of [-6, 6, 12]) {
          const ly = plot.py(lvl);
          ctx.beginPath();
          ctx.moveTo(lane.box.x, ly);
          ctx.lineTo(lane.box.x + lane.box.w, ly);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Zero rest line
        const y0Px = plot.py(0);
        ctx.strokeStyle = withAlpha(p.ink2, 0.4);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(lane.box.x, y0Px);
        ctx.lineTo(lane.box.x + lane.box.w, y0Px);
        ctx.stroke();

        // Right boundary visual: rigid hatched wall (fixed) or frictionless vertical rod (free)
        const xEndPx = plot.px(L_ENDS);
        if (lane.isFixed) {
          ctx.strokeStyle = p.ink;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(xEndPx, lane.box.y + 2);
          ctx.lineTo(xEndPx, lane.box.y + lane.box.h - 2);
          ctx.stroke();
          // Hatch ticks
          ctx.lineWidth = 1.1;
          ctx.strokeStyle = withAlpha(p.ink2, 0.65);
          for (let hy = lane.box.y + 6; hy < lane.box.y + lane.box.h - 4; hy += 8) {
            ctx.beginPath();
            ctx.moveTo(xEndPx, hy);
            ctx.lineTo(xEndPx + 6, hy - 5);
            ctx.stroke();
          }
        } else {
          // Vertical frictionless guide rod
          ctx.strokeStyle = withAlpha(p.ink2, 0.7);
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(xEndPx, lane.box.y + 2);
          ctx.lineTo(xEndPx, lane.box.y + lane.box.h - 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Interpolated string waveform from simulateString
        const snap0 = lane.run.y[i0];
        const snap1 = lane.run.y[i1];
        ctx.save();
        ctx.beginPath();
        ctx.rect(lane.box.x, lane.box.y - 2, lane.box.w + 2, lane.box.h + 4);
        ctx.clip();
        ctx.strokeStyle = lane.color;
        ctx.lineWidth = 2.3;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i <= ENDS_CELLS; i++) {
          const yVal = (snap0[i] * (1 - alpha) + snap1[i] * alpha) * MM;
          const sx = plot.px(lane.run.x[i]);
          const sy = plot.py(yVal);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
        ctx.restore();

        // End bead (solid pin for fixed, hollow ring for free)
        const endYMm = (snap0[ENDS_CELLS] * (1 - alpha) + snap1[ENDS_CELLS] * alpha) * MM;
        const endYPx = plot.py(endYMm);
        ctx.beginPath();
        ctx.arc(xEndPx, endYPx, lane.isFixed ? 4.4 : 5.4, 0, Math.PI * 2);
        if (lane.isFixed) {
          ctx.fillStyle = p.ink;
          ctx.fill();
        } else {
          ctx.fillStyle = p.paper;
          ctx.fill();
          ctx.strokeStyle = p.heat;
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
        ctx.restore();
      }
      return;
    }

    // --- 'match' mode: Bare step (top) vs. Quarter-wave matching layer (bottom) ---
    const phase = elapsedWall * MATCH_OMEGA + phaseFracRef.current * 2 * Math.PI;
    const z3 = zRatio; // Z3 / Z1
    const sqrtZ = Math.sqrt(z3);
    const k1 = MATCH_K1;
    const k2 = k1 * sqrtZ;
    const k3 = k1 * z3;
    const L2 = MATCH_LAMBDA1 / (4 * sqrtZ); // exact quarter wavelength in matching layer
    const cPlus = 0.5 * (1 + 1 / sqrtZ);
    const cMinus = 0.5 * (1 - 1 / sqrtZ);

    const splitY = vw.h * 0.5;
    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 16, t: 26, b: 22 });
    const botBox = insetBox({ x: 0, y: splitY + 2, w: vw.w, h: vw.h - splitY - 2 }, { l: leftPad, r: 16, t: 24, b: 40 });
    const ySpan = Math.max(8.5, Math.ceil((MATCH_A_MM * Math.max(1 + Math.abs(physics.r), physics.t, 1 / sqrtZ) + 1.5) / 2) * 2);
    const yTicks = [-Math.round(ySpan / 2), 0, Math.round(ySpan / 2)];

    // Top lane: bare step Z1 -> Z3
    const barePlot = makePlot(
      topBox,
      { min: 0, max: L_JUNC, ticks: [0, 1, 2, 3, 4], format: (v) => v.toFixed(0) },
      { min: -ySpan, max: ySpan, ticks: yTicks, format: (v) => v.toFixed(0), label: L.yAxisDisp },
    );
    drawAxes(ctx, barePlot, p, { dir });

    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.bareTitle(z3, physics.R), 14, 10, Math.max(80, vw.w - 104));

    const xJTop = barePlot.px(X_JUNC);
    if (Math.abs(z3 - 1) >= 0.005) {
      ctx.fillStyle = withAlpha(p.ink2, 0.09);
      if (z3 > 1) ctx.fillRect(xJTop, topBox.y, topBox.x + topBox.w - xJTop, topBox.h);
      else ctx.fillRect(topBox.x, topBox.y, xJTop - topBox.x, topBox.h);
    }

    // Rest line & junction line
    ctx.strokeStyle = withAlpha(p.ink2, 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topBox.x, barePlot.py(0));
    ctx.lineTo(topBox.x + topBox.w, barePlot.py(0));
    ctx.stroke();

    ctx.strokeStyle = withAlpha(p.ink, 0.55);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xJTop, topBox.y);
    ctx.lineTo(xJTop, topBox.y + topBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x, topBox.y - 2, topBox.w, topBox.h + 4);
    ctx.clip();

    // Translucent standing-wave envelope on left of bare step (highlights ripple from reflection)
    ctx.fillStyle = withAlpha(p.cold, 0.13);
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const x = X_GRID[i];
      if (x > X_JUNC) break;
      const env = MATCH_A_MM * Math.sqrt(1 + physics.r * physics.r + 2 * physics.r * Math.cos(2 * k1 * (x - X_JUNC)));
      const sx = barePlot.px(x);
      const sy = barePlot.py(env);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    for (let i = GRID_N; i >= 0; i--) {
      const x = X_GRID[i];
      if (x > X_JUNC) continue;
      const env = MATCH_A_MM * Math.sqrt(1 + physics.r * physics.r + 2 * physics.r * Math.cos(2 * k1 * (x - X_JUNC)));
      ctx.lineTo(barePlot.px(x), barePlot.py(-env));
    }
    ctx.closePath();
    ctx.fill();

    // Bare waveform
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const x = X_GRID[i];
      const yMm =
        x < X_JUNC
          ? MATCH_A_MM * (Math.cos(k1 * (x - X_JUNC) - phase) + physics.r * Math.cos(-k1 * (x - X_JUNC) - phase))
          : physics.t * MATCH_A_MM * Math.cos(k3 * (x - X_JUNC) - phase);
      const sx = barePlot.px(x);
      const sy = barePlot.py(yMm);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();
    ctx.restore();

    // Bottom lane: quarter-wave matching section Z1 -> Z2 (L2 = lambda2/4) -> Z3
    const matchPlot = makePlot(
      botBox,
      { min: 0, max: L_JUNC, ticks: [0, 1, 2, 3, 4], format: (v) => v.toFixed(0), label: L.xAxisPos },
      { min: -ySpan, max: ySpan, ticks: yTicks, format: (v) => v.toFixed(0), label: L.yAxisDisp },
    );
    drawAxes(ctx, matchPlot, p, { dir });

    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.work;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.matchTitle(z3), botBox.x + 2, botBox.y - 18, Math.max(80, vw.w - 28));

    const xJBot = matchPlot.px(X_JUNC);
    const xL2End = Math.min(L_JUNC, X_JUNC + L2);
    const xL2Px = matchPlot.px(xL2End);

    // Medium shading + green quarter-wave matching layer
    if (Math.abs(z3 - 1) >= 0.005) {
      ctx.fillStyle = withAlpha(p.ink2, 0.09);
      if (z3 > 1) ctx.fillRect(xL2Px, botBox.y, botBox.x + botBox.w - xL2Px, botBox.h);
      else ctx.fillRect(botBox.x, botBox.y, xJBot - botBox.x, botBox.h);
    }
    ctx.fillStyle = withAlpha(p.work, 0.22);
    ctx.fillRect(xJBot, botBox.y, Math.max(2, xL2Px - xJBot), botBox.h);

    // Flat +-A travelling-wave envelope on left (proves zero standing-wave ripple!)
    ctx.fillStyle = withAlpha(p.work, 0.1);
    const yEnvTop = matchPlot.py(MATCH_A_MM);
    const yEnvBot = matchPlot.py(-MATCH_A_MM);
    ctx.fillRect(botBox.x, yEnvTop, xJBot - botBox.x, yEnvBot - yEnvTop);

    // Rest line & layer interface lines
    ctx.strokeStyle = withAlpha(p.ink2, 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(botBox.x, matchPlot.py(0));
    ctx.lineTo(botBox.x + botBox.w, matchPlot.py(0));
    ctx.stroke();

    ctx.strokeStyle = withAlpha(p.work, 0.85);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    for (const bx of [xJBot, xL2Px]) {
      ctx.beginPath();
      ctx.moveTo(bx, botBox.y);
      ctx.lineTo(bx, botBox.y + botBox.h);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Exact 3-region matched waveform (R = 0 on left, T = 100% on right)
    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const x = X_GRID[i];
      let yMm: number;
      if (x < X_JUNC) {
        yMm = MATCH_A_MM * Math.cos(k1 * (x - X_JUNC) - phase);
      } else if (x <= X_JUNC + L2) {
        const dx2 = x - X_JUNC;
        yMm = MATCH_A_MM * (cPlus * Math.cos(k2 * dx2 - phase) + cMinus * Math.cos(-k2 * dx2 - phase));
      } else {
        yMm = -(MATCH_A_MM / sqrtZ) * Math.sin(k3 * (x - X_JUNC - L2) - phase);
      }
      const sx = matchPlot.px(x);
      const sy = matchPlot.py(yMm);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Small λ₂/4 tag above matching layer
    ctx.font = `700 10px ${p.fontUi}`;
    ctx.fillStyle = p.work;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.layerTag, Math.min(botBox.x + botBox.w - 16, (xJBot + xL2Px) / 2), botBox.y + 4);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [mode, zRatio, playing, narrow, props.lang]);

  const stageAspect = mode === 'junction' ? (narrow ? 1.15 : 1.78) : narrow ? 0.84 : 1.44;

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.benchTitle}: ${L.label} ${L.describe(mode, zRatio, physics.r, physics.t, physics.rDisp, physics.tDisp)}`}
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
                background: 'var(--heat)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.rReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{formatSigned(physics.r)}</b>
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
            {L.tReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{physics.t.toFixed(3)}</b>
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
            {L.RReadout}
            {mode === 'match' ? L.bareSuffix : ''}:{' '}
            <bdi class="ltr">
              <b class="q">{physics.rDisp.toFixed(3)}</b>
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
            {L.TReadout}
            {mode === 'match' ? L.bareSuffix : ''}:{' '}
            <bdi class="ltr">
              <b class="q">{physics.tDisp.toFixed(3)}</b>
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
                swatch={m === 'junction' ? 'var(--cold)' : m === 'ends' ? 'var(--heat)' : 'var(--work)'}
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
            label={mode === 'match' ? L.ratioSliderMatch : L.ratioSlider}
            min={0.1}
            max={5.0}
            step={0.05}
            value={zRatio}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setZRatio(cleanZRatio(v, base.zRatio))}
          />
        </>
      }
    />
  );
}
