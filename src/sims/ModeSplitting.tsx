/**
 * Normal-mode frequency splitting vs coupling ratio k_c/k and avoided crossing vs detune delta
 * for two coupled oscillators (lesson 6.1, figure fig-6-1b).
 *
 * Fixed physical parameters: m = 0.5 kg, k = 8.0 N/m (omega0 = 4.00 rad/s, T0 = pi/2 s).
 * Static computed figure (does not animate): redraws whenever view, kcRatio, detune, size, or theme changes.
 * - 'coupling' view: omega/omega0 vs k_c/k in [0, 1] with flat blue omega_s/omega0 = 1,
 *   exact orange omega_a/omega0 = sqrt(1 + 2 k_c/k), dashed grey weak-coupling tangent 1 + k_c/k,
 *   and vertical marker at current kcRatio.
 * - 'avoided' view: sweep delta in [-0.5, 0.5] via twoMassMatrices + normalModeSolve, showing
 *   uncoupled dashed lines crossing at delta = 0, repelling coupled branches omega_-(delta) (blue)
 *   and omega_+(delta) (orange), double-headed arrow for minimum avoided gap at delta = 0,
 *   and vertical marker at current detune.
 * Steps may set { view, kcRatio, detune }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { normalModeSolve, twoMassMatrices } from '~/physics/coupled';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type SplittingView = 'coupling' | 'avoided';
export type ModeSplittingTaskId = 'weak-coupling' | 'strong-coupling' | 'avoided-crossing';

export interface ModeSplittingProps {
  id: string;
  lang: Lang;
  view?: SplittingView;
  kcRatio?: number;
  detune?: number;
  tasks?: ModeSplittingTaskId[];
}

const M = 0.5;
const K = 8.0;
const OMEGA0 = Math.sqrt(K / M); // 4.00 rad/s

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanView = (v: unknown, d: SplittingView): SplittingView =>
  v === 'coupling' || v === 'avoided' ? v : d;

const cleanKcRatio = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, 0.02, 1.0) : d;

const cleanDetune = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, -0.4, 0.4) : d;

const STEP_PRESETS: Record<string, { view: SplittingView; kcRatio: number; detune: number }> = {
  'weak-coupling': { view: 'coupling', kcRatio: 0.05, detune: 0 },
  'strong-coupling': { view: 'coupling', kcRatio: 0.8, detune: 0 },
  'avoided-crossing': { view: 'avoided', kcRatio: 0.1, detune: 0 },
};

const TEXT = {
  en: {
    task: {
      'weak-coupling': 'Inspect weak coupling (k_c/k ≤ 0.08) and confirm the tangent 1 + k_c/k tracks the exact branch closely.',
      'strong-coupling': 'Raise k_c/k to 0.70 or higher and watch the exact branch bend below the weak-coupling tangent.',
      'avoided-crossing': 'Switch to avoided crossing vs δ and sweep δ through zero to see the two modes repel.',
    } satisfies Record<ModeSplittingTaskId, string>,
    label: 'Live figure: normal-mode frequency splitting versus coupling ratio and avoided crossing versus spring detuning.',
    viewCoupling: 'Mode splitting vs k_c/k',
    viewAvoided: 'Avoided crossing vs δ',
    kcLabel: 'coupling ratio k_c / k',
    detuneLabel: 'detune δ = Δk / k',
    splitReadout: 'Δω / ω₀',
    texReadout: 'T_ex / T₀',
    weakErrReadout: 'weak-coupling error',
    minGapReadout: 'gap Δω(0) at δ = 0',
    xAxisCoupling: 'coupling ratio k_c / k',
    xAxisAvoided: 'detune δ = Δk / k',
    yAxis: 'ω / ω₀',
    uncoupledLegend: 'uncoupled',
    describeCoupling: (kcRatio: number, split: number, texT0: number, errPct: number) =>
      `Mode splitting at k_c/k = ${kcRatio.toFixed(2)}: Δω/ω₀ = ${split.toFixed(3)}, T_ex/T₀ = ${texT0.toFixed(1)}, weak-coupling error ${errPct.toFixed(1)}%.`,
    describeAvoided: (kcRatio: number, detune: number, split: number, texT0: number, minGap: number) =>
      `Avoided crossing at k_c/k = ${kcRatio.toFixed(2)}, δ = ${detune.toFixed(2)}: Δω/ω₀ = ${split.toFixed(3)}, T_ex/T₀ = ${texT0.toFixed(1)}, gap at δ = 0 is ${minGap.toFixed(2)} rad/s.`,
  },
  he: {
    task: {
      'weak-coupling': `בדקו צימוד חלש (${iso('k_c/k ≤ 0.08')}) וודאו שהמשיק ${iso('1 + k_c/k')} עוקב מקרוב אחר הענף המדויק.`,
      'strong-coupling': `העלו את ${iso('k_c/k')} ל-${iso('0.70')} ומעלה וראו כיצד הענף המדויק מתכופף מתחת לקירוב הצימוד החלש.`,
      'avoided-crossing': `עברו לתצוגת חצייה נמנעת מול ${iso('δ')} וסרקו דרך אפס כדי לראות את דחיית האופנים.`,
    } satisfies Record<ModeSplittingTaskId, string>,
    label: 'איור חי: פיצול אופנים מול חוזק צימוד וחצייה נמנעת מול אי-התאמת קפיצים.',
    viewCoupling: `פיצול אופנים מול ${iso('k_c/k')}`,
    viewAvoided: `חצייה נמנעת מול ${iso('δ')}`,
    kcLabel: `חוזק צימוד ${iso('k_c / k')}`,
    detuneLabel: `אי-התאמה ${iso('δ = Δk / k')}`,
    splitReadout: iso('Δω / ω₀'),
    texReadout: iso('T_ex / T₀'),
    weakErrReadout: 'שגיאת קירוב צימוד חלש',
    minGapReadout: `פער ${iso('Δω(0)')} ב-${iso('δ = 0')}`,
    xAxisCoupling: `חוזק צימוד ${iso('k_c / k')}`,
    xAxisAvoided: `אי-התאמה ${iso('δ = Δk / k')}`,
    yAxis: iso('ω / ω₀'),
    uncoupledLegend: 'ללא צימוד',
    describeCoupling: (kcRatio: number, split: number, texT0: number, errPct: number) =>
      `פיצול אופנים ב-${iso(`k_c/k = ${kcRatio.toFixed(2)}`)}: ${iso(`Δω/ω₀ = ${split.toFixed(3)}`)}, ${iso(`T_ex/T₀ = ${texT0.toFixed(1)}`)}, שגיאת קירוב צימוד חלש ${iso(`${errPct.toFixed(1)}%`)}.`,
    describeAvoided: (kcRatio: number, detune: number, split: number, texT0: number, minGap: number) =>
      `חצייה נמנעת ב-${iso(`k_c/k = ${kcRatio.toFixed(2)}`)}, ${iso(`δ = ${detune.toFixed(2)}`)}: ${iso(`Δω/ω₀ = ${split.toFixed(3)}`)}, ${iso(`T_ex/T₀ = ${texT0.toFixed(1)}`)}, פער ב-${iso('δ = 0')} הוא ${iso(`${minGap.toFixed(2)} rad/s`)}.`,
  },
} satisfies Record<Lang, unknown>;

function formatSigned(v: number): string {
  if (Math.abs(v) < 1e-9) return '0.00';
  return v > 0 ? `+${v.toFixed(2)}` : `−${Math.abs(v).toFixed(2)}`;
}

export default function ModeSplitting(props: ModeSplittingProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    view: cleanView(props.view, 'coupling'),
    kcRatio: cleanKcRatio(props.kcRatio, 0.05),
    detune: cleanDetune(props.detune, 0),
  };

  const [view, setView] = useState<SplittingView>(base.view);
  const [kcRatio, setKcRatio] = useState<number>(base.kcRatio);
  const [detune, setDetune] = useState<number>(base.detune);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is ModeSplittingTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextView = st.view !== undefined ? cleanView(st.view, base.view) : preset?.view;
        const nextKc = typeof st.kcRatio === 'number' ? cleanKcRatio(st.kcRatio, base.kcRatio) : preset?.kcRatio;
        const nextDetune = typeof st.detune === 'number' ? cleanDetune(st.detune, base.detune) : preset?.detune;
        if (nextView !== undefined) setView(nextView);
        if (nextKc !== undefined) setKcRatio(nextKc);
        if (nextDetune !== undefined) setDetune(nextDetune);
      }),
    [props.id],
  );

  // Compute exact eigenfrequencies at current state, at delta = 0, and along the avoided-crossing sweep.
  const data = useMemo(() => {
    const kc = kcRatio * K;
    const activeDetune = view === 'avoided' ? detune : 0;

    const zeroMat = twoMassMatrices(M, K, kc, 0);
    const zeroModes = normalModeSolve(zeroMat.M, zeroMat.K);
    const minGap = zeroModes.frequencies[1] - zeroModes.frequencies[0]; // rad/s at delta = 0

    const curMat = twoMassMatrices(M, K, kc, activeDetune);
    const curModes = normalModeSolve(curMat.M, curMat.K);
    const omegaLo = curModes.frequencies[0];
    const omegaHi = curModes.frequencies[1];
    const deltaOmega = omegaHi - omegaLo;
    const splitRatio = deltaOmega / OMEGA0;
    const tExOverT0 = deltaOmega > 1e-12 ? OMEGA0 / deltaOmega : Infinity;

    // Weak-coupling splitting approximation: Delta_omega / omega0 approx k_c / k.
    const exactCouplingSplit = minGap / OMEGA0;
    const approxCouplingSplit = kcRatio;
    const weakErrPct = exactCouplingSplit > 1e-12 ? (100 * Math.abs(approxCouplingSplit - exactCouplingSplit)) / exactCouplingSplit : 0;

    // Precompute avoided-crossing branches for delta in [-0.5, 0.5] via twoMassMatrices + normalModeSolve.
    const nSweep = 160;
    const dArr = new Float64Array(nSweep + 1);
    const loArr = new Float64Array(nSweep + 1);
    const hiArr = new Float64Array(nSweep + 1);
    let maxHiRatio = 1.25;
    for (let i = 0; i <= nSweep; i++) {
      const d = -0.5 + (i / nSweep) * 1.0;
      const mat = twoMassMatrices(M, K, kc, d);
      const modes = normalModeSolve(mat.M, mat.K);
      dArr[i] = d;
      loArr[i] = modes.frequencies[0] / OMEGA0;
      hiArr[i] = modes.frequencies[1] / OMEGA0;
      if (hiArr[i] > maxHiRatio) maxHiRatio = hiArr[i];
    }

    return {
      zeroLoRatio: zeroModes.frequencies[0] / OMEGA0,
      zeroHiRatio: zeroModes.frequencies[1] / OMEGA0,
      minGap,
      omegaLoRatio: omegaLo / OMEGA0,
      omegaHiRatio: omegaHi / OMEGA0,
      splitRatio,
      tExOverT0,
      weakErrPct,
      nSweep,
      dArr,
      loArr,
      hiArr,
      maxHiRatio,
    };
  }, [view, kcRatio, detune]);

  useEffect(() => {
    setLive(
      view === 'coupling'
        ? L.describeCoupling(kcRatio, data.splitRatio, data.tExOverT0, data.weakErrPct)
        : L.describeAvoided(kcRatio, detune, data.splitRatio, data.tExOverT0, data.minGap),
    );
    const t = props.tasks;
    if (t?.includes('weak-coupling') && view === 'coupling' && kcRatio <= 0.08) {
      markTask(`${props.id}:weak-coupling`);
    }
    if (t?.includes('strong-coupling') && view === 'coupling' && kcRatio >= 0.7) {
      markTask(`${props.id}:strong-coupling`);
    }
    if (t?.includes('avoided-crossing') && view === 'avoided') {
      markTask(`${props.id}:avoided-crossing`);
    }
  }, [view, kcRatio, detune, data.splitRatio, data.tExOverT0, data.weakErrPct, data.minGap]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    // Reserve top space for legend and clear the top-right SimShell tool buttons.
    const plotBox = insetBox({ x: 0, y: 0, w: vw.w, h: vw.h }, { l: 54, r: 22, t: 44, b: 44 });

    if (view === 'coupling') {
      const plot = makePlot(
        plotBox,
        {
          min: 0,
          max: 1.0,
          ticks: [0, 0.2, 0.4, 0.6, 0.8, 1.0],
          format: (v) => (v === 0 ? '0' : v.toFixed(1)),
          label: L.xAxisCoupling,
        },
        {
          min: 0.85,
          max: 2.05,
          ticks: [1.0, 1.2, 1.4, 1.6, 1.8, 2.0],
          format: (v) => v.toFixed(1),
          label: L.yAxis,
        },
      );
      drawAxes(ctx, plot, p, { dir });

      // Subtle shaded splitting wedge between omega_s/omega0 = 1 and exact omega_a/omega0
      ctx.save();
      ctx.beginPath();
      ctx.rect(plotBox.x, plotBox.y, plotBox.w, plotBox.h);
      ctx.clip();
      ctx.fillStyle = withAlpha(p.work, 0.075);
      ctx.beginPath();
      const fillSteps = 60;
      ctx.moveTo(plot.px(0), plot.py(1));
      for (let i = 0; i <= fillSteps; i++) {
        const u = (i / fillSteps) * kcRatio;
        ctx.lineTo(plot.px(u), plot.py(Math.sqrt(1 + 2 * u)));
      }
      ctx.lineTo(plot.px(kcRatio), plot.py(1));
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Dashed grey weak-coupling tangent 1 + k_c/k
      drawCurve(ctx, plot, (u) => 1 + u, {
        color: withAlpha(p.ink2, 0.78),
        width: 1.7,
        dash: [6, 4],
        samples: 80,
      });

      // Flat blue symmetric branch omega_s / omega0 = 1
      drawCurve(ctx, plot, () => 1, {
        color: p.cold,
        width: 2.4,
        samples: 4,
      });

      // Exact orange antisymmetric branch omega_a / omega0 = sqrt(1 + 2 k_c/k)
      drawCurve(ctx, plot, (u) => Math.sqrt(1 + 2 * u), {
        color: p.heat,
        width: 2.5,
        samples: 180,
      });

      // Vertical marker at current kcRatio with dots
      const mx = plot.px(kcRatio);
      const yS = plot.py(1);
      const yA = plot.py(Math.sqrt(1 + 2 * kcRatio));
      const yApprox = plot.py(1 + kcRatio);

      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.5);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(mx, plotBox.y);
      ctx.lineTo(mx, plotBox.y + plotBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Splitting bracket segment between omega_s and omega_a
      ctx.strokeStyle = p.work;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(mx, yS);
      ctx.lineTo(mx, yA);
      ctx.stroke();

      // Hollow marker on tangent (shows weak-coupling overshoot)
      ctx.fillStyle = p.paper;
      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(mx, yApprox, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Filled markers on exact branches
      ctx.fillStyle = p.cold;
      ctx.beginPath();
      ctx.arc(mx, yS, 4.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p.heat;
      ctx.beginPath();
      ctx.arc(mx, yA, 4.8, 0, Math.PI * 2);
      ctx.fill();

      // Label Delta omega beside the splitting bracket when wide enough
      if (yS - yA > 14) {
        const alignRight = kcRatio > 0.78;
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.fillStyle = p.work;
        ctx.direction = 'ltr';
        ctx.textAlign = alignRight ? 'right' : 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('Δω', alignRight ? mx - 7 : mx + 7, (yS + yA) * 0.5);
      }

      // Compact legend along top-left (away from top-right tool buttons on narrow viewports)
      const legY = 22;
      let lx = 14;
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      const drawLegItem = (label: string, color: string, dashed = false) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = dashed ? 1.7 : 2.3;
        ctx.setLineDash(dashed ? [4, 3] : []);
        ctx.beginPath();
        ctx.moveTo(lx, legY);
        ctx.lineTo(lx + 15, legY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.fillText(label, lx + 19, legY);
        lx += 19 + ctx.measureText(label).width + 14;
      };
      drawLegItem('ω_s/ω₀', p.cold);
      drawLegItem('ω_a/ω₀', p.heat);
      drawLegItem('1 + k_c/k', p.ink2, true);
      ctx.restore();
    } else {
      // Avoided crossing vs detune delta in [-0.5, 0.5]
      const yMax = Math.max(1.45, Math.ceil((data.maxHiRatio + 0.08) * 10) / 10);
      const yMin = 0.65;
      const plot = makePlot(
        plotBox,
        {
          min: -0.5,
          max: 0.5,
          ticks: [-0.4, -0.2, 0, 0.2, 0.4],
          format: (v) => (v === 0 ? '0' : v > 0 ? `+${v.toFixed(1)}` : `−${Math.abs(v).toFixed(1)}`),
          label: L.xAxisAvoided,
        },
        {
          min: yMin,
          max: yMax,
          format: (v) => v.toFixed(1),
          label: L.yAxis,
        },
      );
      drawAxes(ctx, plot, p, { dir });

      // Uncoupled dashed lines crossing at delta = 0
      drawCurve(ctx, plot, () => 1, {
        color: withAlpha(p.ink2, 0.58),
        width: 1.5,
        dash: [5, 4],
        samples: 4,
      });
      drawCurve(ctx, plot, (d) => Math.sqrt(1 + d), {
        color: withAlpha(p.ink2, 0.58),
        width: 1.5,
        dash: [5, 4],
        samples: 120,
      });

      // Coupled repelling branches from exact twoMassMatrices + normalModeSolve sweep
      ctx.save();
      ctx.beginPath();
      ctx.rect(plotBox.x, plotBox.y - 2, plotBox.w, plotBox.h + 4);
      ctx.clip();

      const strokeSweep = (arr: Float64Array, color: string) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i <= data.nSweep; i++) {
          const sx = plot.px(data.dArr[i]);
          const sy = plot.py(arr[i]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      };
      strokeSweep(data.loArr, p.cold);
      strokeSweep(data.hiArr, p.heat);
      ctx.restore();

      // Double-headed green arrow marking the minimum avoided gap at delta = 0
      const xZero = plot.px(0);
      const yZeroLo = plot.py(data.zeroLoRatio);
      const yZeroHi = plot.py(data.zeroHiRatio);
      const gapPx = yZeroLo - yZeroHi;

      ctx.save();
      if (gapPx >= 14) {
        const yMid = (yZeroLo + yZeroHi) * 0.5;
        const head = Math.min(7, gapPx * 0.34);
        arrow(ctx, xZero, yMid, xZero, yZeroHi + 1.5, { color: p.work, width: 2, head });
        arrow(ctx, xZero, yMid, xZero, yZeroLo - 1.5, { color: p.work, width: 2, head });
      } else {
        ctx.strokeStyle = p.work;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(xZero, yZeroHi);
        ctx.lineTo(xZero, yZeroLo);
        ctx.moveTo(xZero - 4, yZeroHi);
        ctx.lineTo(xZero + 4, yZeroHi);
        ctx.moveTo(xZero - 4, yZeroLo);
        ctx.lineTo(xZero + 4, yZeroLo);
        ctx.stroke();
      }

      // Label Δω_min next to the delta = 0 gap (shift side if detune marker is nearby)
      const labelOnLeft = detune >= 0 && detune < 0.16;
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.work;
      ctx.direction = 'ltr';
      ctx.textAlign = labelOnLeft ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('Δω(0)', labelOnLeft ? xZero - 8 : xZero + 8, (yZeroHi + yZeroLo) * 0.5);

      // Vertical dashed marker and dots at current detune
      const dx = plot.px(detune);
      const yCurLo = plot.py(data.omegaLoRatio);
      const yCurHi = plot.py(data.omegaHiRatio);

      ctx.strokeStyle = withAlpha(p.ink2, 0.52);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(dx, plotBox.y);
      ctx.lineTo(dx, plotBox.y + plotBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = p.cold;
      ctx.beginPath();
      ctx.arc(dx, yCurLo, 4.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p.heat;
      ctx.beginPath();
      ctx.arc(dx, yCurHi, 4.8, 0, Math.PI * 2);
      ctx.fill();

      // Compact legend along top-left (away from top-right tool buttons on narrow viewports)
      const legY = 22;
      let lx = 14;
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      const drawLegItem = (label: string, color: string, dashed = false, itemDir: 'ltr' | 'rtl' = 'ltr') => {
        ctx.strokeStyle = color;
        ctx.lineWidth = dashed ? 1.5 : 2.3;
        ctx.setLineDash(dashed ? [4, 3] : []);
        ctx.beginPath();
        ctx.moveTo(lx, legY);
        ctx.lineTo(lx + 15, legY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.direction = itemDir;
        ctx.fillText(label, lx + 19, legY);
        lx += 19 + ctx.measureText(label).width + 14;
      };
      drawLegItem('ω₋/ω₀', p.cold);
      drawLegItem('ω₊/ω₀', p.heat);
      drawLegItem(L.uncoupledLegend, p.ink2, true, dir);
      ctx.restore();
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [view, kcRatio, detune, data, narrow, props.lang]);

  const summary =
    view === 'coupling'
      ? L.describeCoupling(kcRatio, data.splitRatio, data.tExOverT0, data.weakErrPct)
      : L.describeAvoided(kcRatio, detune, data.splitRatio, data.tExOverT0, data.minGap);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${summary}`}
      canvasRef={canvasRef}
      aspect={narrow ? 1.05 : 1.85}
      live={live}
      tasks={tasks}
      onReset={() => {
        setView(base.view);
        setKcRatio(base.kcRatio);
        setDetune(base.detune);
      }}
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
            {L.splitReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{data.splitRatio.toFixed(3)}</b>
            </bdi>
          </span>
          <span>
            {L.texReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{data.tExOverT0.toFixed(1)}</b>
            </bdi>
          </span>
          {view === 'coupling' ? (
            <span>
              {L.weakErrReadout}:{' '}
              <bdi class="ltr">
                <b class="q">{data.weakErrPct.toFixed(1)}</b>%
              </bdi>
            </span>
          ) : (
            <span>
              {L.minGapReadout}:{' '}
              <bdi class="ltr">
                <b class="q">{data.minGap.toFixed(2)}</b> rad/s
              </bdi>
            </span>
          )}
        </div>
      }
      controls={
        <>
          <div class="group">
            <Toggle
              label={L.viewCoupling}
              on={view === 'coupling'}
              onChange={() => setView('coupling')}
              swatch="var(--heat)"
            />
            <Toggle
              label={L.viewAvoided}
              on={view === 'avoided'}
              onChange={() => setView('avoided')}
              swatch="var(--work)"
            />
          </div>
          <Slider
            label={L.kcLabel}
            min={0.02}
            max={1.0}
            step={0.02}
            value={kcRatio}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setKcRatio(cleanKcRatio(v, base.kcRatio))}
          />
          {view === 'avoided' && (
            <Slider
              label={L.detuneLabel}
              min={-0.4}
              max={0.4}
              step={0.02}
              value={detune}
              format={formatSigned}
              onChange={(v) => setDetune(cleanDetune(v, base.detune))}
            />
          )}
        </>
      }
    />
  );
}
