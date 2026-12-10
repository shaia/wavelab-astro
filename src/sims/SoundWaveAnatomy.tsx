/**
 * Anatomy of a travelling sound wave (lesson 12.1, figure fig-12-1a): a field of gas parcels (or rod
 * slices) displaced by an exaggerated xi(x, t) and shaded by density, above three aligned traces of
 * displacement xi, particle velocity u and acoustic pressure p. Pressure peaks where xi crosses zero
 * going down in x (compression), a quarter wavelength ahead of the displacement crest.
 *
 * Every number comes from ~/physics/acoustics: c = sqrt(B / rho) (adiabatic, or Newton's isothermal for
 * gases), Z = rho c, p0 from the sound pressure level, xi0 = p0 / (rho c omega). The picture itself uses
 * an exaggerated displacement amplitude (12 % of a wavelength) so the compressions are visible.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  MEDIA,
  acousticImpedance,
  displacementAmplitude,
  mediumSpeed,
  pRmsFromLevel,
  travellingSound,
  type MediumId,
} from '~/physics/acoustics';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, makePlot, type Plot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type SoundWaveAnatomyTaskId = 'compressions' | 'newton-vs-laplace' | 'media-tour' | 'threshold-of-hearing';

export interface SoundWaveAnatomyProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  medium?: MediumId;
  /** Hz */
  frequency?: number;
  /** dB SPL */
  level?: number;
  /** Newton's isothermal assumption (gases only) */
  isothermal?: boolean;
  tasks?: SoundWaveAnatomyTaskId[];
}

const DEFAULT_FIG_ID = 'fig-12-1a';
const MEDIA_IDS: readonly MediumId[] = ['air', 'helium', 'water', 'steel'];
const F_MIN = 100;
const F_MAX = 5000;
const LEVEL_MAX = 130;
/** visible displacement amplitude as a fraction of the wavelength (strain amplitude 2 pi A = 0.75) */
const A_VIS = 0.12;
/** wall seconds per visual wave period */
const T_VIS = 5;
const SPAN = 2; // wavelengths drawn

const STEP_PRESETS: Record<string, { medium: MediumId; frequency: number; level: number; isothermal: boolean }> = {
  compressions: { medium: 'air', frequency: 1000, level: 94, isothermal: false },
  'newton-vs-laplace': { medium: 'air', frequency: 1000, level: 94, isothermal: true },
  'media-tour': { medium: 'helium', frequency: 1000, level: 94, isothermal: false },
  'threshold-of-hearing': { medium: 'air', frequency: 1000, level: 0, isothermal: false },
};

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanMedium = (v: unknown, d: MediumId): MediumId =>
  v === 'air' || v === 'helium' || v === 'water' || v === 'steel' ? v : d;
const cleanFrequency = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), F_MIN, F_MAX) : d;
const cleanLevel = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 0, LEVEL_MAX) : d;

/** Plain decimal with `sig` significant figures: never an exponent, never a thousands separator. */
const plain = (x: number, sig = 3): string => {
  if (!(x > 0) || !Number.isFinite(x)) return '0';
  return x.toFixed(Math.max(0, sig - 1 - Math.floor(Math.log10(x))));
};

