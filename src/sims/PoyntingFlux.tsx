/**
 * Electromagnetic Poynting flux, equipartition (u_E = u_B), and I ∝ E_0^2 scaling (lesson 32.1, figure fig-32-1a).
 *
 * Plane wave in a transparent non-magnetic medium of real refractive index n (mu = mu_0, eps = n^2 eps_0):
 *   - E(z, t) = E_0 cos(k z - omega t),  B(z, t) = B_0 cos(k z - omega t) with B_0 = n E_0 / c (strictly in phase).
 *   - Instantaneous Poynting flux: S(z, t) = (E x B) / mu_0 = 2 I cos^2(k z - omega t) >= 0, pulsing at 2 omega.
 *   - Cycle-averaged irradiance: I = <S> = (1/2) c eps_0 n E_0^2  =>  S_max / <S> = 2.00 identically.
 *   - Point-by-point energy densities: u_E = (1/2) n^2 eps_0 E^2 and u_B = B^2 / (2 mu_0) = (1/2) c^2 eps_0 B^2
 *     => u_B / u_E = 1.000 identically at every point and instant.
 *
 * Top panel: animated plane-wave snapshot showing E(z, t)/E_0 (blue) and B(z, t)/B_0 (orange dashed, in phase)
 * alongside a live 2 omega pulsing Poynting flux bar S(z_p, t) and paired u_E / u_B energy-density gauges.
 * Bottom panel: instantaneous S(t) = 2 I cos^2(omega t) vs steady green dashed average I = <S>, paired with a
 * log-log I vs E_0 curve of slope 2.00 and live dot at the active (E_0, I) operating point.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { C_LIGHT, EPS_0, intensityFromAmplitude, magneticAmplitude } from '~/physics/em';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot, niceTicks, type Box } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type PoyntingPresetId = 'sunlight' | 'double' | 'laser' | 'glass';
export type PoyntingFluxTaskId = 'sunlight-baseline' | 'double-e0-quadruple-i' | 'index-boost';

export interface PoyntingFluxProps {
  id?: string;
  figureId?: string;
  lang: Lang;
  e0?: number;
  nIndex?: number;
  tasks?: PoyntingFluxTaskId[];
}

const DEFAULT_FIG_ID = 'fig-32-1a';

const PRESETS: Record<PoyntingPresetId, { e0: number; nIndex: number }> = {
  sunlight: { e0: 868, nIndex: 1.0 },
  double: { e0: 1736, nIndex: 1.0 },
  laser: { e0: 1000, nIndex: 1.0 },
  glass: { e0: 868, nIndex: 1.5 },
};

const PRESET_IDS: readonly PoyntingPresetId[] = ['sunlight', 'double', 'laser', 'glass'];

const STEP_PRESETS: Record<string, { e0: number; nIndex: number }> = {
  'sunlight-baseline': { e0: 868, nIndex: 1.0 },
  'double-e0-quadruple-i': { e0: 1736, nIndex: 1.0 },
  'index-boost': { e0: 868, nIndex: 1.5 },
};

const Z_SPAN = 2.0; // vacuum wavelengths across the wave window
const Z_PROBE = 1.0; // probe plane z / lambda_0
const GRID_N = 240;
const OMEGA_VIS = 2 * Math.PI * 0.42; // ~0.42 field cycles/s (0.84 Poynting pulses/s)

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanE0 = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / 2) * 2, 100, 2000) : d;

const cleanNIndex = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 1.0, 2.0) : d;

function fluxScale(sMax: number, narrow: boolean): { yMax: number; ticks: number[] } {
  const rawTop = Math.max(20, sMax * 1.18);
  const rawTicks = niceTicks(0, rawTop, narrow ? 3 : 4);
  const step = rawTicks.length >= 2 ? rawTicks[1] - rawTicks[0] : rawTop;
  const yMax = Math.ceil(rawTop / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let k = 0; k * step <= yMax + step * 1e-6; k++) {
    ticks.push(Number((k * step).toPrecision(10)));
  }
  return { yMax, ticks };
}

function formatFluxTick(v: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  if (v >= 1000) {
    const k = v / 1000;
    return `${Number.isInteger(k) ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return v.toFixed(0);
}

const TEXT = {
  en: {
    task: {
      'sunlight-baseline':
        'At E₀ = 868 V/m and n = 1.0 (sunlight at Earth), verify I = 1000 W/m², S_max/⟨S⟩ = 2.00, and u_B/u_E = 1.000.',
      'double-e0-quadruple-i':
        'Double E₀ from 868 to 1736 V/m: irradiance quadruples to 4000 W/m² along the slope-2.00 line.',
      'index-boost':
        'Keep E₀ = 868 V/m and raise n to 1.5 (glass): irradiance rises by n to 1500 W/m² while u_B/u_E stays 1.000.',
    } satisfies Record<PoyntingFluxTaskId, string>,
    label:
      'Live figure: plane electromagnetic wave with in-phase E and B fields, pulsing 2-omega Poynting flux bar, paired u_E and u_B energy-density gauges, S(t) time trace, and log-log I versus E_0 scaling curve.',
    preset: {
      sunlight: 'Sunlight (868 V/m)',
      double: '2× Field (1736 V/m)',
      laser: 'Laser (1000 V/m)',
      glass: 'Glass (n = 1.5)',
    } satisfies Record<PoyntingPresetId, string>,
    e0Slider: 'electric field E₀ (V/m)',
    nSlider: 'refractive index n',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    irradianceReadout: 'irradiance I',
    peakRatioReadout: 'peak-to-mean S_max / ⟨S⟩',
    energyRatioReadout: 'energy split u_B / u_E',
    topTitle: (e0: number, n: number, b0MicroT: number) =>
      `Plane wave in phase: E₀ = ${e0.toFixed(0)} V/m, B₀ = ${b0MicroT.toFixed(2)} μT, n = ${n.toFixed(1)}`,
    waveXAxis: 'position z / λ₀',
    waveYAxis: 'field / max',
    eLegend: 'E(z,t)/E₀',
    bLegend: 'B(z,t)/B₀',
    sRibbonLegend: 'S(z,t) ≥ 0',
    gaugeFluxLabel: 'S(t)',
    gaugeEnergyLabel: 'u_E = u_B',
    fluxTitle: '2ω pulsing flux S(t) = 2I cos²(ωt) vs ⟨S⟩ = I',
    fluxXAxis: 'wave cycles ωt / 2π',
    fluxYAxis: 'S (W/m²)',
    meanLineTag: 'I = ⟨S⟩ (⟨cos²⟩ = ½)',
    logTitle: 'log–log scaling: I ∝ E₀²',
    logXAxis: 'E₀ (V/m)',
    logYAxis: 'I (W/m²)',
    slopeTag: 'slope = 2.00',
    vacRefTag: 'n = 1',
    describe: (e0: number, n: number, I: number, peakToMean: number, energyRatio: number) =>
      `Electric amplitude E₀ = ${e0.toFixed(0)} V/m, index n = ${n.toFixed(1)}: irradiance I = ${I.toFixed(0)} W/m², peak-to-mean S_max/⟨S⟩ = ${peakToMean.toFixed(2)}, energy split u_B/u_E = ${energyRatio.toFixed(3)}.`,
  },
  he: {
    task: {
      'sunlight-baseline': `ב־${iso('E₀ = 868 V/m')} ו־${iso('n = 1.0')} (אור שמש בכדור הארץ), ודאו שעוצמת הקרינה היא ${iso('1000 W/m²')}, יחס השיא לממוצע ${iso('2.00')} וחלוקת האנרגיה ${iso('1.000')}.`,
      'double-e0-quadruple-i': `הכפילו את משרעת השדה מ־${iso('868')} ל־${iso('1736 V/m')}: עוצמת הקרינה גדלה פי ארבעה ל־${iso('4000 W/m²')} לאורך קו בשיפוע ${iso('2.00')}.`,
      'index-boost': `שמרו על ${iso('E₀ = 868 V/m')} והעלו את מקדם השבירה ל־${iso('n = 1.5')} (זכוכית): עוצמת הקרינה עולה פי ${iso('n')} ל־${iso('1500 W/m²')} בעוד ${iso('u_B/u_E = 1.000')}.`,
    } satisfies Record<PoyntingFluxTaskId, string>,
    label: `איור חי: גל אלקטרומגנטי מישורי עם שדות ${iso('E')} ו־${iso('B')} במופע זהה, מד שטף פוינטינג פועם ב־${iso('2ω')}, מדי צפיפות אנרגיה חופפים ${iso('u_E = u_B')}, גרף שטף בזמן ועקומת לוג-לוג של עוצמת קרינה כתלות במשרעת.`,
    preset: {
      sunlight: `אור שמש (${iso('868 V/m')})`,
      double: `שדה כפול (${iso('1736 V/m')})`,
      laser: `לייזר (${iso('1000 V/m')})`,
      glass: `זכוכית (${iso('n = 1.5')})`,
    } satisfies Record<PoyntingPresetId, string>,
    e0Slider: `משרעת שדה חשמלי ${iso('E₀ (V/m)')}`,
    nSlider: `מקדם שבירה ${iso('n')}`,
    play: 'נגן',
    pause: 'השהה',
    reset: 'איפוס',
    irradianceReadout: `עוצמת קרינה ${iso('I')}`,
    peakRatioReadout: `יחס שיא לממוצע ${iso('S_max / ⟨S⟩')}`,
    energyRatioReadout: `חלוקה שווה של אנרגיה ${iso('u_B / u_E')}`,
    topTitle: (e0: number, n: number, b0MicroT: number) =>
      `גל מישורי במופע זהה: ${iso(`E₀ = ${e0.toFixed(0)} V/m`)}, ${iso(`B₀ = ${b0MicroT.toFixed(2)} μT`)}, ${iso(`n = ${n.toFixed(1)}`)}`,
    waveXAxis: `מיקום ${iso('z / λ₀')}`,
    waveYAxis: 'שדה מנורמל',
    eLegend: iso('E(z,t)/E₀'),
    bLegend: iso('B(z,t)/B₀'),
    sRibbonLegend: iso('S(z,t) ≥ 0'),
    gaugeFluxLabel: iso('S(t)'),
    gaugeEnergyLabel: iso('u_E = u_B'),
    fluxTitle: `שטף פוינטינג פועם ב־${iso('2ω')}: ${iso('S(t) = 2I cos²(ωt)')} מול ${iso('I = ⟨S⟩')}`,
    fluxXAxis: `מחזורי גל ${iso('ωt / 2π')}`,
    fluxYAxis: iso('S (W/m²)'),
    meanLineTag: iso('I = ⟨S⟩ (⟨cos²⟩ = ½)'),
    logTitle: `תלות לוג–לוג: ${iso('I ∝ E₀²')}`,
    logXAxis: iso('E₀ (V/m)'),
    logYAxis: iso('I (W/m²)'),
    slopeTag: `שיפוע ${iso('2.00')}`,
    vacRefTag: iso('n = 1'),
    describe: (e0: number, n: number, I: number, peakToMean: number, energyRatio: number) =>
      `משרעת שדה חשמלי ${iso(`E₀ = ${e0.toFixed(0)} V/m`)}, מקדם שבירה ${iso(`n = ${n.toFixed(1)}`)}: עוצמת קרינה ${iso(`${I.toFixed(0)} W/m²`)}, יחס שיא לממוצע ${iso(peakToMean.toFixed(2))}, חלוקה שווה של אנרגיה ${iso(`u_B/u_E = ${energyRatio.toFixed(3)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function PoyntingFlux(props: PoyntingFluxProps) {
  const figId = props.figureId ?? props.id ?? DEFAULT_FIG_ID;
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    e0: cleanE0(props.e0, 868),
    nIndex: cleanNIndex(props.nIndex, 1.0),
  };

  const [e0, setE0] = useState<number>(base.e0);
  const [nIndex, setNIndex] = useState<number>(base.nIndex);
  const [playing, setPlaying] = useState<boolean>(true);
  const [live, setLive] = useState<string>('');

  const lastRawTRef = useRef<number>(0);
  const tAnchorRef = useRef<number>(0);

  const tasks: TaskDef[] = (props.tasks ?? [])
    .filter((id): id is PoyntingFluxTaskId => id in L.task)
    .map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(figId, (st, stepId) => {
        const preset = STEP_PRESETS[stepId];
        const nextE0 = typeof st.e0 === 'number' ? cleanE0(st.e0, base.e0) : preset?.e0;
        const rawN = st.nIndex ?? st.n;
        const nextN = typeof rawN === 'number' ? cleanNIndex(rawN, base.nIndex) : preset?.nIndex;
        if (nextE0 !== undefined) setE0(nextE0);
        if (nextN !== undefined) setNIndex(nextN);
        if (typeof st.playing === 'boolean') setPlaying(st.playing);
      }),
    [figId],
  );

  const model = useMemo(() => {
    const irradiance = intensityFromAmplitude(e0, nIndex); // I = (1/2) c eps0 n E0^2 [W/m^2]
    const b0 = magneticAmplitude(e0, nIndex); // B0 = n E0 / c [T]
    const sMax = 2 * irradiance;
    const peakToMean = irradiance > 0 ? sMax / irradiance : 2.0;
    // Peak electric and magnetic energy densities in a non-magnetic medium (mu = mu0, eps = n^2 eps0):
    // u_E = (1/2) n^2 eps0 E0^2,  u_B = B0^2 / (2 mu0) = (1/2) c^2 eps0 B0^2 => u_B / u_E = 1.000 identically.
    const uEMax = 0.5 * EPS_0 * nIndex * nIndex * e0 * e0;
    const uBMax = 0.5 * C_LIGHT * C_LIGHT * EPS_0 * b0 * b0;
    const energyRatio = uEMax > 0 ? uBMax / uEMax : 1.0;
    return {
      irradiance,
      b0,
      b0MicroT: b0 * 1e6,
      sMax,
      peakToMean,
      uEMax,
      uBMax,
      energyRatio,
    };
  }, [e0, nIndex]);

  useEffect(() => {
    setLive(L.describe(e0, nIndex, model.irradiance, model.peakToMean, model.energyRatio));
    const t = props.tasks;
    if (t?.includes('sunlight-baseline') && Math.abs(e0 - 868) <= 2 && Math.abs(nIndex - 1.0) < 0.05) {
      markTask(`${figId}:sunlight-baseline`);
    }
    if (t?.includes('double-e0-quadruple-i') && Math.abs(e0 - 1736) <= 4 && Math.abs(nIndex - 1.0) < 0.05) {
      markTask(`${figId}:double-e0-quadruple-i`);
    }
    if (t?.includes('index-boost') && Math.abs(e0 - 868) <= 4 && Math.abs(nIndex - 1.5) < 0.05) {
      markTask(`${figId}:index-boost`);
    }
  }, [e0, nIndex, model.irradiance, model.peakToMean, model.energyRatio, figId]);

  const activePreset = useMemo<PoyntingPresetId | null>(() => {
    for (const id of PRESET_IDS) {
      const pr = PRESETS[id];
      if (Math.abs(e0 - pr.e0) < 1 && Math.abs(nIndex - pr.nIndex) < 0.01) return id;
    }
    return null;
  }, [e0, nIndex]);

  const handleReset = () => {
    setE0(base.e0);
    setNIndex(base.nIndex);
    setPlaying(true);
    tAnchorRef.current = lastRawTRef.current;
    invalidate();
  };

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    lastRawTRef.current = t;
    const elapsed = Math.max(0, t - tAnchorRef.current);
    // Offset phase slightly at t = 0 so initial paused/first frame shows active non-zero bars
    const phaseT = 0.55 + elapsed * OMEGA_VIS;
    const probePhi = 2 * Math.PI * nIndex * Z_PROBE - phaseT;
    const cosProbe = Math.cos(probePhi);
    const cos2Probe = cosProbe * cosProbe; // instantaneous fraction of peak S and u_E, u_B

    // --- Layout geometry ---
    const topH = narrow ? vw.h * 0.34 : vw.h * 0.46;
    const gaugeW = narrow ? 92 : 122;
    const leftPad = narrow ? 46 : 52;

    const waveBox = insetBox(
      { x: 0, y: 8, w: vw.w - gaugeW - 6, h: topH - 8 },
      { l: leftPad, r: 10, t: 26, b: 32 },
    );
    const gaugeOuter: Box = {
      x: vw.w - gaugeW - 6,
      y: waveBox.y,
      w: gaugeW,
      h: waveBox.h,
    };

    // Bottom region: side-by-side on desktop, stacked on mobile
    let fluxBox: Box;
    let logBox: Box;
    if (narrow) {
      const remH = vw.h - topH;
      const midH = remH * 0.5;
      fluxBox = insetBox({ x: 0, y: topH + 2, w: vw.w, h: midH - 2 }, { l: leftPad, r: 14, t: 22, b: 36 });
      logBox = insetBox(
        { x: 0, y: topH + midH + 2, w: vw.w, h: remH - midH - 2 },
        { l: leftPad, r: 14, t: 22, b: 36 },
      );
    } else {
      const botY = topH + 4;
      const botH = vw.h - botY;
      const splitX = vw.w * 0.58;
      fluxBox = insetBox({ x: 0, y: botY, w: splitX, h: botH }, { l: leftPad, r: 14, t: 24, b: 38 });
      logBox = insetBox(
        { x: splitX, y: botY, w: vw.w - splitX, h: botH },
        { l: 50, r: 14, t: 24, b: 38 },
      );
    }

    // ==================== 1. TOP PANEL: E(z,t), B(z,t) & live gauges ====================
    const wavePlot = makePlot(
      waveBox,
      {
        min: 0,
        max: Z_SPAN,
        ticks: [0, 0.5, 1.0, 1.5, 2.0],
        format: (v) => (v === 0 ? '0' : Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)),
        label: L.waveXAxis,
      },
      {
        min: -1.25,
        max: 1.25,
        ticks: [-1, 0, 1],
        format: (v) => (v < 0 ? '−1' : v.toFixed(0)),
        label: L.waveYAxis,
      },
    );
    drawAxes(ctx, wavePlot, p, { dir });

    // Top title (keep clear of top-right SimShell tools)
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.topTitle(e0, nIndex, model.b0MicroT), 12, 10, Math.max(80, vw.w - 104));
    ctx.restore();

    // Zero baseline & probe plane line
    const yZeroPx = wavePlot.py(0);
    const xProbePx = wavePlot.px(Z_PROBE);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.34);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(waveBox.x, yZeroPx);
    ctx.lineTo(waveBox.x + waveBox.w, yZeroPx);
    ctx.stroke();

    ctx.strokeStyle = withAlpha(p.work, 0.55);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xProbePx, waveBox.y);
    ctx.lineTo(xProbePx, waveBox.y + waveBox.h);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Clip to wave box for curves and pulsing S(z, t) >= 0 ribbon
    ctx.save();
    ctx.beginPath();
    ctx.rect(waveBox.x, waveBox.y - 2, waveBox.w, waveBox.h + 4);
    ctx.clip();

    // Positive-definite Poynting flux ribbon S(z, t) / S_max = cos^2(k z - omega t) shaded softly upward from 0
    ctx.fillStyle = withAlpha(p.work, 0.16);
    ctx.beginPath();
    ctx.moveTo(wavePlot.px(0), yZeroPx);
    for (let i = 0; i <= GRID_N; i++) {
      const z = (i / GRID_N) * Z_SPAN;
      const c = Math.cos(2 * Math.PI * nIndex * z - phaseT);
      ctx.lineTo(wavePlot.px(z), wavePlot.py(c * c * 0.92));
    }
    ctx.lineTo(wavePlot.px(Z_SPAN), yZeroPx);
    ctx.closePath();
    ctx.fill();

    // Electric field E(z, t) / E_0: solid blue
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const z = (i / GRID_N) * Z_SPAN;
      const val = Math.cos(2 * Math.PI * nIndex * z - phaseT);
      const sx = wavePlot.px(z);
      const sy = wavePlot.py(val);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Magnetic field B(z, t) / B_0: orange dashed directly on top (proving exact in-phase lock)
    ctx.strokeStyle = p.heat;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    for (let i = 0; i <= GRID_N; i++) {
      const z = (i / GRID_N) * Z_SPAN;
      const val = Math.cos(2 * Math.PI * nIndex * z - phaseT);
      const sx = wavePlot.px(z);
      const sy = wavePlot.py(val);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Probe dot riding both E and B in phase
    const yProbePx = wavePlot.py(cosProbe);
    ctx.fillStyle = p.cold;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(xProbePx, yProbePx, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Propagation direction arrow (+z, Poynting direction S = E x B / mu0)
    const ay = waveBox.y + 11;
    arrow(ctx, waveBox.x + waveBox.w - 42, ay, waveBox.x + waveBox.w - 8, ay, {
      color: p.work,
      width: 1.7,
      head: 6,
    });
    ctx.restore();

    // Compact legend top-left inside wave box
    ctx.save();
    ctx.font = `600 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(`— ${L.eLegend}`, waveBox.x + 6, waveBox.y + 4);
    ctx.fillStyle = p.heat;
    ctx.fillText(`--- ${L.bLegend}`, waveBox.x + 6, waveBox.y + 16);
    if (!narrow) {
      ctx.fillStyle = p.work;
      ctx.fillText(`▮ ${L.sRibbonLegend}`, waveBox.x + 6, waveBox.y + 28);
    }
    ctx.restore();

    // --- Top-right live gauges: 2-omega pulsing Poynting bar S(t) + overlapping u_E / u_B energy gauge ---
    ctx.save();
    const gPadTop = 18;
    const gPadBot = 20;
    const gH = Math.max(36, gaugeOuter.h - gPadTop - gPadBot);
    const gBaseY = gaugeOuter.y + gPadTop + gH;

    // Subtle card frame around gauges
    ctx.fillStyle = withAlpha(p.paper2, 0.55);
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(gaugeOuter.x, gaugeOuter.y, gaugeOuter.w, gaugeOuter.h, 6);
    ctx.fill();
    ctx.stroke();

    const col1X = gaugeOuter.x + gaugeOuter.w * 0.27;
    const col2X = gaugeOuter.x + gaugeOuter.w * 0.72;
    const barW = narrow ? 18 : 24;

    // 1) Pulsing Poynting flux bar S(z_probe, t) between 0 and 2I
    ctx.fillStyle = withAlpha(p.rule, 0.55);
    ctx.fillRect(col1X - barW / 2, gaugeOuter.y + gPadTop, barW, gH);
    const sFillH = gH * cos2Probe;
    ctx.fillStyle = withAlpha(p.cold, 0.85);
    ctx.fillRect(col1X - barW / 2, gBaseY - sFillH, barW, sFillH);
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 0.9;
    ctx.strokeRect(col1X - barW / 2, gaugeOuter.y + gPadTop, barW, gH);

    // Midpoint dashed line marking <S> = I = 0.5 S_max
    const midBarY = gBaseY - gH * 0.5;
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(col1X - barW / 2 - 4, midBarY);
    ctx.lineTo(col1X + barW / 2 + 4, midBarY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2) Overlapping electric & magnetic energy density bars (split left/right + overlaid cap proving u_E === u_B)
    const halfW = barW / 2;
    ctx.fillStyle = withAlpha(p.rule, 0.55);
    ctx.fillRect(col2X - halfW, gaugeOuter.y + gPadTop, barW, gH);
    const uFillH = gH * cos2Probe;
    // Left half: u_E (blue)
    ctx.fillStyle = withAlpha(p.cold, 0.85);
    ctx.fillRect(col2X - halfW, gBaseY - uFillH, halfW, uFillH);
    // Right half: u_B (orange) — exact same height!
    ctx.fillStyle = withAlpha(p.heat, 0.85);
    ctx.fillRect(col2X, gBaseY - uFillH, halfW, uFillH);
    // Shared top cap highlight
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(col2X - halfW - 2, gBaseY - uFillH);
    ctx.lineTo(col2X + halfW + 2, gBaseY - uFillH);
    ctx.stroke();
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 0.9;
    ctx.strokeRect(col2X - halfW, gaugeOuter.y + gPadTop, barW, gH);

    // Gauge labels
    ctx.font = `700 9px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.cold;
    ctx.fillText(L.gaugeFluxLabel, col1X, gaugeOuter.y + 4);
    ctx.fillStyle = p.ink;
    ctx.fillText(L.gaugeEnergyLabel, col2X, gaugeOuter.y + 4);

    ctx.font = `600 8.5px ${p.fontUi}`;
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.work;
    ctx.fillText('2I', col1X, gaugeOuter.y + gPadTop - 1);
    ctx.fillStyle = p.ink2;
    ctx.fillText('1:1', col2X, gaugeOuter.y + gPadTop - 1);

    ctx.textBaseline = 'top';
    ctx.fillStyle = p.ink2;
    ctx.fillText('2ω', col1X, gBaseY + 4);
    ctx.fillStyle = p.heat;
    ctx.fillText('u_E|u_B', col2X, gBaseY + 4);
    ctx.restore();

    // ==================== 2. BOTTOM-LEFT: S(t) = 2I cos^2(omega t) vs <S> = I ====================
    const { yMax: sAxisMax, ticks: sTicks } = fluxScale(model.sMax, narrow);
    const fluxPlot = makePlot(
      fluxBox,
      {
        min: 0,
        max: 2.0,
        ticks: [0, 0.5, 1.0, 1.5, 2.0],
        format: (v) => (v === 0 ? '0' : Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)),
        label: L.fluxXAxis,
      },
      {
        min: 0,
        max: sAxisMax,
        ticks: sTicks,
        format: formatFluxTick,
        label: L.fluxYAxis,
      },
    );
    drawAxes(ctx, fluxPlot, p, { dir });

    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.fluxTitle, fluxBox.x + 2, fluxBox.y - 18, Math.max(80, fluxBox.w - 4));
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(fluxBox.x, fluxBox.y - 2, fluxBox.w, fluxBox.h + 4);
    ctx.clip();

    // Blue translucent fill under S(t) = 2 I cos^2(2 pi * cycles)
    const fluxY0 = fluxPlot.py(0);
    ctx.fillStyle = withAlpha(p.cold, 0.22);
    ctx.beginPath();
    ctx.moveTo(fluxPlot.px(0), fluxY0);
    for (let i = 0; i <= 200; i++) {
      const cyc = (i / 200) * 2.0;
      const c = Math.cos(2 * Math.PI * cyc);
      ctx.lineTo(fluxPlot.px(cyc), fluxPlot.py(model.sMax * c * c));
    }
    ctx.lineTo(fluxPlot.px(2.0), fluxY0);
    ctx.closePath();
    ctx.fill();

    // Solid blue S(t) curve
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) {
      const cyc = (i / 200) * 2.0;
      const c = Math.cos(2 * Math.PI * cyc);
      const sx = fluxPlot.px(cyc);
      const sy = fluxPlot.py(model.sMax * c * c);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Steady green dashed average line I = <S> = 0.5 S_max
    const yMeanPx = fluxPlot.py(model.irradiance);
    ctx.strokeStyle = p.work;
    ctx.lineWidth = 1.9;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(fluxBox.x, yMeanPx);
    ctx.lineTo(fluxBox.x + fluxBox.w, yMeanPx);
    ctx.stroke();
    ctx.setLineDash([]);

    // Live animated dot synced to probe phase
    const curCyc = (((phaseT - 2 * Math.PI * nIndex * Z_PROBE) / (2 * Math.PI)) % 2 + 2) % 2;
    const curS = model.sMax * cos2Probe;
    const dotX = fluxPlot.px(curCyc);
    const dotY = fluxPlot.py(curS);
    ctx.fillStyle = p.cold;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 4.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Label on the average line
    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.work;
    ctx.fillText(L.meanLineTag, fluxBox.x + fluxBox.w - 6, yMeanPx - 4);
    ctx.restore();

    // ==================== 3. BOTTOM-RIGHT (OR BOTTOM): LOG-LOG I vs E_0 (SLOPE 2.00) ====================
    const logPlot = makePlot(
      logBox,
      {
        min: 100,
        max: 2500,
        scale: 'log',
        ticks: [100, 300, 1000, 2000],
        format: (v) => (v >= 1000 ? `${v / 1000}k` : String(v)),
        label: L.logXAxis,
      },
      {
        min: 10,
        max: 20000,
        scale: 'log',
        ticks: [10, 100, 1000, 10000],
        format: (v) => (v >= 1000 ? `${v / 1000}k` : String(v)),
        label: L.logYAxis,
      },
    );
    drawAxes(ctx, logPlot, p, { dir });

    ctx.save();
    ctx.font = `600 10px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(L.logTitle, logBox.x + 2, logBox.y - 18, Math.max(80, logBox.w - 4));
    ctx.restore();

    // Faint vacuum reference n = 1 when n > 1
    if (nIndex > 1.01) {
      drawCurve(ctx, logPlot, (ev) => intensityFromAmplitude(ev, 1.0), {
        color: withAlpha(p.ink2, 0.45),
        width: 1.4,
        dash: [4, 4],
      });
    }

    // Active I(E0) = (1/2) c eps0 n E0^2 curve (straight line of slope 2 on log-log axes)
    drawCurve(ctx, logPlot, (ev) => intensityFromAmplitude(ev, nIndex), {
      color: p.cold,
      width: 2.3,
    });

    // Slope-2.00 triangle inset between E_0 = 200 and 400 V/m (factor 2 in E_0 -> factor 4 in I)
    ctx.save();
    ctx.beginPath();
    ctx.rect(logBox.x, logBox.y - 2, logBox.w, logBox.h + 4);
    ctx.clip();

    const triE1 = 220;
    const triE2 = 440;
    const triI1 = intensityFromAmplitude(triE1, nIndex);
    const triI2 = intensityFromAmplitude(triE2, nIndex);
    const tx1 = logPlot.px(triE1);
    const ty1 = logPlot.py(triI1);
    const tx2 = logPlot.px(triE2);
    const ty2 = logPlot.py(triI2);

    ctx.strokeStyle = withAlpha(p.heat, 0.85);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(tx1, ty1);
    ctx.lineTo(tx2, ty1);
    ctx.lineTo(tx2, ty2);
    ctx.stroke();

    ctx.font = `700 9.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.heat;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(L.slopeTag, tx2 + 4, (ty1 + ty2) * 0.5);

    if (nIndex > 1.01) {
      ctx.font = `600 9px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.fillStyle = p.ink2;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(L.vacRefTag, logPlot.px(1950), logPlot.py(intensityFromAmplitude(1950, 1.0)) + 5);
    }

    // Dashed coordinate guides & glowing live operating dot at (e0, I)
    const curX = logPlot.px(e0);
    const curY = logPlot.py(model.irradiance);
    ctx.strokeStyle = withAlpha(p.work, 0.55);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, logBox.y + logBox.h);
    ctx.lineTo(curX, curY);
    ctx.lineTo(logBox.x, curY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Glow halo
    const halo = ctx.createRadialGradient(curX, curY, 2, curX, curY, 13);
    halo.addColorStop(0, withAlpha(p.work, 0.45));
    halo.addColorStop(1, withAlpha(p.work, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(curX, curY, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = p.work;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(curX, curY, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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
      label={`${L.label} ${L.describe(e0, nIndex, model.irradiance, model.peakToMean, model.energyRatio)}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.62 : 1.34}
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
            {L.irradianceReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.irradiance.toFixed(0)}</b> W/m²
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
            {L.peakRatioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.peakToMean.toFixed(2)}</b>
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
            {L.energyRatioReadout}:{' '}
            <bdi class="ltr">
              <b class="q">{model.energyRatio.toFixed(3)}</b>
            </bdi>
          </span>
        </div>
      }
      controls={
        <>
          <div class="group">
            {PRESET_IDS.map((id) => (
              <Toggle
                key={id}
                label={L.preset[id]}
                on={activePreset === id}
                onChange={() => {
                  setE0(PRESETS[id].e0);
                  setNIndex(PRESETS[id].nIndex);
                }}
                swatch={
                  id === 'sunlight'
                    ? 'var(--cold)'
                    : id === 'double'
                      ? 'var(--heat)'
                      : id === 'glass'
                        ? 'var(--work)'
                        : 'var(--accent)'
                }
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
            label={L.e0Slider}
            min={100}
            max={2000}
            step={2}
            value={e0}
            format={(v) => `${Math.round(v)} V/m`}
            onChange={(v) => setE0(cleanE0(v, base.e0))}
          />
          <Slider
            label={L.nSlider}
            min={1.0}
            max={2.0}
            step={0.1}
            value={nIndex}
            format={(v) => v.toFixed(1)}
            onChange={(v) => setNIndex(cleanNIndex(v, base.nIndex))}
          />
        </>
      }
    />
  );
}
