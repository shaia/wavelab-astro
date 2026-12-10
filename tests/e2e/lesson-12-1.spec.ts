/**
 * Lesson 12.1 (Longitudinal waves and sound) in both languages: both live figures draw, every step runs,
 * air at 1 kHz and 94 dB gives c=343.2 m/s and lambda=0.343 m, the isothermal toggle gives 290.1 m/s, the
 * stopped pipe's second mode is 514.81 Hz (3.00 f1, f1=171.60 Hz) and the end correction lowers f1 to 327.15 Hz.
 */

import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch12/12-1-sound.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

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
  test.describe(`lesson 12.1 (${L.lang})`, () => {
    test('is in its language and direction, and links to its translation', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/12-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/12-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/12-1/`);
      for (const fig of ['#fig-12-1a', '#fig-12-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('sound readouts match c=343.2 m/s, lambda=0.343 m, isothermal 290.1 m/s, stopped pipe 514.81 Hz and the end correction 327.15 Hz', async ({
      page,
    }) => {
      await page.goto(`/${L.lang}/lessons/12-1/`);
      const fig1 = await setByStep(page, '#fig-12-1a', '#compressions');
      const v1 = await readouts(fig1);
      expect(v1[0]).toBeCloseTo(343.2, 1);
      expect(v1[1]).toBeCloseTo(0.343, 3);

      await page.goto(`/${L.lang}/lessons/12-1/`);
      const fig2 = await setByStep(page, '#fig-12-1a', '#newton-vs-laplace');
      expect((await readouts(fig2))[0]).toBeCloseTo(290.1, 1);

      await page.goto(`/${L.lang}/lessons/12-1/`);
      const fig3 = await setByStep(page, '#fig-12-1b', '#stopped-pipe');
      const v3 = await readouts(fig3);
      expect(v3[0]).toBeCloseTo(514.81, 2);
      expect(v3[2]).toBeCloseTo(3.0, 2);
      expect(v3[3]).toBeCloseTo(171.6, 2);

      await page.goto(`/${L.lang}/lessons/12-1/`);
      const fig4 = await setByStep(page, '#fig-12-1b', '#end-correction');
      expect((await readouts(fig4))[0]).toBeCloseTo(327.15, 2);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/12-1/`);
      const predict = page.locator('[data-predict-id="pred-12-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(1).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-12-1'].choice).toBe('1');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit')).toBeVisible();
    });
  });
}

test('the two languages render lesson 12.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/12-1/`);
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
