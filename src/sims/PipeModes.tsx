/**
 * Normal modes of a pipe (lesson 12.1, figure fig-12-1b): parcels oscillating along the axis of a pipe
 * of length L = 0.50 m and radius a = 0.020 m in mode n, above the displacement and pressure standing
 * waves (a quarter wavelength apart) with nodes and antinodes marked. An open end is a pressure node
 * (displacement antinode); a closed end is a displacement node (pressure antinode).
 *
 * Frequencies come from pipeFrequencies; mode shapes from pipeModeShape on the effective length
 * L + (open ends) x 0.6133 a when the end-correction toggle is on, so the shapes then reach slightly
 * beyond each open end.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  MEDIA,
  effectiveLength,
  endCorrection,
  mediumSpeed,
  pipeFrequencies,
  pipeModeShape,
  type PipeEnds,
} from '~/physics/acoustics';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, makePlot, type Plot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type PipeModesTaskId = 'open-open-pipe' | 'stopped-pipe' | 'helium-pipe' | 'end-correction';
type Gas = 'air' | 'helium';

export interface PipeModesProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  ends?: PipeEnds;
  mode?: number;
  gas?: Gas;
  endCorrection?: boolean;
  tasks?: PipeModesTaskId[];
}

const DEFAULT_FIG_ID = 'fig-12-1b';
const L_PIPE = 0.5; // m
const RADIUS = 0.02; // m
const N_MAX = 5;
const ENDS: readonly PipeEnds[] = ['open-open', 'open-closed', 'closed-closed'];
const GASES: readonly Gas[] = ['air', 'helium'];
const X_MIN = -0.07;
const X_MAX = L_PIPE + 0.07;

const STEP_PRESETS: Record<string, { ends: PipeEnds; mode: number; gas: Gas; endCorrection: boolean }> = {
  'open-open-pipe': { ends: 'open-open', mode: 1, gas: 'air', endCorrection: false },
  'stopped-pipe': { ends: 'open-closed', mode: 2, gas: 'air', endCorrection: false },
  'helium-pipe': { ends: 'open-open', mode: 1, gas: 'helium', endCorrection: false },
  'end-correction': { ends: 'open-open', mode: 1, gas: 'air', endCorrection: true },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanEnds = (v: unknown, d: PipeEnds): PipeEnds =>
  v === 'open-open' || v === 'open-closed' || v === 'closed-closed' ? v : d;
const cleanGas = (v: unknown, d: Gas): Gas => (v === 'air' || v === 'helium' ? v : d);
const cleanMode = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 1, N_MAX) : d;

const TEXT = {
  en: {
    task: {
      'open-open-pipe':
        'Open–open pipe, air, n = 1: f₁ = 343.20 Hz and λ = 1.000 m, so the pipe holds half a wavelength; the pressure nodes sit at both open ends.',
      'stopped-pipe':
        'Open–closed pipe, n = 2: the second mode is the third harmonic, f = 514.81 Hz = 3.00 f₁ with f₁ = 171.60 Hz; only odd harmonics exist.',
      'helium-pipe': 'Fill the open–open pipe with helium: every frequency scales with c, so f₁ rises to 1007.43 Hz.',
      'end-correction':
        'Switch the end correction on for the open–open pipe: each open end adds 0.6133 a = 12.3 mm, so L_eff = 0.5245 m and f₁ falls to 327.15 Hz.',
    } satisfies Record<PipeModesTaskId, string>,
    label:
      'Live figure: parcels oscillating in a pipe in mode n, above the displacement and pressure standing waves with nodes and antinodes marked.',
    endsName: { 'open-open': 'Open–open', 'open-closed': 'Open–closed', 'closed-closed': 'Closed–closed' } satisfies Record<
      PipeEnds,
      string
    >,
    gasName: { air: 'Air', helium: 'Helium' } satisfies Record<Gas, string>,
    modeSlider: 'mode n',
    correctionToggle: 'End correction',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    fReadout: 'frequency fₙ (Hz)',
    lambdaReadout: 'wavelength λₙ (m)',
    ratioReadout: 'harmonic number fₙ/f₁',
    f1Readout: 'fundamental f₁ (Hz)',
    xAxis: 'position x (m)',
    traceXi: 'ξ displacement',
    traceP: 'p pressure',
    openEnd: 'OPEN: p node',
    closedEnd: 'CLOSED: ξ node, p antinode',
    nodeLegend: '○ node',
    antinodeLegend: '↕ antinode',
    describe: (ends: string, n: number, f: number, lambda: number, ratio: number) =>
      `${ends} pipe, mode ${n}: frequency ${f.toFixed(2)} Hz, wavelength ${lambda.toFixed(3)} m, harmonic number ${ratio.toFixed(2)}.`,
    title: (ends: string, gas: string, n: number, f: number, lEff: number) =>
      `${ends} pipe, ${gas}, n = ${n}, f = ${f.toFixed(2)} Hz, L_eff = ${lEff.toFixed(4)} m`,
  },
  he: {
    task: {
      'open-open-pipe': `צינור פתוח–פתוח, אוויר, ${iso('n = 1')}: ${iso('f₁ = 343.20 Hz')} ו־${iso('λ = 1.000 m')}, כלומר הצינור מכיל חצי אורך גל; נקודות הצומת של הלחץ נמצאות בשני הקצוות הפתוחים.`,
      'stopped-pipe': `צינור פתוח–סגור, ${iso('n = 2')}: האופן השני הוא ההרמוניה השלישית, ${iso('f = 514.81 Hz = 3.00 f₁')} כש־${iso('f₁ = 171.60 Hz')}; קיימות רק הרמוניות אי־זוגיות.`,
      'helium-pipe': `מלאו את הצינור הפתוח–פתוח בהליום: כל התדירויות גדלות ביחס ישר ל־${iso('c')}, ולכן ${iso('f₁')} עולה ל־${iso('1007.43 Hz')}.`,
      'end-correction': `הפעילו את תיקון הקצה בצינור הפתוח–פתוח: כל קצה פתוח מוסיף ${iso('0.6133 a = 12.3 mm')}, ולכן ${iso('L_eff = 0.5245 m')} ו־${iso('f₁')} יורדת ל־${iso('327.15 Hz')}.`,
    } satisfies Record<PipeModesTaskId, string>,
    label:
      `איור חי: חלקיקים המתנודדים בצינור באופן ${iso('n')}, מעל גלים עומדים של העתק ולחץ עם נקודות הצומת והבטנים מסומנים.`,
    endsName: { 'open-open': 'פתוח–פתוח', 'open-closed': 'פתוח–סגור', 'closed-closed': 'סגור–סגור' } satisfies Record<
      PipeEnds,
      string
    >,
    gasName: { air: 'אוויר', helium: 'הליום' } satisfies Record<Gas, string>,
    modeSlider: `אופן ${iso('n')}`,
    correctionToggle: 'תיקון קצה',
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    fReadout: `תדירות ${iso('fₙ (Hz)')}`,
    lambdaReadout: `אורך גל ${iso('λₙ (m)')}`,
    ratioReadout: `מספר ההרמוניה ${iso('fₙ/f₁')}`,
    f1Readout: `תדירות יסוד ${iso('f₁ (Hz)')}`,
    xAxis: `מקום ${iso('x (m)')}`,
    traceXi: `העתק ${iso('ξ')}`,
    traceP: `לחץ ${iso('p')}`,
    openEnd: `פתוח: צומת ${iso('p')}`,
    closedEnd: `סגור: צומת ${iso('ξ')}, בטן ${iso('p')}`,
    nodeLegend: '○ צומת',
    antinodeLegend: '↕ בטן',
    describe: (ends: string, n: number, f: number, lambda: number, ratio: number) =>
      `צינור ${ends}, אופן ${iso(`n = ${n}`)}: תדירות ${iso(`${f.toFixed(2)} Hz`)}, אורך גל ${iso(`${lambda.toFixed(3)} m`)}, מספר הרמוניה ${iso(ratio.toFixed(2))}.`,
    title: (ends: string, gas: string, n: number, f: number, lEff: number) =>
      `צינור ${ends}, ${gas}, ${iso(`n = ${n}`)}, ${iso(`f = ${f.toFixed(2)} Hz`)}, ${iso(`L_eff = ${lEff.toFixed(4)} m`)}`,
  },
} satisfies Record<Lang, unknown>;

/** Positions x' in [0, length] where k x' = a + m pi. */
const profilePoints = (k: number, a: number, length: number): number[] => {
  const out: number[] = [];
  for (let m = 0; ; m++) {
    const x = (a + m * Math.PI) / k;
    if (x > length + 1e-9) break;
    if (x >= -1e-9) out.push(x);
  }
  return out;
};

