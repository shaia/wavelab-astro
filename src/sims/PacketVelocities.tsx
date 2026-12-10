/**
 * Wave-packet phase velocity vs. group velocity across four dispersion families (lesson 13.1, figure fig-13-1a).
 *
 * Families:
 *   - 'water' (default): deep water omega(k) = sqrt(g |k|), g = 9.81 m/s^2 (exact v_g / v_p = 0.500).
 *   - 'nondispersive': omega(k) = v |k|, v = 2.0 m/s (v_g = v_p = 2.00 m/s, ratio = 1.000).
 *   - 'plasma': waveguide / plasma omega(k) = sqrt(omega_c^2 + c^2 k^2), omega_c = 4.0 rad/s, c = 2.0 m/s
 *     (at k0 = 2.0: v_p = 2.83 m/s > c, v_g = 1.41 m/s < c, v_p v_g = c^2 = 4.00).
 *   - 'lattice': 1-D monatomic lattice omega(k) = omega_max |sin(k a / 2)|, omega_max = 8.0 rad/s, a = 0.4 m.
 *
 * Top panel: exact FFT propagation via propagateDispersive on a 512-point grid covering [-10, 70] m,
 * displayed on x in [0, 60] m. Blue carrier Re[psi(x, t)], orange envelope +/-|psi(x, t)|, green tracker
 * dot on the envelope centroid x_c(t) = x_0 + v_g t with trail, and orange tracker dot on a tracked carrier
 * crest x_crest(t) = x_0 + v_p t (wrapping cleanly by an integer number of wavelengths when exiting the front
 * of the packet) with trail.
 * Bottom panel: omega(k) dispersion curve with (k_0, omega_0) marker, orange dashed chord from (0, 0)
 * of slope v_p, and green solid tangent line at k_0 of slope v_g.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  envelopeMagnitude,
  gaussianPacket,
  groupVelocity,
  omegaDeepWater,
  omegaLattice,
  omegaNondispersive,
  omegaPlasma,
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

export type PacketFamily = 'water' | 'nondispersive' | 'plasma' | 'lattice';
export type PacketVelocitiesTaskId =
  | 'deep-water-crests'
  | 'nondispersive-lock'
  | 'plasma-superluminal';

export interface PacketVelocitiesProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  family?: PacketFamily;
  k0?: number;
  sigma0?: number;
  tasks?: PacketVelocitiesTaskId[];
}

const DEFAULT_FIG_ID = 'fig-13-1a';

// Physical dispersion parameters
const G_WATER = 9.81; // m/s^2
const V_NONDISP = 2.0; // m/s
const OMEGA_C = 4.0; // rad/s
const C_PLASMA = 2.0; // m/s
const OMEGA_MAX = 8.0; // rad/s
const A_LATTICE = 0.4; // m

// Spatial window [0, 60] m embedded inside padded periodic FFT grid [-10, 70] m (N = 512)
const X_VIEW_MIN = 0;
const X_VIEW_MAX = 60;
const X_FFT_MIN = -10;
const X_FFT_SPAN = 80;
const FFT_N = 512;
const DX = X_FFT_SPAN / FFT_N; // 0.15625 m
const X0 = 12; // m
const X_WRAP = 50; // m
const TIME_SCALE = 2.8; // wall s -> physical s for smooth visual speed
const K_AXIS_MAX = 8.0; // rad/m

const X_FFT = new Float64Array(FFT_N);
for (let i = 0; i < FFT_N; i++) X_FFT[i] = X_FFT_MIN + i * DX;

const VIEW_START_IDX = Math.max(0, Math.floor((X_VIEW_MIN - X_FFT_MIN) / DX));
const VIEW_END_IDX = Math.min(FFT_N - 1, Math.ceil((X_VIEW_MAX - X_FFT_MIN) / DX));

const FAMILIES: readonly PacketFamily[] = ['water', 'nondispersive', 'plasma', 'lattice'];

const STEP_PRESETS: Record<string, { family: PacketFamily; k0: number; sigma0: number }> = {
  'deep-water-crests': { family: 'water', k0: 4.0, sigma0: 3.0 },
  'nondispersive-lock': { family: 'nondispersive', k0: 4.0, sigma0: 3.0 },
  'plasma-superluminal': { family: 'plasma', k0: 2.0, sigma0: 3.0 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanFamily = (v: unknown, d: PacketFamily): PacketFamily =>
  v === 'water' || v === 'nondispersive' || v === 'plasma' || v === 'lattice' ? v : d;

const cleanK0 = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 5) / 5, 1.0, 6.0) : d;

const cleanSigma0 = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 1.5, 5.0) : d;

function dispersionOf(family: PacketFamily): DispersionFn {
  if (family === 'water') return (k) => omegaDeepWater(k, G_WATER);
  if (family === 'nondispersive') return (k) => omegaNondispersive(k, V_NONDISP);
  if (family === 'plasma') return (k) => omegaPlasma(k, OMEGA_C, C_PLASMA);
  return (k) => omegaLattice(k, OMEGA_MAX, A_LATTICE);
}

function omegaAxisSpec(family: PacketFamily, narrow: boolean): { max: number; ticks: number[] } {
  if (family === 'nondispersive') {
    return { max: 16.8, ticks: narrow ? [0, 8, 16] : [0, 4, 8, 12, 16] };
  }
  if (family === 'plasma') {
    return { max: 18.0, ticks: narrow ? [0, 6, 12, 18] : [0, 4, 8, 12, 16] };
  }
  return { max: 10.0, ticks: narrow ? [0, 5, 10] : [0, 2, 4, 6, 8, 10] };
}

/** Linearly sample an FFT grid array at physical position x inside [X_FFT_MIN, X_FFT_MIN + X_FFT_SPAN). */
function sampleGrid(arr: Float64Array, x: number): number {
  const f = (x - X_FFT_MIN) / DX;
  const i0 = Math.floor(f);
  if (i0 < 0 || i0 >= FFT_N - 1) return 0;
  const frac = f - i0;
  return arr[i0] * (1 - frac) + arr[i0 + 1] * frac;
}

