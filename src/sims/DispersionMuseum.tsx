/**
 * Dispersion relation museum and live packet race (lesson 14.1, figure fig-14-1a).
 *
 * Four dispersion exhibits plotted together on k in [0, 2*pi] rad/m (selected family bold in blue):
 *   - 'nondispersive' (default): omega(k) = v |k|, v = 2.0 m/s (v_p = v_g = 2.00 m/s, omega'' = 0.000).
 *   - 'water': deep water omega(k) = sqrt(g |k|), g = 9.81 m/s^2 (v_g = v_p / 2, omega'' < 0).
 *   - 'lattice': 1-D chain omega(k) = omega_max |sin(k a / 2)|, omega_max = 8.0 rad/s, a = 0.5 m
 *     (Brillouin zone edge at k = pi/a = 6.283 rad/m; tangent flattens near 0 at k0 = 5.5).
 *   - 'material': lossless Lorentz lower-polariton sketch omega_mat(k), omega0 = 8.0 rad/s,
 *     omega_p = 6.0 rad/s, c = 2.0 m/s (approaches c/n0 = 1.60 m/s at small k and omega0 = 8.0 at large k).
 *
 * Top panel: 4-exhibit dispersion museum omega(k) with (k0, omega(k0)) marker, orange dashed chord
 * from the origin (slope v_p), green solid tangent at k0 (slope v_g), and curvature annotation omega''(k0).
 * Bottom panel: live packet race evolved via propagateDispersive (N = 512 FFT grid) comparing the
 * selected medium's wave packet (blue carrier + envelope) against a muted dashed nondispersive
 * reference envelope (v = 2.0 m/s), showing rigid translation vs. spreading and lag.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  envelopeMagnitude,
  gaussianPacket,
  groupVelocity,
  groupVelocityDispersion,
  omegaDeepWater,
  omegaLattice,
  omegaMaterialSketch,
  omegaNondispersive,
  phaseVelocity,
  propagateDispersive,
  type DispersionFn,
} from '~/physics/waves';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type MuseumFamily = 'nondispersive' | 'water' | 'lattice' | 'material';
export type DispersionMuseumTaskId =
  | 'museum-nondispersive'
  | 'museum-water'
  | 'museum-lattice-edge'
  | 'museum-material';

export interface DispersionMuseumProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  family?: MuseumFamily;
  k0?: number;
  tasks?: DispersionMuseumTaskId[];
}

const DEFAULT_FIG_ID = 'fig-14-1a';

// Dispersion parameters
const V_NONDISP = 2.0; // m/s (also the nondispersive race reference speed)
const G_WATER = 9.81; // m/s^2
const OMEGA_MAX_LATTICE = 8.0; // rad/s
const A_LATTICE = 0.5; // m => Brillouin zone edge k_BZ = pi / a = 2*pi ~ 6.283 rad/m
const OMEGA0_MAT = 8.0; // rad/s
const OMEGAP_MAT = 6.0; // rad/s
const C_MAT = 2.0; // m/s

// Museum axes
const K_AXIS_MAX = 2 * Math.PI; // 6.283 rad/m (exact BZ edge pi/a)
const OMEGA_AXIS_MAX = 13.0; // rad/s (fits all 4 exhibits on one shared scale)

// Packet race FFT grid: [-10, 70] m (N = 512), displayed on [0, 60] m
const X_VIEW_MIN = 0;
const X_VIEW_MAX = 60;
const X_FFT_MIN = -10;
const X_FFT_SPAN = 80;
const FFT_N = 512;
const DX = X_FFT_SPAN / FFT_N; // 0.15625 m
const X0 = 10; // m (starting line)
const X_FINISH = 50; // m (reference finish line)
const SIGMA_RACE = 1.4; // m (narrowband enough for k0 >= 0.5, spreads clearly during 20 s race)
const T_RACE = (X_FINISH - X0) / V_NONDISP; // 20.0 s
const TIME_SCALE = 2.8; // wall s -> physical s (~7.1 s per full race loop)

const X_FFT = new Float64Array(FFT_N);
for (let i = 0; i < FFT_N; i++) X_FFT[i] = X_FFT_MIN + i * DX;

const VIEW_START_IDX = Math.max(0, Math.floor((X_VIEW_MIN - X_FFT_MIN) / DX));
const VIEW_END_IDX = Math.min(FFT_N - 1, Math.ceil((X_VIEW_MAX - X_FFT_MIN) / DX));

const FAMILIES: readonly MuseumFamily[] = ['nondispersive', 'water', 'lattice', 'material'];

const DISPERSION_FNS: Record<MuseumFamily, DispersionFn> = {
  nondispersive: (k) => omegaNondispersive(k, V_NONDISP),
  water: (k) => omegaDeepWater(k, G_WATER),
  lattice: (k) => omegaLattice(k, OMEGA_MAX_LATTICE, A_LATTICE),
  material: (k) => omegaMaterialSketch(k, OMEGA0_MAT, OMEGAP_MAT, C_MAT),
};

const STEP_PRESETS: Record<string, { family: MuseumFamily; k0: number }> = {
  'museum-nondispersive': { family: 'nondispersive', k0: 2.5 },
  'museum-water': { family: 'water', k0: 2.5 },
  'museum-lattice-edge': { family: 'lattice', k0: 5.5 },
  'museum-material': { family: 'material', k0: 2.5 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanFamily = (v: unknown, d: MuseumFamily): MuseumFamily =>
  v === 'nondispersive' || v === 'water' || v === 'lattice' || v === 'material' ? v : d;

const cleanK0 = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 4) / 4, 1.0, 5.5) : d;

const formatCurvature = (w2: number): string => (Math.abs(w2) < 5e-4 ? 0 : w2).toFixed(3);

function drawDot(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  color: string,
  paper: string,
  radius = 5.0,
) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = paper;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(sx, sy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

const TEXT = {
  en: {
    task: {
      'museum-nondispersive':
        'On Nondispersive (k₀ = 2.50 rad/m), check that ω(k) is a straight line with ω″ = 0.000 m²/s and the blue packet stays locked onto the reference envelope.',
      'museum-water':
        'Switch to Deep water (k₀ = 2.50 rad/m): the concave curve has ω″ < 0 and v_g = v_p/2, so the packet lags and spreads behind the v = 2.0 m/s reference.',
      'museum-lattice-edge':
        'Switch to Lattice at k₀ = 5.50 rad/m near the Brillouin zone edge π/a: the tangent flattens toward zero and the packet crawls while spreading rapidly.',
      'museum-material':
        'Switch to Material sketch (k₀ = 2.50 rad/m): the lower branch bends smoothly below c/n₀ toward the resonance ceiling ω₀ = 8.0 rad/s.',
    } satisfies Record<DispersionMuseumTaskId, string>,
    label:
      'Live figure: four-exhibit dispersion museum ω(k) above a live wave-packet race comparing the selected medium against a nondispersive reference envelope.',
    familyName: {
      nondispersive: 'Nondispersive',
      water: 'Deep water',
      lattice: 'Lattice',
      material: 'Material sketch',
    } satisfies Record<MuseumFamily, string>,
    familyFormula: {
      nondispersive: 'ω = v|k|',
      water: 'ω = √(g|k|)',
      lattice: 'ω = ω_max|sin(ka/2)|',
      material: 'ω_mat(k) < ω₀',
    } satisfies Record<MuseumFamily, string>,
    k0Slider: 'wavenumber k₀ (rad/m)',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    vpReadout: 'phase velocity v_p',
    vgReadout: 'group velocity v_g',
    curvReadout: 'curvature ω″(k₀)',
    xAxisK: 'wavenumber k (rad/m)',
    yAxisOmega: 'ω (rad/s)',
    xAxisPos: 'position x (m)',
    yAxisPsi: 'Re ψ',
    topTitle: (fam: string, formula: string, k0: number) =>
      `Dispersion museum — ${fam} (${formula}) at k₀ = ${k0.toFixed(2)} rad/m`,
    botTitle: 'Packet race: selected medium vs. nondispersive reference (v = 2.0 m/s)',
    chordLegend: 'v_p = ω₀/k₀',
    tanLegend: 'v_g = dω/dk',
    curvBadge: (w2Str: string) => `ω″ = ${w2Str} m²/s`,
    selectedTag: (fam: string) => `${fam} packet`,
    refTag: 'nondispersive ref (v = 2.0 m/s)',
    bzTag: 'π/a',
    resTag: 'ω₀ = 8',
    maxTag: 'ω_max = 8',
    describe: (fam: string, k0: number, vp: number, vg: number, w2Str: string) =>
      `${fam}, k₀ = ${k0.toFixed(2)} rad/m: phase velocity v_p = ${vp.toFixed(2)} m/s, group velocity v_g = ${vg.toFixed(2)} m/s, curvature ω″(k₀) = ${w2Str} m²/s.`,
  },
  he: {
    task: {
      'museum-nondispersive': `בתווך חסר נפיצה (${iso('k₀ = 2.50 rad/m')}), ודאו שיחס הנפיצה ${iso('ω(k)')} הוא קו ישר עם עקמומיות ${iso('ω″ = 0.000 m²/s')} וחבילת הגלים הכחולה צמודה למעטפת הייחוס.`,
      'museum-water': `עברו למים עמוקים (${iso('k₀ = 2.50 rad/m')}): לעקומה הקעורה יש ${iso('ω″ < 0')} ו־${iso('v_g = v_p/2')}, ולכן חבילת הגלים מפגרת ומתרחבת מאחורי ייחוס ${iso('v = 2.0 m/s')}.`,
      'museum-lattice-edge': `עברו לסריג ב־${iso('k₀ = 5.50 rad/m')} סמוך לשפת אזור ברילואן ${iso('π/a')}: המשיק משתטח כמעט לאפס וחבילת הגלים זוחלת ומתרחבת במהירות.`,
      'museum-material': `עברו למתאר חומר (${iso('k₀ = 2.50 rad/m')}): הענף התחתון מתעקם מתחת ל־${iso('c/n₀')} ושואף לתקרת התהודה ${iso('ω₀ = 8.0 rad/s')}.`,
    } satisfies Record<DispersionMuseumTaskId, string>,
    label: `איור חי: מוזיאון ארבעת יחסי הנפיצה ${iso('ω(k)')} מעל מרוץ חבילות גלים חי המשווה את התווך הנבחר למעטפת ייחוס חסרת נפיצה.`,
    familyName: {
      nondispersive: 'חסר נפיצה',
      water: 'מים עמוקים',
      lattice: 'סריג',
      material: 'מתאר חומר',
    } satisfies Record<MuseumFamily, string>,
    familyFormula: {
      nondispersive: 'ω = v|k|',
      water: 'ω = √(g|k|)',
      lattice: 'ω = ω_max|sin(ka/2)|',
      material: 'ω_mat(k) < ω₀',
    } satisfies Record<MuseumFamily, string>,
    k0Slider: `מספר גל ${iso('k₀ (rad/m)')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    vpReadout: `מהירות פאזה ${iso('v_p')}`,
    vgReadout: `מהירות חבורה ${iso('v_g')}`,
    curvReadout: `עקמומיות ${iso('ω″(k₀)')}`,
    xAxisK: `מספר גל ${iso('k (rad/m)')}`,
    yAxisOmega: iso('ω (rad/s)'),
    xAxisPos: `מיקום ${iso('x (m)')}`,
    yAxisPsi: iso('Re ψ'),
    topTitle: (fam: string, formula: string, k0: number) =>
      `מוזיאון יחסי נפיצה — ${fam} (${iso(formula)}) ב־${iso(`k₀ = ${k0.toFixed(2)} rad/m`)}`,
    botTitle: `מרוץ חבילות גלים: תווך נבחר מול ייחוס חסר נפיצה (${iso('v = 2.0 m/s')})`,
    chordLegend: iso('v_p = ω₀/k₀'),
    tanLegend: iso('v_g = dω/dk'),
    curvBadge: (w2Str: string) => iso(`ω″ = ${w2Str} m²/s`),
    selectedTag: (fam: string) => `חבילה: ${fam}`,
    refTag: `ייחוס חסר נפיצה (${iso('v = 2.0 m/s')})`,
    bzTag: iso('π/a'),
    resTag: iso('ω₀ = 8'),
    maxTag: iso('ω_max = 8'),
    describe: (fam: string, k0: number, vp: number, vg: number, w2Str: string) =>
      `${fam}, ${iso(`k₀ = ${k0.toFixed(2)} rad/m`)}: מהירות פאזה ${iso(`${vp.toFixed(2)} m/s`)}, מהירות חבורה ${iso(`${vg.toFixed(2)} m/s`)}, עקמומיות ${iso(`ω″(k₀) = ${w2Str} m²/s`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function DispersionMuseum(props: DispersionMuseumProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    family: cleanFamily(props.family, 'nondispersive'),
    k0: cleanK0(props.k0, 2.5),
  };

  const [family, setFamily] = useState<MuseumFamily>(base.family);
  const [k0, setK0] = useState<number>(base.k0);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is DispersionMuseumTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextFam = st.family !== undefined ? cleanFamily(st.family, base.family) : preset?.family;
        const nextK0 = typeof st.k0 === 'number' ? cleanK0(st.k0, base.k0) : preset?.k0;
        let resetClock = false;
        if (nextFam !== undefined) {
          setFamily(nextFam);
          resetClock = true;
        }
        if (nextK0 !== undefined) {
          setK0(nextK0);
          resetClock = true;
        }
        if (resetClock) tAnchorRef.current = lastRawTRef.current;
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  const model = useMemo(() => {
    const omegaFn = DISPERSION_FNS[family];
    const omega0 = omegaFn(k0);
    const vp = phaseVelocity(omegaFn, k0);
    const vg = groupVelocity(omegaFn, k0);
    const w2 = groupVelocityDispersion(omegaFn, k0);
    const w2Str = formatCurvature(w2);
    const psi0 = gaussianPacket(X_FFT, k0, SIGMA_RACE, X0);
    return { omegaFn, omega0, vp, vg, w2, w2Str, psi0 };
  }, [family, k0]);

  useEffect(() => {
    setLive(L.describe(L.familyName[family], k0, model.vp, model.vg, model.w2Str));
    const t = props.tasks;
    if (t?.includes('museum-nondispersive') && family === 'nondispersive') {
      markTask(`${figId}:museum-nondispersive`);
    }
    if (t?.includes('museum-water') && family === 'water') {
      markTask(`${figId}:museum-water`);
    }
    if (t?.includes('museum-lattice-edge') && family === 'lattice' && k0 >= 5.0) {
      markTask(`${figId}:museum-lattice-edge`);
    }
    if (t?.includes('museum-material') && family === 'material') {
      markTask(`${figId}:museum-material`);
    }
  }, [family, k0, model.vp, model.vg, model.w2Str, figId]);

  const handleSelectFamily = (next: MuseumFamily) => {
    setFamily(next);
    tAnchorRef.current = lastRawTRef.current;
  };

  const handleReset = () => {
    setFamily(base.family);
    setK0(base.k0);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const { omegaFn, omega0, vg, w2Str, psi0 } = model;

    // Periodic packet race synchronized to the v = 2.0 m/s reference finish at x = 50 m
    const elapsedWall = Math.max(0, t - tAnchorRef.current);
    const simT = (((elapsedWall * TIME_SCALE) % T_RACE) + T_RACE) % T_RACE;

    const state = propagateDispersive(psi0.re, psi0.im, DX, omegaFn, simT);
    const env = envelopeMagnitude(state.re, state.im);

    const splitY = vw.h * 0.54;
    const leftPad = narrow ? 48 : 54;
    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 16, t: 28, b: 36 });
    const botBox = insetBox({ x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 }, { l: leftPad, r: 16, t: 22, b: 40 });

    // --- Top panel: 4-exhibit dispersion museum omega(k) on k in [0, 6.28] rad/m ---
    const topPlot = makePlot(
      topBox,
      {
        min: 0,
        max: K_AXIS_MAX,
        ticks: narrow ? [0, 2, 4, 6] : [0, 1, 2, 3, 4, 5, 6],
        format: (v) => v.toFixed(0),
        label: L.xAxisK,
      },
      {
        min: 0,
        max: OMEGA_AXIS_MAX,
        ticks: narrow ? [0, 4, 8, 12] : [0, 4, 8, 12],
        format: (v) => v.toFixed(0),
        label: L.yAxisOmega,
      },
    );
    drawAxes(ctx, topPlot, p, { dir });

    // Top panel title (keep clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(
      L.topTitle(L.familyName[family], L.familyFormula[family], k0),
      14,
      10,
      Math.max(80, vw.w - 104),
    );
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x, topBox.y - 2, topBox.w, topBox.h + 4);
    ctx.clip();

    // Subtle resonance / ceiling guide at omega = 8.0 rad/s for lattice or material
    if (family === 'lattice' || family === 'material') {
      const yCeil = topPlot.py(OMEGA0_MAT);
      ctx.strokeStyle = withAlpha(p.ink2, 0.34);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(topBox.x, yCeil);
      ctx.lineTo(topBox.x + topBox.w, yCeil);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `600 9.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(family === 'lattice' ? L.maxTag : L.resTag, topBox.x + topBox.w - 6, yCeil - 3);
    }

    // Subtle Brillouin zone edge label at right edge k = pi/a
    if (family === 'lattice') {
      const xBz = topPlot.px(K_AXIS_MAX) - 1;
      ctx.strokeStyle = withAlpha(p.ink2, 0.42);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xBz, topBox.y);
      ctx.lineTo(xBz, topBox.y + topBox.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `600 9.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(L.bzTag, xBz - 4, topBox.y + 4);
    }

    // Draw all 3 unselected dispersion exhibits faintly for direct comparison
    for (const fam of FAMILIES) {
      if (fam === family) continue;
      drawCurve(ctx, topPlot, DISPERSION_FNS[fam], {
        color: withAlpha(p.ink2, 0.27),
        width: 1.45,
        samples: 180,
      });
    }

    // Draw selected dispersion curve bold in blue
    drawCurve(ctx, topPlot, omegaFn, {
      color: p.cold,
      width: 2.6,
      samples: 200,
    });

    // Coordinate guides for operating point (k0, omega0)
    const k0Px = topPlot.px(k0);
    const w0Px = topPlot.py(omega0);
    ctx.strokeStyle = withAlpha(p.ink2, 0.34);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(k0Px, topBox.y + topBox.h);
    ctx.lineTo(k0Px, w0Px);
    ctx.lineTo(topBox.x, w0Px);
    ctx.stroke();
    ctx.setLineDash([]);

    // Orange dashed chord from (0, 0) to (k0, omega0) — slope v_p
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.0;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(topPlot.px(0), topPlot.py(0));
    ctx.lineTo(k0Px, w0Px);
    ctx.stroke();
    ctx.setLineDash([]);

    // Green solid tangent at (k0, omega0) — slope v_g
    const dkTan = 1.65;
    const kL = Math.max(0, k0 - dkTan);
    const kR = Math.min(K_AXIS_MAX, k0 + dkTan);
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(topPlot.px(kL), topPlot.py(omega0 + vg * (kL - k0)));
    ctx.lineTo(topPlot.px(kR), topPlot.py(omega0 + vg * (kR - k0)));
    ctx.stroke();

    // Operating point dot (k0, omega0)
    drawDot(ctx, k0Px, w0Px, p.ink, p.paper, 5.1);
    ctx.restore();

    // Compact legend & curvature annotation inside top-left of top panel
    ctx.save();
    ctx.font = `700 10px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.heat;
    ctx.fillText(`--- ${L.chordLegend}`, topBox.x + 7, topBox.y + 5);
    ctx.fillStyle = p.work;
    ctx.fillText(`— ${L.tanLegend}`, topBox.x + 7, topBox.y + 19);
    ctx.fillStyle = p.cold;
    ctx.fillText(L.curvBadge(w2Str), topBox.x + 7, topBox.y + 33);
    ctx.restore();

    // --- Bottom panel: Live packet race (selected medium vs. nondispersive reference) ---
    const botPlot = makePlot(
      botBox,
      {
        min: X_VIEW_MIN,
        max: X_VIEW_MAX,
        ticks: narrow ? [0, 20, 40, 60] : [0, 10, 20, 30, 40, 50, 60],
        format: (v) => v.toFixed(0),
        label: L.xAxisPos,
      },
      {
        min: -1.25,
        max: 1.25,
        ticks: [-1, 0, 1],
        format: (v) => (v < 0 ? `−${Math.abs(v).toFixed(0)}` : v.toFixed(0)),
        label: L.yAxisPsi,
      },
    );
    drawAxes(ctx, botPlot, p, { dir });

    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 18, Math.max(80, botBox.w - 4));
    ctx.restore();

    // Zero baseline
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.34);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(botBox.x, botPlot.py(0));
    ctx.lineTo(botBox.x + botBox.w, botPlot.py(0));
    ctx.stroke();
    ctx.restore();

    const xRef = X0 + V_NONDISP * simT;
    const xSel = X0 + vg * simT;
    const inv4s2 = 1 / (4 * SIGMA_RACE * SIGMA_RACE);

    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Nondispersive reference envelope (v = 2.0 m/s): subtle fill + muted dashed upper/lower outline
    ctx.fillStyle = withAlpha(p.ink2, 0.08);
    ctx.beginPath();
    for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
      const dxRef = X_FFT[i] - xRef;
      const eRef = Math.exp(-dxRef * dxRef * inv4s2);
      const sx = botPlot.px(X_FFT[i]);
      const sy = botPlot.py(eRef);
      if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    for (let i = VIEW_END_IDX; i >= VIEW_START_IDX; i--) {
      const dxRef = X_FFT[i] - xRef;
      const eRef = Math.exp(-dxRef * dxRef * inv4s2);
      ctx.lineTo(botPlot.px(X_FFT[i]), botPlot.py(-eRef));
    }
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = withAlpha(p.ink2, 0.65);
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    for (const sign of [1, -1]) {
      ctx.beginPath();
      for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
        const dxRef = X_FFT[i] - xRef;
        const eRef = Math.exp(-dxRef * dxRef * inv4s2);
        const sx = botPlot.px(X_FFT[i]);
        const sy = botPlot.py(sign * eRef);
        if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Vertical reference centroid guide
    const xRefPx = botPlot.px(xRef);
    ctx.strokeStyle = withAlpha(p.ink2, 0.42);
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(xRefPx, botPlot.py(-1.02));
    ctx.lineTo(xRefPx, botPlot.py(1.02));
    ctx.stroke();
    ctx.setLineDash([]);

    // Selected medium envelope fill
    ctx.fillStyle = withAlpha(p.cold, 0.11);
    ctx.beginPath();
    for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
      const sx = botPlot.px(X_FFT[i]);
      const sy = botPlot.py(env[i]);
      if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    for (let i = VIEW_END_IDX; i >= VIEW_START_IDX; i--) {
      ctx.lineTo(botPlot.px(X_FFT[i]), botPlot.py(-env[i]));
    }
    ctx.closePath();
    ctx.fill();

    // Selected medium blue carrier Re[psi(x, t)]
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 1.85;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
      const sx = botPlot.px(X_FFT[i]);
      const sy = botPlot.py(state.re[i]);
      if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Selected medium solid envelope +/-|psi(x, t)|
    ctx.strokeStyle = withAlpha(p.cold, 0.82);
    ctx.lineWidth = 1.45;
    for (const sign of [1, -1]) {
      ctx.beginPath();
      for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
        const sx = botPlot.px(X_FFT[i]);
        const sy = botPlot.py(sign * env[i]);
        if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }

    // Selected medium centroid dot on upper envelope peak
    const xSelPx = botPlot.px(xSel);
    const selIdx = clamp(Math.round((xSel - X_FFT_MIN) / DX), 0, FFT_N - 1);
    drawDot(ctx, xSelPx, botPlot.py(env[selIdx]), p.work, p.paper, 4.8);
    ctx.restore();

    // Compact legend inside top-left of bottom panel
    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.selectedTag(L.familyName[family])}`, botBox.x + 7, botBox.y + 5);
    ctx.fillStyle = p.ink2;
    ctx.fillText(`--- ${L.refTag}`, botBox.x + 7, botBox.y + 19);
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
      label={`${L.label} ${L.describe(L.familyName[family], k0, model.vp, model.vg, model.w2Str)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.8 : 1.36}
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
            {L.vpReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.vp.toFixed(2)}</b> m/s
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
            {L.vgReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.vg.toFixed(2)}</b> m/s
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
            {L.curvReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.w2Str}</b> m²/s
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {FAMILIES.map((fam) => (
              <Toggle
                key={fam}
                label={L.familyName[fam]}
                on={family === fam}
                onChange={() => handleSelectFamily(fam)}
                swatch={
                  fam === 'nondispersive'
                    ? 'var(--work)'
                    : fam === 'water'
                      ? 'var(--cold)'
                      : fam === 'lattice'
                        ? 'var(--ink)'
                        : 'var(--heat)'
                }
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
            label={L.k0Slider}
            min={1.0}
            max={5.5}
            step={0.25}
            value={k0}
            format={(v) => v.toFixed(2)}
            onChange={(v) => {
              setK0(cleanK0(v, base.k0));
              tAnchorRef.current = lastRawTRef.current;
            }}
          />
        </>
      }
    />
  );
}
