/**
 * Lesson 1.1 (Simple Harmonic Oscillator) in both languages: both live figures draw,
 * every step runs, readouts match the physics, prediction loop & numeric question work,
 * and EN/HE render identically part for part.
 */

import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch1/1-1-sho.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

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
    Number(t.replace('−', '-').replace('+', '').replace('°', '').replace('%', '').trim()),
  );

for (const L of LANGS) {
  test.describe(`lesson 1.1 (${L.lang})`, () => {
    test('is in its language and direction, and links to its translation', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/1-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/1-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/1-1/`);
      for (const fig of ['#fig-1-1a', '#fig-1-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('SHO motion readout confirms isochronism at double amplitude and 90 deg pendulum correction', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/1-1/`);
      let fig = await setByStep(page, '#fig-1-1a', '#double-amp');
      let v = await readouts(fig);
      // m=1, k=16 -> omega0 = 4, T = pi/2 = 1.57, E = 0.5*16*4 = 32
      expect(v[0]).toBeCloseTo(4, 1);
      expect(v[1]).toBeCloseTo(Math.PI / 2, 1);
      expect(v[2]).toBeCloseTo(32, 0);

      await page.goto(`/${L.lang}/lessons/1-1/`);
      fig = await setByStep(page, '#fig-1-1b', '#pendulum-limit');
      v = await readouts(fig);
      expect(v[0]).toBeCloseTo(90, 0);
      expect(v[1]).toBeCloseTo(1.18, 2);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/1-1/`);
      const predict = page.locator('[data-predict-id="pred-1-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(0).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-1-1'].choice).toBe('0');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit')).toBeVisible();
    });
  });
}

test('the two languages render lesson 1.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/1-1/`);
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
