/**
 * Radiation pressure and solar-sail propulsion (lesson 15.1, figure fig-15-1b).
 *
 * Solar sail spacecraft model (matching WaveLab Part V §5.2):
 *   - Sail area A = 32.0 m^2, spacecraft mass m = 5.0 kg, flight horizon 0..30 days.
 *   - Normal-incidence radiation pressure: P = (1 + R) I / c [Pa], R in [0, 1].
 *   - Thrust force: F = P * A [N]; acceleration a = F / m; daily speed gain dv/day = a * 86400 [m/s].
 *   - At 1 AU (I = 1361 W/m^2):
 *       * Perfect mirror (R = 1.0): P = 9.08 uPa, F = 0.291 mN, dv/day = 5.02 m/s (150.6 m/s in 30 days).
 *       * Perfect absorber (R = 0.0): P = 4.54 uPa, F = 0.145 mN, dv/day = 2.51 m/s (75.3 m/s in 30 days).
 *
 * Top panel: animated schematic of incident photon/wave stream from the left hitting the solar sail,
 * reflecting fraction R leftward (or radiating warm thermal glow when absorbed), with scaled momentum-transfer
 * arrows and net rightward thrust vector F.
 * Bottom panel: velocity gain dv(t) = (F/m) t over 0..30 days comparing the current sail (solid blue) against
 * perfect-mirror R = 1 (dashed green) and perfect-absorber R = 0 (dashed orange) references.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { C_LIGHT, radiationPressure } from '~/physics/em';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, mix, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type SailSurfacePreset = 'mirror' | 'absorber';
export type RadiationPressureSailTaskId = 'mirror-sail-1au' | 'absorber-half-push' | 'close-to-sun';

export interface RadiationPressureSailProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  irradiance?: number;
  reflectivity?: number;
  tasks?: RadiationPressureSailTaskId[];
}

const DEFAULT_FIG_ID = 'fig-15-1b';

const SAIL_AREA = 32.0; // m^2
const SAIL_MASS = 5.0; // kg
const SECONDS_PER_DAY = 86_400; // s
const HORIZON_DAYS = 30; // days
const MAX_IRRADIANCE = 2500; // W/m^2

const STEP_PRESETS: Record<string, { irradiance: number; reflectivity: number }> = {
  'mirror-sail-1au': { irradiance: 1361, reflectivity: 1.0 },
  'absorber-half-push': { irradiance: 1361, reflectivity: 0.0 },
  'close-to-sun': { irradiance: 2500, reflectivity: 1.0 },
};

const SURFACE_PRESETS: readonly { id: SailSurfacePreset; r: number }[] = [
  { id: 'mirror', r: 1.0 },
  { id: 'absorber', r: 0.0 },
];

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanIrradiance = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 500, 2500) : d;

const cleanReflectivity = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 0.0, 1.0) : d;

function velocityScale(dvMirror30: number, narrow: boolean): { yMax: number; ticks: number[] } {
  const rawTop = Math.max(40, dvMirror30 * 1.16);
  const rawTicks = niceTicks(0, rawTop, narrow ? 3 : 4);
  const step = rawTicks.length >= 2 ? rawTicks[1] - rawTicks[0] : rawTop;
  const yMax = Math.ceil(rawTop / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let k = 0; k * step <= yMax + step * 1e-6; k++) {
    ticks.push(Number((k * step).toPrecision(10)));
  }
  return { yMax, ticks };
}

const TEXT = {
  en: {
    task: {
      'mirror-sail-1au':
        'At 1 AU (I = 1361 W/m²) with a perfect mirror (R = 1.0), verify P = 9.08 μPa, F = 0.291 mN, and Δv/day = 5.02 m/s.',
      'absorber-half-push':
        'Switch to a perfect absorber (R = 0.0) at 1 AU: reflected momentum vanishes, halving pressure to 4.54 μPa and thrust to 0.145 mN.',
      'close-to-sun':
        'Raise irradiance to 2500 W/m² with R = 1.0 (closer to the Sun): thrust scales linearly with I, nearly doubling the 30-day speed gain.',
    } satisfies Record<RadiationPressureSailTaskId, string>,
    label:
      'Live figure: solar sail schematic with incident light, reflected rays, absorbed heat glow, and net thrust vector above a 30-day velocity-gain graph comparing current reflectivity against mirror and absorber limits.',
    preset: {
      mirror: 'Perfect mirror (R = 1.0)',
      absorber: 'Perfect absorber (R = 0.0)',
    } satisfies Record<SailSurfacePreset, string>,
    reflectivitySlider: 'reflectivity R',
    irradianceSlider: 'irradiance I (W/m²)',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    pressureReadout: 'radiation pressure P',
    thrustReadout: 'thrust force F',
    dailyGainReadout: 'daily speed gain Δv/day',
    topTitle: (I: number, R: number) =>
      `Solar sail (A = 32 m², m = 5 kg): I = ${I.toFixed(0)} W/m², R = ${R.toFixed(1)}`,
    botTitle: '30-day velocity gain Δv(t) = (F / m) t — tiny force, steady acceleration',
    xAxisDays: 'mission time t (days)',
    yAxisDv: 'Δv (m/s)',
    incidentTag: 'incident I/c',
    reflectedTag: (R: number) => `reflected ${Math.round(R * 100)}%`,
    absorbedTag: (absPct: number) => `absorbed ${absPct}%`,
    thrustTag: (fMn: number) => `F = ${fMn.toFixed(3)} mN`,
    sailTag: '32 m² sail',
    mirrorLegend: 'mirror (R = 1)',
    currentLegend: (R: number) => `current (R = ${R.toFixed(1)})`,
    absorberLegend: 'absorber (R = 0)',
    day30Tag: (dv30: number) => `30 d: ${dv30.toFixed(0)} m/s`,
    describe: (I: number, R: number, pUPa: number, fMn: number, dvDay: number) =>
      `Irradiance I = ${I.toFixed(0)} W/m², reflectivity R = ${R.toFixed(1)}: radiation pressure P = ${pUPa.toFixed(2)} μPa, thrust F = ${fMn.toFixed(3)} mN, daily speed gain Δv/day = ${dvDay.toFixed(2)} m/s.`,
  },
  he: {
    task: {
      'mirror-sail-1au': `במרחק ${iso('1 AU')} (${iso('I = 1361 W/m²')}) עם מראה מושלמת (${iso('R = 1.0')}), ודאו לחץ קרינה ${iso('9.08 μPa')}, כוח דחף ${iso('0.291 mN')} ותוספת מהירות יומית ${iso('5.02 m/s')}.`,
      'absorber-half-push': `עברו למשטח בולע (${iso('R = 0.0')}) ב־${iso('1 AU')}: ההחזרה נעלמת, לחץ הקרינה קטן בחצי ל־${iso('4.54 μPa')} והדחף ל־${iso('0.145 mN')}.`,
      'close-to-sun': `הגדילו את עוצמת הקרינה ל־${iso('2500 W/m²')} עם ${iso('R = 1.0')} (קרוב יותר לשמש): הדחף גדל ליניארית עם ${iso('I')} וכמעט מכפיל את תוספת המהירות ל־30 יום.`,
    } satisfies Record<RadiationPressureSailTaskId, string>,
    label: `איור חי: סכמת מפרש שמש עם קרני אור פוגעות, החזרה, חימום בבליעה ווקטור כוח הדחף מעל גרף תוספת מהירות ל־30 יום בהשוואה למראה מושלמת ולמשטח בולע.`,
    preset: {
      mirror: `מראה מושלמת (${iso('R = 1.0')})`,
      absorber: `משטח בולע (${iso('R = 0.0')})`,
    } satisfies Record<SailSurfacePreset, string>,
    reflectivitySlider: `מקדם החזרה ${iso('R')}`,
    irradianceSlider: `עוצמת קרינה ${iso('I (W/m²)')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    pressureReadout: `לחץ קרינה ${iso('P')}`,
    thrustReadout: `כוח דחף ${iso('F')}`,
    dailyGainReadout: `תוספת מהירות יומית (${iso('Δv')} ליום)`,
    topTitle: (I: number, R: number) =>
      `מפרש שמש (${iso('A = 32 m²')}, ${iso('m = 5 kg')}): ${iso(`I = ${I.toFixed(0)} W/m²`)}, ${iso(`R = ${R.toFixed(1)}`)}`,
    botTitle: `תוספת מהירות ב־30 יום ${iso('Δv(t) = (F / m) t')} — כוח זעיר שמצטבר למהירות משמעותית`,
    xAxisDays: 'זמן משימה (ימים)',
    yAxisDv: iso('Δv (m/s)'),
    incidentTag: `שטף תנע פוגע ${iso('I/c')}`,
    reflectedTag: (R: number) => `החזרה ${iso(`${Math.round(R * 100)}%`)}`,
    absorbedTag: (absPct: number) => `בליעה ${iso(`${absPct}%`)}`,
    thrustTag: (fMn: number) => iso(`F = ${fMn.toFixed(3)} mN`),
    sailTag: `מפרש ${iso('32 m²')}`,
    mirrorLegend: `מראה מושלמת (${iso('R = 1')})`,
    currentLegend: (R: number) => `מפרש נוכחי (${iso(`R = ${R.toFixed(1)}`)})`,
    absorberLegend: `משטח בולע (${iso('R = 0')})`,
    day30Tag: (dv30: number) => `30 יום: ${iso(`${dv30.toFixed(0)} m/s`)}`,
    describe: (I: number, R: number, pUPa: number, fMn: number, dvDay: number) =>
      `עוצמת קרינה ${iso(`I = ${I.toFixed(0)} W/m²`)}, מקדם החזרה ${iso(`R = ${R.toFixed(1)}`)}: לחץ קרינה ${iso(`${pUPa.toFixed(2)} μPa`)}, כוח דחף ${iso(`${fMn.toFixed(3)} mN`)}, תוספת מהירות יומית ${iso(`${dvDay.toFixed(2)} m/s`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function RadiationPressureSail(props: RadiationPressureSailProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    irradiance: cleanIrradiance(props.irradiance, 1361),
    reflectivity: cleanReflectivity(props.reflectivity, 1.0),
  };

  const [irradiance, setIrradiance] = useState<number>(base.irradiance);
  const [reflectivity, setReflectivity] = useState<number>(base.reflectivity);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is RadiationPressureSailTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const rawI = st.irradiance ?? st.I;
        const rawR = st.reflectivity ?? st.R;
        const nextI = typeof rawI === 'number' ? cleanIrradiance(rawI, base.irradiance) : preset?.irradiance;
        const nextR = typeof rawR === 'number' ? cleanReflectivity(rawR, base.reflectivity) : preset?.reflectivity;
        if (nextI !== undefined) setIrradiance(nextI);
        if (nextR !== undefined) setReflectivity(nextR);
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  const model = useMemo(() => {
    const pressurePa = radiationPressure(irradiance, reflectivity); // P = (1 + R) I / c [Pa]
    const pressureUPa = pressurePa * 1e6;
    const thrustN = pressurePa * SAIL_AREA;
    const thrustMN = thrustN * 1e3;
    const accel = thrustN / SAIL_MASS;
    const dvPerDay = accel * SECONDS_PER_DAY;
    const dv30 = dvPerDay * HORIZON_DAYS;

    // Reference limits at the same irradiance I for direct comparison on the 30-day curve
    const pMirrorPa = radiationPressure(irradiance, 1.0);
    const pAbsorbPa = radiationPressure(irradiance, 0.0);
    const dvMirrorPerDay = ((pMirrorPa * SAIL_AREA) / SAIL_MASS) * SECONDS_PER_DAY;
    const dvAbsorbPerDay = ((pAbsorbPa * SAIL_AREA) / SAIL_MASS) * SECONDS_PER_DAY;

    // Momentum-flux components for schematic scaling: incident I/c, reflected R*I/c
    const incidentFlux = irradiance / C_LIGHT;
    const maxThrustN = radiationPressure(MAX_IRRADIANCE, 1.0) * SAIL_AREA;

    return {
      pressurePa,
      pressureUPa,
      thrustN,
      thrustMN,
      dvPerDay,
      dv30,
      dvMirrorPerDay,
      dvAbsorbPerDay,
      dvMirror30: dvMirrorPerDay * HORIZON_DAYS,
      dvAbsorb30: dvAbsorbPerDay * HORIZON_DAYS,
      incidentFlux,
      thrustFrac: maxThrustN > 0 ? thrustN / maxThrustN : 0,
    };
  }, [irradiance, reflectivity]);

  useEffect(() => {
    setLive(L.describe(irradiance, reflectivity, model.pressureUPa, model.thrustMN, model.dvPerDay));
    const t = props.tasks;
    if (t?.includes('mirror-sail-1au') && Math.abs(irradiance - 1361) <= 10 && reflectivity >= 0.95) {
      markTask(`${figId}:mirror-sail-1au`);
    }
    if (t?.includes('absorber-half-push') && Math.abs(irradiance - 1361) <= 10 && reflectivity <= 0.05) {
      markTask(`${figId}:absorber-half-push`);
    }
    if (t?.includes('close-to-sun') && irradiance >= 2450 && reflectivity >= 0.95) {
      markTask(`${figId}:close-to-sun`);
    }
  }, [irradiance, reflectivity, model.pressureUPa, model.thrustMN, model.dvPerDay, figId]);

  const handleReset = () => {
    setIrradiance(base.irradiance);
    setReflectivity(base.reflectivity);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsed = Math.max(0, t - tAnchorRef.current);

    const splitY = vw.h * 0.48;
    const leftPad = narrow ? 48 : 54;
    const stageBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: 12, r: 12, t: 24, b: 8 });
    const botBox = insetBox({ x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 }, { l: leftPad, r: 16, t: 24, b: 40 });

    // ==================== 1. TOP PANEL: SOLAR SAIL SCHEMATIC ====================
    // Title (keep clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(irradiance, reflectivity), 12, 10, Math.max(80, vw.w - 104));
    ctx.restore();

    // Subtle schematic frame
    ctx.save();
    ctx.fillStyle = withAlpha(p.paper2, 0.5);
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(stageBox.x, stageBox.y, stageBox.w, stageBox.h, 6);
    ctx.fill();
    ctx.stroke();

    // Clip schematic artwork to stageBox
    ctx.beginPath();
    ctx.roundRect(stageBox.x + 1, stageBox.y + 1, stageBox.w - 2, stageBox.h - 2, 5);
    ctx.clip();

    const cy = stageBox.y + stageBox.h * 0.52;
    const sunX = stageBox.x;
    const sailX = stageBox.x + stageBox.w * 0.55;
    const sailH = Math.min(stageBox.h * 0.66, narrow ? 88 : 112);
    const sailTop = cy - sailH * 0.5;
    const sailBot = cy + sailH * 0.5;
    const fluxIntensity = clamp((irradiance - 300) / (MAX_IRRADIANCE - 300), 0.2, 1.0);

    // Warm sunlight glow entering from the left edge
    const sunGlow = ctx.createLinearGradient(sunX, cy, sunX + stageBox.w * 0.34, cy);
    sunGlow.addColorStop(0, withAlpha(p.heat, 0.24 * fluxIntensity + 0.08));
    sunGlow.addColorStop(1, withAlpha(p.heat, 0));
    ctx.fillStyle = sunGlow;
    ctx.fillRect(stageBox.x, stageBox.y, stageBox.w * 0.36, stageBox.h);

    // Incident photon wavelets streaming left -> right onto the sail
    const laneCount = 5;
    const spanX = sailX - (stageBox.x + 10);
    const speedPx = 76;
    const packetCount = 4;

    for (let lane = 0; lane < laneCount; lane++) {
      const frac = lane / (laneCount - 1);
      const ly = sailTop + 12 + frac * (sailH - 24);

      // Subtle beam track
      ctx.strokeStyle = withAlpha(p.cold, 0.14 + 0.12 * fluxIntensity);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(stageBox.x + 6, ly);
      ctx.lineTo(sailX - 4, ly);
      ctx.stroke();

      // Animated incident wave packets moving rightward
      for (let k = 0; k < packetCount; k++) {
        const u = ((elapsed * speedPx) / spanX + (k + lane * 0.23) / packetCount) % 1;
        const px = stageBox.x + 10 + u * (spanX - 10);
        const waveLen = narrow ? 16 : 22;
        const xStart = Math.max(stageBox.x + 4, px - waveLen * 0.5);
        const xEnd = Math.min(sailX - 4, px + waveLen * 0.5);
        if (xEnd - xStart < 4) continue;

        ctx.strokeStyle = withAlpha(p.cold, 0.45 + 0.45 * fluxIntensity);
        ctx.lineWidth = 1.6 + 0.7 * fluxIntensity;
        ctx.beginPath();
        const steps = 14;
        for (let s = 0; s <= steps; s++) {
          const sx = xStart + (s / steps) * (xEnd - xStart);
          const env = Math.sin((s / steps) * Math.PI);
          const sy = ly + Math.sin(((sx - elapsed * speedPx) * 2 * Math.PI) / 10) * 3.5 * env;
          if (s === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }
    }

    // Reflected photon wavelets streaming right -> left when reflectivity R > 0
    if (reflectivity > 0.01) {
      const refAlpha = reflectivity * (0.38 + 0.55 * fluxIntensity);
      for (let lane = 0; lane < laneCount; lane++) {
        const frac = lane / (laneCount - 1);
        const ly = sailTop + 12 + frac * (sailH - 24) + 5;
        for (let k = 0; k < packetCount; k++) {
          const u = ((elapsed * speedPx) / spanX + (k + lane * 0.37 + 0.5) / packetCount) % 1;
          const px = sailX - 8 - u * (spanX - 10);
          const waveLen = narrow ? 15 : 20;
          const xStart = Math.max(stageBox.x + 4, px - waveLen * 0.5);
          const xEnd = Math.min(sailX - 5, px + waveLen * 0.5);
          if (xEnd - xStart < 4) continue;

          ctx.strokeStyle = withAlpha(p.work, refAlpha);
          ctx.lineWidth = 1.5 + 0.6 * reflectivity;
          ctx.setLineDash([4, 2]);
          ctx.beginPath();
          const steps = 12;
          for (let s = 0; s <= steps; s++) {
            const sx = xStart + (s / steps) * (xEnd - xStart);
            const env = Math.sin((s / steps) * Math.PI);
            const sy = ly + Math.sin(((sx + elapsed * speedPx) * 2 * Math.PI) / 10) * 3.0 * env;
            if (s === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
    }

    // Absorbed thermal glow around the sail when (1 - R) > 0
    const absorbFrac = 1 - reflectivity;
    if (absorbFrac > 0.02) {
      const pulse = 0.85 + 0.15 * Math.sin(elapsed * 3.2);
      const heatGrad = ctx.createRadialGradient(sailX, cy, 4, sailX, cy, sailH * 0.62);
      heatGrad.addColorStop(0, withAlpha(p.heat, 0.36 * absorbFrac * pulse));
      heatGrad.addColorStop(1, withAlpha(p.heat, 0));
      ctx.fillStyle = heatGrad;
      ctx.beginPath();
      ctx.arc(sailX, cy, sailH * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }

    // Support booms & spacecraft bus behind (right of) the sail
    const busX = sailX + (narrow ? 22 : 30);
    ctx.strokeStyle = withAlpha(p.ink2, 0.65);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sailX + 2, sailTop + 6);
    ctx.lineTo(busX, cy);
    ctx.lineTo(sailX + 2, sailBot - 6);
    ctx.stroke();

    // Spacecraft bus rectangle
    const busW = narrow ? 14 : 18;
    const busH = narrow ? 16 : 20;
    ctx.fillStyle = p.paper;
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(busX - 2, cy - busH / 2, busW, busH, 3);
    ctx.fill();
    ctx.stroke();

    // Sail membrane: blends smoothly from dark warm charcoal (R = 0) to gleaming specular mirror (R = 1)
    const sailW = narrow ? 6 : 7;
    const sailBaseColor = mix(p.ink, p.cold, 0.25 + 0.65 * reflectivity);
    const sailGrad = ctx.createLinearGradient(sailX - sailW / 2, sailTop, sailX + sailW / 2, sailBot);
    if (reflectivity > 0.5) {
      sailGrad.addColorStop(0, mix(p.cold, '#ffffff', 0.65 * reflectivity));
      sailGrad.addColorStop(0.5, sailBaseColor);
      sailGrad.addColorStop(1, mix(p.cold, '#ffffff', 0.45 * reflectivity));
    } else {
      sailGrad.addColorStop(0, mix(p.ink, p.heat, 0.28 * absorbFrac));
      sailGrad.addColorStop(1, mix(p.ink2, p.heat, 0.18 * absorbFrac));
    }
    ctx.fillStyle = sailGrad;
    ctx.strokeStyle = reflectivity > 0.5 ? p.cold : p.heat;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(sailX - sailW / 2, sailTop, sailW, sailH, 3);
    ctx.fill();
    ctx.stroke();

    // Scaled momentum-transfer arrows above & below the beam
    const arrowScaleMax = Math.min(stageBox.w * 0.22, 92);
    const pInLen = Math.max(24, arrowScaleMax * (irradiance / MAX_IRRADIANCE));
    const pInY = stageBox.y + 14;
    const pInX1 = stageBox.x + 14;
    arrow(ctx, pInX1, pInY, pInX1 + pInLen, pInY, {
      color: p.cold,
      width: 2.0,
      head: 7,
    });

    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = p.cold;
    ctx.fillText(L.incidentTag, pInX1 + pInLen + 6, pInY, Math.max(40, stageBox.x + stageBox.w - (pInX1 + pInLen + 14)));

    // Reflected momentum arrow (pointing left) or absorbed label along bottom-left of stage
    const pRefY = stageBox.y + stageBox.h - 14;
    if (reflectivity > 0.02) {
      const pRefLen = Math.max(16, pInLen * reflectivity);
      const pRefXStart = sailX - 18;
      arrow(ctx, pRefXStart, pRefY, pRefXStart - pRefLen, pRefY, {
        color: p.work,
        width: 2.0,
        head: 7,
      });
      ctx.textAlign = 'right';
      ctx.fillStyle = p.work;
      ctx.fillText(
        L.reflectedTag(reflectivity),
        pRefXStart - pRefLen - 6,
        pRefY,
        Math.max(40, pRefXStart - pRefLen - stageBox.x - 12),
      );
    } else {
      ctx.textAlign = 'left';
      ctx.fillStyle = p.heat;
      ctx.fillText(L.absorbedTag(100), stageBox.x + 14, pRefY, Math.max(40, sailX - stageBox.x - 24));
    }

    // Net rightward thrust vector F originating from spacecraft bus
    const thrustStartX = busX + busW + 4;
    const availThrustW = Math.max(28, stageBox.x + stageBox.w - thrustStartX - 14);
    const thrustLen = Math.max(20, availThrustW * clamp(model.thrustFrac, 0.14, 1.0));
    arrow(ctx, thrustStartX, cy, thrustStartX + thrustLen, cy, {
      color: p.work,
      width: 3.0,
      head: 9,
      glow: withAlpha(p.work, 0.35),
    });

    // Thrust label above arrow & sail tag below sail
    ctx.font = `700 10px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.work;
    ctx.fillText(L.thrustTag(model.thrustMN), thrustStartX, cy - 8, availThrustW + 6);

    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.sailTag, sailX, sailBot + 3);
    ctx.restore();

    // ==================== 2. BOTTOM PANEL: 30-DAY VELOCITY GAIN Δv(t) ====================
    const { yMax: dvAxisMax, ticks: dvTicks } = velocityScale(model.dvMirror30, narrow);
    const botPlot = makePlot(
      botBox,
      {
        min: 0,
        max: HORIZON_DAYS,
        ticks: narrow ? [0, 10, 20, 30] : [0, 5, 10, 15, 20, 25, 30],
        format: (v) => v.toFixed(0),
        label: L.xAxisDays,
      },
      {
        min: 0,
        max: dvAxisMax,
        ticks: dvTicks,
        format: (v) => v.toFixed(0),
        label: L.yAxisDv,
      },
    );
    drawAxes(ctx, botPlot, p, { dir });

    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 19, Math.max(80, botBox.w - 4));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Translucent fill under the active sail curve Δv(t)
    ctx.fillStyle = withAlpha(p.cold, 0.14);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), botPlot.py(0));
    ctx.lineTo(botPlot.px(HORIZON_DAYS), botPlot.py(model.dv30));
    ctx.lineTo(botPlot.px(HORIZON_DAYS), botPlot.py(0));
    ctx.closePath();
    ctx.fill();

    // Perfect-mirror reference R = 1.0 (dashed green)
    ctx.strokeStyle = withAlpha(p.work, 0.85);
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), botPlot.py(0));
    ctx.lineTo(botPlot.px(HORIZON_DAYS), botPlot.py(model.dvMirror30));
    ctx.stroke();

    // Perfect-absorber reference R = 0.0 (dashed orange)
    ctx.strokeStyle = withAlpha(p.heat, 0.85);
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), botPlot.py(0));
    ctx.lineTo(botPlot.px(HORIZON_DAYS), botPlot.py(model.dvAbsorb30));
    ctx.stroke();
    ctx.setLineDash([]);

    // Current sail velocity-gain curve (solid blue)
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), botPlot.py(0));
    ctx.lineTo(botPlot.px(HORIZON_DAYS), botPlot.py(model.dv30));
    ctx.stroke();

    // Live animated flight marker travelling smoothly across 0..30 days (starts at day 18 so t=0 is clearly visible)
    const curDay = (18 + elapsed * 3.6) % HORIZON_DAYS;
    const curDv = model.dvPerDay * curDay;
    const dotX = botPlot.px(curDay);
    const dotY = botPlot.py(curDv);

    ctx.strokeStyle = withAlpha(p.ink2, 0.34);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(dotX, botBox.y + botBox.h);
    ctx.lineTo(dotX, dotY);
    ctx.lineTo(botBox.x, dotY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = p.cold;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 5.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 30-day endpoint badge
    const endX = botPlot.px(HORIZON_DAYS);
    const endY = botPlot.py(model.dv30);
    ctx.fillStyle = p.cold;
    ctx.beginPath();
    ctx.arc(endX, endY, 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.cold;
    ctx.fillText(L.day30Tag(model.dv30), endX - 6, Math.max(botBox.y + 14, endY - 5));
    ctx.restore();

    // Compact legend in top-left of bottom panel
    ctx.save();
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.currentLegend(reflectivity)}`, botBox.x + 7, botBox.y + 5);
    ctx.fillStyle = p.work;
    ctx.fillText(`--- ${L.mirrorLegend}`, botBox.x + 7, botBox.y + 18);
    ctx.fillStyle = p.heat;
    ctx.fillText(`--- ${L.absorberLegend}`, botBox.x + 7, botBox.y + 31);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [model, playing, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(irradiance, reflectivity, model.pressureUPa, model.thrustMN, model.dvPerDay)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.78 : 1.36}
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
            {L.pressureReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.pressureUPa.toFixed(2)}</b> μPa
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
            {L.thrustReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.thrustMN.toFixed(3)}</b> mN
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
            {L.dailyGainReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.dvPerDay.toFixed(2)}</b> m/s
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {SURFACE_PRESETS.map((pr) => (
              <Toggle
                key={pr.id}
                label={L.preset[pr.id]}
                on={Math.abs(reflectivity - pr.r) < 0.01}
                onChange={() => setReflectivity(pr.r)}
                swatch={pr.id === 'mirror' ? 'var(--work)' : 'var(--heat)'}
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
            label={L.reflectivitySlider}
            min={0.0}
            max={1.0}
            step={0.1}
            value={reflectivity}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setReflectivity(cleanReflectivity(v, base.reflectivity))}
          />
          <Slider
            label={L.irradianceSlider}
            min={500}
            max={2500}
            step={1}
            value={irradiance}
            format={(v) => `${Math.round(v)} W/m²`}
            onChange={(v) => setIrradiance(cleanIrradiance(v, base.irradiance))}
          />
        </>
      }
    />
  );
}
