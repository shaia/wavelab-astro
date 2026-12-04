// WaveLab's project-wide TeX macros (content/en/myst.yml, project.math), so formulas carry over from
// WaveLab unchanged. Plain .mjs so astro.config.mjs can import it as well as the TypeScript code.
// KaTeX may add to a macros object it is given, so every render gets a fresh copy: katexMacros().
const MACROS = {
  '\\ii': '\\mathrm{i}',
  '\\Real': '\\operatorname{Re}',
  '\\Imag': '\\operatorname{Im}',
  '\\wnat': '\\omega_0',
};

export const katexMacros = () => ({ ...MACROS });
