/**
 * Driven harmonic oscillator frequency response: amplitude, power, Lorentzian, and phase lag (lesson 2.1, figure fig-2-1b).
 *
 * Static computed figure (does not animate): redraws whenever q, omegaRatio, showPower, size, or theme changes.
 * Physical parameters: m = 1, k = 1, omega0 = 1, F0 = 1, gamma = 1 / Q.
 * Top/left panel: normalized amplitude |X(omega)| / (F0/k) vs omega/omega0 in [0, 2.5], with dotted vertical line
 * at omega/omega0 = 1 and dashed red vertical line at omega_peak/omega0 = sqrt(1 - 1/(2 Q^2)) when Q > 1/sqrt(2).
 * When showPower is enabled, overlays normalized power P(omega)/P(omega0) and its high-Q Lorentzian approximation.
 * Bottom/right panel: phase lag phi_lag(omega) in degrees (0° to 180°), highlighting (omegaRatio, phi_lag) and (1, 90°).
 * Steps may set { q, omegaRatio, showPower }.
 */

import { useEffect, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  lorentzianPower,
  powerAbsorbed,
  resonancePeakOmega,
  steadyStatePhaseLag,
  steadyStateResponse,
} from '~/physics/oscillators';
import { cAbs } from '~/physics/phasors';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type ResonanceSweepTaskId = 'peak-below' | 'no-peak' | 'phase-pi2';

export interface ResonanceSweepProps {
  id: string;
  lang: Lang;
  q?: number;
  omegaRatio?: number;
  showPower?: boolean;
  tasks?: ResonanceSweepTaskId[];
}

const M = 1;
const K = 1;
const OMEGA0 = 1;
const F0 = 1;
const W_MAX = 2.5;

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanQ = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 0.4, 20) : d;
const cleanOmegaRatio = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 20) / 20, 0.1, 2.4) : d;

