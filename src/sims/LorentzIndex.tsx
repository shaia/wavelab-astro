/**
 * Lorentz-oscillator complex refractive index n(omega) and extinction coefficient kappa(omega)
 * (lesson 16.1, figure fig-16-1a).
 *
 * Single-resonance Lorentz dielectric (mu = mu_0, e^{-i omega t} convention):
 *   - chi(omega) = omega_p^2 / (omega_0^2 - omega^2 - i gamma omega)
 *   - n(omega) + i kappa(omega) = sqrt(1 + chi(omega)),  kappa >= 0
 *   - Phase velocity ratio v_p / c = 1 / n(omega).
 *
 * Top panel: real refractive index n(omega) across omega/omega_0 in [0.2, 2.0] with horizontal
 * dashed reference n = 1, softly shaded anomalous-dispersion band (dn/domega < 0), regime labels,
 * live vertical cursor + dot at omegaRatio, and a compact corner regime badge.
 * Bottom panel: extinction coefficient kappa(omega) >= 0 with subtle orange fill under the
 * absorption peak, vertical marker at omega = omega_0, FWHM ~ gamma bracket, and live cursor dot.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { refractiveIndex } from '~/physics/em';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type LorentzIndexTaskId = 'normal-glass-window' | 'anomalous-absorption' | 'xray-above-resonance';

export interface LorentzIndexProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  omegaRatio?: number;
  gammaRatio?: number;
  strength?: number;
  tasks?: LorentzIndexTaskId[];
}

type RegimeId = 'normal' | 'anomalous' | 'above';

const DEFAULT_FIG_ID = 'fig-16-1a';

const W_MIN = 0.2;
const W_MAX = 2.0;
const SAMPLES = 360;

const STEP_PRESETS: Record<string, { omegaRatio: number; gammaRatio: number; strength: number }> = {
  'normal-glass-window': { omegaRatio: 0.6, gammaRatio: 0.15, strength: 0.5 },
  'anomalous-absorption': { omegaRatio: 1.0, gammaRatio: 0.15, strength: 0.5 },
  'xray-above-resonance': { omegaRatio: 1.4, gammaRatio: 0.15, strength: 0.5 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanOmegaRatio = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 20) / 20, 0.2, 1.8) : d;

const cleanGammaRatio = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 20) / 20, 0.05, 0.4) : d;

const cleanStrength = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 0.1, 1.2) : d;

function axisRange(minVal: number, maxVal: number, targetTicks: number): { yMin: number; yMax: number; ticks: number[] } {
  const rawTicks = niceTicks(minVal, maxVal, targetTicks);
  const step = rawTicks.length >= 2 ? rawTicks[1] - rawTicks[0] : Math.max(0.2, maxVal - minVal);
  const yMin = Math.floor(minVal / step + 1e-9) * step;
  const yMax = Math.ceil(maxVal / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let k = Math.round(yMin / step); k * step <= yMax + step * 1e-6; k++) {
    ticks.push(Number((k * step).toPrecision(10)));
  }
  return { yMin: Number(yMin.toPrecision(10)), yMax: Number(yMax.toPrecision(10)), ticks };
}

const TEXT = {
  en: {
    task: {
      'normal-glass-window':
        'Set ω/ω₀ = 0.60 (transparent window below ω₀): verify normal dispersion with n ≈ 1.330, tiny κ ≈ 0.041, and v_p/c ≈ 0.752.',
      'anomalous-absorption':
        'Tune right to ω/ω₀ = 1.00 inside the anomalous-dispersion band: dn/dω < 0 and extinction κ peaks sharply.',
      'xray-above-resonance':
        'Move above the peak to ω/ω₀ = 1.40: refractive index drops below 1 so phase speed exceeds c (v_p/c > 1).',
    } satisfies Record<LorentzIndexTaskId, string>,
    label:
      'Live figure: stacked Lorentz-oscillator curves showing real refractive index n(omega) with normal and anomalous dispersion regions above the extinction coefficient absorption peak kappa(omega).',
    omegaSlider: 'frequency ratio ω / ω₀',
    gammaSlider: 'damping γ / ω₀',
    strengthSlider: 'oscillator strength ω_p² / ω₀²',
    reset: 'Reset',
    nReadout: 'refractive index n',
    kappaReadout: 'extinction κ',
    vpReadout: 'phase speed v_p / c',
    topTitle: (w: number, g: number, s: number) =>
      `Lorentz index n(ω): ω/ω₀ = ${w.toFixed(2)}, γ/ω₀ = ${g.toFixed(2)}, ω_p²/ω₀² = ${s.toFixed(2)}`,
    botTitle: 'Absorption band κ(ω) — peak near ω₀ (at ω₀ for dilute media), width ~ γ',
    xAxis: 'frequency ratio ω / ω₀',
    nYAxis: 'n(ω)',
    kYAxis: 'κ(ω)',
    regionNormal: 'Normal',
    regionAnomalous: 'Anomalous',
    regionAbove: 'Normal (n < 1)',
    regionAboveNarrow: 'n < 1',
    fwhmTag: 'FWHM ≈ γ',
    omega0Tag: 'ω = ω₀',
    badge: {
      normal: 'Normal dispersion (n > 1)',
      anomalous: 'Anomalous (dn/dω < 0, strong absorption)',
      above: 'Above peak (n < 1, v_p > c)',
    } satisfies Record<RegimeId, string>,
    badgeNarrow: {
      normal: 'Normal (n > 1)',
      anomalous: 'Anomalous (dn/dω < 0)',
      above: 'n < 1 (v_p > c)',
    } satisfies Record<RegimeId, string>,
    describe: (w: number, n: number, k: number, vp: number, regime: RegimeId) =>
      `At ω/ω₀ = ${w.toFixed(2)} (${regime} regime): refractive index n = ${n.toFixed(3)}, extinction κ = ${k.toFixed(3)}, phase speed v_p/c = ${vp.toFixed(3)}.`,
  },
  he: {
    task: {
      'normal-glass-window': `כוונו ל־${iso('ω/ω₀ = 0.60')} (חלון שקוף מתחת ל־${iso('ω₀')}): ודאו נפיצה רגילה עם ${iso('n ≈ 1.330')}, מקדם הכחדה זעיר ${iso('κ ≈ 0.041')} ומהירות פאזה ${iso('v_p/c ≈ 0.752')}.`,
      'anomalous-absorption': `כוונו ל־${iso('ω/ω₀ = 1.00')} בלב תחום הנפיצה האנומלית: ${iso('dn/dω < 0')} ומקדם ההכחדה ${iso('κ')} מגיע לשיא חד.`,
      'xray-above-resonance': `עברו מעל שיא הבליעה ל־${iso('ω/ω₀ = 1.40')}: מקדם השבירה יורד מתחת ל־${iso('1')} ולכן מהירות הפאזה עוברת את ${iso('c')} (${iso('v_p/c > 1')}).`,
    } satisfies Record<LorentzIndexTaskId, string>,
    label: `איור חי: שני גרפים של מודל לורנץ — מקדם השבירה ${iso('n(ω)')} עם תחומי נפיצה רגילה ואנומלית מעל עקומת מקדם ההכחדה ${iso('κ(ω)')}.`,
    omegaSlider: `יחס תדירויות ${iso('ω / ω₀')}`,
    gammaSlider: `ריסון ${iso('γ / ω₀')}`,
    strengthSlider: `חוזק מתנד ${iso('ω_p² / ω₀²')}`,
    reset: 'איפוס',
    nReadout: `מקדם שבירה ${iso('n')}`,
    kappaReadout: `מקדם הכחדה ${iso('κ')}`,
    vpReadout: `מהירות פאזה ${iso('v_p / c')}`,
    topTitle: (w: number, g: number, s: number) =>
      `מקדם שבירה של לורנץ ${iso('n(ω)')}: ${iso(`ω/ω₀ = ${w.toFixed(2)}`)}, ${iso(`γ/ω₀ = ${g.toFixed(2)}`)}, ${iso(`ω_p²/ω₀² = ${s.toFixed(2)}`)}`,
    botTitle: `פס הבליעה ${iso('κ(ω)')} — שיא סביב ${iso('ω₀')} (ב־${iso('ω₀')} בגבול הדליל), רוחב ${iso('~ γ')}`,
    xAxis: `יחס תדירויות ${iso('ω / ω₀')}`,
    nYAxis: iso('n(ω)'),
    kYAxis: iso('κ(ω)'),
    regionNormal: 'נפיצה רגילה',
    regionAnomalous: 'נפיצה אנומלית',
    regionAbove: `נפיצה רגילה (${iso('n < 1')})`,
    regionAboveNarrow: iso('n < 1'),
    fwhmTag: `רוחב ${iso('≈ γ')}`,
    omega0Tag: iso('ω = ω₀'),
    badge: {
      normal: `נפיצה רגילה (${iso('n > 1')})`,
      anomalous: `נפיצה אנומלית (${iso('dn/dω < 0')}, בליעה חזקה)`,
      above: `מעל ${iso('ω₀')} (${iso('n < 1')}, ${iso('v_p > c')})`,
    } satisfies Record<RegimeId, string>,
    badgeNarrow: {
      normal: `נפיצה רגילה (${iso('n > 1')})`,
      anomalous: `נפיצה אנומלית (${iso('dn/dω < 0')})`,
      above: `${iso('n < 1')} (${iso('v_p > c')})`,
    } satisfies Record<RegimeId, string>,
    describe: (w: number, n: number, k: number, vp: number, regime: RegimeId) => {
      const regText =
        regime === 'normal'
          ? 'נפיצה רגילה'
          : regime === 'anomalous'
            ? 'נפיצה אנומלית'
            : `מעל התדירות העצמית (${iso('n < 1')})`;
      return `ב־${iso(`ω/ω₀ = ${w.toFixed(2)}`)} (${regText}): מקדם שבירה ${iso(`n = ${n.toFixed(3)}`)}, מקדם הכחדה ${iso(`κ = ${k.toFixed(3)}`)}, מהירות פאזה ${iso(`v_p/c = ${vp.toFixed(3)}`)}.`;
    },
  },
} satisfies Record<Lang, unknown>;

export default function LorentzIndex(props: LorentzIndexProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    omegaRatio: cleanOmegaRatio(props.omegaRatio, 0.6),
    gammaRatio: cleanGammaRatio(props.gammaRatio, 0.15),
    strength: cleanStrength(props.strength, 0.5),
  };

  const [omegaRatio, setOmegaRatio] = useState<number>(base.omegaRatio);
  const [gammaRatio, setGammaRatio] = useState<number>(base.gammaRatio);
  const [strength, setStrength] = useState<number>(base.strength);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is LorentzIndexTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextW = typeof st.omegaRatio === 'number' ? cleanOmegaRatio(st.omegaRatio, base.omegaRatio) : preset?.omegaRatio;
        const nextG = typeof st.gammaRatio === 'number' ? cleanGammaRatio(st.gammaRatio, base.gammaRatio) : preset?.gammaRatio;
        const nextS = typeof st.strength === 'number' ? cleanStrength(st.strength, base.strength) : preset?.strength;
        if (nextW !== undefined) setOmegaRatio(nextW);
        if (nextG !== undefined) setGammaRatio(nextG);
        if (nextS !== undefined) setStrength(nextS);
      }),
    [figId],
  );

  // Precompute the sweep curve across [0.2, 2.0] whenever gammaRatio or strength changes
  const sweep = useMemo(() => {
    const ws = new Float64Array(SAMPLES + 1);
    const ns = new Float64Array(SAMPLES + 1);
    const ks = new Float64Array(SAMPLES + 1);

    let nMin = Infinity;
    let nMax = -Infinity;
    let kMax = 0;
    let kPeakIdx = 0;

    for (let i = 0; i <= SAMPLES; i++) {
      const w = W_MIN + (i / SAMPLES) * (W_MAX - W_MIN);
      const res = refractiveIndex(w, 1.0, gammaRatio, strength);
      ws[i] = w;
      ns[i] = res.n;
      ks[i] = res.kappa;
      if (res.n < nMin) nMin = res.n;
      if (res.n > nMax) nMax = res.n;
      if (res.kappa > kMax) {
        kMax = res.kappa;
        kPeakIdx = i;
      }
    }

    // Locate contiguous anomalous-dispersion band (dn/domega < 0) around omega = 1.0
    const centerIdx = Math.round(((1.0 - W_MIN) / (W_MAX - W_MIN)) * SAMPLES);
    let anomStartIdx = centerIdx;
    let anomEndIdx = centerIdx;
    // Find nearest point around 1.0 with negative slope
    let seedIdx = centerIdx;
    for (let offset = 0; offset < SAMPLES / 2; offset++) {
      const iL = Math.max(1, centerIdx - offset);
      const iR = Math.min(SAMPLES - 1, centerIdx + offset);
      if (ns[iL] < ns[iL - 1]) {
        seedIdx = iL;
        break;
      }
      if (ns[iR] < ns[iR - 1]) {
        seedIdx = iR;
        break;
      }
    }
    anomStartIdx = seedIdx;
    while (anomStartIdx > 0 && ns[anomStartIdx] <= ns[anomStartIdx - 1]) {
      anomStartIdx--;
    }
    anomEndIdx = seedIdx;
    while (anomEndIdx < SAMPLES && ns[anomEndIdx + 1] <= ns[anomEndIdx]) {
      anomEndIdx++;
    }

    // Locate FWHM crossings of kappa(omega) around kPeakIdx
    const halfK = 0.5 * kMax;
    let fwhmLo = ws[kPeakIdx];
    for (let i = kPeakIdx; i > 0; i--) {
      if (ks[i - 1] <= halfK) {
        const frac = (halfK - ks[i - 1]) / Math.max(1e-12, ks[i] - ks[i - 1]);
        fwhmLo = ws[i - 1] + frac * (ws[i] - ws[i - 1]);
        break;
      }
    }
    let fwhmHi = ws[kPeakIdx];
    for (let i = kPeakIdx; i < SAMPLES; i++) {
      if (ks[i + 1] <= halfK) {
        const frac = (halfK - ks[i + 1]) / Math.max(1e-12, ks[i] - ks[i + 1]);
        fwhmHi = ws[i + 1] - frac * (ws[i + 1] - ws[i]);
        break;
      }
    }

    return {
      ws,
      ns,
      ks,
      nMin,
      nMax,
      kMax,
      halfK,
      anomLo: ws[anomStartIdx],
      anomHi: ws[anomEndIdx],
      fwhmLo,
      fwhmHi,
    };
  }, [gammaRatio, strength]);

  const current = useMemo(() => {
    const res = refractiveIndex(omegaRatio, 1.0, gammaRatio, strength);
    const vpOverC = res.n > 1e-9 ? 1 / res.n : Infinity;
    const dw = 1e-3;
    const nPlus = refractiveIndex(omegaRatio + dw, 1.0, gammaRatio, strength).n;
    const nMinus = refractiveIndex(Math.max(0.01, omegaRatio - dw), 1.0, gammaRatio, strength).n;
    const dndw = (nPlus - nMinus) / (2 * dw);
    const regime: RegimeId = dndw < -1e-4 ? 'anomalous' : res.n < 1.0 ? 'above' : 'normal';
    return {
      n: res.n,
      kappa: res.kappa,
      vpOverC,
      dndw,
      regime,
    };
  }, [omegaRatio, gammaRatio, strength]);

  useEffect(() => {
    setLive(L.describe(omegaRatio, current.n, current.kappa, current.vpOverC, current.regime));
    const t = props.tasks;
    if (t?.includes('normal-glass-window') && Math.abs(omegaRatio - 0.6) < 0.06 && current.regime === 'normal') {
      markTask(`${figId}:normal-glass-window`);
    }
    if (t?.includes('anomalous-absorption') && current.regime === 'anomalous' && Math.abs(omegaRatio - 1.0) <= 0.08) {
      markTask(`${figId}:anomalous-absorption`);
    }
    if (t?.includes('xray-above-resonance') && current.n < 1.0 && omegaRatio >= 1.35) {
      markTask(`${figId}:xray-above-resonance`);
    }
  }, [omegaRatio, current.n, current.kappa, current.vpOverC, current.regime, figId]);

  const handleReset = () => {
    setOmegaRatio(base.omegaRatio);
    setGammaRatio(base.gammaRatio);
    setStrength(base.strength);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const splitY = vw.h * 0.54;
    const leftPad = narrow ? 44 : 50;
    const rightPad = 14;

    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: rightPad, t: 24, b: 18 });
    const botBox = insetBox({ x: 0, y: splitY + 2, w: vw.w, h: vw.h - splitY - 2 }, { l: leftPad, r: rightPad, t: 20, b: 38 });

    const xTicks = narrow ? [0.2, 0.6, 1.0, 1.4, 1.8] : [0.2, 0.5, 0.8, 1.0, 1.2, 1.5, 1.8, 2.0];

    // ==================== 1. TOP PANEL: n(omega) ====================
    const nRange = axisRange(
      Math.max(0, Math.min(0.65, sweep.nMin - 0.12)),
      Math.max(1.5, sweep.nMax + (sweep.nMax - sweep.nMin) * 0.16),
      narrow ? 4 : 5,
    );

    const topPlot = makePlot(
      topBox,
      {
        min: W_MIN,
        max: W_MAX,
        ticks: xTicks,
        format: () => '', // shared x-axis numbers shown on bottom panel
      },
      {
        min: nRange.yMin,
        max: nRange.yMax,
        ticks: nRange.ticks,
        format: (v) => v.toFixed(1),
        label: L.nYAxis,
      },
    );
    drawAxes(ctx, topPlot, p, { dir });

    // Top title (keep clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(omegaRatio, gammaRatio, strength), 12, 10, Math.max(80, vw.w - 104));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x, topBox.y - 2, topBox.w, topBox.h + 4);
    ctx.clip();

    // Shaded anomalous-dispersion band (dn/domega < 0)
    const anomX1 = topPlot.px(sweep.anomLo);
    const anomX2 = topPlot.px(sweep.anomHi);
    ctx.fillStyle = withAlpha(p.heat, 0.14);
    ctx.fillRect(anomX1, topBox.y, Math.max(2, anomX2 - anomX1), topBox.h);

    // Subtle boundary lines for anomalous band
    ctx.strokeStyle = withAlpha(p.heat, 0.34);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(anomX1, topBox.y);
    ctx.lineTo(anomX1, topBox.y + topBox.h);
    ctx.moveTo(anomX2, topBox.y);
    ctx.lineTo(anomX2, topBox.y + topBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Horizontal dashed reference n = 1
    const yOnePx = topPlot.py(1.0);
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(topBox.x, yOnePx);
    ctx.lineTo(topBox.x + topBox.w, yOnePx);
    ctx.stroke();
    ctx.setLineDash([]);

    // Label "n = 1" on left side of dashed reference
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.ink2;
    ctx.fillText('n = 1', topBox.x + 5, yOnePx - 3);

    // Compact regime badge geometry (top-right corner of top panel)
    const badgeText = narrow ? L.badgeNarrow[current.regime] : L.badge[current.regime];
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    const textW = ctx.measureText(badgeText).width;
    const badgePadX = 7;
    const badgeH = 19;
    const badgeW = Math.min(topBox.w * 0.56, textW + badgePadX * 2);
    const badgeX = topBox.x + topBox.w - badgeW - 6;
    const badgeY = topBox.y + 5;

    // Region labels: Normal | Anomalous | Normal (n < 1)
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    const leftMidX = (topBox.x + anomX1) * 0.5;
    if (anomX1 - topBox.x > 46) {
      ctx.fillStyle = p.cold;
      ctx.fillText(L.regionNormal, leftMidX, topBox.y + topBox.h - 4, anomX1 - topBox.x - 8);
    }

    const anomMidX = (anomX1 + anomX2) * 0.5;
    const anomLabelX = clamp(anomMidX, topBox.x + 40, topBox.x + topBox.w - 40);
    const anomLabelW = ctx.measureText(L.regionAnomalous).width;
    const anomLabelY = anomLabelX + anomLabelW * 0.5 + 6 > badgeX ? badgeY + badgeH + 4 : topBox.y + 4;
    ctx.fillStyle = p.heat;
    ctx.textBaseline = 'top';
    ctx.fillText(L.regionAnomalous, anomLabelX, anomLabelY);

    const rightMidX = (anomX2 + topBox.x + topBox.w) * 0.5;
    if (topBox.x + topBox.w - anomX2 > 54) {
      ctx.fillStyle = p.work;
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        narrow ? L.regionAboveNarrow : L.regionAbove,
        rightMidX,
        topBox.y + topBox.h - 4,
        topBox.x + topBox.w - anomX2 - 8,
      );
    }

    // Solid blue n(omega) curve
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= SAMPLES; i++) {
      const sx = topPlot.px(sweep.ws[i]);
      const sy = topPlot.py(sweep.ns[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Vertical dashed cursor & solid dot at omegaRatio
    const curXTop = topPlot.px(omegaRatio);
    const curYTop = topPlot.py(current.n);
    const cursorColor = current.regime === 'anomalous' ? p.heat : current.regime === 'above' ? p.work : p.cold;

    ctx.strokeStyle = withAlpha(cursorColor, 0.72);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(curXTop, topBox.y);
    ctx.lineTo(curXTop, topBox.y + topBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Glow + solid dot on n(omega)
    const haloTop = ctx.createRadialGradient(curXTop, curYTop, 2, curXTop, curYTop, 11);
    haloTop.addColorStop(0, withAlpha(cursorColor, 0.42));
    haloTop.addColorStop(1, withAlpha(cursorColor, 0));
    ctx.fillStyle = haloTop;
    ctx.beginPath();
    ctx.arc(curXTop, curYTop, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = cursorColor;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(curXTop, curYTop, 5.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Draw compact regime badge on top of curves
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = withAlpha(p.paper, 0.9);
    ctx.strokeStyle = withAlpha(cursorColor, 0.65);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = cursorColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, badgeX + badgeW * 0.5, badgeY + badgeH * 0.5 + 0.5, badgeW - 8);
    ctx.restore();

    // ==================== 2. BOTTOM PANEL: kappa(omega) ====================
    const kRange = axisRange(0, Math.max(0.4, sweep.kMax * 1.18), narrow ? 3 : 4);
    const botPlot = makePlot(
      botBox,
      {
        min: W_MIN,
        max: W_MAX,
        ticks: xTicks,
        format: (v) => v.toFixed(1),
        label: L.xAxis,
      },
      {
        min: 0,
        max: kRange.yMax,
        ticks: kRange.ticks,
        format: (v) => (Math.abs(v) < 1e-9 ? '0' : v.toFixed(1)),
        label: L.kYAxis,
      },
    );
    drawAxes(ctx, botPlot, p, { dir });

    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 16, Math.max(80, botBox.w - 4));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Subtle fill under kappa(omega) peak
    const yZeroK = botPlot.py(0);
    ctx.fillStyle = withAlpha(p.heat, 0.18);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(W_MIN), yZeroK);
    for (let i = 0; i <= SAMPLES; i++) {
      ctx.lineTo(botPlot.px(sweep.ws[i]), botPlot.py(sweep.ks[i]));
    }
    ctx.lineTo(botPlot.px(W_MAX), yZeroK);
    ctx.closePath();
    ctx.fill();

    // Resonance / natural frequency marker omega = omega_0
    const xResPx = botPlot.px(1.0);
    ctx.strokeStyle = withAlpha(p.ink2, 0.48);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(xResPx, botBox.y);
    ctx.lineTo(xResPx, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.omega0Tag, xResPx + 5, botBox.y + 4);

    // FWHM ~ gamma horizontal indicator at half-maximum of kappa(omega)
    const xFwhm1 = botPlot.px(sweep.fwhmLo);
    const xFwhm2 = botPlot.px(sweep.fwhmHi);
    const yHalfPx = botPlot.py(sweep.halfK);
    if (xFwhm2 - xFwhm1 > 8) {
      ctx.strokeStyle = withAlpha(p.ink, 0.72);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(xFwhm1, yHalfPx);
      ctx.lineTo(xFwhm2, yHalfPx);
      ctx.moveTo(xFwhm1, yHalfPx - 4);
      ctx.lineTo(xFwhm1, yHalfPx + 4);
      ctx.moveTo(xFwhm2, yHalfPx - 4);
      ctx.lineTo(xFwhm2, yHalfPx + 4);
      ctx.stroke();

      ctx.font = `600 9.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = p.ink;
      ctx.fillText(L.fwhmTag, xFwhm2 + 6, yHalfPx);
    }

    // Solid orange kappa(omega) curve
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= SAMPLES; i++) {
      const sx = botPlot.px(sweep.ws[i]);
      const sy = botPlot.py(sweep.ks[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Vertical dashed cursor & solid dot at omegaRatio
    const curXBot = botPlot.px(omegaRatio);
    const curYBot = botPlot.py(current.kappa);
    ctx.strokeStyle = withAlpha(cursorColor, 0.72);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(curXBot, botBox.y);
    ctx.lineTo(curXBot, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = p.heat;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(curXBot, curYBot, 5.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [omegaRatio, gammaRatio, strength, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(omegaRatio, current.n, current.kappa, current.vpOverC, current.regime)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.82 : 1.38}
      live={live}
      tasks={tasks}
      onReset={handleReset}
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
            {L.nReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{current.n.toFixed(3)}</b>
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
                background: 'var(--heat)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.kappaReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{current.kappa.toFixed(3)}</b>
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
            {L.vpReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{current.vpOverC.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            <button type="button" class="toggle" onClick={handleReset}>
              ↺ {L.reset}
            </button>
          </div>
          <Slider
            label={L.omegaSlider}
            min={0.2}
            max={1.8}
            step={0.05}
            value={omegaRatio}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setOmegaRatio(cleanOmegaRatio(v, base.omegaRatio))}
          />
          <Slider
            label={L.gammaSlider}
            min={0.05}
            max={0.4}
            step={0.05}
            value={gammaRatio}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setGammaRatio(cleanGammaRatio(v, base.gammaRatio))}
          />
          <Slider
            label={L.strengthSlider}
            min={0.1}
            max={1.2}
            step={0.1}
            value={strength}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setStrength(cleanStrength(v, base.strength))}
          />
        </>
      }
    />
  );
}
