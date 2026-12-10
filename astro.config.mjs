// @ts-check
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import preact from '@astrojs/preact';
import mdx from '@astrojs/mdx';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { katexMacros } from './src/lib/katex-macros.mjs';
import { existsSync, readFileSync } from 'node:fs';

// GitHub Pages serves a project site under /<repo>/. CI passes the prefix that
// actions/configure-pages reports; locally both are unset and the site is served from /.
const site = process.env.SITE_URL || 'http://localhost:4362';
const base = process.env.BASE_PATH || '/';

/**
 * Old module URLs from before the HUJI 77305 renumbering (src/lib/renumber-v2.json) redirect to
 * the module's new number — but only while no lesson of the new course lives at the old address.
 * Old 9, 10, 11, 13 and 14 are reused by other lessons at once; old 12, 15, 16, 18 and 19 redirect
 * until the planned modules with those numbers are written.
 */
function renumberRedirects() {
  const { map } = JSON.parse(readFileSync(new URL('./src/lib/renumber-v2.json', import.meta.url), 'utf8'));
  /** @param {string | number} n */
  const built = (n) => existsSync(new URL(`./src/content/lessons/en/ch${n}/`, import.meta.url));
  const prefix = base.endsWith('/') ? base : `${base}/`;
  /** @type {Record<string, string>} */
  const out = {};
  for (const [from, to] of Object.entries(map)) {
    if (Number(from) === to || built(from) || !built(to)) continue;
    for (const lang of ['en', 'he']) {
      for (const [a, b] of [
        [`lessons/${from}-1`, `lessons/${to}-1`],
        [`workbook/${from}-1`, `workbook/${to}-1`],
        [`summary/ch${from}`, `summary/ch${to}`],
        [`practice/ch${from}`, `practice/ch${to}`],
        [`test/ch${from}`, `test/ch${to}`],
      ]) {
        out[`/${lang}/${a}/`] = `${prefix}${lang}/${b}/`;
      }
    }
  }
  return out;
}

export default defineConfig({
  site,
  base,
  trailingSlash: 'always',
  redirects: renumberRedirects(),
  integrations: [preact(), mdx()],
  markdown: {
    // Astro 7 defaults to Sätteri; KaTeX needs the remark/rehype pipeline.
    processor: unified({
      remarkPlugins: [remarkMath],
      // throwOnError: a formula KaTeX rejects must fail the build, never ship as raw TeX.
      rehypePlugins: [[rehypeKatex, { throwOnError: true, strict: 'error', macros: katexMacros() }]],
    }),
  },
});
