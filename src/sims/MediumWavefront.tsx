/**
 * Light entering a transparent or absorbing glass medium: frequency continuity (f_in = f_out),
 * wavelength compression (lambda = lambda_0 / n), Beer-Lambert decay (kappa > 0), and
 * Sellmeier dispersion n(lambda) vs group index n_g(lambda) (lesson 16.1, figure fig-16-1b).
 *
 * Physics from ~/physics/em:
 *   - n(lambda) = sellmeier(lambda_um, mat.b, mat.c) for BK7, fused silica, and SF11.
 *   - n_g(lambda) = groupIndexFromLambda(lambda_um, n) = n - lambda dn/dlambda > n in normal dispersion.
 *   - Boundary phase matching at x = 0 guarantees f_in / f_out = 1.000 identically while wavelength
 *     compresses to lambda = lambda_0 / n and field amplitude decays as exp(-2 pi kappa x / lambda_0).
 *
 * Top panel: vacuum (x < 0) meeting optical glass (x > 0) with spectral-colored traveling E(x, t),
 * wavefront crest lines, twin phase-locked crest-counter probes A (at -lambda_0) and B (at +lambda_0/n),
 * and dashed Beer-Lambert 1/e field envelope when kappa > 0.
 * Bottom panel: Sellmeier dispersion curves n(lambda) (solid blue) and n_g(lambda) (dashed orange)
 * across 400..700 nm with a subtle visible-spectrum strip and live spectral cursor at lambda_0.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  groupIndexFromLambda,
  SELLMEIER_MATERIALS,
  sellmeier,
  type SellmeierMaterial,
} from '~/physics/em';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type GlassId = SellmeierMaterial['id'];
export type MediumWavefrontTaskId = 'crest-counter-bk7' | 'blue-vs-red-sf11' | 'absorbing-medium';

export interface MediumWavefrontProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  material?: GlassId;
  lambdaNm?: number;
  kappa?: number;
  tasks?: MediumWavefrontTaskId[];
}

const DEFAULT_FIG_ID = 'fig-16-1b';

const GLASS_IDS: readonly GlassId[] = ['bk7', 'silica', 'sf11'];

const STEP_PRESETS: Record<string, { material: GlassId; lambdaNm: number; kappa: number }> = {
  'crest-counter-bk7': { material: 'bk7', lambdaNm: 550, kappa: 0 },
  'blue-vs-red-sf11': { material: 'sf11', lambdaNm: 450, kappa: 0 },
  'absorbing-medium': { material: 'bk7', lambdaNm: 550, kappa: 0.09 },
};

const X_HALF_NM = 1800; // stage spans [-1800, +1800] nm around interface x = 0
const LAMBDA_MIN = 400;
const LAMBDA_MAX = 700;
const WAVE_SAMPLES = 280;
const DISP_SAMPLES = 150;
const BASE_FREQ_HZ = 0.52; // visual cycles/s at 550 nm

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanMaterial = (v: unknown, d: GlassId): GlassId =>
  v === 'bk7' || v === 'silica' || v === 'sf11' ? v : d;

const cleanLambdaNm = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / 10) * 10, LAMBDA_MIN, LAMBDA_MAX) : d;

const cleanKappa = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / 0.03) * 0.03, 0, 0.15) : d;

/** Readable visible-spectrum RGB for lambda in [400, 700] nm, calibrated for both light & dark paper. */
const SPECTRUM_STOPS: readonly (readonly [number, number, number, number])[] = [
  [400, 124, 58, 237], // violet
  [445, 59, 86, 230], // indigo-blue
  [475, 29, 118, 224], // blue
  [505, 13, 148, 136], // teal-cyan
  [540, 22, 163, 74], // green
  [575, 180, 132, 10], // yellow-gold (legible on light paper)
  [605, 234, 88, 12], // orange
  [650, 220, 38, 38], // red
  [700, 175, 24, 42], // deep red
];

