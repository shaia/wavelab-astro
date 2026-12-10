/**
 * Lesson 35.1 (Total Internal Reflection and Evanescent Waves) in both languages:
 * both live figures draw, every step runs, TIR in glass at 45 deg gives
 * theta_c = 41.8 deg, R_s = 100.0%, delta/lambda_0 = 0.450, phi_s = -36.9 deg,
 * and FTIR at d = 0 gives T = 100.0%, R = 0.0%, d/delta = 0.00, R + T = 1.000
 * (and at d = 0.25 lambda_0 gives T = 51.3%, R = 48.7%, d/delta = 0.56, R + T = 1.000).
 */

import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch35/35-1-evanescent.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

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
  (await fig.locator('.gas-readout b.q').allTextContents()).map((t) => {
    const cleaned = t.replace('−', '-').replace('%', '').replace('°', '').replace('+', '').replace('×', '').trim();
    return cleaned === '∞' ? Number.POSITIVE_INFINITY : Number(cleaned);
  });

for (const L of LANGS) {
  test.describe(`lesson 35.1 (${L.lang})`, () => {
    test('is in its language and direction, and links to its translation', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/35-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/35-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/35-1/`);
      for (const fig of ['#fig-35-1a', '#fig-35-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('TIR at 45 deg and FTIR at touching/quarter-wave gaps match exact physics readouts', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/35-1/`);
      const fig1 = await setByStep(page, '#fig-35-1a', '#tir-glass-45');
      const v1 = await readouts(fig1);
      expect(v1[0]).toBeCloseTo(41.8, 1);
      expect(v1[1]).toBeCloseTo(100.0, 1);
      expect(v1[2]).toBeCloseTo(0.45, 2);
      expect(v1[3]).toBeCloseTo(-36.9, 1);

      await page.goto(`/${L.lang}/lessons/35-1/`);
      const fig2 = await setByStep(page, '#fig-35-1b', '#ftir-touching-gap');
      const v2 = await readouts(fig2);
      expect(v2[0]).toBeCloseTo(100.0, 1);
      expect(v2[1]).toBeCloseTo(0.0, 1);
      expect(v2[2]).toBeCloseTo(0.0, 2);
      expect(v2[3]).toBeCloseTo(1.0, 3);

      await page.goto(`/${L.lang}/lessons/35-1/`);
      const fig3 = await setByStep(page, '#fig-35-1b', '#ftir-quarter-wave');
      const v3 = await readouts(fig3);
      expect(v3[0]).toBeCloseTo(51.3, 1);
      expect(v3[1]).toBeCloseTo(48.7, 1);
      expect(v3[2]).toBeCloseTo(0.56, 2);
      expect(v3[3]).toBeCloseTo(1.0, 3);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/35-1/`);
      const predict = page.locator('[data-predict-id="pred-35-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(1).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-35-1'].choice).toBe('1');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit')).toBeVisible();
    });
  });
}

test('the two languages render lesson 35.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/35-1/`);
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
