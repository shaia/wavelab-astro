/**
 * CFL numerical stability lab for the leapfrog string solver (lesson 8.1, figure fig-8-1b).
 *
 * Fixed physical parameters: L = 1.0 m, cells = 200 (dx = 5 mm), T = 4.0 N, mu = 0.01 kg/m (v = 20.0 m/s),
 * initial Gaussian pluck h = 10 mm, width 0.05 m centered at x = 0.5 m.
 * Static computed figure (does not animate): memoizes the 150-step FDTD run on S so scrubbing step n is instant.
 *   - Top pane (50%): string snapshot y(x) at step n, clipped visually to +-20 mm with warning shift on blow-up.
 *   - Bottom pane (50%): log10 plot (10^-16 to 10^2) of Nyquist sawtooth amplitude / h vs step 0..150,
 *     with dashed threshold at 1.0 and vertical cursor at step n.
 * Steps may set { S, step } or use named step presets.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  cflMaxDt,
  simulateString,
  topGridModeAmplitude,
  vonNeumannGrowth,
  waveSpeed,
} from '~/physics/waves';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type CflStabilityTaskId = 'magic-step' | 'cfl-subunity' | 'cfl-blowup';

export interface CflStabilityProps {
  id: string;
  lang: Lang;
  S?: number;
  step?: number;
  tasks?: CflStabilityTaskId[];
}

const L_STR = 1.0; // m
const CELLS = 200;
const DX = L_STR / CELLS; // 0.005 m
const TENSION = 4.0; // N
const MU = 0.01; // kg/m
const V_WAVE = waveSpeed(TENSION, MU); // 20.0 m/s
const H_PLUCK = 0.01; // m (10 mm)
const W_PLUCK = 0.05; // m
const X_CENTER = 0.5; // m
const N_STEPS = 150;
const MM = 1e3;

const Y_CLIP_MM = 20;
const LOG_MIN = 1e-16;
const LOG_MAX = 1e2;

const S_PRESETS = [0.5, 1.0, 1.01] as const;

const STEP_PRESETS: Record<string, { S: number; step: number }> = {
  'magic-step': { S: 1.0, step: 120 },
  'cfl-subunity': { S: 0.5, step: 120 },
  'cfl-blowup': { S: 1.01, step: 148 },
};

// Prebuild fixed initial Gaussian pluck (zero initial velocity)
const Y0 = new Float64Array(CELLS + 1);
const V0 = new Float64Array(CELLS + 1);
for (let i = 0; i <= CELLS; i++) {
  const x = i * DX;
  const u = (x - X_CENTER) / W_PLUCK;
  Y0[i] = H_PLUCK * Math.exp(-u * u);
}

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanS = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, 0.5, 1.05) : d;

const cleanStep = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 0, N_STEPS) : d;

function formatPeakRatio(r: number): string {
  if (!Number.isFinite(r) || r > 1e99) return '1.0e+99';
  if (r >= 1000) return r.toExponential(1);
  return r.toFixed(2);
}

const TEXT = {
  en: {
    task: {
      'magic-step': 'Set S = 1.00 (magic step) at n = 120: the pulse transports cleanly with |g| = 1.000 and Nyquist noise at the rounding floor.',
      'cfl-subunity': 'Set S = 0.50: the scheme stays stable (|g| = 1.000) and bounded well below the pulse height.',
      'cfl-blowup': 'Push S to 1.01 and scrub to n = 148: von Neumann growth |g| = 1.327 amplifies rounding error until the sawtooth overwhelms the string.',
    } satisfies Record<CflStabilityTaskId, string>,
    label:
      'Live figure: finite-difference string snapshot at time step n above a log-scale plot of Nyquist sawtooth amplitude versus step for Courant number S.',
    sSlider: 'Courant number S = vΔt/Δx',
    nSlider: 'time step n',
    sReadout: 'Courant S',
    gReadout: 'growth |g|',
    peakReadout: 'max|y| / h',
    xAxisPos: 'position x (m)',
    yAxisDisp: 'y (mm)',
    xAxisStep: 'time step n',
    yAxisSaw: 'sawtooth / h',
    topTitle: (S: number, step: number) =>
      S > 1
        ? `string at step n = ${step} (S = ${S.toFixed(2)} — CFL violated)`
        : S === 1
          ? `string at step n = ${step} (S = 1.00 — magic step)`
          : `string at step n = ${step} (S = ${S.toFixed(2)} — stable)`,
    botTitle: 'Nyquist sawtooth mode amplitude / h (log scale)',
    pulseLineTag: 'pulse height (1.0)',
    blowupBanner: 'BLOW-UP — clipped to ±20 mm',
    describe: (S: number, step: number, g: number, ratioText: string) =>
      `Courant number S = ${S.toFixed(2)}, time step n = ${step}: von Neumann growth factor |g| = ${g.toFixed(3)}, peak displacement ratio max|y|/h = ${ratioText}.`,
  },
  he: {
    task: {
      'magic-step': `קבעו ${iso('S = 1.00')} (צעד הקסם) בצעד ${iso('n = 120')}: הפולס מתקדם נקי עם ${iso('|g| = 1.000')} ורעש נייקוויסט ברצפת העיגול.`,
      'cfl-subunity': `קבעו ${iso('S = 0.50')}: תנאי ${iso('CFL')} מתקיים, הסכמה יציבה (${iso('|g| = 1.000')}) וחסומה היטב מתחת לגובה הפולס.`,
      'cfl-blowup': `העלו את מספר קורנט ל־${iso('S = 1.01')} וגללו אל ${iso('n = 148')}: גורם ההגברה ${iso('|g| = 1.327')} מגביר שגיאת עיגול עד שגל שן-המסור משתלט על המיתר.`,
    } satisfies Record<CflStabilityTaskId, string>,
    label: `איור חי: תמונת מצב של מיתר בהפרשים סופיים בצעד זמן ${iso('n')} מעל גרף לוגריתמי של משרעת אופן שן-המסור של נייקוויסט מול מספר הצעד עבור מספר קורנט ${iso('S')}.`,
    sSlider: `מספר קורנט ${iso('S = vΔt/Δx')}`,
    nSlider: `צעד זמן ${iso('n')}`,
    sReadout: `מספר קורנט ${iso('S')}`,
    gReadout: `הגברה ${iso('|g|')}`,
    peakReadout: iso('max|y| / h'),
    xAxisPos: `מיקום ${iso('x (m)')}`,
    yAxisDisp: iso('y (mm)'),
    xAxisStep: `צעד זמן ${iso('n')}`,
    yAxisSaw: `שן-מסור / ${iso('h')}`,
    topTitle: (S: number, step: number) =>
      S > 1
        ? `מיתר בצעד ${iso(`n = ${step}`)} (${iso(`S = ${S.toFixed(2)}`)} — הפרת תנאי ${iso('CFL')})`
        : S === 1
          ? `מיתר בצעד ${iso(`n = ${step}`)} (${iso('S = 1.00')} — צעד הקסם)`
          : `מיתר בצעד ${iso(`n = ${step}`)} (${iso(`S = ${S.toFixed(2)}`)} — יציב)`,
    botTitle: `משרעת אופן שן-המסור של נייקוויסט / ${iso('h')} (סקאלה לוגריתמית)`,
    pulseLineTag: `גובה הפולס (${iso('1.0')})`,
    blowupBanner: `התפוצצות נומרית — נחתך ב־${iso('±20 mm')}`,
    describe: (S: number, step: number, g: number, ratioText: string) =>
      `מספר קורנט ${iso(`S = ${S.toFixed(2)}`)}, צעד זמן ${iso(`n = ${step}`)}: גורם הגברה של פון-נוימן ${iso(`|g| = ${g.toFixed(3)}`)}, יחס שיא ${iso(`max|y|/h = ${ratioText}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function CflStability(props: CflStabilityProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    S: cleanS(props.S, 1.0),
    step: cleanStep(props.step, 120),
  };

  const [S, setS] = useState<number>(base.S);
  const [step, setStep] = useState<number>(base.step);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is CflStabilityTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const rawS = st.S ?? st.courant ?? st.s;
        const rawStep = st.step ?? st.n;
        const nextS = typeof rawS === 'number' ? cleanS(rawS, base.S) : preset?.S;
        const nextStep = typeof rawStep === 'number' ? cleanStep(rawStep, base.step) : preset?.step;
        if (nextS !== undefined) setS(nextS);
        if (nextStep !== undefined) setStep(nextStep);
      }),
    [props.id],
  );

  // Memoize the 150-step FDTD run on S so scrubbing step n is instantaneous
  const sim = useMemo(() => {
    const dt = S * cflMaxDt(DX, V_WAVE);
    const run = simulateString({
      y0: Y0,
      v0: V0,
      dx: DX,
      dt,
      tension: TENSION,
      mu: MU,
      nSteps: N_STEPS,
      boundary: ['fixed', 'fixed'],
      allowUnstable: true,
    });

    const reached = new Float64Array(N_STEPS + 1);
    const peakRatios = new Float64Array(N_STEPS + 1);
    let runningMax = LOG_MIN;

    for (let k = 0; k <= N_STEPS; k++) {
      const snap = run.y[k];
      let maxAbs = 0;
      let nonFinite = false;
      for (let i = 0; i < snap.length; i++) {
        const v = Math.abs(snap[i]);
        if (!Number.isFinite(v)) {
          nonFinite = true;
          break;
        }
        if (v > maxAbs) maxAbs = v;
      }
      peakRatios[k] = nonFinite ? Number.POSITIVE_INFINITY : maxAbs / H_PLUCK;

      const rawMode = nonFinite ? Number.POSITIVE_INFINITY : topGridModeAmplitude(snap) / H_PLUCK;
      const safeMode = Number.isFinite(rawMode) ? Math.max(rawMode, LOG_MIN) : 1e30;
      if (safeMode > runningMax) runningMax = safeMode;
      reached[k] = runningMax;
    }

    const growth = vonNeumannGrowth(S);
    return { run, reached, peakRatios, growth };
  }, [S]);

  const peakRatio = sim.peakRatios[step];
  const peakRatioText = formatPeakRatio(peakRatio);

  useEffect(() => {
    setLive(L.describe(S, step, sim.growth, peakRatioText));
    const t = props.tasks;
    if (t?.includes('magic-step') && Math.abs(S - 1.0) < 0.005) {
      markTask(`${props.id}:magic-step`);
    }
    if (t?.includes('cfl-subunity') && S <= 0.55) {
      markTask(`${props.id}:cfl-subunity`);
    }
    if (t?.includes('cfl-blowup') && S >= 1.01 && step >= 135) {
      markTask(`${props.id}:cfl-blowup`);
    }
  }, [S, step, sim.growth, peakRatioText]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const splitY = vw.h * 0.5;
    const leftPad = narrow ? 54 : 60;
    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 16, t: 26, b: 38 });
    const botBox = insetBox({ x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 }, { l: leftPad, r: 16, t: 22, b: 40 });

    const snap = sim.run.y[step];
    const exploded = !Number.isFinite(peakRatio) || peakRatio * H_PLUCK * MM > Y_CLIP_MM;
    const unstable = S > 1.0 + 1e-9;
    const curveColor = exploded ? p.hot : unstable ? p.heat : p.cold;

    // --- Top pane (50%): string snapshot y(x) at step n ---
    const topPlot = makePlot(
      topBox,
      { min: 0, max: L_STR, ticks: [0, 0.25, 0.5, 0.75, 1.0], format: (v) => (v === 0 || v === 1 ? v.toFixed(0) : v.toFixed(2)), label: L.xAxisPos },
      { min: -Y_CLIP_MM, max: Y_CLIP_MM, ticks: [-20, -10, 0, 10, 20], format: (v) => v.toFixed(0), label: L.yAxisDisp },
    );
    drawAxes(ctx, topPlot, p, { dir });

    // Top-left title (x = 14) with maxWidth so it never collides with top-right SimShell tool buttons
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = exploded ? p.hot : p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(S, step), 14, 12, Math.max(80, vw.w - 104));

    // Zero baseline
    ctx.strokeStyle = withAlpha(p.ink2, 0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topBox.x, topPlot.py(0));
    ctx.lineTo(topBox.x + topBox.w, topPlot.py(0));
    ctx.stroke();

    // Subtle red tint on the top box background when numerical blow-up exceeds +-20 mm
    if (exploded) {
      ctx.fillStyle = withAlpha(p.hot, 0.06);
      ctx.fillRect(topBox.x, topBox.y, topBox.w, topBox.h);
    }

    // Clip and stroke string snapshot, guarding every value against NaN/Infinity
    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x, topBox.y, topBox.w, topBox.h);
    ctx.clip();

    ctx.strokeStyle = curveColor;
    ctx.lineWidth = exploded ? 1.5 : 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= CELLS; i++) {
      const raw = snap[i];
      if (Number.isNaN(raw)) {
        started = false;
        continue;
      }
      const rawMm = Number.isFinite(raw) ? raw * MM : raw > 0 ? Y_CLIP_MM + 4 : -(Y_CLIP_MM + 4);
      const yMm = clamp(rawMm, -(Y_CLIP_MM + 4), Y_CLIP_MM + 4);
      const sx = topPlot.px(sim.run.x[i]);
      const sy = topPlot.py(yMm);
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) {
        started = false;
        continue;
      }
      if (started) ctx.lineTo(sx, sy);
      else ctx.moveTo(sx, sy);
      started = true;
    }
    ctx.stroke();
    ctx.restore();

    // Warning banner inside top-left of top pane when exploded past +-20 mm
    if (exploded) {
      ctx.font = `700 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      const padX = 7;
      const bw = Math.min(topBox.w - 16, ctx.measureText(L.blowupBanner).width + padX * 2);
      const bx = topBox.x + 8;
      const by = topBox.y + 6;
      ctx.fillStyle = withAlpha(p.hot, 0.14);
      ctx.strokeStyle = withAlpha(p.hot, 0.75);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 20, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = p.hot;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(L.blowupBanner, bx + bw / 2, by + 10.5);
    }
    ctx.restore();

    // --- Bottom pane (50%): log10 Nyquist sawtooth amplitude / h vs step 0..150 ---
    const botPlot = makePlot(
      botBox,
      { min: 0, max: N_STEPS, ticks: [0, 30, 60, 90, 120, 150], format: (v) => v.toFixed(0), label: L.xAxisStep },
      { min: LOG_MIN, max: LOG_MAX, scale: 'log', ticks: [1e-16, 1e-12, 1e-8, 1e-4, 1, 1e2] },
    );
    drawAxes(ctx, botPlot, p, { dir });

    // Custom y-axis label slightly further left so 10^-16 tick labels never touch it
    ctx.save();
    ctx.translate(botBox.x - (narrow ? 47 : 50), botBox.y + botBox.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `600 11.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.yAxisSaw, 0, 0);
    ctx.restore();

    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 18);

    // Dashed horizontal line at y = 1.0 (pulse height h)
    const yOnePx = botPlot.py(1.0);
    ctx.strokeStyle = withAlpha(p.ink2, 0.65);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(botBox.x, yOnePx);
    ctx.lineTo(botBox.x + botBox.w, yOnePx);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.pulseLineTag, botBox.x + 6, yOnePx - 3);

    // Clipped sawtooth growth curves
    const logColor = unstable ? p.heat : p.cold;
    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    const strokeRange = (endK: number, color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let started = false;
      for (let k = 0; k <= endK; k++) {
        const val = sim.reached[k];
        if (!Number.isFinite(val)) continue;
        const clamped = clamp(val, LOG_MIN, LOG_MAX);
        const sx = botPlot.px(k);
        const sy = botPlot.py(clamped);
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
        if (started) ctx.lineTo(sx, sy);
        else ctx.moveTo(sx, sy);
        started = true;
      }
      ctx.stroke();
    };

    // Faint full 0..150 trajectory + bold active 0..step trajectory
    strokeRange(N_STEPS, withAlpha(logColor, 0.3), 1.5);
    strokeRange(step, exploded ? p.hot : logColor, 2.4);
    ctx.restore();

    // Vertical cursor at current step n + marker dot
    const curX = botPlot.px(step);
    const curVal = clamp(Number.isFinite(sim.reached[step]) ? sim.reached[step] : LOG_MAX, LOG_MIN, LOG_MAX);
    const curY = botPlot.py(curVal);

    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, botBox.y);
    ctx.lineTo(curX, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = exploded ? p.hot : logColor;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(curX, curY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [sim, step, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(S, step, sim.growth, peakRatioText)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.8 : 1.38}
      live={live}
      tasks={tasks}
      onReset={() => {
        setS(base.S);
        setStep(base.step);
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
                background: S > 1 ? 'var(--heat)' : 'var(--cold)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.sReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{S.toFixed(2)}</b>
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
                background: S > 1 ? 'var(--hot)' : 'var(--work)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.gReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{sim.growth.toFixed(3)}</b>
            </bdi>
          </span>
          <span>
            {L.peakReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{peakRatioText}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {S_PRESETS.map((presetS) => (
              <Toggle
                key={presetS}
                label={<bdi dir="ltr">{`S = ${presetS.toFixed(2)}`}</bdi>}
                on={Math.abs(S - presetS) < 1e-6}
                onChange={() => setS(presetS)}
                swatch={presetS > 1 ? 'var(--heat)' : presetS === 1 ? 'var(--work)' : 'var(--cold)'}
              />
            ))}
          </div>
          <Slider
            label={L.sSlider}
            min={0.5}
            max={1.05}
            step={0.01}
            value={S}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setS(cleanS(v, base.S))}
          />
          <Slider
            label={L.nSlider}
            min={0}
            max={N_STEPS}
            step={1}
            value={step}
            format={(v) => `${Math.round(v)}`}
            onChange={(v) => setStep(cleanStep(v, base.step))}
          />
        </>
      }
    />
  );
}
