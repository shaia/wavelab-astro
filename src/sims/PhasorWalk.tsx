/**
 * Sum of N unit phasors: random walk, coherent alignment, and regular phasor polygon (lesson 0.1, figure fig-0-1c).
 *
 * Static computed figure (does not animate): redraws whenever mode, n, stepDeg, seed, size, or theme changes.
 * Left panel: tip-to-tail phasor chain in the complex plane with bold red resultant and (in random mode)
 * a dashed circle of radius sqrt(N).
 * Right panel:
 *   - random / coherent: log-log scaling of RMS amplitude vs N (N = 10, 30, 100, 300, 1000; 32 seeds)
 *     with dashed sqrt(N) and N reference lines, highlighting the current (N, |sum|).
 *   - polygon: |sin(N delta/2) / sin(delta/2)| vs delta from 0° to 360°, highlighting current stepDeg.
 * Steps may set { mode, n, stepDeg }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { cAbs, measureRandomWalk, phasorWalkSteps, polygonAmplitude } from '~/physics/phasors';
import { uniform } from '~/physics/rng';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type PhasorWalkMode = 'random' | 'coherent' | 'polygon';
export type PhasorWalkTaskId = 'random-walk' | 'coherent' | 'polygon-zero';

export interface PhasorWalkProps {
  id: string;
  lang: Lang;
  mode?: PhasorWalkMode;
  n?: number;
  stepDeg?: number;
  seed?: number;
  tasks?: PhasorWalkTaskId[];
}

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanN = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 3, 200) : d;
const cleanStepDeg = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / 5) * 5, 0, 360) : d;
const cleanMode = (v: unknown, d: PhasorWalkMode): PhasorWalkMode =>
  v === 'random' || v === 'coherent' || v === 'polygon' ? v : d;

const SCALING_NS = [10, 30, 100, 300, 1000] as const;

const TEXT = {
  en: {
    task: {
      'random-walk': 'In random mode, increase N to 100 or more and compare the resultant to √N.',
      coherent: 'Switch to coherent mode so all phasors align and scale linearly as N.',
      'polygon-zero': 'In polygon mode, tune the phase step δ so the phasor polygon closes on itself (zero resultant).',
    } satisfies Record<PhasorWalkTaskId, string>,
    label: 'Live figure: tip-to-tail sum of N unit phasors in the complex plane beside the scaling or polygon amplitude plot.',
    mode: 'mode',
    modeName: { random: 'random', coherent: 'coherent', polygon: 'polygon' } satisfies Record<PhasorWalkMode, string>,
    newSeed: 'New random phases',
    nLabel: 'number of phasors N',
    stepLabel: 'phase step δ',
    sumAmp: 'resultant |Σz|',
    intensity: 'intensity |Σz|²',
    expected: 'expected',
    chainTitle: 'phasor chain',
    xLog: 'number of phasors N (log)',
    yLog: 'amplitude (log)',
    xPoly: 'phase step δ',
    yPoly: 'resultant amplitude',
    describe: (mode: PhasorWalkMode, n: number, amp: number, intensity: number, exp: number) =>
      `Mode ${mode}, N = ${n}: resultant ${amp.toFixed(2)}, intensity ${intensity.toFixed(1)}, expected ${exp.toFixed(2)}.`,
  },
  he: {
    task: {
      'random-walk': `במצב הליכה אקראית, הגדילו את ${iso('N')} ל-${iso('100')} או יותר והשוו את המשרעת השקולה ל-${iso('√N')}.`,
      coherent: `עברו למצב קוהרנטי כך שכל הפאזורים יתיישרו ויגדלו ליניארית כמו ${iso('N')}.`,
      'polygon-zero': `במצב מצולע, כוונו את צעד המופע ${iso('δ')} כך שמצולע הפאזורים ייסגר על עצמו (משרעת שקולה אפס).`,
    } satisfies Record<PhasorWalkTaskId, string>,
    label: 'איור חי: סכום ראש-לזנב של N פאזורי יחידה במישור המרוכב לצד גרף קנה המידה או משרעת המצולע.',
    mode: 'מצב',
    modeName: { random: 'הליכה אקראית', coherent: 'קוהרנטי', polygon: 'מצולע' } satisfies Record<PhasorWalkMode, string>,
    newSeed: 'מופעים אקראיים חדשים',
    nLabel: `מספר פאזורים ${iso('N')}`,
    stepLabel: `צעד מופע ${iso('δ')}`,
    sumAmp: `משרעת שקולה ${iso('|Σz|')}`,
    intensity: `עוצמה ${iso('|Σz|²')}`,
    expected: 'ערך צפוי',
    chainTitle: 'שרשרת הפאזורים',
    xLog: `מספר פאזורים ${iso('N')} (לוגריתמי)`,
    yLog: 'משרעת (לוגריתמי)',
    xPoly: `צעד מופע ${iso('δ')}`,
    yPoly: 'משרעת שקולה',
    describe: (mode: PhasorWalkMode, n: number, amp: number, intensity: number, exp: number) =>
      `מצב ${mode === 'random' ? 'הליכה אקראית' : mode === 'coherent' ? 'קוהרנטי' : 'מצולע'}, ${iso(`N = ${n}`)}: משרעת שקולה ${iso(amp.toFixed(2))}, עוצמה ${iso(intensity.toFixed(1))}, ערך צפוי ${iso(exp.toFixed(2))}.`,
  },
} satisfies Record<Lang, unknown>;

export default function PhasorWalk(props: PhasorWalkProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    mode: cleanMode(props.mode, 'random'),
    n: cleanN(props.n, 25),
    stepDeg: cleanStepDeg(props.stepDeg, 60),
    seed: typeof props.seed === 'number' && Number.isFinite(props.seed) ? Math.round(props.seed) : 1,
  };

  const [mode, setMode] = useState<PhasorWalkMode>(base.mode);
  const [n, setN] = useState(base.n);
  const [stepDeg, setStepDeg] = useState(base.stepDeg);
  const [seed, setSeed] = useState(base.seed);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (st.mode === 'random' || st.mode === 'coherent' || st.mode === 'polygon') setMode(st.mode);
        if (typeof st.n === 'number') setN(cleanN(st.n, base.n));
        if (typeof st.stepDeg === 'number') setStepDeg(cleanStepDeg(st.stepDeg, base.stepDeg));
      }),
    [props.id],
  );

  // Precompute log-log RMS benchmarks (32 seeded runs per N) once
  const scalingPts = useMemo(
    () => SCALING_NS.map((k) => ({ n: k, rms: measureRandomWalk(k, 32, 1).rms })),
    [],
  );

  const stepRad = (stepDeg * Math.PI) / 180;

  const walk = useMemo(() => {
    let phases: number[];
    if (mode === 'random') {
      const rng = uniform(seed * 1009 + n * 17);
      phases = Array.from({ length: n }, () => rng() * 2 * Math.PI);
    } else if (mode === 'coherent') {
      phases = Array.from({ length: n }, () => 0);
    } else {
      phases = Array.from({ length: n }, (_, k) => k * stepRad);
    }
    const pts = phasorWalkSteps(phases);
    const tip = pts[pts.length - 1];
    return { pts, tip, amp: cAbs(tip) };
  }, [mode, n, stepRad, seed]);

  const sumAmp = walk.amp;
  const intensity = sumAmp * sumAmp;
  const expected =
    mode === 'random' ? Math.sqrt(n) : mode === 'coherent' ? n : polygonAmplitude(n, stepRad);

  useEffect(() => {
    setLive(L.describe(mode, n, sumAmp, intensity, expected));
    const t = props.tasks;
    if (t?.includes('random-walk') && mode === 'random' && n >= 100) markTask(`${props.id}:random-walk`);
    if (t?.includes('coherent') && mode === 'coherent') markTask(`${props.id}:coherent`);
    if (t?.includes('polygon-zero') && mode === 'polygon' && polygonAmplitude(n, stepRad) < 0.05) {
      markTask(`${props.id}:polygon-zero`);
    }
  }, [mode, n, stepRad, sumAmp, intensity, expected]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const stacked = narrow || vw.w < 480;

    let leftBox: { x: number; y: number; w: number; h: number };
    let rightBox: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const splitX = vw.w * 0.46;
      leftBox = { x: 10, y: 22, w: splitX - 18, h: vw.h - 32 };
      rightBox = insetBox({ x: splitX, y: 0, w: vw.w - splitX, h: vw.h }, { l: 54, r: 16, t: 16, b: 44 });
    } else {
      const topH = vw.h * 0.47;
      leftBox = { x: 12, y: 22, w: vw.w - 24, h: topH - 28 };
      rightBox = insetBox({ x: 0, y: topH + 4, w: vw.w, h: vw.h - topH - 4 }, { l: 52, r: 16, t: 12, b: 44 });
    }

    // --- Left panel: tip-to-tail phasor chain ---
    const { pts, tip } = walk;
    let minRe = 0;
    let maxRe = 0;
    let minIm = 0;
    let maxIm = 0;
    for (const pt of pts) {
      if (pt.re < minRe) minRe = pt.re;
      if (pt.re > maxRe) maxRe = pt.re;
      if (pt.im < minIm) minIm = pt.im;
      if (pt.im > maxIm) maxIm = pt.im;
    }
    if (mode === 'random') {
      const rExp = Math.sqrt(n);
      minRe = Math.min(minRe, -rExp);
      maxRe = Math.max(maxRe, rExp);
      minIm = Math.min(minIm, -rExp);
      maxIm = Math.max(maxIm, rExp);
    }

    const spanRe = Math.max(maxRe - minRe, 2);
    const spanIm = Math.max(maxIm - minIm, mode === 'coherent' ? spanRe * 0.25 : 2);
    const midRe = (minRe + maxRe) / 2;
    const midIm = (minIm + maxIm) / 2;
    const scale = Math.min((leftBox.w * 0.84) / spanRe, (leftBox.h * 0.84) / spanIm);
    const boxCx = leftBox.x + leftBox.w / 2;
    const boxCy = leftBox.y + leftBox.h / 2;
    const toPlane = (re: number, im: number): [number, number] => [
      boxCx + (re - midRe) * scale,
      boxCy - (im - midIm) * scale,
    ];

    const [oX, oY] = toPlane(0, 0);
    const [tipX, tipY] = toPlane(tip.re, tip.im);

    ctx.save();
    // Panel title
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.chainTitle, boxCx, 6);

    // Clip chain area slightly cleanly
    ctx.beginPath();
    ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
    ctx.clip();

    // Subtle axes through origin
    ctx.strokeStyle = withAlpha(p.ink2, 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftBox.x, oY);
    ctx.lineTo(leftBox.x + leftBox.w, oY);
    ctx.moveTo(oX, leftBox.y);
    ctx.lineTo(oX, leftBox.y + leftBox.h);
    ctx.stroke();

    // Dashed sqrt(N) circle in random mode
    if (mode === 'random') {
      const rPx = Math.sqrt(n) * scale;
      ctx.strokeStyle = withAlpha(p.ink2, 0.65);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(oX, oY, rPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText('√N', oX + rPx * 0.72 + 3, oY - rPx * 0.72 - 2);
    }

    // Tip-to-tail chain: individual arrows for small N, crisp polyline for large N
    if (n <= 24) {
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, y1] = toPlane(pts[i].re, pts[i].im);
        const [x2, y2] = toPlane(pts[i + 1].re, pts[i + 1].im);
        arrow(ctx, x1, y1, x2, y2, {
          color: i % 2 === 0 ? p.cold : p.velocity,
          width: 1.8,
          head: 7,
          alpha: 0.9,
        });
      }
    } else {
      ctx.strokeStyle = withAlpha(p.cold, 0.85);
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach((pt, i) => {
        const [sx, sy] = toPlane(pt.re, pt.im);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
    }

    // Origin dot
    ctx.fillStyle = p.ink;
    ctx.beginPath();
    ctx.arc(oX, oY, 3, 0, Math.PI * 2);
    ctx.fill();

    // Bold red resultant arrow from origin to final tip
    if (sumAmp > 0.04) {
      arrow(ctx, oX, oY, tipX, tipY, { color: p.hot, width: 2.8, head: 10 });
    } else {
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(oX, oY, 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // --- Right panel ---
    if (mode === 'random' || mode === 'coherent') {
      const plot = makePlot(
        rightBox,
        {
          min: 3,
          max: 1200,
          scale: 'log',
          ticks: [10, 100, 1000],
          format: (v) => String(v),
          label: L.xLog,
        },
        {
          min: 0.7,
          max: 1200,
          scale: 'log',
          ticks: [1, 10, 100, 1000],
          format: (v) => String(v),
          label: L.yLog,
        },
      );
      drawAxes(ctx, plot, p, { dir });

      // Reference lines: y = N (coherent) and y = sqrt(N) (incoherent)
      drawCurve(ctx, plot, (x) => x, {
        color: p.velocity,
        width: 1.5,
        dash: [6, 4],
        samples: 80,
      });
      drawCurve(ctx, plot, (x) => Math.sqrt(x), {
        color: p.cold,
        width: 1.5,
        dash: [4, 4],
        samples: 80,
      });

      // Labels on reference lines
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = p.velocity;
      ctx.fillText('N', plot.px(750), plot.py(750) - 4);
      ctx.fillStyle = p.cold;
      ctx.fillText('√N', plot.px(900), plot.py(Math.sqrt(900)) - 5);
      ctx.restore();

      // Measured RMS points (32 seeds)
      ctx.save();
      ctx.strokeStyle = withAlpha(p.cold, 0.5);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      scalingPts.forEach((pt, i) => {
        const sx = plot.px(pt.n);
        const sy = plot.py(pt.rms);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();

      for (const pt of scalingPts) {
        ctx.fillStyle = p.paper;
        ctx.strokeStyle = p.cold;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(plot.px(pt.n), plot.py(pt.rms), 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // Highlight current (N, |sum|)
      drawMarker(ctx, plot, n, clamp(sumAmp, 0.75, 1150), p.hot, { guides: true, radius: 5.5 });
    } else {
      // Polygon mode: |sin(N delta / 2) / sin(delta / 2)| vs delta in [0°, 360°]
      const plot = makePlot(
        rightBox,
        {
          min: 0,
          max: 360,
          ticks: [0, 90, 180, 270, 360],
          format: (v) => `${v}°`,
          label: L.xPoly,
        },
        {
          min: 0,
          max: n,
          label: L.yPoly,
        },
      );
      drawAxes(ctx, plot, p, { dir });

      drawCurve(ctx, plot, (deg) => polygonAmplitude(n, (deg * Math.PI) / 180), {
        color: p.cold,
        width: 2,
        samples: Math.max(360, Math.min(900, n * 12)),
      });

      drawMarker(ctx, plot, stepDeg, polygonAmplitude(n, stepRad), p.hot, { guides: true, radius: 5.5 });
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [mode, n, stepDeg, seed, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(mode, n, sumAmp, intensity, expected)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.88 : 1.95}
      live={live}
      tasks={tasks}
      onReset={() => {
        setMode(base.mode);
        setN(base.n);
        setStepDeg(base.stepDeg);
        setSeed(base.seed);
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
              <b class="q">{sumAmp.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {L.intensity}:{' '}
            <bdi class="ltr">
              <b class="q">{intensity.toFixed(1)}</b>
            </bdi>
          </span>
          <span>
            {L.expected}:{' '}
            <bdi class="ltr">
              <b class="q">{expected.toFixed(2)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.mode}>
            {(['random', 'coherent', 'polygon'] as PhasorWalkMode[]).map((m) => (
              <Toggle key={m} label={L.modeName[m]} on={mode === m} onChange={() => setMode(m)} />
            ))}
            <button
              type="button"
              class="toggle"
              onClick={() => {
                if (mode !== 'random') setMode('random');
                setSeed((s) => s + 1);
              }}
            >
              {L.newSeed}
            </button>
          </div>
          <Slider
            label={L.nLabel}
            min={3}
            max={200}
            step={1}
            value={n}
            format={(v) => String(Math.round(v))}
            onChange={(v) => setN(cleanN(v, base.n))}
          />
          {mode === 'polygon' && (
            <Slider
              label={L.stepLabel}
              min={0}
              max={360}
              step={5}
              value={stepDeg}
              format={(v) => `${Math.round(v)}°`}
              onChange={(v) => setStepDeg(cleanStepDeg(v, base.stepDeg))}
            />
          )}
        </>
      }
    />
  );
}
