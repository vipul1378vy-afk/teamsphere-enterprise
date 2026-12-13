import { test, expect } from '@playwright/test';

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;
const workspaceSlug = process.env.E2E_WORKSPACE_SLUG;

test('a configured workspace member can sign in', async ({ page }) => {
  test.skip(!email || !password, 'Set E2E_EMAIL and E2E_PASSWORD for a dedicated test workspace.');

  await page.goto('/');
  if (workspaceSlug) await page.getByLabel('Workspace slug').fill(workspaceSlug);
  await page.getByLabel('Work email').fill(email!);
  await page.getByLabel('Password').fill(password!);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});
