/**
 * Harmonic oscillator phase space, symplectic vs naive Euler integrators,
 * and exact nonlinear pendulum period ratio (lesson 1.1, figure fig-1-1b).
 *
 * Modes:
 *   - 'phase' (animated): clockwise (x, v) phase-space ellipse for m = 1 kg, k = 16 N/m (omega0 = 4 rad/s)
 *     with constant-energy contours, clockwise flow chevrons, initial state marker, and moving state dot.
 *   - 'integrator' (static): 8-period comparison at dt = dtFrac * T between symplectic Velocity Verlet (blue)
 *     and naive explicit Euler (red) in phase space and log energy ratio E(t)/E0 vs time.
 *   - 'pendulum' (static): pendulum release-angle schematic beside T(theta0)/T_small vs theta0 (0°..150°),
 *     comparing exact elliptic AGM curve, quadratic+quartic perturbation, and flat small-angle line 1.00.
 * Steps may set { mode, x0, v0, dtFrac, thetaDeg }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  amplitudePhase,
  energies,
  pendulumPeriodApprox,
  pendulumPeriodRatio,
  simulateEuler,
  simulateVerlet,
} from '~/physics/oscillators';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { superscript } from './core/format';
import { arrow, chevron, withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type ShoPhaseSpaceMode = 'phase' | 'integrator' | 'pendulum';
export type ShoPhaseSpaceTaskId = 'ellipse' | 'euler-drift' | 'large-angle';

export interface ShoPhaseSpaceProps {
  id: string;
  lang: Lang;
  mode?: ShoPhaseSpaceMode;
  x0?: number;
  v0?: number;
  dtFrac?: number;
  thetaDeg?: number;
  tasks?: ShoPhaseSpaceTaskId[];
}

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanMode = (v: unknown, d: ShoPhaseSpaceMode): ShoPhaseSpaceMode =>
  v === 'phase' || v === 'integrator' || v === 'pendulum' ? v : d;
const cleanX0 = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, -2, 2) : d;
const cleanV0 = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), -4, 4) : d;
const cleanDtFrac = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, 0.01, 0.1) : d;
const cleanThetaDeg = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / 5) * 5, 5, 150) : d;

const MASS = 1;
const STIFFNESS = 16;
const OMEGA0 = Math.sqrt(STIFFNESS / MASS); // 4 rad/s
const PERIOD = (2 * Math.PI) / OMEGA0;
const INT_PERIODS = 8;

const TEXT = {
  en: {
    task: {
      ellipse: 'In phase-space mode, give the oscillator an initial velocity (|v₀| ≥ 2 m/s) and trace its larger clockwise ellipse.',
      'euler-drift': 'Switch to integrator mode to compare symplectic Velocity Verlet against naive Euler over 8 periods.',
      'large-angle': 'In pendulum mode, raise the release angle to θ₀ ≥ 90° and see how far the exact period exceeds the small-angle limit.',
    } satisfies Record<ShoPhaseSpaceTaskId, string>,
    label: 'Live figure: harmonic oscillator phase-space ellipse, Velocity Verlet vs naive Euler energy drift comparison, and exact large-angle pendulum period ratio.',
    mode: 'mode',
    modeName: {
      phase: 'phase space',
      integrator: 'integrators',
      pendulum: 'pendulum',
    } satisfies Record<ShoPhaseSpaceMode, string>,
    x0: 'initial position x₀',
    v0: 'initial velocity v₀',
    dtFrac: 'time step Δt / T',
    thetaDeg: 'release angle θ₀',
    ampReadout: 'amplitude A',
    vMaxReadout: 'peak speed vₘₐₓ',
    energyReadout: 'total energy E',
    verletErr: 'Verlet max |ΔE|/E₀',
    eulerErr: 'Euler end ΔE/E₀',
    dtReadout: 'step Δt / T',
    angleReadout: 'angle θ₀',
    exactReadout: 'exact T/T₀',
    approxReadout: 'approx T/T₀',
    xAxis: 'position x (m)',
    vAxis: 'velocity v (m/s)',
    cyclesAxis: 'time (periods)',
    eRatioAxis: 'energy ratio E / E₀',
    angleAxis: 'release angle θ₀',
    ratioAxis: 'period ratio T / T₀',
    phaseTitle: 'phase space (x, v)',
    pendulumTitle: 'pendulum release',
    verletLeg: 'Verlet',
    eulerLeg: 'Euler',
    exactLeg: 'exact (AGM)',
    approxLeg: '1 + θ₀²/16 + …',
    smallLeg: 'small-angle',
    describePhase: (a: number, vMax: number, e: number) =>
      `Phase space: amplitude ${a.toFixed(2)} m, peak speed ${vMax.toFixed(2)} m/s, total energy ${e.toFixed(2)} J.`,
    describeIntegrator: (vErr: number, eErr: number, dtF: number) =>
      `Integrator comparison at dt/T = ${dtF.toFixed(3)}: Verlet max error ${vErr.toFixed(3)}%, Euler end error ${eErr.toFixed(1)}%.`,
    describePendulum: (deg: number, exact: number, approx: number) =>
      `Pendulum at ${Math.round(deg)} degrees: exact period ratio ${exact.toFixed(4)}, perturbation ${approx.toFixed(4)}.`,
  },
  he: {
    task: {
      ellipse: `במצב מרחב הפאזה, תנו למתנד מהירות התחלתית (${iso('|v₀| ≥ 2 m/s')}) ועקבו אחר האליפסה הגדולה יותר הנעה עם כיוון השעון.`,
      'euler-drift': `עברו למצב אינטגרטורים כדי להשוות את אלגוריתם ורלה הסימפלקטי מול אוילר הפשוט לאורך ${iso('8')} מחזורים.`,
      'large-angle': `במצב מטוטלת, הגדילו את זווית השחרור ל-${iso('θ₀ ≥ 90°')} וראו בכמה זמן המחזור המדויק חורג מקירוב הזוויות הקטנות.`,
    } satisfies Record<ShoPhaseSpaceTaskId, string>,
    label: 'איור חי: אליפסת מרחב הפאזה של מתנד הרמוני, השוואת סחיפת אנרגיה בין ורלה לאוילר, ויחס זמן המחזור המדויק של מטוטלת בזוויות גדולות.',
    mode: 'מצב',
    modeName: {
      phase: 'מרחב הפאזה',
      integrator: 'אינטגרטורים',
      pendulum: 'מטוטלת',
    } satisfies Record<ShoPhaseSpaceMode, string>,
    x0: `מיקום התחלתי ${iso('x₀')}`,
    v0: `מהירות התחלתית ${iso('v₀')}`,
    dtFrac: `צעד זמן ${iso('Δt / T')}`,
    thetaDeg: `זווית שחרור ${iso('θ₀')}`,
    ampReadout: `משרעת ${iso('A')}`,
    vMaxReadout: `מהירות מרבית ${iso('vₘₐₓ')}`,
    energyReadout: `אנרגיה כוללת ${iso('E')}`,
    verletErr: `שגיאת ורלה מרבית ${iso('|ΔE|/E₀')}`,
    eulerErr: `שגיאת אוילר בסוף ${iso('ΔE/E₀')}`,
    dtReadout: `צעד ${iso('Δt / T')}`,
    angleReadout: `זווית ${iso('θ₀')}`,
    exactReadout: `מדויק ${iso('T/T₀')}`,
    approxReadout: `קירוב ${iso('T/T₀')}`,
    xAxis: `מיקום ${iso('x (m)')}`,
    vAxis: `מהירות ${iso('v (m/s)')}`,
    cyclesAxis: 'זמן (מחזורים)',
    eRatioAxis: `יחס אנרגיה ${iso('E / E₀')}`,
    angleAxis: `זווית שחרור ${iso('θ₀')}`,
    ratioAxis: `יחס זמן מחזור ${iso('T / T₀')}`,
    phaseTitle: `מרחב הפאזה ${iso('(x, v)')}`,
    pendulumTitle: 'שחרור המטוטלת',
    verletLeg: 'ורלה',
    eulerLeg: 'אוילר',
    exactLeg: `מדויק ${iso('(AGM)')}`,
    approxLeg: iso('1 + θ₀²/16 + …'),
    smallLeg: 'זוויות קטנות',
    describePhase: (a: number, vMax: number, e: number) =>
      `מרחב הפאזה: משרעת ${iso(`${a.toFixed(2)} m`)}, מהירות מרבית ${iso(`${vMax.toFixed(2)} m/s`)}, אנרגיה כוללת ${iso(`${e.toFixed(2)} J`)}.`,
    describeIntegrator: (vErr: number, eErr: number, dtF: number) =>
      `השוואת אינטגרטורים עבור ${iso(`Δt/T = ${dtF.toFixed(3)}`)}: שגיאת ורלה מרבית ${iso(`${vErr.toFixed(3)}%`)}, שגיאת אוילר בסוף ${iso(`${eErr.toFixed(1)}%`)}.`,
    describePendulum: (deg: number, exact: number, approx: number) =>
      `מטוטלת בזווית ${iso(`${Math.round(deg)}°`)}: יחס זמן מחזור מדויק ${iso(exact.toFixed(4))}, קירוב ${iso(approx.toFixed(4))}.`,
  },
} satisfies Record<Lang, unknown>;

export default function ShoPhaseSpace(props: ShoPhaseSpaceProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    mode: cleanMode(props.mode, 'phase'),
    x0: cleanX0(props.x0, 1),
    v0: cleanV0(props.v0, 0),
    dtFrac: cleanDtFrac(props.dtFrac, 0.05),
    thetaDeg: cleanThetaDeg(props.thetaDeg, 20),
  };

  const [mode, setMode] = useState<ShoPhaseSpaceMode>(base.mode);
  const [x0, setX0] = useState(base.x0);
  const [v0, setV0] = useState(base.v0);
  const [dtFrac, setDtFrac] = useState(base.dtFrac);
  const [thetaDeg, setThetaDeg] = useState(base.thetaDeg);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (st.mode === 'phase' || st.mode === 'integrator' || st.mode === 'pendulum') setMode(st.mode);
        if (typeof st.x0 === 'number') setX0(cleanX0(st.x0, base.x0));
        if (typeof st.v0 === 'number') setV0(cleanV0(st.v0, base.v0));
        if (typeof st.dtFrac === 'number') setDtFrac(cleanDtFrac(st.dtFrac, base.dtFrac));
        if (typeof st.thetaDeg === 'number') setThetaDeg(cleanThetaDeg(st.thetaDeg, base.thetaDeg));
      }),
    [props.id],
  );

  // Phase-space quantities
  const { amplitude, phase } = amplitudePhase(x0, v0, OMEGA0);
  const vMax = amplitude * OMEGA0;
  const totalEnergy = energies(x0, v0, MASS, STIFFNESS).total;

  // Integrator comparison (8 periods from non-zero state)
  const intData = useMemo(() => {
    const ix0 = x0 === 0 && v0 === 0 ? 1 : x0;
    const iv0 = x0 === 0 && v0 === 0 ? 0 : v0;
    const dt = dtFrac * PERIOD;
    const steps = Math.max(8, Math.round(INT_PERIODS / dtFrac));
    const verlet = simulateVerlet({ mass: MASS, stiffness: STIFFNESS, x0: ix0, v0: iv0, dt, steps });
    const euler = simulateEuler({ mass: MASS, stiffness: STIFFNESS, x0: ix0, v0: iv0, dt, steps });
    const e0 = energies(ix0, iv0, MASS, STIFFNESS).total;
    const ampInt = amplitudePhase(ix0, iv0, OMEGA0).amplitude;

    const verletRatio = new Float64Array(steps + 1);
    const eulerRatio = new Float64Array(steps + 1);
    let verletMaxErrPct = 0;
    for (let i = 0; i <= steps; i++) {
      const ev = energies(verlet.positions[i], verlet.velocities[i], MASS, STIFFNESS).total;
      const ee = energies(euler.positions[i], euler.velocities[i], MASS, STIFFNESS).total;
      const rv = ev / e0;
      const re = ee / e0;
      verletRatio[i] = rv;
      eulerRatio[i] = re;
      const errPct = Math.abs(rv - 1) * 100;
      if (errPct > verletMaxErrPct) verletMaxErrPct = errPct;
    }
    const eulerEndRatio = eulerRatio[steps];
    const eulerEndErrPct = (eulerEndRatio - 1) * 100;
    return {
      verlet,
      euler,
      verletRatio,
      eulerRatio,
      verletMaxErrPct,
      eulerEndErrPct,
      eulerEndRatio,
      ampInt,
      steps,
    };
  }, [x0, v0, dtFrac]);

  // Pendulum quantities
  const thetaRad = (thetaDeg * Math.PI) / 180;
  const ratioExact = pendulumPeriodRatio(thetaRad);
  const ratioApprox = pendulumPeriodApprox(thetaRad);

  const summary =
    mode === 'phase'
      ? L.describePhase(amplitude, vMax, totalEnergy)
      : mode === 'integrator'
        ? L.describeIntegrator(intData.verletMaxErrPct, intData.eulerEndErrPct, dtFrac)
        : L.describePendulum(thetaDeg, ratioExact, ratioApprox);

  useEffect(() => {
    setLive(summary);
    const t = props.tasks;
    if (t?.includes('ellipse') && mode === 'phase' && Math.abs(v0) >= 2) {
      markTask(`${props.id}:ellipse`);
    }
    if (t?.includes('euler-drift') && mode === 'integrator') {
      markTask(`${props.id}:euler-drift`);
    }
    if (t?.includes('large-angle') && mode === 'pendulum' && thetaDeg >= 90) {
      markTask(`${props.id}:large-angle`);
    }
  }, [mode, x0, v0, dtFrac, thetaDeg, summary]);

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    const stacked = narrow || vw.w < 500;

    if (mode === 'phase') {
      // --- Mode 1: Animated clockwise phase-space ellipse (x, v) ---
      const xLim = Math.max(2.5, Math.ceil(amplitude * 1.2 * 2) / 2);
      const vLim = xLim * OMEGA0;

      const padL = 56;
      const padR = 24;
      const padT = 26;
      const padB = 44;
      const availW = Math.max(120, vw.w - padL - padR);
      const availH = Math.max(120, vw.h - padT - padB);
      const boxW = stacked ? availW : Math.min(availW, availH * 1.45);
      const boxH = availH;
      const boxX = padL + (availW - boxW) / 2;
      const plotBox = { x: boxX, y: padT, w: boxW, h: boxH };

      const plot = makePlot(
        plotBox,
        {
          min: -xLim,
          max: xLim,
          ticks: [-xLim, -xLim / 2, 0, xLim / 2, xLim],
          label: L.xAxis,
        },
        {
          min: -vLim,
          max: vLim,
          ticks: [-vLim, -vLim / 2, 0, vLim / 2, vLim],
          label: L.vAxis,
        },
      );
      drawAxes(ctx, plot, p, { dir });

      // Title
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(L.phaseTitle, plotBox.x + plotBox.w / 2, 6);

      // Origin crosshairs
      const ox = plot.px(0);
      const oy = plot.py(0);
      ctx.strokeStyle = withAlpha(p.ink2, 0.45);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotBox.x, oy);
      ctx.lineTo(plotBox.x + plotBox.w, oy);
      ctx.moveTo(ox, plotBox.y);
      ctx.lineTo(ox, plotBox.y + plotBox.h);
      ctx.stroke();

      // Constant-energy reference contours
      ctx.save();
      ctx.beginPath();
      ctx.rect(plotBox.x, plotBox.y, plotBox.w, plotBox.h);
      ctx.clip();

      const contourAs = [0.5, 1, 1.5, 2, 2.5, 3];
      ctx.strokeStyle = withAlpha(p.ink3, 0.4);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      for (const aRef of contourAs) {
        if (aRef > xLim * 0.98) continue;
        const rx = Math.abs(plot.px(aRef) - ox);
        const ry = Math.abs(plot.py(aRef * OMEGA0) - oy);
        ctx.beginPath();
        ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Active trajectory ellipse + clockwise direction chevrons
      if (amplitude > 1e-4) {
        const rx = Math.abs(plot.px(amplitude) - ox);
        const ry = Math.abs(plot.py(vMax) - oy);
        ctx.strokeStyle = p.cold;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Clockwise direction chevrons at top (+x), right (-v -> +screenY), bottom (-x), left (+v -> -screenY)
        const chevSize = 6.5;
        chevron(ctx, ox, oy - ry, 1, 0, chevSize, p.cold);
        chevron(ctx, ox + rx, oy, 0, 1, chevSize, p.cold);
        chevron(ctx, ox, oy + ry, -1, 0, chevSize, p.cold);
        chevron(ctx, ox - rx, oy, 0, -1, chevSize, p.cold);

        // Initial state marker (x0, v0)
        const sx0 = plot.px(x0);
        const sy0 = plot.py(v0);
        ctx.fillStyle = p.paper;
        ctx.strokeStyle = p.velocity;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx0, sy0, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Moving state point (x(t), v(t))
        const theta = OMEGA0 * t + phase;
        const xCur = amplitude * Math.cos(theta);
        const vCur = -amplitude * OMEGA0 * Math.sin(theta);
        const sx = plot.px(xCur);
        const sy = plot.py(vCur);

        // Subtle radius spoke
        ctx.strokeStyle = withAlpha(p.hot, 0.35);
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        ctx.setLineDash([]);

        // Tangent direction arrow along clockwise motion
        const dxScreen = -(rx * Math.sin(theta));
        const dyScreen = ry * Math.cos(theta);
        const tLen = Math.hypot(dxScreen, dyScreen);
        if (tLen > 1) {
          const arrowLen = Math.min(24, Math.max(14, tLen * 0.28));
          arrow(ctx, sx, sy, sx + (dxScreen / tLen) * arrowLen, sy + (dyScreen / tLen) * arrowLen, {
            color: p.hot,
            width: 2,
            head: 7.5,
          });
        }

        ctx.fillStyle = p.hot;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = p.hot;
        ctx.beginPath();
        ctx.arc(ox, oy, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.restore();
      return;
    }

    if (mode === 'integrator') {
      // --- Mode 2: Velocity Verlet vs Naive Euler over 8 periods ---
      let leftOuter: { x: number; y: number; w: number; h: number };
      let rightOuter: { x: number; y: number; w: number; h: number };
      if (!stacked) {
        const splitX = vw.w * 0.47;
        leftOuter = { x: 0, y: 0, w: splitX, h: vw.h };
        rightOuter = { x: splitX, y: 0, w: vw.w - splitX, h: vw.h };
      } else {
        const midY = vw.h * 0.5;
        leftOuter = { x: 0, y: 0, w: vw.w, h: midY };
        rightOuter = { x: 0, y: midY, w: vw.w, h: vw.h - midY };
      }

      // Left panel: Phase space (x, v)
      const psBox = insetBox(leftOuter, { l: 52, r: 14, t: 24, b: 42 });
      const xLim = Math.max(2.5, Math.ceil(intData.ampInt * 2.5));
      const vLim = xLim * OMEGA0;
      const psPlot = makePlot(
        psBox,
        { min: -xLim, max: xLim, ticks: [-xLim, 0, xLim], label: L.xAxis },
        { min: -vLim, max: vLim, ticks: [-vLim, 0, vLim], label: L.vAxis },
      );
      drawAxes(ctx, psPlot, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(psBox.x, psBox.y, psBox.w, psBox.h);
      ctx.clip();

      // Origin crosshairs
      ctx.strokeStyle = withAlpha(p.ink2, 0.35);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(psBox.x, psPlot.py(0));
      ctx.lineTo(psBox.x + psBox.w, psPlot.py(0));
      ctx.moveTo(psPlot.px(0), psBox.y);
      ctx.lineTo(psPlot.px(0), psBox.y + psBox.h);
      ctx.stroke();

      // Naive Euler trajectory (red outward spiral)
      ctx.strokeStyle = withAlpha(p.hot, 0.82);
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= intData.steps; i++) {
        const sx = psPlot.px(intData.euler.positions[i]);
        const sy = psPlot.py(intData.euler.velocities[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Velocity Verlet trajectory (blue closed bounded orbit)
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      for (let i = 0; i <= intData.steps; i++) {
        const sx = psPlot.px(intData.verlet.positions[i]);
        const sy = psPlot.py(intData.verlet.velocities[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();

      // Legend above left panel
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textBaseline = 'middle';
      const legY = psBox.y - 11;
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(psBox.x + 2, legY);
      ctx.lineTo(psBox.x + 18, legY);
      ctx.stroke();
      ctx.fillStyle = p.cold;
      ctx.textAlign = 'left';
      ctx.direction = 'ltr';
      ctx.fillText(L.verletLeg, psBox.x + 22, legY);

      const secondX = psBox.x + 76;
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(secondX, legY);
      ctx.lineTo(secondX + 16, legY);
      ctx.stroke();
      ctx.fillStyle = p.hot;
      ctx.fillText(L.eulerLeg, secondX + 20, legY);
      ctx.restore();

      // Right panel: Log-scale E(t) / E0 vs periods (0..8)
      const eBox = insetBox(rightOuter, { l: 54, r: 16, t: 24, b: 42 });
      const yMaxLog = Math.max(10, 10 ** Math.ceil(Math.log10(Math.max(2, intData.eulerEndRatio * 1.4))));
      const ePlot = makePlot(
        eBox,
        {
          min: 0,
          max: INT_PERIODS,
          ticks: [0, 2, 4, 6, 8],
          format: (v) => String(v),
          label: L.cyclesAxis,
        },
        {
          min: 0.5,
          max: yMaxLog,
          scale: 'log',
          format: (v) => (Math.abs(v - 1) < 1e-6 ? '1' : `10${superscript(Math.round(Math.log10(v)))}`),
          label: L.eRatioAxis,
        },
      );
      drawAxes(ctx, ePlot, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(eBox.x, eBox.y - 2, eBox.w, eBox.h + 4);
      ctx.clip();

      // Exact conservation reference line E / E0 = 1
      ctx.strokeStyle = withAlpha(p.ink2, 0.5);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(eBox.x, ePlot.py(1));
      ctx.lineTo(eBox.x + eBox.w, ePlot.py(1));
      ctx.stroke();
      ctx.setLineDash([]);

      // Euler energy ratio curve (red)
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= intData.steps; i++) {
        const sx = ePlot.px(intData.euler.times[i] / PERIOD);
        const sy = ePlot.py(intData.eulerRatio[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Verlet energy ratio curve (blue, bounded near 1)
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i <= intData.steps; i++) {
        const sx = ePlot.px(intData.verlet.times[i] / PERIOD);
        const sy = ePlot.py(intData.verletRatio[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    // --- Mode 3: Exact pendulum period ratio vs release angle 0°..150° ---
    let schemBox: { x: number; y: number; w: number; h: number };
    let plotOuter: { x: number; y: number; w: number; h: number };
    if (!stacked) {
      const splitX = vw.w * 0.34;
      schemBox = { x: 10, y: 20, w: splitX - 16, h: vw.h - 28 };
      plotOuter = { x: splitX, y: 0, w: vw.w - splitX, h: vw.h };
    } else {
      const topH = vw.h * 0.4;
      schemBox = { x: 12, y: 20, w: vw.w - 24, h: topH - 24 };
      plotOuter = { x: 0, y: topH, w: vw.w, h: vw.h - topH };
    }

    // Left / top panel: Pendulum release schematic
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.pendulumTitle, schemBox.x + schemBox.w / 2, 6);

    const pivX = schemBox.x + schemBox.w / 2;
    const pivY = schemBox.y + (thetaDeg > 95 ? schemBox.h * 0.52 : schemBox.h * 0.32);
    const maxArm = Math.min(schemBox.w * 0.42, schemBox.h * (thetaDeg > 95 ? 0.42 : 0.56));
    const armLen = Math.max(28, maxArm);

    // Pivot bar
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pivX - 18, pivY);
    ctx.lineTo(pivX + 18, pivY);
    ctx.stroke();

    // Vertical equilibrium line
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pivX, pivY);
    ctx.lineTo(pivX, pivY + armLen + 8);
    ctx.stroke();
    ctx.setLineDash([]);

    // Circular swing path arc from -theta to +theta
    ctx.strokeStyle = withAlpha(p.cold, 0.28);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(pivX, pivY, armLen, Math.PI / 2 - thetaRad, Math.PI / 2 + thetaRad);
    ctx.stroke();

    // Angle arc + theta0 label
    const arcR = Math.min(26, armLen * 0.42);
    ctx.strokeStyle = p.hot;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(pivX, pivY, arcR, Math.PI / 2 - thetaRad, Math.PI / 2);
    ctx.stroke();

    const midAng = Math.PI / 2 - thetaRad / 2;
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.hot;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('θ₀', pivX + Math.cos(midAng) * (arcR + 12), pivY + Math.sin(midAng) * (arcR + 12));

    // Rod & bob at release angle thetaDeg to the right of vertical
    const bobX = pivX + armLen * Math.sin(thetaRad);
    const bobY = pivY + armLen * Math.cos(thetaRad);
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pivX, pivY);
    ctx.lineTo(bobX, bobY);
    ctx.stroke();

    // Pivot dot
    ctx.fillStyle = p.ink;
    ctx.beginPath();
    ctx.arc(pivX, pivY, 3, 0, Math.PI * 2);
    ctx.fill();

    // Bob
    ctx.fillStyle = p.cold;
    ctx.beginPath();
    ctx.arc(bobX, bobY, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Right / bottom panel: T(theta0) / T_small vs theta0 in [0°, 150°]
    const pBox = insetBox(plotOuter, { l: 54, r: 16, t: 24, b: 42 });
    const yMaxPend = 2.0;
    const pPlot = makePlot(
      pBox,
      {
        min: 0,
        max: 150,
        ticks: [0, 30, 60, 90, 120, 150],
        format: (v) => `${v}°`,
        label: L.angleAxis,
      },
      {
        min: 0.95,
        max: yMaxPend,
        ticks: [1, 1.2, 1.4, 1.6, 1.8, 2.0],
        format: (v) => v.toFixed(1),
        label: L.ratioAxis,
      },
    );
    drawAxes(ctx, pPlot, p, { dir });

    // Small-angle flat reference line 1.00
    drawCurve(ctx, pPlot, () => 1, {
      color: withAlpha(p.ink2, 0.7),
      width: 1.4,
      dash: [3, 4],
      samples: 4,
    });

    // Quadratic + quartic approximation
    drawCurve(ctx, pPlot, (deg) => pendulumPeriodApprox((deg * Math.PI) / 180), {
      color: p.velocity,
      width: 2,
      dash: [6, 4],
      samples: 180,
    });

    // Exact elliptic AGM curve
    drawCurve(ctx, pPlot, (deg) => pendulumPeriodRatio((deg * Math.PI) / 180), {
      color: p.cold,
      width: 2.5,
      samples: 200,
    });

    // Current thetaDeg markers (approx subtle + exact highlighted)
    ctx.save();
    ctx.fillStyle = p.velocity;
    ctx.beginPath();
    ctx.arc(pPlot.px(thetaDeg), pPlot.py(ratioApprox), 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawMarker(ctx, pPlot, thetaDeg, ratioExact, p.hot, { guides: true, radius: 5.5 });

    // Compact legend above pendulum plot
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.direction = 'ltr';
    const legY = pBox.y - 11;

    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pBox.x + 2, legY);
    ctx.lineTo(pBox.x + 16, legY);
    ctx.stroke();
    ctx.fillStyle = p.cold;
    ctx.fillText(L.exactLeg, pBox.x + 20, legY);

    const x2 = pBox.x + (props.lang === 'he' ? 104 : 100);
    ctx.strokeStyle = p.velocity;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.moveTo(x2, legY);
    ctx.lineTo(x2 + 16, legY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = p.velocity;
    ctx.fillText(L.approxLeg, x2 + 20, legY);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: mode === 'phase',
  });
  useEffect(invalidate, [mode, x0, v0, dtFrac, thetaDeg, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${summary}`}
      canvasRef={canvasRef}
      aspect={narrow ? (mode === 'phase' ? 0.98 : 0.78) : 1.9}
      live={live}
      tasks={tasks}
      onReset={() => {
        setMode(base.mode);
        setX0(base.x0);
        setV0(base.v0);
        setDtFrac(base.dtFrac);
        setThetaDeg(base.thetaDeg);
      }}
      readout={
        <div class="gas-readout">
          {mode === 'phase' && (
            <>
              <span>
                <span
                  class="swatch"
                  style={{ display: 'inline-block', width: '0.7em', height: '0.7em', borderRadius: '50%', background: 'var(--cold)', marginInlineEnd: '0.35em' }}
                  aria-hidden="true"
                />
                {L.ampReadout}:{' '}
                <bdi class="ltr">
                  <b class="q">{amplitude.toFixed(2)}</b> m
                </bdi>
              </span>
              <span>
                {L.vMaxReadout}:{' '}
                <bdi class="ltr">
                  <b class="q">{vMax.toFixed(2)}</b> m/s
                </bdi>
              </span>
              <span>
                <span
                  class="swatch"
                  style={{ display: 'inline-block', width: '0.7em', height: '0.7em', borderRadius: '50%', background: 'var(--hot)', marginInlineEnd: '0.35em' }}
                  aria-hidden="true"
                />
                {L.energyReadout}:{' '}
                <bdi class="ltr">
                  <b class="q">{totalEnergy.toFixed(2)}</b> J
                </bdi>
              </span>
            </>
          )}
          {mode === 'integrator' && (
            <>
              <span>
                <span
                  class="swatch"
                  style={{ display: 'inline-block', width: '0.7em', height: '0.7em', borderRadius: '50%', background: 'var(--cold)', marginInlineEnd: '0.35em' }}
                  aria-hidden="true"
                />
                {L.verletErr}:{' '}
                <bdi class="ltr">
                  <b class="q">{intData.verletMaxErrPct.toFixed(3)}</b>%
                </bdi>
              </span>
              <span>
                <span
                  class="swatch"
                  style={{ display: 'inline-block', width: '0.7em', height: '0.7em', borderRadius: '50%', background: 'var(--hot)', marginInlineEnd: '0.35em' }}
                  aria-hidden="true"
                />
                {L.eulerErr}:{' '}
                <bdi class="ltr">
                  <b class="q">{intData.eulerEndErrPct.toFixed(1)}</b>%
                </bdi>
              </span>
              <span>
                {L.dtReadout}:{' '}
                <bdi class="ltr">
                  <b class="q">{dtFrac.toFixed(3)}</b>
                </bdi>
              </span>
            </>
          )}
          {mode === 'pendulum' && (
            <>
              <span>
                <span
                  class="swatch"
                  style={{ display: 'inline-block', width: '0.7em', height: '0.7em', borderRadius: '50%', background: 'var(--hot)', marginInlineEnd: '0.35em' }}
                  aria-hidden="true"
                />
                {L.angleReadout}:{' '}
                <bdi class="ltr">
                  <b class="q">{Math.round(thetaDeg)}</b>°
                </bdi>
              </span>
              <span>
                <span
                  class="swatch"
                  style={{ display: 'inline-block', width: '0.7em', height: '0.7em', borderRadius: '50%', background: 'var(--cold)', marginInlineEnd: '0.35em' }}
                  aria-hidden="true"
                />
                {L.exactReadout}:{' '}
                <bdi class="ltr">
                  <b class="q">{ratioExact.toFixed(4)}</b>
                </bdi>
              </span>
              <span>
                <span
                  class="swatch"
                  style={{ display: 'inline-block', width: '0.7em', height: '0.7em', borderRadius: '50%', background: 'var(--velocity)', marginInlineEnd: '0.35em' }}
                  aria-hidden="true"
                />
                {L.approxReadout}:{' '}
                <bdi class="ltr">
                  <b class="q">{ratioApprox.toFixed(4)}</b>
                </bdi>
              </span>
            </>
          )}
        </div>
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.mode}>
            {(['phase', 'integrator', 'pendulum'] as ShoPhaseSpaceMode[]).map((m) => (
              <Toggle key={m} label={L.modeName[m]} on={mode === m} onChange={() => setMode(m)} />
            ))}
          </div>
          {mode === 'phase' && (
            <>
              <Slider
                label={L.x0}
                min={-2}
                max={2}
                step={0.5}
                value={x0}
                format={(v) => `${v.toFixed(1)} m`}
                onChange={(v) => setX0(cleanX0(v, base.x0))}
              />
              <Slider
                label={L.v0}
                min={-4}
                max={4}
                step={1}
                value={v0}
                format={(v) => `${Math.round(v)} m/s`}
                onChange={(v) => setV0(cleanV0(v, base.v0))}
              />
            </>
          )}
          {mode === 'integrator' && (
            <Slider
              label={L.dtFrac}
              min={0.01}
              max={0.1}
              step={0.01}
              value={dtFrac}
              format={(v) => `${v.toFixed(2)} T`}
              onChange={(v) => setDtFrac(cleanDtFrac(v, base.dtFrac))}
            />
          )}
          {mode === 'pendulum' && (
            <Slider
              label={L.thetaDeg}
              min={5}
              max={150}
              step={5}
              value={thetaDeg}
              format={(v) => `${Math.round(v)}°`}
              onChange={(v) => setThetaDeg(cleanThetaDeg(v, base.thetaDeg))}
            />
          )}
        </>
      }
    />
  );
}
