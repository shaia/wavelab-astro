/**
 * Simple harmonic oscillator: animated spring-mass, position & velocity waveforms,
 * and kinetic / potential / total energy over two periods (lesson 1.1, figure fig-1-1a).
 *
 * Top strip: coil spring anchored to a left wall driving a mass block with a velocity vector.
 * Bottom-left (middle when stacked): x(t) (solid blue) and v(t)/omega0 (dashed teal) over 2T
 * with a live time cursor synchronized to the block.
 * Bottom-right (bottom when stacked): live stacked K+U bar beside K(t), U(t), and flat E = K + U
 * over 2T, showing kinetic and potential energy peaking twice per cycle.
 * Steps may set { mass, stiffness, x0, v0 }.
 */

import { useEffect, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  amplitudePhase,
  energies,
  naturalFrequency,
  shoPosition,
  shoVelocity,
} from '~/physics/oscillators';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type ShoMotionTaskId = 'double-amp' | 'double-mass' | 'initial-vel';

export interface ShoMotionProps {
  id: string;
  lang: Lang;
  mass?: number;
  stiffness?: number;
  x0?: number;
  v0?: number;
  tasks?: ShoMotionTaskId[];
}

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanMass = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 0.5, 4) : d;
const cleanStiffness = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / 4) * 4, 4, 36) : d;
const cleanX0 = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, -2, 2) : d;
const cleanV0 = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), -4, 4) : d;

const TEXT = {
  en: {
    task: {
      'double-amp': 'Double the release amplitude (set |x₀| ≥ 2 m with v₀ = 0) and confirm that the period T stays unchanged.',
      'double-mass': 'Raise the mass to m ≥ 2 kg and watch ω₀ drop while the period T lengthens.',
      'initial-vel': 'Launch the mass with a non-zero initial velocity (|v₀| ≥ 2 m/s) to shift the phase and raise the total energy.',
    } satisfies Record<ShoMotionTaskId, string>,
    label: 'Live figure: animated spring-mass oscillator above two-period plots of position x(t), scaled velocity v(t)/ω₀, and kinetic, potential, and total energy.',
    mass: 'mass m',
    stiffness: 'spring constant k',
    x0: 'initial position x₀',
    v0: 'initial velocity v₀',
    omega0: 'natural frequency ω₀',
    period: 'period T',
    energy: 'total energy E',
    timeAxis: 'time t (s)',
    dispAxis: 'x, v/ω₀ (m)',
    energyAxis: 'energy (J)',
    springTitle: 'spring-mass oscillator',
    describe: (m: number, k: number, w0: number, T: number, E: number) =>
      `m = ${m.toFixed(1)} kg, k = ${Math.round(k)} N/m: natural frequency ${w0.toFixed(2)} rad/s, period ${T.toFixed(2)} s, total energy ${E.toFixed(2)} J.`,
  },
  he: {
    task: {
      'double-amp': `הכפילו את משרעת השחרור (כוונו ${iso('|x₀| ≥ 2 m')} עם ${iso('v₀ = 0')}) וודאו שזמן המחזור ${iso('T')} אינו משתנה.`,
      'double-mass': `הגדילו את המסה ל-${iso('m ≥ 2 kg')} וראו כיצד התדירות העצמית ${iso('ω₀')} יורדת וזמן המחזור ${iso('T')} מתארך.`,
      'initial-vel': `תנו למסה מהירות התחלתית שונה מאפס (${iso('|v₀| ≥ 2 m/s')}) כדי להזיז את המופע ולהגדיל את האנרגיה הכוללת.`,
    } satisfies Record<ShoMotionTaskId, string>,
    label: 'איור חי: מתנד קפיץ-מסה מונפש מעל גרפים לאורך שני מחזורים של המיקום, המהירות המנורמלת והאנרגיה הקינטית, הפוטנציאלית והכוללת.',
    mass: `מסה ${iso('m')}`,
    stiffness: `קבוע הקפיץ ${iso('k')}`,
    x0: `מיקום התחלתי ${iso('x₀')}`,
    v0: `מהירות התחלתית ${iso('v₀')}`,
    omega0: `תדירות עצמית ${iso('ω₀')}`,
    period: `זמן מחזור ${iso('T')}`,
    energy: `אנרגיה כוללת ${iso('E')}`,
    timeAxis: `זמן ${iso('t (s)')}`,
    dispAxis: iso('x, v/ω₀ (m)'),
    energyAxis: `אנרגיה ${iso('(J)')}`,
    springTitle: 'מתנד קפיץ-מסה',
    describe: (m: number, k: number, w0: number, T: number, E: number) =>
      `${iso(`m = ${m.toFixed(1)} kg`)}, ${iso(`k = ${Math.round(k)} N/m`)}: תדירות עצמית ${iso(`${w0.toFixed(2)} rad/s`)}, זמן מחזור ${iso(`${T.toFixed(2)} s`)}, אנרגיה כוללת ${iso(`${E.toFixed(2)} J`)}.`,
  },
} satisfies Record<Lang, unknown>;

