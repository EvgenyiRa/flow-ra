import {defineConfig} from '@playwright/test';

// Отдельный запуск и каталог, чтобы замеры не влияли на E2E и его HTML-отчёт.
const backend=process.env.BENCH_BACKEND || 'node';
if (!['node','rust'].includes(backend)) {
  throw new Error('BENCH_BACKEND должен быть node или rust');
}

export default defineConfig({
  testDir:'./tests',
  testMatch:'**/backend.metrics.ts',
  workers:1,
  retries:0,
  timeout:600_000,
  expect:{timeout:15_000},
  use:{
    baseURL:process.env.TARGET_URL || 'https://nginx-dev',
    actionTimeout:15_000,
    navigationTimeout:30_000
  },
  outputDir:'./backend-metrics/'+backend+'/results',
  reporter:[
    ['list'],
    ['html',{open:'never',outputFolder:'./backend-metrics/'+backend+'/report'}]
  ]
});
