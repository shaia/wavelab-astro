/**
 * Lesson 10.1 (Impedance & Boundaries) in both languages: both live figures draw, every step runs,
 * heavy-to-light gives r=+0.333, t=1.333 and Z2/Z1=0.10 gives t=1.818 with T=0.331, R+T=1.000.
 */

import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch10/10-1-impedance.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

const setByStep = async (page: Page, fig: string, step: string) => {
  const figure = page.locator(fig);
  await figure.scrollIntoViewIfNeeded();
  await hydrated(figure.locator('canvas'));
  await page.locator(step).click();
  await freezeSteps(page);
  await figure.locator('canvas').scrollIntoViewIfNeeded();
  return figure;
};

const readouts = async (fig: ReturnType<Page['locator']>) =>
  (await fig.locator('.gas-readout b.q').allTextContents()).map((t) =>
    Number(t.replace('−', '-').replace('%', '').replace('+', '').replace('×', '').trim()),
  );

for (const L of LANGS) {
  test.describe(`lesson 10.1 (${L.lang})`, () => {
    test('is in its language and direction, and links to its translation', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/10-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/10-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/10-1/`);
      for (const fig of ['#fig-10-1a', '#fig-10-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('junction readouts match heavy-to-light r=+1/3, t=4/3 and Z2/Z1=0.10 t=1.818, T=0.331, R+T=1', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/10-1/`);
      const fig1 = await setByStep(page, '#fig-10-1a', '#heavy-to-light');
      const v1 = await readouts(fig1);
      expect(v1[0]).toBeCloseTo(0.333, 2);
      expect(v1[1]).toBeCloseTo(1.333, 2);
      expect(v1[2] + v1[3]).toBeCloseTo(1.0, 2);

      await page.goto(`/${L.lang}/lessons/10-1/`);
      const fig2 = await setByStep(page, '#fig-10-1b', '#energy-bookkeeping');
      const v2 = await readouts(fig2);
      expect(v2[1]).toBeCloseTo(1.818, 2);
      expect(v2[2]).toBeCloseTo(0.331, 2);
      expect(v2[3]).toBeCloseTo(1.0, 2);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/10-1/`);
      const predict = page.locator('[data-predict-id="pred-10-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(0).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-10-1'].choice).toBe('0');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit')).toBeVisible();
    });
  });
}

test('the two languages render lesson 10.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/10-1/`);
    return page.evaluate(() => ({
      blocks: [...document.querySelectorAll('[data-block]')].map((b) => (b as HTMLElement).dataset.block),
      steps: [...document.querySelectorAll<HTMLElement>('[data-step]')].map((s) => s.dataset.state),
      display: document.querySelectorAll('.katex-display').length,
      questions: [...document.querySelectorAll<HTMLElement>('[data-qid]')].map((q) => q.dataset.qid),
      figures: [...document.querySelectorAll('figure.fig')].map((f) => f.id),
      terms: document.querySelectorAll('.term').length,
    }));
  };
  expect(await shape('he')).toEqual(await shape('en'));
});
