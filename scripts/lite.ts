/**
 * Bring WaveLab's laboratory notebooks into this site: copy the JupyterLite bundle that WaveLab's
 * own build produces (_site/lite: the lab app, the wavelab wheel for Pyodide, and every notebook in
 * both languages) into public/lite, where Astro serves it in dev and copies it into dist/ on build.
 *
 *   npm run lite                        # from ../wavelab/_site/lite
 *   WAVELAB_LITE=<path> npm run lite    # from anywhere else
 *
 * The bundle is WaveLab's, built by its build_site.py; this site does not rebuild it. It is not
 * committed here (70 MB). Without a local copy the lab card links to the bundle WaveLab publishes
 * (src/lib/lite.ts), so this is only needed to work offline or to test a bundle not yet published.
 */

import { cpSync, existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const source = resolve(process.env.WAVELAB_LITE ?? join(ROOT, '..', 'wavelab', '_site', 'lite'));
const target = join(ROOT, 'public', 'lite');

if (!existsSync(join(source, 'lab', 'index.html'))) {
  console.error(
    `lite: no JupyterLite bundle at ${source}.\n` +
      '  Build it in WaveLab first (.\\build.ps1 -NoMedia, or uv run python scripts/build_site.py --no-media),\n' +
      '  or point WAVELAB_LITE at a built bundle.',
  );
  process.exit(1);
}
rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
console.log(`lite: copied ${source} -> public/lite`);