export default function PipeModes(props: PipeModesProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    ends: cleanEnds(props.ends, 'open-open'),
    mode: cleanMode(props.mode, 1),
    gas: cleanGas(props.gas, 'air'),
    endCorrection: props.endCorrection === true,
  };

  const [ends, setEnds] = useState<PipeEnds>(base.ends);
  const [mode, setMode] = useState<number>(base.mode);
  const [gas, setGas] = useState<Gas>(base.gas);
  const [correct, setCorrect] = useState<boolean>(base.endCorrection);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is PipeModesTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextEnds = st.ends !== undefined ? cleanEnds(st.ends, base.ends) : preset?.ends;
        const nextMode = st.mode !== undefined ? cleanMode(st.mode, base.mode) : preset?.mode;
        const nextGas = st.gas !== undefined ? cleanGas(st.gas, base.gas) : preset?.gas;
        const nextCorrect = typeof st.endCorrection === 'boolean' ? st.endCorrection : preset?.endCorrection;
        if (nextEnds !== undefined) setEnds(nextEnds);
        if (nextMode !== undefined) setMode(nextMode);
        if (nextGas !== undefined) setGas(nextGas);
        if (nextCorrect !== undefined) setCorrect(nextCorrect);
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  const model = useMemo(() => {
    const c = mediumSpeed(MEDIA[gas]);
    const radius = correct ? RADIUS : 0;
    const freqs = pipeFrequencies(ends, L_PIPE, c, N_MAX, radius);
    const fn = freqs[mode - 1];
    const f1 = freqs[0];
    const lEff = effectiveLength(ends, L_PIPE, radius);
    const delta = endCorrection(radius);
    const openLeft = ends !== 'closed-closed';
    const openRight = ends === 'open-open';
    // the shape coordinate x' starts at the open end (open-closed) or at the left end; the correction pushes it out by delta
    const offset = openLeft ? delta : 0;
    const k = (2 * Math.PI * fn) / c;
    const aXi = ends === 'closed-closed' ? Math.PI / 2 : 0;
    const aP = ends === 'closed-closed' ? 0 : Math.PI / 2;
    return {
      c,
      fn,
      f1,
      lambda: c / fn,
      ratio: fn / f1,
      lEff,
      offset,
      k,
      openLeft,
      openRight,
      xiAntinodes: profilePoints(k, aXi, lEff),
      xiNodes: profilePoints(k, aXi - Math.PI / 2, lEff),
      pAntinodes: profilePoints(k, aP, lEff),
      pNodes: profilePoints(k, aP - Math.PI / 2, lEff),
    };
  }, [ends, mode, gas, correct]);

  useEffect(() => {
    setLive(L.describe(L.endsName[ends], mode, model.fn, model.lambda, model.ratio));
    const t = props.tasks;
    if (t?.includes('open-open-pipe') && ends === 'open-open' && gas === 'air' && !correct) {
      markTask(`${figId}:open-open-pipe`);
    }
    if (t?.includes('stopped-pipe') && ends === 'open-closed' && mode === 2 && gas === 'air' && !correct) {
      markTask(`${figId}:stopped-pipe`);
    }
    if (t?.includes('helium-pipe') && ends === 'open-open' && gas === 'helium') {
      markTask(`${figId}:helium-pipe`);
    }
    if (t?.includes('end-correction') && ends === 'open-open' && gas === 'air' && correct) {
      markTask(`${figId}:end-correction`);
    }
  }, [ends, mode, gas, correct, model.fn, model.lambda, model.ratio, figId, props.lang]);

  const handleReset = () => {
    setEnds(base.ends);
    setMode(base.mode);
    setGas(base.gas);
    setCorrect(base.endCorrection);
    setPlaying(true);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    const visFreq = clamp((0.3 * model.fn) / 343.2, 0.15, 1.2);
    const phase = 2 * Math.PI * visFreq * t;
    const cosPhase = Math.cos(phase);
    const ampVis = Math.min(0.06, 0.6 / model.k); // displacement amplitude [m] of the picture
    const leftPad = narrow ? 40 : 54;
    const boxX = leftPad;
    const boxW = Math.max(40, vw.w - leftPad - 16);
    const pipeY = 66; // end labels sit above the pipe, clear of the figure toolbar
    const pipeH = Math.max(46, vw.h * 0.2);
    const axisH = 44;
    const gap = 10;
    const tracesTop = pipeY + pipeH + 22;
    const th = Math.max(36, (vw.h - axisH - tracesTop - gap) / 2);
    const xAxis = {
      min: X_MIN,
      max: X_MAX,
      ticks: [0, 0.1, 0.2, 0.3, 0.4, 0.5],
      format: (v: number) => (Math.abs(v) < 1e-9 ? '0' : v.toFixed(1)),
    };
    const yAxis = { min: -1.35, max: 1.35, ticks: [-1, 0, 1], format: (v: number) => String(v) };
    const xiPlot = makePlot({ x: boxX, y: tracesTop, w: boxW, h: th }, xAxis, yAxis);
    const pPlot = makePlot({ x: boxX, y: tracesTop + th + gap, w: boxW, h: th }, { ...xAxis, label: L.xAxis }, yAxis);
    const px = pPlot.px;
    const x0 = px(0);
    const x1 = px(L_PIPE);

    // title
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.title(L.endsName[ends], L.gasName[gas], mode, model.fn, model.lEff), 12, 9, Math.max(80, vw.w - 100));
    ctx.restore();

    // end-condition labels
    ctx.save();
    ctx.font = `600 ${narrow ? 9 : 10}px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.heat;
    ctx.textAlign = 'left';
    const half = Math.max(60, (boxW - 8) / 2);
    ctx.fillText(model.openLeft ? L.openEnd : L.closedEnd, x0 - 4, pipeY - 6, half);
    ctx.textAlign = 'right';
    ctx.fillText(model.openRight ? L.openEnd : L.closedEnd, x1 + 4, pipeY - 6, half);
    ctx.restore();

    // pipe interior: parcels shaded by density
    const cols = narrow ? 26 : 40;
    const rows = 4;
    const lag = Array.from({ length: cols }, (_, j) => ((j + 0.5) / cols) * L_PIPE);
    const shape = lag.map((x) => pipeModeShape(ends, mode, model.lEff, x + model.offset));
    const disp = lag.map((x, j) => x + ampVis * shape[j].xi * cosPhase);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 - 0.07 * (x1 - x0), pipeY - 2, x1 - x0 + 0.14 * (x1 - x0), pipeH + 4);
    ctx.clip();
    const cellW = L_PIPE / cols;
    for (let j = 0; j < cols; j++) {
      const l = j === 0 ? disp[0] - cellW / 2 : (disp[j - 1] + disp[j]) / 2;
      const r = j === cols - 1 ? disp[j] + cellW / 2 : (disp[j] + disp[j + 1]) / 2;
      const f = shape[j].p * cosPhase; // density fraction as a share of its amplitude
      ctx.fillStyle = withAlpha(f >= 0 ? p.heat : p.cold, 0.6 * Math.abs(f));
      ctx.fillRect(px(l), pipeY, Math.max(1, px(r) - px(l)), pipeH);
    }
    const dotR = narrow ? 1.7 : 2.2;
    for (let j = 0; j < cols; j++) {
      for (let r = 0; r < rows; r++) {
        ctx.fillStyle = withAlpha(p.ink, 0.85);
        ctx.beginPath();
        ctx.arc(px(disp[j]), pipeY + ((r + 0.5) / rows) * pipeH, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // pipe walls: solid for the tube, hatched wall at a closed end, dashed opening at an open end
    ctx.save();
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x0, pipeY);
    ctx.lineTo(x1, pipeY);
    ctx.moveTo(x0, pipeY + pipeH);
    ctx.lineTo(x1, pipeY + pipeH);
    ctx.stroke();
    const endLine = (x: number, open: boolean, outward: number) => {
      if (open) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = withAlpha(p.ink2, 0.8);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x, pipeY);
        ctx.lineTo(x, pipeY + pipeH);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(x, pipeY - 1);
        ctx.lineTo(x, pipeY + pipeH + 1);
        ctx.stroke();
        ctx.strokeStyle = withAlpha(p.ink2, 0.7);
        ctx.lineWidth = 1.1;
        for (let hy = pipeY + 4; hy < pipeY + pipeH; hy += 8) {
          ctx.beginPath();
          ctx.moveTo(x, hy);
          ctx.lineTo(x + outward * 6, hy - 5);
          ctx.stroke();
        }
        ctx.strokeStyle = p.ink;
      }
    };
    endLine(x0, model.openLeft, -1);
    endLine(x1, model.openRight, 1);
    ctx.restore();

    // axes for the two standing-wave panels
    drawAxes(ctx, xiPlot, p, { dir });
    drawAxes(ctx, pPlot, p, { dir });

    // pipe extent guides through both panels
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.5);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 4]);
    for (const x of [x0, x1]) {
      ctx.beginPath();
      ctx.moveTo(x, xiPlot.box.y);
      ctx.lineTo(x, pPlot.box.y + pPlot.box.h);
      ctx.stroke();
    }
    ctx.restore();

    const panels: Array<{
      plot: Plot;
      f: (x: number) => number;
      color: string;
      name: string;
      nodes: number[];
      antinodes: number[];
    }> = [
      {
        plot: xiPlot,
        f: (x) => pipeModeShape(ends, mode, model.lEff, x + model.offset).xi,
        color: p.cold,
        name: L.traceXi,
        nodes: model.xiNodes,
        antinodes: model.xiAntinodes,
      },
      {
        plot: pPlot,
        f: (x) => pipeModeShape(ends, mode, model.lEff, x + model.offset).p,
        color: p.heat,
        name: L.traceP,
        nodes: model.pNodes,
        antinodes: model.pAntinodes,
      },
    ];
    const xLo = -model.offset;
    const xHi = model.lEff - model.offset;
    for (const pn of panels) {
      const y0 = pn.plot.py(0);
      // dashed envelope
      ctx.save();
      ctx.beginPath();
      ctx.rect(pn.plot.box.x, pn.plot.box.y - 2, pn.plot.box.w, pn.plot.box.h + 4);
      ctx.clip();
      ctx.strokeStyle = withAlpha(p.ink2, 0.4);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 4]);
      for (const sign of [1, -1]) {
        ctx.beginPath();
        ctx.moveTo(pn.plot.px(xLo), pn.plot.py(sign));
        ctx.lineTo(pn.plot.px(xHi), pn.plot.py(sign));
        ctx.stroke();
      }
      ctx.restore();
      // live standing wave over the (effective) pipe
      ctx.save();
      ctx.beginPath();
      ctx.rect(pn.plot.px(xLo), pn.plot.box.y - 2, pn.plot.px(xHi) - pn.plot.px(xLo), pn.plot.box.h + 4);
      ctx.clip();
      drawCurve(ctx, pn.plot, (x) => (x >= xLo && x <= xHi ? pn.f(x) * cosPhase : NaN), {
        color: pn.color,
        width: 2.6,
        samples: 240,
      });
      ctx.restore();
      // antinode arrows and node rings
      for (const xa of pn.antinodes) {
        const sx = pn.plot.px(xa - model.offset);
        arrow(ctx, sx, pn.plot.py(0.12), sx, pn.plot.py(0.62), { color: withAlpha(p.ink2, 0.5), width: 1.2, head: 4.5 });
        arrow(ctx, sx, pn.plot.py(-0.12), sx, pn.plot.py(-0.62), { color: withAlpha(p.ink2, 0.5), width: 1.2, head: 4.5 });
      }
      for (const xn of pn.nodes) {
        ctx.save();
        ctx.fillStyle = p.paper;
        ctx.strokeStyle = p.work;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(pn.plot.px(xn - model.offset), y0, 4.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.fillStyle = pn.color;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(pn.name, pn.plot.box.x + 5, pn.plot.box.y + 2, pn.plot.box.w * 0.4);
      ctx.fillStyle = p.work;
      ctx.textAlign = 'right';
      ctx.fillText(`${L.nodeLegend}   ${L.antinodeLegend}`, pn.plot.box.x + pn.plot.box.w - 5, pn.plot.box.y + 2, pn.plot.box.w * 0.4);
      ctx.restore();
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: playing });
  useEffect(invalidate, [model, ends, playing, narrow, props.lang]);

  const swatch = (color: string) => (
    <span
      class="swatch"
      style={{
        display: 'inline-block',
        width: '0.7em',
        height: '0.7em',
        borderRadius: '50%',
        background: color,
        marginInlineEnd: '0.35em',
      }}
      aria-hidden="true"
    />
  );

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(L.endsName[ends], mode, model.fn, model.lambda, model.ratio)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.95 : 1.45}
      live={live}
      tasks={tasks}
      onReset={handleReset}
      readout={
        <div class="gas-readout">
          <span>
            {swatch('var(--cold)')}
            {L.fReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.fn.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {swatch('var(--heat)')}
            {L.lambdaReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.lambda.toFixed(3)}</b>
            </bdi>
          </span>
          <span>
            {swatch('var(--work)')}
            {L.ratioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.ratio.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {swatch('var(--cold)')}
            {L.f1Readout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.f1.toFixed(2)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {ENDS.map((e) => (
              <Toggle
                key={e}
                label={L.endsName[e]}
                on={ends === e}
                onChange={() => setEnds(e)}
                swatch={e === 'open-open' ? 'var(--cold)' : e === 'open-closed' ? 'var(--heat)' : 'var(--work)'}
              />
            ))}
          </div>
          <div class="group">
            {GASES.map((g) => (
              <Toggle key={g} label={L.gasName[g]} on={gas === g} onChange={() => setGas(g)} />
            ))}
            <Toggle label={L.correctionToggle} on={correct} onChange={setCorrect} swatch="var(--work)" />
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
            max={N_MAX}
            step={1}
            value={mode}
            format={(v) => `${Math.round(v)}`}
            onChange={(v) => setMode(cleanMode(v, base.mode))}
          />
        </>
      }
    />
  );
}