function drawDot(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  color: string,
  paper: string,
  radius = 5.2,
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
      'deep-water-crests':
        'On Deep water (k₀ = 4.0 rad/m), watch orange carrier crests born at the rear overtake the green envelope centroid at v_p = 1.57 m/s = 2 v_g.',
      'nondispersive-lock':
        'Switch to Nondispersive (v = 2.0 m/s): the chord and tangent coincide, v_g / v_p = 1.000, and the orange crest stays locked to the green centroid.',
      'plasma-superluminal':
        'Switch to Plasma at k₀ = 2.0 rad/m: v_p = 2.83 m/s exceeds c = 2.0 m/s, yet the packet energy travels at v_g = 1.41 m/s < c with v_p v_g = c².',
    } satisfies Record<PacketVelocitiesTaskId, string>,
    label:
      'Live figure: dispersive Gaussian wave packet evolving above its omega(k) dispersion curve, comparing phase velocity v_p (orange crest and chord) against group velocity v_g (green envelope centroid and tangent).',
    familyName: {
      water: 'Deep water',
      nondispersive: 'Nondispersive',
      plasma: 'Plasma',
      lattice: 'Lattice',
    } satisfies Record<PacketFamily, string>,
    familyFormula: {
      water: 'ω = √(g|k|)',
      nondispersive: 'ω = v|k|',
      plasma: 'ω = √(ω_c² + c²k²)',
      lattice: 'ω = ω_max|sin(ka/2)|',
    } satisfies Record<PacketFamily, string>,
    k0Slider: 'wavenumber k₀ (rad/m)',
    sigmaSlider: 'packet width σ₀ (m)',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    vpReadout: 'phase velocity v_p',
    vgReadout: 'group velocity v_g',
    ratioReadout: 'ratio v_g / v_p',
    xAxisPos: 'position x (m)',
    yAxisPsi: 'Re ψ',
    xAxisK: 'wavenumber k (rad/m)',
    yAxisOmega: 'ω (rad/s)',
    topTitle: (fam: string, formula: string, k0: number, sigma0: number) =>
      `${fam} (${formula}): k₀ = ${k0.toFixed(1)} rad/m, σ₀ = ${sigma0.toFixed(1)} m`,
    botTitle: 'Dispersion curve ω(k): chord slope v_p vs. tangent slope v_g',
    crestTag: 'crest (v_p)',
    envTag: 'envelope (v_g)',
    chordLegend: 'v_p = ω₀/k₀',
    tanLegend: 'v_g = dω/dk',
    asymptoteTag: 'ω = ck',
    bzTag: 'π/a',
    describe: (fam: string, k0: number, sigma0: number, vp: number, vg: number, ratio: number) =>
      `${fam}, k₀ = ${k0.toFixed(1)} rad/m, σ₀ = ${sigma0.toFixed(1)} m: phase velocity v_p = ${vp.toFixed(2)} m/s, group velocity v_g = ${vg.toFixed(2)} m/s, ratio v_g / v_p = ${ratio.toFixed(3)}.`,
  },
  he: {
    task: {
      'deep-water-crests': `במים עמוקים (${iso('k₀ = 4.0 rad/m')}), עקבו אחר פסגות הגל הנושא (כתום) הנוצרות מאחור ועוקפות את מרכז הכובד של המעטפת (ירוק) במהירות ${iso('v_p = 1.57 m/s = 2 v_g')}.`,
      'nondispersive-lock': `עברו לתווך חסר נפיצה (${iso('v = 2.0 m/s')}): המיתר והמשיק מתלכדים, ${iso('v_g / v_p = 1.000')}, והפסגה הכתומה נעולה על מרכז הכובד הירוק.`,
      'plasma-superluminal': `עברו לפלזמה ב־${iso('k₀ = 2.0 rad/m')}: מהירות הפאזה ${iso('v_p = 2.83 m/s')} גדולה מ־${iso('c = 2.0 m/s')}, אך חבילת הגלים נעה במהירות החבורה ${iso('v_g = 1.41 m/s < c')} ומתקיים ${iso('v_p v_g = c²')}.`,
    } satisfies Record<PacketVelocitiesTaskId, string>,
    label: `איור חי: חבילת גלים גאוסית מתקדמת מעל עקומת יחס הנפיצה ${iso('ω(k)')}, המשווה בין מהירות הפאזה ${iso('v_p')} (פסגת הגל הנושא והמיתר בכתום) לבין מהירות החבורה ${iso('v_g')} (מרכז הכובד של המעטפת והמשיק בירוק).`,
    familyName: {
      water: 'מים עמוקים',
      nondispersive: 'חסר נפיצה',
      plasma: 'פלזמה',
      lattice: 'סריג',
    } satisfies Record<PacketFamily, string>,
    familyFormula: {
      water: 'ω = √(g|k|)',
      nondispersive: 'ω = v|k|',
      plasma: 'ω = √(ω_c² + c²k²)',
      lattice: 'ω = ω_max|sin(ka/2)|',
    } satisfies Record<PacketFamily, string>,
    k0Slider: `מספר גל ${iso('k₀ (rad/m)')}`,
    sigmaSlider: `רוחב חבילה ${iso('σ₀ (m)')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    vpReadout: `מהירות פאזה ${iso('v_p')}`,
    vgReadout: `מהירות חבורה ${iso('v_g')}`,
    ratioReadout: `יחס ${iso('v_g / v_p')}`,
    xAxisPos: `מיקום ${iso('x (m)')}`,
    yAxisPsi: iso('Re ψ'),
    xAxisK: `מספר גל ${iso('k (rad/m)')}`,
    yAxisOmega: iso('ω (rad/s)'),
    topTitle: (fam: string, formula: string, k0: number, sigma0: number) =>
      `${fam} (${iso(formula)}): ${iso(`k₀ = ${k0.toFixed(1)} rad/m`)}, ${iso(`σ₀ = ${sigma0.toFixed(1)} m`)}`,
    botTitle: `יחס נפיצה ${iso('ω(k)')}: שיפוע המיתר ${iso('v_p')} מול שיפוע המשיק ${iso('v_g')}`,
    crestTag: `פסגה (${iso('v_p')})`,
    envTag: `מעטפת (${iso('v_g')})`,
    chordLegend: iso('v_p = ω₀/k₀'),
    tanLegend: iso('v_g = dω/dk'),
    asymptoteTag: iso('ω = ck'),
    bzTag: iso('π/a'),
    describe: (fam: string, k0: number, sigma0: number, vp: number, vg: number, ratio: number) =>
      `${fam}, ${iso(`k₀ = ${k0.toFixed(1)} rad/m`)}, ${iso(`σ₀ = ${sigma0.toFixed(1)} m`)}: מהירות פאזה ${iso(`${vp.toFixed(2)} m/s`)}, מהירות חבורה ${iso(`${vg.toFixed(2)} m/s`)}, יחס ${iso(`v_g / v_p = ${ratio.toFixed(3)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function PacketVelocities(props: PacketVelocitiesProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    family: cleanFamily(props.family, 'water'),
    k0: cleanK0(props.k0, 4.0),
    sigma0: cleanSigma0(props.sigma0, 3.0),
  };

  const [family, setFamily] = useState<PacketFamily>(base.family);
  const [k0, setK0] = useState<number>(base.k0);
  const [sigma0, setSigma0] = useState<number>(base.sigma0);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is PacketVelocitiesTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextFam = st.family !== undefined ? cleanFamily(st.family, base.family) : preset?.family;
        const nextK0 = typeof st.k0 === 'number' ? cleanK0(st.k0, base.k0) : preset?.k0;
        const nextSigma0 = typeof st.sigma0 === 'number' ? cleanSigma0(st.sigma0, base.sigma0) : preset?.sigma0;
        let resetClock = false;
        if (nextFam !== undefined) {
          setFamily(nextFam);
          resetClock = true;
        }
        if (nextK0 !== undefined) {
          setK0(nextK0);
          resetClock = true;
        }
        if (nextSigma0 !== undefined) {
          setSigma0(nextSigma0);
          resetClock = true;
        }
        if (resetClock) tAnchorRef.current = lastRawTRef.current;
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  const model = useMemo(() => {
    const omegaFn = dispersionOf(family);
    const omega0 = omegaFn(k0);
    const vp = phaseVelocity(omegaFn, k0);
    const vg = groupVelocity(omegaFn, k0);
    const ratio = vp !== 0 ? vg / vp : 0;
    const psi0 = gaussianPacket(X_FFT, k0, sigma0, X0);
    return { omegaFn, omega0, vp, vg, ratio, psi0 };
  }, [family, k0, sigma0]);

  useEffect(() => {
    setLive(L.describe(L.familyName[family], k0, sigma0, model.vp, model.vg, model.ratio));
    const t = props.tasks;
    if (t?.includes('deep-water-crests') && family === 'water') {
      markTask(`${figId}:deep-water-crests`);
    }
    if (t?.includes('nondispersive-lock') && family === 'nondispersive') {
      markTask(`${figId}:nondispersive-lock`);
    }
    if (t?.includes('plasma-superluminal') && family === 'plasma' && Math.abs(k0 - 2.0) <= 0.3) {
      markTask(`${figId}:plasma-superluminal`);
    }
  }, [family, k0, sigma0, model.vp, model.vg, model.ratio, figId]);

  const handleSelectFamily = (next: PacketFamily) => {
    setFamily(next);
    tAnchorRef.current = lastRawTRef.current;
  };

  const handleReset = () => {
    setFamily(base.family);
    setK0(base.k0);
    setSigma0(base.sigma0);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const { omegaFn, omega0, vp, vg, psi0 } = model;

    // Smooth periodic loop from x0 = 12 m to x_wrap = 50 m
    const tLoop = vg > 1e-4 ? (X_WRAP - X0) / vg : 20;
    const elapsedWall = Math.max(0, t - tAnchorRef.current);
    const simT = (((elapsedWall * TIME_SCALE) % tLoop) + tLoop) % tLoop;

    const state = propagateDispersive(psi0.re, psi0.im, DX, omegaFn, simT);
    const env = envelopeMagnitude(state.re, state.im);

    const splitY = vw.h * 0.52;
    const leftPad = narrow ? 48 : 54;
    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 16, t: 28, b: 36 });
    const botBox = insetBox({ x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 }, { l: leftPad, r: 16, t: 22, b: 40 });

    // --- Top panel: Live evolving wave packet on x in [0, 60] m ---
    const topPlot = makePlot(
      topBox,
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
    drawAxes(ctx, topPlot, p, { dir });

    // Panel titles (keep top title clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(
      L.topTitle(L.familyName[family], L.familyFormula[family], k0, sigma0),
      14,
      10,
      Math.max(80, vw.w - 104),
    );
    ctx.restore();

    // Zero baseline
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topBox.x, topPlot.py(0));
    ctx.lineTo(topBox.x + topBox.w, topPlot.py(0));
    ctx.stroke();
    ctx.restore();

    // Tracked envelope centroid x_c(t) = x_0 + v_g t and tracked carrier crest x_crest(t) = x_0 + v_p t
    const xC = X0 + vg * simT;
    const yEnvC = sampleGrid(env, xC);

    const lambda0 = (2 * Math.PI) / k0;
    const nWrap = Math.max(1, Math.round((4.2 * sigma0) / lambda0));
    const wrapSpan = nWrap * lambda0;
    const frontOffset = Math.min(0.55 * wrapSpan, 8.5);
    const dv = vp - vg;
    const rawCrest = X0 + vp * simT;
    let kWrap = 0;
    let xCrest = rawCrest;
    let tPassStart = 0;
    if (dv > 1e-6) {
      const rel = rawCrest - xC;
      if (rel > frontOffset) {
        kWrap = Math.ceil((rel - frontOffset) / wrapSpan);
        xCrest = rawCrest - kWrap * wrapSpan;
        tPassStart = ((kWrap - 1) * wrapSpan + frontOffset) / dv;
      }
    }
    const yCrest = sampleGrid(state.re, xCrest);
    const yCrestEnv = sampleGrid(env, xCrest);

    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x, topBox.y - 2, topBox.w, topBox.h + 4);
    ctx.clip();

    // Subtle translucent envelope fill
    ctx.fillStyle = withAlpha(p.cold, 0.08);
    ctx.beginPath();
    for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
      const sx = topPlot.px(X_FFT[i]);
      const sy = topPlot.py(env[i]);
      if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    for (let i = VIEW_END_IDX; i >= VIEW_START_IDX; i--) {
      ctx.lineTo(topPlot.px(X_FFT[i]), topPlot.py(-env[i]));
    }
    ctx.closePath();
    ctx.fill();

    // Blue real carrier Re[psi(x, t)]
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 1.9;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
      const sx = topPlot.px(X_FFT[i]);
      const sy = topPlot.py(state.re[i]);
      if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Orange envelope +/-|psi(x, t)|
    ctx.strokeStyle = withAlpha(p.heat, 0.8);
    ctx.lineWidth = 1.65;
    ctx.setLineDash([5, 3]);
    for (const sign of [1, -1]) {
      ctx.beginPath();
      for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
        const sx = topPlot.px(X_FFT[i]);
        const sy = topPlot.py(sign * env[i]);
        if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Green centroid trail (from x0 = 12 to xC along the envelope peak track)
    const xCStart = Math.max(X0, xC - 16);
    if (xC > xCStart + 0.15) {
      const gradG = ctx.createLinearGradient(topPlot.px(xCStart), 0, topPlot.px(xC), 0);
      gradG.addColorStop(0, withAlpha(p.work, 0.05));
      gradG.addColorStop(1, withAlpha(p.work, 0.85));
      ctx.strokeStyle = gradG;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(topPlot.px(xCStart), topPlot.py(yEnvC));
      ctx.lineTo(topPlot.px(xC), topPlot.py(yEnvC));
      ctx.stroke();
    }

    // Subtle vertical green guide marking envelope centroid x_c
    const xCPx = topPlot.px(xC);
    ctx.strokeStyle = withAlpha(p.work, 0.45);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(xCPx, topPlot.py(-yEnvC));
    ctx.lineTo(xCPx, topPlot.py(yEnvC));
    ctx.stroke();
    ctx.setLineDash([]);

    // Orange crest trail (recent wake of the tracked carrier crest along the upper envelope contour)
    const trailDur = Math.min(simT - tPassStart, 3.2 / Math.max(0.6, vp));
    if (trailDur > 0.05) {
      const nSteps = 18;
      const t0Trail = simT - trailDur;
      const xStartTrail = X0 + vp * t0Trail - kWrap * wrapSpan;
      const gradO = ctx.createLinearGradient(topPlot.px(xStartTrail), 0, topPlot.px(xCrest), 0);
      gradO.addColorStop(0, withAlpha(p.heat, 0.05));
      gradO.addColorStop(1, withAlpha(p.heat, 0.92));
      ctx.strokeStyle = gradO;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const inv4s2 = 1 / (4 * sigma0 * sigma0);
      const scaleEnd = yCrestEnv > 0.02 ? yCrest / yCrestEnv : 1;
      for (let s = 0; s <= nSteps; s++) {
        const tau = t0Trail + (s / nSteps) * trailDur;
        const xt = X0 + vp * tau - kWrap * wrapSpan;
        const xct = X0 + vg * tau;
        const rel = xt - xct;
        const yApprox = Math.exp(-rel * rel * inv4s2) * yEnvC * scaleEnd;
        const sx = topPlot.px(xt);
        const sy = topPlot.py(s === nSteps ? yCrest : yApprox);
        if (s === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }

    // Draw green envelope centroid dot (slightly larger so when locked on nondispersive it frames the orange crest dot)
    const locked = Math.abs(xCrest - xC) < 0.25 && Math.abs(yCrest - yEnvC) < 0.12;
    drawDot(ctx, xCPx, topPlot.py(yEnvC), p.work, p.paper, locked ? 6.8 : 5.5);
    drawDot(ctx, topPlot.px(xCrest), topPlot.py(yCrest), p.heat, p.paper, locked ? 4.2 : 5.2);
    ctx.restore();

    // Compact marker legend inside top-left of top panel
    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.heat;
    ctx.fillText(`● ${L.crestTag}`, topBox.x + 6, topBox.y + 4);
    ctx.fillStyle = p.work;
    ctx.fillText(`● ${L.envTag}`, topBox.x + 6, topBox.y + 18);
    ctx.restore();

    // --- Bottom panel: omega(k) dispersion curve with chord (v_p) and tangent (v_g) ---
    const { max: wMax, ticks: wTicks } = omegaAxisSpec(family, narrow);
    const botPlot = makePlot(
      botBox,
      {
        min: 0,
        max: K_AXIS_MAX,
        ticks: [0, 2, 4, 6, 8],
        format: (v) => v.toFixed(0),
        label: L.xAxisK,
      },
      {
        min: 0,
        max: wMax,
        ticks: wTicks,
        format: (v) => v.toFixed(0),
        label: L.yAxisOmega,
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

    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Family-specific subtle geometric guide (plasma light cone omega = c k, or lattice BZ edge pi/a)
    if (family === 'plasma') {
      ctx.strokeStyle = withAlpha(p.ink2, 0.38);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(botPlot.px(0), botPlot.py(0));
      ctx.lineTo(botPlot.px(K_AXIS_MAX), botPlot.py(C_PLASMA * K_AXIS_MAX));
      ctx.stroke();
      ctx.setLineDash([]);
      if (!narrow) {
        ctx.font = `600 9.5px ${p.fontUi}`;
        ctx.fillStyle = p.ink2;
        ctx.direction = 'ltr';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText(L.asymptoteTag, botPlot.px(7.7), botPlot.py(C_PLASMA * 7.7) + 4);
      }
    } else if (family === 'lattice') {
      const kBz = Math.PI / A_LATTICE;
      const xBz = botPlot.px(kBz);
      ctx.strokeStyle = withAlpha(p.ink2, 0.4);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xBz, botBox.y);
      ctx.lineTo(xBz, botBox.y + botBox.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `600 9.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(L.bzTag, xBz - 4, botBox.y + 4);
    }

    // Dispersion curve omega(k)
    drawCurve(ctx, botPlot, omegaFn, { color: p.cold, width: 2.3, samples: 180 });

    // Faint coordinate guides for (k0, omega0)
    const k0Px = botPlot.px(k0);
    const w0Px = botPlot.py(omega0);
    ctx.strokeStyle = withAlpha(p.ink2, 0.35);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(k0Px, botBox.y + botBox.h);
    ctx.lineTo(k0Px, w0Px);
    ctx.lineTo(botBox.x, w0Px);
    ctx.stroke();
    ctx.setLineDash([]);

    // Orange dashed chord from (0, 0) to (k0, omega0) — slope = v_p
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.0;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), botPlot.py(0));
    ctx.lineTo(k0Px, w0Px);
    ctx.stroke();
    ctx.setLineDash([]);

    // Green solid tangent line at (k0, omega0) — slope = v_g
    const dkTan = 2.1;
    const kL = Math.max(0, k0 - dkTan);
    const kR = Math.min(K_AXIS_MAX, k0 + dkTan);
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(botPlot.px(kL), botPlot.py(omega0 + vg * (kL - k0)));
    ctx.lineTo(botPlot.px(kR), botPlot.py(omega0 + vg * (kR - k0)));
    ctx.stroke();

    // Operating point dot (k0, omega0)
    drawDot(ctx, k0Px, w0Px, p.ink, p.paper, 5.0);
    ctx.restore();

    // Compact legend inside bottom panel
    ctx.save();
    ctx.font = `700 10px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.heat;
    ctx.fillText(`--- ${L.chordLegend}`, botBox.x + 6, botBox.y + 4);
    ctx.fillStyle = p.work;
    ctx.fillText(`— ${L.tanLegend}`, botBox.x + 6, botBox.y + 18);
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
      label={`${L.label} ${L.describe(L.familyName[family], k0, sigma0, model.vp, model.vg, model.ratio)}`}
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
            {L.ratioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.ratio.toFixed(3)}</b>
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
                  fam === 'water'
                    ? 'var(--cold)'
                    : fam === 'nondispersive'
                      ? 'var(--work)'
                      : fam === 'plasma'
                        ? 'var(--heat)'
                        : 'var(--ink)'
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
            max={6.0}
            step={0.2}
            value={k0}
            format={(v) => v.toFixed(1)}
            onChange={(v) => {
              setK0(cleanK0(v, base.k0));
              tAnchorRef.current = lastRawTRef.current;
            }}
          />
          <Slider
            label={L.sigmaSlider}
            min={1.5}
            max={5.0}
            step={0.5}
            value={sigma0}
            format={(v) => v.toFixed(1)}
            onChange={(v) => {
              setSigma0(cleanSigma0(v, base.sigma0));
              tAnchorRef.current = lastRawTRef.current;
            }}
          />
        </>
      }
    />
  );
}
