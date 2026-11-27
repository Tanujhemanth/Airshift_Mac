import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 30000,
  fullyParallel: true,
  reporter: 'line',

  use: {
    baseURL: 'http://127.0.0.1:4177',
    browserName: 'chromium',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },

  webServer: {
    command: 'python3 -m http.server 4177 --bind 127.0.0.1 --directory dist',
    url: 'http://127.0.0.1:4177',
    reuseExistingServer: false,
    timeout: 15000,
  },
});
