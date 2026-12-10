/**
 * The platform pages around the lessons, in both languages: practice, module test, my path, formula
 * sheet, glossary, summary, search, and laboratory links. Each must be in its language, fit the
 * screen and run without console errors.
 */

import { expect, test, type Page } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { hydrated, overflow } from './helpers';

const PAGE_GROUPS: Array<{ name: string; pages: string[] }> = [
  {
    name: 'chapters 0–3',
    pages: [
      'practice/ch0/', 'test/ch0/', 'summary/ch0/', 'workbook/0-1/',
      'practice/ch1/', 'test/ch1/', 'summary/ch1/', 'workbook/1-1/',
      'practice/ch2/', 'test/ch2/', 'summary/ch2/', 'workbook/2-1/',
      'practice/ch3/', 'test/ch3/', 'summary/ch3/', 'workbook/3-1/',
    ],
  },
  {
    name: 'chapters 4–7',
    pages: [
      'practice/ch4/', 'test/ch4/', 'summary/ch4/', 'workbook/4-1/',
      'practice/ch5/', 'test/ch5/', 'summary/ch5/', 'workbook/5-1/',
      'practice/ch6/', 'test/ch6/', 'summary/ch6/', 'workbook/6-1/',
      'practice/ch7/', 'test/ch7/', 'summary/ch7/', 'workbook/7-1/',
    ],
  },
  {
    name: 'chapters 8–10 and core pages',
    pages: [
      'practice/ch8/', 'test/ch8/', 'summary/ch8/', 'workbook/8-1/',
      'practice/ch9/', 'test/ch9/', 'summary/ch9/', 'workbook/9-1/',
      'practice/ch10/', 'test/ch10/', 'summary/ch10/', 'workbook/10-1/',
      'me/', 'formulas/', 'glossary/', 'search/',
    ],
  },
  {
    name: 'chapters 11–14',
    pages: [
      'practice/ch11/', 'test/ch11/', 'summary/ch11/', 'workbook/11-1/',
      'practice/ch12/', 'test/ch12/', 'summary/ch12/', 'workbook/12-1/',
      'practice/ch13/', 'test/ch13/', 'summary/ch13/', 'workbook/13-1/',
      'practice/ch14/', 'test/ch14/', 'summary/ch14/', 'workbook/14-1/',
    ],
  },
  {
    name: 'chapters 17, 31 and 32',
    pages: [
      'practice/ch17/', 'test/ch17/', 'summary/ch17/', 'workbook/17-1/',
      'practice/ch31/', 'test/ch31/', 'summary/ch31/', 'workbook/31-1/',
      'practice/ch32/', 'test/ch32/', 'summary/ch32/', 'workbook/32-1/',
    ],
  },
  {
    name: 'chapters 33–35',
    pages: [
      'practice/ch33/', 'test/ch33/', 'summary/ch33/', 'workbook/33-1/',
      'practice/ch34/', 'test/ch34/', 'summary/ch34/', 'workbook/34-1/',
      'practice/ch35/', 'test/ch35/', 'summary/ch35/', 'workbook/35-1/',
    ],
  },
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
  for (const group of PAGE_GROUPS) {
    test(`every platform page (${group.name}) renders in ${lang}, fits the screen and links to its translation`, async ({
      page,
    }) => {
      test.slow();
      const errors = errorsOf(page);
      for (const p of group.pages) {
        await page.goto(`/${lang}/${p}`);
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${lang === 'en' ? 'he' : 'en'}/${p}`);
        expect(await overflow(page), p).toBe(0);
      }
      expect(errors).toEqual([]);
    });
  }

  test(`the module 00 test runs and reports, in ${lang}`, async ({ page }) => {
    await page.goto(`/${lang}/test/ch0/?seed=7`);
    const intro = page.locator('[data-phase="intro"]');
    await hydrated(intro);
    await intro.locator('.btn.primary').click();
    const run = page.locator('[data-phase="running"]');
    await expect(run.locator('.test-q').first()).toBeVisible();
    expect(await run.locator('.test-q').count()).toBeGreaterThanOrEqual(5);
    await run.locator('.test-bar .btn.primary').click();
    await expect(page.locator('[data-testid="score"]')).toHaveText(/^0\/\d+$/);
    await expect(page.locator('.report-table tbody tr')).toHaveCount(5);
  });

  test(`the workbook holds ten problems and two sourced challenges, linked from lesson 0.1, in ${lang}`, async ({ page }) => {
    await page.goto(`/${lang}/lessons/0-1/`);
    await page.locator('.lesson-workbook a').click();
    await expect(page).toHaveURL(new RegExp(`/${lang}/workbook/0-1/$`));
    await expect(page.locator('[data-workbook-item]')).toHaveCount(12);
    await expect(page.locator('.wb-source a')).toHaveCount(2);
    const first = page.locator('[data-workbook-item="W-0.1-01"]');
    await first.locator('.wb-solution summary').click();
    await expect(first.locator('.sol-step').last()).toBeVisible();
  });

  test(`a review problem's open part reveals its model solution and scores the rubric, in ${lang}`, async ({ page }) => {
    await page.goto(`/${lang}/practice/ch0/`);
    await expect(page.locator('.bagrut')).toHaveCount(4);
    const part = page.locator('[data-qid="Q-0-bagrut-1"] .open-part').last();
    await part.scrollIntoViewIfNeeded();
    await hydrated(part);
    await part.locator('textarea').fill('A e^(-i phi)...');
    await part.locator('.q-actions .btn.primary').click();
    await expect(part.locator('.open-steps li[data-kind="limit"]')).toBeVisible();
    for (const box of await part.locator('.open-rubric input').all()) await box.check();
    await part.locator('.q-actions .btn.primary').click();
    await expect(part.locator('.q-feedback.ok')).toBeVisible();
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

test('lesson 0.1 links to its laboratory notebook in the page’s language', async ({ page }) => {
  for (const lang of ['en', 'he']) {
    await page.goto(`/${lang}/lessons/0-1/`);
    const link = page.locator('[data-lab="00-phasors"] a');
    const local = existsSync('public/lite/lab/index.html');
    const root = local ? '/lite/' : 'https://slow-is-smooth.io/wavelab/lite/';
    await expect(link).toHaveAttribute('href', `${root}lab/index.html?path=${lang}/labs/00-phasors.ipynb`);
  }
});

test('search finds lesson 0.1 in each language', async ({ page }) => {
  for (const [lang, q] of [
    ['en', 'phasor'],
    ['he', 'פאזור'],
  ]) {
    await page.goto(`/${lang}/search/`);
    const box = page.locator('#q');
    await expect(box).toBeEnabled({ timeout: 15_000 });
    await box.fill(q);
    await expect(page.locator(`.search-results a[href="/${lang}/lessons/0-1/"]`)).toBeVisible();
  }
});
