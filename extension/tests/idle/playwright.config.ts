import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 225_000,
  workers: 1,
  retries: 0,
  reporter: 'list',
  outputDir: '../../test-results/idle',
});
