/**
 * Free damped harmonic oscillator regimes and phase-space spiral (lesson 2.1, figure fig-2-1a).
 *
 * Static computed figure (does not animate): redraws whenever gammaRatio, x0, v0, size, or theme changes.
 * Physical parameters: m = 1, k = 4, omega0 = 2 rad/s, gammaRatio = gamma / (2 omega0), b = 2 m omega0 gammaRatio.
 * Left panel: x(t) over 0..10 s with decaying envelope ±A0 e^{-gamma t/2} in underdamped mode and reference
 * critical-damping curve dashed in grey.
 * Right panel: phase-space trajectory (x(t), v(t)) unwinding into the origin.
 * Steps may set { gammaRatio, x0, v0 }.
 */

import { useEffect, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { dampedPosition, dampedVelocity, type DampingRegime } from '~/physics/oscillators';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { chevron, withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type DampedRegimesTaskId = 'underdamped' | 'critical' | 'overdamped';

export interface DampedRegimesProps {
  id: string;
  lang: Lang;
  gammaRatio?: number;
  x0?: number;
  v0?: number;
  tasks?: DampedRegimesTaskId[];
}

const M = 1;
const K = 4;
const OMEGA0 = 2;
const B_CRIT = 2 * Math.sqrt(M * K);
const T_MAX = 10;

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanGammaRatio = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 20) / 20, 0.05, 2.0) : d;
const cleanX0 = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, -3, 3) : d;
const cleanV0 = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, -3, 3) : d;

