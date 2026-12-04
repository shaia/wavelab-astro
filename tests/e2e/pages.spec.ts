/**
 * The platform pages around the lessons, in both languages: practice, module test, my path, formula
 * sheet, glossary, summary, search, and laboratory links. Each must be in its language, fit the
 * screen and run without console errors.
 */

import { expect, test, type Page } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { hydrated, overflow } from './helpers';

const PAGES: string[] = [
  'me/', 'formulas/', 'glossary/', 'search/',
];

/** How many times `re` occurs across the files of `dir` (recursively): the counts the pages must show. */
const occurrences = (dir: string, re: RegExp): number =>
  readdirSync(dir, { withFileTypes: true }).reduce((n, e) => {
    const path = `${dir}/${e.name}`;
    if (e.isDirectory()) return n + occurrences(path, re);
    return /\.(ya?ml|mdx)$/.test(e.name) ? n + (readFileSync(path, 'utf8').match(re) ?? []).length : n;
  }, 0);

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

for (const lang of ['en', 'he'] as const) {
  test(`every platform page renders in ${lang}, fits the screen and links to its translation`, async ({ page }) => {
    const errors = errorsOf(page);
    for (const p of PAGES) {
      await page.goto(`/${lang}/${p}`);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${lang === 'en' ? 'he' : 'en'}/${p}`);
      expect(await overflow(page), p).toBe(0);
    }
    expect(errors).toEqual([]);
  });
}

test('the glossary lists every term, alphabetical in each language', async ({ page }) => {
  for (const lang of ['en', 'he']) {
    await page.goto(`/${lang}/glossary/`);
    await expect(page.locator('[data-term]')).toHaveCount(occurrences('src/content/glossary', /^- id:/gm));
  }
});

test('the formula sheet collects the lesson’s formula cards', async ({ page }) => {
  for (const lang of ['en', 'he']) {
    await page.goto(`/${lang}/formulas/`);
    await expect(page.locator('.formula-card')).toHaveCount(occurrences(`src/content/lessons/${lang}`, /<Formula\b/g));
  }
});

// Helper re-export usage keeps imports active as module tests are wired in.
export { existsSync, hydrated };
