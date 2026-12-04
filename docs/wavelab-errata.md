# WaveLab errata found during the Astro port

Items discovered while auditing TeX and recomputing every formula and simulation claim in TypeScript
against WaveLab (`../wavelab`). Each entry gives the module, the issue, and the verified evidence.

- **01-sho** (`content/{en,he}/oscillations/01-sho.md`): `\wnat_{\text{fit}} \pm \sigma` fails under
  strict KaTeX (`Double subscript`) because the macro `\wnat` expands to `\omega_0`. Fixed in
  `wavelab-astro` as `\omega_{0,\mathrm{fit}} \pm \sigma`.
