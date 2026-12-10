# Waves and Optics (HUJI 77305) on the living-book platform

The site is named after Hebrew University course 77305 *Waves and Optics* (גלים ואופטיקה), whose
syllabus it follows. Its content comes from [WaveLab](../wavelab) (waves, oscillations and optics, English and Hebrew, built with MyST),
moved onto the bilingual Astro "living book" platform pioneered by [ThermoLab](../thermolab-astro) and
unimech: spreads and scrollytelling steps, live Preact simulations powered by TypeScript physics
ports, interactive practice, module tests, workbooks, summaries, glossary, misconception tracking,
Pagefind search and end-to-end Playwright verification.

The guiding idea, everywhere:

> **A vibrating string, a resonant cavity, a diffraction pattern and a quantum wavefunction
> are one mathematical structure wearing four costumes. Learn to think in waves once, and
> you have learned them all.**

## Course structure: HUJI 77305 "Waves and Optics"

The course follows the twelve topics of Hebrew University course 77305 (גלים ואופטיקה), in syllabus
order; each topic is a Part of the site. The mapping, the old → new module numbers and the
reasoning are in [docs/huji-77305-alignment.md](docs/huji-77305-alignment.md).

| 77305 topic | Module | Lesson | Status |
|---|---|---|---|
| 1 Introduction | 00 Phasors: the language of waves (+ conventions) | 0.1 | done |
| | 01 The simple harmonic oscillator | 1.1 | done |
| | 02 Damping, resonance and the quality factor | 2.1 | done |
| | 03 Fourier series | 3.1 | done |
| | 04 The Fourier transform and convolution | 4.1 | done |
| | 05 Impulse response and linear systems | 5.1 | done |
| 2 Infinite string | 06 Coupled oscillators | 6.1 | done |
| | 07 Normal modes and chains | 7.1 | done |
| | 08 The wave equation | 8.1 | done |
| 3 Finite string | 09 Standing waves: boundaries quantize | 9.1 | done |
| 4 Energy of waves | 10 Wave energy and flux | 10.1 | done |
| 5 Reflection and transmission | 11 Impedance and boundaries | 11.1 | done |
| 6 Longitudinal waves | 12 Longitudinal waves and sound | 12.1 | done |
| 7 Dispersion and wave packets | 13 Wave packets: phase and group velocity | 13.1 | done |
| | 14 Dispersion: how media sort waves | 14.1 | done |
| 8 Waves in higher dimensions | 15 Plane waves and the wave vector | 15.1 | planned |
| | 16 Membranes, drums and spherical waves | 16.1 | planned |
| 9 Geometrical optics | 17 Reflection and refraction: Snell, Fermat, rays | 17.1 | done |
| | 18 Lenses and mirrors · 19 Optical instruments | | planned |
| 10 Interference | 20–24 two-beam, thin films, Michelson, Fabry–Pérot, coherence | | planned |
| 11 Diffraction | 25–30 Huygens–Fresnel, Fraunhofer, apertures, gratings, Fresnel, the Fourier lens | | planned |
| 12 Electromagnetic waves | 31 Maxwell's equations and the electromagnetic wave | 31.1 | done |
| | 32 Energy, irradiance, and the Poynting vector | 32.1 | done |
| | 33 Light in matter: the refractive index | 33.1 | done |
| | 34 Fresnel equations and the Brewster angle | 34.1 | done |
| | 35 Total internal reflection and evanescent waves | 35.1 | done |
| | 36 Polarization | | planned |
| Further optics | 37–49 polarization calculus, ray matrices, Fourier optics, photonics | | planned |
| Electives | 50–55 | | planned |

Modules are developed in course order following [docs/porting-a-module.md](docs/porting-a-module.md).
Any errors found in WaveLab while verifying numbers are logged in
[docs/wavelab-errata.md](docs/wavelab-errata.md).

## Run it

```sh
npm ci
npm run dev                 # http://localhost:4362/en/  and  /he/
npm run build && npm run preview
npm test                    # physics and unit tests (vitest)
npm run lint:content        # content rules and English/Hebrew parity
npx astro check
npx playwright test         # end to end, desktop and phone, both languages
```
