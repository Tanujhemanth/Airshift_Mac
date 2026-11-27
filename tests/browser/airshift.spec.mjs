import { test as base, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';

// Capture actual Chromium execution ranges for each browser scenario.
const test = base.extend({
  captureCoverage: [
    async ({ page }, use, testInfo) => {
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
      try {
        await use();
      } finally {
        const entries = await page.coverage.stopJSCoverage();
        await writeFile(testInfo.outputPath('browser-coverage.json'), JSON.stringify(entries));
      }
    },
    { auto: true },
  ],
});

// Controlled forecast fixture for repeatable testing.
// This is test-only data, never production data.
function forecastFixture() {
  const now = Math.floor(Date.now() / 1000);
  const first = Math.floor((now + 1800) / 3600) * 3600 - 1800;

  const time = Array.from({ length: 36 }, (_, index) => first + index * 3600);

  return {
    timezone: 'Asia/Kolkata',
    current: {
      time: now,
      us_aqi: 80,
      pm2_5: 30,
      pm10: 50,
    },
    hourly: {
      time,
      us_aqi: time.map(() => 80),
      pm2_5: time.map(() => 30),
    },
  };
}

test.beforeEach(async ({ page }) => {
  await page.route('https://air-quality-api.open-meteo.com/**', (route) =>
    route.fulfill({
      json: forecastFixture(),
      headers: {
        'access-control-allow-origin': '*',
      },
    })
  );
});

test('dashboard displays forecast and pollutant values', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('#aqi')).toHaveText('80');

  await expect(page.locator('#category')).toHaveText('Moderate');

  await expect(page.locator('#pm25')).toContainText('30');

  await expect(page.locator('#pm10')).toContainText('50');

  await expect(page.locator('#usual')).toBeEnabled();
});

test('PIN-code search loads the correct postal area', async ({ page }) => {
  await page.goto('/');

  await page.locator('#city').fill('520012');

  await page.locator('#search button').click();

  await expect(page.locator('#place')).toContainText('520012');

  await expect(page.locator('#placeDetail')).toContainText('Representative postal-area location');

  await expect(page.locator('#forecast-title')).toBeFocused();

  await expect(page.locator('#aqi')).toHaveText('80');
});

test('invalid PIN codes display a useful error', async ({ page }) => {
  await page.goto('/');

  await page.locator('#city').fill('000000');

  await page.locator('#search button').click();

  await expect(page.locator('#searchStatus')).toContainText('PIN code not found');
});

test('school pickup comparison and instant assistant', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('#usual')).toBeEnabled();

  await page.locator('#schedule').selectOption('fixed');

  await page.locator('#duration').fill('30');

  await page.locator('#altDuration').fill('10');

  await expect(page.locator('#comparison')).toContainText('67% lower');

  await page.locator('#question').fill('Compare exposure');

  await expect(page.locator('#askButton')).toBeEnabled();

  await page.locator('#askButton').click();

  await expect(page.locator('#answer')).toContainText('67% lower');

  await expect(page.locator('#answer')).toContainText('Instant plan-based answer');
});

test('provider failure does not display fabricated AQI', async ({ page }) => {
  await page.route('https://air-quality-api.open-meteo.com/**', (route) =>
    route.fulfill({
      status: 503,
      headers: {
        'access-control-allow-origin': '*',
      },
    })
  );

  await page.goto('/');

  await expect(page.locator('#category')).toHaveText('Unavailable');

  await expect(page.locator('#aqi')).toHaveText('—');

  await expect(page.locator('#askButton')).toBeDisabled();

  await expect(page.locator('#forecastStatus')).toContainText('could not be reached');
});

test('keyboard navigation provides a skip link', async ({ page }) => {
  await page.goto('/');

  await page.keyboard.press('Tab');

  await expect(page.locator('.skip')).toBeFocused();

  await page.keyboard.press('Enter');

  await expect(page.locator('#main')).toBeFocused();
});

test('desktop accessibility audit', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('#aqi')).toHaveText('80');

  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();

  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
});

test('mobile layout and accessibility audit', async ({ page }) => {
  await page.setViewportSize({
    width: 390,
    height: 844,
  });

  await page.goto('/');

  await expect(page.locator('#aqi')).toHaveText('80');

  const fitsScreen = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  expect(fitsScreen).toBe(true);

  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();

  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
});