const TEXT = {
  en: {
    task: {
      'peak-below': 'Lower Q into the range 1.2 to 2.5 and observe how the amplitude peak shifts visibly below ω₀.',
      'no-peak': 'Drop Q to 0.7 or below (Q ≤ 1/√2): the amplitude resonance peak disappears completely.',
      'phase-pi2': 'Tune the drive frequency to ω/ω₀ = 1.00 and verify that the phase lag is locked at 90° for any Q.',
    } satisfies Record<ResonanceSweepTaskId, string>,
    label: 'Live figure: normalized steady-state amplitude resonance curve (with optional power and Lorentzian overlay) beside the phase lag curve from 0 to 180 degrees.',
    qLabel: 'quality factor Q',
    omegaLabel: 'drive frequency ω / ω₀',
    showPowerLabel: 'Power P(ω) & Lorentzian',
    peakReadout: 'peak ω_peak / ω₀',
    ampReadout: 'amplitude |X|/(F₀/k)',
    phaseReadout: 'phase lag φ',
    xAxis: 'ω / ω₀',
    yAmp: '|X| / (F₀/k)',
    yPhase: 'phase lag φ (°)',
    ampTitle: 'amplitude resonance',
    phaseTitle: 'phase lag φ(ω)',
    ampLegend: '|X|/(F₀/k)',
    powerLegend: 'P / P(ω₀)',
    lorLegend: 'Lorentzian',
    describe: (q: number, wRatio: number, peakRatio: number, amp: number, deg: number) =>
      `Q = ${q.toFixed(1)}, drive ratio ${wRatio.toFixed(2)}: peak ratio ${peakRatio.toFixed(3)}, amplitude ${amp.toFixed(2)}, phase lag ${deg.toFixed(1)} degrees.`,
  },
  he: {
    task: {
      'peak-below': `הורידו את מקדם הטיב ${iso('Q')} לטווח ${iso('1.2–2.5')} וראו כיצד שיא התהודה של המשרעת מוסט בבירור מתחת ל-${iso('ω₀')}.`,
      'no-peak': `הורידו את ${iso('Q')} ל-${iso('0.7')} או פחות (${iso('Q ≤ 1/√2')}): שיא התהודה במשרעת נעלם לגמרי.`,
      'phase-pi2': `כוונו את תדירות האילוץ ל-${iso('ω/ω₀ = 1.00')} וודאו שפיגור המופע נעול על ${iso('90°')} לכל ${iso('Q')}.`,
    } satisfies Record<ResonanceSweepTaskId, string>,
    label: 'איור חי: עקומת תהודה של המשרעת המנורמלת במצב מתמיד (עם אפשרות להספק ולורנציאן) לצד עקומת פיגור המופע מ-0 עד 180 מעלות.',
    qLabel: `מקדם טיב ${iso('Q')}`,
    omegaLabel: `תדירות אילוץ ${iso('ω / ω₀')}`,
    showPowerLabel: `הספק ${iso('P(ω)')} ולורנציאן`,
    peakReadout: `שיא ${iso('ω_peak / ω₀')}`,
    ampReadout: `משרעת ${iso('|X|/(F₀/k)')}`,
    phaseReadout: `פיגור מופע ${iso('φ')}`,
    xAxis: iso('ω / ω₀'),
    yAmp: iso('|X| / (F₀/k)'),
    yPhase: `פיגור מופע ${iso('φ (°)')}`,
    ampTitle: 'תהודת המשרעת',
    phaseTitle: `פיגור מופע ${iso('φ(ω)')}`,
    ampLegend: iso('|X|/(F₀/k)'),
    powerLegend: iso('P / P(ω₀)'),
    lorLegend: 'לורנציאן',
    describe: (q: number, wRatio: number, peakRatio: number, amp: number, deg: number) =>
      `מקדם טיב ${iso(`Q = ${q.toFixed(1)}`)}, יחס תדירויות ${iso(`ω/ω₀ = ${wRatio.toFixed(2)}`)}: שיא ${iso(peakRatio.toFixed(3))}, משרעת ${iso(amp.toFixed(2))}, פיגור מופע ${iso(`${deg.toFixed(1)}°`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function ResonanceSweep(props: ResonanceSweepProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    q: cleanQ(props.q, 5),
    omegaRatio: cleanOmegaRatio(props.omegaRatio, 1.0),
    showPower: Boolean(props.showPower ?? false),
  };

  const [q, setQ] = useState(base.q);
  const [omegaRatio, setOmegaRatio] = useState(base.omegaRatio);
  const [showPower, setShowPower] = useState(base.showPower);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.q === 'number') setQ(cleanQ(st.q, base.q));
        if (typeof st.omegaRatio === 'number') setOmegaRatio(cleanOmegaRatio(st.omegaRatio, base.omegaRatio));
        if (typeof st.showPower === 'boolean') setShowPower(st.showPower);
      }),
    [props.id],
  );

  const damping = OMEGA0 / q;
  const omegaPeakRatio = resonancePeakOmega(M, K, damping) / OMEGA0;
  const ampAtDrive = cAbs(steadyStateResponse(omegaRatio * OMEGA0, M, K, damping, F0)) / (F0 / K);
  const phaseLagDeg = (steadyStatePhaseLag(omegaRatio * OMEGA0, M, K, damping) * 180) / Math.PI;

  useEffect(() => {
    setLive(L.describe(q, omegaRatio, omegaPeakRatio, ampAtDrive, phaseLagDeg));
    const t = props.tasks;
    if (t?.includes('peak-below') && q >= 1.2 && q <= 2.5) markTask(`${props.id}:peak-below`);
    if (t?.includes('no-peak') && q <= 0.7) markTask(`${props.id}:no-peak`);
    if (t?.includes('phase-pi2') && Math.abs(omegaRatio - 1) <= 0.05) markTask(`${props.id}:phase-pi2`);
  }, [q, omegaRatio, omegaPeakRatio, ampAtDrive, phaseLagDeg]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const stacked = narrow || vw.w < 500;
    const rightPadAmp = showPower ? 30 : 16;

    let ampBox: { x: number; y: number; w: number; h: number };
    let phaseBox: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const splitX = vw.w * 0.52;
      ampBox = insetBox({ x: 0, y: 12, w: splitX, h: vw.h - 12 }, { l: 50, r: rightPadAmp, t: 18, b: 44 });
      phaseBox = insetBox({ x: splitX, y: 12, w: vw.w - splitX, h: vw.h - 12 }, { l: 50, r: 16, t: 18, b: 44 });
    } else {
      const topH = vw.h * 0.51;
      ampBox = insetBox({ x: 0, y: 10, w: vw.w, h: topH - 10 }, { l: 50, r: rightPadAmp, t: 18, b: 40 });
      phaseBox = insetBox({ x: 0, y: topH + 4, w: vw.w, h: vw.h - topH - 4 }, { l: 50, r: 16, t: 18, b: 42 });
    }

    const xTicks = [0, 0.5, 1, 1.5, 2, 2.5];

    // --- Panel 1 (Top / Left): Amplitude resonance + optional Power & Lorentzian ---
    const peakAmp =
      omegaPeakRatio > 0
        ? cAbs(steadyStateResponse(omegaPeakRatio * OMEGA0, M, K, damping, F0)) / (F0 / K)
        : 1;
    const yMax = Math.max(1.4, peakAmp * 1.15);

    const ampPlot = makePlot(
      ampBox,
      { min: 0, max: W_MAX, ticks: xTicks, label: L.xAxis },
      { min: 0, max: yMax, label: L.yAmp },
    );
    drawAxes(ctx, ampPlot, p, { dir });

    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.ampTitle, ampBox.x + ampBox.w / 2, ampBox.y - 18);
    ctx.restore();

    // Dotted vertical line at omega / omega0 = 1
    ctx.save();
    const x1Px = ampPlot.px(1);
    ctx.strokeStyle = withAlpha(p.ink2, 0.65);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(x1Px, ampBox.y);
    ctx.lineTo(x1Px, ampBox.y + ampBox.h);
    ctx.stroke();

    // Dashed red vertical line at omega_peak / omega0 when Q > 1/sqrt(2)
    if (omegaPeakRatio > 0) {
      const xpPx = ampPlot.px(omegaPeakRatio);
      ctx.strokeStyle = withAlpha(p.hot, 0.85);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(xpPx, ampBox.y);
      ctx.lineTo(xpPx, ampBox.y + ampBox.h);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Optional normalized power P(omega)/P(omega0) and Lorentzian approximation on secondary [0, 1.15] scale
    if (showPower) {
      const p0 = powerAbsorbed(OMEGA0, M, K, damping, F0);
      const powerPlot = makePlot(ampBox, { min: 0, max: W_MAX }, { min: 0, max: 1.15 });

      drawCurve(ctx, powerPlot, (w) => lorentzianPower(w * OMEGA0, M, K, damping, F0) / p0, {
        color: p.velocity,
        width: 1.7,
        dash: [5, 4],
        samples: 360,
      });
      drawCurve(ctx, powerPlot, (w) => powerAbsorbed(w * OMEGA0, M, K, damping, F0) / p0, {
        color: p.hot,
        width: 2.0,
        samples: 360,
      });

      // Right-hand ticks for normalized power 0, 0.5, 1
      ctx.save();
      ctx.strokeStyle = withAlpha(p.hot, 0.65);
      ctx.fillStyle = p.hot;
      ctx.lineWidth = 1;
      ctx.font = `10px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const rx = ampBox.x + ampBox.w;
      ctx.beginPath();
      ctx.moveTo(rx, ampBox.y);
      ctx.lineTo(rx, ampBox.y + ampBox.h);
      ctx.stroke();
      for (const tv of [0, 0.5, 1]) {
        const sy = powerPlot.py(tv);
        ctx.beginPath();
        ctx.moveTo(rx, sy);
        ctx.lineTo(rx + 3, sy);
        ctx.stroke();
        ctx.fillText(tv === 0.5 ? '0.5' : String(tv), rx + 5, sy);
      }
      ctx.restore();
    }

    // Normalized amplitude curve |X(omega)|/(F0/k)
    drawCurve(
      ctx,
      ampPlot,
      (w) => cAbs(steadyStateResponse(w * OMEGA0, M, K, damping, F0)) / (F0 / K),
      {
        color: p.cold,
        width: 2.4,
        samples: 380,
      },
    );

    // Current drive point on amplitude curve
    drawMarker(ctx, ampPlot, omegaRatio, ampAtDrive, p.cold, { guides: true, radius: 5 });

    // Compact legend top-right of amplitude panel
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const lx = ampBox.x + ampBox.w - 6;
    let ly = ampBox.y + 6;
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.ampLegend}`, lx, ly);
    if (showPower) {
      ly += 14;
      ctx.fillStyle = p.hot;
      ctx.fillText(`— ${L.powerLegend}`, lx, ly);
      ly += 14;
      ctx.fillStyle = p.velocity;
      ctx.fillText(`--- ${L.lorLegend}`, lx, ly);
    }
    ctx.restore();

    // --- Panel 2 (Bottom / Right): Phase lag phi_lag(omega) in degrees ---
    const phasePlot = makePlot(
      phaseBox,
      { min: 0, max: W_MAX, ticks: xTicks, label: L.xAxis },
      { min: 0, max: 180, ticks: [0, 45, 90, 135, 180], format: (v) => `${v}°`, label: L.yPhase },
    );
    drawAxes(ctx, phasePlot, p, { dir });

    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.phaseTitle, phaseBox.x + phaseBox.w / 2, phaseBox.y - 18);
    ctx.restore();

    // Dotted guides for the universal crossing (1, 90°)
    const px1 = phasePlot.px(1);
    const py90 = phasePlot.py(90);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(px1, phaseBox.y);
    ctx.lineTo(px1, phaseBox.y + phaseBox.h);
    ctx.moveTo(phaseBox.x, py90);
    ctx.lineTo(phaseBox.x + phaseBox.w, py90);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Phase lag curve
    drawCurve(
      ctx,
      phasePlot,
      (w) => (steadyStatePhaseLag(w * OMEGA0, M, K, damping) * 180) / Math.PI,
      {
        color: p.cold,
        width: 2.3,
        samples: 360,
      },
    );

    // Highlight fixed crossing (1, 90°) with crisp hollow ring
    ctx.save();
    ctx.fillStyle = p.paper;
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px1, py90, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('(1, 90°)', px1 + 7, py90 - 4);
    ctx.restore();

    // Highlight current (omegaRatio, phaseLagDeg)
    drawMarker(ctx, phasePlot, omegaRatio, phaseLagDeg, p.hot, { guides: true, radius: 5.5 });
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [q, omegaRatio, showPower, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(q, omegaRatio, omegaPeakRatio, ampAtDrive, phaseLagDeg)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.84 : 1.95}
      live={live}
      tasks={tasks}
      onReset={() => {
        setQ(base.q);
        setOmegaRatio(base.omegaRatio);
        setShowPower(base.showPower);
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
            {L.peakReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{omegaPeakRatio.toFixed(3)}</b>
            </bdi>
          </span>
          <span>
            {L.ampReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{ampAtDrive.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {L.phaseReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{phaseLagDeg.toFixed(1)}</b>°
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <Slider
            label={L.qLabel}
            min={0.4}
            max={20}
            step={0.1}
            value={q}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setQ(cleanQ(v, base.q))}
          />
          <Slider
            label={L.omegaLabel}
            min={0.1}
            max={2.4}
            step={0.05}
            value={omegaRatio}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setOmegaRatio(cleanOmegaRatio(v, base.omegaRatio))}
          />
          <div class="group">
            <Toggle label={L.showPowerLabel} on={showPower} onChange={setShowPower} swatch="var(--hot)" />
          </div>
        </>
      }
    />
  );
}
