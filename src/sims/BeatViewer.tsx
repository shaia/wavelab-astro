/**
 * Beats from two nearby frequencies (lesson 0.1, figure fig-0-1b).
 *
 * Left third: rotating frame of omega1 where z1 (length 1) stays fixed horizontally and z2 (length a2)
 * rotates clockwise at 2 pi df t, so the resultant arrow z1 + z2 pulses in length.
 * Right two-thirds: waveform cos(2 pi f1 t) + a2 cos(2 pi (f1 + df) t) over 0..3 s with dashed red
 * envelope and a moving time marker synced to the rotating phasor.
 * Steps may set { f1, df, a2 }.
 */

import { useEffect, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { beatEnvelope, beatSignal, cExpI } from '~/physics/phasors';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type BeatViewerTaskId = 'slow-beat' | 'fast-beat' | 'unison';

export interface BeatViewerProps {
  id: string;
  lang: Lang;
  f1?: number;
  df?: number;
  a2?: number;
  tasks?: BeatViewerTaskId[];
}

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanF1 = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 4, 16) : d;
const cleanDf = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 4) / 4, 0, 3) : d;
const cleanA2 = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 4) / 4, 0, 1.5) : d;

const WINDOW_S = 3;

const TEXT = {
  en: {
    task: {
      'slow-beat': 'Lower the frequency difference Δf to 0.5 Hz or less (but above 0) to observe slow beats.',
      'fast-beat': 'Raise Δf to 2 Hz or more and watch the beat envelope tighten.',
      unison: 'Tune Δf to 0 Hz (unison): the two phasors lock together and the beats vanish.',
    } satisfies Record<BeatViewerTaskId, string>,
    label: 'Live figure: rotating frame of frequency f1 showing z1 fixed and z2 turning at Δf, beside the beat waveform and its envelope over three seconds.',
    f1: 'frequency f₁',
    df: 'frequency difference Δf',
    a2: 'second amplitude A₂',
    carrier: 'carrier frequency',
    beatFreq: 'beat frequency',
    maxAmp: 'max amplitude',
    beatPeriod: 'beat period',
    xAxis: 'time t (s)',
    yAxis: 'x(t)',
    frameTitle: 'ω₁ frame',
    hz: 'Hz',
    sec: 's',
    describe: (fCarrier: number, fBeat: number, maxAmp: number, periodStr: string) =>
      `Carrier ${fCarrier.toFixed(2)} Hz, beat frequency ${fBeat.toFixed(2)} Hz, max amplitude ${maxAmp.toFixed(2)}, beat period ${periodStr}.`,
  },
  he: {
    task: {
      'slow-beat': `הקטינו את הפרש התדירויות ${iso('Δf')} ל-${iso('0.5 Hz')} או פחות (אך גדול מאפס) כדי לצפות בפעימות איטיות.`,
      'fast-beat': `הגדילו את ${iso('Δf')} ל-${iso('2 Hz')} או יותר וראו כיצד מעטפת הפעימות מצטופפת.`,
      unison: `כוונו ${iso('Δf = 0 Hz')}: שני הפאזורים ננעלים יחד והפעימות נעלמות.`,
    } satisfies Record<BeatViewerTaskId, string>,
    label: 'איור חי: מערכת מסתובבת בתדירות f1 שבה z1 קבוע ו-z2 מסתובב בקצב Δf, לצד גל הפעימות והמעטפת שלו לאורך שלוש שניות.',
    f1: `תדירות ${iso('f₁')}`,
    df: `הפרש תדירויות ${iso('Δf')}`,
    a2: `משרעת שנייה ${iso('A₂')}`,
    carrier: 'תדירות נושאת',
    beatFreq: 'תדירות פעימות',
    maxAmp: 'משרעת מרבית',
    beatPeriod: 'מחזור פעימות',
    xAxis: `זמן ${iso('t (s)')}`,
    yAxis: iso('x(t)'),
    frameTitle: `מערכת ${iso('ω₁')}`,
    hz: 'Hz',
    sec: 's',
    describe: (fCarrier: number, fBeat: number, maxAmp: number, periodStr: string) =>
      `תדירות נושאת ${iso(`${fCarrier.toFixed(2)} Hz`)}, תדירות פעימות ${iso(`${fBeat.toFixed(2)} Hz`)}, משרעת מרבית ${iso(maxAmp.toFixed(2))}, מחזור פעימות ${iso(periodStr)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function BeatViewer(props: BeatViewerProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    f1: cleanF1(props.f1, 8),
    df: cleanDf(props.df, 1),
    a2: cleanA2(props.a2, 1),
  };

  const [f1, setF1] = useState(base.f1);
  const [df, setDf] = useState(base.df);
  const [a2, setA2] = useState(base.a2);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.f1 === 'number') setF1(cleanF1(st.f1, base.f1));
        if (typeof st.df === 'number') setDf(cleanDf(st.df, base.df));
        if (typeof st.a2 === 'number') setA2(cleanA2(st.a2, base.a2));
      }),
    [props.id],
  );

  const fBeat = a2 > 0 ? Math.abs(df) : 0;
  const fCarrier = a2 === 0 ? f1 : a2 < 1 ? f1 : a2 > 1 ? f1 + df : (f1 + (f1 + df)) / 2;
  const maxAmp = 1 + a2;
  const periodStr = fBeat > 0 ? `${(1 / fBeat).toFixed(2)} ${L.sec}` : '∞';

  useEffect(() => {
    setLive(L.describe(fCarrier, fBeat, maxAmp, periodStr));
    const t = props.tasks;
    if (t?.includes('slow-beat') && df > 0 && df <= 0.5) markTask(`${props.id}:slow-beat`);
    if (t?.includes('fast-beat') && df >= 2) markTask(`${props.id}:fast-beat`);
    if (t?.includes('unison') && df === 0) markTask(`${props.id}:unison`);
  }, [f1, df, a2, fCarrier, fBeat, maxAmp, periodStr]);

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    const tNow = t % WINDOW_S;
    const w1 = 2 * Math.PI * f1;
    const w2 = 2 * Math.PI * (f1 + df);
    const stacked = narrow || vw.w < 480;

    // Layout: left third rotating phasor frame, right two-thirds beat waveform (stacked on narrow screens)
    let cx: number;
    let cy: number;
    let radiusPx: number;
    let plotBox: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const leftW = vw.w * 0.34;
      const topPad = 24;
      const botPad = 18;
      radiusPx = Math.min((vw.h - topPad - botPad) / 2 - 4, (leftW - 24) / 2);
      cx = leftW / 2;
      cy = topPad + (vw.h - topPad - botPad) / 2;
      plotBox = insetBox({ x: leftW, y: 0, w: vw.w - leftW, h: vw.h }, { l: 48, r: 16, t: 14, b: 44 });
    } else {
      const topH = vw.h * 0.44;
      radiusPx = Math.min((topH - 30) / 2, (vw.w - 48) / 2);
      cx = vw.w / 2;
      cy = 22 + (topH - 22) / 2;
      plotBox = insetBox({ x: 0, y: topH + 4, w: vw.w, h: vw.h - topH - 4 }, { l: 46, r: 14, t: 10, b: 42 });
    }

    const rMax = Math.max(2.5, 1 + a2);
    const scale = radiusPx / rMax;

    // --- Left panel: rotating frame of omega1 ---
    // z1 = (1, 0) fixed horizontally; z2 = a2 * e^{-i 2 pi df tNow} rotates clockwise
    const rot = cExpI(-2 * Math.PI * df * tNow);
    const z2Re = a2 * rot.re;
    const z2Im = a2 * rot.im;
    const sumRe = 1 + z2Re;
    const sumIm = z2Im;
    const sumLen = Math.hypot(sumRe, sumIm);

    const toPlane = (re: number, im: number): [number, number] => [cx + re * scale, cy - im * scale];
    const [oX, oY] = toPlane(0, 0);
    const [p1X, p1Y] = toPlane(1, 0);
    const [pSumX, pSumY] = toPlane(sumRe, sumIm);

    ctx.save();
    // Outer max circle and locus circle of z2 tip around z1
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(oX, oY, (1 + a2) * scale, 0, Math.PI * 2);
    ctx.stroke();

    if (a2 > 0.02) {
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = withAlpha(p.velocity, 0.55);
      ctx.beginPath();
      ctx.arc(p1X, p1Y, a2 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Subtle crosshair
    ctx.strokeStyle = withAlpha(p.ink2, 0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - radiusPx, cy);
    ctx.lineTo(cx + radiusPx, cy);
    ctx.moveTo(cx, cy - radiusPx);
    ctx.lineTo(cx, cy + radiusPx);
    ctx.stroke();

    // Frame label
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.frameTitle, cx, 6);

    // Phasors z1 (fixed right), z2 (rotating from z1 tip), resultant z1+z2
    arrow(ctx, oX, oY, p1X, p1Y, { color: p.cold, width: 2.2, head: 8 });
    if (a2 > 0.02) {
      arrow(ctx, p1X, p1Y, pSumX, pSumY, { color: p.velocity, width: 2.2, head: 8 });
    }
    if (sumLen > 0.05) {
      arrow(ctx, oX, oY, pSumX, pSumY, { color: p.hot, width: 2.8, head: 9 });
    } else {
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(oX, oY, 4.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Labels z1, z2
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText('z₁', (oX + p1X) / 2, oY + 5);
    if (a2 * scale > 18) {
      ctx.fillStyle = p.velocity;
      ctx.textBaseline = 'middle';
      ctx.fillText('z₂', p1X + (pSumX - p1X) * 0.55, p1Y + (pSumY - p1Y) * 0.55 - 10);
    }
    ctx.restore();

    // --- Right panel: waveform over 0..3 s ---
    const yLim = Math.max(2.5, Math.ceil((1 + a2) * 2) / 2);
    const yTicks = [-2, -1, 0, 1, 2];
    const plot = makePlot(
      plotBox,
      { min: 0, max: WINDOW_S, ticks: [0, 0.5, 1, 1.5, 2, 2.5, 3], label: L.xAxis },
      { min: -yLim, max: yLim, ticks: yTicks, label: L.yAxis },
    );
    drawAxes(ctx, plot, p, { dir });

    // Zero line
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotBox.x, plot.py(0));
    ctx.lineTo(plotBox.x + plotBox.w, plot.py(0));
    ctx.stroke();
    ctx.restore();

    // Beat waveform (high sample count so up to 19 Hz over 3 s is crisp)
    drawCurve(ctx, plot, (tau) => beatSignal(1, a2, w1, w2, tau), {
      color: p.cold,
      width: 1.8,
      samples: 900,
    });

    // Dashed red envelope: ±2 cos(pi df t) via beatEnvelope when a2 === 1, otherwise ±|z1 + z2(t)| (equals ±(1+a2) at unison)
    const equalAmps = Math.abs(a2 - 1) < 1e-6;
    const envPos = (tau: number) =>
      equalAmps
        ? beatEnvelope(1, w1, w2, tau)
        : Math.hypot(1 + a2 * Math.cos(2 * Math.PI * df * tau), -a2 * Math.sin(2 * Math.PI * df * tau));

    drawCurve(ctx, plot, envPos, {
      color: p.hot,
      width: 1.8,
      dash: [6, 4],
      samples: 240,
    });
    drawCurve(ctx, plot, (tau) => -envPos(tau), {
      color: p.hot,
      width: 1.8,
      dash: [6, 4],
      samples: 240,
    });

    // Moving time marker synced to tNow
    const mx = plot.px(tNow);
    const sigVal = beatSignal(1, a2, w1, w2, tNow);
    const envVal = Math.abs(envPos(tNow));
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink, 0.55);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(mx, plotBox.y);
    ctx.lineTo(mx, plotBox.y + plotBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Dots on envelope and signal at current t
    ctx.fillStyle = p.hot;
    ctx.beginPath();
    ctx.arc(mx, plot.py(envVal), 3.8, 0, Math.PI * 2);
    ctx.arc(mx, plot.py(-envVal), 3.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = p.cold;
    ctx.beginPath();
    ctx.arc(mx, plot.py(sigVal), 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: true });
  useEffect(invalidate, [f1, df, a2, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(fCarrier, fBeat, maxAmp, periodStr)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.9 : 2.05}
      live={live}
      tasks={tasks}
      onReset={() => {
        setF1(base.f1);
        setDf(base.df);
        setA2(base.a2);
      }}
      readout={
        <div class="gas-readout">
          <span>
            {L.carrier}:{' '}
            <bdi class="ltr">
              <b class="q">{fCarrier.toFixed(2)}</b> {L.hz}
            </bdi>
          </span>
          <span>
            {L.beatFreq}:{' '}
            <bdi class="ltr">
              <b class="q">{fBeat.toFixed(2)}</b> {L.hz}
            </bdi>
          </span>
          <span>
            {L.maxAmp}:{' '}
            <bdi class="ltr">
              <b class="q">{maxAmp.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {L.beatPeriod}: <bdi class="ltr">{periodStr}</bdi>
          </span>
        </div>
      }
      controls={
        <>
          <Slider
            label={L.f1}
            min={4}
            max={16}
            step={1}
            value={f1}
            format={(v) => `${Math.round(v)} ${L.hz}`}
            onChange={(v) => setF1(cleanF1(v, base.f1))}
          />
          <Slider
            label={L.df}
            min={0}
            max={3}
            step={0.25}
            value={df}
            format={(v) => `${v.toFixed(2)} ${L.hz}`}
            onChange={(v) => setDf(cleanDf(v, base.df))}
          />
          <Slider
            label={L.a2}
            min={0}
            max={1.5}
            step={0.25}
            value={a2}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setA2(cleanA2(v, base.a2))}
          />
        </>
      }
    />
  );
}
