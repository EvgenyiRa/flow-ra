import { test, expect } from '@playwright/test';
import database from '../services/database.js'; // путь к вашему CommonJS-модулю

test.use({ baseURL: process.env.TARGET_URL || 'https://nginx-dev' });
test('test', async ({ page }) => {
  const res = await database.initialize();
  if (!res) {
    throw new Error('Ошибка инициализации БД');
  }
  await page.goto('/#/');
  await page.getByRole('button', { name: 'OK' }).click();
  await page.getByRole('textbox', { name: 'Email' }).click();
  // ... остальные действия
});