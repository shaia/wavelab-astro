# Porting a WaveLab module

How one WaveLab module becomes one lesson on this platform, in English and Hebrew.

The content linter (`npm run lint:content`, [scripts/lint-content.ts](../scripts/lint-content.ts))
enforces the structural rules. This document covers what it cannot check: where the material comes
from, how numbers are verified, the two reviews, and the order of work.

## The source

WaveLab lives in the sibling repo `../wavelab` (`C:\development\courses\wavelab`). For module
`NN-slug`:

**Numbering.** This site follows HUJI 77305 and renumbered WaveLab's modules
([huji-77305-alignment.md](huji-77305-alignment.md)). WaveLab's `NN` is the *old* number: translate it
with `src/lib/renumber-v2.json` (old → new) before naming any file, id or cross-reference here, and
translate every "Module NN" inside ported text the same way.

| What | Where in WaveLab |
|---|---|
| Lesson text, objectives (frontmatter) | `content/en/<part>/NN-slug.md`, `content/he/<part>/NN-slug.md` |
| Problems (become review problems and workbook) | `content/<lang>/<part>/NN-slug-problems.md` |
| Quiz (seeds the question bank) | `assessment/quizzes/NN-slug.<lang>.yml` |
| Misconceptions (ids to keep) | `assessment/misconceptions.yml`, `assigned_module: NN-slug` |
| Physics library (port to TypeScript) | `src/wavelab/<module>.py`, its tests in `tests/` |
| Videos and plots (become live figures) | `media/render/render_<topic>.py`, referenced from the lesson |
| Notebook (linked, not ported) | `notebooks/en/labs/NN-slug.ipynb`, `notebooks/he/…`; `<Lab notebook="NN-slug" />` |
| Hebrew terminology | `glossary/terms.yml` |
| Course conventions | `content/en/conventions.md` |

## WaveLab invariants

- **Phase convention**: phasor $A e^{-\ii\varphi}$, time factor $e^{-\ii\omega t}$ (clockwise
  rotation in the complex plane), travelling wave $\psi = \Real[A\,e^{\ii(kx - \omega t)}]$,
  forward Fourier transform with $e^{-\ii\omega t}$ (matching `numpy.fft`), absorbing index
  $n + \ii\kappa$.
- **TeX macros**: `\ii` ($\mathrm{i}$), `\Real` ($\operatorname{Re}$), `\Imag`
  ($\operatorname{Im}$), `\wnat` ($\omega_0$) — configured in
  [src/lib/katex-macros.mjs](../src/lib/katex-macros.mjs).
- **No English words inside shared TeX**: never `\text{English words}` in display/inline math shared
  between EN and HE; use symbols or prose outside `$…$`.
- **Every number is recomputed** in the TypeScript physics port and cross-checked against
  WaveLab's Python library. Any error found in WaveLab is recorded in
  [docs/wavelab-errata.md](wavelab-errata.md).

## Mapping

- **Module NN is chapter NN, lesson NN.1**, one lesson per module. Objectives become `OBJ-NN.1-k`
  in `src/course.ts` and in both lessons' frontmatter, identically.
- **The lesson** is rewritten as spreads and steps: Hook, Predict, Explore, Explain, Example
  (exactly six worked examples, each with a `**Limit check:**` / `**בדיקת גבולות:**`), Check,
  Summary. Keep WaveLab's physics, its arguments and epistemic honesty; cut repetition.
- **Live figures** (Preact islands in `src/sims/`) computed from the ported TypeScript physics in
  `src/physics/`. Reuse `src/sims/core/` (`SimShell`, `plot`, `canvas`, `ink`, `format`).
- **Question bank** `src/content/questions/<lang>/chNN/NN-1.yaml`: WaveLab's quiz questions plus
  additional questions so every objective has at least 3 questions (at least 1 qualitative), all
  three levels (`basic`, `mid`, `bagrut`) are present, and every misconception is detected by at
  least one distractor.
- **Review problems** `chNN/bagrut.yaml`, `Q-NN-bagrut-k`: 25 points each, at least 13 open points,
  last part open with a `limit` step, `result` step, and rubric (≥ 2 lines).
- **Workbook** `src/content/workbook/<lang>/NN-1.yaml`: 10 practice problems (≥ 2 per level,
  ≥ 3 qualitative, every objective covered) and 2 sourced challenge problems from verified published
  sources (e.g. MIT 8.03 OCW, French *Vibrations and Waves*, Crawford *Waves*, Georgi *The Physics
  of Waves*).
- **Summary** `src/content/summaries/<lang>/chNN.mdx`: the five fixed sections.
- **Glossary** `src/content/glossary/NN-1.yaml` (global unique ids; reject lists from WaveLab's
  `glossary/terms.yml`) and **misconceptions** `src/content/misconceptions/NN-1.yaml` (`MC-<id>`).
- **Tests**: `tests/physics/<module>.test.ts`, `tests/e2e/lesson-NN-1.spec.ts`, and pages added to
  `tests/e2e/pages.spec.ts`.

## Gates and reviews

1. `npm run lint:content`
2. `npm test`
3. `npx astro check`
4. `npm run build`
5. `npx playwright test`
6. Independent physics review and Hebrew review on each module; apply fixes and re-run gates.
