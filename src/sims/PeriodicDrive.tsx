/**
 * Periodic non-sinusoidal drive on a harmonic resonator (lesson 3.1, figure fig-3-1b).
 *
 * Static computed figure (does not animate): redraws whenever wave, targetHarmonic, q, size, or theme changes.
 * Physical model: fundamental drive omega0 = 2 pi (1 cycle/unit), resonator m = 1, omega_nat = targetHarmonic * omega0,
 * k = omega_nat^2, b = omega_nat / Q. For 'sine', c_{+1} = -i/2, c_{-1} = +i/2 (pure sin(omega0 t)).
 * Left panel: drive harmonic bar spectrum |c_n| (n = 1..9, --cold) overlaid with normalized resonance magnification
 * curve |H(n omega0)| / |H(0)| (--hot) so the reader sees immediately which drive harmonics sit under the resonance peak.
 * Right panel: steady-state displacement x_ss(t) normalized by static 1/k (--hot) over 2 fundamental periods alongside
 * faint drive F(t) (--ink3).
 * Steps may set { wave, targetHarmonic, q }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  cAbs,
  partialSum,
  periodicDrivenCoefficients,
  sawtoothCoefficients,
  squareCoefficients,
} from '~/physics/fourier';
import type { Complex } from '~/physics/phasors';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type PeriodicDriveWave = 'square' | 'sine' | 'sawtooth';
export type PeriodicDriveTaskId = 'third-sings' | 'second-silent' | 'sine-silent';

export interface PeriodicDriveProps {
  id: string;
  lang: Lang;
  wave?: PeriodicDriveWave;
  targetHarmonic?: number;
  q?: number;
  tasks?: PeriodicDriveTaskId[];
}

const OMEGA0 = 2 * Math.PI;
const M = 1;
const N_DRIVE = 25;
const SPEC_MAX_N = 9;
const WAVES: readonly PeriodicDriveWave[] = ['square', 'sine', 'sawtooth'];

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanWave = (v: unknown, d: PeriodicDriveWave): PeriodicDriveWave =>
  v === 'square' || v === 'sine' || v === 'sawtooth' ? v : d;

const cleanTargetHarmonic = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 2) / 2, 1, 5) : d;

const cleanQ = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 3, 30) : d;

function sineCoefficients(nMax: number): Complex[] {
  const c: Complex[] = [];
  for (let n = -nMax; n <= nMax; n++) {
    if (n === 1) c.push({ re: 0, im: -0.5 });
    else if (n === -1) c.push({ re: 0, im: 0.5 });
    else c.push({ re: 0, im: 0 });
  }
  return c;
}

function getDriveCoefficients(wave: PeriodicDriveWave, nMax: number): Complex[] {
  switch (wave) {
    case 'square':
      return squareCoefficients(nMax);
    case 'sawtooth':
      return sawtoothCoefficients(nMax);
    case 'sine':
      return sineCoefficients(nMax);
  }
}

/** Normalized magnification |H(nu * omega0)| / |H(0)| for resonator tuned to targetHarmonic * omega0 with quality Q. */
function resonanceMagnification(nu: number, targetHarmonic: number, q: number): number {
  const r = nu / targetHarmonic;
  const re = 1 - r * r;
  const im = r / q;
  return 1 / Math.hypot(re, im);
}

