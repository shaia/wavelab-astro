/**
 * Impulse response G(t), two-kick superposition, and ringdown-to-frequency-response transform
 * (lesson 5.1, figure fig-5-1a).
 *
 * Static computed figure (does not animate): redraws whenever mode, Q, tauCycles, size, or theme changes.
 * Physical parameters: m = 0.5 kg, k = 8.0 N/m (omega0 = 4.0 rad/s, T0 = pi/2 s), b = sqrt(m k) / Q.
 * Modes:
 *   - 'single': causal Green function G(t) on [-T0, 6 T0] with shaded t < 0 causal region and impulse arrow at t = 0.
 *   - 'double': two equal impulses at t = 0 and t = tau = tauCycles * Td, faint G(t) and G(t - tau), bold sum x(t).
 *   - 'spectrum': stacked panes — top causal G(t) on [-1, 14] s, bottom FFT |G_hat(omega)| overlaid on analytic |H(omega)|
 *     over omega in [0, 10] rad/s.
 * Steps may set { mode, Q, tauCycles } or use named step presets.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { cAbs, spectrum } from '~/physics/fourier';
import { frequencyResponse, impulseResponse } from '~/physics/oscillators';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type ImpulseMode = 'single' | 'double' | 'spectrum';
export type ImpulseGreenTaskId = 'kick-ringdown' | 'double-kick-cancel' | 'green-to-spectrum';

export interface ImpulseGreenProps {
  id: string;
  lang: Lang;
  mode?: ImpulseMode;
  Q?: number;
  tauCycles?: number;
  tasks?: ImpulseGreenTaskId[];
}

const M = 0.5;
const K = 8.0;
const OMEGA0 = Math.sqrt(K / M); // 4.0 rad/s
const T0 = (2 * Math.PI) / OMEGA0; // pi / 2 s
const SQRT_MK = Math.sqrt(M * K); // 2.0
const MODES: readonly ImpulseMode[] = ['single', 'double', 'spectrum'];

// Spectrum FFT grid: T_half = 64 s (e^{-6.4} ~ 0.0017 even at Q = 20), dw = 0.0491 rad/s
const SPEC_N = 4096;
const SPEC_DT = 1 / 32;
const OMEGA_MAX = 10;

const STEP_PRESETS: Record<string, { mode: ImpulseMode; Q: number; tauCycles: number }> = {
  'kick-ringdown': { mode: 'single', Q: 10, tauCycles: 1.0 },
  'double-kick-inphase': { mode: 'double', Q: 10, tauCycles: 1.0 },
  'double-kick-cancel': { mode: 'double', Q: 10, tauCycles: 0.5 },
  'green-to-spectrum': { mode: 'spectrum', Q: 10, tauCycles: 1.0 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanMode = (v: unknown, d: ImpulseMode): ImpulseMode =>
  v === 'single' || v === 'double' || v === 'spectrum' ? v : d;
const cleanQ = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 1, 20) : d;
const cleanTauCycles = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 20) / 20, 0.25, 2.0) : d;

const TEXT = {
  en: {
    task: {
      'kick-ringdown': 'Inspect the single-kick ringdown and verify that G(t) = 0 identically for all t < 0 (causality).',
      'double-kick-cancel': 'Switch to two kicks and set τ / T_d = 0.50 so the second kick cancels most of the first ringdown.',
      'green-to-spectrum': 'Open Ringdown → |H(ω)| and verify that the FFT of G(t) lies directly on the Module 02 resonance curve |H(ω)|.',
    } satisfies Record<ImpulseGreenTaskId, string>,
    label:
      'Live figure: causal impulse response G(t) of a damped oscillator, two-kick superposition, and Fourier transform magnitude |Ĝ(ω)| overlaid on the analytic frequency response |H(ω)|.',
    modeName: {
      single: 'Single kick',
      double: 'Two kicks',
      spectrum: 'Ringdown → |H(ω)|',
    } satisfies Record<ImpulseMode, string>,
    qSlider: 'quality factor Q',
    tauSlider: 'delay τ / T_d',
    qReadout: 'Q',
    ratioReadout: 'ratio A₂/A₁',
    causalReadout: 'G(t<0)',
    xAxisTime: 'time t (s)',
    yAxisG: 'G(t) (m / (N·s))',
    yAxisX: 'x(t) (m)',
    xAxisFreq: 'angular frequency ω (rad/s)',
    yAxisH: '|H(ω)| (m / N)',
    singleTitle: 'causal impulse response G(t)',
    doubleTitle: 'two-kick superposition x(t) = G(t) + G(t − τ)',
    specTopTitle: 'causal ringdown G(t)',
    specBottomTitle: 'frequency response magnitude |H(ω)| = |Ĝ(ω)|',
    causalTagTop: 'G(t) = 0',
    causalTagBot: 'for t < 0',
    totalLegend: 'total x(t)',
    indivLegend: 'G(t), G(t−τ)',
    analyticLegend: 'analytic |H(ω)|',
    fftLegend: 'FFT |Ĝ(ω)|',
    describe: (mode: ImpulseMode, qVal: number, tauCyc: number, ratio: number) =>
      mode === 'single'
        ? `Single kick at Q = ${qVal.toFixed(1)}: causal impulse response G(t) = 0 for t < 0.`
        : mode === 'double'
          ? `Two kicks at Q = ${qVal.toFixed(1)}, delay τ = ${tauCyc.toFixed(2)} T_d: late amplitude ratio A₂/A₁ = ${ratio.toFixed(2)}.`
          : `Ringdown spectrum at Q = ${qVal.toFixed(1)}: FFT magnitude |Ĝ(ω)| matches analytic |H(ω)| near ω₀ = 4 rad/s.`,
  },
  he: {
    task: {
      'kick-ringdown': `בחנו את תגובת המתקף לבעיטה בודדת וודאו כי ${iso('G(t) = 0')} לכל ${iso('t < 0')} (סיבתיות).`,
      'double-kick-cancel': `עברו לשתי בעיטות וכוונו ${iso('τ / T_d = 0.50')} כדי שהבעיטה השנייה תבטל את רוב הדעיכה של הראשונה.`,
      'green-to-spectrum': `עברו לתצוגת דעיכה ← ${iso('|H(ω)|')} וודאו כי גודל התמרת ${iso('FFT')} של ${iso('G(t)')} יושב בדיוק על תגובת התדר ${iso('|H(ω)|')}.`,
    } satisfies Record<ImpulseGreenTaskId, string>,
    label: `איור חי: תגובת מתקף סיבתית ${iso('G(t)')} של מתנד מרוסן, סופרפוזיציה של שתי בעיטות, וגודל התמרת פורייה ${iso('|Ĝ(ω)|')} על גבי תגובת התדר האנליטית ${iso('|H(ω)|')}.`,
    modeName: {
      single: 'בעיטה בודדת',
      double: 'שתי בעיטות',
      spectrum: `דעיכה ← ${iso('|H(ω)|')}`,
    } satisfies Record<ImpulseMode, string>,
    qSlider: `מקדם טיב ${iso('Q')}`,
    tauSlider: `השהיה ${iso('τ / T_d')}`,
    qReadout: iso('Q'),
    ratioReadout: `יחס ${iso('A₂/A₁')}`,
    causalReadout: iso('G(t<0)'),
    xAxisTime: `זמן ${iso('t (s)')}`,
    yAxisG: iso('G(t) (m/(N·s))'),
    yAxisX: iso('x(t) (m)'),
    xAxisFreq: `תדירות זוויתית ${iso('ω (rad/s)')}`,
    yAxisH: iso('|H(ω)| (m/N)'),
    singleTitle: `תגובת מתקף סיבתית ${iso('G(t)')}`,
    doubleTitle: `סופרפוזיציה של שתי בעיטות ${iso('x(t) = G(t) + G(t − τ)')}`,
    specTopTitle: `דעיכה סיבתית ${iso('G(t)')}`,
    specBottomTitle: `גודל תגובת התדר ${iso('|H(ω)| = |Ĝ(ω)|')}`,
    causalTagTop: 'G(t) = 0',
    causalTagBot: 't < 0',
    totalLegend: `סה״כ ${iso('x(t)')}`,
    indivLegend: iso('G(t), G(t−τ)'),
    analyticLegend: `אנליטי ${iso('|H(ω)|')}`,
    fftLegend: iso('FFT |Ĝ(ω)|'),
    describe: (mode: ImpulseMode, qVal: number, tauCyc: number, ratio: number) =>
      mode === 'single'
        ? `בעיטה בודדת עבור ${iso(`Q = ${qVal.toFixed(1)}`)}: תגובת מתקף סיבתית ${iso('G(t) = 0')} לכל ${iso('t < 0')}.`
        : mode === 'double'
          ? `שתי בעיטות עבור ${iso(`Q = ${qVal.toFixed(1)}`)}, השהיה ${iso(`τ = ${tauCyc.toFixed(2)} T_d`)}: יחס משרעות ${iso(`A₂/A₁ = ${ratio.toFixed(2)}`)}.`
          : `ספקטרום הדעיכה עבור ${iso(`Q = ${qVal.toFixed(1)}`)}: גודל ${iso('FFT |Ĝ(ω)|')} מתלכד עם תגובת התדר האנליטית ${iso('|H(ω)|')}.`,
  },
} satisfies Record<Lang, unknown>;

export default function ImpulseGreen(props: ImpulseGreenProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    mode: cleanMode(props.mode, 'single'),
    Q: cleanQ(props.Q, 10),
    tauCycles: cleanTauCycles(props.tauCycles, 1.0),
  };

  const [mode, setMode] = useState<ImpulseMode>(base.mode);
  const [Q, setQ] = useState(base.Q);
  const [tauCycles, setTauCycles] = useState(base.tauCycles);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is ImpulseGreenTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextMode = st.mode ?? preset?.mode;
        const nextQ = st.Q ?? st.q ?? preset?.Q;
        const nextTau = st.tauCycles ?? preset?.tauCycles;
        if (typeof nextMode === 'string') setMode(cleanMode(nextMode, base.mode));
        if (typeof nextQ === 'number') setQ(cleanQ(nextQ, base.Q));
        if (typeof nextTau === 'number') setTauCycles(cleanTauCycles(nextTau, base.tauCycles));
      }),
    [props.id],
  );

  const b = SQRT_MK / Q;
  const gamma = b / M;
  const omegaD = Math.sqrt(Math.max(0, OMEGA0 * OMEGA0 - (gamma * gamma) / 4));
  const Td = (2 * Math.PI) / omegaD;
  const tau = tauCycles * Td;

  const ampRatio =
    mode === 'double'
      ? Math.sqrt(
          Math.max(
            0,
            1 + Math.exp(-gamma * tau) + 2 * Math.exp((-gamma * tau) / 2) * Math.cos(omegaD * tau),
          ),
        )
      : 1;
  const causalNeg = Math.abs(impulseResponse(-0.5, M, K, b));

  const specData = useMemo(() => {
    if (mode !== 'spectrum') return null;
    const samples = new Float64Array(SPEC_N);
    const half = SPEC_N / 2;
    for (let i = 0; i < SPEC_N; i++) {
      samples[i] = impulseResponse((i - half) * SPEC_DT, M, K, b);
    }
    const spec = spectrum(samples, SPEC_DT);
    const fftPts: [number, number][] = [];
    let peakH = cAbs(frequencyResponse(OMEGA0, M, K, b));
    let k = 0;
    for (let i = 0; i < SPEC_N; i++) {
      const w = spec.omega[i];
      if (w >= 0 && w <= OMEGA_MAX) {
        const mag = cAbs({ re: spec.re[i], im: spec.im[i] });
        if (mag > peakH) peakH = mag;
        // Keep every FFT bin near resonance, thin gently far away so dots stay crisp
        const nearPeak = Math.abs(w - OMEGA0) <= 1.4;
        if (nearPeak || k % 2 === 0) fftPts.push([w, mag]);
        k++;
      }
    }
    return { fftPts, peakH };
  }, [mode, b]);

  useEffect(() => {
    setLive(L.describe(mode, Q, tauCycles, ampRatio));
    const t = props.tasks;
    if (t?.includes('kick-ringdown') && mode === 'single') markTask(`${props.id}:kick-ringdown`);
    if (t?.includes('double-kick-cancel') && mode === 'double' && Math.abs(tauCycles - 0.5) <= 0.06) {
      markTask(`${props.id}:double-kick-cancel`);
    }
    if (t?.includes('green-to-spectrum') && mode === 'spectrum') markTask(`${props.id}:green-to-spectrum`);
  }, [mode, Q, tauCycles, ampRatio]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    if (mode === 'spectrum' && specData) {
      // Two stacked panes: top causal G(t) on [-1, 14] s, bottom |H(omega)| on [0, 10] rad/s
      const splitY = vw.h * 0.47;
      const topBox = insetBox({ x: 0, y: 6, w: vw.w, h: splitY - 6 }, { l: 54, r: 16, t: 22, b: 38 });
      const botBox = insetBox({ x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 }, { l: 54, r: 16, t: 22, b: 42 });

      // Top pane: G(t) on [-1, 14] s
      const tMin = -1;
      const tMax = 14;
      const yLimG = 0.62;
      const timePlot = makePlot(
        topBox,
        { min: tMin, max: tMax, ticks: [0, 2, 4, 6, 8, 10, 12, 14], label: L.xAxisTime },
        { min: -yLimG, max: yLimG, ticks: [-0.5, 0, 0.5], label: L.yAxisG },
      );
      drawAxes(ctx, timePlot, p, { dir });

      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(L.specTopTitle, topBox.x + topBox.w / 2, topBox.y - 18);
      ctx.restore();

      // Shaded causal region t < 0
      const xZero = timePlot.px(0);
      ctx.save();
      ctx.fillStyle = withAlpha(p.ink2, 0.09);
      ctx.fillRect(topBox.x, topBox.y, Math.max(0, xZero - topBox.x), topBox.h);
      ctx.strokeStyle = withAlpha(p.ink2, 0.42);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topBox.x, timePlot.py(0));
      ctx.lineTo(topBox.x + topBox.w, timePlot.py(0));
      ctx.moveTo(xZero, topBox.y);
      ctx.lineTo(xZero, topBox.y + topBox.h);
      ctx.stroke();
      ctx.restore();

      // Impulse arrow at t = 0
      arrow(ctx, xZero, timePlot.py(0), xZero, timePlot.py(yLimG * 0.82), {
        color: p.hot,
        width: 2.2,
        head: 8,
      });

      drawCurve(ctx, timePlot, (t) => impulseResponse(t, M, K, b), {
        color: p.cold,
        width: 2.2,
        samples: 420,
      });

      // Bottom pane: |H(omega)| on [0, 10] rad/s
      const yMaxH = Math.max(0.25, specData.peakH * 1.18);
      const freqPlot = makePlot(
        botBox,
        { min: 0, max: OMEGA_MAX, ticks: [0, 2, 4, 6, 8, 10], label: L.xAxisFreq },
        { min: 0, max: yMaxH, label: L.yAxisH },
      );
      drawAxes(ctx, freqPlot, p, { dir });

      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(L.specBottomTitle, botBox.x + botBox.w / 2, botBox.y - 18);

      // Vertical resonance marker at omega0 = 4 rad/s
      const xW0 = freqPlot.px(OMEGA0);
      ctx.strokeStyle = withAlpha(p.ink2, 0.42);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(xW0, botBox.y);
      ctx.lineTo(xW0, botBox.y + botBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('ω₀ = 4', xW0 + 4, botBox.y + 4);

      // Analytic |H(omega)| curve
      drawCurve(ctx, freqPlot, (w) => cAbs(frequencyResponse(w, M, K, b)), {
        color: p.hot,
        width: 2.4,
        samples: 400,
      });

      // FFT magnitude points clipped to plot box
      ctx.save();
      ctx.beginPath();
      ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
      ctx.clip();
      ctx.fillStyle = withAlpha(p.cold, 0.85);
      for (const [w, m] of specData.fftPts) {
        ctx.beginPath();
        ctx.arc(freqPlot.px(w), freqPlot.py(m), 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Legend in top-right of spectrum plot
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      const lx = botBox.x + botBox.w - 6;
      const ly = botBox.y + 6;
      ctx.fillStyle = p.hot;
      ctx.fillText(`— ${L.analyticLegend}`, lx, ly);
      ctx.fillStyle = p.cold;
      ctx.fillText(`• ${L.fftLegend}`, lx, ly + 15);
      ctx.restore();
      return;
    }

    // --- Single or Double kick mode: t in [-T0, 6 T0] ---
    const tMin = -T0;
    const tMax = 6 * T0;
    const yLim = mode === 'double' ? 1.08 : 0.62;
    const yTicks = mode === 'double' ? [-1, -0.5, 0, 0.5, 1] : [-0.5, 0, 0.5];
    const box = insetBox({ x: 0, y: 10, w: vw.w, h: vw.h - 10 }, { l: 54, r: 18, t: 22, b: 44 });

    const plot = makePlot(
      box,
      { min: tMin, max: tMax, ticks: [-1, 0, 2, 4, 6, 8], label: L.xAxisTime },
      { min: -yLim, max: yLim, ticks: yTicks, label: mode === 'double' ? L.yAxisX : L.yAxisG },
    );
    drawAxes(ctx, plot, p, { dir });

    // Panel title
    ctx.save();
    ctx.font = `600 11.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(mode === 'double' ? L.doubleTitle : L.singleTitle, box.x + box.w / 2, box.y - 19);
    ctx.restore();

    // Shaded causal region t < 0
    const xZero = plot.px(0);
    const yZero = plot.py(0);
    ctx.save();
    ctx.fillStyle = withAlpha(p.ink2, 0.09);
    ctx.fillRect(box.x, box.y, Math.max(0, xZero - box.x), box.h);

    // Zero axes
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(box.x, yZero);
    ctx.lineTo(box.x + box.w, yZero);
    ctx.moveTo(xZero, box.y);
    ctx.lineTo(xZero, box.y + box.h);
    ctx.stroke();

    // Causal label inside t < 0 region
    const negCenter = box.x + (xZero - box.x) / 2;
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(L.causalTagTop, negCenter, box.y + box.h * 0.24);
    ctx.fillText(L.causalTagBot, negCenter, box.y + box.h * 0.24 + 13);
    ctx.restore();

    // Orange vertical impulse arrow at t = 0
    const arrowTopY = plot.py(yLim * 0.82);
    arrow(ctx, xZero, yZero, xZero, arrowTopY, { color: p.hot, width: 2.5, head: 9 });
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.hot;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('δ(t)', xZero + 4, arrowTopY + 10);
    ctx.restore();

    if (mode === 'double') {
      // Second impulse arrow at t = tau
      const xTau = plot.px(tau);
      if (tau <= tMax) {
        arrow(ctx, xTau, yZero, xTau, arrowTopY, { color: p.hot, width: 2.5, head: 9 });
        ctx.save();
        ctx.font = `600 10.5px ${p.fontUi}`;
        ctx.fillStyle = p.hot;
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText('δ(t−τ)', xTau + 4, arrowTopY + 10);
        ctx.restore();
      }

      // Faint grey individual responses G(t) (starting at t = 0) and G(t - tau) (starting at t = tau)
      const drawCausalG = (tStart: number, dash: number[]) => {
        if (tStart >= tMax) return;
        const steps = 320;
        ctx.save();
        ctx.beginPath();
        ctx.rect(box.x, box.y - 2, box.w, box.h + 4);
        ctx.clip();
        ctx.strokeStyle = withAlpha(p.ink2, 0.52);
        ctx.lineWidth = 1.4;
        ctx.lineJoin = 'round';
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(plot.px(tStart), plot.py(0));
        for (let i = 1; i <= steps; i++) {
          const t = tStart + ((tMax - tStart) * i) / steps;
          ctx.lineTo(plot.px(t), plot.py(impulseResponse(t - tStart, M, K, b)));
        }
        ctx.stroke();
        ctx.restore();
      };
      drawCausalG(0, [4, 3]);
      drawCausalG(tau, [2, 3]);

      // Bold blue total response x(t) = G(t) + G(t - tau)
      drawCurve(
        ctx,
        plot,
        (t) => impulseResponse(t, M, K, b) + impulseResponse(t - tau, M, K, b),
        { color: p.cold, width: 2.5, samples: 440 },
      );

      // Legend in top-right
      ctx.save();
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      const lx = box.x + box.w - 6;
      const ly = box.y + 6;
      ctx.fillStyle = p.cold;
      ctx.fillText(`— ${L.totalLegend}`, lx, ly);
      ctx.fillStyle = p.ink2;
      ctx.fillText(`--- ${L.indivLegend}`, lx, ly + 15);
      ctx.restore();
    } else {
      // Single kick: bold blue G(t)
      drawCurve(ctx, plot, (t) => impulseResponse(t, M, K, b), {
        color: p.cold,
        width: 2.5,
        samples: 420,
      });
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [mode, Q, tauCycles, specData, narrow, props.lang]);

  const stageAspect =
    mode === 'spectrum' ? (narrow ? 0.84 : 1.38) : narrow ? 1.12 : 1.85;

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(mode, Q, tauCycles, ampRatio)}`}
      canvasRef={canvasRef}
      aspect={stageAspect}
      live={live}
      tasks={tasks}
      onReset={() => {
        setMode(base.mode);
        setQ(base.Q);
        setTauCycles(base.tauCycles);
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
              <b class="q">{Q.toFixed(1)}</b>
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
            {L.ratioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{ampRatio.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {L.causalReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{causalNeg.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {MODES.map((m) => (
              <Toggle
                key={m}
                label={L.modeName[m]}
                on={mode === m}
                onChange={() => setMode(m)}
              />
            ))}
          </div>
          <Slider
            label={L.qSlider}
            min={1}
            max={20}
            step={0.5}
            value={Q}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setQ(cleanQ(v, base.Q))}
          />
          {mode === 'double' && (
            <Slider
              label={L.tauSlider}
              min={0.25}
              max={2.0}
              step={0.05}
              value={tauCycles}
              format={(v) => v.toFixed(2)}
              onChange={(v) => setTauCycles(cleanTauCycles(v, base.tauCycles))}
            />
          )}
        </>
      }
    />
  );
}
