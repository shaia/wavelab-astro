/**
 * N-mass chain normal modes, plucked chain site-vs-modal energy bars, and light-defect trapped mode
 * (lesson 7.1, figure fig-7-1a).
 *
 * Fixed physical parameters: m = 0.5 kg, k_s = 8.0 N/m (cutoff omega_cut = 2 sqrt(k_s/m) = 8.00 rad/s).
 * - 'mode' view: animates mode p transversely between rigid walls ('fixed') or sliding guide rings ('free'),
 *   marking the p - 1 interior nodes, drawing the faint sine/cosine continuum envelope, and showing all N
 *   mode frequencies up to the cutoff in a compact spectrum strip below.
 * - 'pluck' view: symmetric triangular pluck on N fixed-end masses (default N = 12) above side-by-side
 *   live site-energy bars E_j (sloshing) and modal-energy bars E_p (rock-solid constant).
 * - 'defect' view: odd-length fixed chain (N = 21) with central mass 0.3 m; solves the exact generalized
 *   eigenproblem and animates the highest mode (omega > 8.00 rad/s, exponentially localized at the defect)
 *   above the mode spectrum highlighting the trapped mode popped above the band-edge cutoff.
 * Steps may set { view, boundary, N, p }.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  chainMatrices,
  evolveState,
  modalEnergies,
  normalModeSolve,
  siteEnergies,
  type Modes,
} from '~/physics/coupled';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { insetBox } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type ChainView = 'mode' | 'pluck' | 'defect';
export type BoundaryKind = 'fixed' | 'free';
export type ChainModesTaskId = 'chain-modes-view' | 'higher-mode-nodes' | 'pluck-bars' | 'defect-trap';

export interface ChainModesProps {
  id: string;
  lang: Lang;
  view?: ChainView;
  boundary?: BoundaryKind;
  N?: number;
  p?: number;
  tasks?: ChainModesTaskId[];
}

const M = 0.5;
const KS = 8.0;
const OMEGA_CUT = 2 * Math.sqrt(KS / M); // 8.00 rad/s
const DEFECT_N = 21;
const DEFECT_MASS_RATIO = 0.3;
const PLAYBACK_SCALE = 0.55;
const PLUCK_INITIAL_OFFSET = 0.38; // seconds into the pluck so site bars are varied on first paint

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanView = (v: unknown, d: ChainView): ChainView =>
  v === 'mode' || v === 'pluck' || v === 'defect' ? v : d;

const cleanBoundary = (v: unknown, d: BoundaryKind): BoundaryKind =>
  v === 'fixed' || v === 'free' ? v : d;

const cleanN = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 3, 20) : d;

const cleanP = (v: unknown, maxN: number, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 1, maxN) : clamp(d, 1, maxN);

const STEP_PRESETS: Record<string, { view: ChainView; boundary: BoundaryKind; N: number; p: number }> = {
  'chain-modes-view': { view: 'mode', boundary: 'fixed', N: 5, p: 1 },
  'higher-mode-nodes': { view: 'mode', boundary: 'fixed', N: 5, p: 4 },
  'pluck-bars': { view: 'pluck', boundary: 'fixed', N: 12, p: 1 },
  'defect-trap': { view: 'defect', boundary: 'fixed', N: 21, p: 21 },
};

const TEXT = {
  en: {
    task: {
      'chain-modes-view': 'Watch the fundamental normal mode (p = 1) of a 5-mass fixed chain: zero interior nodes and lowest frequency.',
      'higher-mode-nodes': 'Raise the mode index to p = 4 (or higher) and count p − 1 interior nodes as the frequency approaches the cutoff.',
      'pluck-bars': 'Switch to the plucked chain and compare sloshing site energies E_j with rock-solid modal energies E_p.',
      'defect-trap': 'Inspect the light defect (0.3 m at the center): its highest mode jumps above the cutoff and stays exponentially trapped.',
    } satisfies Record<ChainModesTaskId, string>,
    label: 'Live figure: N-mass chain showing normal modes, plucked site-versus-modal energy bars, or an exponentially trapped light-defect mode.',
    viewMode: 'Normal mode',
    viewPluck: 'Plucked chain',
    viewDefect: 'Light defect',
    boundFixed: 'Fixed ends',
    boundFree: 'Free ends',
    nLabel: 'masses N',
    pLabel: 'mode p',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    readN: 'N',
    readOmega: 'ω',
    readNodes: 'interior nodes',
    readFundShare: 'E₁ / E_tot',
    readCutoffRatio: 'ω / ω_cut',
    rigidBadge: 'ω = 0 · rigid translation',
    spectrumTitle: 'mode spectrum ω_p (rad/s)',
    cutoffLabel: 'cutoff ω_cut',
    bandEdgeLabel: 'band edge',
    defectBadge: 'trapped defect mode',
    siteTitle: 'Site energy E_j',
    modeTitle: 'Modal energy E_p',
    siteShort: 'Site E_j',
    modeShort: 'Modal E_p',
    pluckTitle: 'triangular pluck (fixed ends)',
    defectTitle: 'light center defect (0.3 m)',
    modeTitlePrefix: 'normal mode',
    describeMode: (n: number, pIdx: number, b: BoundaryKind, omega: number) =>
      `Normal mode p = ${pIdx} of ${n} masses (${b} ends): ω = ${omega.toFixed(2)} rad/s, ${pIdx - 1} interior nodes.`,
    describePluck: (n: number, omega1: number, fundPct: number) =>
      `Triangular pluck on ${n} fixed-end masses: fundamental ω₁ = ${omega1.toFixed(2)} rad/s holding ${fundPct.toFixed(1)}% of total energy.`,
    describeDefect: (n: number, omega: number, ratio: number) =>
      `Light center defect (0.3 m) in ${n}-mass fixed chain: trapped mode ω = ${omega.toFixed(2)} rad/s (${ratio.toFixed(2)} × cutoff).`,
  },
  he: {
    task: {
      'chain-modes-view': `צפו באופן הנורמלי היסודי (${iso('p = 1')}) בשרשרת בעלת קצוות קבועים בת 5 מסות: אפס צמתים פנימיים ותדירות מינימלית.`,
      'higher-mode-nodes': `העלו את מספר האופן ל-${iso('p = 4')} ומעלה וספרו ${iso('p − 1')} צמתים פנימיים כשהתדירות מתקרבת לתדר הקטעון.`,
      'pluck-bars': `עברו לפריטה במשולש והשוו בין אנרגיית אתרים (${iso('E_j')}) שמתנדנדת לבין אנרגיית אופנים (${iso('E_p')}) שנשארת קבועה.`,
      'defect-trap': `בדקו את הפגם הקל (${iso('0.3 m')} במרכז): האופן העליון קופץ מעל תדר הקטעון ונשאר לכוד אקספוננציאלית סביב הפגם.`,
    } satisfies Record<ChainModesTaskId, string>,
    label: `איור חי: שרשרת של ${iso('N')} מסות המציגה אופנים נורמליים, השוואת אנרגיית אתרים מול אנרגיית אופנים בפריטה במשולש, או אופן לכוד בפגם קל.`,
    viewMode: 'אופן נורמלי',
    viewPluck: 'פריטה במשולש',
    viewDefect: 'פגם קל',
    boundFixed: 'קצוות קבועים',
    boundFree: 'קצוות חופשיים',
    nLabel: `מספר מסות ${iso('N')}`,
    pLabel: `מספר אופן ${iso('p')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    readN: iso('N'),
    readOmega: iso('ω'),
    readNodes: 'צמתים פנימיים',
    readFundShare: iso('E₁ / E_tot'),
    readCutoffRatio: iso('ω / ω_cut'),
    rigidBadge: `${iso('ω = 0')} · העתקה קשיחה`,
    spectrumTitle: `ספקטרום אופנים ${iso('ω_p (rad/s)')}`,
    cutoffLabel: `תדר קטעון ${iso('ω_cut')}`,
    bandEdgeLabel: 'קצה הסרט',
    defectBadge: 'אופן פגם לכוד',
    siteTitle: `אנרגיית אתרים ${iso('E_j')}`,
    modeTitle: `אנרגיית אופנים ${iso('E_p')}`,
    siteShort: `אתרים ${iso('E_j')}`,
    modeShort: `אופנים ${iso('E_p')}`,
    pluckTitle: 'פריטה במשולש (קצוות קבועים)',
    defectTitle: `פגם קל במרכז (${iso('0.3 m')})`,
    modeTitlePrefix: 'אופן נורמלי',
    describeMode: (n: number, pIdx: number, b: BoundaryKind, omega: number) =>
      `אופן נורמלי ${iso(`p = ${pIdx}`)} מתוך ${iso(`${n}`)} מסות (${b === 'fixed' ? 'קצוות קבועים' : 'קצוות חופשיים'}): ${iso(`ω = ${omega.toFixed(2)} rad/s`)}, ${iso(`${pIdx - 1}`)} צמתים פנימיים.`,
    describePluck: (n: number, omega1: number, fundPct: number) =>
      `פריטה במשולש על ${iso(`${n}`)} מסות עם קצוות קבועים: אופן יסודי ${iso(`ω₁ = ${omega1.toFixed(2)} rad/s`)} הנושא ${iso(`${fundPct.toFixed(1)}%`)} מן האנרגיה הכוללת.`,
    describeDefect: (n: number, omega: number, ratio: number) =>
      `פגם קל (${iso('0.3 m')}) במרכז שרשרת של ${iso(`${n}`)} מסות: אופן לכוד ב-${iso(`ω = ${omega.toFixed(2)} rad/s`)} (פי ${iso(`${ratio.toFixed(2)}`)} מתדר הקטעון).`,
  },
} satisfies Record<Lang, unknown>;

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
  ctx.strokeStyle = withAlpha(color, 0.6);
  const dx = side === 'left' ? -6 : 6;
  for (let hy = yTop + 4; hy <= yBot - 3; hy += 7) {
    ctx.beginPath();
    ctx.moveTo(x, hy);
    ctx.lineTo(x + dx, hy + 5);
    ctx.stroke();
  }
  ctx.restore();
}

function triangularPluck(n: number, amp = 0.45): number[] {
  return Array.from({ length: n }, (_, idx) => {
    const u = (idx + 1) / (n + 1);
    return amp * (1 - Math.abs(2 * u - 1));
  });
}

interface ModeModel {
  kind: 'mode';
  n: number;
  p: number;
  boundary: BoundaryKind;
  modes: Modes;
  omega: number;
  shape: number[]; // normalized so max |shape[j]| = 1
}

interface PluckModel {
  kind: 'pluck';
  n: number;
  massMat: number[][];
  stiffMat: number[][];
  modes: Modes;
  x0: number[];
  v0: number[];
  eTot: number;
  fundPct: number;
  omega1: number;
}

interface DefectModel {
  kind: 'defect';
  n: number;
  mid: number;
  modes: Modes;
  omega: number;
  ratio: number;
  shape: number[]; // normalized so shape[mid] = +1
}

type ChainModel = ModeModel | PluckModel | DefectModel;

export default function ChainModes(props: ChainModesProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const initialView = cleanView(props.view, 'mode');
  const defaultNForView = initialView === 'pluck' ? 12 : 5;
  const base = {
    view: initialView,
    boundary: cleanBoundary(props.boundary, 'fixed'),
    N: cleanN(props.N, defaultNForView),
    p: cleanP(props.p, cleanN(props.N, defaultNForView), 1),
  };

  const [view, setView] = useState<ChainView>(base.view);
  const [boundary, setBoundary] = useState<BoundaryKind>(base.boundary);
  const [nMasses, setNMasses] = useState<number>(base.N);
  const [modeP, setModeP] = useState<number>(base.p);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);
  const timeOffsetRef = useRef<number>(base.view === 'pluck' ? PLUCK_INITIAL_OFFSET : 0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is ChainModesTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextView = st.view !== undefined ? cleanView(st.view, base.view) : preset?.view;
        const nextBoundary = st.boundary !== undefined ? cleanBoundary(st.boundary, base.boundary) : preset?.boundary;
        const rawN = st.N ?? st.n;

        if (nextView !== undefined) {
          setView(nextView);
          tAnchorRef.current = lastRawTRef.current;
          timeOffsetRef.current = nextView === 'pluck' ? PLUCK_INITIAL_OFFSET : 0;
        }
        if (nextBoundary !== undefined) setBoundary(nextBoundary);

        const isDefectTarget = nextView === 'defect';
        let resolvedN: number | undefined;
        if (!isDefectTarget) {
          if (typeof rawN === 'number' && Number.isFinite(rawN)) {
            resolvedN = cleanN(rawN, base.N);
          } else if (preset) {
            resolvedN = cleanN(preset.N, base.N);
          }
        }
        if (resolvedN !== undefined) setNMasses(resolvedN);

        if (!isDefectTarget) {
          const maxN = resolvedN ?? 20;
          const rawP = st.p;
          if (typeof rawP === 'number' && Number.isFinite(rawP)) {
            setModeP(cleanP(rawP, maxN, 1));
          } else if (preset) {
            setModeP(cleanP(preset.p, maxN, 1));
          } else if (resolvedN !== undefined) {
            setModeP((prev) => clamp(prev, 1, resolvedN));
          }
        }
      }),
    [props.id],
  );

  // Build exact physics model for the current view.
  const model = useMemo<ChainModel>(() => {
    if (view === 'pluck') {
      const n = clamp(nMasses, 3, 20);
      const { M: massMat, K: stiffMat } = chainMatrices(n, M, KS, 'fixed');
      const modes = normalModeSolve(massMat, stiffMat);
      const x0 = triangularPluck(n, 0.45);
      const v0 = new Array<number>(n).fill(0);
      const eModeInit = modalEnergies(modes, x0, v0);
      const eTot = eModeInit.reduce((s, v) => s + v, 0);
      const fundPct = eTot > 1e-12 ? (100 * eModeInit[0]) / eTot : 0;
      return {
        kind: 'pluck',
        n,
        massMat,
        stiffMat,
        modes,
        x0,
        v0,
        eTot,
        fundPct,
        omega1: modes.frequencies[0],
      };
    }

    if (view === 'defect') {
      const n = DEFECT_N;
      const mid = Math.floor(n / 2);
      const { M: massMat, K: stiffMat } = chainMatrices(n, M, KS, 'fixed');
      massMat[mid][mid] = DEFECT_MASS_RATIO * M;
      const modes = normalModeSolve(massMat, stiffMat);
      const topIdx = n - 1;
      const omega = modes.frequencies[topIdx];
      const raw = Array.from({ length: n }, (_, j) => modes.shapes[j][topIdx]);
      let maxAbs = 1e-12;
      for (const v of raw) if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
      const sign = raw[mid] < 0 ? -1 : 1;
      const shape = raw.map((v) => (sign * v) / maxAbs);
      return {
        kind: 'defect',
        n,
        mid,
        modes,
        omega,
        ratio: omega / OMEGA_CUT,
        shape,
      };
    }

    // 'mode' view
    const n = clamp(nMasses, 3, 20);
    const pClamped = clamp(modeP, 1, n);
    const { M: massMat, K: stiffMat } = chainMatrices(n, M, KS, boundary);
    const modes = normalModeSolve(massMat, stiffMat);
    const idx = pClamped - 1;
    const rawOmega = modes.frequencies[idx];
    const omega = rawOmega < 1e-5 * OMEGA_CUT ? 0 : rawOmega;

    // Unit-amplitude sampled mode shape matching the continuum envelope sin(p pi u) / cos((p-1) pi u)
    const shape =
      boundary === 'fixed'
        ? Array.from({ length: n }, (_, j) => Math.sin((pClamped * Math.PI * (j + 1)) / (n + 1)))
        : Array.from({ length: n }, (_, j) => Math.cos(((pClamped - 1) * Math.PI * (j + 0.5)) / n));

    return {
      kind: 'mode',
      n,
      p: pClamped,
      boundary,
      modes,
      omega,
      shape,
    };
  }, [view, boundary, nMasses, modeP]);

  // Accessibility live announcement & guided-task completion.
  useEffect(() => {
    const desc =
      model.kind === 'mode'
        ? L.describeMode(model.n, model.p, model.boundary, model.omega)
        : model.kind === 'pluck'
          ? L.describePluck(model.n, model.omega1, model.fundPct)
          : L.describeDefect(model.n, model.omega, model.ratio);
    setLive(desc);

    const t = props.tasks;
    if (t?.includes('chain-modes-view') && model.kind === 'mode' && model.p === 1) {
      markTask(`${props.id}:chain-modes-view`);
    }
    if (t?.includes('higher-mode-nodes') && model.kind === 'mode' && model.p >= 4) {
      markTask(`${props.id}:higher-mode-nodes`);
    }
    if (t?.includes('pluck-bars') && model.kind === 'pluck') {
      markTask(`${props.id}:pluck-bars`);
    }
    if (t?.includes('defect-trap') && model.kind === 'defect') {
      markTask(`${props.id}:defect-trap`);
    }
  }, [model, props.lang]);

  const handleSelectView = (next: ChainView) => {
    setView(next);
    if (next === 'pluck' && view !== 'pluck') {
      setNMasses(12);
    } else if (next === 'mode') {
      const clampedN = clamp(nMasses, 3, 20);
      setNMasses(clampedN);
      setModeP((prev) => clamp(prev, 1, clampedN));
    }
    tAnchorRef.current = lastRawTRef.current;
    timeOffsetRef.current = next === 'pluck' ? PLUCK_INITIAL_OFFSET : 0;
  };

  const handleChangeN = (raw: number) => {
    const nextN = cleanN(raw, nMasses);
    setNMasses(nextN);
    setModeP((prev) => clamp(prev, 1, nextN));
    if (view === 'pluck') {
      tAnchorRef.current = lastRawTRef.current;
      timeOffsetRef.current = PLUCK_INITIAL_OFFSET;
    }
  };

  const handleReset = () => {
    setView(base.view);
    setBoundary(base.boundary);
    setNMasses(base.N);
    setModeP(base.p);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    timeOffsetRef.current = base.view === 'pluck' ? PLUCK_INITIAL_OFFSET : 0;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsed = Math.max(0, t - tAnchorRef.current);
    const simT = elapsed * PLAYBACK_SCALE + timeOffsetRef.current;
    const stacked = narrow || vw.w < 500;

    if (model.kind === 'mode') {
      // --- Layout: top chain stage (~66%) + bottom spectrum strip (~34%) ---
      const chainH = vw.h * (stacked ? 0.6 : 0.65);
      const specTop = chainH;
      const specH = vw.h - specTop;

      // Top-left title (safely clear of top-right SimShell tool buttons)
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(
        `${L.modeTitlePrefix} · ${model.boundary === 'fixed' ? L.boundFixed : L.boundFree}`,
        14,
        10,
      );
      ctx.restore();

      const padX = stacked ? 22 : 34;
      const xL = padX;
      const xR = vw.w - padX;
      const spanX = Math.max(20, xR - xL);
      const stageTop = 44;
      const stageBot = chainH - 14;
      const midY = (stageTop + stageBot) * 0.5;
      const maxAmpPx = Math.max(18, (stageBot - stageTop) * 0.4);

      const isRigidZero = model.boundary === 'free' && model.omega === 0;
      const swing = isRigidZero ? 0.48 : Math.cos(model.omega * simT);

      ctx.save();
      // Dashed equilibrium line y = 0
      ctx.strokeStyle = withAlpha(p.ink2, 0.35);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(xL, midY);
      ctx.lineTo(xR, midY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Faint continuum envelope (sin for fixed, cos for free)
      const envSamples = 160;
      const evalEnv = (u: number) =>
        model.boundary === 'fixed'
          ? Math.sin(model.p * Math.PI * u)
          : Math.cos((model.p - 1) * Math.PI * u);

      if (!isRigidZero) {
        // Static ±max envelope (very faint dotted)
        ctx.strokeStyle = withAlpha(p.cold, 0.22);
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 3]);
        for (const sgn of [1, -1]) {
          ctx.beginPath();
          for (let i = 0; i <= envSamples; i++) {
            const u = i / envSamples;
            const sx = xL + u * spanX;
            const sy = midY - sgn * maxAmpPx * evalEnv(u);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Instant smooth envelope riding with the beads
        ctx.strokeStyle = withAlpha(p.cold, 0.35);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i <= envSamples; i++) {
          const u = i / envSamples;
          const sx = xL + u * spanX;
          const sy = midY - swing * maxAmpPx * evalEnv(u);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      // Compute bead coordinates
      const beadX: number[] = [];
      const beadY: number[] = [];
      for (let j = 0; j < model.n; j++) {
        const u =
          model.boundary === 'fixed'
            ? (j + 1) / (model.n + 1)
            : (j + 0.5) / model.n;
        beadX.push(xL + u * spanX);
        beadY.push(midY - swing * maxAmpPx * model.shape[j]);
      }

      // Boundaries: rigid walls for fixed, vertical frictionless guide rods for free
      if (model.boundary === 'fixed') {
        drawWall(ctx, xL, midY - maxAmpPx * 0.65, midY + maxAmpPx * 0.65, 'left', p.ink2);
        drawWall(ctx, xR, midY - maxAmpPx * 0.65, midY + maxAmpPx * 0.65, 'right', p.ink2);
      } else {
        ctx.strokeStyle = withAlpha(p.ink2, 0.45);
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        for (const gx of [beadX[0], beadX[model.n - 1]]) {
          ctx.beginPath();
          ctx.moveTo(gx, midY - maxAmpPx * 0.95);
          ctx.lineTo(gx, midY + maxAmpPx * 0.95);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // Straight spring/thread segments connecting masses (and walls when fixed)
      ctx.strokeStyle = withAlpha(p.ink, 0.55);
      ctx.lineWidth = 1.8;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      if (model.boundary === 'fixed') {
        ctx.moveTo(xL, midY);
        for (let j = 0; j < model.n; j++) ctx.lineTo(beadX[j], beadY[j]);
        ctx.lineTo(xR, midY);
      } else {
        ctx.moveTo(beadX[0], beadY[0]);
        for (let j = 1; j < model.n; j++) ctx.lineTo(beadX[j], beadY[j]);
      }
      ctx.stroke();

      // Rigid-translation uniform velocity arrows when free & p = 1 (omega = 0)
      if (isRigidZero) {
        const arrowLen = Math.min(24, maxAmpPx * 0.42);
        const pulse = 0.72 + 0.28 * Math.sin(simT * 2.4);
        for (let j = 0; j < model.n; j++) {
          arrow(ctx, beadX[j], beadY[j] - 9, beadX[j], beadY[j] - 9 - arrowLen, {
            color: p.work,
            width: 1.7,
            head: 6,
            alpha: pulse,
          });
        }
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.fillStyle = p.work;
        ctx.direction = dir;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(L.rigidBadge, (xL + xR) * 0.5, midY + 12);
      }

      // Interior node markers (p - 1 stationary crossings on y = 0)
      const nNodes = model.p - 1;
      if (nNodes > 0) {
        for (let m = 1; m <= nNodes; m++) {
          const uNode =
            model.boundary === 'fixed'
              ? m / model.p
              : (m - 0.5) / (model.p - 1);
          const nx = xL + uNode * spanX;
          ctx.fillStyle = p.paper;
          ctx.strokeStyle = p.heat;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(nx, midY - 5);
          ctx.lineTo(nx + 5, midY);
          ctx.lineTo(nx, midY + 5);
          ctx.lineTo(nx - 5, midY);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }

      // Beads (open rings on the two free ends, solid colored circles for all other masses)
      const beadR = clamp(12 - model.n * 0.32, 4.4, 8.2);
      const beadColor = model.p % 2 === 1 ? p.cold : p.heat;
      for (let j = 0; j < model.n; j++) {
        const isFreeEnd = model.boundary === 'free' && (j === 0 || j === model.n - 1);
        ctx.beginPath();
        ctx.arc(beadX[j], beadY[j], beadR, 0, Math.PI * 2);
        if (isFreeEnd) {
          ctx.fillStyle = p.paper;
          ctx.fill();
          ctx.strokeStyle = beadColor;
          ctx.lineWidth = 2.4;
          ctx.stroke();
        } else {
          ctx.fillStyle = beadColor;
          ctx.fill();
          ctx.strokeStyle = p.paper;
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }
      }

      // Wall anchor dots for fixed ends
      if (model.boundary === 'fixed') {
        ctx.fillStyle = p.ink2;
        for (const wx of [xL, xR]) {
          ctx.beginPath();
          ctx.arc(wx, midY, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // --- Bottom panel: compact N-mode frequency spectrum up to omega_cut ---
      const specBox = insetBox({ x: 0, y: specTop, w: vw.w, h: specH }, { l: 44, r: 18, t: 22, b: 24 });
      const wMax = OMEGA_CUT * 1.12;
      const specPy = (w: number) => specBox.y + specBox.h - (clamp(w, 0, wMax) / wMax) * specBox.h;

      ctx.save();
      // Subtle top divider
      ctx.strokeStyle = p.rule;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(14, specTop);
      ctx.lineTo(vw.w - 14, specTop);
      ctx.stroke();

      // Title
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.spectrumTitle, specBox.x, specBox.y - 5);

      // Axes frame
      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(specBox.x, specBox.y);
      ctx.lineTo(specBox.x, specBox.y + specBox.h);
      ctx.lineTo(specBox.x + specBox.w, specBox.y + specBox.h);
      ctx.stroke();

      // Y ticks: 0 and 8
      ctx.font = `10px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText('0', specBox.x - 5, specPy(0));
      ctx.fillText(OMEGA_CUT.toFixed(0), specBox.x - 5, specPy(OMEGA_CUT));

      // Cutoff dashed ceiling
      const cutY = specPy(OMEGA_CUT);
      ctx.strokeStyle = withAlpha(p.heat, 0.72);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(specBox.x, cutY);
      ctx.lineTo(specBox.x + specBox.w, cutY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `600 10px ${p.fontUi}`;
      ctx.fillStyle = p.heat;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.cutoffLabel, specBox.x + specBox.w - 2, cutY - 2);

      // Lollipop stems for each mode p = 1..N
      const slot = specBox.w / model.n;
      const yZero = specBox.y + specBox.h;
      for (let i = 0; i < model.n; i++) {
        const cx = specBox.x + (i + 0.5) * slot;
        const w = model.modes.frequencies[i] < 1e-5 * OMEGA_CUT ? 0 : model.modes.frequencies[i];
        const cy = specPy(w);
        const active = i === model.p - 1;

        ctx.strokeStyle = active ? beadColor : withAlpha(p.ink2, 0.45);
        ctx.lineWidth = active ? 2.4 : 1.3;
        ctx.beginPath();
        ctx.moveTo(cx, yZero);
        ctx.lineTo(cx, cy);
        ctx.stroke();

        ctx.fillStyle = active ? beadColor : withAlpha(p.ink2, 0.6);
        ctx.beginPath();
        ctx.arc(cx, cy, active ? 4.6 : 2.8, 0, Math.PI * 2);
        ctx.fill();

        const showIdx = model.n <= 10 || i === 0 || i === model.n - 1 || active || (i + 1) % 5 === 0;
        if (showIdx) {
          ctx.font = `${active ? 700 : 500} 10px ${p.fontUi}`;
          ctx.fillStyle = active ? beadColor : p.ink2;
          ctx.direction = 'ltr';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(String(i + 1), cx, yZero + 4);
        }
      }
      ctx.restore();
      return;
    }

    if (model.kind === 'pluck') {
      // --- Pluck view: top live vibrating chain + bottom Site energy & Modal energy bar charts ---
      const state = evolveState(model.modes, model.x0, model.v0, simT);
      const eSite = siteEnergies(model.massMat, model.stiffMat, state.x, state.v);
      const eMode = modalEnergies(model.modes, state.x, state.v);

      const topH = stacked ? Math.max(122, vw.h * 0.3) : Math.max(132, vw.h * 0.42);
      let siteOuter: { x: number; y: number; w: number; h: number };
      let modeOuter: { x: number; y: number; w: number; h: number };

      if (!stacked) {
        const botH = vw.h - topH;
        const halfW = vw.w * 0.5;
        siteOuter = { x: 0, y: topH, w: halfW, h: botH };
        modeOuter = { x: halfW, y: topH, w: vw.w - halfW, h: botH };
      } else {
        const remH = vw.h - topH;
        const hHalf = remH * 0.5;
        siteOuter = { x: 0, y: topH, w: vw.w, h: hHalf };
        modeOuter = { x: 0, y: topH + hHalf, w: vw.w, h: remH - hHalf };
      }

      // Panel 1: Live vibrating plucked chain
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.pluckTitle, 14, 10);

      const padX = stacked ? 20 : 30;
      const xL = padX;
      const xR = vw.w - padX;
      const spanX = Math.max(20, xR - xL);
      const stageTop = 44;
      const stageBot = topH - 12;
      const midY = (stageTop + stageBot) * 0.5;
      const ampScale = Math.max(16, (stageBot - stageTop) * 0.42) / 0.45;

      // Dashed equilibrium line
      ctx.strokeStyle = withAlpha(p.ink2, 0.32);
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(xL, midY);
      ctx.lineTo(xR, midY);
      ctx.stroke();

      // Faint dotted initial triangle reference
      ctx.strokeStyle = withAlpha(p.ink2, 0.25);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(xL, midY);
      for (let j = 0; j < model.n; j++) {
        const bx = xL + ((j + 1) / (model.n + 1)) * spanX;
        ctx.lineTo(bx, midY - model.x0[j] * ampScale);
      }
      ctx.lineTo(xR, midY);
      ctx.stroke();
      ctx.setLineDash([]);

      drawWall(ctx, xL, midY - 26, midY + 26, 'left', p.ink2);
      drawWall(ctx, xR, midY - 26, midY + 26, 'right', p.ink2);

      // Current chain polyline + beads
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(xL, midY);
      for (let j = 0; j < model.n; j++) {
        const bx = xL + ((j + 1) / (model.n + 1)) * spanX;
        const by = midY - state.x[j] * ampScale;
        ctx.lineTo(bx, by);
      }
      ctx.lineTo(xR, midY);
      ctx.stroke();

      const beadR = clamp(8.5 - model.n * 0.22, 3.6, 6.2);
      for (let j = 0; j < model.n; j++) {
        const bx = xL + ((j + 1) / (model.n + 1)) * spanX;
        const by = midY - state.x[j] * ampScale;
        ctx.fillStyle = p.cold;
        ctx.beginPath();
        ctx.arc(bx, by, beadR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      ctx.restore();

      // Helper to draw a bar chart of normalized energy fractions (% of E_tot)
      const drawBarPanel = (
        outer: { x: number; y: number; w: number; h: number },
        values: number[],
        color: string,
        title: string,
        indexPrefix: string,
        maxFrac: number,
      ) => {
        const box = insetBox(outer, { l: 42, r: 12, t: 24, b: 26 });
        const yBase = box.y + box.h;
        const fracToY = (f: number) => yBase - (clamp(f, 0, maxFrac) / maxFrac) * box.h;

        ctx.save();
        // Title
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.fillStyle = p.ink;
        ctx.direction = dir;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(title, box.x + box.w * 0.5, box.y - 5);

        // Horizontal grid ticks
        const pctTicks = maxFrac >= 0.8 ? [0, 0.4, 0.8] : [0, 0.25, 0.5];
        ctx.font = `10px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (const frac of pctTicks) {
          const gy = fracToY(frac);
          ctx.strokeStyle = p.rule;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(box.x, gy);
          ctx.lineTo(box.x + box.w, gy);
          ctx.stroke();
          ctx.fillStyle = p.ink2;
          ctx.fillText(`${Math.round(frac * 100)}%`, box.x - 5, gy);
        }

        // Axes frame
        ctx.strokeStyle = p.ink2;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(box.x, box.y);
        ctx.lineTo(box.x, yBase);
        ctx.lineTo(box.x + box.w, yBase);
        ctx.stroke();

        // Bars
        const n = values.length;
        const slot = box.w / n;
        const bw = Math.max(3, Math.min(20, slot * 0.68));
        for (let i = 0; i < n; i++) {
          const frac = model.eTot > 1e-12 ? values[i] / model.eTot : 0;
          const top = fracToY(frac);
          const h = Math.max(0, yBase - top);
          const cx = box.x + (i + 0.5) * slot;

          ctx.fillStyle = withAlpha(color, 0.82);
          ctx.fillRect(cx - bw / 2, top, bw, h);
          if (h > 1) {
            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            ctx.strokeRect(cx - bw / 2, top, bw, h);
          }

          const showTick = n <= 8 || i === 0 || i === n - 1 || (i + 1) % 3 === 0;
          if (showTick) {
            ctx.font = `10px ${p.fontUi}`;
            ctx.fillStyle = p.ink2;
            ctx.direction = 'ltr';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(i === 0 ? `${indexPrefix}1` : String(i + 1), cx, yBase + 4);
          }
        }
        ctx.restore();
      };

      const narrowBars = siteOuter.w < 210;
      const siteMaxFrac = model.n <= 5 ? 0.85 : 0.55;
      drawBarPanel(
        siteOuter,
        eSite,
        p.cold,
        narrowBars ? L.siteShort : L.siteTitle,
        'j=',
        siteMaxFrac,
      );
      drawBarPanel(
        modeOuter,
        eMode,
        p.work,
        narrowBars ? L.modeShort : L.modeTitle,
        'p=',
        0.95,
      );
      return;
    }

    // --- Defect view: N = 21 fixed chain with 0.3 m light defect at center + mode spectrum ---
    const chainH = vw.h * (stacked ? 0.56 : 0.6);
    const specTop = chainH;
    const specH = vw.h - specTop;

    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.defectTitle, 14, 10);

    const padX = stacked ? 20 : 32;
    const xL = padX;
    const xR = vw.w - padX;
    const spanX = Math.max(20, xR - xL);
    const stageTop = 44;
    const stageBot = chainH - 12;
    const midY = (stageTop + stageBot) * 0.5;
    const maxAmpPx = Math.max(20, (stageBot - stageTop) * 0.42);
    const swing = Math.cos(model.omega * simT);

    // Dashed equilibrium line
    ctx.strokeStyle = withAlpha(p.ink2, 0.32);
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(xL, midY);
    ctx.lineTo(xR, midY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Exponential localization envelope ±exp(-kappa |j - mid|) where exp(-kappa) = alpha / (2 - alpha)
    const decayBase = DEFECT_MASS_RATIO / (2 - DEFECT_MASS_RATIO);
    const kappa = -Math.log(decayBase);
    ctx.strokeStyle = withAlpha(p.heat, 0.34);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 3]);
    for (const sgn of [1, -1]) {
      ctx.beginPath();
      const envPts = 140;
      for (let i = 0; i <= envPts; i++) {
        const u = i / envPts;
        const jCont = u * (model.n + 1) - 1;
        const envVal = Math.exp(-kappa * Math.abs(jCont - model.mid));
        const sx = xL + u * spanX;
        const sy = midY - sgn * maxAmpPx * envVal;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    drawWall(ctx, xL, midY - maxAmpPx * 0.6, midY + maxAmpPx * 0.6, 'left', p.ink2);
    drawWall(ctx, xR, midY - maxAmpPx * 0.6, midY + maxAmpPx * 0.6, 'right', p.ink2);

    // Chain thread
    const beadX: number[] = [];
    const beadY: number[] = [];
    for (let j = 0; j < model.n; j++) {
      beadX.push(xL + ((j + 1) / (model.n + 1)) * spanX);
      beadY.push(midY - swing * maxAmpPx * model.shape[j]);
    }

    ctx.strokeStyle = withAlpha(p.ink, 0.55);
    ctx.lineWidth = 1.7;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(xL, midY);
    for (let j = 0; j < model.n; j++) ctx.lineTo(beadX[j], beadY[j]);
    ctx.lineTo(xR, midY);
    ctx.stroke();

    // Regular blue beads + orange light-defect bead with halo at center
    for (let j = 0; j < model.n; j++) {
      const isDefect = j === model.mid;
      if (isDefect) {
        ctx.fillStyle = withAlpha(p.heat, 0.22);
        ctx.beginPath();
        ctx.arc(beadX[j], beadY[j], 11.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = isDefect ? p.heat : p.cold;
      ctx.beginPath();
      ctx.arc(beadX[j], beadY[j], isDefect ? 5.6 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    // Label '0.3m' near center defect
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.heat;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('0.3 m', beadX[model.mid] + 13, midY - maxAmpPx * 0.72);
    ctx.restore();

    // Bottom spectrum showing 20 passband modes below cutoff + 1 defect mode popped above
    const specBox = insetBox({ x: 0, y: specTop, w: vw.w, h: specH }, { l: 44, r: 18, t: 22, b: 24 });
    const wMax = Math.max(12.5, model.omega * 1.12);
    const specPy = (w: number) => specBox.y + specBox.h - (clamp(w, 0, wMax) / wMax) * specBox.h;
    const cutY = specPy(OMEGA_CUT);
    const yZero = specBox.y + specBox.h;

    ctx.save();
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(14, specTop);
    ctx.lineTo(vw.w - 14, specTop);
    ctx.stroke();

    // Subtle shaded forbidden zone above cutoff
    ctx.fillStyle = withAlpha(p.heat, 0.08);
    ctx.fillRect(specBox.x, specBox.y, specBox.w, Math.max(0, cutY - specBox.y));

    // Title
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.spectrumTitle, specBox.x, specBox.y - 5);

    // Axes frame
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(specBox.x, specBox.y);
    ctx.lineTo(specBox.x, yZero);
    ctx.lineTo(specBox.x + specBox.w, yZero);
    ctx.stroke();

    // Y ticks: 0, 8, 12
    ctx.font = `10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const tick of [0, 8, 12]) {
      if (tick > wMax) continue;
      ctx.fillText(String(tick), specBox.x - 5, specPy(tick));
    }

    // Horizontal dashed cutoff ceiling
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(specBox.x, cutY);
    ctx.lineTo(specBox.x + specBox.w, cutY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.heat;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${L.bandEdgeLabel} (${iso('8.00')})`, specBox.x + 6, cutY - 3);

    // Mode dots (1..20 in passband blue, 21 popped above cutoff in orange)
    const slot = specBox.w / model.n;
    for (let i = 0; i < model.n; i++) {
      const cx = specBox.x + (i + 0.5) * slot;
      const cy = specPy(model.modes.frequencies[i]);
      const isDefectMode = i === model.n - 1;

      ctx.strokeStyle = isDefectMode ? p.heat : withAlpha(p.cold, 0.5);
      ctx.lineWidth = isDefectMode ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, yZero);
      ctx.lineTo(cx, cy);
      ctx.stroke();

      ctx.fillStyle = isDefectMode ? p.heat : p.cold;
      ctx.beginPath();
      ctx.arc(cx, cy, isDefectMode ? 4.8 : 2.8, 0, Math.PI * 2);
      ctx.fill();

      if (i === 0 || i === 10 || i === model.n - 1) {
        ctx.font = `${isDefectMode ? 700 : 500} 10px ${p.fontUi}`;
        ctx.fillStyle = isDefectMode ? p.heat : p.ink2;
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(String(i + 1), cx, yZero + 4);
      }
    }

    // Callout beside the popped defect mode
    const topX = specBox.x + (model.n - 0.5) * slot;
    const topY = specPy(model.omega);
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.heat;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(L.defectBadge, topX - 9, topY);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [model, playing, narrow, props.lang]);

  const activeOmega =
    model.kind === 'mode' ? model.omega : model.kind === 'pluck' ? model.omega1 : model.omega;

  const summary =
    model.kind === 'mode'
      ? L.describeMode(model.n, model.p, model.boundary, model.omega)
      : model.kind === 'pluck'
        ? L.describePluck(model.n, model.omega1, model.fundPct)
        : L.describeDefect(model.n, model.omega, model.ratio);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${summary}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.72 : 1.65}
      live={live}
      tasks={tasks}
      onReset={handleReset}
      readout={
        <div class="gas-readout">
          <span>
            {L.readN}:{' '}
            <bdi class="ltr">
              <b class="q">{model.n}</b>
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
                background: model.kind === 'defect' ? 'var(--heat)' : 'var(--cold)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.readOmega}:{' '}
            <bdi class="ltr">
              <b class="q">{activeOmega.toFixed(2)}</b> rad/s
            </bdi>
          </span>
          {model.kind === 'mode' && (
            <span>
              {L.readNodes}:{' '}
              <bdi class="ltr">
                <b class="q">{model.p - 1}</b>
              </bdi>
            </span>
          )}
          {model.kind === 'pluck' && (
            <span>
              {L.readFundShare}:{' '}
              <bdi class="ltr">
                <b class="q">{model.fundPct.toFixed(1)}</b>%
              </bdi>
            </span>
          )}
          {model.kind === 'defect' && (
            <span>
              {L.readCutoffRatio}:{' '}
              <bdi class="ltr">
                <b class="q">{model.ratio.toFixed(2)}</b>
              </bdi>
            </span>
          )}
        </div>
      }
      controls={
        <>
          <div class="group">
            <Toggle label={L.viewMode} on={view === 'mode'} onChange={() => handleSelectView('mode')} swatch="var(--cold)" />
            <Toggle label={L.viewPluck} on={view === 'pluck'} onChange={() => handleSelectView('pluck')} swatch="var(--work)" />
            <Toggle label={L.viewDefect} on={view === 'defect'} onChange={() => handleSelectView('defect')} swatch="var(--heat)" />
          </div>
          {view === 'mode' && (
            <div class="group">
              <Toggle label={L.boundFixed} on={boundary === 'fixed'} onChange={() => setBoundary('fixed')} />
              <Toggle label={L.boundFree} on={boundary === 'free'} onChange={() => setBoundary('free')} />
            </div>
          )}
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
          {view !== 'defect' && (
            <Slider
              label={L.nLabel}
              min={3}
              max={20}
              step={1}
              value={nMasses}
              format={(v) => String(Math.round(v))}
              onChange={handleChangeN}
            />
          )}
          {view === 'mode' && (
            <Slider
              label={L.pLabel}
              min={1}
              max={nMasses}
              step={1}
              value={clamp(modeP, 1, nMasses)}
              format={(v) => String(Math.round(v))}
              onChange={(v) => setModeP(cleanP(v, nMasses, 1))}
            />
          )}
        </>
      }
    />
  );
}
