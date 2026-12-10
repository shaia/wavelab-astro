/**
 * Gaussian wave-packet spreading, spatial chirp, and L^2 norm conservation (lesson 14.1, figure fig-14-1b).
 *
 * Exact quadratic dispersion: omega(k) = (1/2) beta_2 k^2 with beta_2 = 1.0 m^2/s and k0 = 3.0 rad/m
 * (v_g = beta_2 k0 = 3.0 m/s, constant curvature omega''(k) = beta_2 = 1.0 m^2/s everywhere).
 *   - Spreading time: tau = 2 sigma0^2 / |beta_2| (8.00 s at sigma0 = 2.0 m; 2.00 s at sigma0 = 1.0 m).
 *   - RMS width law: sigma(t) = sigma0 sqrt(1 + (t / tau)^2) (ratio = 1.414 at t/tau = 1.0; 2.236 at t/tau = 2.0).
 *   - Co-moving spectral propagation via propagateDispersive on a 1024-point grid covering xi in [-80, 80) m
 *     (displayed on xi = x - x_c(t) in [-20, +20] m), preserving L^2 norm ||psi(t)||^2 / ||psi(0)||^2 = 1.000
 *     to machine precision.
 *   - Local wavenumber k_loc(xi, t) = k0 + ((t/tau) / (2 sigma0^2 (1 + (t/tau)^2))) xi colors the carrier
 *     from warm red/orange (low k, rear) through teal (k0, center) to crisp blue (high k, front).
 *
 * Top panel: co-moving chirped wave packet Re[psi(xi, t)], dashed t = 0 envelope ghost, solid current
 * envelope, and inline norm-conservation meter locked at 100% (1.000).
 * Bottom panel: RMS width curve sigma(t) vs. physical time t in [0, 3 tau], dashed late-time linear
 * asymptote (sigma0 / tau) t, vertical dashed marker at t = tau (sigma = sqrt(2) sigma0), and live dot.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  envelopeMagnitude,
  envelopeRmsWidth,
  gaussianPacket,
  propagateDispersive,
  spreadingTime,
  type DispersionFn,
} from '~/physics/waves';
import { motionAllowed } from '~/progress/settings';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { mix, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type GaussianSpreadingTaskId =
  | 'one-spreading-time'
  | 'half-width-four-times-faster'
  | 'norm-conserved-chirp';

export interface GaussianSpreadingProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  sigma0?: number;
  timeRatio?: number;
  tasks?: GaussianSpreadingTaskId[];
}

const DEFAULT_FIG_ID = 'fig-14-1b';

// Exact quadratic dispersion parameters
const BETA2 = 1.0; // m^2/s
const K0 = 3.0; // rad/m
const VG = BETA2 * K0; // 3.0 m/s
const OMEGA_QUAD: DispersionFn = (k) => 0.5 * BETA2 * k * k;
const OMEGA_COMOVING: DispersionFn = (k) => 0.5 * BETA2 * k * k - VG * k;

// Co-moving FFT grid: xi in [-80, 80) m (N = 1024, dx = 0.15625 m), displayed on [-20, +20] m
const XI_VIEW_MIN = -20;
const XI_VIEW_MAX = 20;
const XI_FFT_MIN = -80;
const XI_FFT_SPAN = 160;
const FFT_N = 1024;
const DX = XI_FFT_SPAN / FFT_N; // 0.15625 m
const PLAY_RATE = 0.45; // timeRatio units per wall second (0 -> 3 in ~6.7 s)

const XI_FFT = new Float64Array(FFT_N);
for (let i = 0; i < FFT_N; i++) XI_FFT[i] = XI_FFT_MIN + i * DX;

const VIEW_START_IDX = Math.max(0, Math.floor((XI_VIEW_MIN - XI_FFT_MIN) / DX));
const VIEW_END_IDX = Math.min(FFT_N - 1, Math.ceil((XI_VIEW_MAX - XI_FFT_MIN) / DX));

const STEP_PRESETS: Record<string, { sigma0: number; timeRatio: number }> = {
  'one-spreading-time': { sigma0: 2.0, timeRatio: 1.0 },
  'half-width-four-times-faster': { sigma0: 1.0, timeRatio: 1.0 },
  'norm-conserved-chirp': { sigma0: 2.0, timeRatio: 2.0 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanSigma0 = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 1.0, 4.0) : d;

const cleanTimeRatio = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 4) / 4, 0.0, 3.0) : d;

function l2NormSquared(re: Float64Array, im: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < re.length; i++) sum += re[i] * re[i] + im[i] * im[i];
  return sum;
}

function formatTickNum(v: number): string {
  if (Math.abs(v) < 1e-12) return '0';
  if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v));
  return Number(v.toFixed(1)).toString();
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
      'one-spreading-time':
        'At σ₀ = 2.0 m and t / τ = 1.00, confirm τ = 8.00 s and the RMS width grows by exactly √2 ≈ 1.414.',
      'half-width-four-times-faster':
        'Halve the initial width to σ₀ = 1.0 m: the spreading time drops fourfold to τ = 2.00 s (τ ∝ σ₀²).',
      'norm-conserved-chirp':
        'Advance to t / τ = 2.00 (σ₀ = 2.0 m): width reaches √5 ≈ 2.236 σ₀ with a clear red→blue chirp while the L² norm stays locked at 1.000.',
    } satisfies Record<GaussianSpreadingTaskId, string>,
    label:
      'Live figure: dispersive Gaussian wave packet spreading in its co-moving frame with red-to-blue frequency chirp and L² norm meter above its RMS width curve σ(t).',
    sigmaSlider: 'initial width σ₀ (m)',
    timeRatioSlider: 'elapsed time t / τ',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    tauReadout: 'spreading time τ',
    widthRatioReadout: 'width ratio σ(t) / σ₀',
    normReadout: 'norm ‖ψ(t)‖² / ‖ψ(0)‖²',
    xAxisXi: 'co-moving position ξ = x − x_c(t) (m)',
    yAxisPsi: 'Re ψ',
    xAxisTime: 'time t (s)',
    yAxisSigma: 'width σ(t) (m)',
    topTitle: (sigma0: number, tr: number, tPhys: number) =>
      `Co-moving chirped packet: σ₀ = ${sigma0.toFixed(1)} m, t/τ = ${tr.toFixed(2)} (t = ${tPhys.toFixed(1)} s)`,
    botTitle: 'RMS width σ(t) = σ₀√(1 + (t/τ)²) and linear asymptote (σ₀/τ) t',
    ghostLegend: '|ψ₀| (t = 0)',
    envLegend: '|ψ(t)|',
    lowKTag: '← low k',
    highKTag: 'high k →',
    normMeter: (nStr: string) => `‖ψ‖²/‖ψ₀‖² = ${nStr}`,
    tauMarker: (tau: number) => `t = τ = ${tau.toFixed(2)} s`,
    asympLegend: '(σ₀/τ) t',
    curveLegend: 'σ(t)',
    describe: (sigma0: number, tr: number, tau: number, ratio: number, normRatio: number) =>
      `Initial width σ₀ = ${sigma0.toFixed(1)} m, t / τ = ${tr.toFixed(2)}: spreading time τ = ${tau.toFixed(2)} s, width ratio σ(t)/σ₀ = ${ratio.toFixed(3)}, norm ratio = ${normRatio.toFixed(3)}.`,
  },
  he: {
    task: {
      'one-spreading-time': `ב־${iso('σ₀ = 2.0 m')} ו־${iso('t / τ = 1.00')}, ודאו שזמן הנפיצה הוא ${iso('τ = 8.00 s')} ורוחב החבילה גדל בדיוק פי ${iso('√2 ≈ 1.414')}.`,
      'half-width-four-times-faster': `חצו את הרוחב ההתחלתי ל־${iso('σ₀ = 1.0 m')}: זמן הנפיצה צונח פי ארבעה ל־${iso('τ = 2.00 s')} (${iso('τ ∝ σ₀²')}).`,
      'norm-conserved-chirp': `התקדמו ל־${iso('t / τ = 2.00')} (${iso('σ₀ = 2.0 m')}): הרוחב מגיע ל־${iso('√5 ≈ 2.236 σ₀')} עם צ׳ירפ ברור מאדום לכחול בעוד שימור הנורמה נעול על ${iso('1.000')}.`,
    } satisfies Record<GaussianSpreadingTaskId, string>,
    label: `איור חי: התרחבות חבילת גלים גאוסית במערכת הנעה עם צ׳ירפ מאדום לכחול ומד שימור נורמה מעל עקומת הרוחב ${iso('σ(t)')}.`,
    sigmaSlider: `רוחב התחלתי ${iso('σ₀ (m)')}`,
    timeRatioSlider: `זמן מנורמל ${iso('t / τ')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    tauReadout: `זמן נפיצה ${iso('τ')}`,
    widthRatioReadout: `יחס רוחב ${iso('σ(t) / σ₀')}`,
    normReadout: `שימור נורמה ${iso('‖ψ(t)‖² / ‖ψ(0)‖²')}`,
    xAxisXi: `מיקום במערכת נעה ${iso('ξ = x − x_c(t) (m)')}`,
    yAxisPsi: iso('Re ψ'),
    xAxisTime: `זמן ${iso('t (s)')}`,
    yAxisSigma: `רוחב ${iso('σ(t) (m)')}`,
    topTitle: (sigma0: number, tr: number, tPhys: number) =>
      `חבילת גלים עם צ׳ירפ במערכת נעה: ${iso(`σ₀ = ${sigma0.toFixed(1)} m`)}, ${iso(`t/τ = ${tr.toFixed(2)}`)} (${iso(`t = ${tPhys.toFixed(1)} s`)})`,
    botTitle: `רוחב חבילה ${iso('σ(t) = σ₀√(1 + (t/τ)²)')} ואסימפטוטה ליניארית ${iso('(σ₀/τ) t')}`,
    ghostLegend: iso('|ψ₀| (t = 0)'),
    envLegend: iso('|ψ(t)|'),
    lowKTag: `← ${iso('k')} נמוך`,
    highKTag: `${iso('k')} גבוה →`,
    normMeter: (nStr: string) => iso(`‖ψ‖²/‖ψ₀‖² = ${nStr}`),
    tauMarker: (tau: number) => iso(`t = τ = ${tau.toFixed(2)} s`),
    asympLegend: iso('(σ₀/τ) t'),
    curveLegend: iso('σ(t)'),
    describe: (sigma0: number, tr: number, tau: number, ratio: number, normRatio: number) =>
      `רוחב התחלתי ${iso(`σ₀ = ${sigma0.toFixed(1)} m`)}, ${iso(`t / τ = ${tr.toFixed(2)}`)}: זמן נפיצה ${iso(`τ = ${tau.toFixed(2)} s`)}, יחס רוחב ${iso(`σ(t)/σ₀ = ${ratio.toFixed(3)}`)}, שימור נורמה ${iso(normRatio.toFixed(3))}.`,
  },
} satisfies Record<Lang, unknown>;

export default function GaussianSpreading(props: GaussianSpreadingProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    sigma0: cleanSigma0(props.sigma0, 2.0),
    timeRatio: cleanTimeRatio(props.timeRatio, 1.0),
  };

  const [sigma0, setSigma0] = useState<number>(base.sigma0);
  const [timeRatio, setTimeRatio] = useState<number>(base.timeRatio);
  const [playing, setPlaying] = useState<boolean>(false);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is GaussianSpreadingTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextSigma0 = typeof st.sigma0 === 'number' ? cleanSigma0(st.sigma0, base.sigma0) : preset?.sigma0;
        const nextTR = typeof st.timeRatio === 'number' ? cleanTimeRatio(st.timeRatio, base.timeRatio) : preset?.timeRatio;
        if (nextSigma0 !== undefined) setSigma0(nextSigma0);
        if (nextTR !== undefined) setTimeRatio(nextTR);
        // Snap deterministically on step arrival unless the step explicitly requests playback
        setPlaying(st.playing === true);
      }),
    [figId],
  );

  // Initial packet and exact spreading time tau = 2 sigma0^2 / |beta_2|
  const initial = useMemo(() => {
    const tau = spreadingTime(sigma0, OMEGA_QUAD, K0);
    const psi0 = gaussianPacket(XI_FFT, K0, sigma0, 0);
    const env0 = envelopeMagnitude(psi0.re, psi0.im);
    const norm0 = l2NormSquared(psi0.re, psi0.im);
    return { tau, psi0, env0, norm0 };
  }, [sigma0]);

  // Live FFT propagation at t = timeRatio * tau in the co-moving frame
  const sim = useMemo(() => {
    const physT = timeRatio * initial.tau;
    const state = propagateDispersive(initial.psi0.re, initial.psi0.im, DX, OMEGA_COMOVING, physT);
    const env = envelopeMagnitude(state.re, state.im);
    const sigmaT = envelopeRmsWidth(XI_FFT, state.re, state.im);
    const widthRatio = sigma0 > 0 ? sigmaT / sigma0 : 1;
    const normT = l2NormSquared(state.re, state.im);
    const normRatio = initial.norm0 > 0 ? normT / initial.norm0 : 1;
    return { physT, state, env, sigmaT, widthRatio, normRatio };
  }, [initial, sigma0, timeRatio]);

  useEffect(() => {
    setLive(L.describe(sigma0, timeRatio, initial.tau, sim.widthRatio, sim.normRatio));
    const t = props.tasks;
    if (t?.includes('one-spreading-time') && Math.abs(sigma0 - 2.0) < 0.01 && Math.abs(timeRatio - 1.0) <= 0.05) {
      markTask(`${figId}:one-spreading-time`);
    }
    if (t?.includes('half-width-four-times-faster') && Math.abs(sigma0 - 1.0) < 0.01) {
      markTask(`${figId}:half-width-four-times-faster`);
    }
    if (t?.includes('norm-conserved-chirp') && timeRatio >= 1.95) {
      markTask(`${figId}:norm-conserved-chirp`);
    }
  }, [sigma0, timeRatio, initial.tau, sim.widthRatio, sim.normRatio, figId]);

  const handleReset = () => {
    setSigma0(base.sigma0);
    setTimeRatio(base.timeRatio);
    setPlaying(false);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const { tau, env0 } = initial;
    const { physT, state, env, sigmaT, normRatio } = sim;

    const splitY = vw.h * 0.54;
    const leftPad = narrow ? 48 : 54;
    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 16, t: 28, b: 36 });
    const botBox = insetBox({ x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 }, { l: leftPad, r: 16, t: 22, b: 40 });

    // --- Top panel: Co-moving chirped wave packet on xi in [-20, +20] m ---
    const topPlot = makePlot(
      topBox,
      {
        min: XI_VIEW_MIN,
        max: XI_VIEW_MAX,
        ticks: narrow ? [-20, -10, 0, 10, 20] : [-20, -10, 0, 10, 20],
        format: (v) => (v < 0 ? `−${Math.abs(v).toFixed(0)}` : v.toFixed(0)),
        label: L.xAxisXi,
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

    // Top panel title (keep clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(sigma0, timeRatio, physT), 14, 10, Math.max(80, vw.w - 104));
    ctx.restore();

    // Zero baseline & co-moving center guide xi = 0
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.34);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topBox.x, topPlot.py(0));
    ctx.lineTo(topBox.x + topBox.w, topPlot.py(0));
    ctx.stroke();

    const xi0Px = topPlot.px(0);
    ctx.strokeStyle = withAlpha(p.ink2, 0.25);
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(xi0Px, topBox.y);
    ctx.lineTo(xi0Px, topBox.y + topBox.h);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x, topBox.y - 2, topBox.w, topBox.h + 4);
    ctx.clip();

    // Subtle envelope fill for current |psi(xi, t)|
    ctx.fillStyle = withAlpha(p.cold, 0.08);
    ctx.beginPath();
    for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
      const sx = topPlot.px(XI_FFT[i]);
      const sy = topPlot.py(env[i]);
      if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    for (let i = VIEW_END_IDX; i >= VIEW_START_IDX; i--) {
      ctx.lineTo(topPlot.px(XI_FFT[i]), topPlot.py(-env[i]));
    }
    ctx.closePath();
    ctx.fill();

    // Initial t = 0 dashed envelope ghost +/-|psi_0(xi)| for direct peak-drop & broadening comparison
    ctx.strokeStyle = withAlpha(p.ink2, 0.56);
    ctx.lineWidth = 1.45;
    ctx.setLineDash([5, 4]);
    for (const sign of [1, -1]) {
      ctx.beginPath();
      for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
        const sx = topPlot.px(XI_FFT[i]);
        const sy = topPlot.py(sign * env0[i]);
        if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Chirp-colored carrier Re[psi(xi, t)] using exact local wavenumber:
    // k_loc(xi, t) = k0 + ((t/tau) / (2 sigma0^2 (1 + (t/tau)^2))) * xi
    const chirpCoeff = timeRatio / (2 * sigma0 * sigma0 * (1 + timeRatio * timeRatio));
    const dkNorm = 0.85 / sigma0;
    const midColor = p.work;

    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    for (let i = VIEW_START_IDX; i < VIEW_END_IDX; i++) {
      const xiMid = 0.5 * (XI_FFT[i] + XI_FFT[i + 1]);
      const dkLoc = chirpCoeff * xiMid;
      const u = clamp(dkLoc / dkNorm, -1, 1);
      ctx.strokeStyle = u >= 0 ? mix(midColor, p.cold, u) : mix(midColor, p.hot, -u);
      ctx.beginPath();
      ctx.moveTo(topPlot.px(XI_FFT[i]), topPlot.py(state.re[i]));
      ctx.lineTo(topPlot.px(XI_FFT[i + 1]), topPlot.py(state.re[i + 1]));
      ctx.stroke();
    }

    // Solid current envelope +/-|psi(xi, t)|
    ctx.strokeStyle = withAlpha(p.ink, 0.72);
    ctx.lineWidth = 1.5;
    for (const sign of [1, -1]) {
      ctx.beginPath();
      for (let i = VIEW_START_IDX; i <= VIEW_END_IDX; i++) {
        const sx = topPlot.px(XI_FFT[i]);
        const sy = topPlot.py(sign * env[i]);
        if (i === VIEW_START_IDX) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }

    // Directional chirp tags at the rear (low k, red) and front (high k, blue) once spread
    if (timeRatio >= 0.25 && !narrow) {
      const tagY = topBox.y + topBox.h - 14;
      ctx.font = `700 9.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = p.hot;
      ctx.fillText(L.lowKTag, topBox.x + 8, tagY);
      ctx.textAlign = 'right';
      ctx.fillStyle = p.cold;
      ctx.fillText(L.highKTag, topBox.x + topBox.w - 8, tagY);
    }
    ctx.restore();

    // Compact legend (top-left of top panel)
    ctx.save();
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.ink;
    ctx.fillText(`— ${L.envLegend}`, topBox.x + 7, topBox.y + 5);
    ctx.fillStyle = p.ink2;
    ctx.fillText(`--- ${L.ghostLegend}`, topBox.x + 7, topBox.y + 18);

    // Inline norm-conservation meter (top-right inside topBox, locked at 100%)
    const barW = narrow ? 56 : 78;
    const barH = 6;
    const barX = topBox.x + topBox.w - barW - 8;
    const barY = topBox.y + 19;
    ctx.fillStyle = p.work;
    ctx.textAlign = 'right';
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.fillText(L.normMeter(normRatio.toFixed(3)), barX + barW, topBox.y + 5);

    ctx.fillStyle = withAlpha(p.rule, 0.7);
    ctx.fillRect(barX, barY, barW, barH);
    const fillFrac = clamp(normRatio, 0, 1);
    ctx.fillStyle = p.work;
    ctx.fillRect(barX, barY, barW * fillFrac, barH);
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 0.9;
    ctx.strokeRect(barX, barY, barW, barH);
    ctx.restore();

    // --- Bottom panel: RMS width sigma(t) vs. physical time t in [0, 3 tau] ---
    const tMax = 3.0 * tau;
    const yMax = Math.max(3.5, sigma0 * 3.5);
    const yTicks = niceTicks(0, yMax, narrow ? 3 : 4);
    const botPlot = makePlot(
      botBox,
      {
        min: 0,
        max: tMax,
        ticks: [0, tau, 2 * tau, 3 * tau],
        format: formatTickNum,
        label: L.xAxisTime,
      },
      {
        min: 0,
        max: yMax,
        ticks: yTicks,
        format: formatTickNum,
        label: L.yAxisSigma,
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

    // Vertical dashed marker at t = tau (where sigma = sqrt(2) sigma0)
    const xTauPx = botPlot.px(tau);
    const yTauPx = botPlot.py(sigma0 * Math.SQRT2);
    ctx.strokeStyle = withAlpha(p.work, 0.65);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xTauPx, botBox.y);
    ctx.lineTo(xTauPx, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Small reference ring at (tau, sqrt(2) sigma0)
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(xTauPx, yTauPx, 4.0, 0, Math.PI * 2);
    ctx.stroke();

    // Dashed late-time linear asymptote (sigma0 / tau) t
    ctx.strokeStyle = withAlpha(p.heat, 0.8);
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), botPlot.py(0));
    ctx.lineTo(botPlot.px(tMax), botPlot.py((sigma0 / tau) * tMax));
    ctx.stroke();
    ctx.setLineDash([]);

    // Solid analytic RMS width curve sigma(t) = sigma0 sqrt(1 + (t / tau)^2)
    const nCurve = 160;
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= nCurve; i++) {
      const tv = (i / nCurve) * tMax;
      const sv = sigma0 * Math.sqrt(1 + (tv / tau) * (tv / tau));
      const sx = botPlot.px(tv);
      const sy = botPlot.py(sv);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Coordinate guides & live moving dot at current (physT, sigmaT)
    const curX = botPlot.px(physT);
    const curY = botPlot.py(sigmaT);
    ctx.strokeStyle = withAlpha(p.ink2, 0.36);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, botBox.y + botBox.h);
    ctx.lineTo(curX, curY);
    ctx.lineTo(botBox.x, curY);
    ctx.stroke();
    ctx.setLineDash([]);

    drawDot(ctx, curX, curY, p.ink, p.paper, 5.2);

    // Label next to vertical t = tau line
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.fillStyle = p.work;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.tauMarker(tau), xTauPx + 5, botBox.y + 5);
    ctx.restore();

    // Compact legend in top-left of bottom panel
    ctx.save();
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.curveLegend}`, botBox.x + 7, botBox.y + 5);
    ctx.fillStyle = p.heat;
    ctx.fillText(`--- ${L.asympLegend}`, botBox.x + 7, botBox.y + 18);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [sim, initial, narrow, props.lang]);

  // Smooth playback loop advancing timeRatio from 0 to 3 and wrapping cleanly
  useEffect(() => {
    if (!playing) return;
    const el = canvasRef.current;
    let visible = true;
    const io = el
      ? new IntersectionObserver((es) => {
          visible = es.some((e) => e.isIntersecting);
        })
      : null;
    if (el && io) io.observe(el);
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      if (!visible || !motionAllowed()) return;
      setTimeRatio((prev) => {
        const next = prev + dt * PLAY_RATE;
        return next > 3.0 ? next - 3.0 : next;
      });
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
    };
  }, [playing]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(sigma0, timeRatio, initial.tau, sim.widthRatio, sim.normRatio)}`}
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
                background: 'var(--cold)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.tauReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{initial.tau.toFixed(2)}</b> s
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
            {L.widthRatioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{sim.widthRatio.toFixed(3)}</b>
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
            {L.normReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{sim.normRatio.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            <Toggle
              label={playing ? `⏸ ${L.pause}` : `▶ ${L.play}`}
              on={playing}
              onChange={() => setPlaying((v) => !v)}
            />
            <button type="button" class="toggle" onClick={handleReset}>
              ↺ {L.reset}
            </button>
          </div>
          <Slider
            label={L.sigmaSlider}
            min={1.0}
            max={4.0}
            step={0.5}
            value={sigma0}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setSigma0(cleanSigma0(v, base.sigma0))}
          />
          <Slider
            label={L.timeRatioSlider}
            min={0.0}
            max={3.0}
            step={0.25}
            value={timeRatio}
            format={(v) => v.toFixed(2)}
            onChange={(v) => {
              setPlaying(false);
              setTimeRatio(cleanTimeRatio(v, base.timeRatio));
            }}
          />
        </>
      }
    />
  );
}