function wavelengthToRgb(lambdaNm: number): string {
  const l = clamp(lambdaNm, LAMBDA_MIN, LAMBDA_MAX);
  for (let i = 0; i < SPECTRUM_STOPS.length - 1; i++) {
    const [l0, r0, g0, b0] = SPECTRUM_STOPS[i];
    const [l1, r1, g1, b1] = SPECTRUM_STOPS[i + 1];
    if (l <= l1) {
      const f = (l - l0) / Math.max(1e-6, l1 - l0);
      const r = Math.round(r0 + (r1 - r0) * f);
      const g = Math.round(g0 + (g1 - g0) * f);
      const b = Math.round(b0 + (b1 - b0) * f);
      return `rgb(${r}, ${g}, ${b})`;
    }
  }
  return 'rgb(175, 24, 42)';
}

function niceYRange(minVal: number, maxVal: number, targetTicks: number): { yMin: number; yMax: number; ticks: number[]; decimals: number } {
  const span = Math.max(0.02, maxVal - minVal);
  const padLo = minVal - span * 0.14;
  const padHi = maxVal + span * 0.18;
  const rawTicks = niceTicks(padLo, padHi, targetTicks);
  const step = rawTicks.length >= 2 ? rawTicks[1] - rawTicks[0] : span / Math.max(2, targetTicks);
  const yMin = Math.floor(padLo / step + 1e-9) * step;
  const yMax = Math.ceil(padHi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let k = Math.round(yMin / step); k * step <= yMax + step * 1e-6; k++) {
    ticks.push(Number((k * step).toPrecision(10)));
  }
  const decimals = step < 0.015 ? 3 : step < 0.15 ? 2 : 1;
  return { yMin: Number(yMin.toPrecision(10)), yMax: Number(yMax.toPrecision(10)), ticks, decimals };
}

