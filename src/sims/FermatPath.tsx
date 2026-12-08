/**
 * Fermat's principle of stationary optical travel time across a planar interface:
 * trial ray path A(0, h1) -> (x, 0) -> B(d, -h2) versus the exact Snell stationary path x*,
 * stacked directly above the optical-path-length curve c T(x) = n1 L1 + n2 L2 showing the
 * flat stationary bottom d(c T)/dx = n1 sin(theta1) - n2 sin(theta2) = 0
 * (lesson 17.1, figure fig-17-1b).
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { fermatGradient, fermatStationaryX, fermatTravelTime, snellAngle } from '~/physics/interfaces';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type FermatPathTaskId = 'fermat-air-water' | 'fermat-off-snell' | 'fermat-equal-indices';

export interface FermatPathProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  n1?: number;
  n2?: number;
  xCross?: number;
  tasks?: FermatPathTaskId[];
}

const DEFAULT_FIG_ID = 'fig-17-1b';

const H1 = 1.0; // source height above interface [m]
const H2 = 1.0; // receiver depth below interface [m]
const D = 2.0; // horizontal separation [m]
const N_MIN = 1.0;
const N_MAX = 2.0;
const X_MIN = 0.05;
const X_MAX = 1.95;
const SAMPLES = 240;

const STEP_PRESETS: Record<string, { n1: number; n2: number; xCross: number }> = {
  'fermat-air-water': { n1: 1.0, n2: 1.33, xCross: 1.27 },
  'fermat-off-snell': { n1: 1.0, n2: 1.33, xCross: 0.6 },
  'fermat-equal-indices': { n1: 1.0, n2: 1.0, xCross: 1.0 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanIndex = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, N_MIN, N_MAX) : d;

const cleanX = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, X_MIN, X_MAX) : d;

function axisRange(minVal: number, maxVal: number, targetTicks: number): { yMin: number; yMax: number; ticks: number[] } {
  const rawTicks = niceTicks(minVal, maxVal, targetTicks);
  const step = rawTicks.length >= 2 ? rawTicks[1] - rawTicks[0] : Math.max(0.2, maxVal - minVal);
  const yMin = Math.floor(minVal / step + 1e-9) * step;
  const yMax = Math.ceil(maxVal / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let k = Math.round(yMin / step); k * step <= yMax + step * 1e-6; k++) {
    ticks.push(Number((k * step).toPrecision(10)));
  }
  return { yMin: Number(yMin.toPrecision(10)), yMax: Number(yMax.toPrecision(10)), ticks };
}

const TEXT = {
  en: {
    task: {
      'fermat-air-water':
        'Air to water (n₁ = 1.00, n₂ = 1.33): move x to the stationary bottom x* ≈ 1.27 m where cT ≈ 3.263 m and n₁ sin θ₁ − n₂ sin θ₂ ≈ 0.',
      'fermat-off-snell':
        'Drag x away from x* to x = 0.60 m: travel time climbs to cT ≈ 3.454 m and the Snell mismatch jumps to −0.568.',
      'fermat-equal-indices':
        'Set equal indices (n₁ = n₂ = 1.00): verify the stationary path is the straight line x* = 1.000 m with cT = 2.828 m.',
    } satisfies Record<FermatPathTaskId, string>,
    label:
      'Live figure: Fermat stationary-time explorer showing a trial ray path from A to B across a planar interface alongside the exact Snell path x*, stacked above the optical path length curve cT(x).',
    n1Slider: 'upper index n₁',
    n2Slider: 'lower index n₂',
    xSlider: 'crossing point x (m)',
    snapBtn: 'Snap to stationary x*',
    reset: 'Reset',
    oplReadout: 'optical path cT(x)',
    xStarReadout: 'stationary x*',
    snellDiffReadout: 'n₁ sin θ₁ − n₂ sin θ₂',
    mUnit: 'm',
    topTitle: (n1: number, n2: number, x: number) =>
      `Trial ray vs Snell path: n₁ = ${n1.toFixed(2)}, n₂ = ${n2.toFixed(2)}, x = ${x.toFixed(2)} m`,
    botTitle: 'Optical path length cT(x) = n₁ L₁ + n₂ L₂ — flat stationary bottom at dT/dx = 0',
    botTitleNarrow: 'Optical path cT(x) — flat minimum at x*',
    xAxis: 'crossing coordinate x (m)',
    yAxis: 'cT(x) (m)',
    sourceTag: 'A (0, 1 m)',
    targetTag: 'B (2 m, −1 m)',
    snellRefTag: 'Snell x*',
    flatBadge: 'Stationary phase (dT/dx ≈ 0)',
    offBadge: 'Off-Snell (phases cancel)',
    describe: (x: number, opl: number, xStar: number, diff: number) =>
      `At x = ${x.toFixed(2)} m: optical path length cT = ${opl.toFixed(3)} m, stationary Snell crossing x* = ${xStar.toFixed(3)} m, gradient n1 sin(theta1) - n2 sin(theta2) = ${diff.toFixed(3)}.`,
  },
  he: {
    task: {
      'fermat-air-water': `אוויר אל מים (${iso('n₁ = 1.00, n₂ = 1.33')}): העבירו את ${iso('x')} לתחתית הסטציונרית ${iso('x* ≈ 1.27 m')} שבה ${iso('cT ≈ 3.263 m')} ו־${iso('n₁ sin θ₁ − n₂ sin θ₂ ≈ 0')}.`,
      'fermat-off-snell': `גררו את ${iso('x')} הרחק מ־${iso('x*')} אל ${iso('x = 0.60 m')}: הדרך האופטית עולה ל־${iso('cT ≈ 3.454 m')} ואי-התאמת סנל קופצת ל־${iso('−0.568')}.`,
      'fermat-equal-indices': `קבעו מקדמים שווים (${iso('n₁ = n₂ = 1.00')}): ודאו שהמסלול הסטציונרי הוא הקו הישר ${iso('x* = 1.000 m')} עם ${iso('cT = 2.828 m')}.`,
    } satisfies Record<FermatPathTaskId, string>,
    label: `איור חי: חקר עקרון פרמה — מסלול קרן ניסיוני מ־${iso('A')} אל ${iso('B')} דרך גבול מישורי לצד מסלול סנל הסטציונרי ${iso('x*')}, מעל עקומת הדרך האופטית ${iso('cT(x)')}.`,
    n1Slider: `מקדם עליון ${iso('n₁')}`,
    n2Slider: `מקדם תחתון ${iso('n₂')}`,
    xSlider: `נקודת חצייה ${iso('x (m)')}`,
    snapBtn: `קפוץ לנקודה הסטציונרית ${iso('x*')}`,
    reset: 'איפוס',
    oplReadout: `דרך אופטית ${iso('cT(x)')}`,
    xStarReadout: `חצייה סטציונרית ${iso('x*')}`,
    snellDiffReadout: iso('n₁ sin θ₁ − n₂ sin θ₂'),
    mUnit: 'מ׳',
    topTitle: (n1: number, n2: number, x: number) =>
      `מסלול ניסיוני מול מסלול סנל: ${iso(`n₁ = ${n1.toFixed(2)}`)}, ${iso(`n₂ = ${n2.toFixed(2)}`)}, ${iso(`x = ${x.toFixed(2)} m`)}`,
    botTitle: `אורך דרך אופטי ${iso('cT(x) = n₁ L₁ + n₂ L₂')} — תחתית שטוחה ב־${iso('dT/dx = 0')}`,
    botTitleNarrow: `דרך אופטית ${iso('cT(x)')} — מינימום שטוח ב־${iso('x*')}`,
    xAxis: `קואורדינטת חצייה ${iso('x (m)')}`,
    yAxis: iso('cT(x) (m)'),
    sourceTag: iso('A (0, 1 m)'),
    targetTag: iso('B (2 m, −1 m)'),
    snellRefTag: `סנל ${iso('x*')}`,
    flatBadge: `פאזה סטציונרית (${iso('dT/dx ≈ 0')})`,
    offBadge: 'מחוץ לסנל (פאזות מתבטלות)',
    describe: (x: number, opl: number, xStar: number, diff: number) =>
      `ב־${iso(`x = ${x.toFixed(2)} m`)}: דרך אופטית ${iso(`cT = ${opl.toFixed(3)} m`)}, נקודת סנל סטציונרית ${iso(`x* = ${xStar.toFixed(3)} m`)}, שיפוע ${iso(`n₁ sin θ₁ − n₂ sin θ₂ = ${diff.toFixed(3)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function FermatPath(props: FermatPathProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    n1: cleanIndex(props.n1, 1.0),
    n2: cleanIndex(props.n2, 1.33),
    xCross: cleanX(props.xCross, 1.27),
  };

  const [n1, setN1] = useState<number>(base.n1);
  const [n2, setN2] = useState<number>(base.n2);
  const [xCross, setXCross] = useState<number>(base.xCross);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is FermatPathTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextN1 = typeof st.n1 === 'number' ? cleanIndex(st.n1, base.n1) : preset?.n1;
        const nextN2 = typeof st.n2 === 'number' ? cleanIndex(st.n2, base.n2) : preset?.n2;
        const nextX = typeof st.xCross === 'number' ? cleanX(st.xCross, base.xCross) : preset?.xCross;
        if (nextN1 !== undefined) setN1(nextN1);
        if (nextN2 !== undefined) setN2(nextN2);
        if (nextX !== undefined) setXCross(nextX);
      }),
    [figId],
  );

  const sweep = useMemo(() => {
    const xs = new Float64Array(SAMPLES + 1);
    const opls = new Float64Array(SAMPLES + 1);
    let minOpl = Infinity;
    let maxOpl = -Infinity;

    for (let i = 0; i <= SAMPLES; i++) {
      const x = (i / SAMPLES) * D;
      const opl = fermatTravelTime(x, H1, H2, D, n1, n2, 1.0);
      xs[i] = x;
      opls[i] = opl;
      if (opl < minOpl) minOpl = opl;
      if (opl > maxOpl) maxOpl = opl;
    }

    const star = fermatStationaryX(H1, H2, D, n1, n2);
    const starOpl = fermatTravelTime(star.x, H1, H2, D, n1, n2, 1.0);
    // Cross-check stationary angle against snellAngle
    const snellCheck = snellAngle(n1, n2, star.theta1);

    return { xs, opls, minOpl, maxOpl, star, starOpl, snellCheck };
  }, [n1, n2]);

  const current = useMemo(() => {
    const opl = fermatTravelTime(xCross, H1, H2, D, n1, n2, 1.0);
    const diff = fermatGradient(xCross, H1, H2, D, n1, n2);
    const theta1 = Math.atan2(xCross, H1);
    const theta2 = Math.atan2(D - xCross, H2);
    const nearStationary = Math.abs(xCross - sweep.star.x) < 0.035;
    return { opl, diff, theta1, theta2, nearStationary };
  }, [xCross, n1, n2, sweep.star.x]);

  useEffect(() => {
    setLive(L.describe(xCross, current.opl, sweep.star.x, current.diff));
    const t = props.tasks;
    if (
      t?.includes('fermat-air-water') &&
      Math.abs(n1 - 1.0) < 0.04 &&
      Math.abs(n2 - 1.33) < 0.04 &&
      Math.abs(xCross - sweep.star.x) < 0.04
    ) {
      markTask(`${figId}:fermat-air-water`);
    }
    if (
      t?.includes('fermat-off-snell') &&
      Math.abs(n1 - 1.0) < 0.04 &&
      Math.abs(n2 - 1.33) < 0.04 &&
      Math.abs(xCross - sweep.star.x) > 0.3
    ) {
      markTask(`${figId}:fermat-off-snell`);
    }
    if (
      t?.includes('fermat-equal-indices') &&
      Math.abs(n1 - n2) < 0.04 &&
      Math.abs(xCross - 1.0) < 0.05
    ) {
      markTask(`${figId}:fermat-equal-indices`);
    }
  }, [xCross, n1, n2, current.opl, current.diff, sweep.star.x, figId]);

  const handleSnap = () => {
    setXCross(cleanX(sweep.star.x, base.xCross));
    invalidate();
  };

  const handleReset = () => {
    setN1(base.n1);
    setN2(base.n2);
    setXCross(base.xCross);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const splitY = vw.h * 0.51;
    const leftPad = narrow ? 44 : 52;
    const rightPad = 16;

    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: rightPad, t: 22, b: 10 });
    const botBox = insetBox({ x: 0, y: splitY + 2, w: vw.w, h: vw.h - splitY - 2 }, { l: leftPad, r: rightPad, t: 22, b: 36 });

    // Top title (keep clear of SimShell top-right tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(n1, n2, xCross), 12, 8, Math.max(80, vw.w - 104));
    ctx.restore();

    // ==================== 1. TOP PANEL: 2D RAY GEOMETRY ====================
    const mapX = (x: number) => topBox.x + (x / D) * topBox.w;
    const mapY = (y: number) => topBox.y + ((H1 - y) / (H1 + H2)) * topBox.h;
    const ifaceY = mapY(0);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(topBox.x, topBox.y, topBox.w, topBox.h, 5);
    ctx.clip();

    // Upper and lower medium tints
    ctx.fillStyle = withAlpha(p.cold, 0.04 + 0.14 * clamp(n1 - 1, 0, 1));
    ctx.fillRect(topBox.x, topBox.y, topBox.w, ifaceY - topBox.y);
    ctx.fillStyle = withAlpha(p.work, 0.04 + 0.16 * clamp(n2 - 1, 0, 1));
    ctx.fillRect(topBox.x, ifaceY, topBox.w, topBox.y + topBox.h - ifaceY);

    // Interface line z = 0
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(topBox.x, ifaceY);
    ctx.lineTo(topBox.x + topBox.w, ifaceY);
    ctx.stroke();

    const ax = mapX(0);
    const ay = mapY(H1);
    const bx = mapX(D);
    const by = mapY(-H2);
    const sxStar = mapX(sweep.star.x);
    const sxTrial = mapX(xCross);

    // Dashed normal at trial crossing x
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(sxTrial, topBox.y + 4);
    ctx.lineTo(sxTrial, topBox.y + topBox.h - 4);
    ctx.stroke();
    ctx.setLineDash([]);

    // Exact stationary Snell reference path (dashed teal)
    ctx.strokeStyle = withAlpha(p.work, 0.72);
    ctx.lineWidth = 1.9;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(sxStar, ifaceY);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);

    // Stationary marker x* on interface
    ctx.fillStyle = p.work;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(sxStar, ifaceY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Trial broken ray A -> (x, 0) -> B
    const trialColor = current.nearStationary ? p.work : p.heat;
    arrow(ctx, ax, ay, sxTrial, ifaceY, { color: trialColor, width: 2.5, head: 9 });
    arrow(ctx, sxTrial, ifaceY, bx, by, { color: trialColor, width: 2.5, head: 9 });

    // Angle arcs theta_1 and theta_2 at (xCross, 0)
    const arcR = clamp(topBox.h * 0.22, 16, 26);
    if (current.theta1 > 0.06) {
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sxTrial, ifaceY, arcR, -Math.PI / 2 - current.theta1, -Math.PI / 2);
      ctx.stroke();
      const a1 = -Math.PI / 2 - current.theta1 * 0.5;
      ctx.font = `700 9.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.fillStyle = p.cold;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('θ₁', sxTrial + Math.cos(a1) * (arcR + 10), ifaceY + Math.sin(a1) * (arcR + 10));
    }
    if (current.theta2 > 0.06) {
      ctx.strokeStyle = p.work;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sxTrial, ifaceY, arcR, Math.PI / 2 - current.theta2, Math.PI / 2);
      ctx.stroke();
      const a2 = Math.PI / 2 - current.theta2 * 0.5;
      ctx.font = `700 9.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.fillStyle = p.work;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('θ₂', sxTrial + Math.cos(a2) * (arcR + 10), ifaceY + Math.sin(a2) * (arcR + 10));
    }

    // Trial crossing dot
    ctx.fillStyle = trialColor;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(sxTrial, ifaceY, 5.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Source A and receiver B dots
    for (const [px, py, color] of [
      [ax, ay, p.cold],
      [bx, by, p.accent],
    ] as const) {
      ctx.fillStyle = color;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Labels for A, B, n1, n2, and stationary status badge
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.cold;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.sourceTag, ax + 8, ay + 4);
    ctx.fillStyle = p.ink2;
    ctx.fillText(`n₁ = ${n1.toFixed(2)}`, topBox.x + 8, ifaceY - 14);

    ctx.fillStyle = p.accent;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.targetTag, bx - 8, by - 4);
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`n₂ = ${n2.toFixed(2)}`, topBox.x + 8, ifaceY + 5);

    // Compact status badge top-right of top panel
    const badgeText = current.nearStationary ? L.flatBadge : L.offBadge;
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    const bw = Math.min(topBox.w * 0.56, ctx.measureText(badgeText).width + 14);
    const bh = 18;
    const bxPill = topBox.x + topBox.w - bw - 6;
    const byPill = topBox.y + 5;
    ctx.fillStyle = withAlpha(p.paper, 0.9);
    ctx.strokeStyle = withAlpha(trialColor, 0.65);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bxPill, byPill, bw, bh, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = trialColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, bxPill + bw * 0.5, byPill + bh * 0.5 + 0.5, bw - 8);

    ctx.restore();

    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(topBox.x, topBox.y, topBox.w, topBox.h, 5);
    ctx.stroke();

    // ==================== 2. BOTTOM PANEL: cT(x) CURVE ====================
    const span = Math.max(0.3, sweep.maxOpl - sweep.minOpl);
    const yRange = axisRange(Math.max(0, sweep.minOpl - span * 0.14), sweep.maxOpl + span * 0.16, narrow ? 3 : 4);
    const xTicks = narrow ? [0, 0.5, 1.0, 1.5, 2.0] : [0, 0.4, 0.8, 1.0, 1.2, 1.6, 2.0];

    const botPlot = makePlot(
      botBox,
      {
        min: 0,
        max: D,
        ticks: xTicks,
        format: (v) => v.toFixed(1),
        label: L.xAxis,
      },
      {
        min: yRange.yMin,
        max: yRange.yMax,
        ticks: yRange.ticks,
        format: (v) => v.toFixed(1),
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
    ctx.fillText(narrow ? L.botTitleNarrow : L.botTitle, botBox.x + 2, botBox.y - 16, Math.max(80, botBox.w - 4));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Soft stationary-phase band around x* where cT(x) is nearly flat
    const flatLo = botPlot.px(clamp(sweep.star.x - 0.14, 0, D));
    const flatHi = botPlot.px(clamp(sweep.star.x + 0.14, 0, D));
    ctx.fillStyle = withAlpha(p.work, 0.12);
    ctx.fillRect(flatLo, botBox.y, Math.max(2, flatHi - flatLo), botBox.h);

    // Vertical dashed guide at x*
    const starPx = botPlot.px(sweep.star.x);
    const starPy = botPlot.py(sweep.starOpl);
    ctx.strokeStyle = withAlpha(p.work, 0.65);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(starPx, botBox.y);
    ctx.lineTo(starPx, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Short horizontal tangent segment at stationary minimum (dT/dx = 0)
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(starPx - 22, starPy);
    ctx.lineTo(starPx + 22, starPy);
    ctx.stroke();

    // Solid curve cT(x)
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= SAMPLES; i++) {
      const px = botPlot.px(sweep.xs[i]);
      const py = botPlot.py(sweep.opls[i]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Stationary minimum ring
    ctx.fillStyle = p.work;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(starPx, starPy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Label for x*
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.work;
    ctx.textAlign = starPx > botBox.x + botBox.w * 0.72 ? 'right' : 'left';
    ctx.textBaseline = 'top';
    const labelOffset = starPx > botBox.x + botBox.w * 0.72 ? -6 : 6;
    ctx.fillText(L.snellRefTag, starPx + labelOffset, botBox.y + 4);

    // Live cursor vertical dashed line & tangent slope segment at current xCross
    const curPx = botPlot.px(xCross);
    const curPy = botPlot.py(current.opl);

    ctx.strokeStyle = withAlpha(trialColor, 0.72);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(curPx, botBox.y);
    ctx.lineTo(curPx, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Tangent line showing current slope d(cT)/dx = n1 sin(theta1) - n2 sin(theta2)
    const dxTan = 0.16;
    const p1x = botPlot.px(xCross - dxTan);
    const p1y = botPlot.py(current.opl - current.diff * dxTan);
    const p2x = botPlot.px(xCross + dxTan);
    const p2y = botPlot.py(current.opl + current.diff * dxTan);
    ctx.strokeStyle = trialColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p1x, p1y);
    ctx.lineTo(p2x, p2y);
    ctx.stroke();

    // Glow + live dot on cT(x)
    const halo = ctx.createRadialGradient(curPx, curPy, 2, curPx, curPy, 11);
    halo.addColorStop(0, withAlpha(trialColor, 0.4));
    halo.addColorStop(1, withAlpha(trialColor, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(curPx, curPy, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = trialColor;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(curPx, curPy, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [n1, n2, xCross, narrow, props.lang]);

  const diffFormatted = Math.abs(current.diff) < 0.0005 ? '0.000' : current.diff.toFixed(3);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(xCross, current.opl, sweep.star.x, current.diff)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.8 : 1.34}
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
            {L.oplReadout}:{' '}
            {props.lang === 'he' ? (
              <>
                <bdi class="ltr">
                  <b class="q">{current.opl.toFixed(3)}</b>
                </bdi>{' '}
                {L.mUnit}
              </>
            ) : (
              <bdi class="ltr">
                <b class="q">{current.opl.toFixed(3)}</b> {L.mUnit}
              </bdi>
            )}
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
            {L.xStarReadout}:{' '}
            {props.lang === 'he' ? (
              <>
                <bdi class="ltr">
                  <b class="q">{sweep.star.x.toFixed(3)}</b>
                </bdi>{' '}
                {L.mUnit}
              </>
            ) : (
              <bdi class="ltr">
                <b class="q">{sweep.star.x.toFixed(3)}</b> {L.mUnit}
              </bdi>
            )}
          </span>
          <span>
            <span
              class="swatch"
              style={{
                display: 'inline-block',
                width: '0.7em',
                height: '0.7em',
                borderRadius: '50%',
                background: current.nearStationary ? 'var(--work)' : 'var(--heat)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.snellDiffReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{diffFormatted}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            <button type="button" class="toggle" onClick={handleSnap}>
              ⌖ {L.snapBtn}
            </button>
            <button type="button" class="toggle" onClick={handleReset}>
              ↺ {L.reset}
            </button>
          </div>
          <Slider
            label={L.xSlider}
            min={X_MIN}
            max={X_MAX}
            step={0.01}
            value={xCross}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setXCross(cleanX(v, base.xCross))}
          />
          <Slider
            label={L.n1Slider}
            min={N_MIN}
            max={N_MAX}
            step={0.01}
            value={n1}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setN1(cleanIndex(v, base.n1))}
          />
          <Slider
            label={L.n2Slider}
            min={N_MIN}
            max={N_MAX}
            step={0.01}
            value={n2}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setN2(cleanIndex(v, base.n2))}
          />
        </>
      }
    />
  );
}
