# Alignment with HUJI 77305 "Waves and Optics" (גלים ואופטיקה)

This site, named after the course, follows the syllabus of Hebrew University course **77305 Waves and Optics** (5 credits,
semester A, physics B.Sc.; core text O. Agam, *גלים ואופטיקה*, Open University 2017). This file
records the mapping, the renumbering it required, and the decisions behind it.

## The syllabus

General description: *study of waves, with an emphasis on optics. The course teaches basic
physical (dispersion, wave packets, monochromaticity, diffraction and polarization) and
mathematical (linear response, Fourier analysis, separation of variables and complex numbers)
concepts.* Topics, in order:

1. Introduction
2. Transverse waves in an infinite string
3. Transverse waves in a finite string
4. Energy of waves
5. Reflection and transmission of waves
6. Longitudinal waves
7. Dispersion and wavepackets
8. Waves in higher dimensions
9. Geometrical optics
10. Interference
11. Diffraction
12. Electromagnetic waves

Earlier editions of the syllabus (2019, 2023, 2024) add detail used for the planned modules: the
drum equation and the multi-dimensional Fourier transform; transmission between strings and
impedance matching; interferometers including Michelson; rays, the eikonal and Fermat's principle;
Fresnel and Fraunhofer diffraction, the Fourier property of a lens and the diffraction limit;
Goodman's *Introduction to Fourier Optics* as a reference.

## Mapping

Each syllabus topic is a Part of the site (`PARTS` in `src/course.ts`), in syllabus order.

| 77305 topic | WaveLab modules | Status |
|---|---|---|
| 1 Introduction (complex numbers, linear response, Fourier) | 00 phasors · 01 oscillator · 02 damping and resonance · 03 Fourier series · 04 Fourier transform · 05 impulse response | built |
| 2 Infinite string | 06 coupled oscillators · 07 normal modes, chain → continuum · 08 wave equation, d'Alembert | built |
| 3 Finite string (separation of variables) | 09 standing waves | built |
| 4 Energy of waves | 10 wave energy and flux | built |
| 5 Reflection and transmission | 11 impedance, r and t, matching | built |
| 6 Longitudinal waves | 12 longitudinal waves and sound: rod (Young's modulus), gas (bulk modulus, adiabatic speed), acoustic impedance ρc, pipes | built |
| 7 Dispersion and wave packets | 13 wave packets · 14 dispersion | built |
| 8 Waves in higher dimensions | 15 2-D/3-D wave equation, plane waves, the wave vector, multi-D Fourier · 16 membranes and drums (rectangular, circular/Bessel), spherical waves | planned |
| 9 Geometrical optics | 17 refraction: Snell, Fermat, rays and the eikonal · 18 lenses and mirrors · 19 optical instruments | 17 built |
| 10 Interference | 20 two-beam · 21 thin films · 22 Michelson · 23 Fabry–Pérot · 24 coherence | planned |
| 11 Diffraction | 25 Huygens–Fresnel · 26 Fraunhofer · 27 apertures and resolution · 28 gratings · 29 Fresnel diffraction · 30 the Fourier-transforming lens | planned |
| 12 Electromagnetic waves | 31 Maxwell and the EM wave · 32 Poynting · 33 light in matter · 34 Fresnel and Brewster · 35 TIR and evanescent waves · 36 polarization | 31–35 built |
| (beyond 77305) Further optics | 37 Jones · 38 Stokes · 39 ABCD · 40 aberrations · 41–44 Fourier optics · 45–49 photonics | planned |
| (beyond 77305) Electives | 50–55 | planned |

Polarization, named among the course's core concepts, sits in topic 12 (module 36); the
polarization *calculus* (Jones, Stokes) is beyond the syllabus and lives under Further optics.

## Renumbering

Module numbers rise in teaching order (the content lint enforces it), so following the syllabus
order meant renumbering. The map is `src/lib/renumber-v2.json`; the one-off rewrite was
`scripts/renumber.ts` (files moved with `git mv`, every id and every "Module NN" / "מודול NN"
reference rewritten in one pass per file).

| Old | New | Module |
|---|---|---|
| 0–8 | 0–8 | unchanged |
| 9 | 10 | wave energy |
| 10 | 11 | impedance |
| 11 | 9 | standing waves |
| 12 | 13 | wave packets |
| 13 | 14 | dispersion |
| 14, 15, 16 | 31, 32, 33 | Maxwell, Poynting, light in matter |
| 17 | 17 | refraction (absorbs old planned 33, Fermat) |
| 18, 19 | 34, 35 | Fresnel, TIR |
| planned 20, 21, 22 | 36, 37, 38 | polarization, Jones, Stokes |
| planned 23–32 | 20–29 | interference, diffraction |
| planned 34, 35, 36, 37 | 18, 39, 19, 40 | lenses, ABCD, instruments, aberrations |
| planned 38, 39, 40–47 | 41, 30, 42–49 | Fourier optics, photonics |

Consequences handled with the renumbering:

- **Saved progress** (browser storage) moved from schema 1 to 2; `src/progress/migrate.ts`
  rewrites old ids on first load and when an old export is imported.
- **Old URLs** redirect (`astro.config.mjs`) only while no new lesson lives at the old address: at the
  renumbering that was old 12, 15, 16, 18 and 19, and each redirect lapses by itself when a module
  with that number is written (old 12 lapsed with Module 12). Old 9, 10, 11, 13 and 14 were served by
  different lessons at once.
- The upstream WaveLab repo keeps its own numbering; `docs/porting-a-module.md` says how to translate.

## Order changes and how the content absorbed them

- **Standing waves (09) now precede wave energy (10)**, as in the syllabus. Module 09 used Module
  10's energy densities and flux; it now states the two densities and the meaning of the flux where it
  needs them, and Module 10 derives them. The standing-wave energy objective (OBJ-9.1-5) stays with
  standing waves: moving it would have split review problems and workbook items that mix objectives.
- **Refraction (17) now precedes electromagnetism (31–35)**, as geometrical optics precedes EM in
  the syllabus. Module 17 defines the index phenomenologically (n = c/v), introduces the plane-wave
  wave vector where it needs it, and points forward to Module 33 for the origin of n and to Module 34
  for reflection amplitudes. Fermat's principle (old planned 33) is covered in 17.
- **The EM modules (31–35) now come after interference and diffraction.** Their references to
  thin films, Fabry–Pérot and fringe intensities are backward references once those modules exist.
- Prose that named the old curriculum's Roman-numeral Parts was rewritten descriptively.

## Development order from here

1. Module 12 (longitudinal waves; built), then 15 and 16 (higher dimensions): the two syllabus
   topics WaveLab had no content for.
2. Geometrical optics 18–19, interference 20–24, diffraction 25–30, polarization 36 — in syllabus
   order, one Part per change, with the usual gates and physics/Hebrew reviews.
3. Further optics (37–49) and electives after the syllabus is covered.
