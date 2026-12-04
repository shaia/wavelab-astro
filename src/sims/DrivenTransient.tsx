/**
 * Driven harmonic oscillator transient response and steady-state takeover (lesson 2.1, figure fig-2-1c).
 *
 * Static computed figure (does not animate): redraws whenever q, omegaRatio, size, or theme changes.
 * Physical parameters: m = 1, k = 1, omega0 = 1, F0 = 1, started from rest (x0 = 0, v0 = 0).
 * Plots total driven motion x(t) (bold --cold), dashed steady-state x_ss(t) (--ink2), and vertical marker
 * at takeover time t = 2/gamma = 2Q/omega0 (Q/pi natural periods) over t in [0, max(30, 10 Q)] scaled in cycles t/T0.
 * Steps may set { q, omegaRatio }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { drivenTotalPosition, steadyStateResponse } from '~/physics/oscillators';
import { cAbs } from '~/physics/phasors';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type DrivenTransientTaskId = 'build-up' | 'high-q-slow' | 'detuned-beats';

export interface DrivenTransientProps {
  id: string;
  lang: Lang;
  q?: number;
  omegaRatio?: number;
  tasks?: DrivenTransientTaskId[];
}

const M = 1;
const K = 1;
const OMEGA0 = 1;
const F0 = 1;
const T0 = (2 * Math.PI) / OMEGA0;

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanQ = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 1, 20) : d;
const cleanOmegaRatio = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 20) / 20, 0.5, 1.5) : d;

const TEXT = {
  en: {
    task: {
      'build-up': 'Drive on resonance (ω/ω₀ = 1.00) with Q ≥ 5 to watch the amplitude grow smoothly from rest toward steady state.',
      'high-q-slow': 'Raise Q to 15 or higher and notice how the takeover time t = 2/γ stretches over many cycles.',
      'detuned-beats': 'Detune the drive by at least 0.15 from ω₀ (ω/ω₀ ≤ 0.85 or ≥ 1.15) to produce decaying transient beats.',
    } satisfies Record<DrivenTransientTaskId, string>,
    label: 'Live figure: driven oscillator started from rest showing total motion x(t), dashed steady-state oscillation x_ss(t), and the takeover time marker at t = 2/γ.',
    qLabel: 'quality factor Q',
    omegaLabel: 'drive frequency ω / ω₀',
    qReadout: 'quality factor Q',
    steadyAmpReadout: 'steady amplitude |X|',
    takeoverReadout: 'takeover time 2/γ (cycles)',
    xAxis: 'time (cycles t / T₀)',
    yAxis: 'x(t)',
    totalLegend: 'total x(t)',
    steadyLegend: 'steady x_ss(t)',
    takeoverTag: 't = 2/γ',
    describe: (q: number, wRatio: number, steadyAmp: number, takeoverCyc: number) =>
      `Q = ${q.toFixed(1)}, drive ratio ${wRatio.toFixed(2)}: steady amplitude ${steadyAmp.toFixed(2)}, takeover time ${takeoverCyc.toFixed(2)} cycles.`,
  },
  he: {
    task: {
      'build-up': `אלצו בתהודה (${iso('ω/ω₀ = 1.00')}) עם ${iso('Q ≥ 5')} וצפו במשרעת גדלה ממנוחה בהדרגה אל המצב המתמיד.`,
      'high-q-slow': `הגדילו את מקדם הטיב ${iso('Q')} ל-${iso('15')} או יותר וראו כיצד זמן תגובת המעבר ${iso('t = 2/γ')} מתארך על פני מחזורים רבים.`,
      'detuned-beats': `הסיטו את תדירות האילוץ ב-${iso('0.15')} לפחות מ-${iso('ω₀')} (${iso('ω/ω₀ ≤ 0.85')} או ${iso('≥ 1.15')}) כדי ליצור פעימות דועכות בתגובת המעבר.`,
    } satisfies Record<DrivenTransientTaskId, string>,
    label: 'איור חי: מתנד מאולץ המתחיל ממנוחה — התנועה הכוללת x(t), תנודת המצב המתמיד המקווקוות x_ss(t), וסמן זמן ההשתלטות t = 2/γ.',
    qLabel: `מקדם טיב ${iso('Q')}`,
    omegaLabel: `תדירות אילוץ ${iso('ω / ω₀')}`,
    qReadout: `מקדם טיב ${iso('Q')}`,
    steadyAmpReadout: `משרעת מצב מתמיד ${iso('|X|')}`,
    takeoverReadout: `זמן השתלטות ${iso('2/γ')} (מחזורים)`,
    xAxis: `זמן (מחזורים ${iso('t / T₀')})`,
    yAxis: iso('x(t)'),
    totalLegend: `כולל ${iso('x(t)')}`,
    steadyLegend: `מצב מתמיד ${iso('x_ss(t)')}`,
    takeoverTag: iso('t = 2/γ'),
    describe: (q: number, wRatio: number, steadyAmp: number, takeoverCyc: number) =>
      `מקדם טיב ${iso(`Q = ${q.toFixed(1)}`)}, יחס תדירויות ${iso(`ω/ω₀ = ${wRatio.toFixed(2)}`)}: משרעת מצב מתמיד ${iso(steadyAmp.toFixed(2))}, זמן השתלטות ${iso(takeoverCyc.toFixed(2))} מחזורים.`,
  },
} satisfies Record<Lang, unknown>;

export default function DrivenTransient(props: DrivenTransientProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    q: cleanQ(props.q, 8),
    omegaRatio: cleanOmegaRatio(props.omegaRatio, 1.0),
  };

  const [q, setQ] = useState(base.q);
  const [omegaRatio, setOmegaRatio] = useState(base.omegaRatio);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.q === 'number') setQ(cleanQ(st.q, base.q));
        if (typeof st.omegaRatio === 'number') setOmegaRatio(cleanOmegaRatio(st.omegaRatio, base.omegaRatio));
      }),
    [props.id],
  );

  const damping = OMEGA0 / q;
  const omega = omegaRatio * OMEGA0;
  const steadyAmp = cAbs(steadyStateResponse(omega, M, K, damping, F0));
  const takeoverCycles = q / Math.PI;
  const tMax = Math.max(30, 5 * 2 * q);
  const cyclesMax = tMax / T0;

  // Precompute dense waveform samples once per (q, omegaRatio) change
  const wave = useMemo(() => {
    const n = Math.max(640, Math.round(cyclesMax * Math.max(1, omegaRatio) * 36));
    const cyc = new Float64Array(n + 1);
    const tot = new Float64Array(n + 1);
    const ss = new Float64Array(n + 1);
    let maxAbs = steadyAmp;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * tMax;
      const r = drivenTotalPosition({
        t,
        omega,
        mass: M,
        stiffness: K,
        damping,
        forceAmplitude: F0,
        x0: 0,
        v0: 0,
      });
      cyc[i] = t / T0;
      tot[i] = r.total;
      ss[i] = r.steady;
      const a = Math.abs(r.total);
      if (a > maxAbs) maxAbs = a;
    }
    return { n, cyc, tot, ss, maxAbs };
  }, [q, omegaRatio, damping, omega, steadyAmp, tMax, cyclesMax]);

  useEffect(() => {
    setLive(L.describe(q, omegaRatio, steadyAmp, takeoverCycles));
    const t = props.tasks;
    if (t?.includes('build-up') && Math.abs(omegaRatio - 1) <= 0.05 && q >= 5) {
      markTask(`${props.id}:build-up`);
    }
    if (t?.includes('high-q-slow') && q >= 15) {
      markTask(`${props.id}:high-q-slow`);
    }
    if (t?.includes('detuned-beats') && Math.abs(omegaRatio - 1) >= 0.15) {
      markTask(`${props.id}:detuned-beats`);
    }
  }, [q, omegaRatio, steadyAmp, takeoverCycles]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const plotBox = insetBox({ x: 0, y: 0, w: vw.w, h: vw.h }, { l: 52, r: 18, t: 22, b: 44 });
    const yLim = Math.max(1.2, wave.maxAbs * 1.15);

    const plot = makePlot(
      plotBox,
      { min: 0, max: cyclesMax, label: L.xAxis },
      { min: -yLim, max: yLim, label: L.yAxis },
    );
    drawAxes(ctx, plot, p, { dir });

    // Subtle highlight of transient zone [0, 2/gamma]
    const xTake = plot.px(takeoverCycles);
    ctx.save();
    ctx.fillStyle = withAlpha(p.hot, 0.055);
    ctx.fillRect(plotBox.x, plotBox.y, Math.max(0, Math.min(plotBox.w, xTake - plotBox.x)), plotBox.h);

    // Zero equilibrium line
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotBox.x, plot.py(0));
    ctx.lineTo(plotBox.x + plotBox.w, plot.py(0));
    ctx.stroke();

    // Clip waveforms inside plot box
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotBox.x, plotBox.y - 2, plotBox.w, plotBox.h + 4);
    ctx.clip();

    // Dashed steady-state curve x_ss(t)
    ctx.strokeStyle = withAlpha(p.ink2, 0.72);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= wave.n; i++) {
      const sx = plot.px(wave.cyc[i]);
      const sy = plot.py(wave.ss[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Bold total driven motion x(t)
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i <= wave.n; i++) {
      const sx = plot.px(wave.cyc[i]);
      const sy = plot.py(wave.tot[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Vertical marker at takeover time t = 2/gamma (Q/pi cycles)
    if (xTake >= plotBox.x && xTake <= plotBox.x + plotBox.w) {
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(xTake, plotBox.y);
      ctx.lineTo(xTake, plotBox.y + plotBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.hot;
      ctx.direction = 'ltr';
      const alignRight = xTake > plotBox.x + plotBox.w - 64;
      ctx.textAlign = alignRight ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('t = 2/γ', alignRight ? xTake - 5 : xTake + 5, plotBox.y + 6);
    }

    // Compact legend above plot right edge (measured so EN/HE never overlap)
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    const rx = plotBox.x + plotBox.w;
    const steadyStr = `--- ${L.steadyLegend}`;
    const steadyW = ctx.measureText(steadyStr).width;
    ctx.fillStyle = p.ink2;
    ctx.fillText(steadyStr, rx, plotBox.y - 4);
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.totalLegend}`, rx - steadyW - 14, plotBox.y - 4);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [wave, takeoverCycles, cyclesMax, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(q, omegaRatio, steadyAmp, takeoverCycles)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 1.15 : 2.05}
      live={live}
      tasks={tasks}
      onReset={() => {
        setQ(base.q);
        setOmegaRatio(base.omegaRatio);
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
            {L.qReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{q.toFixed(1)}</b>
            </bdi>
          </span>
          <span>
            {L.steadyAmpReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{steadyAmp.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {L.takeoverReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{takeoverCycles.toFixed(2)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <Slider
            label={L.qLabel}
            min={1}
            max={20}
            step={1}
            value={q}
            format={(v) => String(Math.round(v))}
            onChange={(v) => setQ(cleanQ(v, base.q))}
          />
          <Slider
            label={L.omegaLabel}
            min={0.5}
            max={1.5}
            step={0.05}
            value={omegaRatio}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setOmegaRatio(cleanOmegaRatio(v, base.omegaRatio))}
          />
        </>
      }
    />
  );
}
