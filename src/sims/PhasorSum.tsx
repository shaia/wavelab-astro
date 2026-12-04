/**
 * Two rotating phasors and their real-time superposition (lesson 0.1, figure fig-0-1a).
 *
 * Course phase convention: x(t) = A cos(omega t + phi) = Re[A e^{-i phi} e^{-i omega t}],
 * so each phasor z = A e^{-i phi} rotates clockwise as e^{-i omega t}.
 * Left panel: complex plane (Re vertical, -Im rightward so clockwise rotation projects directly
 * via a horizontal dashed guide line onto the waveform's vertical axis).
 * Right panel: waveforms x1(t), x2(t), and x_sum(t) over 2 cycles.
 * Steps may set { a1, a2, deltaDeg }.
 */

import { useEffect, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { cAbs, evaluate, interferenceAmplitude, phasor, superpose } from '~/physics/phasors';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type PhasorSumTaskId = 'cancel' | 'equal' | 'quadrature';

export interface PhasorSumProps {
  id: string;
  lang: Lang;
  a1?: number;
  a2?: number;
  deltaDeg?: number;
  tasks?: PhasorSumTaskId[];
}

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanAmp = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 0.5, 4) : d;
const cleanDeg = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / 5) * 5, 0, 360) : d;

const FREQ_HZ = 0.35;
const OMEGA = 2 * Math.PI * FREQ_HZ;
const PERIOD = 1 / FREQ_HZ;

const TEXT = {
  en: {
    task: {
      cancel: 'Set equal amplitudes and phase difference δ = 180° to cancel the resultant completely.',
      equal: 'Keep A₁ = A₂ and tune δ until the resultant amplitude equals A₁ (try δ = 120° or 240°).',
      quadrature: 'Set the phase difference to quadrature (δ = 90° or 270°) so the phasors meet at a right angle.',
    } satisfies Record<PhasorSumTaskId, string>,
    label: 'Live figure: two clockwise-rotating phasors placed tip-to-tail in the complex plane and their real-time waveform sum over two cycles.',
    a1: 'amplitude A₁',
    a2: 'amplitude A₂',
    delta: 'phase difference δ',
    sumAmp: 'resultant amplitude A',
    intensityRatio: 'intensity ratio I / I₁',
    phaseReadout: 'phase difference δ',
    xAxis: 'time (cycles)',
    yAxis: 'x(t)',
    planeTitle: 'phasor plane',
    describe: (a1: number, a2: number, deg: number, aSum: number, ratio: number) =>
      `A1 = ${a1.toFixed(1)}, A2 = ${a2.toFixed(1)}, phase difference ${deg} degrees: resultant amplitude ${aSum.toFixed(2)}, intensity ratio ${ratio.toFixed(2)}.`,
  },
  he: {
    task: {
      cancel: `כוונו משרעות שוות (${iso('A₁ = A₂')}) והפרש מופע ${iso('δ = 180°')} כדי לאפס את הפאזור השקול.`,
      equal: `שמרו על ${iso('A₁ = A₂')} וכוונו את ${iso('δ')} כך שהמשרעת השקולה תהיה שווה ל-${iso('A₁')} (למשל ${iso('120°')} או ${iso('240°')}).`,
      quadrature: `כוונו הפרש מופע ניצב (${iso('δ = 90°')} או ${iso('270°')}) כך שהפאזורים ייפגשו בזווית ישרה.`,
    } satisfies Record<PhasorSumTaskId, string>,
    label: 'איור חי: שני פאזורים מסתובבים עם כיוון השעון ראש-לזנב במישור המרוכב וגל הסכום שלהם בזמן אמת לאורך שני מחזורים.',
    a1: `משרעת ${iso('A₁')}`,
    a2: `משרעת ${iso('A₂')}`,
    delta: `הפרש מופע ${iso('δ')}`,
    sumAmp: `משרעת שקולה ${iso('A')}`,
    intensityRatio: `יחס עוצמות ${iso('I / I₁')}`,
    phaseReadout: `הפרש מופע ${iso('δ')}`,
    xAxis: 'זמן (מחזורים)',
    yAxis: iso('x(t)'),
    planeTitle: 'מישור הפאזורים',
    describe: (a1: number, a2: number, deg: number, aSum: number, ratio: number) =>
      `${iso(`A₁ = ${a1.toFixed(1)}`)}, ${iso(`A₂ = ${a2.toFixed(1)}`)}, הפרש מופע ${iso(`${deg}°`)}: משרעת שקולה ${iso(aSum.toFixed(2))}, יחס עוצמות ${iso(ratio.toFixed(2))}.`,
  },
} satisfies Record<Lang, unknown>;

