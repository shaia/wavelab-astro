# WaveLab on the living-book platform

Moving [WaveLab](../wavelab) (waves, oscillations and optics, English and Hebrew, built with MyST)
onto the bilingual Astro "living book" platform pioneered by [ThermoLab](../thermolab-astro) and
unimech: spreads and scrollytelling steps, live Preact simulations powered by TypeScript physics
ports, interactive practice, module tests, workbooks, summaries, glossary, misconception tracking,
Pagefind search and end-to-end Playwright verification.

The guiding idea, everywhere:

> **A vibrating string, a resonant cavity, a diffraction pattern and a quantum wavefunction
> are one mathematical structure wearing four costumes. Learn to think in waves once, and
> you have learned them all.**

## Migration

| Module | Lesson | Status |
|---|---|---|
| 00 Phasors: the language of waves (+ conventions) | 0.1 | done |
| 01 The simple harmonic oscillator | 1.1 | done |
| 02 Damping, resonance and the quality factor | 2.1 | done |
| 03 Fourier series | 3.1 | done |
| 04 The Fourier transform and convolution | 4.1 | done |
| 05 Impulse response and linear systems | 5.1 | done |
| 06 Coupled oscillators | 6.1 | done |
| 07 Normal modes and chains | 7.1 | done |
| 08 The wave equation | 8.1 | done |
| 09 Wave energy and flux | 9.1 | done |
| 10 Impedance and boundaries | 10.1 | done |
| 11 Standing waves: boundaries quantize | 11.1 | done |
| 12 Wave packets: phase and group velocity | 12.1 | done |
| 13 Dispersion: how media sort waves | 13.1 | done |
| 14 Maxwell's equations and the electromagnetic wave | 14.1 | done |
| 15 Energy, irradiance, and the Poynting vector | 15.1 | done |
| 16 Light in matter: the refractive index | 16.1 | done |
| 17 Reflection and refraction: three routes to Snell's law | 17.1 | done |
| 18 Fresnel equations and the Brewster angle | 18.1 | done |
| 19 Total internal reflection and evanescent waves | 19.1 | done |

Modules are ported in course order following [docs/porting-a-module.md](docs/porting-a-module.md).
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
