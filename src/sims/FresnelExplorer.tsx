/**
 * Fresnel amplitude and power reflection coefficients vs angle of incidence
 * (lesson 18.1, figure fig-18-1a).
 *
 * Non-magnetic lossless planar interface (mu = mu_0), course / Hecht sign convention:
 *   - r_s = (n1 cos theta1 - n2 cos theta2) / (n1 cos theta1 + n2 cos theta2),  t_s = 1 + r_s
 *   - r_p = (n2 cos theta1 - n1 cos theta2) / (n2 cos theta1 + n1 cos theta2),  t_p = 2 n1 cos theta1 / (n2 cos theta1 + n1 cos theta2)
 *   - R = |r|^2,  T = (Re(n2 cos theta2) / (n1 cos theta1)) |t|^2,  R + T = 1 identically.
 *   - Brewster's angle: theta_B = arctan(n2 / n1) where r_p = 0, R_p = 0, T_p = 1.
 *
 * Top panel: power reflectance R_s(theta_1) and R_p(theta_1) in percent across [0, 90 deg],
 * vertical marker at theta_B, shaded TIR region beyond theta_c in internal mode ("TIR — Mod. 19"),
 * and live cursor dots at theta1Deg.
 * Bottom panel: signed real amplitude coefficients r_s(theta_1) and r_p(theta_1) in [-1, +1]
 * below critical (showing r_p = 0 at theta_B and the 0 vs pi phase flip between external and
 * internal reflection), with |r| = 1 complex-phase cue in the shaded TIR region.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  brewsterAngle,
  criticalAngle,
  fresnelRp,
  fresnelRs,
  fresnelTs,
  reflectance,
  transmittance,
} from '~/physics/interfaces';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type FresnelMode = 'external' | 'internal';
export type FresnelExplorerTaskId = 'normal-glass-4pct' | 'external-brewster-glass' | 'internal-below-critical';

export interface FresnelExplorerProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  mode?: FresnelMode;
  nGlass?: number;
  theta1Deg?: number;
  tasks?: FresnelExplorerTaskId[];
}

const DEFAULT_FIG_ID = 'fig-18-1a';
const DEG = Math.PI / 180;
const SAMPLES = 360;

const STEP_PRESETS: Record<string, { mode: FresnelMode; nGlass: number; theta1Deg: number }> = {
  'normal-glass-4pct': { mode: 'external', nGlass: 1.5, theta1Deg: 0 },
  'external-brewster-glass': { mode: 'external', nGlass: 1.5, theta1Deg: 56.3 },
  'internal-below-critical': { mode: 'internal', nGlass: 1.5, theta1Deg: 30 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanMode = (v: unknown, d: FresnelMode): FresnelMode => (v === 'external' || v === 'internal' ? v : d);

const cleanNGlass = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 20) / 20, 1.2, 2.0) : d;

const cleanTheta = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 0, 89) : d;

const TEXT = {
  en: {
    task: {
      'normal-glass-4pct':
        'External incidence (air → glass, n = 1.50) at θ₁ = 0°: verify R_s = R_p = 4.0%, r_s = −0.20 (π flip), and R_s + T_s = 1.000.',
      'external-brewster-glass':
        'Dial θ₁ to Brewster’s angle (56.3° for n = 1.50): watch r_p cross zero so R_p = 0.0% (T_p = 100%) while R_s = 14.8%.',
      'internal-below-critical':
        'Switch to internal incidence (glass → air, θ₁ = 30.0° < θ_c = 41.8°): r_s > 0 (0 phase shift) and |t_s| = 1.33 > 1, yet R_s + T_s = 1.000.',
    } satisfies Record<FresnelExplorerTaskId, string>,
    label:
      'Live figure: stacked Fresnel plots showing power reflectance R_s and R_p in percent above signed amplitude reflection coefficients r_s and r_p (Hecht convention) across incident angles 0 to 90 degrees.',
    modeExternal: 'External (1.00 → n)',
    modeInternal: 'Internal (n → 1.00)',
    nGlassSlider: 'glass index n',
    thetaSlider: 'incident angle θ₁',
    reset: 'Reset',
    rsReadout: 'R_s',
    rpReadout: 'R_p',
    tbReadout: 'Brewster θ_B',
    consReadout: 'R_s + T_s',
    topTitle: (n1: number, n2: number, th: number) =>
      `Power reflectance R_s, R_p (%): n₁ = ${n1.toFixed(2)} → n₂ = ${n2.toFixed(2)}, θ₁ = ${th.toFixed(1)}°`,
    botTitle: 'Signed amplitudes r_s, r_p (Hecht: r_p(0) = −r_s(0)) — sign gives 0 vs π phase',
    xAxis: 'incident angle θ₁ (°)',
    topYAxis: 'R (%)',
    botYAxis: 'r',
    tirLabel: 'TIR — Mod. 19',
    tirAmpCue: '|r| = 1 (complex phase)',
    phaseTag: (isTir: boolean, rsRe: number, rpRe: number, tsRe: number) => {
      if (isTir) return 'TIR: |r_s| = |r_p| = 1';
      const ps = rsRe < -1e-4 ? 'π' : '0';
      const pp = Math.abs(rpRe) < 1e-3 ? 'null' : rpRe < 0 ? 'π' : '0';
      return `φ_s = ${ps}, φ_p = ${pp}, t_s = ${tsRe.toFixed(2)}`;
    },
    describe: (mode: FresnelMode, n1: number, n2: number, th: number, rsPct: number, rpPct: number, tbDeg: number, cons: number) =>
      `${mode} reflection (n1 = ${n1.toFixed(2)} to n2 = ${n2.toFixed(2)}) at theta1 = ${th.toFixed(1)} deg: R_s = ${rsPct.toFixed(1)}%, R_p = ${rpPct.toFixed(1)}%, Brewster angle = ${tbDeg.toFixed(1)} deg, R_s + T_s = ${cons.toFixed(3)}.`,
  },
  he: {
    task: {
      'normal-glass-4pct': `פגיעה חיצונית (אוויר ← זכוכית, ${iso('n = 1.50')}) ב־${iso('θ₁ = 0°')}: ודאו כי ${iso('R_s = R_p = 4.0%')}, ${iso('r_s = −0.20')} (היפוך ${iso('π')}) ו־${iso('R_s + T_s = 1.000')}.`,
      'external-brewster-glass': `כוונו את ${iso('θ₁')} לזווית ברוסטר (${iso('56.3°')} עבור ${iso('n = 1.50')}): צפו ב־${iso('r_p')} חוצה את האפס כך ש־${iso('R_p = 0.0%')} (${iso('T_p = 100%')}) בעוד ${iso('R_s = 14.8%')}.`,
      'internal-below-critical': `עברו לפגיעה פנימית (זכוכית ← אוויר, ${iso('θ₁ = 30.0° < θ_c = 41.8°')}): ${iso('r_s > 0')} (אפס היסט פאזה) ו־${iso('|t_s| = 1.33 > 1')}, אך ${iso('R_s + T_s = 1.000')}.`,
    } satisfies Record<FresnelExplorerTaskId, string>,
    label: `איור חי: שני גרפים של משוואות פרנל — החזרות ההספק ${iso('R_s')} ו־${iso('R_p')} באחוזים מעל מקדמי המשרעת המסומנים ${iso('r_s')} ו־${iso('r_p')} (מוסכמת הכט) לאורך זוויות פגיעה מ־0 עד 90 מעלות.`,
    modeExternal: `חיצונית (${iso('1.00 → n')})`,
    modeInternal: `פנימית (${iso('n → 1.00')})`,
    nGlassSlider: `מקדם השבירה של הזכוכית ${iso('n')}`,
    thetaSlider: `זווית פגיעה ${iso('θ₁')}`,
    reset: 'איפוס',
    rsReadout: iso('R_s'),
    rpReadout: iso('R_p'),
    tbReadout: `ברוסטר ${iso('θ_B')}`,
    consReadout: iso('R_s + T_s'),
    topTitle: (n1: number, n2: number, th: number) =>
      `החזרות הספק ${iso('R_s, R_p (%)')}: ${iso(`n₁ = ${n1.toFixed(2)} → n₂ = ${n2.toFixed(2)}`)}, ${iso(`θ₁ = ${th.toFixed(1)}°`)}`,
    botTitle: `משרעות מסומנות ${iso('r_s, r_p')} (הכט: ${iso('r_p(0) = −r_s(0)')}) — הסימן קובע פאזה ${iso('0')} או ${iso('π')}`,
    xAxis: `זווית פגיעה ${iso('θ₁ (°)')}`,
    topYAxis: iso('R (%)'),
    botYAxis: iso('r'),
    tirLabel: 'החזרה מלאה — מודול 19',
    tirAmpCue: `${iso('|r| = 1')} (פאזה מרוכבת)`,
    phaseTag: (isTir: boolean, rsRe: number, rpRe: number, tsRe: number) => {
      if (isTir) return `החזרה מלאה: ${iso('|r_s| = |r_p| = 1')}`;
      const ps = rsRe < -1e-4 ? 'π' : '0';
      const pp = Math.abs(rpRe) < 1e-3 ? '0 (אפס)' : rpRe < 0 ? 'π' : '0';
      return `${iso(`φ_s = ${ps}`)}, ${iso(`φ_p = ${pp}`)}, ${iso(`t_s = ${tsRe.toFixed(2)}`)}`;
    },
    describe: (mode: FresnelMode, n1: number, n2: number, th: number, rsPct: number, rpPct: number, tbDeg: number, cons: number) =>
      `החזרה ${mode === 'external' ? 'חיצונית' : 'פנימית'} (${iso(`n1 = ${n1.toFixed(2)} → n2 = ${n2.toFixed(2)}`)}) ב־${iso(`θ₁ = ${th.toFixed(1)}°`)}: ${iso(`R_s = ${rsPct.toFixed(1)}%`)}, ${iso(`R_p = ${rpPct.toFixed(1)}%`)}, זווית ברוסטר ${iso(`${tbDeg.toFixed(1)}°`)}, ${iso(`R_s + T_s = ${cons.toFixed(3)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function FresnelExplorer(props: FresnelExplorerProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    mode: cleanMode(props.mode, 'external'),
    nGlass: cleanNGlass(props.nGlass, 1.5),
    theta1Deg: cleanTheta(props.theta1Deg, 0),
  };

  const [mode, setMode] = useState<FresnelMode>(base.mode);
  const [nGlass, setNGlass] = useState<number>(base.nGlass);
  const [theta1Deg, setTheta1Deg] = useState<number>(base.theta1Deg);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is FresnelExplorerTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextMode = st.mode === 'external' || st.mode === 'internal' ? st.mode : preset?.mode;
        const nextN = typeof st.nGlass === 'number' ? cleanNGlass(st.nGlass, base.nGlass) : preset?.nGlass;
        const nextTh = typeof st.theta1Deg === 'number' ? cleanTheta(st.theta1Deg, base.theta1Deg) : preset?.theta1Deg;
        if (nextMode !== undefined) setMode(nextMode);
        if (nextN !== undefined) setNGlass(nextN);
        if (nextTh !== undefined) setTheta1Deg(nextTh);
      }),
    [figId],
  );

  const n1 = mode === 'external' ? 1.0 : nGlass;
  const n2 = mode === 'external' ? nGlass : 1.0;

  const sweep = useMemo(() => {
    const ths = new Float64Array(SAMPLES + 1);
    const RsArr = new Float64Array(SAMPLES + 1);
    const RpArr = new Float64Array(SAMPLES + 1);
    const rsArr = new Float64Array(SAMPLES + 1);
    const rpArr = new Float64Array(SAMPLES + 1);

    const thetaBDeg = brewsterAngle(n1, n2) / DEG;
    const thetaCDeg = n1 > n2 ? criticalAngle(n1, n2) / DEG : null;

    for (let i = 0; i <= SAMPLES; i++) {
      const degVal = (i / SAMPLES) * 90;
      const rad = Math.min(degVal * DEG, Math.PI / 2);
      ths[i] = degVal;
      RsArr[i] = reflectance(n1, n2, rad, 's') * 100;
      RpArr[i] = reflectance(n1, n2, rad, 'p') * 100;
      const rsC = fresnelRs(n1, n2, rad);
      const rpC = fresnelRp(n1, n2, rad);
      rsArr[i] = rsC.re;
      rpArr[i] = rpC.re;
    }

    return { ths, RsArr, RpArr, rsArr, rpArr, thetaBDeg, thetaCDeg };
  }, [n1, n2]);

  const current = useMemo(() => {
    const rad = theta1Deg * DEG;
    const isTir = sweep.thetaCDeg !== null && theta1Deg > sweep.thetaCDeg + 1e-6;
    const Rs = reflectance(n1, n2, rad, 's');
    const Rp = reflectance(n1, n2, rad, 'p');
    const Ts = transmittance(n1, n2, rad, 's');
    const Tp = transmittance(n1, n2, rad, 'p');
    const rsC = fresnelRs(n1, n2, rad);
    const rpC = fresnelRp(n1, n2, rad);
    const tsC = fresnelTs(n1, n2, rad);
    return {
      isTir,
      RsPct: Rs * 100,
      RpPct: Rp * 100,
      TsPct: Ts * 100,
      TpPct: Tp * 100,
      conservationSum: Rs + Ts,
      rsRe: rsC.re,
      rpRe: rpC.re,
      tsRe: tsC.re,
    };
  }, [n1, n2, theta1Deg, sweep.thetaCDeg]);

  useEffect(() => {
    setLive(L.describe(mode, n1, n2, theta1Deg, current.RsPct, current.RpPct, sweep.thetaBDeg, current.conservationSum));
    const t = props.tasks;
    if (t?.includes('normal-glass-4pct') && mode === 'external' && Math.abs(nGlass - 1.5) < 0.06 && theta1Deg <= 1.0) {
      markTask(`${figId}:normal-glass-4pct`);
    }
    if (t?.includes('external-brewster-glass') && mode === 'external' && Math.abs(theta1Deg - sweep.thetaBDeg) <= 0.6) {
      markTask(`${figId}:external-brewster-glass`);
    }
    if (
      t?.includes('internal-below-critical') &&
      mode === 'internal' &&
      sweep.thetaCDeg !== null &&
      theta1Deg >= 10 &&
      theta1Deg < sweep.thetaCDeg - 1.0
    ) {
      markTask(`${figId}:internal-below-critical`);
    }
  }, [mode, n1, n2, nGlass, theta1Deg, current.RsPct, current.RpPct, current.conservationSum, sweep.thetaBDeg, sweep.thetaCDeg, figId]);

  const handleReset = () => {
    setMode(base.mode);
    setNGlass(base.nGlass);
    setTheta1Deg(base.theta1Deg);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const splitY = vw.h * 0.53;
    const leftPad = narrow ? 44 : 50;
    const rightPad = 14;

    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: rightPad, t: 24, b: 16 });
    const botBox = insetBox({ x: 0, y: splitY + 2, w: vw.w, h: vw.h - splitY - 2 }, { l: leftPad, r: rightPad, t: 22, b: 38 });
    const xTicks = narrow ? [0, 30, 60, 90] : [0, 15, 30, 45, 60, 75, 90];

    // ==================== 1. TOP PANEL: R_s & R_p (%) ====================
    const topPlot = makePlot(
      topBox,
      { min: 0, max: 90, ticks: xTicks, format: () => '' },
      { min: 0, max: 100, ticks: [0, 25, 50, 75, 100], format: (v) => v.toFixed(0), label: L.topYAxis },
    );
    drawAxes(ctx, topPlot, p, { dir });

    // Top title
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(n1, n2, theta1Deg), 12, 10, Math.max(80, vw.w - 104));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x, topBox.y - 2, topBox.w, topBox.h + 4);
    ctx.clip();

    // Shaded TIR zone in internal mode
    if (sweep.thetaCDeg !== null) {
      const xc = topPlot.px(sweep.thetaCDeg);
      ctx.fillStyle = withAlpha(p.work, 0.13);
      ctx.fillRect(xc, topBox.y, topBox.x + topBox.w - xc, topBox.h);

      ctx.strokeStyle = withAlpha(p.work, 0.55);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(xc, topBox.y);
      ctx.lineTo(xc, topBox.y + topBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      const tirMidX = 0.5 * (xc + topBox.x + topBox.w);
      ctx.font = `700 9.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = p.work;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(L.tirLabel, tirMidX, topBox.y + topBox.h * 0.52, Math.max(40, topBox.x + topBox.w - xc - 8));

      ctx.font = `600 9px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`θ_c = ${sweep.thetaCDeg.toFixed(1)}°`, xc + 4, topBox.y + topBox.h - 4);
    }

    // Brewster marker line
    const xBTop = topPlot.px(sweep.thetaBDeg);
    ctx.strokeStyle = withAlpha(p.heat, 0.65);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xBTop, topBox.y);
    ctx.lineTo(xBTop, topBox.y + topBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.heat;
    ctx.textAlign = sweep.thetaBDeg > 65 ? 'right' : 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`θ_B = ${sweep.thetaBDeg.toFixed(1)}°`, sweep.thetaBDeg > 65 ? xBTop - 4 : xBTop + 4, topBox.y + 4);

    // R_s curve (solid cold)
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= SAMPLES; i++) {
      const sx = topPlot.px(sweep.ths[i]);
      const sy = topPlot.py(sweep.RsArr[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // R_p curve (solid heat)
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i <= SAMPLES; i++) {
      const sx = topPlot.px(sweep.ths[i]);
      const sy = topPlot.py(sweep.RpArr[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Live cursor & dots on top panel
    const curXTop = topPlot.px(theta1Deg);
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curXTop, topBox.y);
    ctx.lineTo(curXTop, topBox.y + topBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const [val, col] of [
      [current.RsPct, p.cold],
      [current.RpPct, p.heat],
    ] as const) {
      const cy = topPlot.py(val);
      ctx.fillStyle = col;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(curXTop, cy, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Compact legend top-left inside top plot
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText('— R_s (TE)', topBox.x + 8, topBox.y + 5);
    ctx.fillStyle = p.heat;
    ctx.fillText('— R_p (TM)', topBox.x + 8, topBox.y + 18);
    ctx.restore();

    // ==================== 2. BOTTOM PANEL: signed r_s & r_p ====================
    const botPlot = makePlot(
      botBox,
      { min: 0, max: 90, ticks: xTicks, format: (v) => v.toFixed(0), label: L.xAxis },
      { min: -1, max: 1, ticks: [-1, -0.5, 0, 0.5, 1], format: (v) => (Math.abs(v) < 1e-9 ? '0' : v.toFixed(1)), label: L.botYAxis },
    );
    drawAxes(ctx, botPlot, p, { dir });

    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 18, Math.max(80, botBox.w - 4));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Zero line r = 0
    const yZero = botPlot.py(0);
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(botBox.x, yZero);
    ctx.lineTo(botBox.x + botBox.w, yZero);
    ctx.stroke();
    ctx.setLineDash([]);

    // TIR shading in bottom panel
    const cutoffDeg = sweep.thetaCDeg ?? 90;
    if (sweep.thetaCDeg !== null) {
      const xc = botPlot.px(sweep.thetaCDeg);
      ctx.fillStyle = withAlpha(p.work, 0.13);
      ctx.fillRect(xc, botBox.y, botBox.x + botBox.w - xc, botBox.h);

      ctx.strokeStyle = withAlpha(p.work, 0.55);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(xc, botBox.y);
      ctx.lineTo(xc, botBox.y + botBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Dashed |r| = 1 line across TIR zone
      const yOne = botPlot.py(1);
      ctx.strokeStyle = withAlpha(p.work, 0.85);
      ctx.lineWidth = 2.0;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(xc, yOne);
      ctx.lineTo(botBox.x + botBox.w, yOne);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `600 9px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = p.work;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(L.tirAmpCue, 0.5 * (xc + botBox.x + botBox.w), botBox.y + botBox.h * 0.54, Math.max(40, botBox.x + botBox.w - xc - 8));
    }

    // Brewster zero-crossing marker on r = 0
    const xBBot = botPlot.px(sweep.thetaBDeg);
    ctx.strokeStyle = withAlpha(p.heat, 0.55);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xBBot, botBox.y);
    ctx.lineTo(xBBot, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // r_s curve (below critical)
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.3;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let startedS = false;
    for (let i = 0; i <= SAMPLES; i++) {
      if (sweep.ths[i] > cutoffDeg + 1e-6) break;
      const sx = botPlot.px(sweep.ths[i]);
      const sy = botPlot.py(sweep.rsArr[i]);
      if (!startedS) {
        ctx.moveTo(sx, sy);
        startedS = true;
      } else {
        ctx.lineTo(sx, sy);
      }
    }
    ctx.stroke();

    // r_p curve (below critical)
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    let startedP = false;
    for (let i = 0; i <= SAMPLES; i++) {
      if (sweep.ths[i] > cutoffDeg + 1e-6) break;
      const sx = botPlot.px(sweep.ths[i]);
      const sy = botPlot.py(sweep.rpArr[i]);
      if (!startedP) {
        ctx.moveTo(sx, sy);
        startedP = true;
      } else {
        ctx.lineTo(sx, sy);
      }
    }
    ctx.stroke();

    // Highlight Brewster zero dot on r_p = 0
    ctx.fillStyle = p.paper;
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(xBBot, yZero, 4.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Live cursor & dots on bottom panel
    const curXBot = botPlot.px(theta1Deg);
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curXBot, botBox.y);
    ctx.lineTo(curXBot, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    if (!current.isTir) {
      for (const [val, col] of [
        [current.rsRe, p.cold],
        [current.rpRe, p.heat],
      ] as const) {
        const cy = botPlot.py(val);
        ctx.fillStyle = col;
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.arc(curXBot, cy, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      const cy = botPlot.py(1);
      ctx.fillStyle = p.work;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(curXBot, cy, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Compact phase & t_s pill (bottom-left of bottom panel)
    const pillText = L.phaseTag(current.isTir, current.rsRe, current.rpRe, current.tsRe);
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    const pillW = Math.min(botBox.w * 0.72, ctx.measureText(pillText).width + 14);
    const pillH = 18;
    const pillX = botBox.x + 6;
    const pillY = botBox.y + botBox.h - pillH - 5;
    ctx.fillStyle = withAlpha(p.paper, 0.9);
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = p.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, pillX + pillW * 0.5, pillY + pillH * 0.5 + 0.5, pillW - 8);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [mode, nGlass, theta1Deg, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(mode, n1, n2, theta1Deg, current.RsPct, current.RpPct, sweep.thetaBDeg, current.conservationSum)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.8 : 1.36}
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
            {L.rsReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{current.RsPct.toFixed(1)}</b>%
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
            {L.rpReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{current.RpPct.toFixed(1)}</b>%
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
            {L.tbReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{sweep.thetaBDeg.toFixed(1)}</b>°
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
            {L.consReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{current.conservationSum.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            <Toggle
              label={L.modeExternal}
              on={mode === 'external'}
              onChange={() => setMode('external')}
              swatch="var(--cold)"
            />
            <Toggle
              label={L.modeInternal}
              on={mode === 'internal'}
              onChange={() => setMode('internal')}
              swatch="var(--work)"
            />
            <button type="button" class="toggle" onClick={handleReset}>
              ↺ {L.reset}
            </button>
          </div>
          <Slider
            label={L.nGlassSlider}
            min={1.2}
            max={2.0}
            step={0.05}
            value={nGlass}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setNGlass(cleanNGlass(v, base.nGlass))}
          />
          <Slider
            label={L.thetaSlider}
            min={0}
            max={89}
            step={0.1}
            value={theta1Deg}
            format={(v) => `${v.toFixed(1)}°`}
            onChange={(v) => setTheta1Deg(cleanTheta(v, base.theta1Deg))}
          />
        </>
      }
    />
  );
}