const TEXT = {
  en: {
    task: {
      underdamped: 'Lower the damping ratio γ/(2ω₀) to 0.25 or less to observe underdamped oscillations and a slow inward spiral.',
      critical: 'Tune γ/(2ω₀) to 1.00 (critical damping) so the oscillator returns to equilibrium fastest without oscillating.',
      overdamped: 'Raise γ/(2ω₀) to 1.50 or more (overdamped) and compare its sluggish tail against the dashed critical curve.',
    } satisfies Record<DampedRegimesTaskId, string>,
    label: 'Live figure: damped oscillator displacement x(t) over ten seconds with critical-damping reference curve beside its phase-space trajectory (x, v).',
    gammaRatio: 'damping ratio γ / (2ω₀)',
    v0: 'initial velocity v₀',
    ratioReadout: 'γ / (2ω₀)',
    qReadout: 'quality factor Q',
    omegaDReadout: 'damped frequency ω_d',
    regimeName: {
      underdamped: 'underdamped',
      critical: 'critical damping',
      overdamped: 'overdamped',
    } satisfies Record<DampingRegime, string>,
    xAxisTime: 'time t (s)',
    yAxisX: 'x(t)',
    xAxisPhase: 'position x',
    yAxisPhase: 'velocity v',
    timeTitle: 'displacement x(t)',
    phaseTitle: 'phase space (x, v)',
    critLegend: 'critical',
    envLegend: '±e^(−γt/2)',
    describe: (ratio: number, qVal: number, wd: number, regime: DampingRegime) =>
      `Damping ratio ${ratio.toFixed(2)} (${regime}): Q = ${qVal.toFixed(2)}, damped frequency ${wd.toFixed(2)} rad/s.`,
  },
  he: {
    task: {
      underdamped: `הקטינו את יחס הריסון ${iso('γ/(2ω₀)')} ל-${iso('0.25')} או פחות כדי לצפות בתת-ריסון ובספירלה איטית פנימה.`,
      critical: `כוונו ${iso('γ/(2ω₀) = 1.00')} (ריסון קריטי) לחזרה המהירה ביותר לשיווי משקל ללא תנודות.`,
      overdamped: `הגדילו את ${iso('γ/(2ω₀)')} ל-${iso('1.50')} או יותר (ריסון-יתר) והשוו את הדעיכה האיטית לעקומת הריסון הקריטי המקווקוות.`,
    } satisfies Record<DampedRegimesTaskId, string>,
    label: 'איור חי: העתק מתנד מרוסן x(t) לאורך עשר שניות לצד עקומת הייחוס של ריסון קריטי ומסלול מרחב הפאזה (x, v).',
    gammaRatio: `יחס ריסון ${iso('γ / (2ω₀)')}`,
    v0: `מהירות התחלתית ${iso('v₀')}`,
    ratioReadout: iso('γ / (2ω₀)'),
    qReadout: `מקדם טיב ${iso('Q')}`,
    omegaDReadout: `תדירות מרוסנת ${iso('ω_d')}`,
    regimeName: {
      underdamped: 'תת-ריסון',
      critical: 'ריסון קריטי',
      overdamped: 'ריסון-יתר',
    } satisfies Record<DampingRegime, string>,
    xAxisTime: `זמן ${iso('t (s)')}`,
    yAxisX: iso('x(t)'),
    xAxisPhase: `מיקום ${iso('x')}`,
    yAxisPhase: `מהירות ${iso('v')}`,
    timeTitle: `העתק ${iso('x(t)')}`,
    phaseTitle: `מרחב פאזה ${iso('(x, v)')}`,
    critLegend: 'ריסון קריטי',
    envLegend: iso('±e^(−γt/2)'),
    describe: (ratio: number, qVal: number, wd: number, regime: DampingRegime) =>
      `יחס ריסון ${iso(ratio.toFixed(2))} (${regime === 'underdamped' ? 'תת-ריסון' : regime === 'critical' ? 'ריסון קריטי' : 'ריסון-יתר'}): מקדם טיב ${iso(`Q = ${qVal.toFixed(2)}`)}, תדירות מרוסנת ${iso(`${wd.toFixed(2)} rad/s`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function DampedRegimes(props: DampedRegimesProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    gammaRatio: cleanGammaRatio(props.gammaRatio, 0.15),
    x0: cleanX0(props.x0, 1),
    v0: cleanV0(props.v0, 0),
  };

  const [gammaRatio, setGammaRatio] = useState(base.gammaRatio);
  const [x0, setX0] = useState(base.x0);
  const [v0, setV0] = useState(base.v0);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.gammaRatio === 'number') setGammaRatio(cleanGammaRatio(st.gammaRatio, base.gammaRatio));
        if (typeof st.x0 === 'number') setX0(cleanX0(st.x0, base.x0));
        if (typeof st.v0 === 'number') setV0(cleanV0(st.v0, base.v0));
      }),
    [props.id],
  );

  const gamma = 2 * OMEGA0 * gammaRatio;
  const damping = M * gamma;
  const qVal = 1 / (2 * gammaRatio);
  const regime: DampingRegime =
    Math.abs(gammaRatio - 1) <= 1e-6 ? 'critical' : gammaRatio < 1 ? 'underdamped' : 'overdamped';
  const omegaD = gammaRatio < 1 - 1e-6 ? OMEGA0 * Math.sqrt(1 - gammaRatio * gammaRatio) : 0;

  useEffect(() => {
    setLive(L.describe(gammaRatio, qVal, omegaD, regime));
    const t = props.tasks;
    if (t?.includes('underdamped') && gammaRatio <= 0.25) markTask(`${props.id}:underdamped`);
    if (t?.includes('critical') && Math.abs(gammaRatio - 1) <= 0.05) markTask(`${props.id}:critical`);
    if (t?.includes('overdamped') && gammaRatio >= 1.5) markTask(`${props.id}:overdamped`);
  }, [gammaRatio, qVal, omegaD, regime]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const stacked = narrow || vw.w < 500;

    let leftBox: { x: number; y: number; w: number; h: number };
    let rightBox: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const splitX = vw.w * 0.56;
      leftBox = insetBox({ x: 0, y: 12, w: splitX, h: vw.h - 12 }, { l: 48, r: 16, t: 18, b: 44 });
      rightBox = insetBox({ x: splitX, y: 12, w: vw.w - splitX, h: vw.h - 12 }, { l: 50, r: 16, t: 18, b: 44 });
    } else {
      const topH = vw.h * 0.49;
      leftBox = insetBox({ x: 0, y: 10, w: vw.w, h: topH - 10 }, { l: 48, r: 16, t: 18, b: 42 });
      rightBox = insetBox({ x: 0, y: topH + 6, w: vw.w, h: vw.h - topH - 6 }, { l: 48, r: 16, t: 18, b: 42 });
    }

    // Scale axes smoothly from initial energy amplitude so sliding gammaRatio compares on a fixed frame
    const energyAmp = Math.hypot(x0, v0 / OMEGA0);
    const xLim = Math.max(1.5, Math.ceil(Math.max(energyAmp * 1.15, Math.abs(x0) * 1.15) * 2) / 2);
    const vLim = Math.max(2.5, Math.ceil(Math.max(energyAmp * OMEGA0 * 1.15, Math.abs(v0) * 1.15) * 2) / 2);

    // --- Left panel: x(t) over 0..10 s ---
    const timePlot = makePlot(
      leftBox,
      { min: 0, max: T_MAX, ticks: [0, 2, 4, 6, 8, 10], label: L.xAxisTime },
      { min: -xLim, max: xLim, ticks: [-xLim, -xLim / 2, 0, xLim / 2, xLim], label: L.yAxisX },
    );
    drawAxes(ctx, timePlot, p, { dir });

    // Panel title + regime tag
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`${L.timeTitle} — ${L.regimeName[regime]}`, leftBox.x + leftBox.w / 2, leftBox.y - 18);
    ctx.restore();

    // Zero equilibrium line
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftBox.x, timePlot.py(0));
    ctx.lineTo(leftBox.x + leftBox.w, timePlot.py(0));
    ctx.stroke();
    ctx.restore();

    // Reference critical damping curve (dashed grey)
    drawCurve(ctx, timePlot, (t) => dampedPosition(t, M, K, B_CRIT, x0, v0), {
      color: withAlpha(p.ink2, 0.65),
      width: 1.5,
      dash: [5, 4],
      samples: 220,
    });

    // True decaying envelope ±A_env e^{-gamma t/2} in underdamped mode
    if (regime === 'underdamped' && omegaD > 0) {
      const envAmp = Math.hypot(x0, (v0 + (gamma / 2) * x0) / omegaD);
      if (envAmp > 0) {
        drawCurve(ctx, timePlot, (t) => envAmp * Math.exp(-(gamma * t) / 2), {
          color: withAlpha(p.hot, 0.72),
          width: 1.3,
          dash: [4, 4],
          samples: 180,
        });
        drawCurve(ctx, timePlot, (t) => -envAmp * Math.exp(-(gamma * t) / 2), {
          color: withAlpha(p.hot, 0.72),
          width: 1.3,
          dash: [4, 4],
          samples: 180,
        });
      }
    }

    // Active x(t) curve
    const mainColor = regime === 'critical' ? p.hot : p.cold;
    drawCurve(ctx, timePlot, (t) => dampedPosition(t, M, K, damping, x0, v0), {
      color: mainColor,
      width: 2.5,
      samples: 320,
    });

    // Subtle legend inside top-right of left plot
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    let ly = leftBox.y + 6;
    const lx = leftBox.x + leftBox.w - 6;
    ctx.fillStyle = p.ink2;
    ctx.fillText(`--- ${L.critLegend}`, lx, ly);
    if (regime === 'underdamped') {
      ly += 14;
      ctx.fillStyle = p.hot;
      ctx.fillText(L.envLegend, lx, ly);
    }
    ctx.restore();

    // --- Right panel: phase space (x(t), v(t)) ---
    const phasePlot = makePlot(
      rightBox,
      { min: -xLim, max: xLim, ticks: [-xLim, 0, xLim], label: L.xAxisPhase },
      { min: -vLim, max: vLim, ticks: [-vLim, 0, vLim], label: L.yAxisPhase },
    );
    drawAxes(ctx, phasePlot, p, { dir });

    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.phaseTitle, rightBox.x + rightBox.w / 2, rightBox.y - 18);
    ctx.restore();

    // Crosshairs through origin
    const ox = phasePlot.px(0);
    const oy = phasePlot.py(0);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rightBox.x, oy);
    ctx.lineTo(rightBox.x + rightBox.w, oy);
    ctx.moveTo(ox, rightBox.y);
    ctx.lineTo(ox, rightBox.y + rightBox.h);
    ctx.stroke();

    // Clip phase-space curve to plot box
    ctx.beginPath();
    ctx.rect(rightBox.x, rightBox.y, rightBox.w, rightBox.h);
    ctx.clip();

    // Phase trajectory
    const steps = 420;
    const pts: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * T_MAX;
      const xt = dampedPosition(t, M, K, damping, x0, v0);
      const vt = dampedVelocity(t, M, K, damping, x0, v0);
      pts.push([phasePlot.px(xt), phasePlot.py(vt)]);
    }

    ctx.strokeStyle = mainColor;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach(([sx, sy], i) => {
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.stroke();

    // Direction chevron early along trajectory
    const chevIdx = Math.min(22, steps - 2);
    const [cx1, cy1] = pts[chevIdx];
    const [cx2, cy2] = pts[chevIdx + 1];
    const dlen = Math.hypot(cx2 - cx1, cy2 - cy1);
    if (dlen > 0.5) {
      chevron(ctx, cx2, cy2, (cx2 - cx1) / dlen, (cy2 - cy1) / dlen, 6, mainColor);
    }

    // Origin equilibrium dot
    ctx.fillStyle = p.ink;
    ctx.beginPath();
    ctx.arc(ox, oy, 3, 0, Math.PI * 2);
    ctx.fill();

    // Start point (x0, v0)
    ctx.fillStyle = p.hot;
    ctx.beginPath();
    ctx.arc(phasePlot.px(x0), phasePlot.py(v0), 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [gammaRatio, x0, v0, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(gammaRatio, qVal, omegaD, regime)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.86 : 1.95}
      live={live}
      tasks={tasks}
      onReset={() => {
        setGammaRatio(base.gammaRatio);
        setX0(base.x0);
        setV0(base.v0);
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
                background: regime === 'critical' ? 'var(--hot)' : 'var(--cold)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.ratioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{gammaRatio.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {L.qReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{qVal.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {L.omegaDReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{omegaD.toFixed(2)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <Slider
            label={L.gammaRatio}
            min={0.05}
            max={2.0}
            step={0.05}
            value={gammaRatio}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setGammaRatio(cleanGammaRatio(v, base.gammaRatio))}
          />
          <Slider
            label={L.v0}
            min={-3}
            max={3}
            step={0.5}
            value={v0}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setV0(cleanV0(v, base.v0))}
          />
        </>
      }
    />
  );
}
