/**
 * Two coupled oscillators: animated physical bench, displacement traces x1(t) and x2(t),
 * and live site-vs-mode energy bars (lesson 6.1, figure fig-6-1a).
 *
 * Fixed physical parameters: m = 0.5 kg, k = 8.0 N/m (omega0 = sqrt(k/m) = 4.00 rad/s).
 * Top strip: rigid walls, grey anchor springs, green coupling spring, blue mass 1 and orange mass 2.
 * Bottom-left: x1(t) (blue) and x2(t) (orange) over one exchange period (or 6 T0 for pure modes).
 * Bottom-right: site energies E1, E2 vs modal energies Es, Ea under a dashed E_tot ceiling.
 * Steps may set { start, kcRatio }.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  evolveState,
  exchangeTime,
  modalEnergies,
  normalModeSolve,
  siteEnergies,
  twoMassMatrices,
} from '~/physics/coupled';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type StartMode = 'one' | 'sym' | 'anti';
export type CoupledPendulumsTaskId = 'start-one' | 'sym-mode' | 'anti-mode' | 'site-vs-mode';

export interface CoupledPendulumsProps {
  id: string;
  lang: Lang;
  start?: StartMode;
  kcRatio?: number;
  tasks?: CoupledPendulumsTaskId[];
}

const M = 0.5;
const K = 8.0;
const OMEGA0 = Math.sqrt(K / M); // 4.00 rad/s
const T0 = (2 * Math.PI) / OMEGA0;
const WORLD_WALL = 0.95;
const WORLD_REST = 0.52;

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanStart = (v: unknown, d: StartMode): StartMode =>
  v === 'one' || v === 'sym' || v === 'anti' ? v : d;

const cleanKcRatio = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, 0.02, 1.0) : d;

const STEP_PRESETS: Record<string, { start: StartMode; kcRatio: number }> = {
  'start-one': { start: 'one', kcRatio: 0.05 },
  'sym-mode': { start: 'sym', kcRatio: 0.15 },
  'anti-mode': { start: 'anti', kcRatio: 0.15 },
  'site-vs-mode': { start: 'one', kcRatio: 0.05 },
};

function initialPositions(start: StartMode): [number, number] {
  if (start === 'sym') return [0.25, 0.25];
  if (start === 'anti') return [0.25, -0.25];
  return [0.28, 0.0];
}

const TEXT = {
  en: {
    task: {
      'start-one': 'Start mass 1 alone at weak coupling (k_c/k = 0.05) and watch energy swap completely between sites.',
      'sym-mode': 'Launch the symmetric normal mode and confirm the coupling spring keeps its rest length.',
      'anti-mode': 'Launch the antisymmetric normal mode and note its higher frequency ω_a > ω_s.',
      'site-vs-mode': 'Compare site energies (E₁, E₂) sloshing against modal energies (E_s, E_a) standing still.',
    } satisfies Record<CoupledPendulumsTaskId, string>,
    label: 'Live figure: two coupled masses between rigid walls above displacement traces x₁(t), x₂(t) and site-versus-mode energy bars.',
    benchTitle: 'coupled oscillators',
    startOne: 'Mass 1 only',
    startSym: 'Symmetric',
    startAnti: 'Antisymmetric',
    kcLabel: 'coupling ratio k_c / k',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    omegaS: 'ω_s',
    omegaA: 'ω_a',
    tEx: 'T_ex',
    splitRatio: 'Δω / ω₀',
    timeAxis: 'time t (s)',
    dispAxis: 'x (m)',
    energyAxis: 'energy (J)',
    sitesFull: 'site energy',
    modesFull: 'mode energy',
    sitesShort: 'sites',
    modesShort: 'modes',
    describe: (start: StartMode, kcRatio: number, ws: number, wa: number, tex: number) =>
      `Initial state ${start}, k_c/k = ${kcRatio.toFixed(2)}: symmetric mode ${ws.toFixed(2)} rad/s, antisymmetric mode ${wa.toFixed(2)} rad/s, exchange period ${tex.toFixed(1)} s.`,
  },
  he: {
    task: {
      'start-one': `התחילו ממסה 1 בלבד בצימוד חלש (${iso('k_c/k = 0.05')}) וצפו באנרגיה עוברת במלואה בין האתרים.`,
      'sym-mode': 'הפעילו את האופן הנורמלי הסימטרי וודאו שקפיץ הצימוד שומר על אורכו הרפוי.',
      'anti-mode': `הפעילו את האופן הנורמלי האנטי-סימטרי ושימו לב שתדירותו גבוהה יותר (${iso('ω_a > ω_s')}).`,
      'site-vs-mode': `השוו בין אנרגיית אתרים (${iso('E₁, E₂')}) שמתנדנדת לבין אנרגיית אופנים (${iso('E_s, E_a')}) שנשארת קבועה.`,
    } satisfies Record<CoupledPendulumsTaskId, string>,
    label: 'איור חי: שתי מסות מצומדות בין קירות קשיחים מעל גרפי העתק ועמודות השוואה בין אנרגיית אתרים לאנרגיית אופנים.',
    benchTitle: 'מתנדים מצומדים',
    startOne: 'מסה 1 בלבד',
    startSym: 'סימטרי',
    startAnti: 'אנטי-סימטרי',
    kcLabel: `חוזק צימוד ${iso('k_c / k')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    omegaS: iso('ω_s'),
    omegaA: iso('ω_a'),
    tEx: iso('T_ex'),
    splitRatio: iso('Δω / ω₀'),
    timeAxis: `זמן ${iso('t (s)')}`,
    dispAxis: iso('x (m)'),
    energyAxis: `אנרגיה ${iso('(J)')}`,
    sitesFull: 'אנרגיית אתרים',
    modesFull: 'אנרגיית אופנים',
    sitesShort: 'אתרים',
    modesShort: 'אופנים',
    describe: (start: StartMode, kcRatio: number, ws: number, wa: number, tex: number) =>
      `מצב התחלתי ${start === 'one' ? 'מסה 1 בלבד' : start === 'sym' ? 'סימטרי' : 'אנטי-סימטרי'}, חוזק צימוד ${iso(`k_c/k = ${kcRatio.toFixed(2)}`)}: אופן סימטרי ${iso(`${ws.toFixed(2)} rad/s`)}, אופן אנטי-סימטרי ${iso(`${wa.toFixed(2)} rad/s`)}, מחזור חילופין ${iso(`${tex.toFixed(1)} s`)}.`,
  },
} satisfies Record<Lang, unknown>;

function drawZigzagSpring(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  coils: number,
  amp: number,
  color: string,
  lineWidth = 1.8,
) {
  const span = x2 - x1;
  if (span < 4) return;
  const lead = Math.min(8, span * 0.12);
  const start = x1 + lead;
  const end = x2 - lead;
  const len = Math.max(2, end - start);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(start, y);
  const segs = coils * 2;
  for (let i = 1; i <= segs; i++) {
    const sx = start + ((i - 0.5) / segs) * len;
    const sy = y + (i % 2 === 1 ? -amp : amp);
    ctx.lineTo(sx, sy);
  }
  ctx.lineTo(end, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  yTop: number,
  yBot: number,
  side: 'left' | 'right',
  color: string,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(x, yTop);
  ctx.lineTo(x, yBot);
  ctx.stroke();

  ctx.lineWidth = 1;
  ctx.strokeStyle = withAlpha(color, 0.65);
  const dx = side === 'left' ? -7 : 7;
  for (let hy = yTop + 3; hy <= yBot - 2; hy += 7) {
    ctx.beginPath();
    ctx.moveTo(x, hy);
    ctx.lineTo(x + dx, hy + 5);
    ctx.stroke();
  }
  ctx.restore();
}

export default function CoupledPendulums(props: CoupledPendulumsProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    start: cleanStart(props.start, 'one'),
    kcRatio: cleanKcRatio(props.kcRatio, 0.05),
  };

  const [start, setStart] = useState<StartMode>(base.start);
  const [kcRatio, setKcRatio] = useState<number>(base.kcRatio);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);
  // Start slightly into the exchange for 'one' so both site bars and displacement traces are rich on first paint.
  const phaseFracRef = useRef<number>(base.start === 'one' ? 0.18 : 0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is CoupledPendulumsTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextStart = st.start !== undefined ? cleanStart(st.start, base.start) : preset?.start;
        const nextKc = typeof st.kcRatio === 'number' ? cleanKcRatio(st.kcRatio, base.kcRatio) : preset?.kcRatio;
        if (nextStart !== undefined) {
          setStart(nextStart);
          tAnchorRef.current = lastRawTRef.current;
          phaseFracRef.current = nextStart === 'one' ? 0.18 : 0;
        }
        if (nextKc !== undefined) setKcRatio(nextKc);
      }),
    [props.id],
  );

  const model = useMemo(() => {
    const kc = kcRatio * K;
    const { M: massMat, K: stiffMat } = twoMassMatrices(M, K, kc, 0);
    const modes = normalModeSolve(massMat, stiffMat);
    const omegaS = modes.frequencies[0];
    const omegaA = modes.frequencies[1];
    const tEx = exchangeTime(omegaS, omegaA);
    const splitRatio = (omegaA - omegaS) / OMEGA0;
    const x0 = initialPositions(start);
    const v0: [number, number] = [0, 0];
    const windowT = start === 'one' ? Math.max(tEx, 4 * T0) : 6 * T0;

    const e0 = siteEnergies(massMat, stiffMat, x0, v0);
    const eTot = e0[0] + e0[1];

    // Precompute exact displacement traces across [0, windowT].
    const nSamples = Math.min(1200, Math.max(360, Math.round((windowT / T0) * 30)));
    const ts = new Float64Array(nSamples + 1);
    const x1Arr = new Float64Array(nSamples + 1);
    const x2Arr = new Float64Array(nSamples + 1);
    let maxDisp = 0.28;
    for (let i = 0; i <= nSamples; i++) {
      const tau = (i / nSamples) * windowT;
      const { x } = evolveState(modes, x0, v0, tau);
      ts[i] = tau;
      x1Arr[i] = x[0];
      x2Arr[i] = x[1];
      const m = Math.max(Math.abs(x[0]), Math.abs(x[1]));
      if (m > maxDisp) maxDisp = m;
    }

    return {
      massMat,
      stiffMat,
      modes,
      omegaS,
      omegaA,
      tEx,
      splitRatio,
      x0,
      v0,
      windowT,
      eTot,
      nSamples,
      ts,
      x1Arr,
      x2Arr,
      maxDisp,
    };
  }, [start, kcRatio]);

  useEffect(() => {
    setLive(L.describe(start, kcRatio, model.omegaS, model.omegaA, model.tEx));
    const t = props.tasks;
    if (t?.includes('start-one') && start === 'one' && kcRatio <= 0.08) {
      markTask(`${props.id}:start-one`);
    }
    if (t?.includes('sym-mode') && start === 'sym') {
      markTask(`${props.id}:sym-mode`);
    }
    if (t?.includes('anti-mode') && start === 'anti') {
      markTask(`${props.id}:anti-mode`);
    }
    if (t?.includes('site-vs-mode') && start === 'one') {
      markTask(`${props.id}:site-vs-mode`);
    }
  }, [start, kcRatio, model.omegaS, model.omegaA, model.tEx]);

  const handleSelectStart = (next: StartMode) => {
    setStart(next);
    tAnchorRef.current = lastRawTRef.current;
    phaseFracRef.current = next === 'one' ? 0.18 : 0;
  };

  const handleReset = () => {
    setStart(base.start);
    setKcRatio(base.kcRatio);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    phaseFracRef.current = 0;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsed = Math.max(0, t - tAnchorRef.current);
    const simT = (elapsed + phaseFracRef.current * model.windowT) % model.windowT;

    const state = evolveState(model.modes, model.x0, model.v0, simT);
    const eSite = siteEnergies(model.massMat, model.stiffMat, state.x, state.v);
    const eMode = modalEnergies(model.modes, state.x, state.v);

    const stacked = narrow || vw.w < 520;

    // --- Layout geometry ---
    const topH = stacked ? Math.max(106, vw.h * 0.24) : Math.max(114, vw.h * 0.34);
    let traceOuter: { x: number; y: number; w: number; h: number };
    let barOuter: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const botY = topH;
      const botH = vw.h - botY;
      const splitX = vw.w * 0.6;
      traceOuter = { x: 0, y: botY, w: splitX, h: botH };
      barOuter = { x: splitX, y: botY, w: vw.w - splitX, h: botH };
    } else {
      const remH = vw.h - topH;
      const traceH = remH * 0.54;
      traceOuter = { x: 0, y: topH, w: vw.w, h: traceH };
      barOuter = { x: 0, y: topH + traceH, w: vw.w, h: remH - traceH };
    }

    // --- Panel 1: Physical bench ---
    ctx.save();
    // Title on top-left (safely away from top-right SimShell tool buttons)
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.benchTitle, 14, 10);

    // Bench sits below tool-button clearance (y >= 44) across the full width
    const wallL = 22;
    const wallR = vw.w - 22;
    const benchTop = 44;
    const benchBot = topH - 12;
    const trackY = benchTop + (benchBot - benchTop) * 0.5;
    const massSize = stacked ? 20 : 24;
    const halfM = massSize / 2;
    const floorY = trackY + halfM + 2;

    const toBenchX = (wx: number) => wallL + ((wx + WORLD_WALL) / (2 * WORLD_WALL)) * (wallR - wallL);
    const rest1X = toBenchX(-WORLD_REST);
    const rest2X = toBenchX(WORLD_REST);
    const m1X = toBenchX(-WORLD_REST + state.x[0]);
    const m2X = toBenchX(WORLD_REST + state.x[1]);

    // Track floor line
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(wallL, floorY);
    ctx.lineTo(wallR, floorY);
    ctx.stroke();

    // Dashed rest markers
    ctx.strokeStyle = withAlpha(p.ink2, 0.38);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    for (const rx of [rest1X, rest2X]) {
      ctx.beginPath();
      ctx.moveTo(rx, benchTop);
      ctx.lineTo(rx, floorY + 5);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Rigid walls with hatching
    drawWall(ctx, wallL, benchTop + 2, floorY + 4, 'left', p.ink2);
    drawWall(ctx, wallR, benchTop + 2, floorY + 4, 'right', p.ink2);

    // Anchor springs (grey) and coupling spring (green)
    const coilAmp = stacked ? 5.5 : 6.8;
    drawZigzagSpring(ctx, wallL, m1X - halfM, trackY, 7, coilAmp, p.ink2, 1.5);
    drawZigzagSpring(ctx, m2X + halfM, wallR, trackY, 7, coilAmp, p.ink2, 1.5);
    const couplerWidth = 1.6 + 1.4 * kcRatio;
    drawZigzagSpring(ctx, m1X + halfM, m2X - halfM, trackY, 9, coilAmp, p.work, couplerWidth);

    // Spring constant captions above springs
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.ink3;
    ctx.fillText('k', (wallL + m1X - halfM) * 0.5, trackY - coilAmp - 3);
    ctx.fillText('k', (m2X + halfM + wallR) * 0.5, trackY - coilAmp - 3);
    ctx.fillStyle = p.work;
    ctx.fillText('k_c', (m1X + m2X) * 0.5, trackY - coilAmp - 3);

    // Mass 1 (blue square) and Mass 2 (orange square)
    const drawMass = (cx: number, color: string, label: string) => {
      ctx.fillStyle = color;
      ctx.strokeStyle = withAlpha(p.ink, 0.25);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(cx - halfM, trackY - halfM, massSize, massSize, 4);
      ctx.fill();
      ctx.stroke();

      ctx.font = `700 ${stacked ? 11 : 12}px ${p.fontUi}`;
      ctx.fillStyle = '#ffffff';
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, trackY + 0.5);
    };
    drawMass(m1X, p.cold, '1');
    drawMass(m2X, p.heat, '2');
    ctx.restore();

    // --- Panel 2: Displacement traces x1(t) and x2(t) ---
    const traceBox = insetBox(traceOuter, { l: 48, r: 12, t: 22, b: 38 });
    const yLim = Math.max(0.32, Math.ceil(model.maxDisp * 1.18 * 20) / 20);
    const tracePlot = makePlot(
      traceBox,
      {
        min: 0,
        max: model.windowT,
        ticks: [0, 0.25 * model.windowT, 0.5 * model.windowT, 0.75 * model.windowT, model.windowT],
        format: (v) => (v === 0 ? '0' : v.toFixed(v >= 10 ? 0 : 1)),
        label: L.timeAxis,
      },
      {
        min: -yLim,
        max: yLim,
        ticks: [-0.3, 0, 0.3],
        format: (v) => (v === 0 ? '0' : v.toFixed(1)),
        label: L.dispAxis,
      },
    );
    drawAxes(ctx, tracePlot, p, { dir });

    ctx.save();
    // Zero equilibrium line
    ctx.strokeStyle = withAlpha(p.ink2, 0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(traceBox.x, tracePlot.py(0));
    ctx.lineTo(traceBox.x + traceBox.w, tracePlot.py(0));
    ctx.stroke();

    // Clip and stroke precomputed traces
    ctx.save();
    ctx.beginPath();
    ctx.rect(traceBox.x, traceBox.y - 2, traceBox.w, traceBox.h + 4);
    ctx.clip();

    const strokeTrace = (arr: Float64Array, color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= model.nSamples; i++) {
        const sx = tracePlot.px(model.ts[i]);
        const sy = tracePlot.py(arr[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    };
    strokeTrace(model.x2Arr, p.heat, 1.8);
    strokeTrace(model.x1Arr, p.cold, 2.0);
    ctx.restore();

    // Moving time cursor & live dots
    const curX = tracePlot.px(simT);
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, traceBox.y);
    ctx.lineTo(curX, traceBox.y + traceBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = p.heat;
    ctx.beginPath();
    ctx.arc(curX, tracePlot.py(state.x[1]), 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = p.cold;
    ctx.beginPath();
    ctx.arc(curX, tracePlot.py(state.x[0]), 4.2, 0, Math.PI * 2);
    ctx.fill();

    // Compact legend above trace plot
    const legY = traceBox.y - 10;
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(traceBox.x + 2, legY);
    ctx.lineTo(traceBox.x + 16, legY);
    ctx.stroke();
    ctx.fillStyle = p.cold;
    ctx.fillText('x₁(t)', traceBox.x + 20, legY);

    ctx.strokeStyle = p.heat;
    ctx.beginPath();
    ctx.moveTo(traceBox.x + 58, legY);
    ctx.lineTo(traceBox.x + 72, legY);
    ctx.stroke();
    ctx.fillStyle = p.heat;
    ctx.fillText('x₂(t)', traceBox.x + 76, legY);
    ctx.restore();

    // --- Panel 3: Site vs Mode Energy Bars ---
    const barBox = insetBox(barOuter, { l: stacked ? 48 : 34, r: 14, t: 26, b: 38 });
    const eCeiling = Math.max(1e-6, model.eTot * 1.22);
    const barPy = (val: number) => barBox.y + barBox.h - (clamp(val, 0, eCeiling) / eCeiling) * barBox.h;

    ctx.save();
    // Axes frame (left + bottom)
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(barBox.x, barBox.y);
    ctx.lineTo(barBox.x, barBox.y + barBox.h);
    ctx.lineTo(barBox.x + barBox.w, barBox.y + barBox.h);
    ctx.stroke();

    // Vertical divider between Site bars (left half) and Mode bars (right half)
    const midX = barBox.x + barBox.w * 0.5;
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(midX, barBox.y);
    ctx.lineTo(midX, barBox.y + barBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Dashed E_tot ceiling across all 4 bars
    const totY = barPy(model.eTot);
    ctx.strokeStyle = withAlpha(p.ink2, 0.7);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(barBox.x, totY);
    ctx.lineTo(barBox.x + barBox.w, totY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('E_tot', barBox.x + barBox.w - 2, totY - 3);

    // Group titles above the left & right halves
    const useFullGroupLabels = barBox.w >= 190;
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(useFullGroupLabels ? L.sitesFull : L.sitesShort, barBox.x + barBox.w * 0.25, barBox.y - 6);
    ctx.fillText(useFullGroupLabels ? L.modesFull : L.modesShort, barBox.x + barBox.w * 0.75, barBox.y - 6);

    // Four bars: E1 (blue), E2 (orange) | Es (green), Ea (slate/grey)
    const slotW = barBox.w / 4;
    const bw = Math.max(12, Math.min(34, slotW * 0.58));
    const bars: { val: number; color: string; label: string; centerX: number }[] = [
      { val: eSite[0], color: p.cold, label: 'E₁', centerX: barBox.x + slotW * 0.5 },
      { val: eSite[1], color: p.heat, label: 'E₂', centerX: barBox.x + slotW * 1.5 },
      { val: eMode[0], color: p.work, label: 'E_s', centerX: barBox.x + slotW * 2.5 },
      { val: eMode[1], color: p.ink2, label: 'E_a', centerX: barBox.x + slotW * 3.5 },
    ];

    const yBase = barBox.y + barBox.h;
    for (const b of bars) {
      const top = barPy(b.val);
      const h = Math.max(0, yBase - top);
      ctx.fillStyle = withAlpha(b.color, 0.82);
      ctx.fillRect(b.centerX - bw / 2, top, bw, h);
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 1.2;
      if (h > 1) ctx.strokeRect(b.centerX - bw / 2, top, bw, h);

      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(b.label, b.centerX, yBase + 6);
    }

    // Minimal y-axis label on the left of barBox
    ctx.save();
    ctx.translate(barBox.x - (stacked ? 34 : 22), barBox.y + barBox.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.energyAxis, 0, 0);
    ctx.restore();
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
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(start, kcRatio, model.omegaS, model.omegaA, model.tEx)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.68 : 1.65}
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
            {L.omegaS}:{' '}
            <bdi class="ltr">
              <b class="q">{model.omegaS.toFixed(2)}</b> rad/s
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
            {L.omegaA}:{' '}
            <bdi class="ltr">
              <b class="q">{model.omegaA.toFixed(2)}</b> rad/s
            </bdi>
          </span>
          <span>
            {L.tEx}:{' '}
            <bdi class="ltr">
              <b class="q">{model.tEx.toFixed(1)}</b> s
            </bdi>
          </span>
          <span>
            {L.splitRatio}:{' '}
            <bdi class="ltr">
              <b class="q">{model.splitRatio.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            <Toggle label={L.startOne} on={start === 'one'} onChange={() => handleSelectStart('one')} swatch="var(--cold)" />
            <Toggle label={L.startSym} on={start === 'sym'} onChange={() => handleSelectStart('sym')} swatch="var(--work)" />
            <Toggle label={L.startAnti} on={start === 'anti'} onChange={() => handleSelectStart('anti')} swatch="var(--heat)" />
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
            label={L.kcLabel}
            min={0.02}
            max={1.0}
            step={0.01}
            value={kcRatio}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setKcRatio(cleanKcRatio(v, base.kcRatio))}
          />
        </>
      }
    />
  );
}
