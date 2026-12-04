/**
 * Discrete chain dispersion relation omega(k) / omega_cut vs k a / pi and log-log continuum-limit
 * convergence error vs N + 1 (lesson 7.1, figure fig-7-1b).
 *
 * Fixed continuum parameters: total length L = 1.0 m, wave speed c = 4.0 m/s.
 * As N varies, lattice spacing a = L / (N + 1) and cutoff omega_cut(N) = 2 c / a = 2 (N + 1) c / L.
 * Normalizing to u = k a / pi in [0, 1] and omega / omega_cut in [0, 1.15] places EVERY chain's N
 * allowed modes u_p = p / (N + 1) onto the exact same universal sine curve |sin((pi/2) u)|.
 *
 * Static computed figure (does not animate): redraws whenever view, N, size, or theme changes.
 * - 'dispersion' view: universal blue curve sin((pi/2) u), dashed grey continuum tangent (pi/2) u,
 *   dashed orange cutoff ceiling at 1.0, and the N discrete allowed modes as solid dots.
 * - 'convergence' view: log-log plot of relative continuum error (omega_p^inf - omega_p) / omega_p^inf
 *   vs N + 1 in [4, 160] for p = 1 (blue), p = 2 (orange), p = 3 (green), overlaid on dashed
 *   (p pi)^2 / (24 (N + 1)^2) slope -2 lines, with a vertical marker at the current N.
 * Steps may set { view, N }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { chainDispersion } from '~/physics/coupled';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type DispersionView = 'dispersion' | 'convergence';
export type ChainDispersionTaskId = 'dispersion-linear' | 'band-edge-cutoff' | 'continuum-convergence';

export interface ChainDispersionProps {
  id: string;
  lang: Lang;
  view?: DispersionView;
  N?: number;
  tasks?: ChainDispersionTaskId[];
}

const LENGTH = 1.0; // m
const WAVE_SPEED = 4.0; // m/s
const UNIT_MASS = 1.0;

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanView = (v: unknown, d: DispersionView): DispersionView =>
  v === 'dispersion' || v === 'convergence' ? v : d;

const cleanN = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 3, 60) : d;

const STEP_PRESETS: Record<string, { view: DispersionView; N: number }> = {
  'dispersion-linear': { view: 'dispersion', N: 20 },
  'band-edge-cutoff': { view: 'dispersion', N: 5 },
  'continuum-convergence': { view: 'convergence', N: 50 },
};

/** Exact relative continuum error (omega_p^inf - omega_p) / omega_p^inf for mode p at N + 1 = np1. */
function continuumRelError(pMode: number, np1: number): number {
  const theta = (pMode * Math.PI) / (2 * np1);
  if (theta <= 0) return 0;
  return Math.max(0, 1 - Math.sin(theta) / theta);
}

/** Leading-order asymptotic continuum error (p pi)^2 / (24 (N + 1)^2). */
function asymptoticError(pMode: number, np1: number): number {
  return ((pMode * Math.PI) ** 2) / (24 * np1 * np1);
}

/** Format top-mode ratio < 1 cleanly without ever rounding up to 1.000. */
function formatSubCutoff(ratio: number): string {
  return ratio >= 0.9995 ? ratio.toFixed(4) : ratio.toFixed(3);
}

