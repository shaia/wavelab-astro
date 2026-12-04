# WaveLab errata found during the Astro port

Items discovered while auditing TeX and recomputing every formula and simulation claim in TypeScript
against WaveLab (`../wavelab`). Each entry gives the module, the issue, and the verified evidence.

- **01-sho** (`content/{en,he}/oscillations/01-sho.md`): `\wnat_{\text{fit}} \pm \sigma` fails under
  strict KaTeX (`Double subscript`) because the macro `\wnat` expands to `\omega_0`. Fixed in
  `wavelab-astro` as `\omega_{0,\mathrm{fit}} \pm \sigma`.
- **06-coupled** (`assessment/quizzes/06-coupled.{en,he}.yml`, `Q-06-5`): Feedback states the exact
  mode splitting for $\omega_0 = 10.0\,\mathrm{rad\,s^{-1}}$ and $k_c/k = 0.040$ is `0.398` (a $0.5\%$
  correction), whereas $10(\sqrt{1 + 0.08} - 1) = 0.3923\,\mathrm{rad\,s^{-1}}$ (a $2\%$ correction).
  Fixed in `wavelab-astro`.
- **06-coupled** (`content/{en,he}/normal-modes/06-coupled.md`, Advanced): Avoided-crossing text
  states that $\Delta\omega = \omega_+ - \omega_-$ reaches its minimum at $\delta = 0$; strictly,
  $\omega_+^2 - \omega_-^2$ is minimized at $\delta = 0$, while $\Delta\omega$ is minimized at
  $\delta_{\min} = \kappa^2/(1+\kappa) > 0$ (indistinguishable at $k_c/k = 0.1$, visible at strong
  coupling). Clarified in `wavelab-astro`.
