/**
 * Reflection and refraction across a planar interface: animated Huygens wavefronts hinging
 * at z = 0 with wavelength compression lambda_2 / lambda_1 = n_1 / n_2, incident / reflected /
 * refracted rays with angles measured from the surface normal, and a synchronized bottom
 * phase-matching strip verifying k_parallel / k_0 = n_1 sin(theta_1) = n_2 sin(theta_2)
 * (lesson 17.1, figure fig-17-1a).
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { criticalAngle, snellAngle } from '~/physics/interfaces';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type SnellWavefrontTaskId =
  | 'air-to-glass-45'
  | 'air-to-water-spearfish'
  | 'glass-to-air-reversibility';

export interface SnellWavefrontProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  n1?: number;
  n2?: number;
  theta1Deg?: number;
  tasks?: SnellWavefrontTaskId[];
}

const DEFAULT_FIG_ID = 'fig-17-1a';

const N_MIN = 1.0;
const N_MAX = 2.0;
const THETA_MIN = 0;
const THETA_MAX = 85;
const FREQ_HZ = 0.55; // visual wavefront cycles per second

const STEP_PRESETS: Record<string, { n1: number; n2: number; theta1Deg: number }> = {
  'air-to-glass-45': { n1: 1.0, n2: 1.5, theta1Deg: 45 },
  'air-to-water-spearfish': { n1: 1.0, n2: 1.33, theta1Deg: 60 },
  'glass-to-air-reversibility': { n1: 1.5, n2: 1.0, theta1Deg: 28 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const degToRad = (d: number) => (d * Math.PI) / 180;
const radToDeg = (r: number) => (r * 180) / Math.PI;

const cleanIndex = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, N_MIN, N_MAX) : d;

const cleanThetaDeg = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), THETA_MIN, THETA_MAX) : d;

const TEXT = {
  en: {
    task: {
      'air-to-glass-45':
        'Set air into glass (n₁ = 1.00, n₂ = 1.50, θ₁ = 45°): verify bending toward the normal (θ₂ = 28.13°), k_∥/k₀ = 0.707, and λ₂/λ₁ = 0.667.',
      'air-to-water-spearfish':
        'Set air into water at steep incidence (n₁ = 1.00, n₂ = 1.33, θ₁ = 60°): observe θ₂ = 40.63° and wavefront compression λ₂/λ₁ = 0.752.',
      'glass-to-air-reversibility':
        'Reverse the media (n₁ = 1.50, n₂ = 1.00, θ₁ = 28°): verify ray reversibility as the beam bends away from the normal to θ₂ = 44.77°.',
    } satisfies Record<SnellWavefrontTaskId, string>,
    label:
      'Live figure: planar optical interface showing animated Huygens wavefronts hinging across the boundary, incident, reflected, and refracted rays measured from the dashed normal, and a synchronized bottom phase-matching strip along z = 0.',
    n1Slider: 'upper index n₁',
    n2Slider: 'lower index n₂',
    thetaSlider: 'incidence angle θ₁',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    theta2Readout: 'refracted θ₂',
    kParReadout: 'k_∥ / k₀ = n₁ sin θ₁',
    lamRatioReadout: 'λ₂ / λ₁ = n₁ / n₂',
    topTitle: (n1: number, n2: number, th1: number) =>
      `Wavefronts & rays: n₁ = ${n1.toFixed(2)}, n₂ = ${n2.toFixed(2)}, θ₁ = ${th1}°`,
    normalTag: 'normal',
    ifaceTag: 'z = 0',
    med1Tag: (n: number) => `Medium 1  (n₁ = ${n.toFixed(2)})`,
    med2Tag: (n: number) => `Medium 2  (n₂ = ${n.toFixed(2)})`,
    med1Short: (n: number) => `n₁ = ${n.toFixed(2)}`,
    med2Short: (n: number) => `n₂ = ${n.toFixed(2)}`,
    tirBadge: (tcDeg: number) => `TIR (θ₁ > θ_c = ${tcDeg.toFixed(1)}°) — Module 35`,
    tirBadgeNarrow: (tcDeg: number) => `TIR (θ_c=${tcDeg.toFixed(1)}°) — Mod. 35`,
    stripTitle: (kPar: number, isTir: boolean) =>
      isTir
        ? `Interface phase along z = 0: k_∥/k₀ = ${kPar.toFixed(3)} > n₂ (no real θ₂ — Module 35)`
        : `Phase matching along z = 0: k_∥/k₀ = n₁ sin θ₁ = n₂ sin θ₂ = ${kPar.toFixed(3)}`,
    stripTitleNarrow: (kPar: number, isTir: boolean) =>
      isTir ? `z = 0: k_∥/k₀ = ${kPar.toFixed(3)} > n₂ (TIR)` : `z = 0 phase match: k_∥/k₀ = ${kPar.toFixed(3)}`,
    describe: (n1: number, n2: number, th1: number, th2: number | null, kPar: number, lamRatio: number) =>
      th2 === null
        ? `n1 = ${n1.toFixed(2)}, n2 = ${n2.toFixed(2)}, theta1 = ${th1} deg: total internal reflection (no propagating refracted ray), k_parallel/k0 = ${kPar.toFixed(3)}, lambda2/lambda1 = ${lamRatio.toFixed(3)}.`
        : `n1 = ${n1.toFixed(2)}, n2 = ${n2.toFixed(2)}, theta1 = ${th1} deg: refracted angle theta2 = ${th2.toFixed(2)} deg, k_parallel/k0 = ${kPar.toFixed(3)}, lambda2/lambda1 = ${lamRatio.toFixed(3)}.`,
  },
  he: {
    task: {
      'air-to-glass-45': `הגדירו אוויר אל זכוכית (${iso('n₁ = 1.00, n₂ = 1.50, θ₁ = 45°')}): ודאו שבירה אל האנך (${iso('θ₂ = 28.13°')}), ${iso('k_∥/k₀ = 0.707')} ו־${iso('λ₂/λ₁ = 0.667')}.`,
      'air-to-water-spearfish': `הגדירו אוויר אל מים בפגיעה תלולה (${iso('n₁ = 1.00, n₂ = 1.33, θ₁ = 60°')}): צפו ב־${iso('θ₂ = 40.63°')} ובכיווץ אורך הגל ${iso('λ₂/λ₁ = 0.752')}.`,
      'glass-to-air-reversibility': `הפכו את התווכים (${iso('n₁ = 1.50, n₂ = 1.00, θ₁ = 28°')}): אמתו הפיכות קרניים כשהאלומה נשברת הרחק מהאנך אל ${iso('θ₂ = 44.77°')}.`,
    } satisfies Record<SnellWavefrontTaskId, string>,
    label: `איור חי: גבול אופטי מישורי המציג חזיתות הויגנס מונפשות הנטויות במעבר הגבול, קרן פוגעת, מוחזרת ונשברת הנמדדות מהאנך המקווקו, ורצועת התאמת פאזה תחתונה לאורך ${iso('z = 0')}.`,
    n1Slider: `מקדם עליון ${iso('n₁')}`,
    n2Slider: `מקדם תחתון ${iso('n₂')}`,
    thetaSlider: `זווית פגיעה ${iso('θ₁')}`,
    play: 'הפעלה',
    pause: 'השהיה',
    reset: 'איפוס',
    theta2Readout: `זווית שבירה ${iso('θ₂')}`,
    kParReadout: iso('k_∥ / k₀ = n₁ sin θ₁'),
    lamRatioReadout: iso('λ₂ / λ₁ = n₁ / n₂'),
    topTitle: (n1: number, n2: number, th1: number) =>
      `חזיתות וקרניים: ${iso(`n₁ = ${n1.toFixed(2)}`)}, ${iso(`n₂ = ${n2.toFixed(2)}`)}, ${iso(`θ₁ = ${th1}°`)}`,
    normalTag: 'אנך',
    ifaceTag: iso('z = 0'),
    med1Tag: (n: number) => `תווך 1 (${iso(`n₁ = ${n.toFixed(2)}`)})`,
    med2Tag: (n: number) => `תווך 2 (${iso(`n₂ = ${n.toFixed(2)}`)})`,
    med1Short: (n: number) => iso(`n₁ = ${n.toFixed(2)}`),
    med2Short: (n: number) => iso(`n₂ = ${n.toFixed(2)}`),
    tirBadge: (tcDeg: number) => `החזרה פנימית מלאה (${iso(`θ₁ > θ_c = ${tcDeg.toFixed(1)}°`)}) — מודול 35`,
    tirBadgeNarrow: (tcDeg: number) => `החזרה מלאה (${iso(`θ_c=${tcDeg.toFixed(1)}°`)}) — מודול 35`,
    stripTitle: (kPar: number, isTir: boolean) =>
      isTir
        ? `פאזה על הגבול ${iso('z = 0')}: ${iso(`k_∥/k₀ = ${kPar.toFixed(3)} > n₂`)} (אין ${iso('θ₂')} ממשית — מודול 35)`
        : `התאמת פאזה לאורך ${iso('z = 0')}: ${iso(`k_∥/k₀ = n₁ sin θ₁ = n₂ sin θ₂ = ${kPar.toFixed(3)}`)}`,
    stripTitleNarrow: (kPar: number, isTir: boolean) =>
      isTir
        ? `${iso('z = 0')}: ${iso(`k_∥/k₀ = ${kPar.toFixed(3)} > n₂`)} (החזרה מלאה)`
        : `התאמת פאזה ב־${iso('z = 0')}: ${iso(`k_∥/k₀ = ${kPar.toFixed(3)}`)}`,
    describe: (n1: number, n2: number, th1: number, th2: number | null, kPar: number, lamRatio: number) =>
      th2 === null
        ? `${iso(`n₁ = ${n1.toFixed(2)}`)}, ${iso(`n₂ = ${n2.toFixed(2)}`)}, ${iso(`θ₁ = ${th1}°`)}: החזרה פנימית מלאה (אין קרן נשברת מתקדמת), ${iso(`k_∥/k₀ = ${kPar.toFixed(3)}`)}, ${iso(`λ₂/λ₁ = ${lamRatio.toFixed(3)}`)}.`
        : `${iso(`n₁ = ${n1.toFixed(2)}`)}, ${iso(`n₂ = ${n2.toFixed(2)}`)}, ${iso(`θ₁ = ${th1}°`)}: זווית שבירה ${iso(`θ₂ = ${th2.toFixed(2)}°`)}, ${iso(`k_∥/k₀ = ${kPar.toFixed(3)}`)}, ${iso(`λ₂/λ₁ = ${lamRatio.toFixed(3)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function SnellWavefront(props: SnellWavefrontProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    n1: cleanIndex(props.n1, 1.0),
    n2: cleanIndex(props.n2, 1.5),
    theta1Deg: cleanThetaDeg(props.theta1Deg, 45),
  };

  const [n1, setN1] = useState<number>(base.n1);
  const [n2, setN2] = useState<number>(base.n2);
  const [theta1Deg, setTheta1Deg] = useState<number>(base.theta1Deg);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const phaseRef = useRef(0);
  const lastTRef = useRef<number | null>(null);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is SnellWavefrontTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextN1 = typeof st.n1 === 'number' ? cleanIndex(st.n1, base.n1) : preset?.n1;
        const nextN2 = typeof st.n2 === 'number' ? cleanIndex(st.n2, base.n2) : preset?.n2;
        const nextTh = typeof st.theta1Deg === 'number' ? cleanThetaDeg(st.theta1Deg, base.theta1Deg) : preset?.theta1Deg;
        if (nextN1 !== undefined) setN1(nextN1);
        if (nextN2 !== undefined) setN2(nextN2);
        if (nextTh !== undefined) setTheta1Deg(nextTh);
      }),
    [figId],
  );

  const optics = useMemo(() => {
    const theta1 = degToRad(theta1Deg);
    const snell = snellAngle(n1, n2, theta1);
    const theta2Deg = snell.theta2 !== null ? radToDeg(snell.theta2) : null;
    const kPar = n1 * Math.sin(theta1);
    const lamRatio = n1 / n2;
    const thetaCDeg = n1 > n2 ? radToDeg(criticalAngle(n1, n2)) : null;
    return { theta1, snell, theta2Deg, kPar, lamRatio, thetaCDeg };
  }, [n1, n2, theta1Deg]);

  useEffect(() => {
    setLive(L.describe(n1, n2, theta1Deg, optics.theta2Deg, optics.kPar, optics.lamRatio));
    const t = props.tasks;
    if (
      t?.includes('air-to-glass-45') &&
      Math.abs(n1 - 1.0) < 0.04 &&
      Math.abs(n2 - 1.5) < 0.04 &&
      Math.abs(theta1Deg - 45) <= 2
    ) {
      markTask(`${figId}:air-to-glass-45`);
    }
    if (
      t?.includes('air-to-water-spearfish') &&
      Math.abs(n1 - 1.0) < 0.04 &&
      Math.abs(n2 - 1.33) < 0.04 &&
      Math.abs(theta1Deg - 60) <= 2
    ) {
      markTask(`${figId}:air-to-water-spearfish`);
    }
    if (
      t?.includes('glass-to-air-reversibility') &&
      Math.abs(n1 - 1.5) < 0.04 &&
      Math.abs(n2 - 1.0) < 0.04 &&
      Math.abs(theta1Deg - 28) <= 2
    ) {
      markTask(`${figId}:glass-to-air-reversibility`);
    }
  }, [n1, n2, theta1Deg, optics.theta2Deg, optics.kPar, optics.lamRatio, figId]);

  const handleReset = () => {
    setN1(base.n1);
    setN2(base.n2);
    setTheta1Deg(base.theta1Deg);
    setPlaying(true);
    phaseRef.current = 0;
    lastTRef.current = null;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    if (lastTRef.current === null) lastTRef.current = t;
    const dt = Math.min(0.08, Math.max(0, t - lastTRef.current));
    lastTRef.current = t;
    if (playing) {
      phaseRef.current = (phaseRef.current + dt * FREQ_HZ) % 1;
    }
    const phaseCycles = phaseRef.current; // in [0, 1)

    const padX = narrow ? 10 : 16;
    const topH = vw.h * 0.72;
    const stageX = padX;
    const stageY = 26;
    const stageW = vw.w - 2 * padX;
    const stageH = topH - stageY - 6;

    const stripY = topH + 18;
    const stripH = vw.h - stripY - 12;

    const cx = stageX + stageW * 0.5;
    const cy = stageY + stageH * 0.5;

    // Vacuum wavelength in CSS pixels so crests are crisp on both mobile and desktop
    const lam0Px = clamp(stageW * 0.115, 36, 58);
    const lam1Px = lam0Px / n1;
    const lam2Px = lam0Px / n2;
    const halfSpan = Math.hypot(stageW, stageH);

    // Top title (keep clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(n1, n2, theta1Deg), padX, 8, Math.max(80, vw.w - 104));
    ctx.restore();

    // ==================== 1. MAIN INTERFACE STAGE ====================
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(stageX, stageY, stageW, stageH, 6);
    ctx.clip();

    // Upper medium fill (tint scales gently with n1 - 1)
    const alpha1 = 0.03 + 0.14 * clamp(n1 - 1, 0, 1);
    ctx.fillStyle = withAlpha(p.cold, alpha1);
    ctx.fillRect(stageX, stageY, stageW, cy - stageY);

    // Lower medium fill (tint scales with n2 - 1)
    const alpha2 = 0.03 + 0.17 * clamp(n2 - 1, 0, 1);
    ctx.fillStyle = withAlpha(p.work, alpha2);
    ctx.fillRect(stageX, cy, stageW, stageY + stageH - cy);

    // --- Animated wavefront lines hinging cleanly at z = 0 ---
    // Coordinate convention relative to (cx, cy): dx rightward, dz downward.
    // Incident wavevector unit direction: u1 = (sin(theta1), cos(theta1))
    // Crest m satisfies u1 . (dx, dz) = (m + phaseCycles) * lam1Px.
    const sin1 = Math.sin(optics.theta1);
    const cos1 = Math.cos(optics.theta1);

    // Draw incident wavefronts clipped to upper half (stageY .. cy)
    ctx.save();
    ctx.beginPath();
    ctx.rect(stageX, stageY, stageW, cy - stageY);
    ctx.clip();

    const mMax1 = Math.ceil(halfSpan / lam1Px) + 2;
    ctx.strokeStyle = withAlpha(p.cold, 0.36);
    ctx.lineWidth = 1.6;
    for (let m = -mMax1; m <= mMax1; m++) {
      const s = (m + phaseCycles) * lam1Px;
      // Line: sin1 * dx + cos1 * dz = s; tangent direction: (-cos1, sin1)
      const px0 = cx + s * sin1;
      const py0 = cy + s * cos1;
      ctx.beginPath();
      ctx.moveTo(px0 - cos1 * halfSpan, py0 + sin1 * halfSpan);
      ctx.lineTo(px0 + cos1 * halfSpan, py0 - sin1 * halfSpan);
      ctx.stroke();
    }
    ctx.restore();

    // Draw transmitted wavefronts clipped to lower half (cy .. stageY + stageH)
    if (!optics.snell.isTir && optics.snell.theta2 !== null) {
      const sin2 = Math.sin(optics.snell.theta2);
      const cos2 = Math.cos(optics.snell.theta2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(stageX, cy, stageW, stageY + stageH - cy);
      ctx.clip();

      const mMax2 = Math.ceil(halfSpan / lam2Px) + 2;
      ctx.strokeStyle = withAlpha(p.work, 0.44);
      ctx.lineWidth = 1.6;
      for (let m = -mMax2; m <= mMax2; m++) {
        const s = (m + phaseCycles) * lam2Px;
        const px0 = cx + s * sin2;
        const py0 = cy + s * cos2;
        ctx.beginPath();
        ctx.moveTo(px0 - cos2 * halfSpan, py0 + sin2 * halfSpan);
        ctx.lineTo(px0 + cos2 * halfSpan, py0 - sin2 * halfSpan);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      // Muted hatching / shading in medium 2 during TIR to signal no propagating ray
      ctx.fillStyle = withAlpha(p.ink3, 0.08);
      ctx.fillRect(stageX, cy, stageW, stageY + stageH - cy);
    }

    // Highlight hinge dots right along z = 0 where wavefronts meet the boundary!
    if (sin1 > 0.02) {
      const xStep = lam1Px / sin1; // = lam0Px / (n1 sin1) = lam2Px / sin2
      const kMin = Math.floor(((stageX - cx) / xStep) - 1);
      const kMax = Math.ceil(((stageX + stageW - cx) / xStep) + 1);
      ctx.fillStyle = p.accent;
      for (let m = kMin; m <= kMax; m++) {
        const hx = cx + (m + phaseCycles) * xStep;
        if (hx >= stageX + 3 && hx <= stageX + stageW - 3) {
          ctx.beginPath();
          ctx.arc(hx, cy, 3.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Horizontal interface line z = 0
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(stageX, cy);
    ctx.lineTo(stageX + stageW, cy);
    ctx.stroke();

    // Vertical dashed surface normal
    ctx.strokeStyle = withAlpha(p.ink2, 0.72);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, stageY + 6);
    ctx.lineTo(cx, stageY + stageH - 6);
    ctx.stroke();
    ctx.setLineDash([]);

    // Ray lengths fitting nicely inside each half-box
    const maxRayUpper = Math.min(cy - stageY - 12, (stageW * 0.46) / Math.max(0.25, sin1));
    const rayLen = Math.min(stageH * 0.46, stageW * 0.44, maxRayUpper);
    const rayLenFixed = Math.min(stageH * 0.44, stageW * 0.42);

    // 1. Incident ray (from upper-left toward (cx, cy))
    const incX = cx - sin1 * rayLenFixed;
    const incY = cy - cos1 * rayLenFixed;
    arrow(ctx, incX, incY, cx, cy, { color: p.cold, width: 2.8, head: 10 });

    // 2. Reflected ray (from (cx, cy) toward upper-right at theta_r = theta_1)
    const refX = cx + sin1 * rayLenFixed;
    const refY = cy - cos1 * rayLenFixed;
    arrow(ctx, cx, cy, refX, refY, {
      color: p.heat,
      width: optics.snell.isTir ? 3.0 : 2.1,
      head: 9,
      alpha: optics.snell.isTir ? 1.0 : 0.78,
    });

    // 3. Refracted ray (from (cx, cy) toward lower-right at theta_2)
    if (!optics.snell.isTir && optics.snell.theta2 !== null) {
      const sin2 = Math.sin(optics.snell.theta2);
      const cos2 = Math.cos(optics.snell.theta2);
      const traX = cx + sin2 * rayLenFixed;
      const traY = cy + cos2 * rayLenFixed;
      arrow(ctx, cx, cy, traX, traY, { color: p.work, width: 2.8, head: 10 });

      // Angle arc theta_2 from lower normal (+pi/2 down) toward refracted ray (+pi/2 - theta_2)
      if (optics.snell.theta2 > 0.04) {
        const arcR2 = clamp(rayLen * 0.34, 24, 38);
        ctx.strokeStyle = p.work;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, arcR2, Math.PI / 2 - optics.snell.theta2, Math.PI / 2);
        ctx.stroke();

        const midA2 = Math.PI / 2 - optics.snell.theta2 * 0.5;
        ctx.font = `700 10.5px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = p.work;
        ctx.fillText('θ₂', cx + Math.cos(midA2) * (arcR2 + 13), cy + Math.sin(midA2) * (arcR2 + 13));
      }
    } else if (optics.thetaCDeg !== null) {
      // Greyed grazing cue + TIR badge in lower medium
      ctx.strokeStyle = withAlpha(p.ink3, 0.5);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + rayLenFixed * 0.8, cy + 10);
      ctx.stroke();
      ctx.setLineDash([]);

      const badgeText = narrow ? L.tirBadgeNarrow(optics.thetaCDeg) : L.tirBadge(optics.thetaCDeg);
      ctx.font = `700 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      const tw = ctx.measureText(badgeText).width;
      const bw = Math.min(stageW - 24, tw + 18);
      const bh = 24;
      const bx = cx - bw * 0.5;
      const by = cy + (stageY + stageH - cy) * 0.5 - bh * 0.5;

      ctx.fillStyle = withAlpha(p.paper, 0.94);
      ctx.strokeStyle = p.heat;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = p.heat;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, cx, by + bh * 0.5 + 0.5, bw - 10);
    }

    // Angle arcs theta_1 and theta_r measured from upper normal (-pi/2)
    if (optics.theta1 > 0.04) {
      const arcR1 = clamp(rayLen * 0.34, 24, 38);
      // theta_1: from -pi/2 - theta1 to -pi/2
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, arcR1, -Math.PI / 2 - optics.theta1, -Math.PI / 2);
      ctx.stroke();

      const midA1 = -Math.PI / 2 - optics.theta1 * 0.5;
      ctx.font = `700 10.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = p.cold;
      ctx.fillText('θ₁', cx + Math.cos(midA1) * (arcR1 + 13), cy + Math.sin(midA1) * (arcR1 + 13));

      // theta_r: from -pi/2 to -pi/2 + theta1
      const arcRr = arcR1 * 0.8;
      ctx.strokeStyle = p.heat;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, arcRr, -Math.PI / 2, -Math.PI / 2 + optics.theta1);
      ctx.stroke();

      const midAr = -Math.PI / 2 + optics.theta1 * 0.5;
      ctx.fillStyle = p.heat;
      ctx.fillText('θᵣ', cx + Math.cos(midAr) * (arcRr + 12), cy + Math.sin(midAr) * (arcRr + 12));
    }

    // Medium badges & normal / interface labels (kept in quiet corners)
    const drawCornerPill = (text: string, x: number, y: number, color: string, alignRight = false) => {
      ctx.save();
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.direction = dir;
      const w = ctx.measureText(text).width + 12;
      const h = 18;
      const rx = alignRight ? x - w : x;
      ctx.fillStyle = withAlpha(p.paper, 0.88);
      ctx.strokeStyle = withAlpha(color, 0.45);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(rx, y, w, h, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, rx + w * 0.5, y + h * 0.5 + 0.5, w - 6);
      ctx.restore();
    };

    drawCornerPill(narrow ? L.med1Short(n1) : L.med1Tag(n1), stageX + 8, stageY + 8, p.cold);
    drawCornerPill(narrow ? L.med2Short(n2) : L.med2Tag(n2), stageX + 8, stageY + stageH - 26, p.work);

    // Normal label near top of dashed line
    ctx.save();
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.normalTag, cx + 6, stageY + 8);

    // z = 0 tag on right edge of interface
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.ifaceTag, stageX + stageW - 8, cy - 4);
    ctx.restore();

    ctx.restore(); // end main stage clip

    // Stage border
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(stageX, stageY, stageW, stageH, 6);
    ctx.stroke();

    // ==================== 2. BOTTOM PHASE-MATCHING STRIP (z = 0) ====================
    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      narrow ? L.stripTitleNarrow(optics.kPar, optics.snell.isTir) : L.stripTitle(optics.kPar, optics.snell.isTir),
      stageX + 2,
      stripY - 3,
      stageW - 4,
    );
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(stageX, stripY, stageW, stripH, 5);
    ctx.clip();

    ctx.fillStyle = withAlpha(p.paper2, 0.72);
    ctx.fillRect(stageX, stripY, stageW, stripH);

    const midY = stripY + stripH * 0.5;
    const ampY = Math.max(6, stripH * 0.36);

    // Midline
    ctx.strokeStyle = withAlpha(p.rule, 0.9);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(stageX, midY);
    ctx.lineTo(stageX + stageW, midY);
    ctx.stroke();

    // Vertical normal alignment tick
    ctx.strokeStyle = withAlpha(p.ink2, 0.4);
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, stripY);
    ctx.lineTo(cx, stripY + stripH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Boundary phase waveform cos(2 pi * (kPar * dx / lam0Px - phaseCycles))
    const kParPx = (2 * Math.PI * optics.kPar) / lam0Px;
    const samples = 180;

    // Medium 1 boundary wave (solid blue)
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const px = stageX + (i / samples) * stageW;
      const dx = px - cx;
      const val = Math.cos(kParPx * dx - 2 * Math.PI * phaseCycles);
      const py = midY - val * ampY;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Medium 2 boundary wave (dashed teal overlapping identically when not in TIR!)
    if (!optics.snell.isTir && optics.snell.theta2 !== null) {
      const kPar2Px = (2 * Math.PI * n2 * Math.sin(optics.snell.theta2)) / lam0Px;
      ctx.strokeStyle = p.work;
      ctx.lineWidth = 2.0;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const px = stageX + (i / samples) * stageW;
        const dx = px - cx;
        const val = Math.cos(kPar2Px * dx - 2 * Math.PI * phaseCycles);
        const py = midY - val * ampY;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Crest ticks along the strip aligned directly under the hinge dots on z = 0
    if (sin1 > 0.02) {
      const xStep = lam1Px / sin1;
      const kMin = Math.floor((stageX - cx) / xStep - 1);
      const kMax = Math.ceil((stageX + stageW - cx) / xStep + 1);
      ctx.strokeStyle = withAlpha(p.accent, 0.75);
      ctx.lineWidth = 1.4;
      for (let m = kMin; m <= kMax; m++) {
        const hx = cx + (m + phaseCycles) * xStep;
        if (hx >= stageX + 3 && hx <= stageX + stageW - 3) {
          ctx.beginPath();
          ctx.moveTo(hx, stripY + 2);
          ctx.lineTo(hx, midY - ampY);
          ctx.stroke();
          ctx.fillStyle = p.accent;
          ctx.beginPath();
          ctx.arc(hx, midY - ampY, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore(); // end strip clip

    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(stageX, stripY, stageW, stripH, 5);
    ctx.stroke();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [n1, n2, theta1Deg, playing, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(n1, n2, theta1Deg, optics.theta2Deg, optics.kPar, optics.lamRatio)}`}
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
                background: 'var(--work)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.theta2Readout}:{' '}
            <bdi class="ltr">
              <b class="q">{optics.theta2Deg !== null ? optics.theta2Deg.toFixed(2) : '—'}</b>
              {optics.theta2Deg !== null ? '°' : ''}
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
                background: 'var(--accent)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.kParReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{optics.kPar.toFixed(3)}</b>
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
            {L.lamRatioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{optics.lamRatio.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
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
            label={L.n1Slider}
            min={N_MIN}
            max={N_MAX}
            step={0.01}
            value={n1}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setN1(cleanIndex(v, base.n1))}
          />
          <Slider
            label={L.n2Slider}
            min={N_MIN}
            max={N_MAX}
            step={0.01}
            value={n2}
            format={(v) => v.toFixed(2)}
            onChange={(v) => setN2(cleanIndex(v, base.n2))}
          />
          <Slider
            label={L.thetaSlider}
            min={THETA_MIN}
            max={THETA_MAX}
            step={1}
            value={theta1Deg}
            format={(v) => `${Math.round(v)}°`}
            onChange={(v) => setTheta1Deg(cleanThetaDeg(v, base.theta1Deg))}
          />
        </>
      }
    />
  );
}