const TEXT = {
  en: {
    task: {
      'dispersion-linear': 'At N = 20, inspect the low-k modes hugging the dashed linear continuum line ω = c k.',
      'band-edge-cutoff': 'Lower N to 5 and confirm the top mode ω_N stays strictly below the band-edge cutoff ω_cut.',
      'continuum-convergence': 'Switch to continuum error vs N and raise N to 50 to see the error fall as 1 / (N + 1)².',
    } satisfies Record<ChainDispersionTaskId, string>,
    label: 'Live figure: universal discrete-chain dispersion curve with allowed modes and log-log continuum-limit convergence versus N.',
    viewDispersion: 'Dispersion curve ω(k)',
    viewConvergence: 'Continuum error vs N',
    nLabel: 'masses N',
    readN: 'N',
    readTopRatio: 'ω_N / ω_cut',
    readLowErr: 'p = 1 continuum error',
    xAxisDisp: 'k a / π',
    yAxisDisp: 'ω / ω_cut',
    xAxisConv: 'N + 1',
    yAxisConv: 'relative error (ω∞ − ω) / ω∞',
    yAxisConvShort: 'rel. error',
    legSine: 'sin(πu/2)',
    legTangent: 'continuum (πu/2)',
    legTangentShort: 'continuum',
    legCutoff: 'cutoff ω_cut',
    legCutoffShort: 'cutoff',
    bandEdgeBadge: 'band edge · cutoff',
    slopeBadge: 'slope −2',
    legAsymp: '(pπ)² / 24(N+1)²',
    legAsympShort: '∝ 1/(N+1)²',
    describeDisp: (n: number, topRatio: number, errPct: number) =>
      `Dispersion curve for N = ${n} masses: top mode ω_N / ω_cut = ${formatSubCutoff(topRatio)} (< 1), lowest-mode continuum error ${errPct.toFixed(3)}%.`,
    describeConv: (n: number, topRatio: number, errPct: number) =>
      `Continuum convergence at N = ${n}: top mode ω_N / ω_cut = ${formatSubCutoff(topRatio)}, lowest-mode relative error ${errPct.toFixed(3)}%.`,
  },
  he: {
    task: {
      'dispersion-linear': `ב-${iso('N = 20')}, בדקו כיצד האופנים הנמוכים נצמדים לישר גבול הרצף המקווקו ${iso('ω = c k')}.`,
      'band-edge-cutoff': `הורידו את ${iso('N')} ל-${iso('5')} וודאו שהאופן העליון ${iso('ω_N')} נשאר תמיד מתחת לתדר הקטעון ${iso('ω_cut')}.`,
      'continuum-convergence': `עברו להתכנסות לגבול הרצף והעלו ל-${iso('N = 50')} כדי לראות את השגיאה צונחת כמו ${iso('1 / (N + 1)²')}.`,
    } satisfies Record<ChainDispersionTaskId, string>,
    label: 'איור חי: עקומת יחס נפיצה אוניברסלית של שרשרת בדידה עם האופנים המותרים וגרף לוגריתמי של התכנסות לגבול הרצף מול N.',
    viewDispersion: `עקומת נפיצה ${iso('ω(k)')}`,
    viewConvergence: 'התכנסות לגבול הרצף',
    nLabel: `מספר מסות ${iso('N')}`,
    readN: iso('N'),
    readTopRatio: iso('ω_N / ω_cut'),
    readLowErr: `שגיאת גבול הרצף (${iso('p = 1')})`,
    xAxisDisp: iso('k a / π'),
    yAxisDisp: iso('ω / ω_cut'),
    xAxisConv: iso('N + 1'),
    yAxisConv: `שגיאה יחסית ${iso('(ω∞ − ω) / ω∞')}`,
    yAxisConvShort: 'שגיאה יחסית',
    legSine: iso('sin(πu/2)'),
    legTangent: `גבול הרצף ${iso('(πu/2)')}`,
    legTangentShort: 'גבול הרצף',
    legCutoff: `תדר קטעון ${iso('ω_cut')}`,
    legCutoffShort: 'תדר קטעון',
    bandEdgeBadge: 'קצה הסרט · תדר קטעון',
    slopeBadge: `שיפוע ${iso('−2')}`,
    legAsymp: iso('(pπ)² / 24(N+1)²'),
    legAsympShort: iso('∝ 1/(N+1)²'),
    describeDisp: (n: number, topRatio: number, errPct: number) =>
      `יחס נפיצה עבור ${iso(`N = ${n}`)} מסות: אופן עליון ${iso(`ω_N / ω_cut = ${formatSubCutoff(topRatio)}`)} (קטן מ-1), שגיאת גבול הרצף באופן היסודי ${iso(`${errPct.toFixed(3)}%`)}.`,
    describeConv: (n: number, topRatio: number, errPct: number) =>
      `התכנסות לגבול הרצף ב-${iso(`N = ${n}`)}: אופן עליון ${iso(`ω_N / ω_cut = ${formatSubCutoff(topRatio)}`)}, שגיאה יחסית באופן היסודי ${iso(`${errPct.toFixed(3)}%`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function ChainDispersion(props: ChainDispersionProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    view: cleanView(props.view, 'dispersion'),
    N: cleanN(props.N, 20),
  };

  const [view, setView] = useState<DispersionView>(base.view);
  const [nMasses, setNMasses] = useState<number>(base.N);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is ChainDispersionTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextView = st.view !== undefined ? cleanView(st.view, base.view) : preset?.view;
        const rawN = st.N ?? st.n;
        const nextN =
          typeof rawN === 'number' && Number.isFinite(rawN) ? cleanN(rawN, base.N) : preset?.N;
        if (nextView !== undefined) setView(nextView);
        if (nextN !== undefined) setNMasses(cleanN(nextN, base.N));
      }),
    [props.id],
  );

  // Compute exact discrete allowed modes using chainDispersion with fixed L = 1 m and c = 4 m/s.
  const data = useMemo(() => {
    const a = LENGTH / (nMasses + 1);
    const stiffness = (WAVE_SPEED / a) ** 2 * UNIT_MASS;
    const omegaCut = (2 * WAVE_SPEED) / a;

    const uModes = new Float64Array(nMasses);
    const wNormModes = new Float64Array(nMasses);
    for (let idx = 0; idx < nMasses; idx++) {
      const pIdx = idx + 1;
      const k = (pIdx * Math.PI) / LENGTH;
      uModes[idx] = pIdx / (nMasses + 1);
      wNormModes[idx] = chainDispersion(k, a, UNIT_MASS, stiffness) / omegaCut;
    }

    const topRatio = Math.sin((nMasses * Math.PI) / (2 * (nMasses + 1)));
    const lowErrPct = 100 * continuumRelError(1, nMasses + 1);

    return {
      uModes,
      wNormModes,
      topRatio,
      lowErrPct,
    };
  }, [nMasses]);

  useEffect(() => {
    setLive(
      view === 'dispersion'
        ? L.describeDisp(nMasses, data.topRatio, data.lowErrPct)
        : L.describeConv(nMasses, data.topRatio, data.lowErrPct),
    );
    const t = props.tasks;
    if (t?.includes('dispersion-linear') && view === 'dispersion' && nMasses >= 15) {
      markTask(`${props.id}:dispersion-linear`);
    }
    if (t?.includes('band-edge-cutoff') && view === 'dispersion' && nMasses <= 8) {
      markTask(`${props.id}:band-edge-cutoff`);
    }
    if (t?.includes('continuum-convergence') && view === 'convergence' && nMasses >= 40) {
      markTask(`${props.id}:continuum-convergence`);
    }
  }, [view, nMasses, data.topRatio, data.lowErrPct, props.lang]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const compact = narrow || vw.w < 440;
    const plotBox = insetBox(
      { x: 0, y: 0, w: vw.w, h: vw.h },
      { l: compact ? 52 : 58, r: 18, t: 44, b: 44 },
    );

    if (view === 'dispersion') {
      const plot = makePlot(
        plotBox,
        {
          min: 0,
          max: 1.0,
          ticks: [0, 0.25, 0.5, 0.75, 1.0],
          format: (v) => (v === 0 ? '0' : v === 1 ? '1' : v.toFixed(2).replace(/0$/, '')),
          label: L.xAxisDisp,
        },
        {
          min: 0,
          max: 1.15,
          ticks: [0, 0.25, 0.5, 0.75, 1.0],
          format: (v) => (v === 0 ? '0' : v === 1 ? '1.0' : v.toFixed(2).replace(/0$/, '')),
          label: L.yAxisDisp,
        },
      );
      drawAxes(ctx, plot, p, { dir });

      // Lightly shaded forbidden band above omega / omega_cut = 1.0
      const yCut = plot.py(1.0);
      ctx.save();
      ctx.fillStyle = withAlpha(p.heat, 0.085);
      ctx.fillRect(plotBox.x, plotBox.y, plotBox.w, Math.max(0, yCut - plotBox.y));

      // Horizontal dashed orange cutoff ceiling at 1.0
      ctx.strokeStyle = p.heat;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(plotBox.x, yCut);
      ctx.lineTo(plotBox.x + plotBox.w, yCut);
      ctx.stroke();
      ctx.setLineDash([]);

      // Band-edge label inside the upper strip
      ctx.font = `600 ${compact ? 10 : 10.5}px ${p.fontUi}`;
      ctx.fillStyle = p.heat;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.bandEdgeBadge, plotBox.x + 8, yCut - 4);
      ctx.restore();

      // Dashed grey linear continuum tangent (pi/2) u
      drawCurve(ctx, plot, (u) => (Math.PI * 0.5) * u, {
        color: withAlpha(p.ink2, 0.72),
        width: 1.7,
        dash: [6, 4],
        samples: 80,
      });

      // Universal blue dispersion curve sin((pi/2) u)
      drawCurve(ctx, plot, (u) => Math.sin(Math.PI * 0.5 * u), {
        color: p.cold,
        width: 2.5,
        samples: 180,
      });

      // The N discrete allowed modes at u_p = p / (N + 1) as solid dots
      const dotR = clamp(5.6 - nMasses * 0.055, 2.5, 5.0);
      ctx.save();
      for (let i = 0; i < nMasses; i++) {
        const sx = plot.px(data.uModes[i]);
        const sy = plot.py(data.wNormModes[i]);
        const isTop = i === nMasses - 1;

        ctx.fillStyle = isTop ? p.heat : p.cold;
        ctx.beginPath();
        ctx.arc(sx, sy, isTop ? Math.max(dotR + 0.9, 4.2) : dotR, 0, Math.PI * 2);
        ctx.fill();
        if (nMasses <= 32 || isTop) {
          ctx.strokeStyle = p.paper;
          ctx.lineWidth = isTop ? 1.4 : 1.0;
          ctx.stroke();
        }
      }

      // Compact top-left legend (well clear of top-right SimShell tools)
      const legY = 22;
      let lx = 14;
      ctx.font = `600 ${compact ? 10 : 11}px ${p.fontUi}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      const drawLeg = (text: string, color: string, dashed = false, itemDir: 'ltr' | 'rtl' = 'ltr') => {
        ctx.strokeStyle = color;
        ctx.lineWidth = dashed ? 1.6 : 2.3;
        ctx.setLineDash(dashed ? [4, 3] : []);
        ctx.beginPath();
        ctx.moveTo(lx, legY);
        ctx.lineTo(lx + 13, legY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.direction = itemDir;
        ctx.fillText(text, lx + 17, legY);
        lx += 17 + ctx.measureText(text).width + (compact ? 9 : 13);
      };
      drawLeg(L.legSine, p.cold, false, 'ltr');
      drawLeg(compact ? L.legTangentShort : L.legTangent, p.ink2, true, dir);
      drawLeg(compact ? L.legCutoffShort : L.legCutoff, p.heat, true, dir);
      ctx.restore();
    } else {
      // --- Convergence view: log-log relative error vs N + 1 in [4, 160] ---
      const plot = makePlot(
        plotBox,
        {
          min: 4,
          max: 160,
          scale: 'log',
          ticks: [5, 10, 20, 50, 100],
          format: (v) => String(v),
          label: L.xAxisConv,
        },
        {
          min: 1e-5,
          max: 0.6,
          scale: 'log',
          ticks: [1e-5, 1e-4, 1e-3, 1e-2, 1e-1],
          label: compact ? L.yAxisConvShort : L.yAxisConv,
        },
      );
      drawAxes(ctx, plot, p, { dir });

      const series: { pMode: number; color: string; label: string }[] = [
        { pMode: 1, color: p.cold, label: 'p = 1' },
        { pMode: 2, color: p.heat, label: 'p = 2' },
        { pMode: 3, color: p.work, label: 'p = 3' },
      ];

      // Dashed slope -2 asymptotic lines (p pi)^2 / (24 (N+1)^2) + solid exact curves
      for (const s of series) {
        drawCurve(ctx, plot, (np1) => asymptoticError(s.pMode, np1), {
          color: withAlpha(s.color, 0.52),
          width: 1.5,
          dash: [5, 4],
          samples: 120,
        });
        drawCurve(ctx, plot, (np1) => continuumRelError(s.pMode, np1), {
          color: s.color,
          width: 2.4,
          samples: 140,
        });
      }

      // Vertical marker at current N + 1 with live dots on p = 1, 2, 3
      const curNp1 = nMasses + 1;
      const mx = plot.px(curNp1);

      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.58);
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(mx, plotBox.y);
      ctx.lineTo(mx, plotBox.y + plotBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const s of series) {
        const err = continuumRelError(s.pMode, curNp1);
        const sy = plot.py(err);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(mx, sy, 4.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }

      // Label current N above or beside the vertical line
      const alignRight = curNp1 > 35;
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink;
      ctx.direction = 'ltr';
      ctx.textAlign = alignRight ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`N = ${nMasses}`, alignRight ? mx - 6 : mx + 6, plotBox.y + 6);

      // Slope -2 reference triangle in the open lower-left region
      const triX1 = plot.px(5.2);
      const triX2 = plot.px(13);
      const triY1 = plot.py(3.2e-4);
      const triY2 = plot.py(3.2e-4 * (5.2 / 13) ** 2);
      if (triY2 < plotBox.y + plotBox.h - 6) {
        ctx.strokeStyle = withAlpha(p.ink2, 0.55);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(triX1, triY1);
        ctx.lineTo(triX2, triY2);
        ctx.lineTo(triX1, triY2);
        ctx.closePath();
        ctx.stroke();

        ctx.font = `600 10px ${p.fontUi}`;
        ctx.fillStyle = p.ink2;
        ctx.direction = dir;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(L.slopeBadge, triX1, triY2 + 4);
      }

      // Compact top-left legend
      const legY = 22;
      let lx = 14;
      ctx.font = `600 ${compact ? 10 : 11}px ${p.fontUi}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      const drawLeg = (text: string, color: string, dashed = false) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = dashed ? 1.5 : 2.3;
        ctx.setLineDash(dashed ? [4, 3] : []);
        ctx.beginPath();
        ctx.moveTo(lx, legY);
        ctx.lineTo(lx + 12, legY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.direction = 'ltr';
        ctx.fillText(text, lx + 16, legY);
        lx += 16 + ctx.measureText(text).width + (compact ? 8 : 12);
      };
      for (const s of series) drawLeg(s.label, s.color);
      drawLeg(compact ? L.legAsympShort : L.legAsymp, p.ink2, true);
      ctx.restore();
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [view, nMasses, data, narrow, props.lang]);

  const summary =
    view === 'dispersion'
      ? L.describeDisp(nMasses, data.topRatio, data.lowErrPct)
      : L.describeConv(nMasses, data.topRatio, data.lowErrPct);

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
        setNMasses(base.N);
      }}
      readout={
        <div class="gas-readout">
          <span>
            {L.readN}:{' '}
            <bdi class="ltr">
              <b class="q">{nMasses}</b>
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
            {L.readTopRatio}:{' '}
            <bdi class="ltr">
              <b class="q">{formatSubCutoff(data.topRatio)}</b>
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
            {L.readLowErr}:{' '}
            <bdi class="ltr">
              <b class="q">{data.lowErrPct.toFixed(3)}</b>%
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            <Toggle
              label={L.viewDispersion}
              on={view === 'dispersion'}
              onChange={() => setView('dispersion')}
              swatch="var(--cold)"
            />
            <Toggle
              label={L.viewConvergence}
              on={view === 'convergence'}
              onChange={() => setView('convergence')}
              swatch="var(--work)"
            />
          </div>
          <Slider
            label={L.nLabel}
            min={3}
            max={60}
            step={1}
            value={nMasses}
            format={(v) => String(Math.round(v))}
            onChange={(v) => setNMasses(cleanN(v, base.N))}
          />
        </>
      }
    />
  );
}
