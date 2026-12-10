/**
 * Frustrated total internal reflection (FTIR / optical tunneling) across a sub-wavelength air gap
 * between two symmetric glass prisms (lesson 35.1, figure fig-35-1b).
 *
 * Physics from ~/physics/interfaces (n1 = n3 = 1.50, air gap n2 = 1.00, theta1 > theta_c = 41.81 deg):
 *   - Exact 3-layer Airy summation `ftirTransmission` & `ftirReflectance`:
 *       R_FTIR + T_FTIR = 1 identically for all gap widths d >= 0 and both polarizations s, p.
 *   - Limit d -> 0: seamless glass block, T -> 100%, R -> 0%.
 *   - Large-gap tunneling tail (d >> delta): T ~ C_pol * exp(-2 d / delta), appearing as a straight
 *     line of slope -2 / delta on a log-T vs d/lambda_0 plot!
 *
 * Top panel: two-prism stack with dynamic air gap d/lambda_0, incident beam, reflected beam (R),
 * glowing exponential evanescent bridge spanning the gap, and re-emerged transmitted beam (T).
 * Bottom panel: log-scale plot of exact T_FTIR(d/lambda_0) from 10^-4 to 1 alongside the dashed
 * reference exp(-2 d / delta) and a live marker at the current gap width.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  evanescentPenetrationDepth,
  ftirReflectance,
  ftirTransmission,
  type Polarization,
} from '~/physics/interfaces';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type FtirTunnelingTaskId = 'ftir-touching-gap' | 'ftir-quarter-wave' | 'ftir-two-wavelengths';

export interface FtirTunnelingProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  gapLam?: number;
  theta1Deg?: number;
  pol?: Polarization;
  tasks?: FtirTunnelingTaskId[];
}

const DEFAULT_FIG_ID = 'fig-35-1b';
const N_PRISM = 1.5;
const N_GAP = 1.0;
const GAP_MIN = 0;
const GAP_MAX = 2.5;
const THETA_MIN = 43;
const THETA_MAX = 75;
const LOG_MIN = -4;
const LOG_MAX = 0;
const CURVE_SAMPLES = 220;
const DEG2RAD = Math.PI / 180;

const STEP_PRESETS: Record<string, { gapLam: number; theta1Deg: number; pol: Polarization }> = {
  'ftir-touching-gap': { gapLam: 0, theta1Deg: 45, pol: 's' },
  'ftir-quarter-wave': { gapLam: 0.25, theta1Deg: 45, pol: 's' },
  'ftir-two-wavelengths': { gapLam: 2.0, theta1Deg: 45, pol: 's' },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanGap = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 20) / 20, GAP_MIN, GAP_MAX) : d;

const cleanTheta = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), THETA_MIN, THETA_MAX) : d;

const cleanPol = (v: unknown, d: Polarization): Polarization => (v === 's' || v === 'p' ? v : d);

const fmtPct = (pct: number): string => {
  if (pct > 0 && pct < 0.1) return `${pct.toFixed(3)}%`;
  if (pct > 99.9 && pct < 100) return `${pct.toFixed(2)}%`;
  return `${pct.toFixed(1)}%`;
};

const TEXT = {
  en: {
    task: {
      'ftir-touching-gap':
        'Close the air gap to d = 0 (prisms touching at θ₁ = 45°, s-pol): T = 100.0%, R = 0.0%, R + T = 1.000 — TIR vanishes completely.',
      'ftir-quarter-wave':
        'Open a quarter-wavelength gap (d/λ₀ = 0.25, θ₁ = 45°, s-pol): half the beam tunnels across (T = 51.3%, R = 48.7%, d/δ = 0.56).',
      'ftir-two-wavelengths':
        'Widen to d/λ₀ = 2.00 (d/δ = 4.44): tunneling collapses exponentially to T = 0.020% along the straight −2/δ log slope while R + T = 1.000.',
    } satisfies Record<FtirTunnelingTaskId, string>,
    label:
      'Live figure: frustrated total internal reflection across an air gap between two glass prisms showing incident, reflected, evanescent-bridge, and tunneled transmitted beams above a logarithmic plot of transmittance T versus gap width d/lambda_0.',
    gapSlider: 'air gap d / λ₀',
    thetaSlider: 'incident angle θ₁',
    polS: 's-pol (TE)',
    polP: 'p-pol (TM)',
    reset: 'Reset',
    tReadout: 'transmittance T',
    rReadout: 'reflectance R',
    gdReadout: 'ratio d / δ',
    sumReadout: 'R + T',
    topTitle: (d: number, th: number, pol: Polarization) =>
      `FTIR optical tunneling (n₁ = n₃ = 1.50, n₂ = 1.00): d/λ₀ = ${d.toFixed(2)}, θ₁ = ${th}°, ${pol}-pol`,
    prism1Tag: 'Prism 1 (n₁ = 1.50)',
    prism3Tag: 'Prism 3 (n₃ = 1.50)',
    gapTag: (d: number) => (d === 0 ? 'd = 0 (optical contact)' : `Air gap d = ${d.toFixed(2)} λ₀`),
    evanBridge: 'evanescent bridge',
    botTitle: 'Exact 3-layer transmittance T(d/λ₀) on log scale vs asymptotic exp(−2 d / δ)',
    xAxis: 'air gap width d / λ₀',
    yAxis: 'T (log)',
    legendExact: (pol: Polarization) => `Exact T_${pol}`,
    legendAsymp: 'exp(−2 d / δ)',
    describe: (d: number, th: number, pol: Polarization, tPct: number, rPct: number, gd: number) =>
      `FTIR at d/λ₀ = ${d.toFixed(2)}, θ₁ = ${th}° (${pol}-pol): T = ${fmtPct(tPct)}, R = ${fmtPct(rPct)}, d/δ = ${gd.toFixed(2)}, R + T = 1.000.`,
  },
  he: {
    task: {
      'ftir-touching-gap': `סגרו את מרווח האוויר ל־${iso('d = 0')} (מנסרות נוגעות ב־${iso('θ₁ = 45°')}, קיטוב ${iso('s')}): ${iso('T = 100.0%')}, ${iso('R = 0.0%')}, ${iso('R + T = 1.000')} — ההחזרה המלאה נעלמת לחלוטין.`,
      'ftir-quarter-wave': `פתחו מרווח של רבע אורך גל (${iso('d/λ₀ = 0.25')}, ${iso('θ₁ = 45°')}, קיטוב ${iso('s')}): מחצית האלומה ממנהרת (${iso('T = 51.3%')}, ${iso('R = 48.7%')}, ${iso('d/δ = 0.56')}).`,
      'ftir-two-wavelengths': `הרחיבו ל־${iso('d/λ₀ = 2.00')} (${iso('d/δ = 4.44')}): המנהור קורס אקספוננציאלית ל־${iso('T = 0.020%')} לאורך השיפוע הישר ${iso('−2/δ')} בעוד ${iso('R + T = 1.000')}.`,
    } satisfies Record<FtirTunnelingTaskId, string>,
    label: `איור חי: החזרה פנימית מלאה מסוכלת (מנהור אופטי) דרך מרווח אוויר בין שתי מנסרות זכוכית, מעל גרף לוגריתמי של המעבירות ${iso('T')} כתלות ברוחב המרווח ${iso('d/λ₀')}.`,
    gapSlider: `מרווח אוויר ${iso('d / λ₀')}`,
    thetaSlider: `זווית פגיעה ${iso('θ₁')}`,
    polS: `קיטוב ${iso('s (TE)')}`,
    polP: `קיטוב ${iso('p (TM)')}`,
    reset: 'איפוס',
    tReadout: `מעבירות ${iso('T')}`,
    rReadout: `החזרות ${iso('R')}`,
    gdReadout: `יחס ${iso('d / δ')}`,
    sumReadout: iso('R + T'),
    topTitle: (d: number, th: number, pol: Polarization) =>
      `מנהור אופטי ⁦FTIR⁩ (${iso('n₁ = n₃ = 1.50')}, ${iso('n₂ = 1.00')}): ${iso(`d/λ₀ = ${d.toFixed(2)}`)}, ${iso(`θ₁ = ${th}°`)}, קיטוב ${iso(pol)}`,
    prism1Tag: `מנסרה 1 (${iso('n₁ = 1.50')})`,
    prism3Tag: `מנסרה 3 (${iso('n₃ = 1.50')})`,
    gapTag: (d: number) => (d === 0 ? `${iso('d = 0')} (מגע אופטי)` : `מרווח אוויר ${iso(`d = ${d.toFixed(2)} λ₀`)}`),
    evanBridge: 'גשר דועך',
    botTitle: `מעבירות מדויקת ${iso('T(d/λ₀)')} בסקאלה לוגריתמית מול האסימפטוטה ${iso('exp(−2 d / δ)')}`,
    xAxis: `רוחב מרווח האוויר ${iso('d / λ₀')}`,
    yAxis: iso('T (log)'),
    legendExact: (pol: Polarization) => `מדויק ${iso(`T_${pol}`)}`,
    legendAsymp: iso('exp(−2 d / δ)'),
    describe: (d: number, th: number, pol: Polarization, tPct: number, rPct: number, gd: number) =>
      `מנהור אופטי ב־${iso(`d/λ₀ = ${d.toFixed(2)}`)}, ${iso(`θ₁ = ${th}°`)} (קיטוב ${iso(pol)}): ${iso(`T = ${fmtPct(tPct)}`)}, ${iso(`R = ${fmtPct(rPct)}`)}, ${iso(`d/δ = ${gd.toFixed(2)}`)}, ${iso('R + T = 1.000')}.`,
  },
} satisfies Record<Lang, unknown>;

function drawBeam(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  powerFrac: number,
) {
  const amp = Math.sqrt(clamp(powerFrac, 0, 1));
  if (amp < 0.015) return;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 2) return;
  const ux = dx / len;
  const uy = dy / len;
  const width = 1.4 + 3.4 * amp;
  const alpha = clamp(0.18 + 0.82 * amp, 0.18, 1);

  ctx.save();
  ctx.strokeStyle = withAlpha(color, alpha);
  ctx.fillStyle = withAlpha(color, alpha);
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Midpoint directional arrow
  const mx = (x1 + x2) * 0.52;
  const my = (y1 + y2) * 0.52;
  const head = 7 + 2.5 * amp;
  ctx.beginPath();
  ctx.moveTo(mx + ux * head * 0.5, my + uy * head * 0.5);
  ctx.lineTo(mx - ux * head * 0.5 - uy * head * 0.45, my - uy * head * 0.5 + ux * head * 0.45);
  ctx.lineTo(mx - ux * head * 0.5 + uy * head * 0.45, my - uy * head * 0.5 - ux * head * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export default function FtirTunneling(props: FtirTunnelingProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    gapLam: cleanGap(props.gapLam, 0.25),
    theta1Deg: cleanTheta(props.theta1Deg, 45),
    pol: cleanPol(props.pol, 's'),
  };

  const [gapLam, setGapLam] = useState<number>(base.gapLam);
  const [theta1Deg, setTheta1Deg] = useState<number>(base.theta1Deg);
  const [pol, setPol] = useState<Polarization>(base.pol);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is FtirTunnelingTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextG = typeof st.gapLam === 'number' ? cleanGap(st.gapLam, base.gapLam) : preset?.gapLam;
        const nextT = typeof st.theta1Deg === 'number' ? cleanTheta(st.theta1Deg, base.theta1Deg) : preset?.theta1Deg;
        const nextP = st.pol !== undefined ? cleanPol(st.pol, base.pol) : preset?.pol;
        if (nextG !== undefined) setGapLam(nextG);
        if (nextT !== undefined) setTheta1Deg(nextT);
        if (nextP !== undefined) setPol(nextP);
      }),
    [figId],
  );

  const phys = useMemo(() => {
    const th1 = theta1Deg * DEG2RAD;
    const deltaOverLam = evanescentPenetrationDepth(N_PRISM, N_GAP, th1, 1.0);
    const T = ftirTransmission(N_PRISM, N_GAP, gapLam, th1, 1.0, pol, N_PRISM);
    const R = ftirReflectance(N_PRISM, N_GAP, gapLam, th1, 1.0, pol, N_PRISM);
    const gapOverDelta = gapLam / deltaOverLam;
    return {
      th1,
      deltaOverLam,
      T,
      R,
      TPct: T * 100,
      RPct: R * 100,
      gapOverDelta,
      sumRT: R + T,
    };
  }, [gapLam, theta1Deg, pol]);

  const curve = useMemo(() => {
    const gs = new Float64Array(CURVE_SAMPLES + 1);
    const logTs = new Float64Array(CURVE_SAMPLES + 1);
    const logAsymp = new Float64Array(CURVE_SAMPLES + 1);
    const th1 = theta1Deg * DEG2RAD;
    const delta = evanescentPenetrationDepth(N_PRISM, N_GAP, th1, 1.0);
    for (let i = 0; i <= CURVE_SAMPLES; i++) {
      const g = GAP_MIN + (i / CURVE_SAMPLES) * (GAP_MAX - GAP_MIN);
      const tVal = ftirTransmission(N_PRISM, N_GAP, g, th1, 1.0, pol, N_PRISM);
      gs[i] = g;
      logTs[i] = Math.log10(Math.max(1e-12, tVal));
      logAsymp[i] = (-2 * g) / (delta * Math.LN10);
    }
    return { gs, logTs, logAsymp };
  }, [theta1Deg, pol]);

  useEffect(() => {
    setLive(L.describe(gapLam, theta1Deg, pol, phys.TPct, phys.RPct, phys.gapOverDelta));
    const t = props.tasks;
    if (t?.includes('ftir-touching-gap') && gapLam === 0 && theta1Deg === 45 && pol === 's') {
      markTask(`${figId}:ftir-touching-gap`);
    }
    if (t?.includes('ftir-quarter-wave') && Math.abs(gapLam - 0.25) < 0.03 && theta1Deg === 45 && pol === 's') {
      markTask(`${figId}:ftir-quarter-wave`);
    }
    if (t?.includes('ftir-two-wavelengths') && gapLam >= 1.95 && theta1Deg === 45 && pol === 's') {
      markTask(`${figId}:ftir-two-wavelengths`);
    }
  }, [gapLam, theta1Deg, pol, phys, figId]);

  const handleReset = () => {
    setGapLam(base.gapLam);
    setTheta1Deg(base.theta1Deg);
    setPol(base.pol);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const splitY = vw.h * 0.48;
    const leftPad = narrow ? 46 : 52;
    const rightPad = 14;

    // ==================== 1. TOP PANEL: TWO-PRISM FTIR STACK ====================
    const stackBox = { x: 10, y: 26, w: vw.w - 20, h: splitY - 32 };
    const cx = stackBox.x + stackBox.w * 0.5;
    const cy = stackBox.y + stackBox.h * 0.5;

    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(gapLam, theta1Deg, pol), 12, 8, Math.max(80, vw.w - 104));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(stackBox.x, stackBox.y, stackBox.w, stackBox.h, 6);
    ctx.clip();

    // Gap pixel thickness scales visually with gapLam in [0, 2.5]
    const maxGapPx = stackBox.h * 0.28;
    const gapPx = (gapLam / GAP_MAX) * maxGapPx;
    const yTopInt = cy - gapPx * 0.5;
    const yBotInt = cy + gapPx * 0.5;

    // Prism 1 (upper glass block, n1 = 1.50)
    ctx.fillStyle = withAlpha(p.cold, 0.14);
    ctx.fillRect(stackBox.x, stackBox.y, stackBox.w, yTopInt - stackBox.y);

    // Prism 3 (lower glass block, n3 = 1.50)
    ctx.fillStyle = withAlpha(p.cold, 0.14);
    ctx.fillRect(stackBox.x, yBotInt, stackBox.w, stackBox.y + stackBox.h - yBotInt);

    // Air gap background + glowing evanescent bridge
    if (gapPx > 0.5) {
      ctx.fillStyle = p.paper;
      ctx.fillRect(stackBox.x, yTopInt, stackBox.w, gapPx);

      // Exponentially decaying evanescent glow spanning the gap under the incidence spot
      const bridgeW = Math.min(stackBox.w * 0.34, 150);
      const bx0 = cx - bridgeW * 0.35;
      const grad = ctx.createLinearGradient(0, yTopInt, 0, yBotInt);
      const farAmp = Math.exp(-phys.gapOverDelta);
      grad.addColorStop(0, withAlpha(p.heat, 0.65));
      grad.addColorStop(0.5, withAlpha(p.heat, clamp(0.65 * Math.exp(-0.5 * phys.gapOverDelta), 0.05, 0.65)));
      grad.addColorStop(1, withAlpha(p.heat, clamp(0.65 * farAmp, 0.03, 0.65)));
      ctx.fillStyle = grad;
      ctx.fillRect(bx0, yTopInt, bridgeW, gapPx);

      // Evanescent wave stripes inside gap
      ctx.strokeStyle = withAlpha(p.heat, 0.48);
      ctx.lineWidth = 1;
      for (let k = 0; k < 5; k++) {
        const sx = bx0 + ((k + 0.5) / 5) * bridgeW;
        ctx.beginPath();
        ctx.moveTo(sx, yTopInt + 1);
        ctx.lineTo(sx, yBotInt - 1);
        ctx.stroke();
      }
    }

    // Interface lines
    ctx.strokeStyle = withAlpha(p.ink, gapPx > 0.5 ? 0.78 : 0.32);
    ctx.lineWidth = gapPx > 0.5 ? 1.5 : 1.0;
    if (gapPx <= 0.5) ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(stackBox.x, yTopInt);
    ctx.lineTo(stackBox.x + stackBox.w, yTopInt);
    if (gapPx > 0.5) {
      ctx.moveTo(stackBox.x, yBotInt);
      ctx.lineTo(stackBox.x + stackBox.w, yBotInt);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Vertical surface normal
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, stackBox.y + 4);
    ctx.lineTo(cx, stackBox.y + stackBox.h - 4);
    ctx.stroke();
    ctx.setLineDash([]);

    // Ray geometry: incident from top-left to (cx, yTopInt)
    const topH = Math.max(20, yTopInt - stackBox.y - 6);
    const botH = Math.max(20, stackBox.y + stackBox.h - yBotInt - 6);
    const dxInc = Math.min(stackBox.w * 0.36, topH * Math.tan(phys.th1));
    const dyInc = dxInc / Math.tan(phys.th1);

    // Incident beam (power = 1)
    drawBeam(ctx, cx - dxInc, yTopInt - dyInc, cx, yTopInt, p.cold, 1.0);

    // Reflected beam (power = R)
    drawBeam(ctx, cx, yTopInt, cx + dxInc, yTopInt - dyInc, p.heat, phys.R);

    // Tunneled transmitted beam emerging in Prism 3 parallel to incident ray (power = T)
    const lateralShift = gapPx * 0.45;
    const dxTr = Math.min(stackBox.w * 0.36, botH * Math.tan(phys.th1));
    const dyTr = dxTr / Math.tan(phys.th1);
    drawBeam(ctx, cx + lateralShift, yBotInt, cx + lateralShift + dxTr, yBotInt + dyTr, p.work, phys.T);

    // Compact beam labels
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    if (phys.R > 0.01) {
      ctx.fillStyle = p.heat;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`R = ${fmtPct(phys.RPct)}`, cx + dxInc * 0.45 + 6, yTopInt - dyInc * 0.55);
    }
    if (phys.T > 0.0005) {
      ctx.fillStyle = p.work;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`T = ${fmtPct(phys.TPct)}`, cx + lateralShift + dxTr * 0.45 + 6, yBotInt + dyTr * 0.45);
    }

    // Prism & gap labels
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.prism1Tag, stackBox.x + 8, stackBox.y + 5);

    ctx.textBaseline = 'bottom';
    ctx.fillText(L.prism3Tag, stackBox.x + 8, stackBox.y + stackBox.h - 5);

    // Gap tag & caliper on right edge
    ctx.font = `600 9px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.heat;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(L.gapTag(gapLam), stackBox.x + stackBox.w - 10, cy);

    if (gapPx >= 12) {
      ctx.font = `600 8.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = p.heat;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(L.evanBridge, stackBox.x + 8, cy);
    }

    ctx.restore();

    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(stackBox.x, stackBox.y, stackBox.w, stackBox.h, 6);
    ctx.stroke();

    // ==================== 2. BOTTOM PANEL: LOG10(T) VS d/lambda_0 ====================
    const botBox = insetBox(
      { x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 },
      { l: leftPad, r: rightPad, t: 20, b: 36 },
    );

    const logLabels: Record<number, string> = {
      0: '1',
      [-1]: '10⁻¹',
      [-2]: '10⁻²',
      [-3]: '10⁻³',
      [-4]: '10⁻⁴',
    };

    const botPlot = makePlot(
      botBox,
      {
        min: GAP_MIN,
        max: GAP_MAX,
        ticks: narrow ? [0, 0.5, 1.0, 1.5, 2.0, 2.5] : [0, 0.5, 1.0, 1.5, 2.0, 2.5],
        format: (v) => v.toFixed(1),
        label: L.xAxis,
      },
      {
        min: LOG_MIN,
        max: LOG_MAX,
        ticks: [-4, -3, -2, -1, 0],
        format: (v) => logLabels[Math.round(v)] ?? `10^${v}`,
        label: L.yAxis,
      },
    );
    drawAxes(ctx, botPlot, p, { dir });

    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 16, Math.max(80, botBox.w - 4));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Dashed asymptotic reference exp(-2 d / delta)
    ctx.strokeStyle = withAlpha(p.heat, 0.72);
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    let startedAsymp = false;
    for (let i = 0; i <= CURVE_SAMPLES; i++) {
      const ly = curve.logAsymp[i];
      if (ly < LOG_MIN - 0.5) continue;
      const sx = botPlot.px(curve.gs[i]);
      const sy = botPlot.py(ly);
      if (!startedAsymp) {
        ctx.moveTo(sx, sy);
        startedAsymp = true;
      } else {
        ctx.lineTo(sx, sy);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Solid exact FTIR curve
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let startedExact = false;
    for (let i = 0; i <= CURVE_SAMPLES; i++) {
      const ly = curve.logTs[i];
      if (ly < LOG_MIN - 0.5) continue;
      const sx = botPlot.px(curve.gs[i]);
      const sy = botPlot.py(ly);
      if (!startedExact) {
        ctx.moveTo(sx, sy);
        startedExact = true;
      } else {
        ctx.lineTo(sx, sy);
      }
    }
    ctx.stroke();

    // Live vertical cursor & dot at (gapLam, log10(T))
    const curX = botPlot.px(gapLam);
    const logCurT = Math.log10(Math.max(1e-12, phys.T));
    const curY = botPlot.py(clamp(logCurT, LOG_MIN, LOG_MAX));

    ctx.strokeStyle = withAlpha(p.work, 0.65);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, botBox.y);
    ctx.lineTo(curX, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    if (logCurT >= LOG_MIN) {
      const halo = ctx.createRadialGradient(curX, curY, 2, curX, curY, 10);
      halo.addColorStop(0, withAlpha(p.work, 0.4));
      halo.addColorStop(1, withAlpha(p.work, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(curX, curY, 10, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p.work;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(curX, curY, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Legend box (top-right inside bottom plot)
    const legW = narrow ? 104 : 120;
    const legH = 34;
    const legX = botBox.x + botBox.w - legW - 6;
    const legY = botBox.y + 5;
    ctx.fillStyle = withAlpha(p.paper, 0.92);
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(legX, legY, legW, legH, 5);
    ctx.fill();
    ctx.stroke();

    // Exact swatch + label
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(legX + 8, legY + 11);
    ctx.lineTo(legX + 24, legY + 11);
    ctx.stroke();
    ctx.font = `600 9px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(L.legendExact(pol), legX + 28, legY + 11, legW - 32);

    // Asymptotic swatch + label
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 1.7;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(legX + 8, legY + 24);
    ctx.lineTo(legX + 24, legY + 24);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.direction = 'ltr';
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.legendAsymp, legX + 28, legY + 24, legW - 32);

    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [gapLam, theta1Deg, pol, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(gapLam, theta1Deg, pol, phys.TPct, phys.RPct, phys.gapOverDelta)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.8 : 1.32}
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
                background: 'var(--work)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.tReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{fmtPct(phys.TPct)}</b>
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
            {L.rReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{fmtPct(phys.RPct)}</b>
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
            {L.gdReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{phys.gapOverDelta.toFixed(2)}</b>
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
                background: 'var(--entropy)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.sumReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{phys.sumRT.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            <button
              type="button"
              class={`toggle ${pol === 's' ? 'on' : ''}`}
              aria-pressed={pol === 's'}
              onClick={() => setPol('s')}
            >
              {L.polS}
            </button>
            <button
              type="button"
              class={`toggle ${pol === 'p' ? 'on' : ''}`}
              aria-pressed={pol === 'p'}
              onClick={() => setPol('p')}
            >
              {L.polP}
            </button>
            <button type="button" class="toggle" onClick={handleReset}>
              ↺ {L.reset}
            </button>
          </div>
          <Slider
            label={L.gapSlider}
            min={GAP_MIN}
            max={GAP_MAX}
            step={0.05}
            value={gapLam}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setGapLam(cleanGap(v, base.gapLam))}
          />
          <Slider
            label={L.thetaSlider}
            min={THETA_MIN}
            max={THETA_MAX}
            step={1}
            value={theta1Deg}
            format={(v) => `${v.toFixed(0)}°`}
            onChange={(v) => setTheta1Deg(cleanTheta(v, base.theta1Deg))}
          />
        </>
      }
    />
  );
}
