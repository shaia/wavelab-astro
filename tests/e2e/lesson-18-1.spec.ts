/**
 * Lesson 18.1 (Fresnel equations and the Brewster angle) in both languages:
 * both live figures draw, every step runs, normal glass gives R_s = R_p = 4.0%, theta_B = 56.3 deg,
 * R_s + T_s = 1.000, and Brewster dipole at 56.3 deg gives theta_1 + theta_2 = 90.0 deg,
 * R_p = 0.0%, T_p = 100.0%, P = 100.0%.
 */

import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch18/18-1-fresnel.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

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
    Number(t.replace('−', '-').replace('%', '').replace('°', '').replace('+', '').replace('×', '').trim()),
  );

for (const L of LANGS) {
  test.describe(`lesson 18.1 (${L.lang})`, () => {
    test('is in its language and direction, and links to its translation', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/18-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/18-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/18-1/`);
      for (const fig of ['#fig-18-1a', '#fig-18-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('Fresnel normal-glass and Brewster dipole readouts match 4.0%, 56.3 deg, 1.000 and 90.0 deg, 0.0%, 100.0%, 100.0%', async ({
      page,
    }) => {
      await page.goto(`/${L.lang}/lessons/18-1/`);
      const fig1 = await setByStep(page, '#fig-18-1a', '#normal-glass-4pct');
      const v1 = await readouts(fig1);
      expect(v1[0]).toBeCloseTo(4.0, 1);
      expect(v1[1]).toBeCloseTo(4.0, 1);
      expect(v1[2]).toBeCloseTo(56.3, 1);
      expect(v1[3]).toBeCloseTo(1.0, 3);

      await page.goto(`/${L.lang}/lessons/18-1/`);
      const fig2 = await setByStep(page, '#fig-18-1b', '#dipole-at-brewster');
      const v2 = await readouts(fig2);
      expect(v2[0]).toBeCloseTo(90.0, 1);
      expect(v2[1]).toBeCloseTo(0.0, 1);
      expect(v2[2]).toBeCloseTo(100.0, 1);
      expect(v2[3]).toBeCloseTo(100.0, 1);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/18-1/`);
      const predict = page.locator('[data-predict-id="pred-18-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(0).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-18-1'].choice).toBe('0');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit')).toBeVisible();
    });
  });
}

test('the two languages render lesson 18.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/18-1/`);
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
