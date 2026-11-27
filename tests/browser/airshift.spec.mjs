import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Controlled forecast fixture for repeatable testing.
// This is test-only data, never production data.
function forecastFixture() {
  const now = Math.floor(Date.now() / 1000);
  const first = Math.floor(
    (now + 1800) / 3600
  ) * 3600 - 1800;

  const time = Array.from(
    { length: 36 },
    (_, index) => first + index * 3600
  );

  return {
    timezone: 'Asia/Kolkata',
    current: {
      time: now,
      us_aqi: 80,
      pm2_5: 30,
      pm10: 50
    },
    hourly: {
      time,
      us_aqi: time.map(() => 80),
      pm2_5: time.map(() => 30)
    }
  };
}

test.beforeEach(async ({ page }) => {
  await page.route(
    'https://air-quality-api.open-meteo.com/**',
    route => route.fulfill({
      json: forecastFixture(),
      headers: {
        'access-control-allow-origin': '*'
      }
    })
  );
});

test('dashboard displays forecast and pollutant values',
  async ({ page }) => {

    await page.goto('/');

    await expect(page.locator('#aqi')).toHaveText('80');

    await expect(page.locator('#category'))
      .toHaveText('Moderate');

    await expect(page.locator('#pm25'))
      .toContainText('30');

    await expect(page.locator('#pm10'))
      .toContainText('50');

    await expect(page.locator('#usual')).toBeEnabled();
});

test('PIN-code search loads the correct postal area',
  async ({ page }) => {

    await page.goto('/');

    await page.locator('#city').fill('520012');

    await page.locator('#search button').click();

    await expect(page.locator('#place'))
      .toContainText('520012');

    await expect(page.locator('#placeDetail'))
      .toContainText('Representative postal-area location');

    await expect(page.locator('#forecast-title'))
      .toBeFocused();

    await expect(page.locator('#aqi')).toHaveText('80');
});

test('invalid PIN codes display a useful error',
  async ({ page }) => {

    await page.goto('/');

    await page.locator('#city').fill('000000');

    await page.locator('#search button').click();

    await expect(page.locator('#searchStatus'))
      .toContainText('PIN code not found');
});

test('school pickup comparison and instant assistant',
  async ({ page }) => {

    await page.goto('/');

    await expect(page.locator('#usual')).toBeEnabled();

    await page.locator('#schedule')
      .selectOption('fixed');

    await page.locator('#duration').fill('30');

    await page.locator('#altDuration').fill('10');

    await expect(page.locator('#comparison'))
      .toContainText('67% lower');

    await page.locator('#question')
      .fill('Compare exposure');

    await expect(page.locator('#askButton'))
      .toBeEnabled();

    await page.locator('#askButton').click();

    await expect(page.locator('#answer'))
      .toContainText('67% lower');

    await expect(page.locator('#answer'))
      .toContainText('Instant plan-based answer');
});

test('provider failure does not display fabricated AQI',
  async ({ page }) => {

    await page.route(
      'https://air-quality-api.open-meteo.com/**',
      route => route.fulfill({
        status: 503,
        headers: {
          'access-control-allow-origin': '*'
        }
      })
    );

    await page.goto('/');

    await expect(page.locator('#category'))
      .toHaveText('Unavailable');

    await expect(page.locator('#aqi')).toHaveText('—');

    await expect(page.locator('#askButton'))
      .toBeDisabled();

    await expect(page.locator('#forecastStatus'))
      .toContainText('could not be reached');
});

test('keyboard navigation provides a skip link',
  async ({ page }) => {

    await page.goto('/');

    await page.keyboard.press('Tab');

    await expect(page.locator('.skip')).toBeFocused();

    await page.keyboard.press('Enter');

    await expect(page.locator('#main')).toBeFocused();
});

test('desktop accessibility audit',
  async ({ page }) => {

    await page.goto('/');

    await expect(page.locator('#aqi')).toHaveText('80');

    const results = await new AxeBuilder({ page })
      .withTags([
        'wcag2a',
        'wcag2aa',
        'wcag21a',
        'wcag21aa'
      ])
      .analyze();

    expect(
      results.violations,
      JSON.stringify(results.violations, null, 2)
    ).toEqual([]);
});

test('mobile layout and accessibility audit',
  async ({ page }) => {

    await page.setViewportSize({
      width: 390,
      height: 844
    });

    await page.goto('/');

    await expect(page.locator('#aqi')).toHaveText('80');

    const fitsScreen = await page.evaluate(
      () => document.documentElement.scrollWidth
        <= window.innerWidth
    );

    expect(fitsScreen).toBe(true);

    const results = await new AxeBuilder({ page })
      .withTags([
        'wcag2a',
        'wcag2aa',
        'wcag21a',
        'wcag21aa'
      ])
      .analyze();

    expect(
      results.violations,
      JSON.stringify(results.violations, null, 2)
    ).toEqual([]);
});

test('copy plan includes forecast source and exposure comparison',
  async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          async writeText(text) {
            window.copiedPlan = text;
          }
        }
      });
    });

    await page.goto('/');
    await expect(page.locator('#usual')).toBeEnabled();

    await page.locator('#schedule').selectOption('fixed');
    await page.locator('#duration').fill('30');
    await page.locator('#altDuration').fill('10');

    await expect(page.locator('#share')).toBeEnabled();
    await page.locator('#share').click();

    await expect(page.locator('#shareStatus'))
      .toContainText('Plan copied');

    const copied = await page.evaluate(() => window.copiedPlan);

    expect(copied).toContain('67% lower');
    expect(copied).toContain('Open-Meteo');
  });