const TEXT = {
  en: {
    task: {
      compressions:
        'Choose air at 1 kHz and 94 dB: c = 343.2 m/s and λ = 0.343 m. Find the dashed compression line: it sits a quarter wavelength ahead of the displacement crest, where ξ crosses zero.',
      'newton-vs-laplace':
        "Switch on the isothermal toggle for air: Newton's assumption gives c = 290.1 m/s, the adiabatic value divided by √1.4.",
      'media-tour':
        'Visit helium, water and steel: the speed rises because the medium is stiffer or lighter, not because it is denser.',
      'threshold-of-hearing':
        'Set air at 1 kHz to 0 dB: the pressure amplitude falls to 0.0000283 Pa and the displacement to about a hundredth of a nanometre.',
    } satisfies Record<SoundWaveAnatomyTaskId, string>,
    label:
      'Live figure: a sound wave as a field of parcels shaded by density, above aligned traces of displacement, particle velocity and pressure.',
    mediumName: { air: 'Air', helium: 'Helium', water: 'Water', steel: 'Steel rod' } satisfies Record<MediumId, string>,
    isothermalToggle: 'Isothermal (Newton)',
    adiabatic: 'adiabatic',
    isothermalWord: 'isothermal',
    frequencySlider: 'frequency f',
    levelSlider: 'level (dB SPL)',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    cReadout: 'sound speed c (m/s)',
    lambdaReadout: 'wavelength λ (m)',
    zReadout: 'impedance Z (Rayl)',
    zReadoutM: 'impedance Z (MRayl, 3 s.f.)',
    pReadout: 'pressure amplitude p₀ (Pa)',
    xiReadout: 'displacement amplitude ξ₀ (nm)',
    xAxis: 'position x / λ',
    fieldTag: 'parcels (displacement exaggerated), shaded by density',
    traceXi: 'ξ displacement',
    traceU: 'u particle velocity',
    traceP: 'p pressure',
    crestTag: 'ξ crest',
    compTag: 'compression: p max, λ/4 ahead',
    title: (m: string, f: number, level: number, mode: string) => `${m}, ${f} Hz, ${level} dB SPL, ${mode}`,
    describe: (m: string, mode: string, c: number, lambda: number) =>
      `${m} (${mode}): sound speed ${c.toFixed(1)} m/s, wavelength ${lambda.toFixed(3)} m. Pressure peaks a quarter wavelength ahead of the displacement crest.`,
  },
  he: {
    task: {
      compressions: `בחרו אוויר ב־${iso('1 kHz')} וב־${iso('94 dB')}: ${iso('c = 343.2 m/s')} ו־${iso('λ = 0.343 m')}. מצאו את קו הדחיסה המקווקו: הוא נמצא רבע אורך גל לפני פסגת ההעתק, היכן ש־${iso('ξ')} חוצה את האפס.`,
      'newton-vs-laplace': `הפעילו באוויר את המתג האיזותרמי: ההנחה של ניוטון נותנת ${iso('c = 290.1 m/s')}, הערך האדיאבטי חלקי ${iso('√1.4')}.`,
      'media-tour': 'בקרו בהליום, במים ובפלדה: המהירות עולה משום שהתווך קשיח יותר או קל יותר, ולא משום שהוא צפוף יותר.',
      'threshold-of-hearing': `באוויר ב־${iso('1 kHz')} כוונו את הרמה ל־${iso('0 dB')}: משרעת הלחץ יורדת ל־${iso('0.0000283 Pa')} וההעתק לכמאית הננומטר.`,
    } satisfies Record<SoundWaveAnatomyTaskId, string>,
    label:
      'איור חי: גל קול כשדה של חלקיקים הצבועים לפי צפיפות, מעל גרפים מיושרים של העתק, מהירות חלקיק ולחץ.',
    mediumName: { air: 'אוויר', helium: 'הליום', water: 'מים', steel: 'מוט פלדה' } satisfies Record<MediumId, string>,
    isothermalToggle: 'איזותרמי (ניוטון)',
    adiabatic: 'אדיאבטי',
    isothermalWord: 'איזותרמי',
    frequencySlider: `תדירות ${iso('f')}`,
    levelSlider: `רמה ${iso('(dB SPL)')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    cReadout: `מהירות הקול ${iso('c (m/s)')}`,
    lambdaReadout: `אורך גל ${iso('λ (m)')}`,
    zReadout: `עכבה ${iso('Z (Rayl)')}`,
    zReadoutM: `עכבה ${iso('Z (MRayl)')}, 3 ספרות משמעותיות`,
    pReadout: `משרעת לחץ ${iso('p₀ (Pa)')}`,
    xiReadout: `משרעת העתק ${iso('ξ₀ (nm)')}`,
    xAxis: `מקום ${iso('x / λ')}`,
    fieldTag: 'חלקיקים (ההעתק מוגזם), צבועים לפי צפיפות',
    traceXi: `העתק ${iso('ξ')}`,
    traceU: `מהירות חלקיק ${iso('u')}`,
    traceP: `לחץ ${iso('p')}`,
    crestTag: `פסגת ${iso('ξ')}`,
    compTag: `דחיסה: ${iso('p')} מרבי, ${iso('λ/4')} קדימה`,
    title: (m: string, f: number, level: number, mode: string) =>
      `${m}, ${iso(`${f} Hz`)}, ${iso(`${level} dB SPL`)}, ${mode}`,
    describe: (m: string, mode: string, c: number, lambda: number) =>
      `${m} (${mode}): מהירות הקול ${iso(`${c.toFixed(1)} m/s`)}, אורך גל ${iso(`${lambda.toFixed(3)} m`)}. הלחץ מגיע לשיא רבע אורך גל לפני פסגת ההעתק.`,
  },
} satisfies Record<Lang, unknown>;

export default function SoundWaveAnatomy(props: SoundWaveAnatomyProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    medium: cleanMedium(props.medium, 'air'),
    frequency: cleanFrequency(props.frequency, 1000),
    level: cleanLevel(props.level, 94),
    isothermal: props.isothermal === true,
  };

  const [medium, setMedium] = useState<MediumId>(base.medium);
  const [frequency, setFrequency] = useState<number>(base.frequency);
  const [level, setLevel] = useState<number>(base.level);
  const [isothermal, setIsothermal] = useState<boolean>(base.isothermal);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');
  const seenRef = useRef<Set<MediumId>>(new Set([base.medium]));

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is SoundWaveAnatomyTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextMedium = st.medium !== undefined ? cleanMedium(st.medium, base.medium) : preset?.medium;
        const nextFrequency = st.frequency !== undefined ? cleanFrequency(st.frequency, base.frequency) : preset?.frequency;
        const nextLevel = st.level !== undefined ? cleanLevel(st.level, base.level) : preset?.level;
        const nextIso = typeof st.isothermal === 'boolean' ? st.isothermal : preset?.isothermal;
        if (nextMedium !== undefined) setMedium(nextMedium);
        if (nextFrequency !== undefined) setFrequency(nextFrequency);
        if (nextLevel !== undefined) setLevel(nextLevel);
        if (nextIso !== undefined) setIsothermal(nextIso);
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  const model = useMemo(() => {
    const med = MEDIA[medium];
    const isGas = med.isothermalStiffness !== null;
    const isoOn = isothermal && isGas;
    const c = mediumSpeed(med, isoOn);
    const stiffness = isoOn ? (med.isothermalStiffness ?? med.stiffness) : med.stiffness;
    const omega = 2 * Math.PI * frequency;
    const lambda = c / frequency;
    const Z = acousticImpedance(med.rho, c);
    const p0 = Math.SQRT2 * pRmsFromLevel(level);
    const xi0 = displacementAmplitude(p0, omega, med.rho, c);
    return { rho: med.rho, stiffness, isGas, isoOn, c, omega, lambda, Z, p0, xi0 };
  }, [medium, frequency, level, isothermal]);

  const modeWord = model.isGas ? (model.isoOn ? L.isothermalWord : L.adiabatic) : L.adiabatic;

  useEffect(() => {
    seenRef.current.add(medium);
    setLive(L.describe(L.mediumName[medium], model.isoOn ? L.isothermalWord : L.adiabatic, model.c, model.lambda));
    const t = props.tasks;
    if (t?.includes('compressions') && medium === 'air' && !model.isoOn && frequency === 1000 && level === 94) {
      markTask(`${figId}:compressions`);
    }
    if (t?.includes('newton-vs-laplace') && medium === 'air' && model.isoOn) {
      markTask(`${figId}:newton-vs-laplace`);
    }
    if (t?.includes('media-tour') && seenRef.current.has('helium') && seenRef.current.has('water') && seenRef.current.has('steel')) {
      markTask(`${figId}:media-tour`);
    }
    if (t?.includes('threshold-of-hearing') && medium === 'air' && level === 0) {
      markTask(`${figId}:threshold-of-hearing`);
    }
  }, [medium, frequency, level, model.isoOn, model.c, model.lambda, figId, props.lang]);

  const handleReset = () => {
    setMedium(base.medium);
    setFrequency(base.frequency);
    setLevel(base.level);
    setIsothermal(base.isothermal);
    setPlaying(true);
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    const theta = (2 * Math.PI * t) / T_VIS;
    const frac = (((theta / (2 * Math.PI)) % 1) + 1) % 1;
    const leftPad = narrow ? 40 : 54;
    const rightPad = 16;
    const boxX = leftPad;
    const boxW = Math.max(40, vw.w - leftPad - rightPad);
    const fieldY = 60; // clear of the figure toolbar (top right)
    const fieldH = Math.max(46, vw.h * 0.2);
    const axisH = 44;
    const gap = 8;
    const tracesTop = fieldY + fieldH + 12;
    const th = Math.max(30, (vw.h - axisH - tracesTop - 2 * gap) / 3);
    const xAxis = { min: 0, max: SPAN, ticks: [0, 0.5, 1, 1.5, 2], format: (v: number) => String(v) };
    const mkPlot = (y: number, h: number, label?: string): Plot =>
      makePlot(
        { x: boxX, y, w: boxW, h },
        label ? { ...xAxis, label } : xAxis,
        { min: -1.3, max: 1.3, ticks: [-1, 0, 1], format: (v) => String(v) },
      );
    const fieldPlot = mkPlot(fieldY, fieldH);
    const traces = [0, 1, 2].map((i) => mkPlot(tracesTop + i * (th + gap), th, i === 2 ? L.xAxis : undefined));

    const sample = (s: number) =>
      travellingSound(s * model.lambda, theta / model.omega, {
        xi0: A_VIS * model.lambda,
        omega: model.omega,
        rho: model.rho,
        stiffness: model.stiffness,
      });
    const xiNorm = (s: number) => sample(s).xi / (A_VIS * model.lambda);
    const uNorm = (s: number) => sample(s).u / (model.omega * A_VIS * model.lambda);
    const pNorm = (s: number) => sample(s).p / (model.stiffness * 2 * Math.PI * A_VIS);

    // title
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.title(L.mediumName[medium], frequency, level, modeWord), 12, 9, Math.max(80, vw.w - 100));
    ctx.restore();

    // --- parcel field ---
    const cols = (narrow ? 16 : 24) * SPAN;
    const rows = 5;
    const lag = Array.from({ length: cols + 1 }, (_, j) => (j / cols) * SPAN);
    const smp = lag.map(sample);
    const disp = lag.map((s, j) => s + smp[j].xi / model.lambda);
    ctx.save();
    ctx.beginPath();
    ctx.rect(fieldPlot.box.x, fieldPlot.box.y, fieldPlot.box.w, fieldPlot.box.h);
    ctx.clip();
    const fmax = 2 * Math.PI * A_VIS;
    for (let j = 0; j <= cols; j++) {
      const l = j === 0 ? disp[0] - (disp[1] - disp[0]) / 2 : (disp[j - 1] + disp[j]) / 2;
      const r = j === cols ? disp[cols] + (disp[cols] - disp[cols - 1]) / 2 : (disp[j] + disp[j + 1]) / 2;
      const f = clamp(smp[j].densityFraction / fmax, -1, 1);
      ctx.fillStyle = withAlpha(f >= 0 ? p.heat : p.cold, 0.6 * Math.abs(f));
      ctx.fillRect(fieldPlot.px(l), fieldPlot.box.y, Math.max(1, fieldPlot.px(r) - fieldPlot.px(l)), fieldPlot.box.h);
    }
    const tag = cols / SPAN; // the tagged column sits at x = lambda
    const rowY = (r: number) => fieldPlot.box.y + ((r + 0.5) / rows) * fieldPlot.box.h;
    const dotR = narrow ? 1.7 : 2.2;
    for (let j = 0; j <= cols; j++) {
      for (let r = 0; r < rows; r++) {
        const isTag = j === tag;
        ctx.fillStyle = isTag ? p.accent : withAlpha(p.ink, 0.82);
        ctx.beginPath();
        ctx.arc(fieldPlot.px(disp[j]), rowY(r), isTag ? dotR + 1.6 : dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 1.4;
    for (let r = 0; r < rows; r++) {
      ctx.beginPath();
      ctx.arc(fieldPlot.px(lag[tag]), rowY(r), dotR + 3.4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(fieldPlot.box.x, fieldPlot.box.y, fieldPlot.box.w, fieldPlot.box.h);
    ctx.font = `10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.fieldTag, fieldPlot.box.x + 4, fieldPlot.box.y + fieldPlot.box.h + 2, fieldPlot.box.w - 8);
    ctx.restore();

    // --- traces ---
    const specs: Array<{ plot: Plot; f: (s: number) => number; color: string; name: string }> = [
      { plot: traces[0], f: xiNorm, color: p.cold, name: L.traceXi },
      { plot: traces[1], f: uNorm, color: p.work, name: L.traceU },
      { plot: traces[2], f: pNorm, color: p.heat, name: L.traceP },
    ];
    specs.forEach((sp, i) => {
      if (i === 2) {
        drawAxes(ctx, sp.plot, p, { dir });
      } else {
        const b = sp.plot.box;
        ctx.save();
        ctx.strokeStyle = p.rule;
        ctx.lineWidth = 1;
        for (const v of [-1, 0, 1]) {
          ctx.beginPath();
          ctx.moveTo(b.x, sp.plot.py(v));
          ctx.lineTo(b.x + b.w, sp.plot.py(v));
          ctx.stroke();
        }
        ctx.strokeStyle = p.ink2;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x, b.y + b.h);
        ctx.lineTo(b.x + b.w, b.y + b.h);
        ctx.stroke();
        ctx.font = `11px ${p.fontUi}`;
        ctx.fillStyle = p.ink2;
        ctx.direction = 'ltr';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (const v of [-1, 0, 1]) ctx.fillText(String(v), b.x - 6, sp.plot.py(v));
        ctx.restore();
      }
    });

    // compression and crest guides across the field and every trace
    const sCrest = frac < 0.5 ? frac + 1 : frac;
    const guideBottom = traces[2].box.y + traces[2].box.h;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.4;
    for (let m = -1; m <= 1; m++) {
      const sc = frac + 0.25 + m;
      if (sc < 0 || sc > SPAN) continue;
      ctx.strokeStyle = withAlpha(p.heat, 0.8);
      ctx.beginPath();
      ctx.moveTo(fieldPlot.px(sc), fieldPlot.box.y - 4);
      ctx.lineTo(fieldPlot.px(sc), guideBottom);
      ctx.stroke();
    }
    ctx.strokeStyle = withAlpha(p.cold, 0.8);
    ctx.beginPath();
    ctx.moveTo(fieldPlot.px(sCrest), fieldPlot.box.y - 4);
    ctx.lineTo(fieldPlot.px(sCrest), guideBottom);
    ctx.stroke();
    ctx.restore();

    for (const sp of specs) {
      drawCurve(ctx, sp.plot, sp.f, { color: sp.color, width: 2.4, samples: 200 });
      ctx.save();
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.fillStyle = sp.color;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(sp.name, sp.plot.box.x + 5, sp.plot.box.y + 2, sp.plot.box.w * 0.4);
      // live value dots at the crest and compression positions
      ctx.restore();
      ctx.save();
      ctx.fillStyle = sp.color;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.5;
      for (const s of [sCrest, sCrest + 0.25]) {
        ctx.beginPath();
        ctx.arc(sp.plot.px(s), sp.plot.py(sp.f(s)), 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // marker labels and the quarter-wavelength bracket above the field
    const ay = fieldPlot.box.y - 8;
    arrow(ctx, fieldPlot.px(sCrest), ay, fieldPlot.px(sCrest + 0.25), ay, { color: p.ink, width: 1.5, head: 5 });
    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.cold;
    ctx.textAlign = 'right';
    ctx.fillText(L.crestTag, fieldPlot.px(sCrest) - 4, ay + 4, Math.max(40, fieldPlot.px(sCrest) - boxX));
    ctx.fillStyle = p.heat;
    ctx.textAlign = 'left';
    ctx.fillText(L.compTag, fieldPlot.px(sCrest + 0.25) + 4, ay + 4, Math.max(60, boxX + boxW - fieldPlot.px(sCrest + 0.25) - 4));
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: playing });
  useEffect(invalidate, [model, playing, narrow, props.lang, medium]);

  const zMega = !model.isGas;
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
      label={`${L.label} ${L.describe(L.mediumName[medium], model.isoOn ? L.isothermalWord : L.adiabatic, model.c, model.lambda)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.9 : 1.45}
      live={live}
      tasks={tasks}
      onReset={handleReset}
      readout={
        <div class="gas-readout">
          <span>
            {swatch('var(--cold)')}
            {L.cReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.c.toFixed(1)}</b>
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
            {zMega ? L.zReadoutM : L.zReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{zMega ? plain(model.Z / 1e6) : String(Math.round(model.Z))}</b>
            </bdi>
          </span>
          <span>
            {swatch('var(--cold)')}
            {L.pReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{plain(model.p0)}</b>
            </bdi>
          </span>
          <span>
            {swatch('var(--heat)')}
            {L.xiReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{plain(model.xi0 * 1e9)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {MEDIA_IDS.map((m) => (
              <Toggle
                key={m}
                label={L.mediumName[m]}
                on={medium === m}
                onChange={() => setMedium(m)}
                swatch={m === 'air' ? 'var(--cold)' : m === 'helium' ? 'var(--heat)' : m === 'water' ? 'var(--work)' : 'var(--ink-2)'}
              />
            ))}
          </div>
          <div class="group">
            <button
              type="button"
              class={`toggle ${model.isoOn ? 'on' : ''}`}
              aria-pressed={model.isoOn}
              disabled={!model.isGas}
              style={model.isGas ? undefined : { opacity: 0.45, cursor: 'not-allowed' }}
              onClick={() => setIsothermal((v) => !v)}
            >
              {L.isothermalToggle}
            </button>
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
            label={L.frequencySlider}
            min={F_MIN}
            max={F_MAX}
            step={50}
            value={frequency}
            format={(v) => `${Math.round(v)} Hz`}
            onChange={(v) => setFrequency(cleanFrequency(v, base.frequency))}
          />
          <Slider
            label={L.levelSlider}
            min={0}
            max={LEVEL_MAX}
            step={1}
            value={level}
            format={(v) => `${Math.round(v)} dB`}
            onChange={(v) => setLevel(cleanLevel(v, base.level))}
          />
        </>
      }
    />
  );
}
