/**
 * Electromagnetic wave speed from benchtop constants (mu_0, eps_0) and 20-decade log-log
 * electromagnetic spectrum omega = v k (lesson 31.1, figure fig-31-1b).
 *
 * Physics:
 * - Wave speed computed via `speedFromConstants(muRel * MU_0, epsRel * EPS_0)` from ~/physics/em:
 *     v = 1 / sqrt((mu_r mu_0)(eps_r eps_0)) = c / sqrt(mu_r eps_r)
 * - Four spectrum band presets spanning 10+ decades in frequency:
 *     'fm'        (100 MHz, unit m,  lambda_vac = 3.00 m)
 *     'microwave' (2.45 GHz, unit cm, lambda_vac = 12.24 cm)
 *     'visible'   (550 nm in vacuum, unit nm, lambda_vac = 550.0 nm)
 *     'xray'      (0.10 nm in vacuum, unit nm, lambda_vac = 0.10 nm)
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { C_LIGHT, EPS_0, MU_0, speedFromConstants } from '~/physics/em';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type SpectrumBand = 'fm' | 'microwave' | 'visible' | 'xray';
export type MaxwellSpeedSpectrumTaskId = 'codata-vacuum' | 'visible-band' | 'quadruple-permittivity';

export interface MaxwellSpeedSpectrumProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  band?: SpectrumBand;
  epsRel?: number;
  muRel?: number;
  tasks?: MaxwellSpeedSpectrumTaskId[];
}

const DEFAULT_FIG_ID = 'fig-31-1b';
const BANDS: readonly SpectrumBand[] = ['fm', 'microwave', 'visible', 'xray'];

interface BandSpec {
  freqHz: number;
  unit: string;
  scale: number;
  decimals: number;
}

const BAND_SPECS: Record<SpectrumBand, BandSpec> = {
  fm: { freqHz: 1.0e8, unit: 'm', scale: 1, decimals: 2 },
  microwave: { freqHz: 2.45e9, unit: 'cm', scale: 1e2, decimals: 2 },
  visible: { freqHz: C_LIGHT / 550e-9, unit: 'nm', scale: 1e9, decimals: 1 },
  xray: { freqHz: C_LIGHT / 0.1e-9, unit: 'nm', scale: 1e9, decimals: 2 },
};

const STEP_PRESETS: Record<string, { band: SpectrumBand; epsRel: number; muRel: number }> = {
  'codata-vacuum': { band: 'microwave', epsRel: 1.0, muRel: 1.0 },
  'visible-band': { band: 'visible', epsRel: 1.0, muRel: 1.0 },
  'quadruple-permittivity': { band: 'microwave', epsRel: 4.0, muRel: 1.0 },
};

// Top comparison bar domain: 0 .. 6.4 * 10^8 m/s (places c = 2.998 near mid-bar)
const V_BAR_MAX_1E8 = 6.4;

// Log-log plot bounds covering f in [10^6, 10^20] Hz and all v in [0.25c, 4c]
const K_MIN = 1e-3;
const K_MAX = 1e13;
const OMEGA_MIN = 1e6;
const OMEGA_MAX = 1e21;

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanBand = (v: unknown, d: SpectrumBand): SpectrumBand =>
  v === 'fm' || v === 'microwave' || v === 'visible' || v === 'xray' ? v : d;

const cleanRel = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 4) / 4, 0.25, 4.0) : d;

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

const TEXT = {
  en: {
    task: {
      'codata-vacuum':
        'At CODATA vacuum (ε/ε₀ = 1.00, μ/μ₀ = 1.00), verify that 1/√(μ₀ε₀) = 2.998 × 10⁸ m/s matches the measured/SI speed of light c and places the 2.45 GHz microwave at λ = 12.24 cm.',
      'visible-band':
        'Switch to Visible (550.0 nm): all 14+ decades from radio to X-rays sit on one single straight slope-1 line ω = ck.',
      'quadruple-permittivity':
        'Quadruple ε/ε₀ to 4.00 (keeping μ/μ₀ = 1.00): the wave speed halves to v/c = 0.500 and the microwave wavelength shrinks to 6.12 cm.',
    } satisfies Record<MaxwellSpeedSpectrumTaskId, string>,
    label:
      'Live figure: Maxwell wave speed computed from electric and magnetic constants compared against the measured speed of light c, above a log-log electromagnetic spectrum spanning radio to X-rays.',
    bandName: {
      fm: 'FM (100 MHz)',
      microwave: 'Microwave (2.45 GHz)',
      visible: 'Visible (550 nm)',
      xray: 'X-ray (0.10 nm)',
    } satisfies Record<SpectrumBand, string>,
    bandShort: {
      fm: 'FM',
      microwave: 'Microwave',
      visible: 'Visible',
      xray: 'X-ray',
    } satisfies Record<SpectrumBand, string>,
    regionLabel: {
      radio: 'Radio',
      microwave: 'Microwave',
      ir: 'IR',
      visible: 'Visible',
      uv: 'UV',
      xray: 'X-ray',
    },
    epsSlider: 'relative ε / ε₀',
    muSlider: 'relative μ / μ₀',
    resetBtn: 'CODATA vacuum',
    vReadout: 'speed v',
    vcReadout: 'relative v / c',
    lamReadout: 'wavelength λ',
    topTitle: 'c from benchtop constants: v = 1 / √(με)',
    botTitle: 'Electromagnetic spectrum (log–log): ω = v k across 14+ decades',
    rowMaxwell: 'Maxwell  1 / √(με)',
    rowFizeau: 'Fizeau / SI light speed c',
    matchBadge: '✓ v = c  (CODATA match)',
    ratioBadge: (vcStr: string) => `v = c / √(εᵣμᵣ) = ${vcStr} c`,
    xAxisK: 'wavenumber k (m⁻¹)',
    yAxisOmega: 'ω (rad/s)',
    lineActive: 'ω = v k (slope 1)',
    lineRef: 'ω = c k (vacuum)',
    scaleUnit: '×10⁸ m/s',
    describe: (v1e8: string, vc: string, bandLabel: string, lamStr: string, unit: string) =>
      `Wave speed v = ${v1e8} × 10⁸ m/s (${vc} c); ${bandLabel} wavelength λ = ${lamStr} ${unit}.`,
  },
  he: {
    task: {
      'codata-vacuum': `בערכי הריק (${iso('ε/ε₀ = 1.00')}, ${iso('μ/μ₀ = 1.00')}), ודאו כי ${iso('1/√(μ₀ε₀) = 2.998 × 10⁸ m/s')} מתלכד עם מהירות האור ${iso('c')} וממקם את המיקרוגל (${iso('2.45 GHz')}) ב־${iso('λ = 12.24 cm')}.`,
      'visible-band': `עברו לאור נראה (${iso('550.0 nm')}): כל התחומים מרדיו ועד קרינת ${iso('X')} נמצאים על קו ישר יחיד בשיפוע 1 (${iso('ω = ck')}).`,
      'quadruple-permittivity': `הגדילו את ${iso('ε/ε₀')} פי ארבעה אל ${iso('4.00')} (כאשר ${iso('μ/μ₀ = 1.00')}): המהירות קטנה בחצי (${iso('v/c = 0.500')}) ואורך גל המיקרוגל מתקצר ל־${iso('6.12 cm')}.`,
    } satisfies Record<MaxwellSpeedSpectrumTaskId, string>,
    label: `איור חי: השוואת מהירות הגל האלקטרומגנטי המחושבת מקבועי מעבדה מול מהירות האור ${iso('c')}, מעל ספקטרום לוג–לוג של גלים אלקטרומגנטיים מרדיו ועד קרינת ${iso('X')}.`,
    bandName: {
      fm: `רדיו ${iso('FM')} (${iso('100 MHz')})`,
      microwave: `מיקרוגל (${iso('2.45 GHz')})`,
      visible: `אור נראה (${iso('550 nm')})`,
      xray: `קרינת ${iso('X')} (${iso('0.10 nm')})`,
    } satisfies Record<SpectrumBand, string>,
    bandShort: {
      fm: iso('FM'),
      microwave: 'מיקרוגל',
      visible: 'אור נראה',
      xray: `קרינת ${iso('X')}`,
    } satisfies Record<SpectrumBand, string>,
    regionLabel: {
      radio: 'רדיו',
      microwave: 'מיקרוגל',
      ir: 'תת־אדום',
      visible: 'אור נראה',
      uv: 'על־סגול',
      xray: `קרינת ${iso('X')}`,
    },
    epsSlider: `חדירות חשמלית יחסית ${iso('ε / ε₀')}`,
    muSlider: `חדירות מגנטית יחסית ${iso('μ / μ₀')}`,
    resetBtn: `איפוס לריק (${iso('CODATA')})`,
    vReadout: `מהירות ${iso('v')}`,
    vcReadout: `יחס ${iso('v / c')}`,
    lamReadout: `אורך גל ${iso('λ')}`,
    topTitle: `מהירות האור מקבועי מעבדה: ${iso('v = 1 / √(με)')}`,
    botTitle: `ספקטרום הגלים האלקטרומגנטיים (לוג–לוג): ${iso('ω = v k')}`,
    rowMaxwell: `מקסוול  ${iso('1 / √(με)')}`,
    rowFizeau: `מדידת פיזו / ${iso('c')}`,
    matchBadge: `✓ התאמה לריק (${iso('v = c')})`,
    ratioBadge: (vcStr: string) => iso(`v = c / √(εᵣμᵣ) = ${vcStr} c`),
    xAxisK: `מספר גל ${iso('k (m⁻¹)')}`,
    yAxisOmega: iso('ω (rad/s)'),
    lineActive: iso('ω = v k'),
    lineRef: `ריק ${iso('ω = c k')}`,
    scaleUnit: '×10⁸ m/s',
    describe: (v1e8: string, vc: string, bandLabel: string, lamStr: string, unit: string) =>
      `מהירות גל ${iso(`v = ${v1e8} × 10⁸ m/s`)} (${iso(`v/c = ${vc}`)}); תחום ${bandLabel}, אורך גל ${iso(`λ = ${lamStr} ${unit}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function MaxwellSpeedSpectrum(props: MaxwellSpeedSpectrumProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    band: cleanBand(props.band, 'microwave'),
    epsRel: cleanRel(props.epsRel, 1.0),
    muRel: cleanRel(props.muRel, 1.0),
  };

  const [band, setBand] = useState<SpectrumBand>(base.band);
  const [epsRel, setEpsRel] = useState<number>(base.epsRel);
  const [muRel, setMuRel] = useState<number>(base.muRel);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is MaxwellSpeedSpectrumTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextBand = st.band !== undefined ? cleanBand(st.band, base.band) : preset?.band;
        const nextEps = st.epsRel !== undefined ? cleanRel(st.epsRel, base.epsRel) : preset?.epsRel;
        const nextMu = st.muRel !== undefined ? cleanRel(st.muRel, base.muRel) : preset?.muRel;
        if (nextBand !== undefined) setBand(nextBand);
        if (nextEps !== undefined) setEpsRel(nextEps);
        if (nextMu !== undefined) setMuRel(nextMu);
      }),
    [figId],
  );

  const model = useMemo(() => {
    const v = speedFromConstants(muRel * MU_0, epsRel * EPS_0);
    const v1e8 = v / 1e8;
    const vOverC = v / C_LIGHT;
    const isVacuumMatch = Math.abs(epsRel - 1.0) < 1e-6 && Math.abs(muRel - 1.0) < 1e-6;
    const spec = BAND_SPECS[band];
    const lambdaMeters = v / spec.freqHz;
    const lambdaBandVal = lambdaMeters * spec.scale;
    const omegaSel = 2 * Math.PI * spec.freqHz;
    const kSel = omegaSel / v;

    return {
      v,
      v1e8,
      v1e8Str: v1e8.toFixed(3),
      vOverC,
      vOverCStr: vOverC.toFixed(3),
      isVacuumMatch,
      spec,
      lambdaBandVal,
      lambdaStr: lambdaBandVal.toFixed(spec.decimals),
      omegaSel,
      kSel,
    };
  }, [band, epsRel, muRel]);

  useEffect(() => {
    setLive(L.describe(model.v1e8Str, model.vOverCStr, L.bandShort[band], model.lambdaStr, model.spec.unit));
    const t = props.tasks;
    if (t?.includes('codata-vacuum') && model.isVacuumMatch && band === 'microwave') {
      markTask(`${figId}:codata-vacuum`);
    }
    if (t?.includes('visible-band') && band === 'visible' && model.isVacuumMatch) {
      markTask(`${figId}:visible-band`);
    }
    if (t?.includes('quadruple-permittivity') && Math.abs(epsRel - 4.0) < 1e-6 && Math.abs(muRel - 1.0) < 1e-6) {
      markTask(`${figId}:quadruple-permittivity`);
    }
  }, [band, epsRel, muRel, model.v1e8Str, model.vOverCStr, model.lambdaStr, model.isVacuumMatch, figId]);

  const handleReset = () => {
    setBand('microwave');
    setEpsRel(1.0);
    setMuRel(1.0);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const splitY = vw.h * (narrow ? 0.36 : 0.35);
    const leftPad = narrow ? 48 : 56;
    const rightPad = 16;

    // --- Top Panel: Speed comparison bar (Maxwell 1/sqrt(mu*eps) vs. Fizeau c) ---
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle, 14, 10, Math.max(80, vw.w - 104));
    ctx.restore();

    const barX = leftPad;
    const barW = Math.max(80, vw.w - leftPad - rightPad);
    const vToPx = (val1e8: number) => barX + clamp(val1e8 / V_BAR_MAX_1E8, 0, 1) * barW;
    const c1e8 = C_LIGHT / 1e8;
    const xC = vToPx(c1e8);
    const xV = vToPx(model.v1e8);
    const clippedHigh = model.v1e8 > V_BAR_MAX_1E8;

    const topInnerY = 30;
    const topInnerH = Math.max(86, splitY - topInnerY - 6);
    const badgeY = topInnerY;
    const row1LabelY = topInnerY + Math.min(24, topInnerH * 0.24);
    const row1BarY = row1LabelY + 13;
    const barH = Math.max(11, Math.min(16, topInnerH * 0.14));
    const row2LabelY = row1BarY + barH + Math.max(6, topInnerH * 0.06);
    const row2BarY = row2LabelY + 13;
    const axisY = row2BarY + barH + 6;

    // Alignment badge (crisp green when CODATA vacuum match, neutral ratio badge otherwise)
    ctx.save();
    const badgeText = model.isVacuumMatch ? L.matchBadge : L.ratioBadge(model.vOverCStr);
    ctx.font = `700 10px ${p.fontUi}`;
    ctx.direction = model.isVacuumMatch ? dir : 'ltr';
    const badgePadX = 8;
    const badgeW = Math.min(barW, ctx.measureText(badgeText).width + badgePadX * 2);
    const badgeColor = model.isVacuumMatch ? p.work : p.cold;
    ctx.fillStyle = withAlpha(badgeColor, model.isVacuumMatch ? 0.14 : 0.1);
    ctx.strokeStyle = withAlpha(badgeColor, model.isVacuumMatch ? 0.75 : 0.45);
    ctx.lineWidth = 1.1;
    roundedRectPath(ctx, barX, badgeY, badgeW, 18, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = badgeColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, barX + badgeW / 2, badgeY + 9.5, badgeW - 6);
    ctx.restore();

    // Helper for bar rows
    const drawBarRow = (
      label: string,
      valStr: string,
      labelY: number,
      barY: number,
      xEnd: number,
      color: string,
      overflowArrow: boolean,
    ) => {
      ctx.save();
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(label, barX, labelY, Math.max(60, barW * 0.58));

      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.fillStyle = color;
      ctx.font = `700 10px ${p.fontUi}`;
      ctx.fillText(`${valStr} ${L.scaleUnit}`, barX + barW, labelY);

      // Background track
      ctx.fillStyle = withAlpha(p.rule, 0.65);
      roundedRectPath(ctx, barX, barY, barW, barH, 3.5);
      ctx.fill();

      // Active value bar
      const fillW = Math.max(2, xEnd - barX);
      ctx.fillStyle = withAlpha(color, 0.85);
      roundedRectPath(ctx, barX, barY, fillW, barH, 3.5);
      ctx.fill();

      if (overflowArrow) {
        ctx.fillStyle = p.paper;
        ctx.font = `700 10px ${p.fontUi}`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText('▸▸', barX + barW - 4, barY + barH / 2);
      }
      ctx.restore();
    };

    const maxwellColor = model.isVacuumMatch ? p.work : p.cold;
    drawBarRow(L.rowMaxwell, model.v1e8Str, row1LabelY, row1BarY, xV, maxwellColor, clippedHigh);
    drawBarRow(L.rowFizeau, c1e8.toFixed(3), row2LabelY, row2BarY, xC, p.heat, false);

    // Vertical dashed reference line at Fizeau c spanning both bars
    ctx.save();
    ctx.strokeStyle = model.isVacuumMatch ? p.work : withAlpha(p.heat, 0.85);
    ctx.lineWidth = model.isVacuumMatch ? 2.0 : 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xC, row1BarY - 3);
    ctx.lineTo(xC, axisY + 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Compact horizontal scale ticks below Row 2
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(barX, axisY);
    ctx.lineTo(barX + barW, axisY);
    ctx.stroke();

    ctx.font = `10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const ticks = narrow ? [0, 2, 3, 4, 6] : [0, 1, 2, 3, 4, 5, 6];
    for (const tv of ticks) {
      const tx = vToPx(tv);
      ctx.beginPath();
      ctx.moveTo(tx, axisY - 2);
      ctx.lineTo(tx, axisY + 2);
      ctx.stroke();
      ctx.fillText(String(tv), tx, axisY + 3);
    }
    ctx.restore();

    // --- Bottom Panel: 20-decade Log-Log EM Spectrum ---
    const botBox = insetBox(
      { x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 },
      { l: leftPad, r: rightPad, t: 24, b: 38 },
    );

    const botPlot = makePlot(
      botBox,
      {
        min: K_MIN,
        max: K_MAX,
        scale: 'log',
        ticks: narrow ? [1e-2, 1e2, 1e6, 1e10] : [1e-2, 1e1, 1e4, 1e7, 1e10, 1e13],
        label: L.xAxisK,
      },
      {
        min: OMEGA_MIN,
        max: OMEGA_MAX,
        scale: 'log',
        ticks: narrow ? [1e6, 1e11, 1e16, 1e21] : [1e6, 1e9, 1e12, 1e15, 1e18, 1e21],
        label: L.yAxisOmega,
      },
    );

    // Bottom panel title
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 18, Math.max(80, botBox.w - 4));
    ctx.restore();

    // Draw colored EM frequency band regions INSIDE plot box before grid/curves
    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y, botBox.w, botBox.h);
    ctx.clip();

    const regions: readonly {
      fLo: number;
      fHi: number;
      fLabel: number;
      fill: string;
      label: string;
      side: 'left' | 'right';
      rainbow?: boolean;
    }[] = [
      { fLo: 1e6, fHi: 3e8, fLabel: 1.7e7, fill: 'rgba(64, 130, 150, 0.10)', label: L.regionLabel.radio, side: 'right' },
      { fLo: 3e8, fHi: 3e11, fLabel: 9.5e9, fill: withAlpha(p.cold, 0.11), label: L.regionLabel.microwave, side: 'right' },
      { fLo: 3e11, fHi: 4.0e14, fLabel: 1.1e13, fill: withAlpha(p.heat, 0.10), label: L.regionLabel.ir, side: 'right' },
      { fLo: 4.0e14, fHi: 7.9e14, fLabel: 5.6e14, fill: '', label: L.regionLabel.visible, side: 'left', rainbow: true },
      { fLo: 7.9e14, fHi: 3e16, fLabel: 7.0e15, fill: 'rgba(138, 86, 210, 0.11)', label: L.regionLabel.uv, side: 'left' },
      { fLo: 3e16, fHi: 1e20, fLabel: 3.0e17, fill: 'rgba(55, 115, 175, 0.10)', label: L.regionLabel.xray, side: 'left' },
    ];

    for (const reg of regions) {
      const yBot = botPlot.py(2 * Math.PI * reg.fLo);
      const yTop = botPlot.py(2 * Math.PI * reg.fHi);
      if (reg.rainbow) {
        const yMid = 0.5 * (yBot + yTop);
        const hVis = Math.max(7, yBot - yTop);
        const y0 = yMid - hVis / 2;
        const grad = ctx.createLinearGradient(0, y0 + hVis, 0, y0);
        grad.addColorStop(0.0, 'rgba(220, 45, 45, 0.72)');
        grad.addColorStop(0.2, 'rgba(245, 135, 25, 0.72)');
        grad.addColorStop(0.38, 'rgba(245, 210, 35, 0.72)');
        grad.addColorStop(0.55, 'rgba(40, 185, 95, 0.72)');
        grad.addColorStop(0.75, 'rgba(35, 130, 235, 0.72)');
        grad.addColorStop(1.0, 'rgba(130, 60, 220, 0.72)');
        ctx.fillStyle = grad;
        ctx.fillRect(botBox.x, y0, botBox.w, hVis);
      } else {
        ctx.fillStyle = reg.fill;
        ctx.fillRect(botBox.x, yTop, botBox.w, Math.max(1, yBot - yTop));
      }
    }
    ctx.restore();

    // Axes & decade grid over soft band fills
    drawAxes(ctx, botPlot, p, { dir });

    // Band labels positioned cleanly on the open side away from the slope-1 diagonal
    ctx.save();
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textBaseline = 'middle';
    for (const reg of regions) {
      const yMid = botPlot.py(2 * Math.PI * reg.fLabel);
      if (yMid < botBox.y + 6 || yMid > botBox.y + botBox.h - 6) continue;
      if (reg.side === 'right') {
        ctx.textAlign = 'right';
        ctx.fillText(reg.label, botBox.x + botBox.w - 6, yMid);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(reg.label, botBox.x + 6, yMid);
      }
    }
    ctx.restore();

    // Dispersion lines: dashed vacuum reference omega = c k when v != c, solid blue omega = v k
    if (!model.isVacuumMatch) {
      drawCurve(ctx, botPlot, (k) => C_LIGHT * k, {
        color: withAlpha(p.heat, 0.8),
        width: 1.7,
        dash: [6, 4],
        samples: 80,
      });
    }
    drawCurve(ctx, botPlot, (k) => model.v * k, {
      color: p.cold,
      width: 2.6,
      samples: 80,
    });

    // Preset dots & glowing selected band marker inside plot box
    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Unselected band markers along the straight slope-1 line
    for (const b of BANDS) {
      if (b === band) continue;
      const wB = 2 * Math.PI * BAND_SPECS[b].freqHz;
      const kB = wB / model.v;
      const sx = botPlot.px(kB);
      const sy = botPlot.py(wB);
      ctx.fillStyle = p.paper;
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Selected band glowing dot + crosshair guides
    const selX = botPlot.px(model.kSel);
    const selY = botPlot.py(model.omegaSel);
    const dotColor = model.isVacuumMatch ? p.work : p.cold;

    ctx.strokeStyle = withAlpha(dotColor, 0.55);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(selX, botBox.y + botBox.h);
    ctx.lineTo(selX, selY);
    ctx.lineTo(botBox.x, selY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Radial glow halo
    const halo = ctx.createRadialGradient(selX, selY, 2, selX, selY, 15);
    halo.addColorStop(0, withAlpha(dotColor, 0.55));
    halo.addColorStop(1, withAlpha(dotColor, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(selX, selY, 15, 0, Math.PI * 2);
    ctx.fill();

    // Crisp dot core
    ctx.fillStyle = dotColor;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(selX, selY, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Wavelength callout pill beside selected dot (flips side to avoid border clipping)
    const callout = `${L.bandShort[band]} · ${iso(`λ = ${model.lambdaStr} ${model.spec.unit}`)}`;
    ctx.font = `700 10px ${p.fontUi}`;
    ctx.direction = dir;
    const cw = ctx.measureText(callout).width + 12;
    const placeLeft = selX > botBox.x + botBox.w * 0.52;
    const cxPill = clamp(placeLeft ? selX - cw - 10 : selX + 10, botBox.x + 4, botBox.x + botBox.w - cw - 4);
    const cyPill = clamp(selY - 9, botBox.y + 4, botBox.y + botBox.h - 22);
    ctx.fillStyle = withAlpha(p.paper, 0.92);
    ctx.strokeStyle = withAlpha(dotColor, 0.72);
    ctx.lineWidth = 1.1;
    roundedRectPath(ctx, cxPill, cyPill, cw, 18, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = p.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(callout, cxPill + cw / 2, cyPill + 9.5);

    // Compact legend in open top-left corner of log-log plot (above X-ray label)
    const legX = botBox.x + 7;
    const legY = botBox.y + 5;
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.lineActive}`, legX, legY);
    if (!model.isVacuumMatch) {
      ctx.fillStyle = p.heat;
      ctx.fillText(`--- ${L.lineRef}`, legX, legY + 13);
    }

    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [model, band, epsRel, muRel, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(model.v1e8Str, model.vOverCStr, L.bandShort[band], model.lambdaStr, model.spec.unit)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.72 : 1.24}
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
                background: model.isVacuumMatch ? 'var(--work)' : 'var(--cold)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.vReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.v1e8Str}</b> ×10⁸ m/s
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
            {L.vcReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.vOverCStr}</b>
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
            {L.lamReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.lambdaStr}</b> {model.spec.unit}
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {BANDS.map((b) => (
              <Toggle
                key={b}
                label={L.bandName[b]}
                on={band === b}
                onChange={() => setBand(b)}
                swatch={
                  b === 'fm'
                    ? 'var(--ink)'
                    : b === 'microwave'
                      ? 'var(--cold)'
                      : b === 'visible'
                        ? 'var(--work)'
                        : 'var(--heat)'
                }
              />
            ))}
          </div>
          <div class="group">
            <button type="button" class="toggle" onClick={handleReset}>
              ↺ {L.resetBtn}
            </button>
          </div>
          <Slider
            label={L.epsSlider}
            min={0.25}
            max={4.0}
            step={0.25}
            value={epsRel}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setEpsRel(cleanRel(v, base.epsRel))}
          />
          <Slider
            label={L.muSlider}
            min={0.25}
            max={4.0}
            step={0.25}
            value={muRel}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setMuRel(cleanRel(v, base.muRel))}
          />
        </>
      }
    />
  );
}
