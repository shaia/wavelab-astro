/**
 * The course map: every module of WaveLab, in both languages, and the objectives of every
 * written lesson.
 *
 * The Parts follow the twelve topics of HUJI 77305 "Waves and Optics" in syllabus order
 * (docs/huji-77305-alignment.md): introduction, infinite string, finite string, energy,
 * reflection and transmission, longitudinal waves, dispersion and wave packets, higher
 * dimensions, geometrical optics, interference, diffraction, electromagnetic waves; then
 * further optics and electives. Teaching order is the order of `chapters`, which is also
 * numeric order; module numbers were reassigned for this order (src/lib/renumber-v2.json).
 *
 * Each module is a chapter on the platform, and its lesson is <module>.1: module 00 (phasors)
 * is lesson 0.1, module 11 (reflection and transmission) is lesson 11.1.
 *
 * Objective texts are plain text (lesson header, progress), no TeX. A formula inside Hebrew is
 * wrapped in U+2066 … U+2069 so the bidi algorithm keeps it in reading order.
 */

import type { Lang } from './i18n';

export type Text = Record<Lang, string>;

export interface Objective {
  id: string;
  text: Text;
}

export interface PlannedLesson {
  id: string;
  title: Text;
  objectives: Objective[];
}

/** The twelve topics of HUJI 77305 "Waves and Optics", in syllabus order, then the extensions. */
export type Part =
  | 'intro'
  | 'infiniteString'
  | 'finiteString'
  | 'energy'
  | 'boundaries'
  | 'longitudinal'
  | 'dispersion'
  | 'higherDimensions'
  | 'geometricOptics'
  | 'interference'
  | 'diffraction'
  | 'em'
  | 'beyond'
  | 'advanced';

export interface Chapter {
  /** the module number */
  n: number;
  part: Part;
  title: Text;
  lessons: PlannedLesson[];
}

export const PARTS: Record<Part, Text> = {
  intro: { en: '1 · Introduction: complex numbers, linear response, Fourier', he: '1 · מבוא: מספרים מרוכבים, תגובה ליניארית, פורייה' },
  infiniteString: { en: '2 · Transverse waves on an infinite string', he: '2 · גלי רוחב במיתר אינסופי' },
  finiteString: { en: '3 · Transverse waves on a finite string', he: '3 · גלי רוחב במיתר סופי' },
  energy: { en: '4 · Energy of waves', he: '4 · אנרגיה של גלים' },
  boundaries: { en: '5 · Reflection and transmission of waves', he: '5 · החזרה והעברה של גלים' },
  longitudinal: { en: '6 · Longitudinal waves', he: '6 · גלי אורך' },
  dispersion: { en: '7 · Dispersion and wave packets', he: '7 · נפיצה וחבילות גלים' },
  higherDimensions: { en: '8 · Waves in higher dimensions', he: '8 · גלים בממדים גבוהים' },
  geometricOptics: { en: '9 · Geometrical optics', he: '9 · אופטיקה גאומטרית' },
  interference: { en: '10 · Interference', he: '10 · התאבכות' },
  diffraction: { en: '11 · Diffraction', he: '11 · עקיפה' },
  em: { en: '12 · Electromagnetic waves', he: '12 · גלים אלקטרומגנטיים' },
  beyond: { en: 'Further optics: polarization calculus, Fourier optics, photonics', he: 'אופטיקה מתקדמת: חשבון קיטוב, אופטיקת פורייה, פוטוניקה' },
  advanced: { en: 'Advanced electives', he: 'נושאים מתקדמים' },
};

const LRI = '⁦';
const PDI = '⁩';
export const f = (formula: string) => `${LRI}${formula}${PDI}`;

/** A module not yet moved to this platform: one planned lesson, titled like the module. */
const planned = (n: number, part: Part, en: string, he: string): Chapter => ({
  n,
  part,
  title: { en, he },
  lessons: [{ id: `${n}.1`, title: { en, he }, objectives: [] }],
});

