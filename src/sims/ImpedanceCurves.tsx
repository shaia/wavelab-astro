/**
 * Displacement amplitude coefficients (r, t) and power fractions (R, T, R + T = 1) plotted
 * across impedance ratio zeta = Z2 / Z1 on a shared logarithmic axis (lesson 11.1, figure fig-11-1b).
 *
 * Static computed figure (does not animate):
 *   - Top pane: r = (1 - zeta)/(1 + zeta) in orange and t = 2/(1 + zeta) in blue, with the zeta < 1
 *     region lightly shaded to emphasize that t > 1 is a taller pulse in a lighter string, not gained energy.
 *   - Bottom pane: R = r^2 in orange, T = zeta * t^2 in blue, and dashed green R + T = 1.
 *     On a log axis both R(zeta) and T(zeta) are mirror-symmetric around zeta = 1; a ghost marker at
 *     1/zeta highlights direction symmetry whenever zeta != 1.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { junctionCoefficients, powerCoefficients } from '~/physics/waves';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type ImpedanceCurvesTaskId =
  | 'energy-bookkeeping'
  | 'matched-junction'
  | 'direction-symmetry';

export interface ImpedanceCurvesProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  zRatio?: number;
  tasks?: ImpedanceCurvesTaskId[];
}

const DEFAULT_FIG_ID = 'fig-11-1b';
const X_MIN = 0.05;
const X_MAX = 20;
const X_TICKS = [0.1, 0.2, 0.5, 1, 2, 5, 10];
const Z_PRESETS = [0.1, 0.5, 1.0, 2.0, 10.0] as const;

const STEP_PRESETS: Record<string, { zRatio: number }> = {
  'energy-bookkeeping': { zRatio: 0.1 },
  'matched-junction': { zRatio: 1.0 },
  'direction-symmetry': { zRatio: 2.0 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanZRatio = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, 0.1, 10.0) : d;

function formatPreset(z: number): string {
  return z >= 10 ? z.toFixed(1) : z.toFixed(2);
}

function drawGlowingDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  paper: string,
) {
  ctx.save();
  const halo = ctx.createRadialGradient(x, y, 2, x, y, 12);
  halo.addColorStop(0, withAlpha(color, 0.42));
  halo.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.strokeStyle = paper;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(x, y, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

const TEXT = {
  en: {
    task: {
      'energy-bookkeeping':
        'Inspect Z₂/Z₁ = 0.10: transmission reaches t = 1.818 (nearly twice as tall), yet transmitted power is only T = 0.331 and R + T = 1.000.',
      'matched-junction':
        'Set Z₂/Z₁ = 1.00 (matched junction): reflection vanishes (r = 0, R = 0) and 100% of the power crosses (T = 1.000).',
      'direction-symmetry':
        'Compare Z₂/Z₁ = 2.00 with its reciprocal 0.50: r flips sign, yet the power curves R and T are mirror-symmetric across Z₂/Z₁ = 1.',
    } satisfies Record<ImpedanceCurvesTaskId, string>,
    label:
      'Live figure: amplitude coefficients r and t above power fractions R, T, and R + T = 1 plotted on a logarithmic impedance ratio Z₂/Z₁ axis.',
    benchTitle: 'Impedance reflection and power curves',
    ratioSlider: 'impedance ratio Z₂ / Z₁',
    zReadout: 'ratio Z₂/Z₁',
    tReadout: 'transmission t',
    TReadout: 'transmitted power T',
    sumReadout: 'R + T',
    xAxisRatio: 'impedance ratio Z₂ / Z₁ (log scale)',
    yAxisAmp: 'r, t',
    yAxisPow: 'R, T',
    topTitle: 'Displacement coefficients r and t vs. Z₂ / Z₁',
    botTitle: 'Power fractions R, T, and R + T = 1 (symmetric in log Z₂ / Z₁)',
    tGtOneNote: 't > 1: taller pulse, not gained energy',
    tGtOneShort: 't > 1 (no gained energy)',
    symTag: (inv: number) => `1/ζ = ${inv >= 10 ? inv.toFixed(1) : inv.toFixed(2)}`,
    describe: (z: number, r: number, t: number, R: number, T: number) =>
      `Impedance ratio Z₂/Z₁ = ${z.toFixed(2)}: reflection r = ${r.toFixed(3)}, transmission t = ${t.toFixed(3)}, reflected power R = ${R.toFixed(3)}, transmitted power T = ${T.toFixed(3)}, R + T = ${(R + T).toFixed(3)}.`,
  },
  he: {
    task: {
      'energy-bookkeeping': `בדקו ב־${iso('Z₂/Z₁ = 0.10')}: מקדם ההעברה מגיע ל־${iso('t = 1.818')} (כמעט כפול בגובה), אך ההספק המועבר הוא רק ${iso('T = 0.331')} ו־${iso('R + T = 1.000')}.`,
      'matched-junction': `קבעו ${iso('Z₂/Z₁ = 1.00')} (תיאום עכבות): ההחזרה מתאפסת (${iso('r = 0, R = 0')}) וכל ההספק מועבר (${iso('T = 1.000')}).`,
      'direction-symmetry': `השוו בין ${iso('Z₂/Z₁ = 2.00')} לבין ההופכי ${iso('0.50')}: ${iso('r')} הופך סימן, אך עקומות ההספק ${iso('R')} ו־${iso('T')} בעלות סימטריית ראי סביב ${iso('Z₂/Z₁ = 1')}.`,
    } satisfies Record<ImpedanceCurvesTaskId, string>,
    label: `איור חי: מקדמי ההחזרה וההעברה ${iso('r, t')} מעל שברי ההספק המוחזר והמועבר ${iso('R, T')} והסכום ${iso('R + T = 1')} על ציר יחס עכבות לוגריתמי ${iso('Z₂/Z₁')}.`,
    benchTitle: 'עקומות מקדמי עכבה והספק',
    ratioSlider: `יחס עכבות ${iso('Z₂ / Z₁')}`,
    zReadout: `יחס ${iso('Z₂/Z₁')}`,
    tReadout: `מקדם העברה ${iso('t')}`,
    TReadout: `הספק מועבר ${iso('T')}`,
    sumReadout: iso('R + T'),
    xAxisRatio: `יחס עכבות ${iso('Z₂ / Z₁')} (ציר לוגריתמי)`,
    yAxisAmp: iso('r, t'),
    yAxisPow: iso('R, T'),
    topTitle: `מקדמי ההחזרה וההעברה ${iso('r, t')} כתלות ב־${iso('Z₂ / Z₁')}`,
    botTitle: `שברי ההספק המוחזר והמועבר ${iso('R, T')} ושימור ${iso('R + T = 1')} (סימטריה ב־${iso('log(Z₂/Z₁)')})`,
    tGtOneNote: `${iso('t > 1')}: פולס גבוה יותר — ללא תוספת אנרגיה`,
    tGtOneShort: `${iso('t > 1')} — ללא תוספת אנרגיה`,
    symTag: (inv: number) => iso(`1/ζ = ${inv >= 10 ? inv.toFixed(1) : inv.toFixed(2)}`),
    describe: (z: number, r: number, t: number, R: number, T: number) =>
      `יחס עכבות ${iso(`Z₂/Z₁ = ${z.toFixed(2)}`)}: מקדם החזרה ${iso(`r = ${r.toFixed(3)}`)}, מקדם העברה ${iso(`t = ${t.toFixed(3)}`)}, הספק מוחזר ${iso(`R = ${R.toFixed(3)}`)}, הספק מועבר ${iso(`T = ${T.toFixed(3)}`)}, ${iso(`R + T = ${(R + T).toFixed(3)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function ImpedanceCurves(props: ImpedanceCurvesProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const baseZ = cleanZRatio(props.zRatio, 0.1);
  const [zRatio, setZRatio] = useState<number>(baseZ);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is ImpedanceCurvesTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const rawZ = st.zRatio ?? st.ratio;
        const nextZ = typeof rawZ === 'number' ? cleanZRatio(rawZ, baseZ) : preset?.zRatio;
        if (nextZ !== undefined) setZRatio(nextZ);
      }),
    [figId],
  );

  const coeffs = useMemo(() => {
    const { r, t } = junctionCoefficients(1, zRatio);
    const { R, T } = powerCoefficients(1, zRatio);
    return { r, t, R, T, sum: R + T };
  }, [zRatio]);

  useEffect(() => {
    setLive(L.describe(zRatio, coeffs.r, coeffs.t, coeffs.R, coeffs.T));
    const t = props.tasks;
    if (t?.includes('energy-bookkeeping') && zRatio <= 0.15) {
      markTask(`${figId}:energy-bookkeeping`);
    }
    if (t?.includes('matched-junction') && Math.abs(zRatio - 1.0) <= 0.04) {
      markTask(`${figId}:matched-junction`);
    }
    if (t?.includes('direction-symmetry') && (Math.abs(zRatio - 2.0) <= 0.1 || Math.abs(zRatio - 0.5) <= 0.05)) {
      markTask(`${figId}:direction-symmetry`);
    }
  }, [zRatio, coeffs.r, coeffs.t, coeffs.R, coeffs.T]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const splitY = vw.h * 0.5;
    const leftPad = narrow ? 48 : 54;
    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 16, t: 26, b: 22 });
    const botBox = insetBox({ x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 }, { l: leftPad, r: 16, t: 22, b: 42 });

    const fmtX = (v: number) => (v < 1 ? v.toFixed(1) : v.toFixed(0));

    // --- Top plot: Displacement amplitudes r(zeta) and t(zeta) ---
    const topPlot = makePlot(
      topBox,
      { min: X_MIN, max: X_MAX, scale: 'log', ticks: X_TICKS, format: fmtX },
      {
        min: -1.15,
        max: 2.18,
        ticks: [-1, 0, 1, 2],
        format: (v) => (v < 0 ? `−${Math.abs(v).toFixed(0)}` : v.toFixed(0)),
        label: L.yAxisAmp,
      },
    );
    drawAxes(ctx, topPlot, p, { dir });

    // Top-left title clear of SimShell buttons
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle, 14, 10, Math.max(80, vw.w - 104));

    const xOneTop = topPlot.px(1);

    // Lightly shade zeta < 1 region where t > 1
    ctx.fillStyle = withAlpha(p.cold, 0.075);
    ctx.fillRect(topBox.x, topBox.y, xOneTop - topBox.x, topBox.h);

    // Reference lines: y = 0, y = 1 (dashed), zeta = 1 (vertical)
    ctx.strokeStyle = withAlpha(p.ink2, 0.42);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topBox.x, topPlot.py(0));
    ctx.lineTo(topBox.x + topBox.w, topPlot.py(0));
    ctx.stroke();

    ctx.strokeStyle = withAlpha(p.ink2, 0.3);
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(topBox.x, topPlot.py(1));
    ctx.lineTo(topBox.x + topBox.w, topPlot.py(1));
    ctx.moveTo(xOneTop, topBox.y);
    ctx.lineTo(xOneTop, topBox.y + topBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Callout inside zeta < 1 shaded region
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.cold;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      narrow ? L.tGtOneShort : L.tGtOneNote,
      topBox.x + 6,
      topPlot.py(-0.98),
      Math.max(40, xOneTop - topBox.x - 10),
    );

    // Curves r(zeta) in orange and t(zeta) in blue
    drawCurve(ctx, topPlot, (z) => junctionCoefficients(1, z).r, { color: p.heat, width: 2.3, samples: 220 });
    drawCurve(ctx, topPlot, (z) => junctionCoefficients(1, z).t, { color: p.cold, width: 2.3, samples: 220 });

    // Current zRatio vertical dashed cursor + glowing dots
    const curXTop = topPlot.px(zRatio);
    ctx.strokeStyle = withAlpha(p.ink, 0.65);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(curXTop, topBox.y);
    ctx.lineTo(curXTop, topBox.y + topBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    drawGlowingDot(ctx, curXTop, topPlot.py(coeffs.r), p.heat, p.paper);
    drawGlowingDot(ctx, curXTop, topPlot.py(coeffs.t), p.cold, p.paper);

    // Compact legend top-right of top plot
    ctx.font = `700 10.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText('— t = 2 / (1 + ζ)', topBox.x + topBox.w - 6, topBox.y + 5);
    ctx.fillStyle = p.heat;
    ctx.fillText('— r = (1 − ζ) / (1 + ζ)', topBox.x + topBox.w - 6, topBox.y + 19);
    ctx.restore();

    // --- Bottom plot: Power fractions R(zeta), T(zeta), and R + T = 1 ---
    const botPlot = makePlot(
      botBox,
      { min: X_MIN, max: X_MAX, scale: 'log', ticks: X_TICKS, format: fmtX, label: L.xAxisRatio },
      {
        min: -0.06,
        max: 1.24,
        ticks: narrow ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1],
        format: (v) => (v === 0 || v === 1 ? v.toFixed(0) : v === 0.5 ? '0.5' : v.toFixed(2)),
        label: L.yAxisPow,
      },
    );
    drawAxes(ctx, botPlot, p, { dir });

    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 18, Math.max(80, vw.w - 28));

    const xOneBot = botPlot.px(1);

    // Symmetry axis at zeta = 1
    ctx.strokeStyle = withAlpha(p.ink2, 0.32);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(xOneBot, botBox.y);
    ctx.lineTo(xOneBot, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Dashed horizontal green line at R + T = 1
    const yOneBot = botPlot.py(1);
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(botBox.x, yOneBot);
    ctx.lineTo(botBox.x + botBox.w, yOneBot);
    ctx.stroke();
    ctx.setLineDash([]);

    // Power curves R(zeta) in orange and T(zeta) in blue
    drawCurve(ctx, botPlot, (z) => powerCoefficients(1, z).R, { color: p.heat, width: 2.3, samples: 220 });
    drawCurve(ctx, botPlot, (z) => powerCoefficients(1, z).T, { color: p.cold, width: 2.3, samples: 220 });

    const curXBot = botPlot.px(zRatio);
    const yR = botPlot.py(coeffs.R);
    const yT = botPlot.py(coeffs.T);

    // Subtle vertical ghost line at 1 / zRatio when zRatio != 1 to showcase direction symmetry
    const invZ = 1 / zRatio;
    if (Math.abs(zRatio - 1) > 0.02 && invZ >= X_MIN && invZ <= X_MAX) {
      const ghostX = botPlot.px(invZ);

      // Subtle horizontal mirror ties connecting zeta <-> 1/zeta
      ctx.strokeStyle = withAlpha(p.heat, 0.3);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(curXBot, yR);
      ctx.lineTo(ghostX, yR);
      ctx.stroke();

      ctx.strokeStyle = withAlpha(p.cold, 0.3);
      ctx.beginPath();
      ctx.moveTo(curXBot, yT);
      ctx.lineTo(ghostX, yT);
      ctx.stroke();

      // Ghost vertical line at 1/zeta
      ctx.strokeStyle = withAlpha(p.ink2, 0.45);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(ghostX, botBox.y);
      ctx.lineTo(ghostX, botBox.y + botBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Open mirror rings at (1/zeta, R) and (1/zeta, T)
      for (const [yy, col] of [
        [yR, p.heat],
        [yT, p.cold],
      ] as const) {
        ctx.fillStyle = p.paper;
        ctx.strokeStyle = withAlpha(col, 0.85);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(ghostX, yy, 4.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Small reciprocal tag just below R + T = 1 beside ghost line
      ctx.font = `600 9.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = 'ltr';
      ctx.textAlign = invZ > 1 ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.symTag(invZ), invZ > 1 ? ghostX - 4 : ghostX + 4, yOneBot + 4);
    }

    // Active vertical dashed cursor + glowing dots on R and T
    ctx.strokeStyle = withAlpha(p.ink, 0.65);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(curXBot, botBox.y);
    ctx.lineTo(curXBot, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    drawGlowingDot(ctx, curXBot, yR, p.heat, p.paper);
    drawGlowingDot(ctx, curXBot, yT, p.cold, p.paper);

    // Compact horizontal legend in clear whitespace above R + T = 1
    ctx.font = `700 10px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const legY = botBox.y + 3;
    const itemSum = '--- R + T = 1';
    const itemT = '— T = ζt²';
    const itemR = '— R = r²';
    let rx = botBox.x + botBox.w - 6;
    ctx.fillStyle = p.work;
    ctx.fillText(itemSum, rx, legY);
    rx -= ctx.measureText(itemSum).width + 10;
    ctx.fillStyle = p.cold;
    ctx.fillText(itemT, rx, legY);
    rx -= ctx.measureText(itemT).width + 10;
    ctx.fillStyle = p.heat;
    ctx.fillText(itemR, rx, legY);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [zRatio, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.benchTitle}: ${L.label} ${L.describe(zRatio, coeffs.r, coeffs.t, coeffs.R, coeffs.T)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.8 : 1.36}
      live={live}
      tasks={tasks}
      onReset={() => setZRatio(baseZ)}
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
                background: 'var(--ink)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.zReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{zRatio.toFixed(2)}</b>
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
            {L.tReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{coeffs.t.toFixed(3)}</b>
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
            {L.TReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{coeffs.T.toFixed(3)}</b>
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
            {L.sumReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{coeffs.sum.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {Z_PRESETS.map((presetZ) => (
              <Toggle
                key={presetZ}
                label={<bdi dir="ltr">{formatPreset(presetZ)}</bdi>}
                on={Math.abs(zRatio - presetZ) < 0.005}
                onChange={() => setZRatio(presetZ)}
                swatch={
                  Math.abs(presetZ - 1) < 1e-6
                    ? 'var(--work)'
                    : presetZ < 1
                      ? 'var(--cold)'
                      : 'var(--heat)'
                }
              />
            ))}
          </div>
          <Slider
            label={L.ratioSlider}
            min={-1}
            max={1}
            step={0.01}
            value={Math.log10(zRatio)}
            format={() => zRatio.toFixed(2)}
            onChange={(logV) => setZRatio(cleanZRatio(10 ** logV, baseZ))}
          />
        </>
      }
    />
  );
}