const TEXT = {
  en: {
    task: {
      'third-sings': 'Drive with a square wave and tune the resonator to ω_nat / ω₀ = 3.0: the 3rd harmonic sits under the resonance peak and rings strongly at 3ω₀.',
      'second-silent': 'Keep the square wave and tune to ω_nat / ω₀ = 2.0: because even harmonics vanish, the resonator barely responds.',
      'sine-silent': 'Switch to a pure sine drive at ω_nat / ω₀ = 3.0: with no 3rd harmonic in the spectrum, the resonator stays quiet.',
    } satisfies Record<PeriodicDriveTaskId, string>,
    label: 'Live figure: drive harmonic spectrum |c_n| overlaid with the resonator magnification curve |H(nω₀)|/|H(0)| beside the steady-state displacement x_ss(t) over two fundamental periods.',
    waveName: {
      square: 'Square',
      sine: 'Sine',
      sawtooth: 'Sawtooth',
    } satisfies Record<PeriodicDriveWave, string>,
    targetSlider: 'resonator tuning ω_nat / ω₀',
    qSlider: 'quality factor Q',
    targetReadout: 'ω_nat / ω₀',
    peakReadout: 'peak k|x_ss|',
    qReadout: 'quality factor Q',
    specTitle: 'drive spectrum & resonance filter',
    timeTitle: 'steady-state response k·x_ss(t)',
    xAxisSpec: 'harmonic n = ω / ω₀',
    yAxisSpec: '|c_n|',
    yAxisMag: '|H|/|H(0)|',
    xAxisTime: 't / T',
    yAxisTime: 'k·x_ss(t), F(t)',
    barsLegend: '|c_n|',
    filterLegend: '|H|/|H(0)|',
    respLegend: 'k·x_ss(t)',
    driveLegend: 'F(t)',
    describe: (wave: PeriodicDriveWave, target: number, peakRatio: number, q: number) =>
      `${wave} drive with resonator at ${target.toFixed(1)}ω₀ (Q = ${q}): peak steady-state displacement ratio ${peakRatio.toFixed(2)}.`,
  },
  he: {
    task: {
      'third-sings': `הניעו בגל מרובע וכוונו את המהוד ל-${iso('ω_nat / ω₀ = 3.0')}: ההרמוני השלישי יושב תחת שיא התהודה ומתנודד בעוצמה בתדירות ${iso('3ω₀')}.`,
      'second-silent': `השאירו גל מרובע וכוונו ל-${iso('ω_nat / ω₀ = 2.0')}: מכיוון שההרמונים הזוגיים מתאפסים, המהוד כמעט אינו מגיב.`,
      'sine-silent': `עברו לאילוץ סינוס טהור ב-${iso('ω_nat / ω₀ = 3.0')}: בהיעדר הרמוני שלישי בספקטרום, המהוד נשאר שקט.`,
    } satisfies Record<PeriodicDriveTaskId, string>,
    label: 'איור חי: ספקטרום ההרמונים של הכוח המאולץ לצד עקומת התהודה של המהוד והעתק המצב המתמיד x_ss(t) לאורך שני מחזורי יסוד.',
    waveName: {
      square: 'מרובע',
      sine: 'סינוס',
      sawtooth: 'שן מסור',
    } satisfies Record<PeriodicDriveWave, string>,
    targetSlider: `כוונון המהוד ${iso('ω_nat / ω₀')}`,
    qSlider: `מקדם טיב ${iso('Q')}`,
    targetReadout: iso('ω_nat / ω₀'),
    peakReadout: `שיא ${iso('k|x_ss|')}`,
    qReadout: `מקדם טיב ${iso('Q')}`,
    specTitle: 'ספקטרום האילוץ ומסנן התהודה',
    timeTitle: `תגובת מצב מתמיד ${iso('k·x_ss(t)')}`,
    xAxisSpec: `הרמוני ${iso('n = ω / ω₀')}`,
    yAxisSpec: iso('|c_n|'),
    yAxisMag: iso('|H|/|H(0)|'),
    xAxisTime: iso('t / T'),
    yAxisTime: iso('k·x_ss(t), F(t)'),
    barsLegend: iso('|c_n|'),
    filterLegend: iso('|H|/|H(0)|'),
    respLegend: iso('k·x_ss(t)'),
    driveLegend: iso('F(t)'),
    describe: (wave: PeriodicDriveWave, target: number, peakRatio: number, q: number) => {
      const wName = wave === 'square' ? 'גל מרובע' : wave === 'sine' ? 'גל סינוס' : 'גל שן מסור';
      return `אילוץ ${wName} עם מהוד ב-${iso(`${target.toFixed(1)}ω₀`)} (מקדם טיב ${iso(`Q = ${q}`)}): משרעת שיא מנורמלת ${iso(peakRatio.toFixed(2))}.`;
    },
  },
} satisfies Record<Lang, unknown>;

