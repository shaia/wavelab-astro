/**
 * Standing wave on a finite string as the sum of two counter-propagating travelling waves,
 * across fixed-fixed, fixed-free, and free-free boundary conditions, above its live
 * kinetic/potential total-energy cycle (lesson 11.1, figure fig-11-1a).
 *
 * String parameters: L = 1.0 m, T = 4.0 N, mu = 0.01 kg/m => v = sqrt(T / mu) = 20.0 m/s.
 *
 * Top panel:
 *   - Physical endpoint markers (rigid hatched wall for fixed, sliding hollow ring on rod for free).
 *   - Dashed standing envelope +-|phi_n(x)|, optional counter-propagating half-amplitude partner waves
 *     (blue dashed right-mover + orange dashed left-mover), solid ink standing wave, interior node
 *     circles, and subtle antinode arrows.
 * Bottom panel:
 *   - Full-cycle instantaneous total energy split: E_K(t) = 100% sin^2(omega_n t) (blue) vs.
 *     E_P(t) = 100% cos^2(omega_n t) (orange) vs. constant E_tot = 100% (green dashed line), with
 *     a live time cursor and stacked instantaneous bar proving E_P = 0, E_K = 100% at the flat instant.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { modeShape, modeWavenumbers, waveSpeed, type CavityBoundary } from '~/physics/waves';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type StandingWaveSumTaskId = 'two-wave-sum' | 'fixed-free-ladder' | 'flat-instant-energy';

export interface StandingWaveSumProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  boundary?: CavityBoundary;
  n?: number;
  showPartners?: boolean;
  tasks?: StandingWaveSumTaskId[];
}

const DEFAULT_FIG_ID = 'fig-11-1a';
const L_STR = 1.0; // m
const TENSION = 4.0; // N
const MU = 0.01; // kg/m
const V_WAVE = waveSpeed(TENSION, MU); // 20.0 m/s

const TIME_SCALE = 0.024; // wall s -> physical s (n=1 at 10 Hz -> ~0.24 Hz visual, n=8 -> ~1.92 Hz)
const DEFAULT_PHASE0 = 0.22 * Math.PI;

const GRID_N = 280;
const X_GRID = new Float64Array(GRID_N + 1);
for (let i = 0; i <= GRID_N; i++) X_GRID[i] = (i / GRID_N) * L_STR;

const CYCLE_N = 160;
const BOUNDARIES: readonly CavityBoundary[] = ['fixed-fixed', 'fixed-free', 'free-free'];

const STEP_PRESETS: Record<
  string,
  { boundary: CavityBoundary; n: number; showPartners: boolean; phase0: number }
> = {
  'two-wave-sum': { boundary: 'fixed-fixed', n: 2, showPartners: true, phase0: 0.22 * Math.PI },
  'fixed-free-ladder': { boundary: 'fixed-free', n: 2, showPartners: false, phase0: 0.18 * Math.PI },
  'flat-instant-energy': { boundary: 'fixed-fixed', n: 1, showPartners: false, phase0: 0.46 * Math.PI },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanBoundary = (v: unknown, d: CavityBoundary): CavityBoundary =>
  v === 'fixed-fixed' || v === 'fixed-free' || v === 'free-free' ? v : d;

const cleanN = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 1, 8) : d;

const TEXT = {
  en: {
    task: {
      'two-wave-sum':
        'Show the counter-propagating partner waves at Fixed–fixed, n = 2: the blue right-mover and orange left-mover sum pointwise to the solid standing wave.',
      'fixed-free-ladder':
        'Switch to Fixed–free at n = 2: the free ring becomes an antinode, shifting the wavenumber to k₂/π = 1.50 m⁻¹ and frequency to 15.0 Hz.',
      'flat-instant-energy':
        'Watch the n = 1 fundamental pass through the flat instant (y = 0 everywhere): potential energy drops to 0% while kinetic energy reaches 100%, keeping total energy constant.',
    } satisfies Record<StandingWaveSumTaskId, string>,
    label:
      'Live figure: standing wave on a string as the sum of two counter-propagating travelling waves across fixed-fixed, fixed-free, and free-free boundaries, above its kinetic and potential energy cycle.',
    boundaryName: {
      'fixed-fixed': 'Fixed–fixed',
      'fixed-free': 'Fixed–free',
      'free-free': 'Free–free',
    } satisfies Record<CavityBoundary, string>,
    modeSlider: 'mode number n',
    partnersToggle: 'Partner waves',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    kReadout: 'wavenumber kₙ / π',
    fReadout: 'frequency fₙ',
    nodesReadout: 'interior nodes',
    xAxisPos: 'position x (m)',
    yAxisDisp: 'y / A',
    xAxisCycle: 'cycle phase t / Tₙ',
    yAxisEnergy: 'energy (%)',
    topTitle: (bLabel: string, n: number, fHz: number) =>
      `${bLabel} standing mode n = ${n} (fₙ = ${fHz.toFixed(1)} Hz, v = ${V_WAVE.toFixed(0)} m/s)`,
    botTitle: 'instantaneous total energy split: E_K(t) + E_P(t) = E_tot = 100%',
    rightWaveLegend: 'right-mover (+v)',
    leftWaveLegend: 'left-mover (−v)',
    sumWaveLegend: 'standing sum',
    ekLegend: 'E_K',
    epLegend: 'E_P',
    etotLegend: 'E_tot = 100%',
    flatTag: 'flat (y = 0)',
    nodeLegend: 'node',
    describe: (bLabel: string, n: number, kOverPi: number, fHz: number, nNodes: number) =>
      `${bLabel}, mode n = ${n}: wavenumber k_n / π = ${kOverPi.toFixed(2)} m⁻¹, frequency f_n = ${fHz.toFixed(1)} Hz, interior nodes = ${nNodes}.`,
  },
  he: {
    task: {
      'two-wave-sum': `הציגו את שני הגלים המתקדמים בכיוונים מנוגדים במצב קבוע–קבוע, ${iso('n = 2')}: הגל הכחול ימינה והגל הכתום שמאלה מתחברים בכל נקודה לגל העומד הרציף.`,
      'fixed-free-ladder': `עברו אל קבוע–חופשי במצב ${iso('n = 2')}: הטבעת החופשית הופכת לבטן, ומספר הגל מוסט אל ${iso('k₂/π = 1.50 m⁻¹')} והתדירות אל ${iso('15.0 Hz')}.`,
      'flat-instant-energy': `עקבו אחר האופן היסודי (${iso('n = 1')}) ברגע הישר (${iso('y = 0')} לאורך כל המיתר): האנרגיה הפוטנציאלית מתאפסת והאנרגיה הקינטית מגיעה ל־${iso('100%')}, בעוד האנרגיה הכוללת קבועה.`,
    } satisfies Record<StandingWaveSumTaskId, string>,
    label:
      'איור חי: גל עומד במיתר כסכום של שני גלים מתקדמים בכיוונים מנוגדים תחת תנאי שפה קבוע–קבוע, קבוע–חופשי וחופשי–חופשי, מעל מחזור האנרגיה הקינטית והפוטנציאלית.',
    boundaryName: {
      'fixed-fixed': 'קבוע–קבוע',
      'fixed-free': 'קבוע–חופשי',
      'free-free': 'חופשי–חופשי',
    } satisfies Record<CavityBoundary, string>,
    modeSlider: `מספר האופן ${iso('n')}`,
    partnersToggle: 'זוג גלים מתקדמים',
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    kReadout: `מספר גל ${iso('kₙ / π')}`,
    fReadout: `תדירות ${iso('fₙ')}`,
    nodesReadout: 'נקודות צומת פנימיות',
    xAxisPos: `מיקום ${iso('x (m)')}`,
    yAxisDisp: iso('y / A'),
    xAxisCycle: `מחזור ${iso('t / Tₙ')}`,
    yAxisEnergy: 'אנרגיה (%)',
    topTitle: (bLabel: string, n: number, fHz: number) =>
      `גל עומד (${bLabel}): אופן ${iso(`n = ${n}`)}, ${iso(`fₙ = ${fHz.toFixed(1)} Hz`)}`,
    botTitle: `חלוקת האנרגיה הרגעית: אנרגיה קינטית + אנרגיה פוטנציאלית = ${iso('100%')}`,
    rightWaveLegend: `מתקדם ימינה (${iso('+v')})`,
    leftWaveLegend: `מתקדם שמאלה (${iso('−v')})`,
    sumWaveLegend: 'גל עומד',
    ekLegend: `אנרגיה קינטית ${iso('E_K')}`,
    epLegend: `אנרגיה פוטנציאלית ${iso('E_P')}`,
    etotLegend: iso('E_tot = 100%'),
    flatTag: `רגע ישר (${iso('y = 0')})`,
    nodeLegend: 'נקודת צומת',
    describe: (bLabel: string, n: number, kOverPi: number, fHz: number, nNodes: number) =>
      `תנאי שפה ${bLabel}, אופן ${iso(`n = ${n}`)}: מספר גל ${iso(`k_n / π = ${kOverPi.toFixed(2)} m⁻¹`)}, תדירות ${iso(`f_n = ${fHz.toFixed(1)} Hz`)}, מספר נקודות צומת פנימיות ${iso(String(nNodes))}.`,
  },
} satisfies Record<Lang, unknown>;

export default function StandingWaveSum(props: StandingWaveSumProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    boundary: cleanBoundary(props.boundary, 'fixed-fixed'),
    n: cleanN(props.n, 2),
    showPartners: props.showPartners ?? true,
  };

  const [boundary, setBoundary] = useState<CavityBoundary>(base.boundary);
  const [n, setN] = useState<number>(base.n);
  const [showPartners, setShowPartners] = useState<boolean>(base.showPartners);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);
  const phase0Ref = useRef<number>(DEFAULT_PHASE0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is StandingWaveSumTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextBoundary = st.boundary !== undefined ? cleanBoundary(st.boundary, base.boundary) : preset?.boundary;
        const nextN = st.n !== undefined ? cleanN(st.n, base.n) : preset?.n;
        const nextPartners = typeof st.showPartners === 'boolean' ? st.showPartners : preset?.showPartners;
        if (nextBoundary !== undefined) setBoundary(nextBoundary);
        if (nextN !== undefined) setN(nextN);
        if (nextPartners !== undefined) setShowPartners(nextPartners);
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
        tAnchorRef.current = lastRawTRef.current;
        phase0Ref.current = preset?.phase0 ?? DEFAULT_PHASE0;
      }),
    [figId],
  );

  const model = useMemo(() => {
    // modeWavenumbers includes m=0 for free-free, so request n+1 entries for free-free to index mode n >= 1
    const ks = modeWavenumbers(boundary === 'free-free' ? n + 1 : n, L_STR, boundary);
    const kn = boundary === 'free-free' ? ks[n] : ks[n - 1];
    const kOverPi = kn / Math.PI;
    const freqHz = (V_WAVE * kn) / (2 * Math.PI);
    const omega = V_WAVE * kn;

    // Normalized spatial eigenfunction phiNorm(x) with unit amplitude +-1
    const phiOrthonorm = modeShape(X_GRID, n, L_STR, boundary);
    const invNorm = Math.sqrt(L_STR / 2);
    const phiNorm = new Float64Array(GRID_N + 1);
    for (let i = 0; i <= GRID_N; i++) phiNorm[i] = phiOrthonorm[i] * invNorm;

    // Exact interior node positions and antinode positions on [0, L]
    const interiorNodes: number[] = [];
    const antinodes: number[] = [];
    if (boundary === 'fixed-fixed') {
      for (let m = 1; m < n; m++) interiorNodes.push((m * L_STR) / n);
      for (let m = 1; m <= n; m++) antinodes.push(((m - 0.5) * L_STR) / n);
    } else if (boundary === 'fixed-free') {
      const denom = n - 0.5;
      for (let m = 1; m < n; m++) interiorNodes.push((m * L_STR) / denom);
      for (let m = 1; m <= n; m++) antinodes.push(((m - 0.5) * L_STR) / denom);
    } else {
      for (let m = 1; m <= n; m++) interiorNodes.push(((m - 0.5) * L_STR) / n);
      for (let m = 0; m <= n; m++) antinodes.push((m * L_STR) / n);
    }

    return {
      kn,
      kOverPi,
      freqHz,
      omega,
      phiNorm,
      interiorNodes,
      antinodes,
      nodeCount: interiorNodes.length,
      leftFixed: boundary !== 'free-free',
      rightFixed: boundary === 'fixed-fixed',
    };
  }, [boundary, n]);

  useEffect(() => {
    setLive(L.describe(L.boundaryName[boundary], n, model.kOverPi, model.freqHz, model.nodeCount));
    const t = props.tasks;
    if (t?.includes('two-wave-sum') && boundary === 'fixed-fixed' && n === 2 && showPartners) {
      markTask(`${figId}:two-wave-sum`);
    }
    if (t?.includes('fixed-free-ladder') && boundary === 'fixed-free' && n === 2) {
      markTask(`${figId}:fixed-free-ladder`);
    }
    if (t?.includes('flat-instant-energy') && boundary === 'fixed-fixed' && n === 1) {
      markTask(`${figId}:flat-instant-energy`);
    }
  }, [boundary, n, showPartners, model.kOverPi, model.freqHz, model.nodeCount, figId]);

  const handleSelectBoundary = (next: CavityBoundary) => {
    setBoundary(next);
    tAnchorRef.current = lastRawTRef.current;
    phase0Ref.current = DEFAULT_PHASE0;
  };

  const handleReset = () => {
    setBoundary(base.boundary);
    setN(base.n);
    setShowPartners(base.showPartners);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    phase0Ref.current = DEFAULT_PHASE0;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsedWall = Math.max(0, t - tAnchorRef.current);
    const phase = phase0Ref.current + model.omega * elapsedWall * TIME_SCALE;
    const cosPhi = Math.cos(phase);
    const sinPhi = Math.sin(phase);
    const ekPct = 100 * sinPhi * sinPhi;
    const epPct = 100 * cosPhi * cosPhi;
    const cycleFrac = (((phase / (2 * Math.PI)) % 1) + 1) % 1;

    const splitY = vw.h * 0.54;
    const leftPad = narrow ? 46 : 54;
    const rightPadTop = 22;
    const barPanelW = narrow ? 0 : 78;
    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: rightPadTop, t: 28, b: 36 });
    const botBox = insetBox(
      { x: 0, y: splitY + 2, w: vw.w - barPanelW, h: vw.h - splitY - 2 },
      { l: leftPad, r: narrow ? 16 : 14, t: 24, b: 40 },
    );

    // --- Top Panel: Cavity standing wave ---
    const topPlot = makePlot(
      topBox,
      {
        min: 0,
        max: L_STR,
        ticks: [0, 0.25, 0.5, 0.75, 1.0],
        format: (v) => (v === 0 || v === 1 ? v.toFixed(0) : v.toFixed(2)),
        label: L.xAxisPos,
      },
      { min: -1.35, max: 1.35, ticks: [-1, 0, 1], format: (v) => v.toFixed(0), label: L.yAxisDisp },
    );
    drawAxes(ctx, topPlot, p, { dir });

    // Panel titles (keep top title clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(L.boundaryName[boundary], n, model.freqHz), 14, 11, Math.max(80, vw.w - 104));
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 19, Math.max(80, vw.w - leftPad - 20));
    ctx.restore();

    // Rest line y = 0
    const y0Px = topPlot.py(0);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.36);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topBox.x, y0Px);
    ctx.lineTo(topBox.x + topBox.w, y0Px);
    ctx.stroke();
    ctx.restore();

    // Physical endpoint supports (rigid hatched walls vs. frictionless vertical rods)
    const drawEndSupport = (xVal: number, isFixed: boolean, isLeft: boolean) => {
      const sx = topPlot.px(xVal);
      ctx.save();
      if (isFixed) {
        ctx.strokeStyle = p.ink;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sx, topBox.y + 3);
        ctx.lineTo(sx, topBox.y + topBox.h - 3);
        ctx.stroke();
        ctx.strokeStyle = withAlpha(p.ink2, 0.6);
        ctx.lineWidth = 1.1;
        const dxHatch = isLeft ? -6 : 6;
        for (let hy = topBox.y + 8; hy < topBox.y + topBox.h - 4; hy += 8) {
          ctx.beginPath();
          ctx.moveTo(sx, hy);
          ctx.lineTo(sx + dxHatch, hy - 5);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = withAlpha(p.ink2, 0.72);
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(sx, topBox.y + 3);
        ctx.lineTo(sx, topBox.y + topBox.h - 3);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    };
    drawEndSupport(0, model.leftFixed, true);
    drawEndSupport(L_STR, model.rightFixed, false);

    // Clipped waveforms inside top plot box
    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x - 1, topBox.y - 2, topBox.w + 2, topBox.h + 4);
    ctx.clip();

    // Standing envelope +-|phi_n(x)|
    ctx.strokeStyle = withAlpha(p.ink2, 0.38);
    ctx.lineWidth = 1.15;
    ctx.setLineDash([4, 4]);
    for (const sign of [1, -1]) {
      ctx.beginPath();
      for (let i = 0; i <= GRID_N; i++) {
        const sx = topPlot.px(X_GRID[i]);
        const sy = topPlot.py(sign * Math.abs(model.phiNorm[i]));
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Subtle vertical antinode oscillation arrows
    if (n <= 6 || !narrow) {
      const arrowMax = Math.min(0.86, 0.72);
      for (const xa of model.antinodes) {
        if (xa < 0.02 || xa > L_STR - 0.02) continue;
        const sx = topPlot.px(xa);
        arrow(ctx, sx, topPlot.py(0.15), sx, topPlot.py(arrowMax), {
          color: withAlpha(p.ink2, 0.34),
          width: 1.1,
          head: 4.5,
        });
        arrow(ctx, sx, topPlot.py(-0.15), sx, topPlot.py(-arrowMax), {
          color: withAlpha(p.ink2, 0.34),
          width: 1.1,
          head: 4.5,
        });
      }
    }

    // Optional counter-propagating partner waves (blue right-mover + orange left-mover)
    if (showPartners) {
      const useCos = boundary === 'free-free';
      const drawPartner = (signT: number, color: string) => {
        ctx.strokeStyle = withAlpha(color, 0.85);
        ctx.lineWidth = 1.7;
        ctx.setLineDash([6, 4]);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i <= GRID_N; i++) {
          const arg = model.kn * X_GRID[i] + signT * phase;
          const yVal = 0.5 * (useCos ? Math.cos(arg) : Math.sin(arg));
          const sx = topPlot.px(X_GRID[i]);
          const sy = topPlot.py(yVal);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      };
      drawPartner(-1, p.cold); // right-mover: sin(kx - wt)/2 or cos(kx - wt)/2
      drawPartner(+1, p.heat); // left-mover:  sin(kx + wt)/2 or cos(kx + wt)/2

      // Small directional cues near top-right of plot
      const ay = topBox.y + 10;
      arrow(ctx, topBox.x + topBox.w - 46, ay, topBox.x + topBox.w - 14, ay, {
        color: p.cold,
        width: 1.6,
        head: 5.5,
      });
      arrow(ctx, topBox.x + topBox.w - 14, ay + 12, topBox.x + topBox.w - 46, ay + 12, {
        color: p.heat,
        width: 1.6,
        head: 5.5,
      });
    }

    // Solid animated standing wave: y(x, t) = phiNorm(x) * cos(omega_n t)
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const sx = topPlot.px(X_GRID[i]);
      const sy = topPlot.py(model.phiNorm[i] * cosPhi);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Highlighted interior node circles on y = 0
    for (const xn of model.interiorNodes) {
      const sx = topPlot.px(xn);
      ctx.save();
      ctx.fillStyle = p.paper;
      ctx.strokeStyle = p.work;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sx, y0Px, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Endpoint beads: solid ink pin for fixed, sliding hollow orange ring for free
    const drawEndBead = (xVal: number, isFixed: boolean, phiEnd: number) => {
      const sx = topPlot.px(xVal);
      const sy = topPlot.py(isFixed ? 0 : phiEnd * cosPhi);
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx, sy, isFixed ? 4.2 : 5.4, 0, Math.PI * 2);
      if (isFixed) {
        ctx.fillStyle = p.ink;
        ctx.fill();
      } else {
        ctx.fillStyle = p.paper;
        ctx.fill();
        ctx.strokeStyle = p.heat;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
      ctx.restore();
    };
    drawEndBead(0, model.leftFixed, model.phiNorm[0]);
    drawEndBead(L_STR, model.rightFixed, model.phiNorm[GRID_N]);

    // Compact legend inside top-left of top panel
    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    let ly = topBox.y + 4;
    if (showPartners) {
      ctx.fillStyle = p.cold;
      ctx.fillText(`--- ${L.rightWaveLegend}`, topBox.x + 8, ly);
      ly += 13;
      ctx.fillStyle = p.heat;
      ctx.fillText(`--- ${L.leftWaveLegend}`, topBox.x + 8, ly);
      ly += 13;
      ctx.fillStyle = p.ink;
      ctx.fillText(`— ${L.sumWaveLegend}`, topBox.x + 8, ly);
      ly += 13;
    }
    ctx.fillStyle = p.work;
    ctx.fillText(`○ ${L.nodeLegend}`, topBox.x + 8, ly);
    ctx.restore();

    // --- Bottom Panel: Live instantaneous total energy split over a full cycle ---
    const botPlot = makePlot(
      botBox,
      {
        min: 0,
        max: 1,
        ticks: [0, 0.25, 0.5, 0.75, 1.0],
        format: (v) => (v === 0 || v === 1 ? v.toFixed(0) : v.toFixed(2)),
        label: L.xAxisCycle,
      },
      { min: 0, max: 112, ticks: [0, 50, 100], format: (v) => `${v.toFixed(0)}`, label: L.yAxisEnergy },
    );
    drawAxes(ctx, botPlot, p, { dir });

    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y - 2, botBox.w, botBox.h + 4);
    ctx.clip();

    // Subtle vertical guides at flat instants t / T_n = 0.25 and 0.75 (y = 0, E_P = 0, E_K = 100%)
    ctx.strokeStyle = withAlpha(p.cold, 0.26);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const flatT of [0.25, 0.75]) {
      const fx = botPlot.px(flatT);
      ctx.beginPath();
      ctx.moveTo(fx, botPlot.py(0));
      ctx.lineTo(fx, botPlot.py(100));
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Soft area fills under E_K (blue) and E_P (orange)
    const botY0 = botPlot.py(0);
    ctx.fillStyle = withAlpha(p.cold, 0.13);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), botY0);
    for (let i = 0; i <= CYCLE_N; i++) {
      const u = i / CYCLE_N;
      const val = 100 * Math.sin(2 * Math.PI * u) ** 2;
      ctx.lineTo(botPlot.px(u), botPlot.py(val));
    }
    ctx.lineTo(botPlot.px(1), botY0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = withAlpha(p.heat, 0.12);
    ctx.beginPath();
    ctx.moveTo(botPlot.px(0), botY0);
    for (let i = 0; i <= CYCLE_N; i++) {
      const u = i / CYCLE_N;
      const val = 100 * Math.cos(2 * Math.PI * u) ** 2;
      ctx.lineTo(botPlot.px(u), botPlot.py(val));
    }
    ctx.lineTo(botPlot.px(1), botY0);
    ctx.closePath();
    ctx.fill();

    // Constant E_tot = 100% green dashed line
    const y100 = botPlot.py(100);
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 1.9;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(botBox.x, y100);
    ctx.lineTo(botBox.x + botBox.w, y100);
    ctx.stroke();
    ctx.setLineDash([]);

    // E_K(t) = 100 sin^2(2 pi u) in blue
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= CYCLE_N; i++) {
      const u = i / CYCLE_N;
      const sx = botPlot.px(u);
      const sy = botPlot.py(100 * Math.sin(2 * Math.PI * u) ** 2);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // E_P(t) = 100 cos^2(2 pi u) in orange
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= CYCLE_N; i++) {
      const u = i / CYCLE_N;
      const sx = botPlot.px(u);
      const sy = botPlot.py(100 * Math.cos(2 * Math.PI * u) ** 2);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Live vertical phase cursor
    const curX = botPlot.px(cycleFrac);
    ctx.strokeStyle = withAlpha(p.ink, 0.55);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(curX, botPlot.py(0));
    ctx.lineTo(curX, botPlot.py(100));
    ctx.stroke();
    ctx.restore();

    // Live dots on E_K and E_P curves
    const drawDot = (sx: number, sy: number, color: string) => {
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawDot(curX, botPlot.py(ekPct), p.cold);
    drawDot(curX, botPlot.py(epPct), p.heat);

    // Compact legend inside bottom plot
    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.ekLegend}`, botBox.x + 6, botBox.y + 4);
    ctx.fillStyle = p.heat;
    ctx.fillText(`— ${L.epLegend}`, botBox.x + 6, botBox.y + 17);
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.fillStyle = p.work;
    ctx.fillText(`--- ${L.etotLegend}`, botBox.x + botBox.w - 6, botBox.y + 2);
    if (!narrow) {
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.fillStyle = withAlpha(p.ink2, 0.85);
      ctx.fillText(L.flatTag, botPlot.px(0.25), botBox.y + 2);
    }
    ctx.restore();

    // Instantaneous stacked energy split bar beside the bottom panel on desktop
    if (!narrow) {
      const bx = botBox.x + botBox.w + 18;
      const bw = 28;
      const byTop = botPlot.py(100);
      const byBot = botPlot.py(0);
      const bh = Math.max(10, byBot - byTop);
      const ekH = (ekPct / 100) * bh;
      const epH = bh - ekH;

      ctx.save();
      // E_P (orange) on bottom, E_K (blue) stacked above so sum always hits 100% line
      ctx.fillStyle = withAlpha(p.heat, 0.82);
      ctx.fillRect(bx, byBot - epH, bw, epH);
      ctx.fillStyle = withAlpha(p.cold, 0.82);
      ctx.fillRect(bx, byTop, bw, ekH);

      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx, byTop, bw, bh);

      // Green 100% cap line
      ctx.strokeStyle = p.work;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx - 4, byTop);
      ctx.lineTo(bx + bw + 4, byTop);
      ctx.stroke();

      // Numeric live % labels
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = p.cold;
      ctx.fillText(`K ${Math.round(ekPct)}%`, bx + bw / 2, byTop - 4);
      ctx.textBaseline = 'top';
      ctx.fillStyle = p.heat;
      ctx.fillText(`P ${Math.round(epPct)}%`, bx + bw / 2, byBot + 5);
      ctx.restore();
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing,
  });
  useEffect(invalidate, [model, showPartners, playing, narrow, props.lang]);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(L.boundaryName[boundary], n, model.kOverPi, model.freqHz, model.nodeCount)}`}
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
            {L.kReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.kOverPi.toFixed(2)}</b> m⁻¹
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
            {L.fReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.freqHz.toFixed(1)}</b> Hz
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
            {L.nodesReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{String(model.nodeCount)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {BOUNDARIES.map((b) => (
              <Toggle
                key={b}
                label={L.boundaryName[b]}
                on={boundary === b}
                onChange={() => handleSelectBoundary(b)}
                swatch={b === 'fixed-fixed' ? 'var(--cold)' : b === 'fixed-free' ? 'var(--heat)' : 'var(--work)'}
              />
            ))}
          </div>
          <div class="group">
            <Toggle
              label={L.partnersToggle}
              on={showPartners}
              onChange={setShowPartners}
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
            label={L.modeSlider}
            min={1}
            max={8}
            step={1}
            value={n}
            format={(v) => `${Math.round(v)}`}
            onChange={(v) => setN(cleanN(v, base.n))}
          />
        </>
      }
    />
  );
}