export default function PhasorSum(props: PhasorSumProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    a1: cleanAmp(props.a1, 2),
    a2: cleanAmp(props.a2, 2),
    deltaDeg: cleanDeg(props.deltaDeg, 60),
  };

  const [a1, setA1] = useState(base.a1);
  const [a2, setA2] = useState(base.a2);
  const [deltaDeg, setDeltaDeg] = useState(base.deltaDeg);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.a1 === 'number') setA1(cleanAmp(st.a1, base.a1));
        if (typeof st.a2 === 'number') setA2(cleanAmp(st.a2, base.a2));
        if (typeof st.deltaDeg === 'number') setDeltaDeg(cleanDeg(st.deltaDeg, base.deltaDeg));
      }),
    [props.id],
  );

  const deltaRad = (deltaDeg * Math.PI) / 180;
  const z1Static = phasor(a1, deltaRad);
  const z2Static = phasor(a2, 0);
  const zSumStatic = superpose([z1Static, z2Static]);
  const aSum = cAbs(zSumStatic);
  // consistency with two-oscillation interference law
  const aLaw = interferenceAmplitude(a1, a2, deltaRad);
  const displayAmp = Number.isFinite(aSum) ? aSum : aLaw;
  const intensityRatio = (displayAmp * displayAmp) / (a1 * a1);

  useEffect(() => {
    setLive(L.describe(a1, a2, Math.round(deltaDeg), displayAmp, intensityRatio));
    const t = props.tasks;
    if (t?.includes('cancel') && a1 === a2 && Math.abs(deltaDeg - 180) <= 5) {
      markTask(`${props.id}:cancel`);
    }
    if (t?.includes('equal') && a1 === a2 && (Math.abs(deltaDeg - 120) <= 5 || Math.abs(deltaDeg - 240) <= 5)) {
      markTask(`${props.id}:equal`);
    }
    if (t?.includes('quadrature') && (Math.abs(deltaDeg - 90) <= 5 || Math.abs(deltaDeg - 270) <= 5)) {
      markTask(`${props.id}:quadrature`);
    }
  }, [a1, a2, deltaDeg, displayAmp, intensityRatio]);

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    const z1 = evaluate(phasor(a1, deltaRad), OMEGA, t);
    const z2 = evaluate(phasor(a2, 0), OMEGA, t);
    const zSum = superpose([z1, z2]);

    const yLim = Math.max(4, Math.ceil(a1 + a2));
    const stacked = narrow || vw.w < 460;

    // Layout: side-by-side on desktop (left complex plane, right waveform with exact horizontal projection),
    // stacked top/bottom on narrow screens.
    let cx: number;
    let cy: number;
    let radiusPx: number;
    let plotBox: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const splitX = vw.w * 0.44;
      const topPad = 24;
      const botPad = 44;
      const availH = Math.max(80, vw.h - topPad - botPad);
      const availLeftW = Math.max(80, splitX - 28);
      radiusPx = Math.min(availH / 2, availLeftW / 2 - 8);
      cx = 14 + availLeftW / 2;
      cy = topPad + availH / 2;
      plotBox = {
        x: splitX + 36,
        y: cy - radiusPx,
        w: Math.max(80, vw.w - (splitX + 36) - 16),
        h: 2 * radiusPx,
      };
    } else {
      const topH = vw.h * 0.48;
      radiusPx = Math.min((topH - 34) / 2, (vw.w - 48) / 2);
      cx = vw.w / 2;
      cy = 24 + (topH - 24) / 2;
      plotBox = insetBox({ x: 0, y: topH + 4, w: vw.w, h: vw.h - topH - 4 }, { l: 46, r: 14, t: 10, b: 42 });
    }

    const scale = radiusPx / yLim;
    // Map complex z -> screen: +Re is UP (matches waveform y-axis), -Im is RIGHT (so e^{-i wt} rotates clockwise).
    const toPlane = (re: number, im: number): [number, number] => [cx - im * scale, cy - re * scale];

    // --- Complex plane ---
    ctx.save();
    // Subtle outer reference circle (radius a1 + a2) and unit/a1 circle
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, (a1 + a2) * scale, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, a1 * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Axes through origin
    ctx.strokeStyle = withAlpha(p.ink2, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - radiusPx - 6, cy);
    ctx.lineTo(cx + radiusPx + 6, cy);
    ctx.moveTo(cx, cy - radiusPx - 6);
    ctx.lineTo(cx, cy + radiusPx + 6);
    ctx.stroke();

    // Axis labels (kept strictly inside the left panel, clear of title and right plot ticks)
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('Re', cx + 6, cy - radiusPx - 2);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('−Im', cx + radiusPx + 4, cy - 4);

    // Panel title
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.planeTitle, cx, 6);

    // Phasor coordinates
    const [oX, oY] = toPlane(0, 0);
    const [p1X, p1Y] = toPlane(z1.re, z1.im);
    const [pSumX, pSumY] = toPlane(zSum.re, zSum.im);

    // Tip-to-tail phasor arrows
    arrow(ctx, oX, oY, p1X, p1Y, { color: p.cold, width: 2.2, head: 9 });
    arrow(ctx, p1X, p1Y, pSumX, pSumY, { color: p.velocity, width: 2.2, head: 9 });
    if (displayAmp > 0.04) {
      arrow(ctx, oX, oY, pSumX, pSumY, { color: p.hot, width: 2.8, head: 10 });
    } else {
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(oX, oY, 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Small vector labels when arrows are long enough
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelOffset = (x1: number, y1: number, x2: number, y2: number, text: string, color: string, side: number) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 24) return;
      const nx = (-dy / len) * 11 * side;
      const ny = (dx / len) * 11 * side;
      ctx.fillStyle = color;
      ctx.fillText(text, (x1 + x2) / 2 + nx, (y1 + y2) / 2 + ny);
    };
    labelOffset(oX, oY, p1X, p1Y, 'z₁', p.cold, 1);
    labelOffset(p1X, p1Y, pSumX, pSumY, 'z₂', p.velocity, 1);

    // Tip dot on resultant
    ctx.fillStyle = p.hot;
    ctx.beginPath();
    ctx.arc(pSumX, pSumY, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // --- Right waveform plot ---
    const yTicks = [-yLim, -yLim / 2, 0, yLim / 2, yLim];
    const plot = makePlot(
      plotBox,
      { min: 0, max: 2, ticks: [0, 0.5, 1, 1.5, 2], label: L.xAxis },
      { min: -yLim, max: yLim, ticks: yTicks, label: stacked ? L.yAxis : undefined },
    );
    drawAxes(ctx, plot, p, { dir });

    // Zero reference line
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotBox.x, plot.py(0));
    ctx.lineTo(plotBox.x + plotBox.w, plot.py(0));
    ctx.stroke();
    ctx.restore();

    // Component curves x1(t + tau*T) and x2(t + tau*T), plus bold sum
    const z1Base = phasor(a1, deltaRad);
    const z2Base = phasor(a2, 0);
    const zSumBase = superpose([z1Base, z2Base]);

    drawCurve(ctx, plot, (cyc) => evaluate(z1Base, OMEGA, t + cyc * PERIOD).re, {
      color: withAlpha(p.cold, 0.7),
      width: 1.5,
      dash: [5, 4],
      samples: 180,
    });
    drawCurve(ctx, plot, (cyc) => evaluate(z2Base, OMEGA, t + cyc * PERIOD).re, {
      color: withAlpha(p.velocity, 0.7),
      width: 1.5,
      dash: [3, 3],
      samples: 180,
    });
    drawCurve(ctx, plot, (cyc) => evaluate(zSumBase, OMEGA, t + cyc * PERIOD).re, {
      color: p.hot,
      width: 2.6,
      samples: 200,
    });

    // Horizontal dashed projection guide line from resultant tip to waveform start
    const waveY0 = plot.py(zSum.re);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.hot, 0.65);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    if (!stacked) {
      ctx.moveTo(pSumX, pSumY);
      ctx.lineTo(plotBox.x, waveY0);
    } else {
      ctx.moveTo(pSumX, pSumY);
      ctx.lineTo(cx, pSumY);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = p.hot;
    ctx.beginPath();
    ctx.arc(plotBox.x, waveY0, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: true });
  useEffect(invalidate, [a1, a2, deltaDeg, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(a1, a2, Math.round(deltaDeg), displayAmp, intensityRatio)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.86 : 1.95}
      live={live}
      tasks={tasks}
      onReset={() => {
        setA1(base.a1);
        setA2(base.a2);
        setDeltaDeg(base.deltaDeg);
      }}
      readout={
        <div class="gas-readout">
          <span>
            <span
              class="swatch"
              style={{ display: 'inline-block', width: '0.7em', height: '0.7em', borderRadius: '50%', background: 'var(--hot)', marginInlineEnd: '0.35em' }}
              aria-hidden="true"
            />
            {L.sumAmp}:{' '}
            <bdi class="ltr">
              <b class="q">{displayAmp.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {L.intensityRatio}:{' '}
            <bdi class="ltr">
              <b class="q">{intensityRatio.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {L.phaseReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{Math.round(deltaDeg)}</b>°
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <Slider
            label={L.a1}
            min={0.5}
            max={4}
            step={0.5}
            value={a1}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setA1(cleanAmp(v, base.a1))}
          />
          <Slider
            label={L.a2}
            min={0.5}
            max={4}
            step={0.5}
            value={a2}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setA2(cleanAmp(v, base.a2))}
          />
          <Slider
            label={L.delta}
            min={0}
            max={360}
            step={5}
            value={deltaDeg}
            format={(v) => `${Math.round(v)}°`}
            onChange={(v) => setDeltaDeg(cleanDeg(v, base.deltaDeg))}
          />
        </>
      }
    />
  );
}