export default function PeriodicDrive(props: PeriodicDriveProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    wave: cleanWave(props.wave, 'square'),
    targetHarmonic: cleanTargetHarmonic(props.targetHarmonic, 3),
    q: cleanQ(props.q, 15),
  };

  const [wave, setWave] = useState<PeriodicDriveWave>(base.wave);
  const [targetHarmonic, setTargetHarmonic] = useState(base.targetHarmonic);
  const [q, setQ] = useState(base.q);
  const [live, setLive] = useState('');

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.wave === 'string') setWave(cleanWave(st.wave, base.wave));
        if (typeof st.targetHarmonic === 'number')
          setTargetHarmonic(cleanTargetHarmonic(st.targetHarmonic, base.targetHarmonic));
        if (typeof st.q === 'number') setQ(cleanQ(st.q, base.q));
      }),
    [props.id],
  );

  const { forceCoeffs, respCoeffs, stiffness, peakDispRatio } = useMemo(() => {
    const fCoeffs = getDriveCoefficients(wave, N_DRIVE);
    const omegaNat = targetHarmonic * OMEGA0;
    const k = omegaNat * omegaNat;
    const b = omegaNat / q;
    const rCoeffs = periodicDrivenCoefficients(fCoeffs, OMEGA0, M, k, b);

    const samples = 1000;
    let maxAbsX = 0;
    for (let i = 0; i < samples; i++) {
      const val = Math.abs(partialSum(rCoeffs, OMEGA0, i / samples));
      if (val > maxAbsX) maxAbsX = val;
    }

    return {
      forceCoeffs: fCoeffs,
      respCoeffs: rCoeffs,
      stiffness: k,
      peakDispRatio: maxAbsX * k,
    };
  }, [wave, targetHarmonic, q]);

  useEffect(() => {
    setLive(L.describe(wave, targetHarmonic, peakDispRatio, q));
    const t = props.tasks;
    if (t?.includes('third-sings') && wave === 'square' && Math.abs(targetHarmonic - 3) < 0.1)
      markTask(`${props.id}:third-sings`);
    if (t?.includes('second-silent') && wave === 'square' && Math.abs(targetHarmonic - 2) < 0.1)
      markTask(`${props.id}:second-silent`);
    if (t?.includes('sine-silent') && wave === 'sine' && Math.abs(targetHarmonic - 3) < 0.1)
      markTask(`${props.id}:sine-silent`);
  }, [wave, targetHarmonic, q, peakDispRatio]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const stacked = narrow || vw.w < 520;

    let leftBox: { x: number; y: number; w: number; h: number };
    let rightBox: { x: number; y: number; w: number; h: number };

    if (!stacked) {
      const splitX = vw.w * 0.5;
      leftBox = insetBox({ x: 0, y: 12, w: splitX, h: vw.h - 12 }, { l: 46, r: 34, t: 20, b: 44 });
      rightBox = insetBox({ x: splitX, y: 12, w: vw.w - splitX, h: vw.h - 12 }, { l: 50, r: 16, t: 20, b: 44 });
    } else {
      const topH = vw.h * 0.5;
      leftBox = insetBox({ x: 0, y: 10, w: vw.w, h: topH - 10 }, { l: 46, r: 34, t: 20, b: 42 });
      rightBox = insetBox({ x: 0, y: topH + 6, w: vw.w, h: vw.h - topH - 6 }, { l: 48, r: 16, t: 20, b: 42 });
    }

    // --- Left panel: drive bar spectrum |c_n| (n = 1..9, --cold) + resonance curve |H(n omega0)|/|H(0)| (--hot) ---
    const specPlot = makePlot(
      leftBox,
      {
        min: 0.4,
        max: SPEC_MAX_N + 0.6,
        ticks: [1, 2, 3, 4, 5, 6, 7, 8, 9],
        format: (v) => String(Math.round(v)),
        label: L.xAxisSpec,
      },
      {
        min: 0,
        max: 0.72,
        ticks: [0, 0.2, 0.4, 0.6],
        format: (v) => v.toFixed(1),
        label: L.yAxisSpec,
      },
    );
    drawAxes(ctx, specPlot, p, { dir });

    // Panel title
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.specTitle, leftBox.x + leftBox.w / 2, leftBox.y - 19);
    ctx.restore();

    // Vertical dashed guide at resonator natural frequency n = targetHarmonic
    const txNat = specPlot.px(targetHarmonic);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.hot, 0.45);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(txNat, leftBox.y);
    ctx.lineTo(txNat, leftBox.y + leftBox.h);
    ctx.stroke();
    ctx.restore();

    // Right-hand y-axis scale for |H(n omega0)| / |H(0)| (peak = Q)
    const magMax = Math.max(q * 1.16, 4);
    const magPlot = makePlot(
      leftBox,
      { min: 0.4, max: SPEC_MAX_N + 0.6 },
      { min: 0, max: magMax },
    );

    // Draw subtle right-hand axis line & ticks for |H|/|H(0)| in --hot
    ctx.save();
    ctx.strokeStyle = withAlpha(p.hot, 0.5);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(leftBox.x + leftBox.w, leftBox.y);
    ctx.lineTo(leftBox.x + leftBox.w, leftBox.y + leftBox.h);
    ctx.stroke();

    ctx.font = `10px ${p.fontUi}`;
    ctx.fillStyle = p.hot;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const magTicks = [0, Math.round(q / 2), q];
    for (const mv of magTicks) {
      const sy = magPlot.py(mv);
      ctx.beginPath();
      ctx.moveTo(leftBox.x + leftBox.w, sy);
      ctx.lineTo(leftBox.x + leftBox.w + 4, sy);
      ctx.stroke();
      ctx.fillText(String(mv), leftBox.x + leftBox.w + 6, sy);
    }
    ctx.restore();

    // Translucent fill under resonance curve
    ctx.save();
    ctx.beginPath();
    ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
    ctx.clip();
    const curvePts = 320;
    ctx.beginPath();
    ctx.moveTo(magPlot.px(0.4), magPlot.py(0));
    for (let i = 0; i <= curvePts; i++) {
      const nu = 0.4 + ((SPEC_MAX_N + 0.6 - 0.4) * i) / curvePts;
      const mag = resonanceMagnification(nu, targetHarmonic, q);
      ctx.lineTo(magPlot.px(nu), magPlot.py(mag));
    }
    ctx.lineTo(magPlot.px(SPEC_MAX_N + 0.6), magPlot.py(0));
    ctx.closePath();
    ctx.fillStyle = withAlpha(p.hot, 0.12);
    ctx.fill();
    ctx.restore();

    // Resonance magnification curve |H(n omega0)| / |H(0)| in --hot
    drawCurve(ctx, magPlot, (nu) => resonanceMagnification(nu, targetHarmonic, q), {
      color: p.hot,
      width: 2.2,
      samples: 360,
    });

    // Drive harmonic bars |c_n| for n = 1..9 in --cold
    const barW = Math.min(18, Math.max(6, (leftBox.w / (SPEC_MAX_N + 1)) * 0.46));
    const yBase = specPlot.py(0);
    const center = (forceCoeffs.length - 1) >> 1;

    ctx.save();
    ctx.beginPath();
    ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
    ctx.clip();
    for (let n = 1; n <= SPEC_MAX_N; n++) {
      const mag = cAbs(forceCoeffs[center + n]);
      const sx = specPlot.px(n);
      if (mag < 1e-6) {
        // Subtle hollow tick on axis to show absent harmonic (e.g. even harmonics of square wave)
        ctx.strokeStyle = withAlpha(p.ink2, 0.45);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(sx, yBase - 3, 2.4, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }
      const sy = specPlot.py(mag);
      const h = Math.max(2, yBase - sy);
      const hitResonance = Math.abs(n - targetHarmonic) < 0.25;

      ctx.fillStyle = hitResonance ? p.cold : withAlpha(p.cold, 0.8);
      ctx.fillRect(sx - barW / 2, sy, barW, h);

      if (hitResonance) {
        ctx.strokeStyle = p.hot;
        ctx.lineWidth = 1.8;
        ctx.strokeRect(sx - barW / 2, sy, barW, h);
      }

      ctx.fillStyle = p.cold;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Legend inside top-right of left panel
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const lx1 = leftBox.x + leftBox.w - 6;
    ctx.fillStyle = p.cold;
    ctx.fillText(`▮ ${L.barsLegend}`, lx1, leftBox.y + 6);
    ctx.fillStyle = p.hot;
    ctx.fillText(`— ${L.filterLegend}`, lx1, leftBox.y + 20);
    ctx.restore();

    // --- Right panel: steady-state k * x_ss(t) (--hot) & faint drive F(t) (--ink3) over 2 periods ---
    // Keep a steady floor linked to Q so off-resonance / missing-harmonic cases look visibly tiny next to resonance!
    const yLim = Math.max(3, Math.ceil(Math.max(q * 0.56, peakDispRatio * 1.15)));
    const yTickStep = yLim <= 5 ? 2 : yLim <= 12 ? 4 : yLim <= 22 ? 10 : 15;
    const yTicks: number[] = [0];
    for (let v = yTickStep; v <= yLim; v += yTickStep) {
      yTicks.push(v, -v);
    }
    yTicks.sort((a, b) => a - b);

    const timePlot = makePlot(
      rightBox,
      { min: 0, max: 2, ticks: [0, 0.5, 1, 1.5, 2], label: L.xAxisTime },
      {
        min: -yLim,
        max: yLim,
        ticks: yTicks,
        format: (v) => String(Math.round(v)),
        label: L.yAxisTime,
      },
    );
    drawAxes(ctx, timePlot, p, { dir });

    // Panel title
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.timeTitle, rightBox.x + rightBox.w / 2, rightBox.y - 19);
    ctx.restore();

    // Zero equilibrium line
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rightBox.x, timePlot.py(0));
    ctx.lineTo(rightBox.x + rightBox.w, timePlot.py(0));
    ctx.stroke();
    ctx.restore();

    // Faint drive F(t) in --ink3
    drawCurve(ctx, timePlot, (u) => partialSum(forceCoeffs, OMEGA0, u), {
      color: p.ink3,
      width: 1.4,
      dash: [4, 3],
      samples: 420,
    });

    // Steady-state normalized displacement k * x_ss(t) = x_ss(t) / (1/k) in --hot
    drawCurve(ctx, timePlot, (u) => stiffness * partialSum(respCoeffs, OMEGA0, u), {
      color: p.hot,
      width: 2.3,
      samples: 520,
    });

    // Legend inside top-right of right panel
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    const lx2 = rightBox.x + rightBox.w - 6;
    ctx.fillStyle = p.hot;
    ctx.fillText(`— ${L.respLegend}`, lx2, rightBox.y + 6);
    ctx.fillStyle = p.ink3;
    ctx.fillText(`--- ${L.driveLegend}`, lx2, rightBox.y + 20);
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [wave, targetHarmonic, q, narrow, props.lang]);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(wave, targetHarmonic, peakDispRatio, q)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.86 : 1.95}
      live={live}
      tasks={tasks}
      onReset={() => {
        setWave(base.wave);
        setTargetHarmonic(base.targetHarmonic);
        setQ(base.q);
      }}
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
            {L.targetReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{targetHarmonic.toFixed(1)}</b>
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
                background: 'var(--hot)',
                marginInlineEnd: '0.35em',
              }}
              aria-hidden="true"
            />
            {L.peakReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{peakDispRatio.toFixed(2)}</b>
            </bdi>
          </span>
          <span>
            {L.qReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{String(Math.round(q))}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {WAVES.map((w) => (
              <Toggle
                key={w}
                label={L.waveName[w]}
                on={wave === w}
                onChange={() => setWave(w)}
                swatch={wave === w ? 'var(--cold)' : undefined}
              />
            ))}
          </div>
          <Slider
            label={L.targetSlider}
            min={1}
            max={5}
            step={0.5}
            value={targetHarmonic}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setTargetHarmonic(cleanTargetHarmonic(v, base.targetHarmonic))}
          />
          <Slider
            label={L.qSlider}
            min={3}
            max={30}
            step={1}
            value={q}
            format={(v) => String(Math.round(v))}
            onChange={(v) => setQ(cleanQ(v, base.q))}
          />
        </>
      }
    />
  );
}