export const chapters: Chapter[] = [
  {
    n: 0,
    part: 'intro',
    title: { en: 'Phasors: the language of waves', he: 'פאזורים: שפת הגלים' },
    lessons: [
      {
        id: '0.1',
        title: { en: 'Phasors: the language of waves', he: 'פאזורים: שפת הגלים' },
        objectives: [
          {
            id: 'OBJ-0.1-1',
            text: {
              en: 'Represent a harmonic oscillation as a rotating complex amplitude and convert both ways between amplitude-and-phase and phasor forms.',
              he: 'לייצג תנודה הרמונית כמשרעת מרוכבת מסתובבת, ולהמיר בשני הכיוונים בין ייצוג של משרעת ומופע לייצוג פאזורי.',
            },
          },
          {
            id: 'OBJ-0.1-2',
            text: {
              en: 'Predict the amplitude of a superposition of equal-frequency oscillations by phasor addition, using A^2 = A1^2 + A2^2 + 2 A1 A2 cos(delta).',
              he: `לחזות את משרעת הסופרפוזיציה של תנודות בנות אותה תדירות באמצעות חיבור פאזורים, תוך שימוש ב-${f('A^2 = A1^2 + A2^2 + 2 A1 A2 cos(delta)')}.`,
            },
          },
          {
            id: 'OBJ-0.1-3',
            text: {
              en: 'Explain why the sum of two same-frequency harmonics is harmonic at that frequency, and why nearby frequencies produce beats instead.',
              he: 'להסביר מדוע סכום של שני הרמוניים בני אותה תדירות הוא הרמוני באותה תדירות, ומדוע תדירויות קרובות מייצרות פעימות במקום זאת.',
            },
          },
          {
            id: 'OBJ-0.1-4',
            text: {
              en: 'Distinguish coherent addition (amplitude proportional to N) from random-phase addition (amplitude proportional to sqrt(N)) and justify both scalings.',
              he: `להבחין בין חיבור קוהרנטי (משרעת פרופורציונית ל-${f('N')}) לבין חיבור במופעים אקראיים (משרעת פרופורציונית ל-${f('sqrt(N)')}), ולנמק את שני חוקי הגידול.`,
            },
          },
          {
            id: 'OBJ-0.1-5',
            text: {
              en: 'State the course phase convention and apply it consistently — phasor A e^(-i phi), time factor e^(-i omega t), clockwise rotation.',
              he: `לנסח את מוסכמת המופע של הקורס וליישם אותה בעקביות — הפאזור ${f('A e^(−i phi)')}, גורם הזמן ${f('e^(−i omega t)')}, סיבוב בכיוון השעון.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 1,
    part: 'intro',
    title: { en: 'The simple harmonic oscillator', he: 'המתנד ההרמוני הפשוט' },
    lessons: [
      {
        id: '1.1',
        title: { en: 'The simple harmonic oscillator', he: 'המתנד ההרמוני הפשוט' },
        objectives: [
          {
            id: 'OBJ-1.1-1',
            text: {
              en: "Derive m x'' + k x = 0 from Newton's law and the linear restoring force, and solve it as x(t) = A cos(omega0 t + phi) with omega0 = sqrt(k/m).",
              he: `לגזור את ${f("m x'' + k x = 0")} מחוק ניוטון ומהכוח המחזיר הליניארי, ולפתור אותה כ-${f('x(t) = A cos(omega0 t + phi)')} כאשר ${f('omega0 = sqrt(k/m)')}.`,
            },
          },
          {
            id: 'OBJ-1.1-2',
            text: {
              en: 'Convert initial conditions (x0, v0) into amplitude and phase, and predict the full trajectory from them.',
              he: `להמיר תנאי התחלה ${f('(x0, v0)')} למשרעת ולמופע, ולחזות מהם את מסלול התנועה המלא.`,
            },
          },
          {
            id: 'OBJ-1.1-3',
            text: {
              en: 'Explain why the period is independent of amplitude, and predict how it responds to changes of mass and stiffness.',
              he: 'להסביר מדוע זמן המחזור אינו תלוי במשרעת, ולחזות כיצד הוא משתנה בעקבות שינויים במסה ובקבוע הקפיץ.',
            },
          },
          {
            id: 'OBJ-1.1-4',
            text: {
              en: 'Track the energy exchange between kinetic and potential forms, and read a phase-space diagram of the motion.',
              he: 'לעקוב אחר חילופי האנרגיה בין הצורה הקינטית לפוטנציאלית, ולקרוא דיאגרמת מרחב פאזה של התנועה.',
            },
          },
          {
            id: 'OBJ-1.1-5',
            text: {
              en: 'Explain via Taylor expansion why almost every stable equilibrium oscillates harmonically for small displacements, and state where the model fails.',
              he: 'להסביר, באמצעות פיתוח טיילור, מדוע כמעט כל שיווי משקל יציב מתנודד הרמונית בהזזות קטנות, ולנסח היכן המודל נכשל.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 2,
    part: 'intro',
    title: { en: 'Damping, resonance and the quality factor', he: 'ריסון, תהודה ומקדם הטיב' },
    lessons: [
      {
        id: '2.1',
        title: { en: 'Damping, resonance and the quality factor', he: 'ריסון, תהודה ומקדם הטיב' },
        objectives: [
          {
            id: 'OBJ-2.1-1',
            text: {
              en: "Solve m x'' + b x' + k x = 0 in the underdamped, critical and overdamped regimes, classify a system from gamma = b/m against 2 omega0, and sketch each.",
              he: `לפתור את ${f("m x'' + b x' + k x = 0")} במשטרי תת-ריסון, ריסון קריטי וריסון-יתר, לסווג מערכת לפי ${f('gamma = b/m')} מול ${f('2 omega0')}, ולשרטט כל אחד מהם.`,
            },
          },
          {
            id: 'OBJ-2.1-2',
            text: {
              en: 'Solve the driven oscillator by the complex-amplitude method — divide out the time factor — obtaining X = (F0/m) / (omega0^2 - omega^2 - i gamma omega).',
              he: `לפתור את המתנד המונע בשיטת המשרעת המרוכבת — לחלק בגורם הזמן — ולקבל ${f('X = (F0/m) / (omega0^2 − omega^2 − i gamma omega)')}.`,
            },
          },
          {
            id: 'OBJ-2.1-3',
            text: {
              en: 'Read amplitude and phase response curves — lag 0 -> pi/2 -> pi, peak at omega0 sqrt(1 - 1/(2 Q^2)) existing only for Q > 1/sqrt(2), and |X(omega0)| = Q F0/k.',
              he: `לקרוא עקומות תגובת משרעת ומופע — פיגור ${f('0 -> pi/2 -> pi')}, שיא ב-${f('omega0 sqrt(1 − 1/(2 Q^2))')} הקיים רק עבור ${f('Q > 1/sqrt(2)')}, ו-${f('|X(omega0)| = Q F0/k')}.`,
            },
          },
          {
            id: 'OBJ-2.1-4',
            text: {
              en: 'Extract Q = omega0/gamma three equivalent ways — energy decay per radian of a ringdown, bandwidth omega0/Delta omega, and phase slope 2Q/omega0 at resonance.',
              he: `לחלץ את ${f('Q = omega0/gamma')} בשלוש דרכים שקולות — דעיכת אנרגיה לרדיאן בדעיכה חופשית, רוחב פס ${f('omega0/Delta omega')}, ושיפוע המופע ${f('2Q/omega0')} בתהודה.`,
            },
          },
          {
            id: 'OBJ-2.1-5',
            text: {
              en: 'Decompose driven motion into a decaying transient plus a steady state, and estimate the takeover time 2/gamma, about Q/pi periods.',
              he: `לפרק תנועה מונעת לתגובת מעבר דועכת ולמצב מתמיד, ולאמוד את זמן ההשתלטות ${f('2/gamma')}, כלומר בערך ${f('Q/pi')} מחזורים.`,
            },
          },
          {
            id: 'OBJ-2.1-6',
            text: {
              en: 'Identify the high-Q power response as a Lorentzian of full width gamma, and transfer Q-and-bandwidth reasoning to cavities, atoms and circuits.',
              he: `לזהות את תגובת ההספק בגבול ${f('Q')} גבוה כלורנציאן ברוחב מלא ${f('gamma')}, ולהעביר חשיבה של ${f('Q')} ורוחב פס למהודים, לאטומים ולמעגלים חשמליים.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 3,
    part: 'intro',
    title: { en: 'Fourier series', he: 'טורי פורייה' },
    lessons: [
      {
        id: '3.1',
        title: { en: 'Fourier series: periodic signals as harmonic sums', he: 'טורי פורייה: אותות מחזוריים כסכומים הרמוניים' },
        objectives: [
          {
            id: 'OBJ-3.1-1',
            text: {
              en: 'Compute Fourier coefficients c_n = (1/T) integral over one period of f(t) e^(-i n omega0 t) dt using orthogonality, and read |c_n| and arg(c_n) as the size and timing of the nth harmonic.',
              he: `לחשב מקדמי פורייה ${f('c_n = (1/T)')} אינטגרל על מחזור אחד של ${f('f(t) e^(−i n omega0 t) dt')} באמצעות אורתוגונליות, ולקרוא את ${f('|c_n|')} ואת ${f('arg(c_n)')} כגודל וכתזמון של ההרמוניה ה-${f('n')}.`,
            },
          },
          {
            id: 'OBJ-3.1-2',
            text: {
              en: 'Predict from symmetry alone which harmonics a waveform contains — even/odd symmetry and half-wave symmetry — before computing any integral.',
              he: 'לחזות מתוך סימטריה בלבד אילו הרמוניות מכיל גל — סימטריה זוגית/אי-זוגית וסימטריית חצי-מחזור — לפני חישוב של אינטגרל כלשהו.',
            },
          },
          {
            id: 'OBJ-3.1-3',
            text: {
              en: 'Relate smoothness to coefficient decay (a jump gives 1/n, a corner 1/n^2) and identify the Gibbs overshoot as a fixed 8.9 percent of the jump that no number of terms removes.',
              he: `לקשר בין חלקות לבין קצב הדעיכה של המקדמים (קפיצה נותנת ${f('1/n')}, פינה נותנת ${f('1/n^2')}) ולזהות את גלישת גיבס כ-${f('8.9%')} קבועים מגובה הקפיצה שאף מספר איברים אינו מסלק.`,
            },
          },
          {
            id: 'OBJ-3.1-4',
            text: {
              en: 'Predict the steady-state response of a damped driven oscillator to a periodic non-sinusoidal drive by weighting each harmonic with the module 02 response curve.',
              he: 'לחזות את התגובה במצב מתמיד של מתנד מרוסן ומונע להנעה מחזורית שאינה סינוסואידלית, על ידי שקלול כל הרמוניה בעקומת התגובה של מודול 02.',
            },
          },
          {
            id: 'OBJ-3.1-5',
            text: {
              en: 'Convert between time-domain and spectrum descriptions of the square, triangle, sawtooth and pulse-train waveforms.',
              he: 'להמיר בין תיאור בתחום הזמן לתיאור ספקטרלי עבור הגל הריבועי, גל המשולש, גל המסור ורכבת הפולסים.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 4,
    part: 'intro',
    title: { en: 'The Fourier transform and convolution', he: 'התמרת פורייה וקונבולוציה' },
    lessons: [
      {
        id: '4.1',
        title: { en: 'The Fourier transform and convolution', he: 'התמרת פורייה וקונבולוציה' },
        objectives: [
          {
            id: 'OBJ-4.1-1',
            text: {
              en: 'State the transform pair — forward integral of f(t) e^(-i omega t) dt, inverse (1/2 pi) times the integral of F(omega) e^(+i omega t) d omega — derive it as the T to infinity limit of the series, and say where the course phasor lands in the spectrum.',
              he: `לנסח את זוג ההתמרה — אינטגרל קדימה של ${f('f(t) e^(−i omega t) dt')}, והופכי ${f('1/(2 pi)')} כפול האינטגרל של ${f('F(omega) e^(+i omega t) d omega')} — לגזור אותו כגבול ${f('T → ∞')} של הטור, ולומר היכן נוחת הפאזור של הקורס בספקטרום.`,
            },
          },
          {
            id: 'OBJ-4.1-2',
            text: {
              en: 'Use the pair zoo (rect and sinc, Gaussian and Gaussian, one-sided exponential and Lorentzian, comb and comb) to sketch spectra without evaluating an integral.',
              he: 'להשתמש בגן החיות של הזוגות (מלבן וסינק, גאוסיאן וגאוסיאן, מעריכית חד-צדדית ולורנציאן, מסרק ומסרק) כדי לשרטט ספקטרומים בלי לחשב אינטגרל.',
            },
          },
          {
            id: 'OBJ-4.1-3',
            text: {
              en: 'State and apply the convolution theorem in both directions — convolving in time multiplies spectra, multiplying in time convolves them.',
              he: 'לנסח וליישם את משפט הקונבולוציה בשני הכיוונים — קונבולוציה בזמן מכפילה ספקטרומים, הכפלה בזמן מבצעת קונבולוציה שלהם.',
            },
          },
          {
            id: 'OBJ-4.1-4',
            text: {
              en: 'Use Delta t times Delta omega >= 1/2 to estimate bandwidth from duration and duration from bandwidth, and name the shape that achieves equality.',
              he: `להשתמש ב-${f('Delta t · Delta omega >= 1/2')} כדי לאמוד רוחב פס מתוך משך זמן ומשך זמן מתוך רוחב פס, ולנקוב בצורה המשיגה שוויון.`,
            },
          },
          {
            id: 'OBJ-4.1-5',
            text: {
              en: 'Compute a correctly scaled spectrum of sampled data with the FFT and diagnose aliasing, spectral leakage, and what zero-padding does and does not buy.',
              he: 'לחשב ספקטרום מנורמל נכון של נתונים דגומים באמצעות FFT ולאבחן קיפול תדרים, זליגה ספקטרלית, ומה ריפוד באפסים קונה ומה לא.',
            },
          },
          {
            id: 'OBJ-4.1-6',
            text: {
              en: 'Explain what the complex phase of a spectrum carries, and why reconstructing a signal from its magnitude spectrum alone fails.',
              he: 'להסביר מה נושא המופע המרוכב של ספקטרום, ומדוע שחזור אות מספקטרום הגודל שלו בלבד נכשל.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 5,
    part: 'intro',
    title: { en: 'Impulse response: the oscillator as a linear system', he: 'תגובת מתקף: המתנד כמערכת ליניארית' },
    lessons: [
      {
        id: '5.1',
        title: { en: 'Impulse response: the oscillator as a linear system', he: 'תגובת מתקף: המתנד כמערכת ליניארית' },
        objectives: [
          {
            id: 'OBJ-5.1-1',
            text: {
              en: 'Define the impulse response G(t) as the motion after a unit impulse, G(t) = e^(-gamma t/2) sin(omega_d t) / (m omega_d) for t >= 0 and zero before, and account for each feature — starts at zero, leaves at slope 1/m, rings at omega_d, decays at gamma/2.',
              he: `להגדיר את תגובת המתקף ${f('G(t)')} כתנועה שלאחר מתקף יחידה, ${f('G(t) = e^(−gamma t/2) sin(omega_d t) / (m omega_d)')} עבור ${f('t >= 0')} ואפס לפני כן, ולהסביר כל תכונה שלה — מתחילה באפס, יוצאת בשיפוע ${f('1/m')}, מצלצלת ב-${f('omega_d')} ודועכת בקצב ${f('gamma/2')}.`,
            },
          },
          {
            id: 'OBJ-5.1-2',
            text: {
              en: "Predict the response to an arbitrary force as the convolution x(t) = integral up to t of G(t - t') F(t') dt', read it as a superposition of kicks, and evaluate it numerically for steps, ramps and bursts.",
              he: `לחזות את התגובה לכוח שרירותי כקונבולוציה ${f('x(t)')} — אינטגרל עד ${f('t')} של ${f("G(t − t') F(t') dt'")} — לקרוא אותה כסופרפוזיציה של בעיטות, ולחשב אותה נומרית עבור מדרגות, רמפות ומטחים.`,
            },
          },
          {
            id: 'OBJ-5.1-3',
            text: {
              en: "State that the transform of G is the complex frequency response H(omega) = (1/m) / (omega0^2 - omega^2 + i gamma omega), connect it to module 02's steady-state amplitude, and use x-hat = H F-hat.",
              he: `לנסח שההתמרה של ${f('G')} היא תגובת התדר המרוכבת ${f('H(omega) = (1/m) / (omega0^2 − omega^2 + i gamma omega)')}, לקשר אותה למשרעת המצב המתמיד של מודול 02, ולהשתמש ב-${f('x̂ = H F̂')}.`,
            },
          },
          {
            id: 'OBJ-5.1-4',
            text: {
              en: "Use causality — G = 0 for t < 0 — to constrain any response, so that nothing moves before the force starts and x(t) cannot depend on F(t') for any t' > t.",
              he: `להשתמש בסיבתיות — ${f('G = 0')} עבור ${f('t < 0')} — כדי להגביל כל תגובה, כך ששום דבר אינו נע לפני שהכוח מתחיל ו-${f('x(t)')} אינו יכול להיות תלוי ב-${f("F(t')")} עבור אף ${f("t' > t")}.`,
            },
          },
          {
            id: 'OBJ-5.1-5',
            text: {
              en: 'Translate the oscillator into the series RLC circuit via m <-> L, b <-> R, k <-> 1/C, with x <-> q and F <-> V, carrying G, Q and H(omega) across unchanged.',
              he: `לתרגם את המתנד למעגל ${f('RLC')} טורי לפי ${f('m <-> L')}, ${f('b <-> R')}, ${f('k <-> 1/C')}, עם ${f('x <-> q')} ו-${f('F <-> V')}, ולהעביר את ${f('G')}, את ${f('Q')} ואת ${f('H(omega)')} ללא שינוי.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 6,
    part: 'infiniteString',
    title: { en: 'Coupled oscillators: the sympathy of pendulums', he: 'מתנדים מצומדים: הסימפתיה של המטוטלות' },
    lessons: [
      {
        id: '6.1',
        title: { en: 'Coupled oscillators: the sympathy of pendulums', he: 'מתנדים מצומדים: הסימפתיה של המטוטלות' },
        objectives: [
          {
            id: 'OBJ-6.1-1',
            text: {
              en: "Write the equations of motion of two coupled oscillators in the matrix form M x'' + K x = 0, and assemble M and K for given masses and springs.",
              he: `לרשום את משוואות התנועה של שני מתנדים מצומדים בצורה המטריצית ${f("M x'' + K x = 0")}, ולהרכיב את ${f('M')} ואת ${f('K')} עבור מסות וקפיצים נתונים.`,
            },
          },
          {
            id: 'OBJ-6.1-2',
            text: {
              en: 'Identify from simulation the initial conditions under which the pair oscillates at a single frequency with no energy exchange, and define those motions as the normal modes.',
              he: 'לזהות מתוך סימולציה את תנאי ההתחלה שבהם הזוג מתנודד בתדירות יחידה ללא חילופי אנרגיה, ולהגדיר תנועות אלה כאופנים נורמליים.',
            },
          },
          {
            id: 'OBJ-6.1-3',
            text: {
              en: 'Predict the energy-exchange period of two weakly coupled identical oscillators from the mode splitting, T_ex = 2 pi / (omega_a - omega_s), and connect the exchange to beats between the two mode frequencies.',
              he: `לחזות את מחזור חילופי האנרגיה של שני מתנדים זהים מצומדים חלושות מתוך פיצול האופנים, ${f('T_ex = 2 pi / (omega_a − omega_s)')}, ולקשר את החילופין לפעימות בין שתי תדירויות האופנים.`,
            },
          },
          {
            id: 'OBJ-6.1-4',
            text: {
              en: 'Decouple the pair with the normal coordinates q_pm = (x1 pm x2)/sqrt(2), and show that each obeys an independent single-oscillator equation.',
              he: `לפרק את הזוג בעזרת הקואורדינטות הנורמליות ${f('q_pm = (x1 ± x2)/sqrt(2)')}, ולהראות שכל אחת מהן מקיימת משוואה בלתי תלויה של מתנד יחיד.`,
            },
          },
          {
            id: 'OBJ-6.1-5',
            text: {
              en: 'Estimate the mode splitting in the weak-coupling limit as omega_a - omega_s approx omega0 k_c / k for k_c << k, and classify coupling as weak or strong by comparing the splitting with omega0.',
              he: `לאמוד את פיצול האופנים בגבול הצימוד החלש כ-${f('omega_a − omega_s ≈ omega0 k_c / k')} עבור ${f('k_c << k')}, ולסווג צימוד כחלש או חזק על ידי השוואת הפיצול ל-${f('omega0')}.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 7,
    part: 'infiniteString',
    title: { en: 'Normal modes: the right basis, the N-mass chain, and the road to the continuum', he: 'אופנים נורמליים: הבסיס הנכון, שרשרת N המסות והדרך לרצף' },
    lessons: [
      {
        id: '7.1',
        title: { en: 'Normal modes: the right basis, the N-mass chain, and the road to the continuum', he: 'אופנים נורמליים: הבסיס הנכון, שרשרת N המסות והדרך לרצף' },
        objectives: [
          {
            id: 'OBJ-7.1-1',
            text: {
              en: 'Formulate the normal-mode problem as the generalized eigenvalue problem K a = omega^2 M a, solve it numerically, and interpret the eigenvalues as squared mode frequencies and the eigenvectors as mode shapes.',
              he: `לנסח את בעיית האופנים הנורמליים כבעיית הערכים העצמיים המוכללת ${f('K a = omega^2 M a')}, לפתור אותה נומרית, ולפרש את הערכים העצמיים כריבועי תדירויות האופנים ואת הווקטורים העצמיים כצורות האופנים.`,
            },
          },
          {
            id: 'OBJ-7.1-2',
            text: {
              en: 'Decompose arbitrary initial conditions into modal coordinates using M-orthogonality, and predict the motion as a sum of independent oscillators.',
              he: `לפרק תנאי התחלה שרירותיים לקואורדינטות נורמליות באמצעות ${f('M')}-אורתוגונליות, ולחזות את התנועה כסכום של מתנדים בלתי תלויים.`,
            },
          },
          {
            id: 'OBJ-7.1-3',
            text: {
              en: 'State and use the fixed-end chain results — shapes a_p(j) ~ sin(p pi j/(N+1)) and frequencies omega_p = 2 sqrt(k_s/m) sin(p pi/(2(N+1))), with exactly N modes.',
              he: `לנסח ולהשתמש בתוצאות שרשרת בעלת קצוות קבועים — צורות ${f('a_p(j) ~ sin(p pi j/(N+1))')} ותדירויות ${f('omega_p = 2 sqrt(k_s/m) sin(p pi/(2(N+1)))')}, עם בדיוק ${f('N')} אופנים.`,
            },
          },
          {
            id: 'OBJ-7.1-4',
            text: {
              en: 'Plot and interpret the chain dispersion relation omega(k) = 2 sqrt(k_s/m) |sin(k a/2)| — the linear small-k regime with slope c = a sqrt(k_s/m), and the cutoff at the band edge k = pi/a.',
              he: `לשרטט ולפרש את יחס הנפיצה של השרשרת ${f('omega(k) = 2 sqrt(k_s/m) |sin(k a/2)|')} — התחום הליניארי ב-${f('k')} קטן עם שיפוע ${f('c = a sqrt(k_s/m)')}, והקטעון בקצה הסרט ${f('k = pi/a')}.`,
            },
          },
          {
            id: 'OBJ-7.1-5',
            text: {
              en: 'Measure the continuum limit — show that the low chain modes converge to omega_p -> p pi c / L with a relative error scaling as 1/N^2 on a log-log plot.',
              he: `למדוד את גבול הרצף — להראות שהאופנים הנמוכים של השרשרת מתכנסים אל ${f('omega_p → p pi c / L')} עם שגיאה יחסית הדועכת כ-${f('1/N^2')} בגרף לוג-לוג.`,
            },
          },
          {
            id: 'OBJ-7.1-6',
            text: {
              en: 'Explain why modal energies are separately conserved while site energies are exchanged, and use the distinction to choose the right picture for a given question.',
              he: 'להסביר מדוע אנרגיות האופנים נשמרות בנפרד בעוד אנרגיות האתרים מתחלפות, ולהשתמש בהבחנה כדי לבחור את התמונה הנכונה לשאלה נתונה.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 8,
    part: 'infiniteString',
    title: { en: 'The wave equation: oscillations acquire space', he: 'משוואת הגלים: תנודות רוכשות מרחב' },
    lessons: [
      {
        id: '8.1',
        title: { en: 'The wave equation: oscillations acquire space', he: 'משוואת הגלים: תנודות רוכשות מרחב' },
        objectives: [
          {
            id: 'OBJ-8.1-1',
            text: {
              en: "Derive d^2y/dt^2 = v^2 d^2y/dx^2 two ways — continuum limit of the coupled-mass chain, and Newton for a string element under tension — stating the small-slope assumption |dy/dx| << 1 both routes require.",
              he: `לגזור את ${f('d^2y/dt^2 = v^2 d^2y/dx^2')} בשתי דרכים — גבול הרצף של שרשרת המסות המצומדות, וחוק ניוטון עבור אלמנט מיתר תחת מתיחות — ולנסח את הנחת השיפועים הקטנים ${f('|dy/dx| << 1')} ששתי הדרכים דורשות.`,
            },
          },
          {
            id: 'OBJ-8.1-2',
            text: {
              en: 'Verify that y = f(x - v t) + g(x + v t) solves the wave equation for any twice-differentiable f, g, and identify v = sqrt(T/mu) as fixed by the medium.',
              he: `לאמת ש-${f('y = f(x − v t) + g(x + v t)')} פותר את משוואת הגלים לכל ${f('f, g')} גזירות פעמיים, ולזהות ש-${f('v = sqrt(T/mu)')} נקבעת על ידי התווך.`,
            },
          },
          {
            id: 'OBJ-8.1-3',
            text: {
              en: "Solve the initial-value problem by d'Alembert — split a pluck (shape, no velocity) into half-amplitude counter-propagating copies; integrate a strike (velocity, no shape).",
              he: `לפתור את בעיית תנאי ההתחלה באמצעות פתרון ד'אלמבר — לפצל פריטה (צורה ללא מהירות) לשני עותקים בחצי משרעת הנעים בכיוונים מנוגדים; ולבצע אינטגרציה של מכה (מהירות ללא צורה).`,
            },
          },
          {
            id: 'OBJ-8.1-4',
            text: {
              en: 'Predict how pulse speed responds to tension, density, amplitude, and shape (only T and mu matter), and check omega = v k for sinusoidal waves.',
              he: `לחזות כיצד מהירות פולס מגיבה למתיחות, צפיפות, משרעת וצורה (רק ${f('T')} ו-${f('mu')} קובעים), ולבדוק את ${f('omega = v k')} עבור גלים סינוסואידליים.`,
            },
          },
          {
            id: 'OBJ-8.1-5',
            text: {
              en: 'Integrate the wave equation with a leapfrog scheme, state the CFL condition v dt/dx <= 1, and recognise its violation in a solution.',
              he: `לפתור נומרית את משוואת הגלים בשיטת דילוג-צפרדע, לנסח את תנאי ${f('CFL')} (${f('v dt/dx <= 1')}), ולזהות את הפרתו בפתרון.`,
            },
          },
          {
            id: 'OBJ-8.1-6',
            text: {
              en: 'Explain what travels and what does not — the disturbance moves at v while each medium element moves transversely about its rest position.',
              he: `להסביר מה מתקדם ומה אינו מתקדם — ההפרעה נעה במהירות ${f('v')} בעוד כל אלמנט של התווך נע לרוחב סביב מצב המנוחה שלו.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 9,
    part: 'finiteString',
    title: { en: 'Standing waves: boundaries quantize', he: 'גלים עומדים: תנאי שפה מקוונטטים' },
    lessons: [
      {
        id: '9.1',
        title: { en: 'Standing waves: boundaries quantize', he: 'גלים עומדים: תנאי שפה מקוונטטים' },
        objectives: [
          {
            id: 'OBJ-9.1-1',
            text: {
              en: 'Derive the standing wave 2A sin(kx) sin(omega t) as the superposition of two counter-propagating travelling waves and read nodes and antinodes off the pointwise phasor sum.',
              he: `לגזור את הגל העומד ${f('2A sin(kx) sin(omega t)')} כסופרפוזיציה של שני גלים מתקדמים בכיוונים מנוגדים ולקרוא נקודות צומת ובטנים מסכום הפאזורים הנקודתי.`,
            },
          },
          {
            id: 'OBJ-9.1-2',
            text: {
              en: 'Impose fixed-fixed, fixed-free, and free-free boundary conditions and derive the allowed wavenumbers (k_n = n pi/L; (n - 1/2) pi/L; n pi/L) and mode shapes, explaining why boundaries make the spectrum discrete.',
              he: `להציב תנאי שפה קבוע–קבוע, קבוע–חופשי וחופשי–חופשי ולגזור את מספרי הגל המותרים (${f('k_n = n pi/L; (n − 1/2) pi/L; n pi/L')}) וצורות האופנים, ולהסביר מדוע תנאי השפה הופכים את הספקטרום לבדיד.`,
            },
          },
          {
            id: 'OBJ-9.1-3',
            text: {
              en: 'Decompose an arbitrary initial shape into modes via a_n = <psi0, phi_n> and predict from the pluck position which harmonics are loud and which are absent.',
              he: `לפרק צורה התחלתית שרירותית לאופנים באמצעות ${f('a_n = <psi0, phi_n>')} ולחזות ממיקום הפריטה אילו הרמוניות חזקות ואילו חסרות.`,
            },
          },
          {
            id: 'OBJ-9.1-4',
            text: {
              en: 'Evolve psi(x,t) = sum a_n phi_n(x) cos(omega_n t) and explain why each mode is an independent harmonic oscillator.',
              he: `לקדם בזמן את ${f('psi(x,t) = sum a_n phi_n(x) cos(omega_n t)')} ולהסביר מדוע כל אופן הוא מתנד הרמוני בלתי תלוי.`,
            },
          },
          {
            id: 'OBJ-9.1-5',
            text: {
              en: "Show that a standing wave's time-averaged energy flux is zero while energy oscillates between kinetic and potential within quarter-wavelength cells.",
              he: 'להראות ששטף האנרגיה הממוצע בזמן של גל עומד הוא אפס, בעוד האנרגיה מתנודדת בין אנרגיה קינטית לפוטנציאלית בתוך תאים באורך רבע אורך גל.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 10,
    part: 'energy',
    title: { en: 'Wave energy: what actually travels', he: 'אנרגיית גל: מה באמת מתקדם' },
    lessons: [
      {
        id: '10.1',
        title: { en: 'Wave energy: what actually travels', he: 'אנרגיית גל: מה באמת מתקדם' },
        objectives: [
          {
            id: 'OBJ-10.1-1',
            text: {
              en: 'Distinguish and compute three velocities — the transverse medium velocity dy/dt, the pattern velocity v, and the energy transport velocity P/u — and say which of them the medium fixes and which the source chooses.',
              he: `להבחין בין שלוש מהירויות ולחשב אותן — המהירות הרוחבית של התווך ${f('dy/dt')}, מהירות התבנית ${f('v')} ומהירות הסעת האנרגיה ${f('P/u')} — ולומר אילו מהן קובע התווך ואילו בוחר המקור.`,
            },
          },
          {
            id: 'OBJ-10.1-2',
            text: {
              en: 'Compute u_K = (1/2) mu (dy/dt)^2 and u_P = (1/2) T (dy/dx)^2 and locate where along a wave the energy sits.',
              he: `לחשב את ${f('u_K = (1/2) mu (dy/dt)^2')} ואת ${f('u_P = (1/2) T (dy/dx)^2')} ולאתר היכן לאורך הגל שוכנת האנרגיה.`,
            },
          },
          {
            id: 'OBJ-10.1-3',
            text: {
              en: 'Derive the energy flux P = -T (dy/dx)(dy/dt) and verify the local conservation law du/dt + dP/dx = 0.',
              he: `לגזור את שטף האנרגיה ${f('P = −T (dy/dx)(dy/dt)')} ולאמת את חוק השימור המקומי ${f('du/dt + dP/dx = 0')}.`,
            },
          },
          {
            id: 'OBJ-10.1-4',
            text: {
              en: 'Show that a travelling wave has u_K = u_P at every point and instant, that its energy travels at exactly v, and that a sinusoidal wave carries mean power (1/2) mu v omega^2 A^2.',
              he: `להראות שבגל מתקדם מתקיים ${f('u_K = u_P')} בכל נקודה ורגע, שהאנרגיה שלו מתקדמת בדיוק במהירות ${f('v')}, ושגל סינוסואידלי נושא הספק ממוצע ${f('(1/2) mu v omega^2 A^2')}.`,
            },
          },
          {
            id: 'OBJ-10.1-5',
            text: {
              en: "Contrast travelling and standing waves as energy transporters — the standing wave's time-averaged flux is zero everywhere.",
              he: 'להשוות בין גל מתקדם לגל עומד כמסיעי אנרגיה — השטף הממוצע בזמן של גל עומד הוא אפס בכל מקום.',
            },
          },
        ],
      },
    ],
  },
  {
    n: 11,
    part: 'boundaries',
    title: { en: 'Impedance: what decides how much comes back', he: 'עכבה: מה קובע כמה חוזר' },
    lessons: [
      {
        id: '11.1',
        title: { en: 'Impedance: what decides how much comes back', he: 'עכבה: מה קובע כמה חוזר' },
        objectives: [
          {
            id: 'OBJ-11.1-1',
            text: {
              en: 'Compute the impedance Z = sqrt(T mu) = mu v = T / v and interpret it as the transverse force per unit transverse velocity the medium presents to whatever drives it.',
              he: `לחשב את העכבה ${f('Z = sqrt(T mu) = mu v = T / v')} ולפרש אותה ככוח הרוחבי ליחידת מהירות רוחבית שהתווך מציב בפני כל מה שמניע אותו.`,
            },
          },
          {
            id: 'OBJ-11.1-2',
            text: {
              en: 'Apply the junction conditions — continuity of displacement and of transverse force — to derive r = (Z1 - Z2)/(Z1 + Z2) and t = 2 Z1/(Z1 + Z2) for displacement amplitudes, and check them against 1 + r = t.',
              he: `ליישם את תנאי הצומת — רציפות ההעתק ורציפות הכוח הרוחבי — כדי לגזור את ${f('r = (Z1 − Z2)/(Z1 + Z2)')} ואת ${f('t = 2 Z1/(Z1 + Z2)')} עבור משרעות העתק, ולבדוק אותם מול ${f('1 + r = t')}.`,
            },
          },
          {
            id: 'OBJ-11.1-3',
            text: {
              en: 'Predict pulse reflection at a fixed end (Z2 -> infinity, r = -1) and a free end (Z2 -> 0, r = +1) as limits of the junction formulas, including the sign of the reflected pulse.',
              he: `לחזות החזרת פולס מקצה קבוע (${f('Z2 → ∞, r = −1')}) ומקצה חופשי (${f('Z2 → 0, r = +1')}) כגבולות של נוסחאות הצומת, כולל סימן הפולס המוחזר.`,
            },
          },
          {
            id: 'OBJ-11.1-4',
            text: {
              en: 'Verify energy conservation R + T = 1 with R = r^2 and T = (Z2/Z1) t^2, and explain why t can exceed 1 while no energy is gained.',
              he: `לאמת שימור אנרגיה ${f('R + T = 1')} עם ${f('R = r^2')} ו-${f('T = (Z2/Z1) t^2')}, ולהסביר מדוע ${f('t')} יכול לעלות על ${f('1')} מבלי שמתווספת אנרגיה.`,
            },
          },
          {
            id: 'OBJ-11.1-5',
            text: {
              en: 'State the impedance-matching condition r = 0, give physical examples such as ultrasound gel and a terminated cable, and explain qualitatively why matching two given media needs an intermediate layer.',
              he: `לנסח את תנאי תיאום העכבות ${f('r = 0')}, לתת דוגמאות פיזיקליות כגון ג׳ל אולטרסאונד וכבל מותאם, ולהסביר איכותית מדוע תיאום בין שני תווכים נתונים מצריך שכבת ביניים.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 12,
    part: 'longitudinal',
    title: { en: 'Longitudinal waves and sound', he: 'גלי אורך וקול' },
    lessons: [
      {
        id: '12.1',
        title: { en: 'Longitudinal waves and sound', he: 'גלי אורך וקול' },
        objectives: [
          {
            id: 'OBJ-12.1-1',
            text: {
              en: "Derive the longitudinal wave equation xi_tt = (Y/rho) xi_xx for a thin elastic rod as the continuum limit of a mass-spring chain, and compute the bar speed c = sqrt(Y/rho).",
              he: `לגזור את משוואת גלי האורך ${f('xi_tt = (Y/rho) xi_xx')} למוט אלסטי דק כגבול הרצף של שרשרת מסות וקפיצים, ולחשב את מהירות הגל במוט ${f('c = sqrt(Y/rho)')}.`,
            },
          },
          {
            id: 'OBJ-12.1-2',
            text: {
              en: "Derive the speed of sound c = sqrt(B/rho) in a fluid from the acoustic pressure p = -B xi_x, and explain why sound in a gas is adiabatic (B = gamma p0, c = sqrt(gamma R T / M)), quantifying Newton's isothermal error.",
              he: `לגזור את מהירות הקול ${f('c = sqrt(B/rho)')} בזורם מן הלחץ האקוסטי ${f('p = −B xi_x')}, ולהסביר מדוע הקול בגז אדיאבטי (${f('B = gamma p0, c = sqrt(gamma R T / M)')}), תוך כימות השגיאה האיזותרמית של ניוטון.`,
            },
          },
          {
            id: 'OBJ-12.1-3',
            text: {
              en: 'Relate the displacement, particle-velocity and pressure waves of a travelling sound wave (p = rho c u, with pressure a quarter period out of step with displacement), and compute the intensity I = p0^2/(2 rho c) and the sound level in decibels.',
              he: `לקשר בין גלי ההעתק, מהירות החלקיקים והלחץ בגל קול מתקדם (${f('p = rho c u')}, כשהלחץ מוסט ברבע מחזור ביחס להעתק), ולחשב את העוצמה ${f('I = p0^2/(2 rho c)')} ואת רמת הקול בדציבלים.`,
            },
          },
          {
            id: 'OBJ-12.1-4',
            text: {
              en: 'Apply the end conditions of pipes and rods — a closed end is a displacement node and pressure antinode, an open end a pressure node — to find the normal modes: f_n = n c/(2L) for open-open and f_n = (2n - 1) c/(4L) for open-closed.',
              he: `ליישם את תנאי הקצה של צינורות ומוטות — קצה סגור הוא נקודת צומת של ההעתק ובטן של הלחץ, קצה פתוח הוא נקודת צומת של הלחץ — כדי למצוא את האופנים הנורמליים: ${f('f_n = n c/(2L)')} לצינור פתוח–פתוח ו-${f('f_n = (2n − 1) c/(4L)')} לצינור פתוח–סגור.`,
            },
          },
          {
            id: 'OBJ-12.1-5',
            text: {
              en: 'Use the acoustic impedance Z = rho c to compute pressure and displacement reflection at an interface (r_p = (Z2 - Z1)/(Z2 + Z1) = -r_xi), and explain why a closed end doubles the pressure while an open end inverts it.',
              he: `להשתמש בעכבה האקוסטית ${f('Z = rho c')} כדי לחשב החזרה של לחץ ושל העתק בממשק (${f('r_p = (Z2 − Z1)/(Z2 + Z1) = −r_xi')}), ולהסביר מדוע קצה סגור מכפיל את הלחץ ואילו קצה פתוח הופך את סימנו.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 13,
    part: 'dispersion',
    title: { en: 'Wave packets: phase and group velocity', he: 'חבילות גלים: מהירות פאזה ומהירות חבורה' },
    lessons: [
      {
        id: '13.1',
        title: { en: 'Wave packets: phase and group velocity', he: 'חבילות גלים: מהירות פאזה ומהירות חבורה' },
        objectives: [
          {
            id: 'OBJ-13.1-1',
            text: {
              en: 'Compute v_p = omega/k and v_g = d omega/dk for a given dispersion relation omega(k) and state which observable each velocity describes.',
              he: `לחשב את ${f('v_p = omega/k')} ואת ${f('v_g = d omega/dk')} עבור יחס נפיצה נתון ${f('omega(k)')} ולקבוע איזה גודל מדיד מתארת כל מהירות.`,
            },
          },
          {
            id: 'OBJ-13.1-2',
            text: {
              en: 'Derive the two-wavenumber beat in space: superposing k0 +/- dk gives a carrier at (k0, omega0) under an envelope moving at d omega/dk.',
              he: `לגזור את הפעימה המרחבית של שני מספרי גל: סופרפוזיציה של ${f('k0 ± dk')} נותנת גל נושא ב-${f('(k0, omega0)')} תחת מעטפת הנעה במהירות ${f('d omega/dk')}.`,
            },
          },
          {
            id: 'OBJ-13.1-3',
            text: {
              en: 'Construct a narrowband packet as a superposition of e^(i(kx - omega(k) t)) components and show via omega(k) ~ omega0 + v_g (k - k0) that the envelope translates rigidly at v_g.',
              he: `לבנות חבילת גלים צרת-סרט כסופרפוזיציה של רכיבי ${f('e^(i(kx − omega(k) t))')} ולהראות באמצעות ${f('omega(k) ~ omega0 + v_g (k − k0)')} שהמעטפת נעה בקשיחות במהירות ${f('v_g')}.`,
            },
          },
          {
            id: 'OBJ-13.1-4',
            text: {
              en: 'Extract v_g from envelope-centroid versus time measurements and verify the deep-water ratio v_g / v_p = 1/2.',
              he: `לחלץ את ${f('v_g')} ממדידות מרכז הכובד של המעטפת כפונקציה של הזמן ולאמת את היחס במים עמוקים ${f('v_g / v_p = 1/2')}.`,
            },
          },
          {
            id: 'OBJ-13.1-5',
            text: {
              en: 'Explain why a phase velocity above c does not violate relativity, and identify which velocity carries energy and information.',
              he: `להסביר מדוע מהירות פאזה גבוהה מ-${f('c')} אינה סותרת את תורת היחסות, ולזהות איזו מהירות נושאת אנרגיה ומידע.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 14,
    part: 'dispersion',
    title: { en: 'Dispersion: how media sort waves', he: 'נפיצה: כיצד תווכים ממיינים גלים' },
    lessons: [
      {
        id: '14.1',
        title: { en: 'Dispersion: how media sort waves', he: 'נפיצה: כיצד תווכים ממיינים גלים' },
        objectives: [
          {
            id: 'OBJ-14.1-1',
            text: {
              en: 'Classify a medium from its omega(k): compute v_p(k) and v_g(k) for the nondispersive, lattice, deep-water, and material-sketch families and read both off the curve as chord and tangent.',
              he: `לסווג תווך על פי ${f('omega(k)')}: לחשב את ${f('v_p(k)')} ואת ${f('v_g(k)')} עבור המשפחה חסרת הנפיצה, הסריג, מים עמוקים ומתאר החומר, ולקרוא את שתיהן מן העקומה כמיתר וכמשיק.`,
            },
          },
          {
            id: 'OBJ-14.1-2',
            text: {
              en: "Derive the Gaussian spreading law sigma(t) = sigma0 sqrt(1 + (t/tau)^2) with tau = 2 sigma0^2 / |omega''(k0)| from the quadratic spectral phase.",
              he: `לגזור את חוק ההתרחבות הגאוסית ${f('sigma(t) = sigma0 sqrt(1 + (t/tau)^2)')} עם ${f("tau = 2 sigma0^2 / |omega''(k0)|")} מתוך הפאזה הספקטרלית הריבועית.`,
            },
          },
          {
            id: 'OBJ-14.1-3',
            text: {
              en: 'Propagate an arbitrary packet under an arbitrary omega(k) by FFT -> multiply by e^(-i omega(k) t) -> inverse FFT, and justify each step.',
              he: `לקדם חבילת גלים שרירותית תחת ${f('omega(k)')} שרירותי באמצעות ${f('FFT')} ← כפל ב-${f('e^(−i omega(k) t)')} ← ${f('FFT')} הפוך, ולנמק כל שלב.`,
            },
          },
          {
            id: 'OBJ-14.1-4',
            text: {
              en: "Apply the bandwidth theorem to spreading: shorter pulses have wider bands and spread faster; estimate spreading for a fiber-like medium from |omega''|.",
              he: `ליישם את משפט רוחב הסרט להתרחבות: לפולסים קצרים יותר יש רוחב סרט רחב יותר והם מתרחבים מהר יותר; להעריך התרחבות בתווך דמוי סיב אופטי מתוך ${f("|omega''|")}.`,
            },
          },
          {
            id: 'OBJ-14.1-5',
            text: {
              en: 'Verify that dispersion conserves the norm and the magnitude spectrum, and describe the resulting chirp: the pulse is rearranged, never dissipated.',
              he: 'לאמת שנפיצה משמרת את הנורמה ואת ספקטרום הגודל, ולתאר את הצ׳ירפ המתקבל: הפולס מסודר מחדש ולעולם אינו מאבד אנרגיה בבליעה.',
            },
          },
        ],
      },
    ],
  },
  // Planned modules (docs/huji-77305-alignment.md)
  planned(15, 'higherDimensions', 'Waves in two and three dimensions: plane waves and the wave vector', 'גלים בשניים ובשלושה ממדים: גלים מישוריים ווקטור הגל'),
  planned(16, 'higherDimensions', 'Membranes, drums and spherical waves', 'ממברנות, תופים וגלים כדוריים'),
  {
    n: 17,
    part: 'geometricOptics',
    title: { en: "Reflection and refraction: three routes to Snell's law", he: 'החזרה ושבירה: שלוש דרכים לחוק סנל' },
    lessons: [
      {
        id: '17.1',
        title: { en: "Reflection and refraction: three routes to Snell's law", he: 'החזרה ושבירה: שלוש דרכים לחוק סנל' },
        objectives: [
          {
            id: 'OBJ-17.1-1',
            text: {
              en: 'Apply n1 sin(theta1) = n2 sin(theta2) to compute refraction angles, lateral slab shifts, and apparent depth, stating when a ray bends toward or away from the normal.',
              he: `להפעיל את ${f('n1 sin(theta1) = n2 sin(theta2)')} לחישוב זוויות שבירה, הזזה רוחבית בלוח מקביל ועומק מדומה, ולקבוע מתי הקרן נשברת אל האנך או ממנו.`,
            },
          },
          {
            id: 'OBJ-17.1-2',
            text: {
              en: "Derive Snell's law from the Huygens wavefront construction using wavelength compression lambda = lambda0 / n across a planar boundary.",
              he: `לגזור את חוק סנל מבניית חזיתות הגל של הויגנס תוך שימוש בהתכווצות אורך הגל ${f('lambda = lambda0 / n')} במעבר גבול מישורי.`,
            },
          },
          {
            id: 'OBJ-17.1-3',
            text: {
              en: "Derive both the law of reflection and Snell's law from phase matching at every interface point and instant, showing that omega and k_parallel are conserved across the boundary.",
              he: `לגזור הן את חוק ההחזרה והן את חוק סנל מהתאמת פאזה בכל נקודה ורגע על הגבול, ולהראות כי ${f('omega')} ו-${f('k_parallel')} נשמרים במעבר הגבול.`,
            },
          },
          {
            id: 'OBJ-17.1-4',
            text: {
              en: "State Fermat's principle of stationary time without teleology, verify numerically that dT/dx = 0 reproduces Snell's law, and explain stationary phase qualitatively.",
              he: `לנסח את עקרון פרמה של זמן סטציונרי ללא טלאולוגיה, לאמת נומרית כי ${f('dT/dx = 0')} משחזר את חוק סנל, ולהסביר איכותית פאזה סטציונרית.`,
            },
          },
          {
            id: 'OBJ-17.1-5',
            text: {
              en: 'Explain from boundary phase matching why frequency cannot change across a stationary interface while wavelength compresses as lambda2 = lambda1 (n1 / n2).',
              he: `להסביר מהתאמת פאזה בגבול מדוע התדירות אינה יכולה להשתנות במעבר גבול נייח בעוד אורך הגל מתקצר לפי ${f('lambda2 = lambda1 (n1 / n2)')}.`,
            },
          },
        ],
      },
    ],
  },
  planned(18, 'geometricOptics', 'Lenses and mirrors', 'עדשות ומראות'),
  planned(19, 'geometricOptics', 'Optical instruments', 'מכשירים אופטיים'),
  planned(20, 'interference', 'Two-beam interference', 'התאבכות שתי אלומות'),
  planned(21, 'interference', 'Thin films', 'שכבות דקות'),
  planned(22, 'interference', 'Michelson interferometry', 'אינטרפרומטריית מייקלסון'),
  planned(23, 'interference', 'Fabry–Pérot resonators', 'מהודי פברי–פרו'),
  planned(24, 'interference', 'Coherence', 'קוהרנטיות'),
  planned(25, 'diffraction', 'Huygens–Fresnel principle', 'עקרון הויגנס–פרנל'),
  planned(26, 'diffraction', 'Fraunhofer diffraction', 'עקיפת פראונהופר'),
  planned(27, 'diffraction', 'Apertures and resolution', 'מפתחים והפרדה'),
  planned(28, 'diffraction', 'Diffraction gratings', 'סריגי עקיפה'),
  planned(29, 'diffraction', 'Fresnel diffraction', 'עקיפת פרנל'),
  planned(30, 'diffraction', 'The Fourier-transforming lens', 'העדשה כמתמירת פורייה'),
  {
    n: 31,
    part: 'em',
    title: { en: "Maxwell's equations and the electromagnetic wave", he: 'משוואות מקסוול והגל האלקטרומגנטי' },
    lessons: [
      {
        id: '31.1',
        title: { en: "Maxwell's equations and the electromagnetic wave", he: 'משוואות מקסוול והגל האלקטרומגנטי' },
        objectives: [
          {
            id: 'OBJ-31.1-1',
            text: {
              en: "Derive the vacuum wave equation for E and B from Maxwell's equations via the curl-of-curl identity, and identify the wave speed as c = 1/sqrt(mu0 eps0).",
              he: `לגזור את משוואת הגלים בריק עבור ${f('E')} ו-${f('B')} ממשוואות מקסוול באמצעות זהות רוטור-של-רוטור, ולזהות את מהירות הגל כ-${f('c = 1/sqrt(mu0 eps0)')}.`,
            },
          },
          {
            id: 'OBJ-31.1-2',
            text: {
              en: 'Compute c from tabletop values of mu0 and eps0, and explain why agreement with the measured speed of light identifies light as an electromagnetic wave.',
              he: `לחשב את ${f('c')} מערכי מעבדה של ${f('mu0')} ו-${f('eps0')}, ולהסביר מדוע ההתאמה למהירות האור המדודה מזהה את האור כגל אלקטרומגנטי.`,
            },
          },
          {
            id: 'OBJ-31.1-3',
            text: {
              en: "Show from div E = 0 that plane electromagnetic waves are transverse, and from Faraday's law that B = (k_hat x E)/c — a right-handed E, B, k triad with B0 = E0/c.",
              he: `להראות מתוך ${f('div E = 0')} שגלים אלקטרומגנטיים מישוריים הם רוחביים, ומחוק פאראדיי כי ${f('B = (k_hat x E)/c')} — שלשה ימנית ${f('(E, B, k)')} עם ${f('B0 = E0/c')}.`,
            },
          },
          {
            id: 'OBJ-31.1-4',
            text: {
              en: 'Describe a plane wave by its phase fronts: planes of constant k . r - omega t, filling all space, advancing at c along k_hat, with omega = c |k|.',
              he: `לתאר גל מישורי באמצעות חזיתות הגל שלו: מישורים שבהם ${f('k . r − omega t')} קבועה, הממלאים את כל המרחב ומתקדמים במהירות ${f('c')} לאורך ${f('k_hat')}, עם ${f('omega = c |k|')}.`,
            },
          },
          {
            id: 'OBJ-31.1-5',
            text: {
              en: 'Place radio, microwave, visible, and X-ray radiation on the one dispersion relation omega = c |k|, stating what varies across the spectrum and what never does.',
              he: `למקם גלי רדיו, מיקרוגל, אור נראה וקרינת ${f('X')} על יחס הנפיצה היחיד ${f('omega = c |k|')}, ולקבוע מה משתנה לאורך הספקטרום ומה אינו משתנה לעולם.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 32,
    part: 'em',
    title: { en: 'Energy, irradiance, and the Poynting vector', he: 'אנרגיה, עוצמת קרינה ווקטור פוינטינג' },
    lessons: [
      {
        id: '32.1',
        title: { en: 'Energy, irradiance, and the Poynting vector', he: 'אנרגיה, עוצמת קרינה ווקטור פוינטינג' },
        objectives: [
          {
            id: 'OBJ-32.1-1',
            text: {
              en: "Derive Poynting's theorem from Maxwell's equations and interpret u = eps0 E^2/2 + B^2/(2 mu0) and S = E x B / mu0 as energy density and energy flux.",
              he: `לגזור את משפט פוינטינג ממשוואות מקסוול ולפרש את ${f('u = eps0 E^2/2 + B^2/(2 mu0)')} ואת ${f('S = E x B / mu0')} כצפיפות אנרגיה וכשטף אנרגיה.`,
            },
          },
          {
            id: 'OBJ-32.1-2',
            text: {
              en: 'Show that u_E = u_B for a plane wave and that S = c u k_hat instantaneously.',
              he: `להראות שמתקיים ${f('u_E = u_B')} בגל מישורי וכי ${f('S = c u k_hat')} בכל רגע ונקודה.`,
            },
          },
          {
            id: 'OBJ-32.1-3',
            text: {
              en: 'Time-average with <cos^2> = 1/2 to obtain I = (1/2) c eps0 E0^2, and recognize this identity as the origin of the 1/2 in every later intensity formula.',
              he: `למצע בזמן באמצעות ${f('<cos^2> = 1/2')} כדי לקבל ${f('I = (1/2) c eps0 E0^2')}, ולזהות זהות זו כמקור הגורם ${f('1/2')} בכל נוסחת עוצמה בהמשך הקורס.`,
            },
          },
          {
            id: 'OBJ-32.1-4',
            text: {
              en: 'Convert both ways between irradiance and field amplitude, in vacuum and in a transparent medium (I = (1/2) c eps0 n E0^2), attaching realistic magnitudes such as sunlight (~1 kW/m^2 -> E0 ~ 870 V/m, B0 ~ 3 uT).',
              he: `להמיר לשני הכיוונים בין עוצמת קרינה למשרעת השדה בריק ובתווך שקוף (${f('I = (1/2) c eps0 n E0^2')}), תוך התאמת סדרי גודל פיזיקליים כגון אור שמש (${f('~1 kW/m^2 -> E0 ~ 870 V/m, B0 ~ 3 uT')}).`,
            },
          },
          {
            id: 'OBJ-32.1-5',
            text: {
              en: 'Compute radiation pressure P = (1 + R) I / c on absorbing and reflecting surfaces and evaluate solar-sail-scale forces.',
              he: `לחשב לחץ קרינה ${f('P = (1 + R) I / c')} על משטחים בולעים ומחזירים ולהעריך כוחות בקנה מידה של מפרש שמש.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 33,
    part: 'em',
    title: { en: 'Light in matter: the refractive index', he: 'אור בחומר: מקדם השבירה' },
    lessons: [
      {
        id: '33.1',
        title: { en: 'Light in matter: the refractive index', he: 'אור בחומר: מקדם השבירה' },
        objectives: [
          {
            id: 'OBJ-33.1-1',
            text: {
              en: "Model a bound electron as a damped driven oscillator forced by the wave's E field and derive chi(omega) = omega_p^2 / (omega0^2 - omega^2 - i gamma omega) with omega_p^2 = N e^2 / (eps0 m_e).",
              he: `למדל אלקטרון קשור כמתנד מרוסן ומאולץ על ידי השדה החשמלי ${f('E')} של הגל ולגזור ${f('chi(omega) = omega_p^2 / (omega0^2 − omega^2 − i gamma omega)')} עם ${f('omega_p^2 = N e^2 / (eps0 m_e)')}.`,
            },
          },
          {
            id: 'OBJ-33.1-2',
            text: {
              en: 'Obtain the complex index n + i kappa from n^2 = 1 + chi, read off the phase velocity c/n and Beer-Lambert attenuation alpha = 4 pi kappa / lambda0, and explain why the plus sign is forced by the e^(-i omega t) convention.',
              he: `לקבל את מקדם השבירה המרוכב ${f('n + i kappa')} מתוך ${f('n^2 = 1 + chi')}, לקרוא ממנו את מהירות הפאזה ${f('c/n')} ואת דעיכת בר–למברט ${f('alpha = 4 pi kappa / lambda0')}, ולהסביר מדוע סימן הפלוס מוכתב על ידי מוסכמת ${f('e^(−i omega t)')}.`,
            },
          },
          {
            id: 'OBJ-33.1-3',
            text: {
              en: 'Identify normal and anomalous dispersion on an n(omega) curve and locate the absorption band of width gamma where kappa peaks.',
              he: `לזהות נפיצה רגילה ונפיצה אנומלית על עקומת ${f('n(omega)')} ולאתר את פס הבליעה ברוחב ${f('gamma')} שבו ${f('kappa')} מגיע לשיא.`,
            },
          },
          {
            id: 'OBJ-33.1-4',
            text: {
              en: 'Show that frequency is continuous across a boundary while the wavelength shortens to lambda0/n, and refute "light changes frequency in glass" by crest-arrival-rate reasoning.',
              he: `להראות שהתדירות רציפה במעבר גבול בעוד אורך הגל מתקצר ל-${f('lambda0/n')}, ולהפריך את הטענה ״האור משנה את תדירותו בזכוכית״ באמצעות ספירת קצב הגעת הפסגות.`,
            },
          },
          {
            id: 'OBJ-33.1-5',
            text: {
              en: 'Use the Sellmeier equation as the transparent-region limit of the Lorentz model to evaluate n(lambda) across the visible spectrum.',
              he: `להשתמש במשוואת זלמאייר כגבול תחום השקיפות של מודל לורנץ כדי לחשב את ${f('n(lambda)')} לאורך הספקטרום הנראה.`,
            },
          },
          {
            id: 'OBJ-33.1-6',
            text: {
              en: 'Compute the group index n_g = n + omega dn/domega = n - lambda dn/dlambda, and connect material dispersion to pulse spreading and optical fibers.',
              he: `לחשב את מקדם השבירה הקבוצתי ${f('n_g = n + omega dn/domega = n − lambda dn/dlambda')}, ולקשר בין נפיצת חומר לבין התרחבות פולסים וסיבים אופטיים.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 34,
    part: 'em',
    title: { en: 'Fresnel equations and the Brewster angle', he: 'משוואות פרנל וזווית ברוסטר' },
    lessons: [
      {
        id: '34.1',
        title: { en: 'Fresnel equations and the Brewster angle', he: 'משוואות פרנל וזווית ברוסטר' },
        objectives: [
          {
            id: 'OBJ-34.1-1',
            text: {
              en: 'Derive r_s = (n1 cos theta1 - n2 cos theta2)/(n1 cos theta1 + n2 cos theta2) and t_s = 1 + r_s from continuity of tangential E and H across a planar boundary.',
              he: `לגזור את ${f('r_s = (n1 cos theta1 − n2 cos theta2)/(n1 cos theta1 + n2 cos theta2)')} ואת ${f('t_s = 1 + r_s')} מרציפות הרכיבים המשיקיים של ${f('E')} ו-${f('H')} בגבול מישורי.`,
            },
          },
          {
            id: 'OBJ-34.1-2',
            text: {
              en: 'Apply the p-polarization Fresnel coefficients in the course (Hecht) sign convention (r_p(0) = -r_s(0)) and evaluate all four complex amplitude coefficients below critical.',
              he: `להפעיל את מקדמי פרנל לקיטוב ${f('p')} במוסכמת הסימן של הקורס (הכט, ${f('r_p(0) = −r_s(0)')}) ולחשב את ארבעת מקדמי המשרעת מתחת לזווית הקריטית.`,
            },
          },
          {
            id: 'OBJ-34.1-3',
            text: {
              en: 'Compute power reflectance R = |r|^2 and transmittance T = (n2 cos theta2 / (n1 cos theta1)) |t|^2, verify R + T = 1, and explain why |t|^2 alone is not transmitted power.',
              he: `לחשב החזרות הספק ${f('R = |r|^2')} ומעבירות ${f('T = (n2 cos theta2 / (n1 cos theta1)) |t|^2')}, לאמת ${f('R + T = 1')}, ולהסביר מדוע ${f('|t|^2')} לבדו אינו הספק מועבר.`,
            },
          },
          {
            id: 'OBJ-34.1-4',
            text: {
              en: "Show that at normal incidence r_s = (n1 - n2)/(n1 + n2) maps letter-for-letter onto Module 11's string-junction coefficients with refractive index in the impedance slot.",
              he: `להראות כי בפגיעה ניצבת ${f('r_s = (n1 − n2)/(n1 + n2)')} זהה אות באות למקדמי הצומת במיתר ממודול 11 כשמקדם השבירה ממלא את תפקיד העכבה.`,
            },
          },
          {
            id: 'OBJ-34.1-5',
            text: {
              en: "Derive tan(theta_B) = n2 / n1 from r_p = 0, show that theta_B + theta_2 = 90 deg with T_p = 1, and explain Brewster's angle via the oscillating dipole radiation pattern.",
              he: `לגזור את ${f('tan(theta_B) = n2 / n1')} מתוך ${f('r_p = 0')}, להראות כי ${f('theta_B + theta_2 = 90°')} עם ${f('T_p = 1')}, ולהסביר את זווית ברוסטר באמצעות תבנית הקרינה של דיפול מתנודד.`,
            },
          },
          {
            id: 'OBJ-34.1-6',
            text: {
              en: 'Predict the reflected phase shift (0 or pi) for external and internal reflection in both s and p polarizations below the critical angle.',
              he: `לחזות את היסט הפאזה בהחזרה (${f('0')} או ${f('pi')}) בהחזרה חיצונית ופנימית עבור קיטוב ${f('s')} וקיטוב ${f('p')} מתחת לזווית הקריטית.`,
            },
          },
        ],
      },
    ],
  },
  {
    n: 35,
    part: 'em',
    title: { en: 'Total internal reflection and evanescent waves', he: 'החזרה פנימית מלאה וגלים דועכים' },
    lessons: [
      {
        id: '35.1',
        title: { en: 'Total internal reflection and evanescent waves', he: 'החזרה פנימית מלאה וגלים דועכים' },
        objectives: [
          {
            id: 'OBJ-35.1-1',
            text: {
              en: "Compute the critical angle sin(theta_c) = n2 / n1, state why n1 > n2 is required for total internal reflection, and calculate Snell's window radius.",
              he: `לחשב את הזווית הקריטית ${f('sin(theta_c) = n2 / n1')}, להסביר מדוע נדרש ${f('n1 > n2')} להחזרה פנימית מלאה, ולחשב את רדיוס חלון סנל.`,
            },
          },
          {
            id: 'OBJ-35.1-2',
            text: {
              en: 'Show by analytic continuation past theta_c that k_z = i / delta is purely imaginary and the transmitted field decays as exp(-z / delta) with delta = lambda0 / (2 pi sqrt(n1^2 sin^2(theta1) - n2^2)).',
              he: `להראות באמצעות המשכה אנליטית מעבר ל-${f('theta_c')} כי ${f('k_z = i / delta')} מדומה טהור והשדה המועבר דועך כ-${f('exp(−z / delta)')} עם ${f('delta = lambda0 / (2 pi sqrt(n1^2 sin^2(theta1) − n2^2))')}.`,
            },
          },
          {
            id: 'OBJ-35.1-3',
            text: {
              en: 'Demonstrate that beyond theta_c, |r_s| = |r_p| = 1 identically and time-averaged normal Poynting flux <S_z> = 0 while tangential flux <S_x> is nonzero and no energy is absorbed.',
              he: `להדגים כי מעבר ל-${f('theta_c')} מתקיים ${f('|r_s| = |r_p| = 1')} זהותית ושטף פוינטינג הניצב הממוצע ${f('<S_z> = 0')} בעוד השטף המשיקי ${f('<S_x>')} אינו אפס וללא בליעת אנרגיה.`,
            },
          },
          {
            id: 'OBJ-35.1-4',
            text: {
              en: 'Explain frustrated total internal reflection (optical tunneling) qualitatively and compute its exact three-layer transmittance and large-gap scaling T ~ exp(-2 d / delta).',
              he: `להסביר איכותית החזרה פנימית מלאה מסוכלת (מנהור אופטי) ולחשב את המעבירות התלת-שכבתית המדויקת ואת הדעיכה במרווח גדול ${f('T ~ exp(−2 d / delta)')}.`,
            },
          },
          {
            id: 'OBJ-35.1-5',
            text: {
              en: 'Compute the TIR phase shifts arg(r_s), arg(r_p) and explain real applications including fingerprint sensors, beam-splitter cubes, ATR spectroscopy, and the Fresnel rhomb.',
              he: `לחשב את היסטי הפאזה בהחזרה פנימית מלאה ${f('arg(r_s)')} ו-${f('arg(r_p)')}, ולהסביר יישומים כגון חיישן טביעת אצבע, קוביית מפצל אלומה, ספקטרוסקופיית ${f('ATR')} ורומב פרנל.`,
            },
          },
        ],
      },
    ],
  },
  planned(36, 'em', 'Polarization', 'קיטוב'),
  planned(37, 'beyond', 'Jones calculus', 'חשבון ג׳ונס'),
  planned(38, 'beyond', 'Stokes parameters and the Poincaré sphere', 'פרמטרי סטוקס וספרת פואנקרה'),
  planned(39, 'beyond', 'ABCD ray matrices', 'מטריצות קרניים ABCD'),
  planned(40, 'beyond', 'Aberrations', 'אברציות'),
  planned(41, 'beyond', 'Spatial frequencies', 'תדרים מרחביים'),
  planned(42, 'beyond', 'PSF and OTF', 'פונקציית פיזור נקודה ו-OTF'),
  planned(43, 'beyond', 'Coherent and incoherent imaging', 'דימות קוהרנטי ולא קוהרנטי'),
  planned(44, 'beyond', 'The 4f optical processor', 'המעבד האופטי 4f'),
  planned(45, 'beyond', 'Gaussian beams', 'אלומות גאוסיות'),
  planned(46, 'beyond', 'Optical resonators', 'מהודים אופטיים'),
  planned(47, 'beyond', 'Lasers', 'לייזרים'),
  planned(48, 'beyond', 'Planar waveguides', 'מובילי גל מישוריים'),
  planned(49, 'beyond', 'Optical fibers', 'סיבים אופטיים'),
  planned(50, 'advanced', 'Holography', 'הולוגרפיה'),
  planned(51, 'advanced', 'Nonlinear optics', 'אופטיקה לא-ליניארית'),
  planned(52, 'advanced', 'Quantum optics', 'אופטיקה קוונטית'),
  planned(53, 'advanced', 'Computational imaging', 'דימות חישובי'),
  planned(54, 'advanced', 'Photonic crystals', 'גבישים פוטוניים'),
  planned(55, 'advanced', 'Ultrafast optics', 'אופטיקה אולטרה-מהירה'),
];

/** "0.1" → "0-1", the lesson's path segment. */
export const lessonSlug = (id: string) => id.replace('.', '-');

/** A module number as WaveLab prints it: 4 → "04". */
export const moduleNumber = (n: number) => String(n).padStart(2, '0');

export function chapterOf(id: string): Chapter | undefined {
  const n = Number(id.split('.')[0]);
  return chapters.find((c) => c.n === n);
}

/** All planned lessons in course order. */
export const lessonOrder: PlannedLesson[] = chapters.flatMap((c) => c.lessons);

/** Every objective of the course, by id. */
export const objectiveById: Map<string, Objective & { lesson: string }> = new Map(
  lessonOrder.flatMap((l) => l.objectives.map((o) => [o.id, { ...o, lesson: l.id }] as const)),
);

/** The objectives of one chapter, in course order. */
export const chapterObjectives = (n: number): Objective[] =>
  (chapters.find((c) => c.n === n)?.lessons ?? []).flatMap((l) => l.objectives);