function drawCoilSpring(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  coils: number,
  amp: number,
  color: string,
) {
  const span = x2 - x1;
  if (span < 6) return;
  const lead = Math.min(12, span * 0.14);
  const bodyStart = x1 + lead;
  const bodyEnd = x2 - lead;
  const bodyLen = Math.max(2, bodyEnd - bodyStart);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(bodyStart, y);
  const segs = coils * 2;
  for (let i = 1; i <= segs; i++) {
    const u = i / segs;
    const sx = bodyStart + (u - 0.5 / segs) * bodyLen;
    const sy = y + (i % 2 === 1 ? -amp : amp);
    ctx.lineTo(sx, sy);
  }
  ctx.lineTo(bodyEnd, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

export default function ShoMotion(props: ShoMotionProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    mass: cleanMass(props.mass, 1),
    stiffness: cleanStiffness(props.stiffness, 16),
    x0: cleanX0(props.x0, 1),
    v0: cleanV0(props.v0, 0),
  };

  const [mass, setMass] = useState(base.mass);
  const [stiffness, setStiffness] = useState(base.stiffness);
  const [x0, setX0] = useState(base.x0);
  const [v0, setV0] = useState(base.v0);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.mass === 'number') setMass(cleanMass(st.mass, base.mass));
        if (typeof st.stiffness === 'number') setStiffness(cleanStiffness(st.stiffness, base.stiffness));
        if (typeof st.x0 === 'number') setX0(cleanX0(st.x0, base.x0));
        if (typeof st.v0 === 'number') setV0(cleanV0(st.v0, base.v0));
      }),
    [props.id],
  );

  const omega0 = naturalFrequency(mass, stiffness);
  const period = (2 * Math.PI) / omega0;
  const { amplitude } = amplitudePhase(x0, v0, omega0);
  const totalEnergy = energies(x0, v0, mass, stiffness).total;

  useEffect(() => {
    setLive(L.describe(mass, stiffness, omega0, period, totalEnergy));
    const t = props.tasks;
    if (t?.includes('double-amp') && Math.abs(x0) >= 2 && v0 === 0) {
      markTask(`${props.id}:double-amp`);
    }
    if (t?.includes('double-mass') && mass >= 2) {
      markTask(`${props.id}:double-mass`);
    }
    if (t?.includes('initial-vel') && Math.abs(v0) >= 2) {
      markTask(`${props.id}:initial-vel`);
    }
  }, [mass, stiffness, x0, v0, omega0, period, totalEnergy]);

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    const windowT = 2 * period;
    const tNow = t % windowT;
    const xNow = shoPosition(tNow, mass, stiffness, x0, v0);
    const vNow = shoVelocity(tNow, mass, stiffness, x0, v0);
    const eNow = energies(xNow, vNow, mass, stiffness);

    const stacked = narrow || vw.w < 520;

    // --- Layout geometry ---
    const topH = stacked ? Math.max(82, vw.h * 0.22) : Math.max(82, vw.h * 0.29);
    const springBox = { x: 14, y: 6, w: vw.w - 102, h: topH - 10 };

    let dispOuter: { x: number; y: number; w: number; h: number };
    let energyOuter: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const botY = topH + 2;
      const botH = vw.h - botY;
      const splitX = vw.w * 0.51;
      dispOuter = { x: 0, y: botY, w: splitX, h: botH };
      energyOuter = { x: splitX, y: botY, w: vw.w - splitX, h: botH };
    } else {
      const remH = vw.h - topH - 4;
      const midH = remH * 0.5;
      dispOuter = { x: 0, y: topH + 4, w: vw.w, h: midH };
      energyOuter = { x: 0, y: topH + 4 + midH, w: vw.w, h: remH - midH };
    }

    // --- Panel 1: Spring-mass animation ---
    ctx.save();
    const wallX = springBox.x + 12;
    const trackY = springBox.y + springBox.h * 0.56;
    const blockW = 26 + 5 * Math.sqrt(mass);
    const blockH = 22 + 4 * Math.sqrt(mass);
    const floorY = trackY + blockH / 2;

    const xSpan = Math.max(2.4, amplitude * 1.15);
    const leftSpringMin = 36;
    const eqMin = wallX + leftSpringMin + blockW / 2;
    const rightLimit = springBox.x + springBox.w - blockW / 2 - 12;
    const eqX = (eqMin + rightLimit) / 2;
    const maxTravelPx = Math.max(24, (rightLimit - eqMin) * 0.48);
    const pxPerM = maxTravelPx / xSpan;
    const blockX = eqX + xNow * pxPerM;

    // Panel title
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.springTitle, eqX, springBox.y + 1);

    // Track / floor line
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(wallX, floorY);
    ctx.lineTo(springBox.x + springBox.w, floorY);
    ctx.stroke();

    // Equilibrium dashed vertical line
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(eqX, springBox.y + 18);
    ctx.lineTo(eqX, floorY + 5);
    ctx.stroke();
    ctx.setLineDash([]);

    // Equilibrium label x = 0
    ctx.font = `10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('x = 0', eqX, floorY + 5);

    // Subtle amplitude markers -A and +A when A > 0.1
    if (amplitude > 0.1) {
      const xMinus = eqX - amplitude * pxPerM;
      const xPlus = eqX + amplitude * pxPerM;
      ctx.strokeStyle = withAlpha(p.cold, 0.45);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(xMinus, floorY - 3);
      ctx.lineTo(xMinus, floorY + 4);
      ctx.moveTo(xPlus, floorY - 3);
      ctx.lineTo(xPlus, floorY + 4);
      ctx.stroke();
      ctx.fillStyle = p.ink3;
      ctx.fillText('−A', xMinus, floorY + 5);
      ctx.fillText('+A', xPlus, floorY + 5);
    }

    // Left wall with diagonal hatching
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(wallX, springBox.y + 16);
    ctx.lineTo(wallX, floorY + 4);
    ctx.stroke();

    ctx.lineWidth = 1;
    ctx.strokeStyle = withAlpha(p.ink2, 0.65);
    for (let hy = springBox.y + 20; hy <= floorY + 2; hy += 7) {
      ctx.beginPath();
      ctx.moveTo(wallX, hy);
      ctx.lineTo(wallX - 7, hy + 6);
      ctx.stroke();
    }

    // Coil spring
    drawCoilSpring(ctx, wallX, blockX - blockW / 2, trackY, 10, 7.5, p.ink2);

    // Mass block
    const bx = blockX - blockW / 2;
    const by = trackY - blockH / 2;
    ctx.fillStyle = withAlpha(p.cold, 0.18);
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, blockW, blockH, 4);
    ctx.fill();
    ctx.stroke();

    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('m', blockX, trackY);

    // Velocity arrow above the mass block
    const vScaled = vNow / omega0;
    const vArrowPx = vScaled * pxPerM * 0.72;
    if (Math.abs(vArrowPx) > 4) {
      const ay = by - 9;
      arrow(ctx, blockX, ay, blockX + vArrowPx, ay, { color: p.velocity, width: 2.2, head: 8 });
      if (Math.abs(vArrowPx) > 18) {
        ctx.font = `600 10px ${p.fontUi}`;
        ctx.fillStyle = p.velocity;
        ctx.textAlign = vArrowPx > 0 ? 'left' : 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText('v', blockX + vArrowPx + (vArrowPx > 0 ? 4 : -4), ay);
      }
    }
    ctx.restore();

    // --- Panel 2: x(t) and v(t)/omega0 over 2 periods ---
    const dispBox = insetBox(dispOuter, { l: 50, r: 14, t: 22, b: 40 });
    const yLim = Math.max(2, Math.ceil(amplitude * 1.15 * 2) / 2);
    const tTicks = [0, 0.5 * period, period, 1.5 * period, 2 * period];
    const dispPlot = makePlot(
      dispBox,
      {
        min: 0,
        max: windowT,
        ticks: tTicks,
        format: (v) => (v === 0 ? '0' : v.toFixed(1)),
        label: L.timeAxis,
      },
      {
        min: -yLim,
        max: yLim,
        ticks: [-yLim, -yLim / 2, 0, yLim / 2, yLim],
        label: L.dispAxis,
      },
    );
    drawAxes(ctx, dispPlot, p, { dir });

    // Zero reference line
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(dispBox.x, dispPlot.py(0));
    ctx.lineTo(dispBox.x + dispBox.w, dispPlot.py(0));
    ctx.stroke();
    ctx.restore();

    drawCurve(ctx, dispPlot, (tau) => shoVelocity(tau, mass, stiffness, x0, v0) / omega0, {
      color: p.velocity,
      width: 1.8,
      dash: [5, 4],
      samples: 200,
    });
    drawCurve(ctx, dispPlot, (tau) => shoPosition(tau, mass, stiffness, x0, v0), {
      color: p.cold,
      width: 2.3,
      samples: 200,
    });

    // Moving cursor & dots on x(t) and v(t)/omega0
    const curX = dispPlot.px(tNow);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, dispBox.y);
    ctx.lineTo(curX, dispBox.y + dispBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = p.velocity;
    ctx.beginPath();
    ctx.arc(curX, dispPlot.py(vNow / omega0), 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = p.cold;
    ctx.beginPath();
    ctx.arc(curX, dispPlot.py(xNow), 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Compact legend above dispBox
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textBaseline = 'middle';
    const legY = dispBox.y - 11;
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(dispBox.x + 2, legY);
    ctx.lineTo(dispBox.x + 18, legY);
    ctx.stroke();
    ctx.fillStyle = p.cold;
    ctx.textAlign = 'left';
    ctx.fillText('x(t)', dispBox.x + 22, legY);

    ctx.strokeStyle = p.velocity;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(dispBox.x + 56, legY);
    ctx.lineTo(dispBox.x + 72, legY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = p.velocity;
    ctx.fillText('v(t)/ω₀', dispBox.x + 76, legY);
    ctx.restore();

    // --- Panel 3: Energy bar + K(t), U(t), E trace over 2 periods ---
    const barW = 20;
    const barGap = 14;
    const ePlotBox = insetBox(energyOuter, { l: 50, r: barW + barGap + 12, t: 22, b: 40 });
    const eMax = Math.max(1, totalEnergy * 1.18);
    const ePlot = makePlot(
      ePlotBox,
      {
        min: 0,
        max: windowT,
        ticks: tTicks,
        format: (v) => (v === 0 ? '0' : v.toFixed(1)),
        label: L.timeAxis,
      },
      {
        min: 0,
        max: eMax,
        label: L.energyAxis,
      },
    );
    drawAxes(ctx, ePlot, p, { dir });

    drawCurve(ctx, ePlot, (tau) => {
      const xv = shoPosition(tau, mass, stiffness, x0, v0);
      return 0.5 * stiffness * xv * xv;
    }, {
      color: p.cold,
      width: 2,
      samples: 220,
    });
    drawCurve(ctx, ePlot, (tau) => {
      const vv = shoVelocity(tau, mass, stiffness, x0, v0);
      return 0.5 * mass * vv * vv;
    }, {
      color: p.velocity,
      width: 2,
      samples: 220,
    });
    drawCurve(ctx, ePlot, () => totalEnergy, {
      color: p.hot,
      width: 2.2,
      dash: [6, 4],
      samples: 4,
    });

    // Moving cursor & dots on K(t) and U(t)
    const eCurX = ePlot.px(tNow);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(eCurX, ePlotBox.y);
    ctx.lineTo(eCurX, ePlotBox.y + ePlotBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = p.cold;
    ctx.beginPath();
    ctx.arc(eCurX, ePlot.py(eNow.potential), 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = p.velocity;
    ctx.beginPath();
    ctx.arc(eCurX, ePlot.py(eNow.kinetic), 4, 0, Math.PI * 2);
    ctx.fill();

    // Live stacked energy bar (U bottom, K top, E red cap)
    const barX = ePlotBox.x + ePlotBox.w + barGap;
    const barBottom = ePlot.py(0);
    const barTop = ePlot.py(eMax);
    const uTop = ePlot.py(eNow.potential);
    const totTop = ePlot.py(eNow.total);

    ctx.fillStyle = withAlpha(p.rule, 0.45);
    ctx.fillRect(barX, barTop, barW, barBottom - barTop);

    // U segment (bottom)
    ctx.fillStyle = withAlpha(p.cold, 0.78);
    ctx.fillRect(barX, uTop, barW, barBottom - uTop);

    // K segment (stacked on U)
    ctx.fillStyle = withAlpha(p.velocity, 0.78);
    ctx.fillRect(barX, totTop, barW, uTop - totTop);

    // Bar outline & total E red cap
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barTop, barW, barBottom - barTop);

    ctx.strokeStyle = p.hot;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(barX - 3, totTop);
    ctx.lineTo(barX + barW + 3, totTop);
    ctx.stroke();

    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('K+U', barX + barW / 2, barBottom + 5);

    // Compact legend above energy plot
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const eLegY = ePlotBox.y - 11;

    ctx.strokeStyle = p.velocity;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(ePlotBox.x + 2, eLegY);
    ctx.lineTo(ePlotBox.x + 16, eLegY);
    ctx.stroke();
    ctx.fillStyle = p.velocity;
    ctx.fillText('K', ePlotBox.x + 20, eLegY);

    ctx.strokeStyle = p.cold;
    ctx.beginPath();
    ctx.moveTo(ePlotBox.x + 40, eLegY);
    ctx.lineTo(ePlotBox.x + 54, eLegY);
    ctx.stroke();
    ctx.fillStyle = p.cold;
    ctx.fillText('U', ePlotBox.x + 58, eLegY);

    ctx.strokeStyle = p.hot;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.moveTo(ePlotBox.x + 78, eLegY);
    ctx.lineTo(ePlotBox.x + 92, eLegY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = p.hot;
    ctx.fillText('E = K+U', ePlotBox.x + 96, eLegY);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: true });
  useEffect(invalidate, [mass, stiffness, x0, v0, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(mass, stiffness, omega0, period, totalEnergy)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.72 : 1.75}
      live={live}
      tasks={tasks}
      onReset={() => {
        setMass(base.mass);
        setStiffness(base.stiffness);
        setX0(base.x0);
        setV0(base.v0);
      }}
      readout={
        <div class="gas-readout">
          <span>
            <span
              class="swatch"
              style={{ display: 'inline-block', width: '0.7em', height: '0.7em', borderRadius: '50%', background: 'var(--cold)', marginInlineEnd: '0.35em' }}
              aria-hidden="true"
            />
            {L.omega0}:{' '}
            <bdi class="ltr">
              <b class="q">{omega0.toFixed(2)}</b> rad/s
            </bdi>
          </span>
          <span>
            {L.period}:{' '}
            <bdi class="ltr">
              <b class="q">{period.toFixed(2)}</b> s
            </bdi>
          </span>
          <span>
            <span
              class="swatch"
              style={{ display: 'inline-block', width: '0.7em', height: '0.7em', borderRadius: '50%', background: 'var(--hot)', marginInlineEnd: '0.35em' }}
              aria-hidden="true"
            />
            {L.energy}:{' '}
            <bdi class="ltr">
              <b class="q">{totalEnergy.toFixed(2)}</b> J
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <Slider
            label={L.mass}
            min={0.5}
            max={4}
            step={0.5}
            value={mass}
            format={(v) => `${v.toFixed(1)} kg`}
            onChange={(v) => setMass(cleanMass(v, base.mass))}
          />
          <Slider
            label={L.stiffness}
            min={4}
            max={36}
            step={4}
            value={stiffness}
            format={(v) => `${Math.round(v)} N/m`}
            onChange={(v) => setStiffness(cleanStiffness(v, base.stiffness))}
          />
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
      }
    />
  );
}
