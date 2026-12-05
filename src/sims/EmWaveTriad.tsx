/**
 * 3-D right-handed electromagnetic plane-wave triad (E, B, k) and synchronized on-/off-axis
 * probe oscilloscope (lesson 14.1, figure fig-14-1a).
 *
 * Physics:
 * - Vacuum plane wave propagating along +z:
 *     E(r, t) = E0 cos(k z - omega t) xHat
 *     B(r, t) = (kHat x E) / c = (E0 / c) cos(k z - omega t) yHat
 *   satisfying E x B || +z = kHat and E_off(t) === E_on(t) across any transverse offset
 *   in the same phase plane z = z0.
 * - All field evaluations use `planeWaveFields`, `magneticAmplitude`, and `C_LIGHT` from ~/physics/em.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { C_LIGHT, magneticAmplitude, planeWaveFields, type Vec3 } from '~/physics/em';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type EmWaveTriadTaskId = 'sunlight-triad' | 'off-axis-probe' | 'single-axis-illusion';

export interface EmWaveTriadProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  e0?: number;
  probeOffset?: number;
  showVolume?: boolean;
  tasks?: EmWaveTriadTaskId[];
}

const DEFAULT_FIG_ID = 'fig-14-1a';

// Physical vacuum plane wave parameters (lambda = 1.0 m)
const LAMBDA = 1.0; // m
const K_MAG = (2 * Math.PI) / LAMBDA; // rad/m
const OMEGA = C_LIGHT * K_MAG; // rad/s
const PERIOD = LAMBDA / C_LIGHT; // s
const K_VEC: Vec3 = [0, 0, K_MAG];
const POL_X: Vec3 = [1, 0, 0];

const Z_MIN = 0.0;
const Z_MAX = 2.2; // m (2.2 wavelengths)
const Z_MID = 1.1; // m (probe phase plane z = z0)
const Z_PROBE = Z_MID;

const CYCLES_PER_SEC = 0.34; // visual animation speed [wave periods per wall second]
const DEFAULT_PHASE0 = 0.35 * Math.PI;

// Right-handed isometric camera angles: +x vertical UP, +z right & slightly down-right, +y out & down-left
const CAM_ALPHA = (20 * Math.PI) / 180;
const CAM_BETA = (24 * Math.PI) / 180;
const SIN_A = Math.sin(CAM_ALPHA);
const COS_A = Math.cos(CAM_ALPHA);
const SIN_B = Math.sin(CAM_BETA);
const COS_B = Math.cos(CAM_BETA);

// Probe transverse unit direction inside the xy phase plane (strictly perpendicular to +z)
const PROBE_UX = 0.72;
const PROBE_UY = Math.sqrt(1 - PROBE_UX * PROBE_UX); // ~0.694

const STEP_PRESETS: Record<string, { e0: number; probeOffset: number; showVolume: boolean }> = {
  'sunlight-triad': { e0: 870, probeOffset: 0.6, showVolume: true },
  'off-axis-probe': { e0: 300, probeOffset: 1.0, showVolume: true },
  'single-axis-illusion': { e0: 870, probeOffset: 0.6, showVolume: false },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanE0 = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / 10) * 10, 100, 2000) : d;

const cleanOffset = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 0, 1.0) : d;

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
      'sunlight-triad':
        'Inspect the 3-D sunlight plane wave (E₀ = 870 V/m, B₀ = 2.90 μT): E (blue), B (orange), and k̂ form a right-handed triad filling every gliding phase plane.',
      'off-axis-probe':
        'Slide the off-axis probe out to 1.0 m at E₀ = 300 V/m (B₀ = 1.00 μT): both oscilloscope traces stay locked on top of each other with E_off / E_on = 1.000.',
      'single-axis-illusion':
        'Toggle off the 3-D volume lattice to see the single-axis textbook illusion—notice the off-axis probe still measures the exact same field.',
    } satisfies Record<EmWaveTriadTaskId, string>,
    label:
      'Live figure: isometric 3-D electromagnetic plane wave showing perpendicular E and B fields filling space, two probes on the same phase plane, and their identical oscilloscope traces.',
    e0Slider: 'electric amplitude E₀ (V/m)',
    offsetSlider: 'off-axis probe r⊥ (m)',
    volumeToggle: '3-D volume planes',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    e0Readout: 'electric E₀',
    b0Readout: 'magnetic B₀ = E₀/c',
    ratioReadout: 'off-axis / on-axis',
    topTitleVolume: '3-D plane wave: E ⊥ B ⊥ k̂ fills every phase plane',
    topTitleLine: 'Single-axis drawing (textbook illusion) — fields still fill space',
    botTitle: 'Synchronized probe oscilloscope on phase plane z = z₀',
    xAxisTime: 'time t / T',
    yAxisE: 'E (V/m)',
    eOnLegend: 'E_on(t) (on-axis)',
    eOffLegend: 'E_off(t) (off-axis)',
    b0Badge: (bMicroT: string) => `B₀ = E₀ / c = ${bMicroT} μT`,
    planeLabel: 'z = z₀',
    triadNote: 'E × B ∥ k̂',
    describe: (e0: number, bMicroT: string, offset: number, vol: boolean) =>
      `Plane EM wave: E₀ = ${e0.toFixed(0)} V/m, B₀ = ${bMicroT} μT, off-axis probe at ${offset.toFixed(1)} m, E_off / E_on = 1.000, 3-D volume ${vol ? 'shown' : 'hidden'}.`,
  },
  he: {
    task: {
      'sunlight-triad': `בחנו את הגל האלקטרומגנטי המישורי (${iso('E₀ = 870 V/m')}, ${iso('B₀ = 2.90 μT')}): השדה החשמלי (כחול), השדה המגנטי (כתום) ווקטור הגל יוצרים שלשה ימנית הממלאת כל חזית גל.`,
      'off-axis-probe': `הזיזו את הגלאי אל ${iso('1.0 m')} מהציר ב־${iso('E₀ = 300 V/m')} (${iso('B₀ = 1.00 μT')}): שתי עקומות האוסצילוסקופ נותרות חופפות לחלוטין עם יחס ${iso('E_off / E_on = 1.000')}.`,
      'single-axis-illusion': `כבו את חזיתות הגל בתלת־ממד כדי לראות את אשליית הציר הבודד — הגלאי המוסט עדיין מודד בדיוק אותו שדה.`,
    } satisfies Record<EmWaveTriadTaskId, string>,
    label:
      'איור חי: גל אלקטרומגנטי מישורי בתלת־ממד המציג רוחביות של שדה חשמלי ושדה מגנטי הממלאים את המרחב, שני גלאים על אותה חזית גל ואוסצילוסקופ המראה התאמה מלאה ביניהם.',
    e0Slider: `משרעת שדה חשמלי ${iso('E₀ (V/m)')}`,
    offsetSlider: `הסטה מהציר ${iso('r⊥ (m)')}`,
    volumeToggle: 'חזיתות גל בתלת־ממד',
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    e0Readout: `שדה חשמלי ${iso('E₀')}`,
    b0Readout: `שדה מגנטי ${iso('B₀ = E₀/c')}`,
    ratioReadout: `יחס ${iso('E_off / E_on')}`,
    topTitleVolume: `גל מישורי בתלת־ממד: רוחביות ${iso('E ⊥ B ⊥ k̂')} בכל חזית גל`,
    topTitleLine: 'איור על ציר בודד (אשליית ספר הלימוד) — השדה עדיין ממלא את המרחב',
    botTitle: `אוסצילוסקופ גלאים מסונכרן על חזית הגל ${iso('z = z₀')}`,
    xAxisTime: `זמן ${iso('t / T')}`,
    yAxisE: iso('E (V/m)'),
    eOnLegend: `על הציר ${iso('E_on(t)')}`,
    eOffLegend: `מוסט מהציר ${iso('E_off(t)')}`,
    b0Badge: (bMicroT: string) => iso(`B₀ = E₀ / c = ${bMicroT} μT`),
    planeLabel: iso('z = z₀'),
    triadNote: iso('E × B ∥ k̂'),
    describe: (e0: number, bMicroT: string, offset: number, vol: boolean) =>
      `גל אלקטרומגנטי מישורי: שדה חשמלי ${iso(`E₀ = ${e0.toFixed(0)} V/m`)}, שדה מגנטי ${iso(`B₀ = ${bMicroT} μT`)}, הסטת גלאי ${iso(`${offset.toFixed(1)} m`)}, יחס ${iso('E_off / E_on = 1.000')}, נפח תלת־ממדי ${vol ? 'מוצג' : 'מוסתר'}.`,
  },
} satisfies Record<Lang, unknown>;

interface DrawItem {
  depth: number;
  render: () => void;
}

export default function EmWaveTriad(props: EmWaveTriadProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    e0: cleanE0(props.e0, 870),
    probeOffset: cleanOffset(props.probeOffset, 0.6),
    showVolume: props.showVolume ?? true,
  };

  const [e0, setE0] = useState<number>(base.e0);
  const [probeOffset, setProbeOffset] = useState<number>(base.probeOffset);
  const [showVolume, setShowVolume] = useState<boolean>(base.showVolume);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is EmWaveTriadTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextE0 = st.e0 !== undefined ? cleanE0(st.e0, base.e0) : preset?.e0;
        const nextOffset = st.probeOffset !== undefined ? cleanOffset(st.probeOffset, base.probeOffset) : preset?.probeOffset;
        const nextVol = typeof st.showVolume === 'boolean' ? st.showVolume : preset?.showVolume;
        if (nextE0 !== undefined) setE0(nextE0);
        if (nextOffset !== undefined) setProbeOffset(nextOffset);
        if (nextVol !== undefined) setShowVolume(nextVol);
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  const model = useMemo(() => {
    const b0Tesla = magneticAmplitude(e0, 1.0);
    const b0MicroT = b0Tesla * 1e6;
    // Verify exact transverse invariance directly through planeWaveFields at peak phase (k*z0 - omega*tPeak = 0)
    const tPeak = (K_MAG * Z_PROBE + DEFAULT_PHASE0) / OMEGA;
    const rOn: Vec3 = [0, 0, Z_PROBE];
    const rOff: Vec3 = [PROBE_UX * probeOffset, PROBE_UY * probeOffset, Z_PROBE];
    const fOnPeak = planeWaveFields(rOn, tPeak, e0, K_VEC, OMEGA, POL_X, DEFAULT_PHASE0);
    const fOffPeak = planeWaveFields(rOff, tPeak, e0, K_VEC, OMEGA, POL_X, DEFAULT_PHASE0);
    const ratio = fOnPeak.E[0] !== 0 ? fOffPeak.E[0] / fOnPeak.E[0] : 1.0;

    return {
      b0MicroT,
      b0Str: b0MicroT.toFixed(2),
      ratio,
      ratioStr: ratio.toFixed(3),
      rOn,
      rOff,
    };
  }, [e0, probeOffset]);

  useEffect(() => {
    setLive(L.describe(e0, model.b0Str, probeOffset, showVolume));
    const t = props.tasks;
    if (t?.includes('sunlight-triad') && Math.abs(e0 - 870) <= 20 && showVolume) {
      markTask(`${figId}:sunlight-triad`);
    }
    if (t?.includes('off-axis-probe') && probeOffset >= 0.9 && showVolume) {
      markTask(`${figId}:off-axis-probe`);
    }
    if (t?.includes('single-axis-illusion') && !showVolume) {
      markTask(`${figId}:single-axis-illusion`);
    }
  }, [e0, probeOffset, showVolume, model.b0Str, figId]);

  const handleReset = () => {
    setE0(base.e0);
    setProbeOffset(base.probeOffset);
    setShowVolume(base.showVolume);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsedWall = Math.max(0, t - tAnchorRef.current);
    const cycles = elapsedWall * CYCLES_PER_SEC;
    const simT = cycles * PERIOD;

    const splitY = vw.h * (narrow ? 0.56 : 0.58);
    const leftPad = narrow ? 50 : 58;
    const topRect = { x: 8, y: 26, w: vw.w - 16, h: splitY - 30 };
    const botBox = insetBox(
      { x: 0, y: splitY + 4, w: vw.w, h: vw.h - splitY - 4 },
      { l: leftPad, r: 16, t: 22, b: 38 },
    );

    // Panel titles (keep top title clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(showVolume ? L.topTitleVolume : L.topTitleLine, 14, 10, Math.max(80, vw.w - 104));
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 18, Math.max(80, botBox.w - 4));
    ctx.restore();

    // --- Top Panel: Isometric 3-D Volume Plane Wave ---
    const cx = topRect.x + topRect.w * 0.51;
    const cy = topRect.y + topRect.h * 0.52;
    const scale = Math.min((topRect.w - 22) / 2.95, (topRect.h - 14) / 2.25);

    const project = (x: number, y: number, z: number): [number, number] => {
      const dz = z - Z_MID;
      const sx = cx + scale * (-y * SIN_B + dz * COS_B);
      const sy = cy + scale * (-x * COS_A + y * SIN_A * COS_B + dz * SIN_A * SIN_B);
      return [sx, sy];
    };

    const depthOf = (x: number, y: number, z: number): number => {
      const dz = z - Z_MID;
      return x * SIN_A + y * COS_A * COS_B + dz * COS_A * SIN_B;
    };

    // Visual arrow amplitude scales smoothly with E0 while staying legible across [100, 2000] V/m
    const ampVis = 0.14 + 0.34 * Math.sqrt(e0 / 2000);
    const planeHalf = 0.72;
    const probeVisR = probeOffset * 0.68;
    const probeVisX = PROBE_UX * probeVisR;
    const probeVisY = PROBE_UY * probeVisR;

    const drawPhaseQuad = (
      zPos: number,
      half: number,
      fillColor: string,
      strokeColor: string,
      dash?: number[],
      lineWidth = 1.1,
    ) => {
      const c0 = project(-half, -half, zPos);
      const c1 = project(half, -half, zPos);
      const c2 = project(half, half, zPos);
      const c3 = project(-half, half, zPos);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(c0[0], c0[1]);
      ctx.lineTo(c1[0], c1[1]);
      ctx.lineTo(c2[0], c2[1]);
      ctx.lineTo(c3[0], c3[1]);
      ctx.closePath();
      if (fillColor) {
        ctx.fillStyle = fillColor;
        ctx.fill();
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      if (dash) ctx.setLineDash(dash);
      ctx.stroke();
      ctx.restore();
    };

    // Clip top 3-D panel cleanly
    ctx.save();
    ctx.beginPath();
    ctx.rect(topRect.x, topRect.y - 2, topRect.w, topRect.h + 4);
    ctx.clip();

    // Central propagation axis +z (drawn behind nearer vectors)
    const [zStartX, zStartY] = project(0, 0, Z_MIN - 0.08);
    const [zEndX, zEndY] = project(0, 0, Z_MAX + 0.18);
    arrow(ctx, zStartX, zStartY, zEndX, zEndY, {
      color: withAlpha(p.ink2, 0.72),
      width: 1.6,
      head: 7.5,
    });
    ctx.save();
    ctx.font = `700 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('+z (k̂)', zEndX + 4, zEndY + 1);
    ctx.restore();

    const items: DrawItem[] = [];

    // 1. Translucent gliding phase planes (only when showVolume is true)
    if (showVolume) {
      const phaseShift = (OMEGA * simT - DEFAULT_PHASE0) / K_MAG;
      // Crest planes: cos(k z - omega t + phase0) = +1 => z = phaseShift + m * LAMBDA
      const mStart = Math.floor((Z_MIN - phaseShift) / LAMBDA) - 1;
      const mEnd = Math.ceil((Z_MAX - phaseShift) / LAMBDA) + 1;
      for (let m = mStart; m <= mEnd; m++) {
        const zCrest = phaseShift + m * LAMBDA;
        if (zCrest >= Z_MIN && zCrest <= Z_MAX) {
          items.push({
            depth: depthOf(0, 0, zCrest) - 0.02,
            render: () =>
              drawPhaseQuad(
                zCrest,
                planeHalf,
                withAlpha(p.cold, 0.09),
                withAlpha(p.cold, 0.34),
                undefined,
                1.0,
              ),
          });
        }
        const zTrough = zCrest + 0.5 * LAMBDA;
        if (zTrough >= Z_MIN && zTrough <= Z_MAX) {
          items.push({
            depth: depthOf(0, 0, zTrough) - 0.02,
            render: () =>
              drawPhaseQuad(
                zTrough,
                planeHalf,
                withAlpha(p.heat, 0.045),
                withAlpha(p.heat, 0.22),
                [4, 4],
                0.9,
              ),
          });
        }
      }

      // Off-axis 3-D lattice of E (blue) & B (orange) vectors proving space-filling plane wave
      const offAxisRows: readonly [number, number][] = narrow
        ? [
            [0.5, 0],
            [-0.5, 0],
            [0, 0.52],
            [0, -0.52],
          ]
        : [
            [0.52, 0],
            [-0.52, 0],
            [0, 0.56],
            [0, -0.56],
          ];
      const nSlices = narrow ? 6 : 7;
      for (let iz = 0; iz < nSlices; iz++) {
        const z = 0.2 + (iz / (nSlices - 1)) * 1.8;
        const sample = planeWaveFields([0, 0, z], simT, e0, K_VEC, OMEGA, POL_X, DEFAULT_PHASE0);
        const u = sample.E[0] / e0;
        const lenOff = ampVis * 0.56 * u;
        if (Math.abs(lenOff) < 0.03) continue;
        for (const [ox, oy] of offAxisRows) {
          const [bx, by] = project(ox, oy, z);
          const [ex, ey] = project(ox + lenOff, oy, z);
          const [mx, my] = project(ox, oy + lenOff, z);
          const d = depthOf(ox, oy, z);
          items.push({
            depth: d,
            render: () => {
              arrow(ctx, bx, by, ex, ey, {
                color: p.cold,
                width: 1.35,
                head: 4.8,
                alpha: 0.56,
              });
              arrow(ctx, bx, by, mx, my, {
                color: p.heat,
                width: 1.35,
                head: 4.8,
                alpha: 0.56,
              });
            },
          });
        }
      }
    }

    // 2. Fixed probe phase plane frame at z = z0
    items.push({
      depth: depthOf(0, 0, Z_PROBE) + 0.01,
      render: () => {
        drawPhaseQuad(
          Z_PROBE,
          planeHalf + 0.04,
          withAlpha(p.work, showVolume ? 0.07 : 0.045),
          withAlpha(p.work, 0.65),
          [5, 3],
          1.35,
        );
        const [lx, ly] = project(planeHalf + 0.06, -planeHalf, Z_PROBE);
        ctx.save();
        ctx.font = `700 10px ${p.fontUi}`;
        ctx.fillStyle = p.work;
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(L.planeLabel, lx + 3, ly - 2);
        ctx.restore();
      },
    });

    // 3. Central-axis E & B vector combs (always shown)
    const nAxis = 22;
    for (let i = 0; i <= nAxis; i++) {
      const z = Z_MIN + 0.08 + (i / nAxis) * (Z_MAX - Z_MIN - 0.16);
      const { E, B } = planeWaveFields([0, 0, z], simT, e0, K_VEC, OMEGA, POL_X, DEFAULT_PHASE0);
      const uE = E[0] / e0;
      const uB = (B[1] * C_LIGHT) / e0;
      const [ox, oy] = project(0, 0, z);
      const [ex, ey] = project(uE * ampVis, 0, z);
      const [mx, my] = project(0, uB * ampVis, z);
      const d = depthOf(0, 0, z);
      items.push({
        depth: d + 0.03,
        render: () => {
          if (Math.abs(uE) > 0.06) {
            arrow(ctx, ox, oy, ex, ey, {
              color: p.cold,
              width: 1.9,
              head: 5.5,
              alpha: 0.92,
            });
          }
          if (Math.abs(uB) > 0.06) {
            arrow(ctx, ox, oy, mx, my, {
              color: p.heat,
              width: 1.9,
              head: 5.5,
              alpha: 0.92,
            });
          }
        },
      });
    }

    // Painter's algorithm sort: far -> near
    items.sort((a, b) => a.depth - b.depth);
    for (const it of items) it.render();

    // Smooth sinusoidal envelope curves for central-axis E (blue) and B (orange)
    const envN = 120;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i <= envN; i++) {
      const z = Z_MIN + 0.05 + (i / envN) * (Z_MAX - Z_MIN - 0.1);
      const u = planeWaveFields([0, 0, z], simT, e0, K_VEC, OMEGA, POL_X, DEFAULT_PHASE0).E[0] / e0;
      const [sx, sy] = project(u * ampVis, 0, z);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i <= envN; i++) {
      const z = Z_MIN + 0.05 + (i / envN) * (Z_MAX - Z_MIN - 0.1);
      const u = (planeWaveFields([0, 0, z], simT, e0, K_VEC, OMEGA, POL_X, DEFAULT_PHASE0).B[1] * C_LIGHT) / e0;
      const [sx, sy] = project(0, u * ampVis, z);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // 4. Two synchronized probe dots on phase plane z = z0 + dashed in-plane guide line + live probe E arrows
    const fOnNow = planeWaveFields(model.rOn, simT, e0, K_VEC, OMEGA, POL_X, DEFAULT_PHASE0);
    const fOffNow = planeWaveFields(model.rOff, simT, e0, K_VEC, OMEGA, POL_X, DEFAULT_PHASE0);
    const uOnNow = fOnNow.E[0] / e0;
    const uOffNow = fOffNow.E[0] / e0;

    const [pOnX, pOnY] = project(0, 0, Z_PROBE);
    const [pOffX, pOffY] = project(probeVisX, probeVisY, Z_PROBE);

    // Dashed guide line strictly inside z = z0 connecting the two probes
    if (probeOffset > 0.01) {
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink, 0.72);
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(pOnX, pOnY);
      ctx.lineTo(pOffX, pOffY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Subtle off-axis distance tag near midpoint of guide line
      const midX = 0.5 * (pOnX + pOffX);
      const midY = 0.5 * (pOnY + pOffY);
      ctx.font = `600 9.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`r⊥ = ${probeOffset.toFixed(1)} m`, midX + 5, midY - 2);
      ctx.restore();
    }

    // Live E-field arrow anchored at off-axis probe dot (identical length to on-axis E!)
    if (Math.abs(uOffNow) > 0.05) {
      const [tipOffX, tipOffY] = project(probeVisX + uOffNow * ampVis, probeVisY, Z_PROBE);
      arrow(ctx, pOffX, pOffY, tipOffX, tipOffY, {
        color: p.cold,
        width: 2.3,
        head: 6.5,
        glow: withAlpha(p.cold, 0.35),
      });
    }
    if (Math.abs(uOnNow) > 0.05) {
      const [tipOnX, tipOnY] = project(uOnNow * ampVis, 0, Z_PROBE);
      arrow(ctx, pOnX, pOnY, tipOnX, tipOnY, {
        color: p.cold,
        width: 2.3,
        head: 6.5,
      });
    }

    // On-axis green probe dot
    ctx.save();
    ctx.fillStyle = p.work;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pOnX, pOnY, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Off-axis orange-ringed probe dot
    ctx.fillStyle = p.paper;
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(pOffX, pOffY, 5.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = p.heat;
    ctx.beginPath();
    ctx.arc(pOffX, pOffY, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Compact right-handed triad glyph in lower-left of top 3-D panel
    const triX = topRect.x + (narrow ? 28 : 38);
    const triY = topRect.y + topRect.h - (narrow ? 24 : 26);
    const triL = narrow ? 20 : 25;
    arrow(ctx, triX, triY, triX, triY - triL * COS_A, { color: p.cold, width: 1.8, head: 5.5 });
    arrow(ctx, triX, triY, triX - triL * SIN_B, triY + triL * SIN_A * COS_B, {
      color: p.heat,
      width: 1.8,
      head: 5.5,
    });
    arrow(ctx, triX, triY, triX + triL * COS_B, triY + triL * SIN_A * SIN_B, {
      color: p.ink,
      width: 1.8,
      head: 5.5,
    });
    ctx.save();
    ctx.font = `700 10px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.cold;
    ctx.fillText('E (x̂)', triX, triY - triL * COS_A - 2);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.heat;
    ctx.fillText('B (ŷ)', triX - triL * SIN_B - 2, triY + triL * SIN_A * COS_B + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = p.ink;
    ctx.fillText('k̂', triX + triL * COS_B + 3, triY + triL * SIN_A * SIN_B);
    if (!narrow) {
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.triadNote, topRect.x + 6, topRect.y + 4);
    }
    ctx.restore();

    ctx.restore(); // end top clip

    // --- Bottom Panel: Synchronized Probe Oscilloscope over 2 wave periods ---
    const botPlot = makePlot(
      botBox,
      {
        min: 0,
        max: 2,
        ticks: [0, 0.5, 1, 1.5, 2],
        format: (v) => (Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)),
        label: L.xAxisTime,
      },
      {
        min: -2200,
        max: 2200,
        ticks: [-2000, -1000, 0, 1000, 2000],
        format: (v) => (v < 0 ? `−${Math.abs(v).toFixed(0)}` : v.toFixed(0)),
        label: L.yAxisE,
      },
    );
    drawAxes(ctx, botPlot, p, { dir });

    // Zero baseline
    const yZero = botPlot.py(0);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(botBox.x, yZero);
    ctx.lineTo(botBox.x + botBox.w, yZero);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Subtle +-E0 amplitude guide lines
    ctx.strokeStyle = withAlpha(p.cold, 0.22);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    for (const sgn of [1, -1]) {
      const yAmp = botPlot.py(sgn * e0);
      ctx.beginPath();
      ctx.moveTo(botBox.x, yAmp);
      ctx.lineTo(botBox.x + botBox.w, yAmp);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // E_on(t) — solid blue
    const scopeN = 200;
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= scopeN; i++) {
      const uT = (i / scopeN) * 2;
      const eVal = planeWaveFields(model.rOn, uT * PERIOD, e0, K_VEC, OMEGA, POL_X, DEFAULT_PHASE0).E[0];
      const sx = botPlot.px(uT);
      const sy = botPlot.py(eVal);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // E_off(t) — dashed orange lying identically on top of E_on(t)
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    for (let i = 0; i <= scopeN; i++) {
      const uT = (i / scopeN) * 2;
      const eVal = planeWaveFields(model.rOff, uT * PERIOD, e0, K_VEC, OMEGA, POL_X, DEFAULT_PHASE0).E[0];
      const sx = botPlot.px(uT);
      const sy = botPlot.py(eVal);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Synchronized live time cursor across [0, 2] periods
    const uCursor = ((cycles % 2) + 2) % 2;
    const curX = botPlot.px(uCursor);
    const curY = botPlot.py(fOnNow.E[0]);
    ctx.strokeStyle = withAlpha(p.ink, 0.45);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(curX, botBox.y);
    ctx.lineTo(curX, botBox.y + botBox.h);
    ctx.stroke();

    // Concentric green dot + orange ring riding together on the identical trace
    ctx.fillStyle = p.work;
    ctx.beginPath();
    ctx.arc(curX, curY, 4.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.arc(curX, curY, 6.8, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore(); // end bottom clip

    // Compact legend (top-left) and B0 = E0 / c label (top-right) inside bottom panel
    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.eOnLegend}`, botBox.x + 7, botBox.y + 4);
    ctx.fillStyle = p.heat;
    ctx.fillText(`--- ${L.eOffLegend}`, botBox.x + 7, botBox.y + 17);

    // Subtle B0 = E0 / c badge
    const badgeText = L.b0Badge(model.b0Str);
    ctx.direction = 'ltr';
    ctx.font = `600 10px ${p.fontUi}`;
    const bw = ctx.measureText(badgeText).width + 12;
    const bx = botBox.x + botBox.w - bw - 5;
    const by = botBox.y + 4;
    ctx.fillStyle = withAlpha(p.paper, 0.88);
    ctx.strokeStyle = withAlpha(p.heat, 0.55);
    ctx.lineWidth = 1;
    roundedRectPath(ctx, bx, by, bw, 18, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = p.heat;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, bx + bw / 2, by + 9.5);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [model, e0, probeOffset, showVolume, playing, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(e0, model.b0Str, probeOffset, showVolume)}`}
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
                background: 'var(--cold)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.e0Readout}:{' '}
            <bdi class="ltr">
              <b class="q">{e0.toFixed(0)}</b> V/m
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
            {L.b0Readout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.b0Str}</b> μT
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
            {L.ratioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.ratioStr}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            <Toggle
              label={L.volumeToggle}
              on={showVolume}
              onChange={setShowVolume}
              swatch="var(--cold)"
            />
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
            label={L.e0Slider}
            min={100}
            max={2000}
            step={10}
            value={e0}
            format={(v) => `${v.toFixed(0)} V/m`}
            onChange={(v) => setE0(cleanE0(v, base.e0))}
          />
          <Slider
            label={L.offsetSlider}
            min={0.0}
            max={1.0}
            step={0.1}
            value={probeOffset}
            format={(v) => `${v.toFixed(1)} m`}
            onChange={(v) => setProbeOffset(cleanOffset(v, base.probeOffset))}
          />
        </>
      }
    />
  );
}
