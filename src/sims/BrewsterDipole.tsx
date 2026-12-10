/**
 * Brewster's angle dipole radiation null and reflected polarization degree
 * (lesson 34.1, figure fig-34-1b).
 *
 * Physics:
 *   - Air (n1 = 1.00) onto lossless dielectric (glass 1.50, water 1.333, diamond 2.417).
 *   - Snell's law: sin(theta_2) = sin(theta_1) / n2.
 *   - Transmitted p-polarized field drives interface dipoles along p_hat = (cos theta_2, -sin theta_2),
 *     perpendicular to k_t = (sin theta_2, cos theta_2).
 *   - Dipole radiation pattern I(psi) ~ sin^2(psi) has exact zero along +-p_hat.
 *     When theta_1 + theta_2 = 90 deg (theta_1 = theta_B = arctan(n2/n1)), p_hat aligns identically
 *     with the reflected ray k_r = (sin theta_1, -cos theta_1), killing r_p (R_p = 0%, T_p = 100%)
 *     and making reflected light 100% s-polarized!
 *
 * Top panel: ray geometry, oscillating interface dipole with live figure-8 sin^2(psi) radiation
 * pattern, right-angle cue when theta_1 + theta_2 = 90 deg, and s/p polarization cues on rays.
 * Bottom panel: degree of linear polarization of reflected unpolarized light
 * P(theta_1) = 100 * (R_s - R_p) / (R_s + R_p) (%) peaking at 100% at theta_B.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  brewsterAngle,
  reflectance,
  reflectedPolarizationDegree,
  snellAngle,
  transmittance,
} from '~/physics/interfaces';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type BrewsterMediumId = 'glass' | 'water' | 'diamond';
export type BrewsterDipoleTaskId = 'dipole-at-brewster' | 'dipole-off-brewster' | 'dipole-water-glare';

export interface BrewsterDipoleProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  medium?: BrewsterMediumId;
  theta1Deg?: number;
  tasks?: BrewsterDipoleTaskId[];
}

const DEFAULT_FIG_ID = 'fig-34-1b';
const DEG = Math.PI / 180;
const SAMPLES = 360;

const MEDIA: Record<BrewsterMediumId, { n2: number }> = {
  glass: { n2: 1.5 },
  water: { n2: 1.333 },
  diamond: { n2: 2.417 },
};
const MEDIUM_IDS: BrewsterMediumId[] = ['glass', 'water', 'diamond'];

const STEP_PRESETS: Record<string, { medium: BrewsterMediumId; theta1Deg: number }> = {
  'dipole-at-brewster': { medium: 'glass', theta1Deg: 56.3 },
  'dipole-off-brewster': { medium: 'glass', theta1Deg: 30.0 },
  'dipole-water-glare': { medium: 'water', theta1Deg: 53.1 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanMedium = (v: unknown, d: BrewsterMediumId): BrewsterMediumId =>
  v === 'glass' || v === 'water' || v === 'diamond' ? v : d;

const cleanTheta = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 5, 85) : d;

const TEXT = {
  en: {
    task: {
      'dipole-at-brewster':
        'Glass (n = 1.50) at θ₁ = 56.3°: watch the dipole null point straight along the reflected ray (θ₁ + θ₂ = 90.0°, R_p = 0.0%, T_p = 100.0%, P = 100.0%).',
      'dipole-off-brewster':
        'Move off Brewster to θ₁ = 30.0°: θ₁ + θ₂ = 49.5° ≠ 90°, so the dipole radiates partially along the reflected ray (R_p = 2.5%, P = 39.2%).',
      'dipole-water-glare':
        'Switch to water (n = 1.333) at θ₁ = 53.1°: reflected lake glare is 100% horizontally (s-) polarized, letting vertical polarizing sunglasses kill it completely.',
    } satisfies Record<BrewsterDipoleTaskId, string>,
    label:
      'Live figure: ray and oscillating dipole radiation pattern at an air-dielectric interface above the reflected-light polarization degree curve peaking at 100 percent at Brewster angle.',
    medium: {
      glass: 'Glass (1.50)',
      water: 'Water (1.333)',
      diamond: 'Diamond (2.417)',
    } satisfies Record<BrewsterMediumId, string>,
    thetaSlider: 'incident angle θ₁',
    play: 'Animate',
    pause: 'Pause',
    reset: 'Reset',
    sumReadout: 'θ₁ + θ₂',
    rpReadout: 'R_p',
    tpReadout: 'T_p',
    polReadout: 'Polarization P',
    topTitle: (mat: string, th1: number, th2: number) =>
      `Dipole radiation null — air → ${mat}: θ₁ = ${th1.toFixed(1)}°, θ₂ = ${th2.toFixed(1)}°`,
    botTitle: 'Degree of polarization of reflected unpolarized light: P = (R_s − R_p) / (R_s + R_p)',
    xAxis: 'incident angle θ₁ (°)',
    botYAxis: 'P (%)',
    airLabel: 'Air (n₁ = 1.00)',
    medLabel: (mat: string) => mat,
    nullBadge: 'θ₁ + θ₂ = 90°: dipole null kills R_p (T_p = 100%)',
    nullBadgeNarrow: '90°: dipole null (R_p = 0)',
    offBadge: (sum: number) => `θ₁ + θ₂ = ${sum.toFixed(1)}° (dipole radiates to k_r)`,
    offBadgeNarrow: (sum: number) => `θ₁ + θ₂ = ${sum.toFixed(1)}°`,
    rayInc: 'k_i (s + p)',
    rayRefBrewster: 'k_r (100% s only)',
    rayRef: 'k_r (s + p)',
    rayTrans: 'k_t',
    describe: (mat: string, th1: number, sum: number, rpPct: number, tpPct: number, polPct: number) =>
      `Air to ${mat} at theta1 = ${th1.toFixed(1)} deg: theta1 + theta2 = ${sum.toFixed(1)} deg, R_p = ${rpPct.toFixed(1)}%, T_p = ${tpPct.toFixed(1)}%, reflected polarization P = ${polPct.toFixed(1)}%.`,
  },
  he: {
    task: {
      'dipole-at-brewster': `זכוכית (${iso('n = 1.50')}) ב־${iso('θ₁ = 56.3°')}: צפו באפס הקרינה של הדיפול מצביע ישירות לאורך הקרן המוחזרת (${iso('θ₁ + θ₂ = 90.0°')}, ${iso('R_p = 0.0%')}, ${iso('T_p = 100.0%')}, ${iso('P = 100.0%')}).`,
      'dipole-off-brewster': `התרחקו מברוסטר אל ${iso('θ₁ = 30.0°')}: ${iso('θ₁ + θ₂ = 49.5° ≠ 90°')}, ולכן הדיפול מקרין חלקית לאורך הקרן המוחזרת (${iso('R_p = 2.5%')}, ${iso('P = 39.2%')}).`,
      'dipole-water-glare': `עברו למים (${iso('n = 1.333')}) ב־${iso('θ₁ = 53.1°')}: סנוור האגם המוחזר מקוטב ${iso('100%')} אופקית (קיטוב ${iso('s')}), ולכן משקפי שמש מקוטבים אנכית חוסמים אותו לגמרי.`,
    } satisfies Record<BrewsterDipoleTaskId, string>,
    label: `איור חי: קרניים ודיפול מתנודד בגבול אוויר–דיאלקטרי עם תבנית קרינה בצורת ספרה 8 מעל עקומת דרגת הקיטוב של האור המוחזר המגיעה ל־100 אחוז בזווית ברוסטר.`,
    medium: {
      glass: `זכוכית (${iso('1.50')})`,
      water: `מים (${iso('1.333')})`,
      diamond: `יהלום (${iso('2.417')})`,
    } satisfies Record<BrewsterMediumId, string>,
    thetaSlider: `זווית פגיעה ${iso('θ₁')}`,
    play: 'הפעלה',
    pause: 'השהיה',
    reset: 'איפוס',
    sumReadout: iso('θ₁ + θ₂'),
    rpReadout: iso('R_p'),
    tpReadout: iso('T_p'),
    polReadout: `קיטוב ${iso('P')}`,
    topTitle: (mat: string, th1: number, th2: number) =>
      `אפס הקרינה של הדיפול — אוויר ← ${mat}: ${iso(`θ₁ = ${th1.toFixed(1)}°`)}, ${iso(`θ₂ = ${th2.toFixed(1)}°`)}`,
    botTitle: `דרגת הקיטוב של אור בלתי מקוטב מוחזר: ${iso('P = (R_s − R_p) / (R_s + R_p)')}`,
    xAxis: `זווית פגיעה ${iso('θ₁ (°)')}`,
    botYAxis: iso('P (%)'),
    airLabel: `אוויר (${iso('n₁ = 1.00')})`,
    medLabel: (mat: string) => mat,
    nullBadge: `${iso('θ₁ + θ₂ = 90°')}: אפס הדיפול מאפס את ${iso('R_p')} (${iso('T_p = 100%')})`,
    nullBadgeNarrow: `${iso('90°')}: אפס דיפול (${iso('R_p = 0')})`,
    offBadge: (sum: number) => `${iso(`θ₁ + θ₂ = ${sum.toFixed(1)}°`)} (הדיפול מקרין אל ${iso('k_r')})`,
    offBadgeNarrow: (sum: number) => iso(`θ₁ + θ₂ = ${sum.toFixed(1)}°`),
    rayInc: iso('k_i (s + p)'),
    rayRefBrewster: `${iso('k_r')} (${iso('100% s')} בלבד)`,
    rayRef: iso('k_r (s + p)'),
    rayTrans: iso('k_t'),
    describe: (mat: string, th1: number, sum: number, rpPct: number, tpPct: number, polPct: number) =>
      `אוויר אל ${mat} ב־${iso(`θ₁ = ${th1.toFixed(1)}°`)}: ${iso(`θ₁ + θ₂ = ${sum.toFixed(1)}°`)}, ${iso(`R_p = ${rpPct.toFixed(1)}%`)}, ${iso(`T_p = ${tpPct.toFixed(1)}%`)}, דרגת קיטוב מוחזר ${iso(`P = ${polPct.toFixed(1)}%`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function BrewsterDipole(props: BrewsterDipoleProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    medium: cleanMedium(props.medium, 'glass'),
    theta1Deg: cleanTheta(props.theta1Deg, 56.3),
  };

  const [medium, setMedium] = useState<BrewsterMediumId>(base.medium);
  const [theta1Deg, setTheta1Deg] = useState<number>(base.theta1Deg);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');
  const phaseRef = useRef<number>(0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is BrewsterDipoleTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextM = cleanMedium(st.medium, preset?.medium ?? base.medium);
        const nextTh = typeof st.theta1Deg === 'number' ? cleanTheta(st.theta1Deg, base.theta1Deg) : preset?.theta1Deg;
        if (st.medium !== undefined || preset?.medium !== undefined) setMedium(nextM);
        if (nextTh !== undefined) setTheta1Deg(nextTh);
      }),
    [figId],
  );

  const n1 = 1.0;
  const n2 = MEDIA[medium].n2;

  const sweep = useMemo(() => {
    const ths = new Float64Array(SAMPLES + 1);
    const pols = new Float64Array(SAMPLES + 1);
    const thetaBDeg = brewsterAngle(n1, n2) / DEG;

    for (let i = 0; i <= SAMPLES; i++) {
      const d = (i / SAMPLES) * 90;
      const rad = Math.min(d * DEG, Math.PI / 2);
      ths[i] = d;
      pols[i] = reflectedPolarizationDegree(n1, n2, rad) * 100;
    }
    return { ths, pols, thetaBDeg };
  }, [n2]);

  const current = useMemo(() => {
    const rad = theta1Deg * DEG;
    const sn = snellAngle(n1, n2, rad);
    const theta2Deg = (sn.theta2 ?? 0) / DEG;
    const angleSumDeg = theta1Deg + theta2Deg;
    const Rs = reflectance(n1, n2, rad, 's');
    const Rp = reflectance(n1, n2, rad, 'p');
    const Tp = transmittance(n1, n2, rad, 'p');
    const polPct = reflectedPolarizationDegree(n1, n2, rad) * 100;
    const atBrewster = Math.abs(angleSumDeg - 90) < 0.7;
    return {
      theta2Deg,
      angleSumDeg,
      Rs,
      Rp,
      RpPct: Rp * 100,
      TpPct: Tp * 100,
      polPct,
      atBrewster,
    };
  }, [n2, theta1Deg]);

  useEffect(() => {
    setLive(L.describe(L.medium[medium], theta1Deg, current.angleSumDeg, current.RpPct, current.TpPct, current.polPct));
    const t = props.tasks;
    if (t?.includes('dipole-at-brewster') && medium === 'glass' && current.atBrewster) {
      markTask(`${figId}:dipole-at-brewster`);
    }
    if (t?.includes('dipole-off-brewster') && medium === 'glass' && Math.abs(theta1Deg - 30) <= 3.0) {
      markTask(`${figId}:dipole-off-brewster`);
    }
    if (t?.includes('dipole-water-glare') && medium === 'water' && current.atBrewster) {
      markTask(`${figId}:dipole-water-glare`);
    }
  }, [medium, theta1Deg, current.angleSumDeg, current.RpPct, current.TpPct, current.polPct, current.atBrewster, figId]);

  const handleReset = () => {
    setMedium(base.medium);
    setTheta1Deg(base.theta1Deg);
    setPlaying(true);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    if (playing) {
      phaseRef.current = (t * 3.8) % (Math.PI * 2);
    }
    const osc = Math.sin(phaseRef.current);

    const splitY = vw.h * 0.59;
    const leftPad = narrow ? 44 : 50;
    const rightPad = 14;

    const stageBox = { x: 10, y: 26, w: vw.w - 20, h: splitY - 34 };
    const botBox = insetBox({ x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 }, { l: leftPad, r: rightPad, t: 22, b: 38 });
    const xTicks = narrow ? [0, 30, 60, 90] : [0, 15, 30, 45, 60, 75, 90];

    // ==================== 1. TOP PANEL: RAYS + DIPOLE RADIATION DONUT ====================
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(L.medium[medium], theta1Deg, current.theta2Deg), 12, 8, Math.max(80, vw.w - 104));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(stageBox.x, stageBox.y, stageBox.w, stageBox.h, 8);
    ctx.clip();

    const cx = stageBox.x + stageBox.w * 0.48;
    const cy = stageBox.y + stageBox.h * 0.54;

    // Upper medium (air) & lower medium (dielectric)
    ctx.fillStyle = withAlpha(p.cold, 0.03);
    ctx.fillRect(stageBox.x, stageBox.y, stageBox.w, cy - stageBox.y);
    ctx.fillStyle = withAlpha(p.cold, medium === 'diamond' ? 0.16 : medium === 'glass' ? 0.12 : 0.09);
    ctx.fillRect(stageBox.x, cy, stageBox.w, stageBox.y + stageBox.h - cy);

    // Interface line
    ctx.strokeStyle = withAlpha(p.cold, 0.65);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(stageBox.x, cy);
    ctx.lineTo(stageBox.x + stageBox.w, cy);
    ctx.stroke();

    // Dashed surface normal
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, stageBox.y + 6);
    ctx.lineTo(cx, stageBox.y + stageBox.h - 6);
    ctx.stroke();
    ctx.setLineDash([]);

    // Medium labels (left side)
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.airLabel, stageBox.x + 8, stageBox.y + 6);
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.medLabel(L.medium[medium]), stageBox.x + 8, stageBox.y + stageBox.h - 6);

    const th1 = theta1Deg * DEG;
    const th2 = current.theta2Deg * DEG;
    const rayLen = Math.min(stageBox.w * 0.4, stageBox.h * 0.48);

    // Unit direction vectors in canvas coords (+x right, +y down)
    // Incident: arrives from (-sin th1, -cos th1) toward (cx, cy)
    const incStartX = cx - rayLen * Math.sin(th1);
    const incStartY = cy - rayLen * Math.cos(th1);
    // Reflected: leaves (cx, cy) along (+sin th1, -cos th1)
    const krX = Math.sin(th1);
    const krY = -Math.cos(th1);
    const refEndX = cx + rayLen * krX;
    const refEndY = cy + rayLen * krY;
    // Transmitted: leaves (cx, cy) along (+sin th2, +cos th2)
    const ktX = Math.sin(th2);
    const ktY = Math.cos(th2);
    const transLen = Math.min(rayLen, (stageBox.y + stageBox.h - cy - 10) / Math.max(0.25, Math.cos(th2)));
    const transEndX = cx + transLen * ktX;
    const transEndY = cy + transLen * ktY;

    // Dipole axis unit vector p_hat perpendicular to k_t: (+cos th2, -sin th2)
    const pxDir = Math.cos(th2);
    const pyDir = -Math.sin(th2);

    // Draw figure-8 dipole radiation pattern I(psi) ~ sin^2(psi) centred on interface
    const dipoleMaxR = Math.min(stageBox.h * 0.34, 58);
    const pulseScale = 0.92 + 0.08 * Math.abs(osc);
    const dipAngle = Math.atan2(pyDir, pxDir);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = withAlpha(p.heat, 0.14);
    ctx.strokeStyle = withAlpha(p.heat, 0.65);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    const N_DONUT = 120;
    for (let i = 0; i <= N_DONUT; i++) {
      const a = (i / N_DONUT) * Math.PI * 2;
      const psi = a - dipAngle;
      const r = dipoleMaxR * pulseScale * Math.sin(psi) * Math.sin(psi);
      const x = r * Math.cos(a);
      const y = r * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Dashed null axis line along +-p_hat (dipole oscillation axis)
    ctx.strokeStyle = withAlpha(p.heat, 0.5);
    ctx.lineWidth = 1.0;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(-pxDir * dipoleMaxR * 0.9, -pyDir * dipoleMaxR * 0.9);
    ctx.lineTo(pxDir * dipoleMaxR * 0.9, pyDir * dipoleMaxR * 0.9);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Helper: draw ray with arrowhead
    const drawRay = (x0: number, y0: number, x1: number, y1: number, color: string, width: number, dashed = false) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      if (dashed) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const mx = x0 + (x1 - x0) * 0.62;
      const my = y0 + (y1 - y0) * 0.62;
      ctx.beginPath();
      ctx.moveTo(mx + 6 * Math.cos(ang), my + 6 * Math.sin(ang));
      ctx.lineTo(mx - 4 * Math.cos(ang - 0.55), my - 4 * Math.sin(ang - 0.55));
      ctx.lineTo(mx - 4 * Math.cos(ang + 0.55), my - 4 * Math.sin(ang + 0.55));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    // Helper: draw s-dots (out-of-page) and p-arrows (in-plane perpendicular) along a ray
    const drawPolMarkers = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      showS: boolean,
      pStrength: number,
    ) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 20) return;
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const fracs = [0.34, 0.78];
      for (const f of fracs) {
        const mx = x0 + dx * f;
        const my = y0 + dy * f;
        if (pStrength > 0.02) {
          const half = 8 * clamp(pStrength, 0.28, 1);
          ctx.save();
          ctx.strokeStyle = withAlpha(p.heat, clamp(pStrength * 1.15, 0.15, 0.95));
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(mx - nx * half, my - ny * half);
          ctx.lineTo(mx + nx * half, my + ny * half);
          ctx.stroke();
          ctx.restore();
        }
        if (showS) {
          ctx.save();
          ctx.fillStyle = p.paper;
          ctx.strokeStyle = p.cold;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(mx, my, 3.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = p.cold;
          ctx.beginPath();
          ctx.arc(mx, my, 1.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    };

    // 1) Incident ray (both s and p)
    drawRay(incStartX, incStartY, cx, cy, p.ink, 2.4);
    drawPolMarkers(incStartX, incStartY, cx, cy, true, 1.0);

    // 2) Transmitted ray (always strong)
    drawRay(cx, cy, transEndX, transEndY, p.work, 2.4);
    drawPolMarkers(cx, cy, transEndX, transEndY, true, 0.95);

    // 3) Reflected ray (width/opacity reflects R_s; p-markers vanish cleanly at Brewster!)
    const refColor = current.atBrewster ? p.cold : withAlpha(p.cold, 0.85);
    const refWidth = 1.5 + 1.8 * Math.sqrt(current.Rs);
    drawRay(cx, cy, refEndX, refEndY, refColor, refWidth);
    const pVisual = Math.sqrt(current.Rp) / Math.max(0.12, Math.sqrt(current.Rs));
    drawPolMarkers(cx, cy, refEndX, refEndY, true, current.atBrewster ? 0 : clamp(pVisual, 0, 1));

    // Right-angle square between k_r and k_t when theta_1 + theta_2 == 90 deg
    if (current.atBrewster) {
      const sq = 13;
      const p1x = cx + krX * sq;
      const p1y = cy + krY * sq;
      const p2x = cx + (krX + ktX) * sq;
      const p2y = cy + (krY + ktY) * sq;
      const p3x = cx + ktX * sq;
      const p3y = cy + ktY * sq;
      ctx.strokeStyle = p.work;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.lineTo(p3x, p3y);
      ctx.stroke();
    }

    // Live oscillating dipole (double-headed charge pair oscillating along p_hat at interface)
    const dipAmp = 14 * (0.35 + 0.65 * Math.abs(osc));
    const dipSign = osc >= 0 ? 1 : -1;
    const plusX = cx + pxDir * dipAmp * dipSign;
    const plusY = cy + pyDir * dipAmp * dipSign;
    const minusX = cx - pxDir * dipAmp * dipSign;
    const minusY = cy - pyDir * dipAmp * dipSign;

    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(minusX, minusY);
    ctx.lineTo(plusX, plusY);
    ctx.stroke();

    // Positive & negative dipole endpoints
    ctx.fillStyle = p.heat;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(plusX, plusY, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = p.cold;
    ctx.beginPath();
    ctx.arc(minusX, minusY, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Ray labels
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.ink;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.rayInc, incStartX + 18, Math.max(stageBox.y + 18, incStartY + 12));

    ctx.fillStyle = current.atBrewster ? p.cold : p.ink2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      current.atBrewster ? L.rayRefBrewster : L.rayRef,
      Math.min(stageBox.x + stageBox.w - 92, refEndX - 10),
      Math.max(stageBox.y + 22, refEndY + 8),
    );

    ctx.fillStyle = p.work;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.rayTrans, transEndX + 6, Math.min(stageBox.y + stageBox.h - 16, transEndY - 8));

    // Status pill (bottom-right of top stage)
    const badgeStr = current.atBrewster
      ? narrow
        ? L.nullBadgeNarrow
        : L.nullBadge
      : narrow
        ? L.offBadgeNarrow(current.angleSumDeg)
        : L.offBadge(current.angleSumDeg);
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    const badgeCol = current.atBrewster ? p.work : p.heat;
    const bW = Math.min(stageBox.w * 0.66, ctx.measureText(badgeStr).width + 14);
    const bH = 19;
    const bX = stageBox.x + stageBox.w - bW - 6;
    const bY = stageBox.y + stageBox.h - bH - 6;
    ctx.fillStyle = withAlpha(p.paper, 0.92);
    ctx.strokeStyle = withAlpha(badgeCol, 0.7);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(bX, bY, bW, bH, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = badgeCol;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeStr, bX + bW * 0.5, bY + bH * 0.5 + 0.5, bW - 8);
    ctx.restore();

    // ==================== 2. BOTTOM PANEL: REFLECTED POLARIZATION P(theta_1) ====================
    const botPlot = makePlot(
      botBox,
      { min: 0, max: 90, ticks: xTicks, format: (v) => v.toFixed(0), label: L.xAxis },
      { min: 0, max: 100, ticks: [0, 50, 100], format: (v) => v.toFixed(0), label: L.botYAxis },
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

    // Soft fill under P(theta_1)
    const yZeroP = botPlot.py(0);
    ctx.fillStyle = withAlpha(p.cold, 0.14);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), yZeroP);
    for (let i = 0; i <= SAMPLES; i++) {
      ctx.lineTo(botPlot.px(sweep.ths[i]), botPlot.py(sweep.pols[i]));
    }
    ctx.lineTo(botPlot.px(90), yZeroP);
    ctx.closePath();
    ctx.fill();

    // Brewster marker line peaking at 100%
    const xB = botPlot.px(sweep.thetaBDeg);
    ctx.strokeStyle = withAlpha(p.heat, 0.65);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xB, botBox.y);
    ctx.lineTo(xB, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.heat;
    ctx.textAlign = sweep.thetaBDeg > 60 ? 'right' : 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`θ_B = ${sweep.thetaBDeg.toFixed(1)}° (100%)`, sweep.thetaBDeg > 60 ? xB - 5 : xB + 5, botBox.y + 4);

    // P(theta_1) curve
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= SAMPLES; i++) {
      const sx = botPlot.px(sweep.ths[i]);
      const sy = botPlot.py(sweep.pols[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Live cursor & dot
    const curX = botPlot.px(theta1Deg);
    const curY = botPlot.py(current.polPct);
    const dotCol = current.atBrewster ? p.work : p.cold;
    ctx.strokeStyle = withAlpha(dotCol, 0.65);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, botBox.y);
    ctx.lineTo(curX, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = dotCol;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(curX, curY, 5.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [medium, theta1Deg, playing, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(L.medium[medium], theta1Deg, current.angleSumDeg, current.RpPct, current.TpPct, current.polPct)}`}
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
            {L.sumReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{current.angleSumDeg.toFixed(1)}</b>°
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
                background: 'var(--work)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.tpReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{current.TpPct.toFixed(1)}</b>%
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
            {L.polReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{current.polPct.toFixed(1)}</b>%
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {MEDIUM_IDS.map((id) => (
              <Toggle
                key={id}
                label={L.medium[id]}
                on={medium === id}
                onChange={() => setMedium(id)}
                swatch={id === 'glass' ? 'var(--cold)' : id === 'water' ? 'var(--work)' : 'var(--heat)'}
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
            label={L.thetaSlider}
            min={5}
            max={85}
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