test('copy plan includes forecast source and exposure comparison', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText(text) {
          window.copiedPlan = text;
        },
      },
    });
  });

  await page.goto('/');
  await expect(page.locator('#usual')).toBeEnabled();

  await page.locator('#schedule').selectOption('fixed');
  await page.locator('#duration').fill('30');
  await page.locator('#altDuration').fill('10');

  await expect(page.locator('#share')).toBeEnabled();
  await page.locator('#share').click();

  await expect(page.locator('#shareStatus')).toContainText('Plan copied');

  const copied = await page.evaluate(() => window.copiedPlan);

  expect(copied).toContain('67% lower');
  expect(copied).toContain('Open-Meteo');
});

test('flexible-time finder renders an actual complete comparison', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#usual')).toBeEnabled();
  await page.locator('#activity').selectOption('community');
  await page.locator('#schedule').selectOption('flexible');
  await page.locator('#altDuration').fill('90');
  await page.locator('#findLower').click();
  await expect(page.locator('#comparison')).toContainText('Chosen local time:');
  await expect(page.locator('#comparison')).toContainText('90 min');
  await expect(page.locator('#share')).toBeEnabled();
});

test('invalid outdoor duration disables plan sharing and assistant', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#usual')).toBeEnabled();
  await page.locator('#duration').fill('0');
  await expect(page.locator('#duration')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#comparison')).toContainText('Enter a whole number');
  await expect(page.locator('#share')).toBeDisabled();
  await expect(page.locator('#askButton')).toBeDisabled();
});

test('city search selects a result and refreshes the forecast', async ({ page }) => {
  await page.route('https://geocoding-api.open-meteo.com/**', (route) =>
    route.fulfill({
      json: {
        results: [
          { name: 'Vijayawada', admin1: 'Andhra Pradesh', country: 'India', latitude: 16.50617, longitude: 80.64801 },
        ],
      },
      headers: { 'access-control-allow-origin': '*' },
    })
  );
  await page.goto('/');
  await expect(page.locator('#aqi')).toHaveText('80');
  await page.locator('#city').fill('Vijayawada');
  await page.locator('#search button').click();
  await page.locator('#results button').filter({ hasText: 'Vijayawada' }).click();
  await expect(page.locator('#place')).toContainText('Vijayawada');
  await expect(page.locator('#aqi')).toHaveText('80');
  await expect(page.locator('#forecast-title')).toBeFocused();
});

test('forecast recovers after a failed provider request', async ({ page }) => {
  let requests = 0;
  await page.route('https://air-quality-api.open-meteo.com/**', (route) => {
    requests++;
    return route.fulfill(
      requests === 1
        ? {
            status: 503,
            headers: { 'access-control-allow-origin': '*' },
          }
        : { json: forecastFixture(), headers: { 'access-control-allow-origin': '*' } }
    );
  });
  await page.goto('/');
  await expect(page.locator('#category')).toHaveText('Unavailable');
  await expect(page.locator('#aqi')).toHaveText('—');
  await page.locator('#refresh').click();
  await expect(page.locator('#aqi')).toHaveText('80');
  await expect(page.locator('#category')).toHaveText('Moderate');
});

test('clipboard denial displays a useful message', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText() {
          throw new Error('Permission denied');
        },
      },
    });
  });
  await page.goto('/');
  await expect(page.locator('#usual')).toBeEnabled();
  await page.locator('#schedule').selectOption('fixed');
  await page.locator('#duration').fill('30');
  await page.locator('#altDuration').fill('10');
  await page.locator('#share').click();
  await expect(page.locator('#shareStatus')).toContainText('Clipboard access was blocked');
});

test('missing PM2.5 remains unavailable without disabling AQI comparison', async ({ page }) => {
  await page.route('https://air-quality-api.open-meteo.com/**', (route) => {
    const data = forecastFixture();
    data.current.pm2_5 = null;
    data.hourly.pm2_5 = data.hourly.time.map(() => null);
    return route.fulfill({ json: data, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto('/');
  await expect(page.locator('#aqi')).toHaveText('80');
  await expect(page.locator('#pm25')).toHaveText('—');
  await page.locator('#schedule').selectOption('fixed');
  await page.locator('#duration').fill('30');
  await page.locator('#altDuration').fill('10');
  await expect(page.locator('#comparison')).toContainText('same forecast peak AQI');
  await expect(page.locator('#comparison')).not.toContainText('67% lower');
});
