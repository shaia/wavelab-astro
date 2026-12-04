/**
 * Two-wavenumber spatial beat wave packet and space-time worldlines (lesson 12.1, figure fig-12-1b).
 *
 * Exact superposition centered at x0 = 8.0 m:
 *   psi(x, t) = cos[(k0 + dk)(x - x0) - (w0 + dw) t] + cos[(k0 - dk)(x - x0) - (w0 - dw) t]
 *             = 2 cos(dk (x - x0) - dw t) cos(k0 (x - x0) - w0 t)
 * Fixed carrier reference: k0 = 4.0 rad/m, v_p = 2.0 m/s (w0 = 8.0 rad/s),
 * with envelope speed v_env = dw / dk = vRatio * v_p and beat half-length L_beat = pi / dk.
 *
 * Top panel: spatial beat psi(x, t) (blue) inside its envelope +/- 2 cos(dk(x - x0) - dw t) (orange dashed)
 * on x in [0, 20] m, with orange crest dot moving at v_p = 2.00 m/s and green envelope-peak dot moving at v_env.
 * Bottom panel: space-time worldline diagram (x horizontal vs. t vertical on [0, 4] s) plotting the orange
 * dashed crest ray x = x0 + v_p t and green solid envelope ray x = x0 + v_env t with live moving dots linked
 * vertically to the top panel.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type SpatialBeatPacketTaskId =
  | 'spatial-beats-water'
  | 'narrower-band-longer'
  | 'anomalous-backward';

export interface SpatialBeatPacketProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  dk?: number;
  vRatio?: number;
  tasks?: SpatialBeatPacketTaskId[];
}

const DEFAULT_FIG_ID = 'fig-12-1b';

// Fixed carrier parameters
const K0 = 4.0; // rad/m
const V_P = 2.0; // m/s
const OMEGA0 = K0 * V_P; // 8.0 rad/s

// Spatial window [0, 20] m and worldline time window [0, 4] s
// Starting at x0 = 8.0 m keeps both rays inside [4, 20] m across the full vRatio in [-0.5, 1.5] range.
const X_MIN = 0;
const X_MAX = 20;
const X0 = 8.0;
const T_MAX = 4.0;
const TIME_SCALE = 0.65; // wall s -> physical s (~6.2 s per full 4 s loop)

const GRID_N = 360;
const X_GRID = new Float64Array(GRID_N + 1);
for (let i = 0; i <= GRID_N; i++) X_GRID[i] = X_MIN + (i / GRID_N) * (X_MAX - X_MIN);

const RATIO_PRESETS = [0.5, 1.0, -0.5] as const;

const STEP_PRESETS: Record<string, { dk: number; vRatio: number }> = {
  'spatial-beats-water': { dk: 0.4, vRatio: 0.5 },
  'narrower-band-longer': { dk: 0.2, vRatio: 0.5 },
  'anomalous-backward': { dk: 0.4, vRatio: -0.5 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanDk = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 0.2, 1.0) : d;

const cleanVRatio = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 4) / 4, -0.5, 1.5) : d;

function formatSigned(v: number, digits = 2): string {
  if (Math.abs(v) < 1e-9) return (0).toFixed(digits);
  return v < 0 ? `−${Math.abs(v).toFixed(digits)}` : v.toFixed(digits);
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
      'spatial-beats-water':
        'At Δk = 0.4 rad/m and v_g / v_p = 0.50, watch carrier crests move right at 2.00 m/s while the beat envelope glides forward at half speed (1.00 m/s).',
      'narrower-band-longer':
        'Halve the wavenumber spread to Δk = 0.2 rad/m: the beat envelope half-length π / Δk doubles from 7.85 m to 15.71 m (narrower Δk gives a longer packet).',
      'anomalous-backward':
        'Set v_g / v_p = −0.50: carrier crests still race rightward at 2.00 m/s, yet the green envelope peak and its worldline tilt backward at −1.00 m/s.',
    } satisfies Record<SpatialBeatPacketTaskId, string>,
    label:
      'Live figure: two-wavenumber spatial beat wave inside its cosine envelope above a space-time worldline diagram comparing the carrier crest ray (v_p) and envelope peak ray (Δω/Δk).',
    presetName: {
      '0.5': 'v_g/v_p = 0.50',
      '1': 'v_g/v_p = 1.00',
      '-0.5': 'v_g/v_p = −0.50',
    } as Record<string, string>,
    dkSlider: 'wavenumber spread Δk (rad/m)',
    ratioSlider: 'velocity ratio v_g / v_p',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    vpReadout: 'carrier speed v_p',
    vEnvReadout: 'envelope speed Δω/Δk',
    beatLenReadout: 'beat half-length π/Δk',
    xAxisPos: 'position x (m)',
    yAxisPsi: 'ψ(x, t)',
    yAxisTime: 'time t (s)',
    topTitle: (dk: number, vEnv: number) =>
      `Spatial beat: k₀ = ${K0.toFixed(1)} rad/m, Δk = ${dk.toFixed(1)} rad/m, Δω/Δk = ${formatSigned(vEnv)} m/s`,
    botTitle: 'Space-time worldlines: crest ray x = x₀ + v_p t vs. envelope ray x = x₀ + v_env t',
    crestTag: 'crest (v_p)',
    envTag: 'envelope (Δω/Δk)',
    crestRayLegend: 'crest ray (v_p)',
    envRayLegend: 'envelope ray (Δω/Δk)',
    lobeLabel: (len: number) => `π/Δk = ${len.toFixed(2)} m`,
    describe: (dk: number, vRatio: number, vEnv: number, beatHalfLen: number) =>
      `Spatial beat with Δk = ${dk.toFixed(1)} rad/m and v_g / v_p = ${formatSigned(vRatio)}: carrier speed v_p = ${V_P.toFixed(2)} m/s, envelope speed Δω/Δk = ${formatSigned(vEnv)} m/s, beat half-length π/Δk = ${beatHalfLen.toFixed(2)} m.`,
  },
  he: {
    task: {
      'spatial-beats-water': `עבור ${iso('Δk = 0.4 rad/m')} ו־${iso('v_g / v_p = 0.50')}, עקבו אחר פסגות הגל הנושא הנעות ימינה ב־${iso('2.00 m/s')} בעוד מעטפת הפעימה המרחבית נעה במחצית המהירות (${iso('1.00 m/s')}).`,
      'narrower-band-longer': `הקטינו בחצי את פיזור מספרי הגל ל־${iso('Δk = 0.2 rad/m')}: אורך מחצית הפעימה ${iso('π / Δk')} מוכפל מ־${iso('7.85 m')} ל־${iso('15.71 m')} (רוחב פס צר יותר יוצר חבילת גלים ארוכה יותר).`,
      'anomalous-backward': `קבעו ${iso('v_g / v_p = −0.50')}: פסגות הגל הנושא עדיין נעות ימינה ב־${iso('2.00 m/s')}, אך שיא המעטפת הירוק וקו העולם שלו נעים אחורה ב־${iso('−1.00 m/s')}.`,
    } satisfies Record<SpatialBeatPacketTaskId, string>,
    label: `איור חי: פעימה מרחבית משני מספרי גל בתוך המעטפת שלה מעל דיאגרמת מרחב-זמן המשווה בין קו העולם של פסגת הגל הנושא (${iso('v_p')}) לבין קו העולם של שיא המעטפת (${iso('Δω/Δk')}).`,
    presetName: {
      '0.5': iso('v_g/v_p = 0.50'),
      '1': iso('v_g/v_p = 1.00'),
      '-0.5': iso('v_g/v_p = −0.50'),
    } as Record<string, string>,
    dkSlider: `מרווח מספרי גל ${iso('Δk (rad/m)')}`,
    ratioSlider: `יחס מהירויות ${iso('v_g / v_p')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    vpReadout: `מהירות גל נושא ${iso('v_p')}`,
    vEnvReadout: `מהירות מעטפת ${iso('Δω/Δk')}`,
    beatLenReadout: `אורך חצי פעימה ${iso('π/Δk')}`,
    xAxisPos: `מיקום ${iso('x (m)')}`,
    yAxisPsi: iso('ψ(x, t)'),
    yAxisTime: `זמן ${iso('t (s)')}`,
    topTitle: (dk: number, vEnv: number) =>
      `פעימה מרחבית: ${iso(`k₀ = ${K0.toFixed(1)} rad/m`)}, ${iso(`Δk = ${dk.toFixed(1)} rad/m`)}, ${iso(`Δω/Δk = ${formatSigned(vEnv)} m/s`)}`,
    botTitle: `קווי עולם במרחב-זמן: פסגה (${iso('v_p')}) מול מעטפת (${iso('Δω/Δk')})`,
    crestTag: `פסגה (${iso('v_p')})`,
    envTag: `מעטפת (${iso('Δω/Δk')})`,
    crestRayLegend: `קו עולם פסגה (${iso('v_p')})`,
    envRayLegend: `קו עולם מעטפת (${iso('Δω/Δk')})`,
    lobeLabel: (len: number) => iso(`π/Δk = ${len.toFixed(2)} m`),
    describe: (dk: number, vRatio: number, vEnv: number, beatHalfLen: number) =>
      `פעימה מרחבית עם ${iso(`Δk = ${dk.toFixed(1)} rad/m`)} ו־${iso(`v_g / v_p = ${formatSigned(vRatio)}`)}: מהירות גל נושא ${iso(`${V_P.toFixed(2)} m/s`)}, מהירות מעטפת ${iso(`${formatSigned(vEnv)} m/s`)}, אורך חצי פעימה ${iso(`${beatHalfLen.toFixed(2)} m`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function SpatialBeatPacket(props: SpatialBeatPacketProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    dk: cleanDk(props.dk, 0.4),
    vRatio: cleanVRatio(props.vRatio, 0.5),
  };

  const [dk, setDk] = useState<number>(base.dk);
  const [vRatio, setVRatio] = useState<number>(base.vRatio);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is SpatialBeatPacketTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextDk = typeof st.dk === 'number' ? cleanDk(st.dk, base.dk) : preset?.dk;
        const nextRatio = typeof st.vRatio === 'number' ? cleanVRatio(st.vRatio, base.vRatio) : preset?.vRatio;
        let resetClock = false;
        if (nextDk !== undefined) {
          setDk(nextDk);
          resetClock = true;
        }
        if (nextRatio !== undefined) {
          setVRatio(nextRatio);
          resetClock = true;
        }
        if (resetClock) tAnchorRef.current = lastRawTRef.current;
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  const model = useMemo(() => {
    const vEnv = vRatio * V_P;
    const dOmega = vEnv * dk;
    const beatHalfLen = Math.PI / dk;
    return { vEnv, dOmega, beatHalfLen };
  }, [dk, vRatio]);

  useEffect(() => {
    setLive(L.describe(dk, vRatio, model.vEnv, model.beatHalfLen));
    const t = props.tasks;
    if (t?.includes('spatial-beats-water') && Math.abs(dk - 0.4) < 0.05 && Math.abs(vRatio - 0.5) < 0.05) {
      markTask(`${figId}:spatial-beats-water`);
    }
    if (t?.includes('narrower-band-longer') && dk <= 0.25) {
      markTask(`${figId}:narrower-band-longer`);
    }
    if (t?.includes('anomalous-backward') && vRatio <= -0.25) {
      markTask(`${figId}:anomalous-backward`);
    }
  }, [dk, vRatio, model.vEnv, model.beatHalfLen, figId]);

  const handleReset = () => {
    setDk(base.dk);
    setVRatio(base.vRatio);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const { vEnv, dOmega, beatHalfLen } = model;

    const elapsedWall = Math.max(0, t - tAnchorRef.current);
    const simT = (((elapsedWall * TIME_SCALE) % T_MAX) + T_MAX) % T_MAX;

    const xCrest = X0 + V_P * simT;
    const xEnv = X0 + vEnv * simT;
    // Exact wave height at the tracked carrier crest (cos(k0(xCrest - x0) - w0 t) = +1)
    const yCrest = 2 * Math.cos(dk * (xCrest - X0) - dOmega * simT);

    const splitY = vw.h * 0.5;
    const leftPad = narrow ? 48 : 54;
    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 16, t: 28, b: 22 });
    const botBox = insetBox({ x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 }, { l: leftPad, r: 16, t: 22, b: 40 });

    const xTicks = narrow ? [0, 5, 10, 15, 20] : [0, 4, 8, 12, 16, 20];

    // --- Top panel: Spatial beat waveform & envelope on x in [0, 20] m ---
    const topPlot = makePlot(
      topBox,
      { min: X_MIN, max: X_MAX, ticks: xTicks, format: () => '' },
      {
        min: -2.55,
        max: 2.55,
        ticks: [-2, 0, 2],
        format: (v) => (v < 0 ? `−${Math.abs(v).toFixed(0)}` : v.toFixed(0)),
        label: L.yAxisPsi,
      },
    );
    drawAxes(ctx, topPlot, p, { dir });

    // --- Bottom panel: Space-time worldline diagram (x vs. t) ---
    const botPlot = makePlot(
      botBox,
      {
        min: X_MIN,
        max: X_MAX,
        ticks: xTicks,
        format: (v) => v.toFixed(0),
        label: L.xAxisPos,
      },
      {
        min: 0,
        max: T_MAX,
        ticks: [0, 1, 2, 3, 4],
        format: (v) => v.toFixed(0),
        label: L.yAxisTime,
      },
    );
    drawAxes(ctx, botPlot, p, { dir });

    // Panel titles (keep top title clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(dk, vEnv), 14, 10, Math.max(80, vw.w - 104));
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 18, Math.max(80, botBox.w - 4));
    ctx.restore();

    // Vertical dashed guide lines linking top markers directly to their worldline dots below
    const xCrestPx = topPlot.px(xCrest);
    const xEnvPx = topPlot.px(xEnv);
    const yNowPx = botPlot.py(simT);

    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = withAlpha(p.work, 0.55);
    ctx.beginPath();
    ctx.moveTo(xEnvPx, topPlot.py(2));
    ctx.lineTo(xEnvPx, yNowPx);
    ctx.stroke();

    ctx.strokeStyle = withAlpha(p.heat, 0.55);
    ctx.beginPath();
    ctx.moveTo(xCrestPx, topPlot.py(yCrest));
    ctx.lineTo(xCrestPx, yNowPx);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Top panel zero baseline
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topBox.x, topPlot.py(0));
    ctx.lineTo(topBox.x + topBox.w, topPlot.py(0));
    ctx.stroke();
    ctx.restore();

    // Top panel curves (clipped)
    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x, topBox.y - 2, topBox.w, topBox.h + 4);
    ctx.clip();

    // Subtle translucent fill inside |envelope|
    ctx.fillStyle = withAlpha(p.cold, 0.08);
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const envAbs = 2 * Math.abs(Math.cos(dk * (X_GRID[i] - X0) - dOmega * simT));
      const sx = topPlot.px(X_GRID[i]);
      const sy = topPlot.py(envAbs);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    for (let i = GRID_N; i >= 0; i--) {
      const envAbs = 2 * Math.abs(Math.cos(dk * (X_GRID[i] - X0) - dOmega * simT));
      ctx.lineTo(topPlot.px(X_GRID[i]), topPlot.py(-envAbs));
    }
    ctx.closePath();
    ctx.fill();

    // Blue spatial beat waveform psi(x, t)
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 1.9;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const dx = X_GRID[i] - X0;
      const psi = 2 * Math.cos(dk * dx - dOmega * simT) * Math.cos(K0 * dx - OMEGA0 * simT);
      const sx = topPlot.px(X_GRID[i]);
      const sy = topPlot.py(psi);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Orange dashed envelope +/- 2 cos(dk(x - x0) - dw t)
    ctx.strokeStyle = withAlpha(p.heat, 0.85);
    ctx.lineWidth = 1.65;
    ctx.setLineDash([5, 3]);
    for (const sign of [1, -1]) {
      ctx.beginPath();
      for (let i = 0; i <= GRID_N; i++) {
        const envVal = sign * 2 * Math.cos(dk * (X_GRID[i] - X0) - dOmega * simT);
        const sx = topPlot.px(X_GRID[i]);
        const sy = topPlot.py(envVal);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Direction arrows near markers (only when speed is nonzero)
    const envArrowY = topPlot.py(2.26);
    if (Math.abs(vEnv) > 0.05) {
      const sgn = vEnv > 0 ? 1 : -1;
      const lenPx = Math.min(34, Math.max(16, Math.abs(vEnv) * 14));
      arrow(ctx, xEnvPx, envArrowY, xEnvPx + sgn * lenPx, envArrowY, {
        color: p.work,
        width: 1.8,
        head: 5.5,
      });
    }

    // Subtle beat half-length bracket pi / dk beneath the tracked envelope lobe
    const lobeL = Math.max(X_MIN + 0.2, xEnv - 0.5 * beatHalfLen);
    const lobeR = Math.min(X_MAX - 0.2, xEnv + 0.5 * beatHalfLen);
    if (lobeR - lobeL > 2.2) {
      const yBr = topPlot.py(-2.22);
      const xLPx = topPlot.px(lobeL);
      const xRPx = topPlot.px(lobeR);
      ctx.strokeStyle = withAlpha(p.ink2, 0.55);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(xLPx, yBr - 3);
      ctx.lineTo(xLPx, yBr + 3);
      ctx.moveTo(xLPx, yBr);
      ctx.lineTo(xRPx, yBr);
      ctx.moveTo(xRPx, yBr - 3);
      ctx.lineTo(xRPx, yBr + 3);
      ctx.stroke();
      ctx.font = `600 9.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.lobeLabel(beatHalfLen), 0.5 * (xLPx + xRPx), yBr - 2);
    }

    // Top panel tracker dots (green at envelope peak, orange on tracked carrier crest)
    const lockedTop = Math.abs(xCrest - xEnv) < 0.2 && Math.abs(yCrest - 2) < 0.25;
    drawDot(ctx, xEnvPx, topPlot.py(2), p.work, p.paper, lockedTop ? 6.6 : 5.4);
    drawDot(ctx, xCrestPx, topPlot.py(yCrest), p.heat, p.paper, lockedTop ? 4.2 : 5.2);
    ctx.restore();

    // Compact legend inside top-left of top panel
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

    // --- Bottom panel: Space-time worldlines (clipped) ---
    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Faint vertical reference x = x0 so backward tilt (v_env < 0) stands out immediately
    const x0Px = botPlot.px(X0);
    ctx.strokeStyle = withAlpha(p.ink2, 0.34);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(x0Px, botBox.y);
    ctx.lineTo(x0Px, botBox.y + botBox.h);
    ctx.stroke();

    // Faint horizontal current-time line t = simT
    ctx.strokeStyle = withAlpha(p.ink2, 0.32);
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(botBox.x, yNowPx);
    ctx.lineTo(botBox.x + botBox.w, yNowPx);
    ctx.stroke();
    ctx.setLineDash([]);

    // Orange dashed carrier crest worldline: x = x0 + v_p t
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.1;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(X0), botPlot.py(0));
    ctx.lineTo(botPlot.px(X0 + V_P * T_MAX), botPlot.py(T_MAX));
    ctx.stroke();
    ctx.setLineDash([]);

    // Green solid envelope worldline: x = x0 + v_env t
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(botPlot.px(X0), botPlot.py(0));
    ctx.lineTo(botPlot.px(X0 + vEnv * T_MAX), botPlot.py(T_MAX));
    ctx.stroke();

    // Origin dot at (x0, 0)
    ctx.fillStyle = p.ink2;
    ctx.beginPath();
    ctx.arc(x0Px, botPlot.py(0), 3.0, 0, Math.PI * 2);
    ctx.fill();

    // Live worldline dots at current time t
    const lockedBot = Math.abs(xCrest - xEnv) < 0.2;
    drawDot(ctx, xEnvPx, yNowPx, p.work, p.paper, lockedBot ? 6.6 : 5.4);
    drawDot(ctx, xCrestPx, yNowPx, p.heat, p.paper, lockedBot ? 4.2 : 5.2);
    ctx.restore();

    // Compact legend inside top-left of bottom panel
    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.heat;
    ctx.fillText(`--- ${L.crestRayLegend}`, botBox.x + 6, botBox.y + 4);
    ctx.fillStyle = p.work;
    ctx.fillText(`— ${L.envRayLegend}`, botBox.x + 6, botBox.y + 18);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [model, dk, vRatio, playing, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(dk, vRatio, model.vEnv, model.beatHalfLen)}`}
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
              <b class="q">{V_P.toFixed(2)}</b> m/s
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
            {L.vEnvReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{formatSigned(model.vEnv, 2)}</b> m/s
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
            {L.beatLenReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.beatHalfLen.toFixed(2)}</b> m
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {RATIO_PRESETS.map((r) => (
              <Toggle
                key={r}
                label={<bdi dir="ltr">{L.presetName[String(r)]}</bdi>}
                on={Math.abs(vRatio - r) < 0.01}
                onChange={() => {
                  setVRatio(r);
                  tAnchorRef.current = lastRawTRef.current;
                }}
                swatch={r < 0 ? 'var(--heat)' : r === 1 ? 'var(--cold)' : 'var(--work)'}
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
            label={L.dkSlider}
            min={0.2}
            max={1.0}
            step={0.1}
            value={dk}
            format={(v) => v.toFixed(1)}
            onChange={(v) => {
              setDk(cleanDk(v, base.dk));
              tAnchorRef.current = lastRawTRef.current;
            }}
          />
          <Slider
            label={L.ratioSlider}
            min={-0.5}
            max={1.5}
            step={0.25}
            value={vRatio}
            format={(v) => formatSigned(v, 2)}
            onChange={(v) => {
              setVRatio(cleanVRatio(v, base.vRatio));
              tAnchorRef.current = lastRawTRef.current;
            }}
          />
        </>
      }
    />
  );
}