const TEXT = {
  en: {
    task: {
      'crest-counter-bk7':
        'In BK7 at λ₀ = 550 nm (κ = 0), watch probes A and B count crests in exact lockstep (f_in/f_out = 1.000) while λ shrinks to 362.2 nm.',
      'blue-vs-red-sf11':
        'Switch to dense flint SF11 at λ₀ = 450 nm: blue light sees a higher refractive index and larger group index n_g > n than red light.',
      'absorbing-medium':
        'Raise extinction κ to 0.09 in BK7 at 550 nm: the wave keeps the same frequency and wavelength inside glass while its envelope decays exponentially.',
    } satisfies Record<MediumWavefrontTaskId, string>,
    label:
      'Live figure: light wave crossing from vacuum into optical glass with synchronized twin crest-counter probes proving constant frequency while wavelength shrinks by 1/n, above a Sellmeier dispersion curve of n(lambda) and group index n_g(lambda).',
    glass: {
      bk7: 'BK7',
      silica: 'Fused silica',
      sf11: 'SF11',
    } satisfies Record<GlassId, string>,
    lambdaSlider: 'vacuum wavelength λ₀ (nm)',
    kappaSlider: 'extinction κ',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    freqReadout: 'frequency ratio f_in / f_out',
    nReadout: 'refractive index n',
    ngReadout: 'group index n_g',
    lamReadout: 'wavelength in medium λ',
    nmUnit: 'nm',
    topTitle: (matName: string, lam0: number, n: number, k: number) =>
      k > 0
        ? `Vacuum → ${matName}: λ₀ = ${lam0} nm, n = ${n.toFixed(4)}, κ = ${k.toFixed(2)} (exponential decay)`
        : `Vacuum → ${matName}: λ₀ = ${lam0} nm, λ = ${(lam0 / n).toFixed(1)} nm (same f, shorter λ)`,
    vacuumTag: 'Vacuum (n = 1)',
    mediumTag: (matName: string, n: number) => `${matName} (n = ${n.toFixed(3)})`,
    probeATag: (count: number) => `Probe A: ${count}`,
    probeBTag: (count: number) => `Probe B: ${count}`,
    envTag: '1/e field',
    botTitle: (matName: string) => `Sellmeier normal dispersion (${matName}): n_g(λ) > n(λ)`,
    botXAxis: 'vacuum wavelength λ₀ (nm)',
    botYAxis: 'index',
    nLegend: 'n(λ)',
    ngLegend: 'n_g(λ)',
    describe: (matName: string, lam0: number, n: number, ng: number, lamMed: number, k: number) =>
      `${matName} at λ₀ = ${lam0} nm (κ = ${k.toFixed(2)}): f_in/f_out = 1.000, refractive index n = ${n.toFixed(4)}, group index n_g = ${ng.toFixed(4)}, wavelength in medium λ = ${lamMed.toFixed(1)} nm.`,
  },
  he: {
    task: {
      'crest-counter-bk7': `בזכוכית ${iso('BK7')} ב־${iso('λ₀ = 550 nm')} (${iso('κ = 0')}), עקבו אחר גלאים ${iso('A')} ו־${iso('B')} שמונים שיאים בתיאום מושלם (${iso('f_in/f_out = 1.000')}) בעוד אורך הגל מתקצר ל־${iso('362.2 nm')}.`,
      'blue-vs-red-sf11': `עברו לזכוכית ${iso('SF11')} ב־${iso('λ₀ = 450 nm')}: אור כחול חווה מקדם שבירה גבוה יותר ומקדם שבירה קבוצתי ${iso('n_g > n')} גדול יותר מאור אדום.`,
      'absorbing-medium': `העלו את מקדם ההכחדה ${iso('κ')} ל־${iso('0.09')} ב־${iso('BK7')} ב־${iso('550 nm')}: התדירות ואורך הגל נשמרים בעוד מעטפת השדה דועכת מעריכית.`,
    } satisfies Record<MediumWavefrontTaskId, string>,
    label: `איור חי: גל אור העובר מריק לתוך זכוכית אופטית עם שני גלאי שיאים מסונכרנים המדגימים שימור תדירות לצד קיצור אורך הגל פי ${iso('n')}, מעל עקומת נפיצה רגילה של ${iso('n(λ)')} ומקדם שבירה קבוצתי ${iso('n_g(λ)')}.`,
    glass: {
      bk7: iso('BK7'),
      silica: 'סיליקה מותכת',
      sf11: iso('SF11'),
    } satisfies Record<GlassId, string>,
    lambdaSlider: `אורך גל בריק ${iso('λ₀ (nm)')}`,
    kappaSlider: `מקדם הכחדה ${iso('κ')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    freqReadout: `יחס תדירויות ${iso('f_in / f_out')}`,
    nReadout: `מקדם שבירה ${iso('n')}`,
    ngReadout: `מקדם שבירה קבוצתי ${iso('n_g')}`,
    lamReadout: `אורך גל בתווך ${iso('λ')}`,
    nmUnit: iso('nm'),
    topTitle: (matName: string, lam0: number, n: number, k: number) =>
      k > 0
        ? `ריק ← ${matName}: ${iso(`λ₀ = ${lam0} nm`)}, ${iso(`n = ${n.toFixed(4)}`)}, ${iso(`κ = ${k.toFixed(2)}`)} (דעיכה מעריכית)`
        : `ריק ← ${matName}: ${iso(`λ₀ = ${lam0} nm`)}, ${iso(`λ = ${(lam0 / n).toFixed(1)} nm`)} (אותה תדירות, אורך גל קצר יותר)`,
    vacuumTag: `ריק (${iso('n = 1')})`,
    mediumTag: (matName: string, n: number) => `${matName} (${iso(`n = ${n.toFixed(3)}`)})`,
    probeATag: (count: number) => `גלאי ${iso('A')}: ${iso(String(count))}`,
    probeBTag: (count: number) => `גלאי ${iso('B')}: ${iso(String(count))}`,
    envTag: `דעיכת ${iso('1/e')}`,
    botTitle: (matName: string) => `נפיצה רגילה (${matName}): ${iso('n_g(λ) > n(λ)')}`,
    botXAxis: `אורך גל בריק ${iso('λ₀ (nm)')}`,
    botYAxis: 'מקדם שבירה',
    nLegend: iso('n(λ)'),
    ngLegend: iso('n_g(λ)'),
    describe: (matName: string, lam0: number, n: number, ng: number, lamMed: number, k: number) =>
      `${matName} ב־${iso(`λ₀ = ${lam0} nm`)} (${iso(`κ = ${k.toFixed(2)}`)}): יחס תדירויות ${iso('1.000')}, מקדם שבירה ${iso(`n = ${n.toFixed(4)}`)}, מקדם שבירה קבוצתי ${iso(`n_g = ${ng.toFixed(4)}`)}, אורך גל בתווך ${iso(`${lamMed.toFixed(1)} nm`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function MediumWavefront(props: MediumWavefrontProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    material: cleanMaterial(props.material, 'bk7'),
    lambdaNm: cleanLambdaNm(props.lambdaNm, 550),
    kappa: cleanKappa(props.kappa, 0),
  };

  const [material, setMaterial] = useState<GlassId>(base.material);
  const [lambdaNm, setLambdaNm] = useState<number>(base.lambdaNm);
  const [kappa, setKappa] = useState<number>(base.kappa);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const phaseRef = useRef<number>(0.35);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is MediumWavefrontTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextMat = typeof st.material === 'string' ? cleanMaterial(st.material, base.material) : preset?.material;
        const nextLam = typeof st.lambdaNm === 'number' ? cleanLambdaNm(st.lambdaNm, base.lambdaNm) : preset?.lambdaNm;
        const nextKap = typeof st.kappa === 'number' ? cleanKappa(st.kappa, base.kappa) : preset?.kappa;
        if (nextMat !== undefined) setMaterial(nextMat);
        if (nextLam !== undefined) setLambdaNm(nextLam);
        if (nextKap !== undefined) setKappa(nextKap);
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  // Precompute Sellmeier n(lambda) and group index n_g(lambda) curves for active glass
  const dispersion = useMemo(() => {
    const mat = SELLMEIER_MATERIALS[material];
    const nOfUm = (lUm: number) => sellmeier(lUm, mat.b, mat.c);
    const lams = new Float64Array(DISP_SAMPLES + 1);
    const ns = new Float64Array(DISP_SAMPLES + 1);
    const ngs = new Float64Array(DISP_SAMPLES + 1);
    let yMin = Infinity;
    let yMax = -Infinity;

    for (let i = 0; i <= DISP_SAMPLES; i++) {
      const lam = LAMBDA_MIN + (i / DISP_SAMPLES) * (LAMBDA_MAX - LAMBDA_MIN);
      const lamUm = lam / 1000;
      const nv = nOfUm(lamUm);
      const ngv = groupIndexFromLambda(lamUm, nOfUm);
      lams[i] = lam;
      ns[i] = nv;
      ngs[i] = ngv;
      if (nv < yMin) yMin = nv;
      if (ngv > yMax) yMax = ngv;
    }

    return { lams, ns, ngs, yMin, yMax };
  }, [material]);

  const model = useMemo(() => {
    const mat = SELLMEIER_MATERIALS[material];
    const lamUm = lambdaNm / 1000;
    const nOfUm = (lUm: number) => sellmeier(lUm, mat.b, mat.c);
    const n = nOfUm(lamUm);
    const ng = groupIndexFromLambda(lamUm, nOfUm);
    const lamMedNm = lambdaNm / n;
    const spectralColor = wavelengthToRgb(lambdaNm);
    // 1/e field amplitude decay length x_{1/e} = lambda_0 / (2 pi kappa) [nm]
    const fieldDecayNm = kappa > 1e-6 ? lambdaNm / (2 * Math.PI * kappa) : Infinity;
    return {
      n,
      ng,
      lamMedNm,
      spectralColor,
      fieldDecayNm,
    };
  }, [material, lambdaNm, kappa]);

  useEffect(() => {
    const matName = L.glass[material];
    setLive(L.describe(matName, lambdaNm, model.n, model.ng, model.lamMedNm, kappa));
    const t = props.tasks;
    if (t?.includes('crest-counter-bk7') && material === 'bk7' && Math.abs(lambdaNm - 550) <= 10 && kappa < 0.01) {
      markTask(`${figId}:crest-counter-bk7`);
    }
    if (t?.includes('blue-vs-red-sf11') && material === 'sf11' && lambdaNm <= 460 && kappa < 0.01) {
      markTask(`${figId}:blue-vs-red-sf11`);
    }
    if (t?.includes('absorbing-medium') && kappa >= 0.06) {
      markTask(`${figId}:absorbing-medium`);
    }
  }, [material, lambdaNm, kappa, model.n, model.ng, model.lamMedNm, figId]);

  const handleReset = () => {
    setMaterial(base.material);
    setLambdaNm(base.lambdaNm);
    setKappa(base.kappa);
    setPlaying(true);
    phaseRef.current = 0.35;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    const dt = Math.max(0, Math.min(0.1, t - lastRawTRef.current));
    lastRawTRef.current = t;
    const omegaVis = 2 * Math.PI * BASE_FREQ_HZ * (550 / lambdaNm);
    if (playing) {
      phaseRef.current += dt * omegaVis;
    }
    const phase = phaseRef.current;

    const splitY = vw.h * 0.51;
    const leftPad = narrow ? 48 : 54;
    const rightPad = 14;

    const stageBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: 12, r: 12, t: 24, b: 8 });
    const botBox = insetBox({ x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 }, { l: leftPad, r: rightPad, t: 22, b: 40 });

    const matName = L.glass[material];
    const specColor = model.spectralColor;

    // ==================== 1. TOP PANEL: BOUNDARY WAVEFRONTS + TWIN CREST COUNTERS ====================
    // Top title (keep clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(matName, lambdaNm, model.n, kappa), 12, 10, Math.max(80, vw.w - 104));
    ctx.restore();

    const xMid = stageBox.x + stageBox.w * 0.5;
    const yMid = stageBox.y + stageBox.h * 0.53;
    const ampPx = Math.min(stageBox.h * 0.28, narrow ? 34 : 42);
    const xToPx = (xNm: number) => stageBox.x + ((xNm + X_HALF_NM) / (2 * X_HALF_NM)) * stageBox.w;

    ctx.save();
    // Outer stage rounded card
    ctx.fillStyle = withAlpha(p.paper2, 0.42);
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(stageBox.x, stageBox.y, stageBox.w, stageBox.h, 6);
    ctx.fill();
    ctx.stroke();

    // Clip to stageBox interior
    ctx.beginPath();
    ctx.roundRect(stageBox.x + 1, stageBox.y + 1, stageBox.w - 2, stageBox.h - 2, 5);
    ctx.clip();

    // Medium tint on right half (x > 0): cool glass blue when transparent, warmer/denser when kappa > 0
    const medTint = kappa > 0.005 ? p.heat : p.cold;
    const medAlpha = kappa > 0.005 ? 0.1 + 0.7 * kappa : 0.08 + (model.n - 1.4) * 0.12;
    ctx.fillStyle = withAlpha(medTint, clamp(medAlpha, 0.07, 0.24));
    ctx.fillRect(xMid, stageBox.y, stageBox.x + stageBox.w - xMid, stageBox.h);

    // Subtle vertical wavefront crest lines where phase(x, t) === 0 (mod 2 pi)
    const cycFrac = phase / (2 * Math.PI);
    ctx.strokeStyle = withAlpha(specColor, 0.22);
    ctx.lineWidth = 1.1;
    // Vacuum crests (x <= 0): x_m = lambda_0 * (m + cycFrac)
    const mVacMin = Math.floor(-X_HALF_NM / lambdaNm - cycFrac) - 1;
    const mVacMax = Math.ceil(0 - cycFrac) + 1;
    for (let m = mVacMin; m <= mVacMax; m++) {
      const xNm = lambdaNm * (m + cycFrac);
      if (xNm < -X_HALF_NM || xNm > 0) continue;
      const sx = xToPx(xNm);
      ctx.beginPath();
      ctx.moveTo(sx, stageBox.y + 22);
      ctx.lineTo(sx, stageBox.y + stageBox.h - 20);
      ctx.stroke();
    }
    // Medium crests (x > 0): x_m = lamMed * (m + cycFrac)
    const mMedMin = Math.floor(0 - cycFrac) - 1;
    const mMedMax = Math.ceil(X_HALF_NM / model.lamMedNm - cycFrac) + 1;
    for (let m = mMedMin; m <= mMedMax; m++) {
      const xNm = model.lamMedNm * (m + cycFrac);
      if (xNm <= 0 || xNm > X_HALF_NM) continue;
      const atten = kappa > 0 ? Math.exp((-2 * Math.PI * kappa * xNm) / lambdaNm) : 1;
      ctx.strokeStyle = withAlpha(specColor, 0.22 * Math.max(0.2, atten));
      const sx = xToPx(xNm);
      ctx.beginPath();
      ctx.moveTo(sx, stageBox.y + 22);
      ctx.lineTo(sx, stageBox.y + stageBox.h - 20);
      ctx.stroke();
    }

    // Optical axis baseline y = yMid
    ctx.strokeStyle = withAlpha(p.ink2, 0.28);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(stageBox.x, yMid);
    ctx.lineTo(stageBox.x + stageBox.w, yMid);
    ctx.stroke();

    // Interface boundary line at x = 0
    ctx.strokeStyle = withAlpha(p.ink, 0.65);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(xMid, stageBox.y);
    ctx.lineTo(xMid, stageBox.y + stageBox.h);
    ctx.stroke();

    // Beer-Lambert field amplitude envelopes +/- exp(-2 pi kappa x / lambda_0) when kappa > 0
    if (kappa > 0.005) {
      ctx.strokeStyle = withAlpha(p.heat, 0.78);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      for (const sign of [1, -1] as const) {
        ctx.beginPath();
        for (let i = 0; i <= 120; i++) {
          const xNm = (i / 120) * X_HALF_NM;
          const env = Math.exp((-2 * Math.PI * kappa * xNm) / lambdaNm);
          const sx = xToPx(xNm);
          const sy = yMid - sign * ampPx * env;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Mark 1/e field decay depth if it lies inside the medium half
      if (model.fieldDecayNm > 40 && model.fieldDecayNm < X_HALF_NM - 40) {
        const xDecPx = xToPx(model.fieldDecayNm);
        const yDecTop = yMid - ampPx * Math.exp(-1);
        ctx.strokeStyle = withAlpha(p.heat, 0.7);
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(xDecPx, yDecTop);
        ctx.lineTo(xDecPx, yMid);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = p.heat;
        ctx.beginPath();
        ctx.arc(xDecPx, yDecTop, 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = `700 9px ${p.fontUi}`;
        ctx.direction = dir;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(L.envTag, xDecPx + 4, yDecTop - 2);
      }
    }

    // Traveling sinusoidal electric field E(x, t) across vacuum & medium
    ctx.strokeStyle = specColor;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= WAVE_SAMPLES; i++) {
      const xNm = -X_HALF_NM + (i / WAVE_SAMPLES) * (2 * X_HALF_NM);
      let eVal: number;
      if (xNm <= 0) {
        eVal = Math.cos((2 * Math.PI * xNm) / lambdaNm - phase);
      } else {
        const atten = kappa > 0 ? Math.exp((-2 * Math.PI * kappa * xNm) / lambdaNm) : 1;
        eVal = atten * Math.cos((2 * Math.PI * model.n * xNm) / lambdaNm - phase);
      }
      const sx = xToPx(xNm);
      const sy = yMid - ampPx * eVal;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Twin synchronized probe dots:
    // Probe A at x = -lambda_0 (vacuum), Probe B at x = +lambda_0 / n (medium)
    // Both have exact phase cos(-phase) = cos(phase) -> flash in exact lockstep at the SAME frequency f!
    const xANm = -lambdaNm;
    const xBNm = model.lamMedNm;
    const xAPx = xToPx(xANm);
    const xBPx = xToPx(xBNm);
    const cosLock = Math.cos(phase);
    const attenB = kappa > 0 ? Math.exp((-2 * Math.PI * kappa * xBNm) / lambdaNm) : 1;
    const yAPx = yMid - ampPx * cosLock;
    const yBPx = yMid - ampPx * attenB * cosLock;

    const crestFlash = Math.max(0, (cosLock - 0.72) / 0.28); // pulses 0..1 at every crest
    const crestCount = Math.floor(phase / (2 * Math.PI)) + 1;

    // Subtle vertical probe guides
    ctx.strokeStyle = withAlpha(p.ink2, 0.35);
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(xAPx, yMid - ampPx - 4);
    ctx.lineTo(xAPx, yMid + ampPx + 4);
    ctx.moveTo(xBPx, yMid - ampPx - 4);
    ctx.lineTo(xBPx, yMid + ampPx + 4);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw probe dots + synchronized crest flash halos
    for (const [px, py, col, tag] of [
      [xAPx, yAPx, p.cold, 'A'],
      [xBPx, yBPx, p.work, 'B'],
    ] as const) {
      if (crestFlash > 0.02) {
        const ringR = 7 + crestFlash * 9;
        ctx.strokeStyle = withAlpha(col, 0.75 * crestFlash);
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(px, py, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = col;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(px, py, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = `700 8.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tag, px, py + 0.5);
    }

    // Wavelength dimension brackets along the bottom of stageBox: lambda_0 (left) and lambda (right)
    const brY = stageBox.y + stageBox.h - 11;
    ctx.strokeStyle = withAlpha(p.ink2, 0.65);
    ctx.lineWidth = 1.1;
    // lambda_0 bracket from xA to 0
    ctx.beginPath();
    ctx.moveTo(xAPx, brY - 3);
    ctx.lineTo(xAPx, brY + 3);
    ctx.moveTo(xAPx, brY);
    ctx.lineTo(xMid - 2, brY);
    ctx.moveTo(xMid - 2, brY - 3);
    ctx.lineTo(xMid - 2, brY + 3);
    // lambda bracket from 0 to xB
    ctx.moveTo(xMid + 2, brY - 3);
    ctx.lineTo(xMid + 2, brY + 3);
    ctx.moveTo(xMid + 2, brY);
    ctx.lineTo(xBPx, brY);
    ctx.moveTo(xBPx, brY - 3);
    ctx.lineTo(xBPx, brY + 3);
    ctx.stroke();

    ctx.font = `700 9px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.cold;
    ctx.fillText('λ₀', (xAPx + xMid) * 0.5, brY - 2);
    ctx.fillStyle = p.work;
    ctx.fillText(xBPx - xMid >= 44 ? 'λ = λ₀/n' : 'λ', (xMid + xBPx) * 0.5, brY - 2);

    // Region titles + synchronized crest counter pills in top corners of vacuum & medium
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.vacuumTag, stageBox.x + 8, stageBox.y + 5, stageBox.w * 0.45);
    ctx.textAlign = 'right';
    ctx.fillText(L.mediumTag(matName, model.n), stageBox.x + stageBox.w - 8, stageBox.y + 5, stageBox.w * 0.46);

    // Compact twin crest-counter badges (flash border together when crest passes!)
    const pillY = stageBox.y + 20;
    const pillH = 16;
    const drawCounterPill = (text: string, x: number, alignRight: boolean, col: string) => {
      ctx.font = `700 9px ${p.fontUi}`;
      ctx.direction = dir;
      const w = Math.min(stageBox.w * 0.36, ctx.measureText(text).width + 12);
      const px = alignRight ? x - w : x;
      ctx.fillStyle = withAlpha(p.paper, 0.88);
      ctx.strokeStyle = withAlpha(col, 0.5 + 0.5 * crestFlash);
      ctx.lineWidth = crestFlash > 0.35 ? 1.6 : 1.0;
      ctx.beginPath();
      ctx.roundRect(px, pillY, w, pillH, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px + w * 0.5, pillY + pillH * 0.5 + 0.5, w - 6);
    };
    drawCounterPill(L.probeATag(crestCount), stageBox.x + 8, false, p.cold);
    drawCounterPill(L.probeBTag(crestCount), stageBox.x + stageBox.w - 8, true, p.work);
    ctx.restore();

    // ==================== 2. BOTTOM PANEL: SELLMEIER n(lambda) & n_g(lambda) ====================
    const yScale = niceYRange(dispersion.yMin, dispersion.yMax, narrow ? 3 : 4);
    const botPlot = makePlot(
      botBox,
      {
        min: LAMBDA_MIN,
        max: LAMBDA_MAX,
        ticks: narrow ? [400, 500, 600, 700] : [400, 450, 500, 550, 600, 650, 700],
        format: (v) => v.toFixed(0),
        label: L.botXAxis,
      },
      {
        min: yScale.yMin,
        max: yScale.yMax,
        ticks: yScale.ticks,
        format: (v) => v.toFixed(yScale.decimals),
        label: L.botYAxis,
      },
    );
    drawAxes(ctx, botPlot, p, { dir });

    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.botTitle(matName), botBox.x + 2, botBox.y - 18, Math.max(80, botBox.w - 4));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Subtle visible-spectrum rainbow strip along bottom x-axis
    const stripH = 5;
    const stripGrad = ctx.createLinearGradient(botBox.x, 0, botBox.x + botBox.w, 0);
    for (const [lStop] of SPECTRUM_STOPS) {
      const frac = (lStop - LAMBDA_MIN) / (LAMBDA_MAX - LAMBDA_MIN);
      stripGrad.addColorStop(clamp(frac, 0, 1), withAlpha(wavelengthToRgb(lStop), 0.65));
    }
    ctx.fillStyle = stripGrad;
    ctx.fillRect(botBox.x, botBox.y + botBox.h - stripH, botBox.w, stripH);

    // Soft translucent band between n(lambda) and n_g(lambda) showing n_g > n
    ctx.fillStyle = withAlpha(p.heat, 0.09);
    ctx.beginPath();
    for (let i = 0; i <= DISP_SAMPLES; i++) {
      const sx = botPlot.px(dispersion.lams[i]);
      const sy = botPlot.py(dispersion.ngs[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    for (let i = DISP_SAMPLES; i >= 0; i--) {
      ctx.lineTo(botPlot.px(dispersion.lams[i]), botPlot.py(dispersion.ns[i]));
    }
    ctx.closePath();
    ctx.fill();

    // Dashed orange group-index curve n_g(lambda)
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.0;
    ctx.lineJoin = 'round';
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    for (let i = 0; i <= DISP_SAMPLES; i++) {
      const sx = botPlot.px(dispersion.lams[i]);
      const sy = botPlot.py(dispersion.ngs[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Solid blue phase refractive-index curve n(lambda)
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= DISP_SAMPLES; i++) {
      const sx = botPlot.px(dispersion.lams[i]);
      const sy = botPlot.py(dispersion.ns[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Vertical dashed spectral cursor + marker dots at lambdaNm
    const curX = botPlot.px(lambdaNm);
    const curYN = botPlot.py(model.n);
    const curYNg = botPlot.py(model.ng);

    ctx.strokeStyle = withAlpha(specColor, 0.78);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, botBox.y);
    ctx.lineTo(curX, botBox.y + botBox.h - stripH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Marker dot on n_g(lambda)
    ctx.fillStyle = specColor;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(curX, curYNg, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Marker dot on n(lambda)
    ctx.fillStyle = specColor;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(curX, curYN, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Compact legend top-right inside bottom plot box
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.heat;
    ctx.fillText(`--- ${L.ngLegend}`, botBox.x + botBox.w - 8, botBox.y + 5);
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.nLegend}`, botBox.x + botBox.w - 8, botBox.y + 18);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [material, lambdaNm, kappa, playing, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(L.glass[material], lambdaNm, model.n, model.ng, model.lamMedNm, kappa)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.78 : 1.32}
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
                background: 'var(--work)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.freqReadout}:{' '}
            <bdi class="ltr">
              <b class="q">1.000</b>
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
                background: 'var(--cold)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.nReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.n.toFixed(4)}</b>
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
            {L.ngReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.ng.toFixed(4)}</b>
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
                background: model.spectralColor,
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.lamReadout}:{' '}
            {props.lang === 'he' ? (
              <>
                <bdi class="ltr">
                  <b class="q">{model.lamMedNm.toFixed(1)}</b>
                </bdi>{' '}
                {L.nmUnit}
              </>
            ) : (
              <bdi class="ltr">
                <b class="q">{model.lamMedNm.toFixed(1)}</b> {L.nmUnit}
              </bdi>
            )}
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {GLASS_IDS.map((id) => (
              <Toggle
                key={id}
                label={L.glass[id]}
                on={material === id}
                onChange={() => setMaterial(id)}
                swatch={id === 'bk7' ? 'var(--cold)' : id === 'silica' ? 'var(--work)' : 'var(--heat)'}
              />
            ))}
          </div>
          <div class="group">
            <Toggle
              label={playing ? `⏸ ${L.pause}` : `▶ ${L.play}`}
              on={!playing}
              onChange={() => setPlaying((v) => !v)}
            />
            <button type="button" class="toggle" onClick={handleReset}>
              ↺ {L.reset}
            </button>
          </div>
          <Slider
            label={L.lambdaSlider}
            min={LAMBDA_MIN}
            max={LAMBDA_MAX}
            step={10}
            value={lambdaNm}
            format={(v) => `${Math.round(v)} ${L.nmUnit}`}
            onChange={(v) => setLambdaNm(cleanLambdaNm(v, base.lambdaNm))}
          />
          <Slider
            label={L.kappaSlider}
            min={0.0}
            max={0.15}
            step={0.03}
            value={kappa}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setKappa(cleanKappa(v, base.kappa))}
          />
        </>
      }
    />
  );
}
