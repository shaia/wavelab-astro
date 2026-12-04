/**
 * Plucked fixed-fixed string: modal decomposition, truncated time-domain synthesis, and
 * harmonic spectrum with silent-harmonic selection rules (lesson 11.1, figure fig-11-1b).
 *
 * Fixed-fixed string parameters: L = 1.0 m, T = 4.0 N, mu = 0.01 kg/m => v = 20.0 m/s,
 * initial pluck height h = 10.0 mm at x_p = pluckFrac * L.
 *
 * Top panel:
 *   - Animated plucked string synthesized from `nModes` modes (`modalDecompose` + `modalSynthesize`),
 *     overlaid on the dashed initial triangular pluck profile (`pluckShape`) and a vertical marker
 *     at x_p / L so students see the sharp kink travel when nModes = 12 vs. rounded corners at nModes = 3.
 * Bottom panel:
 *   - Harmonic bar chart for n = 1 .. 12 showing normalized modal amplitudes |c_n / c_1|:
 *     active modes in blue, omitted modes (n > nModes) muted, and silent harmonics (|c_n / c_1| < 1e-3,
 *     e.g. even n at x_p/L = 0.50, multiples of 3 at 1/3, multiples of 4 at 0.25) explicitly marked
 *     with a crisp orange `0` dot.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  modalDecompose,
  modalEnergies,
  modalSynthesize,
  modeWavenumbers,
  pluckShape,
  pluckSineCoeff,
  waveSpeed,
} from '~/physics/waves';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type PluckModesTaskId = 'midpoint-pluck' | 'quarter-pluck' | 'truncation-corner';

export interface PluckModesProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  pluckFrac?: number;
  nModes?: number;
  tasks?: PluckModesTaskId[];
}

const DEFAULT_FIG_ID = 'fig-11-1b';
const L_STR = 1.0; // m
const TENSION = 4.0; // N
const MU = 0.01; // kg/m
const V_WAVE = waveSpeed(TENSION, MU); // 20.0 m/s
const H_PLUCK = 0.01; // m (10.0 mm)
const MM = 1e3; // m -> mm

const MAX_MODES = 16;
const CHART_MODES = 12;
const TIME_SCALE = 0.03; // wall s -> physical s (T_1 = 0.10 s -> ~3.33 s visual cycle)

// 240 is divisible by 2, 3, 4, 5, 6, 8, 10, 12, 16, 20 so every preset & slider step lands on a vertex
const GRID_N = 240;
const X_GRID = new Float64Array(GRID_N + 1);
for (let i = 0; i <= GRID_N; i++) X_GRID[i] = (i / GRID_N) * L_STR;

const K_ALL = modeWavenumbers(MAX_MODES, L_STR, 'fixed-fixed');

type PresetKey = 'half' | 'third' | 'quarter' | 'fifth';
const PRESETS: readonly { key: PresetKey; value: number }[] = [
  { key: 'half', value: 0.5 },
  { key: 'third', value: 1 / 3 },
  { key: 'quarter', value: 0.25 },
  { key: 'fifth', value: 0.2 },
];

const STEP_PRESETS: Record<string, { pluckFrac: number; nModes: number }> = {
  'midpoint-pluck': { pluckFrac: 0.5, nModes: 12 },
  'quarter-pluck': { pluckFrac: 0.25, nModes: 12 },
  'truncation-corner': { pluckFrac: 0.5, nModes: 3 },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanPluckFrac = (v: unknown, d: number): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return d;
  if (Math.abs(v - 1 / 3) < 0.004) return 1 / 3;
  return clamp(Math.round(v * 100) / 100, 0.1, 0.5);
};

const cleanNModes = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 1, MAX_MODES) : d;

const TEXT = {
  en: {
    task: {
      'midpoint-pluck':
        'Pluck at the midpoint (x_p / L = 0.50) with N = 12 modes: every even harmonic vanishes (|c₂/c₁| = 0.000) and the fundamental holds 81.1% of the total energy.',
      'quarter-pluck':
        'Move the pluck to x_p / L = 0.25: the second harmonic wakes up (|c₂/c₁| = 0.354), while every 4th harmonic (n = 4, 8, 12) stays silent.',
      'truncation-corner':
        'Keep x_p / L = 0.50 and reduce to N = 3 modes: without high harmonics, the sharp triangular corner rounds off.',
    } satisfies Record<PluckModesTaskId, string>,
    label:
      'Live figure: plucked fixed-fixed string animated from N summed normal modes overlaid on the initial triangular pluck, above its normalized harmonic amplitude spectrum showing silent harmonics.',
    presetName: {
      half: '0.50 (½)',
      third: '0.33 (⅓)',
      quarter: '0.25 (¼)',
      fifth: '0.20 (⅕)',
    } satisfies Record<PresetKey, string>,
    pluckSlider: 'pluck point x_p / L',
    modesSlider: 'active modes N',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    pluckReadout: 'pluck x_p / L',
    e1Readout: 'fundamental E₁ / E',
    c2Readout: '2nd harmonic |c₂ / c₁|',
    xAxisPos: 'position x (m)',
    yAxisDisp: 'y (mm)',
    xAxisMode: 'harmonic number n',
    yAxisAmp: '|cₙ / c₁|',
    topTitle: (xpFrac: number, nModes: number, capturedPct: number) =>
      `plucked string: x_p/L = ${xpFrac.toFixed(2)}, N = ${nModes} modes (${capturedPct.toFixed(1)}% of total energy)`,
    botTitle: 'harmonic spectrum |cₙ / c₁| (orange 0 marks silent harmonics with a node at x_p)',
    initialLegend: 'initial pluck',
    synthLegend: (nModes: number) => `sum of ${nModes} modes`,
    activeBarLegend: 'active',
    silentBarLegend: 'silent (0)',
    truncatedBarLegend: 'omitted',
    describe: (xpFrac: number, nModes: number, e1Pct: number, c2Rel: number) =>
      `Pluck position x_p / L = ${xpFrac.toFixed(2)}, active modes N = ${nModes}: fundamental energy fraction E₁ / E = ${e1Pct.toFixed(1)}%, second harmonic ratio |c₂ / c₁| = ${c2Rel.toFixed(3)}.`,
  },
  he: {
    task: {
      'midpoint-pluck': `פרטו במרכז המיתר (${iso('x_p / L = 0.50')}) עם ${iso('N = 12')} אופנים: כל ההרמוניות הזוגיות מתאפסות (${iso('|c₂/c₁| = 0.000')}) והאופן היסודי נושא ${iso('81.1%')} מהאנרגיה הכוללת.`,
      'quarter-pluck': `העבירו את נקודת הפריטה אל ${iso('x_p / L = 0.25')}: ההרמוניה השנייה מתעוררת (${iso('|c₂/c₁| = 0.354')}), ואילו כל כפולה של ארבע (${iso('n = 4, 8, 12')}) נותרת שקטה.`,
      'truncation-corner': `הישארו ב־${iso('x_p / L = 0.50')} והורידו ל־${iso('N = 3')} אופנים: ללא הרמוניות גבוהות, הפינה החדה של הפריטה מתעגלת.`,
    } satisfies Record<PluckModesTaskId, string>,
    label:
      'איור חי: מיתר קבוע–קבוע בפריטה המורכב מסכום אופנים עצמיים על גבי פרופיל הפריטה המשולשי, מעל ספקטרום משרעות ההרמוניות המסמן הרמוניות שקטות.',
    presetName: {
      half: `אמצע (${iso('0.50')})`,
      third: `שליש (${iso('0.33')})`,
      quarter: `רבע (${iso('0.25')})`,
      fifth: `חמישית (${iso('0.20')})`,
    } satisfies Record<PresetKey, string>,
    pluckSlider: `נקודת פריטה ${iso('x_p / L')}`,
    modesSlider: `מספר אופנים ${iso('N')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    pluckReadout: `נקודת פריטה ${iso('x_p / L')}`,
    e1Readout: `אנרגיית האופן היסודי ${iso('E₁ / E')}`,
    c2Readout: `הרמוניה שנייה ${iso('|c₂ / c₁|')}`,
    xAxisPos: `מיקום ${iso('x (m)')}`,
    yAxisDisp: iso('y (mm)'),
    xAxisMode: `מספר ההרמוניה ${iso('n')}`,
    yAxisAmp: iso('|cₙ / c₁|'),
    topTitle: (xpFrac: number, nModes: number, capturedPct: number) =>
      `פריטה ב־${iso(`x_p/L = ${xpFrac.toFixed(2)}`)}: סכום ${iso(`N = ${nModes}`)} אופנים (${iso(`${capturedPct.toFixed(1)}%`)} מהאנרגיה)`,
    botTitle: `ספקטרום הרמוני ${iso('|cₙ / c₁|')} (נקודה כתומה ${iso('0')} מסמנת הרמוניה שקטה עם נקודת צומת ב־${iso('x_p')})`,
    initialLegend: 'פרופיל פריטה התחלתי',
    synthLegend: (nModes: number) => `סכום ${iso(`${nModes}`)} אופנים`,
    activeBarLegend: 'פעיל',
    silentBarLegend: `שקט (${iso('0')})`,
    truncatedBarLegend: 'מושמט',
    describe: (xpFrac: number, nModes: number, e1Pct: number, c2Rel: number) =>
      `נקודת פריטה ${iso(`x_p / L = ${xpFrac.toFixed(2)}`)}, מספר אופנים ${iso(`N = ${nModes}`)}: חלק האנרגיה באופן היסודי ${iso(`${e1Pct.toFixed(1)}%`)}, יחס משרעת ההרמוניה השנייה ${iso(`|c₂ / c₁| = ${c2Rel.toFixed(3)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function PluckModes(props: PluckModesProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    pluckFrac: cleanPluckFrac(props.pluckFrac, 0.5),
    nModes: cleanNModes(props.nModes, 12),
  };

  const [pluckFrac, setPluckFrac] = useState<number>(base.pluckFrac);
  const [nModes, setNModes] = useState<number>(base.nModes);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is PluckModesTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextPluck = st.pluckFrac !== undefined ? cleanPluckFrac(st.pluckFrac, base.pluckFrac) : preset?.pluckFrac;
        const nextN = st.nModes !== undefined ? cleanNModes(st.nModes, base.nModes) : preset?.nModes;
        if (nextPluck !== undefined) setPluckFrac(nextPluck);
        if (nextN !== undefined) setNModes(nextN);
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
        tAnchorRef.current = lastRawTRef.current;
      }),
    [figId],
  );

  const model = useMemo(() => {
    const xp = pluckFrac * L_STR;
    const psi0 = pluckShape(X_GRID, L_STR, xp, H_PLUCK);

    // Orthonormal modal projection used to drive modalSynthesize
    const decompCoeffs = modalDecompose(psi0, X_GRID, L_STR, MAX_MODES, 'fixed-fixed');

    // Exact analytical sine-basis coefficients c_n and orthonormal amplitudes a_n = c_n sqrt(L/2)
    const cExact = new Float64Array(MAX_MODES);
    const aExact = new Float64Array(MAX_MODES);
    const toOrthonorm = Math.sqrt(L_STR / 2);
    for (let i = 0; i < MAX_MODES; i++) {
      const cn = pluckSineCoeff(i + 1, L_STR, xp, H_PLUCK);
      cExact[i] = cn;
      aExact[i] = cn * toOrthonorm;
    }

    // Exact modal energies E_n = (1/2) mu omega_n^2 a_n^2 = (1/4) T L k_n^2 c_n^2
    const energies = modalEnergies(aExact, K_ALL, V_WAVE, MU);
    // Exact analytical total potential energy of the initial triangle: T h^2 L / [2 x_p (L - x_p)]
    const eExact = (TENSION * H_PLUCK * H_PLUCK * L_STR) / (2 * xp * (L_STR - xp));
    const e1Pct = (energies[0] / eExact) * 100;

    let eCaptured = 0;
    for (let i = 0; i < nModes; i++) eCaptured += energies[i];
    const capturedPct = Math.min(100, (eCaptured / eExact) * 100);

    const c1Abs = Math.abs(cExact[0]);
    const relAmps = new Float64Array(CHART_MODES);
    for (let i = 0; i < CHART_MODES; i++) {
      const r = c1Abs > 0 ? Math.abs(cExact[i]) / c1Abs : 0;
      relAmps[i] = r < 1e-12 ? 0 : r;
    }
    const c2Rel = relAmps[1];

    return {
      xp,
      psi0,
      activeDecomp: decompCoeffs.subarray(0, nModes),
      e1Pct,
      capturedPct,
      relAmps,
      c2Rel,
    };
  }, [pluckFrac, nModes]);

  useEffect(() => {
    setLive(L.describe(pluckFrac, nModes, model.e1Pct, model.c2Rel));
    const t = props.tasks;
    if (t?.includes('midpoint-pluck') && Math.abs(pluckFrac - 0.5) < 0.01 && nModes >= 12) {
      markTask(`${figId}:midpoint-pluck`);
    }
    if (t?.includes('quarter-pluck') && Math.abs(pluckFrac - 0.25) < 0.01) {
      markTask(`${figId}:quarter-pluck`);
    }
    if (t?.includes('truncation-corner') && Math.abs(pluckFrac - 0.5) < 0.01 && nModes <= 3) {
      markTask(`${figId}:truncation-corner`);
    }
  }, [pluckFrac, nModes, model.e1Pct, model.c2Rel, figId]);

  const handlePluckChange = (next: number) => {
    setPluckFrac(cleanPluckFrac(next, base.pluckFrac));
    tAnchorRef.current = lastRawTRef.current;
  };

  const handleReset = () => {
    setPluckFrac(base.pluckFrac);
    setNModes(base.nModes);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsedWall = Math.max(0, t - tAnchorRef.current);
    const simT = elapsedWall * TIME_SCALE;

    const splitY = vw.h * 0.51;
    const leftPad = narrow ? 48 : 54;
    const topBox = insetBox({ x: 0, y: 8, w: vw.w, h: splitY - 8 }, { l: leftPad, r: 18, t: 28, b: 36 });
    const botBox = insetBox({ x: 0, y: splitY + 2, w: vw.w, h: vw.h - splitY - 2 }, { l: leftPad, r: 18, t: 24, b: 40 });

    // --- Top Panel: Synthesized plucked string over initial triangle ---
    const topPlot = makePlot(
      topBox,
      {
        min: 0,
        max: L_STR,
        ticks: [0, 0.25, 0.5, 0.75, 1.0],
        format: (v) => (v === 0 || v === 1 ? v.toFixed(0) : v.toFixed(2)),
        label: L.xAxisPos,
      },
      { min: -13, max: 13, ticks: [-10, 0, 10], format: (v) => v.toFixed(0), label: L.yAxisDisp },
    );
    drawAxes(ctx, topPlot, p, { dir });

    // Panel titles (keep top title clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(pluckFrac, nModes, model.capturedPct), 14, 11, Math.max(80, vw.w - 104));
    ctx.fillText(L.botTitle, botBox.x + 2, botBox.y - 19, Math.max(80, botBox.w - 4));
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

    // Vertical marker at x_p / L
    const xpPx = topPlot.px(model.xp);
    ctx.strokeStyle = withAlpha(p.heat, 0.65);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xpPx, topBox.y + 2);
    ctx.lineTo(xpPx, topBox.y + topBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.heat;
    ctx.fillText('x_p', xpPx, topBox.y + 3);
    ctx.restore();

    // Fixed end wall ticks at x = 0 and x = L
    for (const [xEnd, dxHatch] of [
      [0, -5],
      [L_STR, 5],
    ] as const) {
      const sx = topPlot.px(xEnd);
      ctx.save();
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(sx, topBox.y + 4);
      ctx.lineTo(sx, topBox.y + topBox.h - 4);
      ctx.stroke();
      ctx.strokeStyle = withAlpha(p.ink2, 0.55);
      ctx.lineWidth = 1;
      for (let hy = topBox.y + 9; hy < topBox.y + topBox.h - 4; hy += 9) {
        ctx.beginPath();
        ctx.moveTo(sx, hy);
        ctx.lineTo(sx + dxHatch, hy - 5);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Synthesize psi(x, t) from the first nModes orthonormal modes
    const psiNow = modalSynthesize(model.activeDecomp, X_GRID, simT, L_STR, V_WAVE, 'fixed-fixed');

    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x - 1, topBox.y - 2, topBox.w + 2, topBox.h + 4);
    ctx.clip();

    // Dashed initial triangular pluck profile
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const sx = topPlot.px(X_GRID[i]);
      const sy = topPlot.py(model.psi0[i] * MM);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Solid animated synthesized string
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const sx = topPlot.px(X_GRID[i]);
      const sy = topPlot.py(psiNow[i] * MM);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Fixed end pins
    for (const xEnd of [0, L_STR]) {
      ctx.save();
      ctx.fillStyle = p.ink;
      ctx.beginPath();
      ctx.arc(topPlot.px(xEnd), y0Px, 4.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Compact legend inside top-right of top panel (away from x_p <= 0.50!)
    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.synthLegend(nModes)}`, topBox.x + topBox.w - 8, topBox.y + 4);
    ctx.fillStyle = p.ink2;
    ctx.fillText(`--- ${L.initialLegend}`, topBox.x + topBox.w - 8, topBox.y + 17);
    ctx.restore();

    // --- Bottom Panel: Harmonic spectrum bar chart for n = 1 .. 12 ---
    const modeTicks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const botPlot = makePlot(
      botBox,
      {
        min: 0.4,
        max: CHART_MODES + 0.6,
        ticks: modeTicks,
        format: (v) => `${Math.round(v)}`,
        label: L.xAxisMode,
      },
      { min: 0, max: 1.15, ticks: [0, 0.5, 1.0], format: (v) => (v === 0 ? '0' : v.toFixed(1)), label: L.yAxisAmp },
    );
    drawAxes(ctx, botPlot, p, { dir, grid: false });

    // Subtle horizontal grid lines at 0.5 and 1.0
    ctx.save();
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    for (const yv of [0.5, 1.0]) {
      const sy = botPlot.py(yv);
      ctx.beginPath();
      ctx.moveTo(botBox.x, sy);
      ctx.lineTo(botBox.x + botBox.w, sy);
      ctx.stroke();
    }

    // Truncation cutoff line when nModes < CHART_MODES
    if (nModes < CHART_MODES) {
      const cutX = botPlot.px(nModes + 0.5);
      ctx.strokeStyle = withAlpha(p.ink2, 0.55);
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cutX, botBox.y + 2);
      ctx.lineTo(cutX, botBox.y + botBox.h);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const baseLineY = botPlot.py(0);
    const barW = Math.max(8, Math.min(26, (botBox.w / CHART_MODES) * 0.56));

    for (let i = 0; i < CHART_MODES; i++) {
      const modeN = i + 1;
      const rel = model.relAmps[i];
      const cx = botPlot.px(modeN);
      const isSilent = rel < 1e-3;
      const isActive = modeN <= nModes;

      if (isSilent) {
        // Crisp orange '0' dot on the baseline for silent harmonics
        ctx.fillStyle = p.heat;
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, baseLineY - 2, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.font = `700 10px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = p.heat;
        ctx.fillText('0', cx, baseLineY - 9);
      } else {
        const topY = botPlot.py(rel);
        const hBar = Math.max(2, baseLineY - topY);
        if (isActive) {
          ctx.fillStyle = withAlpha(p.cold, 0.82);
          ctx.strokeStyle = p.cold;
          ctx.lineWidth = 1.2;
          ctx.fillRect(cx - barW / 2, topY, barW, hBar);
          ctx.strokeRect(cx - barW / 2, topY, barW, hBar);
        } else {
          // Omitted mode beyond nModes cutoff
          ctx.fillStyle = withAlpha(p.ink2, 0.16);
          ctx.strokeStyle = withAlpha(p.ink2, 0.45);
          ctx.lineWidth = 1.1;
          ctx.setLineDash([3, 2]);
          ctx.fillRect(cx - barW / 2, topY, barW, hBar);
          ctx.strokeRect(cx - barW / 2, topY, barW, hBar);
          ctx.setLineDash([]);
        }
      }
    }

    // Compact legend in top-right of bottom plot
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(`■ ${L.activeBarLegend}`, botBox.x + botBox.w - 6, botBox.y + 4);
    ctx.fillStyle = p.heat;
    ctx.fillText(`● ${L.silentBarLegend}`, botBox.x + botBox.w - 6, botBox.y + 17);
    if (nModes < CHART_MODES) {
      ctx.fillStyle = p.ink2;
      ctx.fillText(`▢ ${L.truncatedBarLegend}`, botBox.x + botBox.w - 6, botBox.y + 30);
    }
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
      label={`${L.label} ${L.describe(pluckFrac, nModes, model.e1Pct, model.c2Rel)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.8 : 1.35}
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
                background: 'var(--heat)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.pluckReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{pluckFrac.toFixed(2)}</b>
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
            {L.e1Readout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.e1Pct.toFixed(1)}</b>%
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
            {L.c2Readout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.c2Rel.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {PRESETS.map((pr) => (
              <Toggle
                key={pr.key}
                label={L.presetName[pr.key]}
                on={Math.abs(pluckFrac - pr.value) < 0.006}
                onChange={() => handlePluckChange(pr.value)}
                swatch="var(--heat)"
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
            label={L.pluckSlider}
            min={0.1}
            max={0.5}
            step={0.05}
            value={pluckFrac}
            format={(v) => v.toFixed(2)}
            onChange={handlePluckChange}
          />
          <Slider
            label={L.modesSlider}
            min={1}
            max={MAX_MODES}
            step={1}
            value={nModes}
            format={(v) => `${Math.round(v)}`}
            onChange={(v) => setNModes(cleanNModes(v, base.nModes))}
          />
        </>
      }
    />
  );
}
