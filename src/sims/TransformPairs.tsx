/**
 * Continuous Fourier transform pairs and time-bandwidth uncertainty (lesson 4.1, figure fig-4-1a).
 *
 * Static computed figure (does not animate): redraws whenever shape, width, size, or theme changes.
 * Grid: N = 512, dt = 0.04 s (t in [-10.24, 10.20] s, dw = 2pi / (N dt) ~ 0.307 rad/s).
 * Left panel: time-domain signal f(t) (--cold) over t in [-6, 6] with shaded ±deltaT bar around centroid.
 * Right panel: two-sided magnitude spectrum |F(omega)| (--hot analytic curve overlaid on FFT points)
 * over omega in [-15, 15] showing both -omega and +omega, with shaded ±deltaOmega bar.
 * Steps may set { shape, width }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  cAbs,
  expDecay,
  gaussianPulse,
  gaussianSpectrum,
  lorentzianSpectrum,
  rectPulse,
  rmsWidths,
  sincSpectrum,
  spectrum,
} from '~/physics/fourier';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type TransformPairShape = 'rect' | 'gaussian' | 'exp';
export type TransformPairsTaskId = 'narrow-wide' | 'gaussian-bound' | 'exp-lorentz';

export interface TransformPairsProps {
  id: string;
  lang: Lang;
  shape?: TransformPairShape;
  width?: number;
  tasks?: TransformPairsTaskId[];
}

const N = 512;
const DT = 0.04;
const T_LIM = 6;
const OMEGA_LIM = 15;
const SHAPES: readonly TransformPairShape[] = ['gaussian', 'rect', 'exp'];

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanShape = (v: unknown, d: TransformPairShape): TransformPairShape =>
  v === 'rect' || v === 'gaussian' || v === 'exp' ? v : d;
const cleanWidth = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 0.2, 2.4) : d;

const TEXT = {
  en: {
    task: {
      'narrow-wide': 'Shrink the pulse width to 0.3 or less and watch the frequency spectrum spread wide across ±ω.',
      'gaussian-bound': 'Select the Gaussian pulse and verify that its time-bandwidth product Δt·Δω saturates the 0.500 lower bound.',
      'exp-lorentz': 'Switch to the one-sided exponential decay to see its Lorentzian-shaped spectrum (|F(ω)|² is a Lorentzian of half-width 1/τ).',
    } satisfies Record<TransformPairsTaskId, string>,
    label:
      'Live figure: time-domain pulse f(t) with its ±Δt RMS width bar beside its two-sided Fourier magnitude spectrum |F(ω)| over negative and positive frequencies with analytic curve overlaid on FFT points.',
    shapeName: {
      gaussian: 'Gaussian',
      rect: 'Rectangular',
      exp: 'Exponential',
    } satisfies Record<TransformPairShape, string>,
    widthLabel: {
      gaussian: 'Gaussian width σ',
      rect: 'pulse width a',
      exp: 'decay time τ',
    } satisfies Record<TransformPairShape, string>,
    deltaTReadout: 'duration Δt',
    deltaOmegaReadout: 'bandwidth Δω',
    productReadout: 'product Δt · Δω',
    xAxisTime: 'time t (s)',
    yAxisTime: 'f(t)',
    xAxisFreq: 'angular frequency ω (rad/s)',
    yAxisFreq: '|F(ω)|',
    timeTitle: 'time domain f(t)',
    freqTitle: 'two-sided spectrum |F(ω)|',
    analyticLegend: 'analytic',
    fftLegend: 'FFT',
    describe: (shape: TransformPairShape, width: number, dtRms: number, dwRms: number, prod: number) =>
      `${shape} pulse (width ${width.toFixed(1)}): RMS duration Δt = ${dtRms.toFixed(3)}, RMS bandwidth Δω = ${dwRms.toFixed(3)}, product Δt·Δω = ${prod.toFixed(3)}.`,
  },
  he: {
    task: {
      'narrow-wide': `הקטינו את רוחב הפולס ל-${iso('0.3')} או פחות וצפו בספקטרום התדרים מתרחב משמעותית על פני ${iso('±ω')}.`,
      'gaussian-bound': `בחרו בפולס הגאוסיאני ובדקו שמכפלת הזמן–רוחב הפס ${iso('Δt·Δω')} משיגה את הגבול התחתון ${iso('0.500')}.`,
      'exp-lorentz': `עברו לדעיכה מעריכית חד-צדדית כדי לצפות בספקטרום בעל הצורה הלורנציאנית (${iso('|F(ω)|²')} הוא לורנציאן בחצי-רוחב ${iso('1/τ')}).`,
    } satisfies Record<TransformPairsTaskId, string>,
    label: `איור חי: פולס בתחום הזמן ${iso('f(t)')} עם פס רוחב ${iso('±Δt')} לצד ספקטרום התמרת פורייה הדו-צדדי ${iso('|F(ω)|')} על תדרים שליליים וחיוביים, עם העקומה האנליטית על גבי נקודות ${iso('FFT')}.`,
    shapeName: {
      gaussian: 'גאוסיאן',
      rect: 'מלבן',
      exp: 'מעריכי',
    } satisfies Record<TransformPairShape, string>,
    widthLabel: {
      gaussian: `רוחב גאוסיאן ${iso('σ')}`,
      rect: `רוחב מלבן ${iso('a')}`,
      exp: `זמן דעיכה ${iso('τ')}`,
    } satisfies Record<TransformPairShape, string>,
    deltaTReadout: `משך ${iso('Δt')}`,
    deltaOmegaReadout: `רוחב פס ${iso('Δω')}`,
    productReadout: `מכפלה ${iso('Δt · Δω')}`,
    xAxisTime: `זמן ${iso('t (s)')}`,
    yAxisTime: iso('f(t)'),
    xAxisFreq: `תדירות זוויתית ${iso('ω (rad/s)')}`,
    yAxisFreq: iso('|F(ω)|'),
    timeTitle: `תחום הזמן ${iso('f(t)')}`,
    freqTitle: `ספקטרום דו-צדדי ${iso('|F(ω)|')}`,
    analyticLegend: 'אנליטי',
    fftLegend: iso('FFT'),
    describe: (shape: TransformPairShape, width: number, dtRms: number, dwRms: number, prod: number) => {
      const name = shape === 'gaussian' ? 'גאוסיאן' : shape === 'rect' ? 'מלבן' : 'מעריכי';
      return `פולס ${name} (רוחב ${iso(width.toFixed(1))}): משך ${iso(`Δt = ${dtRms.toFixed(3)}`)}, רוחב פס ${iso(`Δω = ${dwRms.toFixed(3)}`)}, מכפלה ${iso(`Δt·Δω = ${prod.toFixed(3)}`)}.`;
    },
  },
} satisfies Record<Lang, unknown>;

function evalAnalyticMag(shape: TransformPairShape, omega: number, width: number): number {
  if (shape === 'gaussian') return Math.abs(gaussianSpectrum(omega, width));
  if (shape === 'rect') return Math.abs(sincSpectrum(omega, width));
  return cAbs(lorentzianSpectrum(omega, width));
}

export default function TransformPairs(props: TransformPairsProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    shape: cleanShape(props.shape, 'gaussian'),
    width: cleanWidth(props.width, 0.8),
  };

  const [shape, setShape] = useState<TransformPairShape>(base.shape);
  const [width, setWidth] = useState(base.width);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.shape === 'string') setShape(cleanShape(st.shape, base.shape));
        if (typeof st.width === 'number') setWidth(cleanWidth(st.width, base.width));
      }),
    [props.id],
  );

  const data = useMemo(() => {
    const samples = new Float64Array(N);
    let wT = 0;
    let cT = 0;
    for (let i = 0; i < N; i++) {
      const t = (i - N / 2) * DT;
      const v =
        shape === 'gaussian'
          ? gaussianPulse(t, width)
          : shape === 'rect'
            ? rectPulse(t, width)
            : expDecay(t, width);
      samples[i] = v;
      const p2 = v * v;
      wT += p2;
      cT += t * p2;
    }
    const centroidT = wT > 0 ? cT / wT : 0;
    const spec = spectrum(samples, DT);
    const { deltaT, deltaOmega } = rmsWidths(samples, DT);
    const product = deltaT * deltaOmega;

    const fftPts: [number, number][] = [];
    let maxMag = evalAnalyticMag(shape, 0, width);
    for (let i = 0; i < N; i++) {
      const w = spec.omega[i];
      if (w >= -OMEGA_LIM && w <= OMEGA_LIM) {
        const m = cAbs({ re: spec.re[i], im: spec.im[i] });
        fftPts.push([w, m]);
        if (m > maxMag) maxMag = m;
      }
    }
    return { centroidT, deltaT, deltaOmega, product, fftPts, maxMag };
  }, [shape, width]);

  useEffect(() => {
    setLive(L.describe(shape, width, data.deltaT, data.deltaOmega, data.product));
    const t = props.tasks;
    if (t?.includes('narrow-wide') && width <= 0.35) markTask(`${props.id}:narrow-wide`);
    if (t?.includes('gaussian-bound') && shape === 'gaussian') markTask(`${props.id}:gaussian-bound`);
    if (t?.includes('exp-lorentz') && shape === 'exp') markTask(`${props.id}:exp-lorentz`);
  }, [shape, width, data]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const stacked = narrow || vw.w < 500;

    let leftBox: { x: number; y: number; w: number; h: number };
    let rightBox: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const splitX = vw.w * 0.5;
      leftBox = insetBox({ x: 0, y: 12, w: splitX, h: vw.h - 12 }, { l: 48, r: 14, t: 18, b: 44 });
      rightBox = insetBox({ x: splitX, y: 12, w: vw.w - splitX, h: vw.h - 12 }, { l: 50, r: 16, t: 18, b: 44 });
    } else {
      const topH = vw.h * 0.49;
      leftBox = insetBox({ x: 0, y: 10, w: vw.w, h: topH - 10 }, { l: 48, r: 16, t: 18, b: 42 });
      rightBox = insetBox({ x: 0, y: topH + 6, w: vw.w, h: vw.h - topH - 6 }, { l: 48, r: 16, t: 18, b: 42 });
    }

    // --- Left panel: time domain f(t) over t in [-6, 6] ---
    const timePlot = makePlot(
      leftBox,
      { min: -T_LIM, max: T_LIM, ticks: [-6, -3, 0, 3, 6], label: L.xAxisTime },
      { min: -0.12, max: 1.28, ticks: [0, 0.5, 1], label: L.yAxisTime },
    );
    drawAxes(ctx, timePlot, p, { dir });

    // Panel title
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${L.timeTitle} — ${L.shapeName[shape]}`, leftBox.x + leftBox.w / 2, leftBox.y - 18);
    ctx.restore();

    // Shaded ±deltaT band around centroidT
    const tLo = clamp(data.centroidT - data.deltaT, -T_LIM, T_LIM);
    const tHi = clamp(data.centroidT + data.deltaT, -T_LIM, T_LIM);
    const xTLo = timePlot.px(tLo);
    const xTHi = timePlot.px(tHi);
    const xTCent = timePlot.px(clamp(data.centroidT, -T_LIM, T_LIM));

    ctx.save();
    ctx.fillStyle = withAlpha(p.cold, 0.13);
    ctx.fillRect(xTLo, leftBox.y, Math.max(0, xTHi - xTLo), leftBox.h);

    // Zero baseline & t = 0 center line
    ctx.strokeStyle = withAlpha(p.ink2, 0.42);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftBox.x, timePlot.py(0));
    ctx.lineTo(leftBox.x + leftBox.w, timePlot.py(0));
    ctx.stroke();

    ctx.strokeStyle = withAlpha(p.ink2, 0.3);
    ctx.beginPath();
    ctx.moveTo(timePlot.px(0), leftBox.y);
    ctx.lineTo(timePlot.px(0), leftBox.y + leftBox.h);
    ctx.stroke();

    // Dashed centroid marker
    ctx.strokeStyle = withAlpha(p.cold, 0.5);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xTCent, leftBox.y);
    ctx.lineTo(xTCent, leftBox.y + leftBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Bracket bar for ±deltaT
    const barYT = timePlot.py(1.13);
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xTLo, barYT - 4);
    ctx.lineTo(xTLo, barYT + 4);
    ctx.moveTo(xTLo, barYT);
    ctx.lineTo(xTHi, barYT);
    ctx.moveTo(xTHi, barYT - 4);
    ctx.lineTo(xTHi, barYT + 4);
    ctx.stroke();

    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.cold;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('±Δt', (xTLo + xTHi) / 2, barYT - 4);
    ctx.restore();

    // Signal curve f(t)
    if (shape === 'gaussian') {
      drawCurve(ctx, timePlot, (t) => gaussianPulse(t, width), {
        color: p.cold,
        width: 2.4,
        samples: 280,
      });
    } else if (shape === 'rect') {
      const halfW = width / 2;
      ctx.save();
      ctx.beginPath();
      ctx.rect(leftBox.x, leftBox.y - 2, leftBox.w, leftBox.h + 4);
      ctx.clip();
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(timePlot.px(-T_LIM), timePlot.py(0));
      ctx.lineTo(timePlot.px(-halfW), timePlot.py(0));
      ctx.lineTo(timePlot.px(-halfW), timePlot.py(1));
      ctx.lineTo(timePlot.px(halfW), timePlot.py(1));
      ctx.lineTo(timePlot.px(halfW), timePlot.py(0));
      ctx.lineTo(timePlot.px(T_LIM), timePlot.py(0));
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.rect(leftBox.x, leftBox.y - 2, leftBox.w, leftBox.h + 4);
      ctx.clip();
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(timePlot.px(-T_LIM), timePlot.py(0));
      ctx.lineTo(timePlot.px(0), timePlot.py(0));
      ctx.lineTo(timePlot.px(0), timePlot.py(1));
      const steps = 200;
      for (let i = 1; i <= steps; i++) {
        const t = (i / steps) * T_LIM;
        ctx.lineTo(timePlot.px(t), timePlot.py(expDecay(t, width)));
      }
      ctx.stroke();
      ctx.restore();
    }

    // --- Right panel: two-sided |F(omega)| over omega in [-15, 15] ---
    const yMax = Math.max(0.6, data.maxMag * 1.22);
    const freqPlot = makePlot(
      rightBox,
      { min: -OMEGA_LIM, max: OMEGA_LIM, ticks: [-15, -10, -5, 0, 5, 10, 15], label: L.xAxisFreq },
      { min: 0, max: yMax, label: L.yAxisFreq },
    );
    drawAxes(ctx, freqPlot, p, { dir });

    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.freqTitle, rightBox.x + rightBox.w / 2, rightBox.y - 18);
    ctx.restore();

    // Shaded ±deltaOmega band around omega = 0
    const wLo = clamp(-data.deltaOmega, -OMEGA_LIM, OMEGA_LIM);
    const wHi = clamp(data.deltaOmega, -OMEGA_LIM, OMEGA_LIM);
    const xWLo = freqPlot.px(wLo);
    const xWHi = freqPlot.px(wHi);
    const xWZero = freqPlot.px(0);

    ctx.save();
    ctx.fillStyle = withAlpha(p.hot, 0.13);
    ctx.fillRect(xWLo, rightBox.y, Math.max(0, xWHi - xWLo), rightBox.h);

    // Central omega = 0 axis dividing -omega and +omega
    ctx.strokeStyle = withAlpha(p.ink2, 0.5);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(xWZero, rightBox.y);
    ctx.lineTo(xWZero, rightBox.y + rightBox.h);
    ctx.stroke();

    // Bracket bar for ±deltaOmega
    const barYW = freqPlot.py(yMax * 0.89);
    ctx.strokeStyle = p.hot;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xWLo, barYW - 4);
    ctx.lineTo(xWLo, barYW + 4);
    ctx.moveTo(xWLo, barYW);
    ctx.lineTo(xWHi, barYW);
    ctx.moveTo(xWHi, barYW - 4);
    ctx.lineTo(xWHi, barYW + 4);
    ctx.stroke();

    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.hot;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('±Δω', (xWLo + xWHi) / 2, barYW - 4);

    // FFT discrete points clipped to plot box
    ctx.save();
    ctx.beginPath();
    ctx.rect(rightBox.x, rightBox.y - 2, rightBox.w, rightBox.h + 4);
    ctx.clip();
    ctx.fillStyle = withAlpha(p.cold, 0.82);
    for (const [w, m] of data.fftPts) {
      ctx.beginPath();
      ctx.arc(freqPlot.px(w), freqPlot.py(m), 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.restore();

    // Analytic magnitude curve overlaid on top of FFT points
    drawCurve(ctx, freqPlot, (w) => evalAnalyticMag(shape, w, width), {
      color: p.hot,
      width: 2.3,
      samples: 360,
    });

    // Subtle legend inside top-right of spectrum panel
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const lx = rightBox.x + rightBox.w - 6;
    const ly = rightBox.y + 6;
    ctx.fillStyle = p.hot;
    ctx.fillText(`— ${L.analyticLegend}`, lx, ly);
    ctx.fillStyle = p.cold;
    ctx.fillText(`• ${L.fftLegend}`, lx, ly + 14);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [shape, width, data, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(shape, width, data.deltaT, data.deltaOmega, data.product)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.86 : 1.95}
      live={live}
      tasks={tasks}
      onReset={() => {
        setShape(base.shape);
        setWidth(base.width);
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
                background: 'var(--cold)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.deltaTReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{data.deltaT.toFixed(3)}</b>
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
                background: 'var(--hot)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.deltaOmegaReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{data.deltaOmega.toFixed(3)}</b>
            </bdi>
          </span>
          <span>
            {L.productReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{data.product.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {SHAPES.map((s) => (
              <Toggle
                key={s}
                label={L.shapeName[s]}
                on={shape === s}
                onChange={() => setShape(s)}
              />
            ))}
          </div>
          <Slider
            label={L.widthLabel[shape]}
            min={0.2}
            max={2.4}
            step={0.1}
            value={width}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setWidth(cleanWidth(v, base.width))}
          />
        </>
      }
    />
  );
}
