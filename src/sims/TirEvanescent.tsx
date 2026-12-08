/**
 * Total internal reflection (TIR) and evanescent wave explorer (lesson 19.1, figure fig-19-1a).
 *
 * Physics from ~/physics/interfaces (e^{-i omega t} convention, non-magnetic media):
 *   - Critical angle: theta_c = arcsin(n2 / n1) for n1 > n2.
 *   - Analytic continuation past theta_c: q_2 = n2 cos(theta2) = +i sqrt(n1^2 sin^2(theta1) - n2^2),
 *     yielding a clinging evanescent field E(x, z, t) ~ exp(-z / delta) exp(i(k_x x - omega t))
 *     with 1/e amplitude depth delta / lambda_0 = 1 / (2 pi sqrt(n1^2 sin^2(theta1) - n2^2)).
 *   - Exact reflectance R_s = |r_s|^2 = 1 identically for theta1 >= theta_c, while the reflected
 *     phase arg(r_s), arg(r_p) sweeps smoothly from 0 at theta_c to -180 deg at grazing incidence.
 *
 * Top panel: animated 2D wave-field map E_y(x, z, t) across a horizontal interface z = 0
 * (dense medium n1 below, air n2 = 1 above) with rays, surface normal, critical-regime badge,
 * and (in TIR) a clinging evanescent sheet with 1/e depth marker z = delta.
 * Bottom panel: normalized amplitude envelope |E(z)| / |E(0+)| = exp(-z / delta) vs z / lambda_0
 * in [0, 2], with dashed 1/e guide, delta / lambda_0 callout, and compact TIR phase box (phi_s, phi_p).
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  criticalAngle,
  evanescentField,
  evanescentPenetrationDepth,
  fresnelRs,
  fresnelTs,
  reflectance,
  reflectedPhase,
  snellAngle,
} from '~/physics/interfaces';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type TirMediumId = 'glass' | 'water' | 'diamond';
export type TirEvanescentTaskId = 'tir-below-critical' | 'tir-glass-45' | 'tir-grazing-75';

export interface TirEvanescentProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  medium?: TirMediumId;
  theta1Deg?: number;
  tasks?: TirEvanescentTaskId[];
}

const DEFAULT_FIG_ID = 'fig-19-1a';
const N2 = 1.0;

const MEDIA: Record<TirMediumId, { n1: number }> = {
  glass: { n1: 1.5 },
  water: { n1: 1.333 },
  diamond: { n1: 2.417 },
};

const MEDIUM_IDS: readonly TirMediumId[] = ['glass', 'water', 'diamond'];

const STEP_PRESETS: Record<string, { medium: TirMediumId; theta1Deg: number }> = {
  'tir-below-critical': { medium: 'glass', theta1Deg: 30 },
  'tir-glass-45': { medium: 'glass', theta1Deg: 45 },
  'tir-grazing-75': { medium: 'glass', theta1Deg: 75 },
};

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const Z_MAX_LAM = 2.0;
const FIELD_NX = 136;
const FIELD_NZ = 72;
const ENV_SAMPLES = 200;

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanMedium = (v: unknown, d: TirMediumId): TirMediumId =>
  v === 'glass' || v === 'water' || v === 'diamond' ? v : d;

const cleanTheta1 = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 20, 85) : d;

const fmtSignedDeg = (deg: number): string => {
  if (Math.abs(deg) < 0.05) return '0.0°';
  return deg < 0 ? `−${Math.abs(deg).toFixed(1)}°` : `${deg.toFixed(1)}°`;
};

const TEXT = {
  en: {
    task: {
      'tir-below-critical':
        'Below critical in glass (θ₁ = 30.0° < 41.8°): a propagating refracted wave fills air (R_s = 10.6%, δ = ∞, φ_s = 0.0°).',
      'tir-glass-45':
        'Just past critical in glass (θ₁ = 45.0°): R_s jumps to 100.0%, an evanescent tail clings with δ/λ₀ = 0.450, and φ_s = −36.9°.',
      'tir-grazing-75':
        'Steeper TIR at θ₁ = 75.0°: R_s stays 100.0%, the evanescent tail squeezes tightly to δ/λ₀ = 0.152, and φ_s shifts to −139.4°.',
    } satisfies Record<TirEvanescentTaskId, string>,
    label:
      'Live figure: animated 2D electromagnetic wave field across a dense-to-air interface morphing from refraction into total internal reflection with a clinging evanescent sheet, above the normalized decay profile |E(z)|/|E(0+)| = exp(-z/delta) and TIR phase readout.',
    medium: {
      glass: 'Glass (1.50)',
      water: 'Water (1.333)',
      diamond: 'Diamond (2.417)',
    } satisfies Record<TirMediumId, string>,
    mediumShort: {
      glass: 'Glass',
      water: 'Water',
      diamond: 'Diamond',
    } satisfies Record<TirMediumId, string>,
    thetaSlider: 'incident angle θ₁',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    thetaCReadout: 'critical θ_c',
    rsReadout: 'reflectance R_s',
    deltaReadout: 'depth δ / λ₀',
    phiSReadout: 'phase φ_s',
    topTitle: (mName: string, n1: number, th: number, isTir: boolean) =>
      isTir
        ? `${mName} (n₁ = ${n1.toFixed(n1 === 1.5 ? 2 : 3)}) → Air: θ₁ = ${th.toFixed(1)}° > θ_c — Total internal reflection`
        : `${mName} (n₁ = ${n1.toFixed(n1 === 1.5 ? 2 : 3)}) → Air: θ₁ = ${th.toFixed(1)}° < θ_c — Partial reflection & refraction`,
    airTag: 'Air (n₂ = 1.00)',
    denseTag: (mName: string, n1: number) => `${mName} (n₁ = ${n1.toFixed(n1 === 1.5 ? 2 : 3)})`,
    evanescentTag: 'Evanescent wave (⟨S_z⟩ = 0)',
    refractedTag: (th2: number) => `Refracted θ₂ = ${th2.toFixed(1)}°`,
    badgeTir: 'TIR (R = 100%)',
    badgeRefract: 'Refracting',
    botTitle: 'Normalized amplitude |E(z)| / |E(0⁺)| in air vs depth z / λ₀',
    xAxis: 'depth into air z / λ₀',
    yAxis: '|E(z)| / |E(0⁺)|',
    propFlat: 'Propagating wave (δ = ∞, no decay)',
    oneOverE: '1/e ≈ 0.368',
    phaseBoxTitle: 'Reflected phase',
    describe: (mName: string, th: number, tc: number, rs: number, dLam: number, phiS: number, isTir: boolean) =>
      isTir
        ? `${mName} to air at θ₁ = ${th.toFixed(1)}° (above θ_c = ${tc.toFixed(1)}°): total internal reflection with R_s = ${rs.toFixed(1)}%, penetration depth δ/λ₀ = ${dLam.toFixed(3)}, and reflected phase φ_s = ${fmtSignedDeg(phiS)}.`
        : `${mName} to air at θ₁ = ${th.toFixed(1)}° (below θ_c = ${tc.toFixed(1)}°): refracting with R_s = ${rs.toFixed(1)}%, δ = ∞, and φ_s = ${fmtSignedDeg(phiS)}.`,
  },
  he: {
    task: {
      'tir-below-critical': `מתחת לקריטית בזכוכית (${iso('θ₁ = 30.0° < 41.8°')}): גל שבור מתקדם ממלא את האוויר (${iso('R_s = 10.6%')}, ${iso('δ = ∞')}, ${iso('φ_s = 0.0°')}).`,
      'tir-glass-45': `מעבר לקריטית בזכוכית (${iso('θ₁ = 45.0°')}): ${iso('R_s')} מזנק ל־${iso('100.0%')}, גל דועך נצמד לגבול עם ${iso('δ/λ₀ = 0.450')}, והיסט הפאזה הוא ${iso('φ_s = −36.9°')}.`,
      'tir-grazing-75': `זווית חדה יותר ${iso('θ₁ = 75.0°')}: ${iso('R_s')} נותר ${iso('100.0%')}, הגל הדועך נדחס לעומק ${iso('δ/λ₀ = 0.152')}, ו־${iso('φ_s')} מוסט ל־${iso('−139.4°')}.`,
    } satisfies Record<TirEvanescentTaskId, string>,
    label: `איור חי: מפת שדה אלקטרומגנטי דו־ממדית מונפשת בגבול מתווך צפוף לאוויר, המשתנה משבירה להחזרה פנימית מלאה עם גל דועך הצמוד למשטח, מעל גרף הדעיכה ${iso('|E(z)|/|E(0+)| = exp(−z/δ)')} וקריאת היסט הפאזה.`,
    medium: {
      glass: `זכוכית (${iso('1.50')})`,
      water: `מים (${iso('1.333')})`,
      diamond: `יהלום (${iso('2.417')})`,
    } satisfies Record<TirMediumId, string>,
    mediumShort: {
      glass: 'זכוכית',
      water: 'מים',
      diamond: 'יהלום',
    } satisfies Record<TirMediumId, string>,
    thetaSlider: `זווית פגיעה ${iso('θ₁')}`,
    play: 'הפעל',
    pause: 'השהה',
    reset: 'איפוס',
    thetaCReadout: `קריטית ${iso('θ_c')}`,
    rsReadout: `החזרות ${iso('R_s')}`,
    deltaReadout: `עומק ${iso('δ / λ₀')}`,
    phiSReadout: `פאזה ${iso('φ_s')}`,
    topTitle: (mName: string, n1: number, th: number, isTir: boolean) =>
      isTir
        ? `${mName} (${iso(`n₁ = ${n1.toFixed(n1 === 1.5 ? 2 : 3)}`)}) → אוויר: ${iso(`θ₁ = ${th.toFixed(1)}° > θ_c`)} — החזרה פנימית מלאה`
        : `${mName} (${iso(`n₁ = ${n1.toFixed(n1 === 1.5 ? 2 : 3)}`)}) → אוויר: ${iso(`θ₁ = ${th.toFixed(1)}° < θ_c`)} — החזרה חלקית ושבירה`,
    airTag: `אוויר (${iso('n₂ = 1.00')})`,
    denseTag: (mName: string, n1: number) => `${mName} (${iso(`n₁ = ${n1.toFixed(n1 === 1.5 ? 2 : 3)}`)})`,
    evanescentTag: `גל דועך (${iso('⟨S_z⟩ = 0')})`,
    refractedTag: (th2: number) => `שבירה ${iso(`θ₂ = ${th2.toFixed(1)}°`)}`,
    badgeTir: `החזרה מלאה (${iso('R = 100%')})`,
    badgeRefract: 'שבירה',
    botTitle: `משרעת מנורמלת ${iso('|E(z)| / |E(0⁺)|')} באוויר כתלות בעומק ${iso('z / λ₀')}`,
    xAxis: `עומק באוויר ${iso('z / λ₀')}`,
    yAxis: iso('|E(z)| / |E(0⁺)|'),
    propFlat: `גל מתקדם (${iso('δ = ∞')}, ללא דעיכה)`,
    oneOverE: iso('1/e ≈ 0.368'),
    phaseBoxTitle: 'פאזת ההחזרה',
    describe: (mName: string, th: number, tc: number, rs: number, dLam: number, phiS: number, isTir: boolean) =>
      isTir
        ? `${mName} לאוויר ב־${iso(`θ₁ = ${th.toFixed(1)}°`)} (מעל ${iso(`θ_c = ${tc.toFixed(1)}°`)}): החזרה פנימית מלאה עם ${iso(`R_s = ${rs.toFixed(1)}%`)}, עומק חדירה ${iso(`δ/λ₀ = ${dLam.toFixed(3)}`)}, ופאזת החזרה ${iso(`φ_s = ${fmtSignedDeg(phiS)}`)}.`
        : `${mName} לאוויר ב־${iso(`θ₁ = ${th.toFixed(1)}°`)} (מתחת ל־${iso(`θ_c = ${tc.toFixed(1)}°`)}): שבירה עם ${iso(`R_s = ${rs.toFixed(1)}%`)}, ${iso('δ = ∞')}, ו־${iso(`φ_s = ${fmtSignedDeg(phiS)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width: number,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 2) return;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(9, len * 0.32);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2 - ux * head * 0.6, y2 - uy * head * 0.6);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - ux * head - uy * head * 0.48, y2 - uy * head + ux * head * 0.48);
  ctx.lineTo(x2 - ux * head + uy * head * 0.48, y2 - uy * head - ux * head * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export default function TirEvanescent(props: TirEvanescentProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    medium: cleanMedium(props.medium, 'glass'),
    theta1Deg: cleanTheta1(props.theta1Deg, 45),
  };

  const [medium, setMedium] = useState<TirMediumId>(base.medium);
  const [theta1Deg, setTheta1Deg] = useState<number>(base.theta1Deg);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is TirEvanescentTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextM = st.medium !== undefined ? cleanMedium(st.medium, base.medium) : preset?.medium;
        const nextT = typeof st.theta1Deg === 'number' ? cleanTheta1(st.theta1Deg, base.theta1Deg) : preset?.theta1Deg;
        if (nextM !== undefined) setMedium(nextM);
        if (nextT !== undefined) setTheta1Deg(nextT);
      }),
    [figId],
  );

  const phys = useMemo(() => {
    const n1 = MEDIA[medium].n1;
    const th1 = theta1Deg * DEG2RAD;
    const thC = criticalAngle(n1, N2);
    const thCDeg = thC * RAD2DEG;
    const sn = snellAngle(n1, N2, th1);
    const rsC = fresnelRs(n1, N2, th1);
    const tsC = fresnelTs(n1, N2, th1);
    const RsPct = reflectance(n1, N2, th1, 's') * 100;
    const deltaOverLam = evanescentPenetrationDepth(n1, N2, th1, 1.0);
    const phiSDeg = reflectedPhase(n1, N2, th1, 's') * RAD2DEG;
    const phiPDeg = reflectedPhase(n1, N2, th1, 'p') * RAD2DEG;
    return {
      n1,
      th1,
      thCDeg,
      isTir: sn.isTir,
      th2: sn.theta2,
      th2Deg: sn.theta2 !== null ? sn.theta2 * RAD2DEG : null,
      n2Cos2: sn.n2CosTheta2,
      rsC,
      tsC,
      RsPct,
      deltaOverLam,
      phiSDeg,
      phiPDeg,
    };
  }, [medium, theta1Deg]);

  useEffect(() => {
    setLive(
      L.describe(
        L.mediumShort[medium],
        theta1Deg,
        phys.thCDeg,
        phys.RsPct,
        phys.deltaOverLam,
        phys.phiSDeg,
        phys.isTir,
      ),
    );
    const t = props.tasks;
    if (t?.includes('tir-below-critical') && medium === 'glass' && theta1Deg <= 35 && !phys.isTir) {
      markTask(`${figId}:tir-below-critical`);
    }
    if (t?.includes('tir-glass-45') && medium === 'glass' && Math.abs(theta1Deg - 45) <= 2 && phys.isTir) {
      markTask(`${figId}:tir-glass-45`);
    }
    if (t?.includes('tir-grazing-75') && medium === 'glass' && theta1Deg >= 72 && phys.isTir) {
      markTask(`${figId}:tir-grazing-75`);
    }
  }, [medium, theta1Deg, phys, figId]);

  const handleReset = () => {
    setMedium(base.medium);
    setTheta1Deg(base.theta1Deg);
    setPlaying(true);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    const splitY = vw.h * 0.56;
    const leftPad = narrow ? 44 : 50;
    const rightPad = 14;

    // ==================== 1. TOP PANEL: 2D WAVE FIELD ACROSS z = 0 ====================
    const fieldBox = { x: 10, y: 26, w: vw.w - 20, h: splitY - 34 };
    const midY = fieldBox.y + fieldBox.h * 0.52; // interface z = 0 (air above, dense medium below)
    const centerX = fieldBox.x + fieldBox.w * 0.5;

    // Top panel title (keep clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(L.mediumShort[medium], phys.n1, theta1Deg, phys.isTir), 12, 8, Math.max(80, vw.w - 104));
    ctx.restore();

    // Render 2D electromagnetic field E_y(x, z, t) onto an offscreen bitmap
    if (!offscreenRef.current) {
      offscreenRef.current = document.createElement('canvas');
      offscreenRef.current.width = FIELD_NX;
      offscreenRef.current.height = FIELD_NZ;
    }
    const off = offscreenRef.current;
    const octx = off.getContext('2d');
    if (octx) {
      const img = octx.createImageData(FIELD_NX, FIELD_NZ);
      const data = img.data;
      const omegaT = t * 4.2;
      const k0 = 2 * Math.PI;
      // World spans x in [-2.6, 2.6] lambda_0, z in [-1.5, +1.5] lambda_0
      const xSpan = 5.2;
      const zAirSpan = 1.45;
      const zDenseSpan = 1.35;
      const kx = k0 * phys.n1 * Math.sin(phys.th1);
      const k1z = k0 * phys.n1 * Math.cos(phys.th1);
      const k2zRe = k0 * phys.n2Cos2.re;
      const k2zIm = k0 * phys.n2Cos2.im;

      const splitRow = Math.round(FIELD_NZ * 0.52);

      for (let iy = 0; iy < FIELD_NZ; iy++) {
        // iy < splitRow => air (z > 0, going upward); iy >= splitRow => dense medium (z < 0, going downward)
        const isAir = iy < splitRow;
        const zLam = isAir
          ? ((splitRow - iy) / splitRow) * zAirSpan
          : -((iy - splitRow + 0.5) / (FIELD_NZ - splitRow)) * zDenseSpan;

        for (let ix = 0; ix < FIELD_NX; ix++) {
          const xLam = ((ix / (FIELD_NX - 1)) - 0.5) * xSpan;
          const basePhase = kx * xLam - omegaT;

          let field: number;
          if (!isAir) {
            // Incident + reflected wave in dense medium (z <= 0)
            const phInc = basePhase + k1z * zLam;
            const phRef = basePhase - k1z * zLam;
            const cInc = Math.cos(phInc);
            const cRef = phys.rsC.re * Math.cos(phRef) - phys.rsC.im * Math.sin(phRef);
            field = (cInc + cRef) * 0.58;
          } else {
            // Transmitted (propagating or evanescent) wave in air (z > 0)
            const decay = k2zIm > 0 ? Math.exp(-k2zIm * zLam) : 1;
            const phTr = basePhase + k2zRe * zLam;
            const val = phys.tsC.re * Math.cos(phTr) - phys.tsC.im * Math.sin(phTr);
            field = decay * val * 0.58;
          }

          const clamped = clamp(field, -1, 1);
          const mag = Math.abs(clamped);
          const idx = (iy * FIELD_NX + ix) * 4;

          // Diverging blue/orange wave palette with gentle dense-medium base tint
          if (clamped >= 0) {
            // Positive crest -> crisp blue/cyan
            data[idx] = Math.round(isAir ? 36 : 30);
            data[idx + 1] = Math.round(isAir ? 124 : 112);
            data[idx + 2] = Math.round(isAir ? 225 : 210);
            data[idx + 3] = Math.round(Math.min(220, (isAir ? 205 : 175) * mag + (isAir ? 0 : 18)));
          } else {
            // Negative trough -> warm amber/orange
            data[idx] = Math.round(isAir ? 224 : 212);
            data[idx + 1] = Math.round(isAir ? 96 : 86);
            data[idx + 2] = Math.round(isAir ? 28 : 24);
            data[idx + 3] = Math.round(Math.min(220, (isAir ? 205 : 175) * mag + (isAir ? 0 : 18)));
          }
        }
      }
      octx.putImageData(img, 0, 0);
    }

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(fieldBox.x, fieldBox.y, fieldBox.w, fieldBox.h, 6);
    ctx.clip();

    // Subtle glass/water/diamond tint in lower half (z < 0)
    ctx.fillStyle = withAlpha(p.cold, 0.08);
    ctx.fillRect(fieldBox.x, midY, fieldBox.w, fieldBox.y + fieldBox.h - midY);

    // Draw wave-field image
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, fieldBox.x, fieldBox.y, fieldBox.w, fieldBox.h);

    // Interface line z = 0
    ctx.strokeStyle = withAlpha(p.ink, 0.85);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(fieldBox.x, midY);
    ctx.lineTo(fieldBox.x + fieldBox.w, midY);
    ctx.stroke();

    // Vertical surface normal (dashed)
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(centerX, fieldBox.y + 4);
    ctx.lineTo(centerX, fieldBox.y + fieldBox.h - 4);
    ctx.stroke();
    ctx.setLineDash([]);

    // Ray vectors
    const rayLen = Math.min(fieldBox.w * 0.28, (fieldBox.y + fieldBox.h - midY) * 0.88);
    const incX = centerX - rayLen * Math.sin(phys.th1);
    const incY = midY + rayLen * Math.cos(phys.th1);
    drawArrow(ctx, incX, incY, centerX - 2, midY + 2, p.ink, 2.2);

    // Reflected ray (opacity scales with reflectance)
    const refAlpha = clamp(0.28 + 0.72 * Math.sqrt(phys.RsPct / 100), 0.28, 1);
    const refX = centerX + rayLen * Math.sin(phys.th1);
    const refY = midY + rayLen * Math.cos(phys.th1);
    drawArrow(ctx, centerX + 2, midY + 2, refX, refY, withAlpha(p.ink, refAlpha), phys.isTir ? 2.4 : 1.7);

    // Angle theta_1 arc
    const arcR = Math.min(28, rayLen * 0.42);
    ctx.strokeStyle = withAlpha(p.ink, 0.7);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(centerX, midY, arcR, Math.PI / 2, Math.PI / 2 + phys.th1, false);
    ctx.stroke();
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.ink;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('θ₁', centerX - arcR * Math.sin(phys.th1 * 0.5) - 4, midY + arcR * Math.cos(phys.th1 * 0.5) + 2);

    if (!phys.isTir && phys.th2 !== null) {
      // Propagating refracted ray into air
      const airRayLen = Math.min(fieldBox.w * 0.28, (midY - fieldBox.y) * 0.88);
      const trX = centerX + airRayLen * Math.sin(phys.th2);
      const trY = midY - airRayLen * Math.cos(phys.th2);
      drawArrow(ctx, centerX + 2, midY - 2, trX, trY, p.work, 2.2);

      // Refracted tag
      ctx.font = `700 9.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = p.work;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.refractedTag(phys.th2Deg ?? 0), centerX + 8, fieldBox.y + 6);
    } else if (Number.isFinite(phys.deltaOverLam)) {
      // Evanescent depth marker z = delta in air (mapped to zAirSpan = 1.45 lambda_0)
      const airH = midY - fieldBox.y;
      const deltaPx = (phys.deltaOverLam / 1.45) * airH;
      const yDelta = midY - deltaPx;

      if (yDelta > fieldBox.y + 6 && yDelta < midY - 4) {
        ctx.strokeStyle = p.heat;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(fieldBox.x, yDelta);
        ctx.lineTo(fieldBox.x + fieldBox.w, yDelta);
        ctx.stroke();
        ctx.setLineDash([]);

        // Caliper bracket on right side showing z = delta
        const calX = fieldBox.x + fieldBox.w - 22;
        ctx.strokeStyle = p.heat;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(calX, midY);
        ctx.lineTo(calX, yDelta);
        ctx.moveTo(calX - 4, midY - 1);
        ctx.lineTo(calX + 4, midY - 1);
        ctx.moveTo(calX - 4, yDelta);
        ctx.lineTo(calX + 4, yDelta);
        ctx.stroke();

        ctx.font = `700 9.5px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.fillStyle = p.heat;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(`δ = ${phys.deltaOverLam.toFixed(2)} λ₀`, calX - 7, Math.min(yDelta - 2, (midY + yDelta) * 0.5));
      }

      // Tangential gliding arrow along +x just above z = 0
      drawArrow(ctx, centerX + 12, midY - 9, centerX + 58, midY - 9, p.heat, 1.9);

      // Evanescent label
      ctx.font = `700 9.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = p.heat;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.evanescentTag, fieldBox.x + 8, fieldBox.y + 20);
    }

    // Medium corner tags
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.airTag, fieldBox.x + 8, fieldBox.y + 5);

    ctx.textBaseline = 'bottom';
    ctx.fillText(L.denseTag(L.mediumShort[medium], phys.n1), fieldBox.x + 8, fieldBox.y + fieldBox.h - 5);

    // Compact regime pill (top-right inside fieldBox)
    const badgeStr = phys.isTir ? L.badgeTir : L.badgeRefract;
    const badgeColor = phys.isTir ? p.heat : p.work;
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    const bw = Math.min(130, ctx.measureText(badgeStr).width + 14);
    const bx = fieldBox.x + fieldBox.w - bw - 6;
    const by = fieldBox.y + 5;
    ctx.fillStyle = withAlpha(p.paper, 0.9);
    ctx.strokeStyle = withAlpha(badgeColor, 0.75);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 18, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = badgeColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeStr, bx + bw * 0.5, by + 9.5, bw - 8);

    ctx.restore();

    // Subtle border around fieldBox
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(fieldBox.x, fieldBox.y, fieldBox.w, fieldBox.h, 6);
    ctx.stroke();

    // ==================== 2. BOTTOM PANEL: |E(z)|/|E(0+)| vs z/lambda_0 ====================
    const botBox = insetBox(
      { x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 },
      { l: leftPad, r: rightPad, t: 20, b: 36 },
    );

    const botPlot = makePlot(
      botBox,
      {
        min: 0,
        max: Z_MAX_LAM,
        ticks: narrow ? [0, 0.5, 1.0, 1.5, 2.0] : [0, 0.4, 0.8, 1.2, 1.6, 2.0],
        format: (v) => v.toFixed(1),
        label: L.xAxis,
      },
      {
        min: 0,
        max: 1.12,
        ticks: [0, 0.25, 0.5, 0.75, 1.0],
        format: (v) => (v === 0 ? '0' : v.toFixed(2)),
        label: L.yAxis,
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

    // Horizontal dashed 1/e guide
    const invE = Math.exp(-1);
    const yInvE = botPlot.py(invE);
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(botBox.x, yInvE);
    ctx.lineTo(botBox.x + botBox.w, yInvE);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `600 9px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.oneOverE, botBox.x + 4, yInvE - 2);

    // Fill under decay envelope
    const curveColor = phys.isTir ? p.heat : p.work;
    const yZero = botPlot.py(0);
    ctx.fillStyle = withAlpha(curveColor, 0.14);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), yZero);
    for (let i = 0; i <= ENV_SAMPLES; i++) {
      const z = (i / ENV_SAMPLES) * Z_MAX_LAM;
      const amp = evanescentField(z, phys.n1, N2, phys.th1, 1.0);
      ctx.lineTo(botPlot.px(z), botPlot.py(amp));
    }
    ctx.lineTo(botPlot.px(Z_MAX_LAM), yZero);
    ctx.closePath();
    ctx.fill();

    // Solid envelope curve
    ctx.strokeStyle = curveColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i <= ENV_SAMPLES; i++) {
      const z = (i / ENV_SAMPLES) * Z_MAX_LAM;
      const amp = evanescentField(z, phys.n1, N2, phys.th1, 1.0);
      const sx = botPlot.px(z);
      const sy = botPlot.py(amp);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    if (!phys.isTir) {
      ctx.font = `600 9.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = p.work;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.propFlat, botBox.x + 8, botPlot.py(1.0) + 5, botBox.w * 0.62);
    } else if (Number.isFinite(phys.deltaOverLam) && phys.deltaOverLam <= Z_MAX_LAM) {
      const xDel = botPlot.px(phys.deltaOverLam);
      ctx.strokeStyle = withAlpha(p.heat, 0.72);
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(xDel, yZero);
      ctx.lineTo(xDel, yInvE);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = p.heat;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(xDel, yInvE, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = `700 9.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.fillStyle = p.heat;
      ctx.textAlign = xDel > botBox.x + botBox.w * 0.65 ? 'right' : 'left';
      ctx.textBaseline = 'bottom';
      const tx = xDel > botBox.x + botBox.w * 0.65 ? xDel - 6 : xDel + 6;
      ctx.fillText(`δ/λ₀ = ${phys.deltaOverLam.toFixed(3)}`, tx, yInvE - 4);
    }

    // Compact TIR phase box in top-right of bottom panel
    const phaseW = narrow ? 112 : 138;
    const phaseH = 44;
    const phaseX = botBox.x + botBox.w - phaseW - 6;
    const phaseY = botBox.y + 4;
    ctx.fillStyle = withAlpha(p.paper, 0.92);
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(phaseX, phaseY, phaseW, phaseH, 5);
    ctx.fill();
    ctx.stroke();

    ctx.font = `700 9px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.phaseBoxTitle, phaseX + phaseW * 0.5, phaseY + 4, phaseW - 8);

    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.cold;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(
      `φ_s = ${fmtSignedDeg(phys.phiSDeg)}  |  φ_p = ${fmtSignedDeg(phys.phiPDeg)}`,
      phaseX + phaseW * 0.5,
      phaseY + 18,
      phaseW - 8,
    );

    const deltaPhi = phys.isTir ? phys.phiSDeg - phys.phiPDeg : 0;
    ctx.font = `600 8.5px ${p.fontUi}`;
    ctx.fillStyle = phys.isTir ? p.heat : p.ink2;
    ctx.fillText(
      phys.isTir ? `Δφ = φ_s − φ_p = ${deltaPhi.toFixed(1)}°` : 'R_s < 100%',
      phaseX + phaseW * 0.5,
      phaseY + 31,
      phaseW - 8,
    );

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
      label={`${L.label} ${L.describe(L.mediumShort[medium], theta1Deg, phys.thCDeg, phys.RsPct, phys.deltaOverLam, phys.phiSDeg, phys.isTir)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.8 : 1.32}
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
            {L.thetaCReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{phys.thCDeg.toFixed(1)}°</b>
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
            {L.rsReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{phys.RsPct.toFixed(1)}%</b>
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
            {L.deltaReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{Number.isFinite(phys.deltaOverLam) ? phys.deltaOverLam.toFixed(3) : '∞'}</b>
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
                background: 'var(--entropy)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.phiSReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{fmtSignedDeg(phys.phiSDeg)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {MEDIUM_IDS.map((m) => (
              <button
                key={m}
                type="button"
                class={`toggle ${medium === m ? 'on' : ''}`}
                aria-pressed={medium === m}
                onClick={() => setMedium(m)}
              >
                {L.medium[m]}
              </button>
            ))}
          </div>
          <div class="group">
            <button
              type="button"
              class={`toggle ${playing ? 'on' : ''}`}
              aria-pressed={playing}
              onClick={() => setPlaying((v) => !v)}
            >
              {playing ? `⏸ ${L.pause}` : `▶ ${L.play}`}
            </button>
            <button type="button" class="toggle" onClick={handleReset}>
              ↺ {L.reset}
            </button>
          </div>
          <Slider
            label={L.thetaSlider}
            min={20}
            max={85}
            step={0.5}
            value={theta1Deg}
            format={(v) => `${v.toFixed(1)}°`}
            onChange={(v) => setTheta1Deg(cleanTheta1(v, base.theta1Deg))}
          />
        </>
      }
    />
  );
}
