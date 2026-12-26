import { test, expect } from '@playwright/test';
import { aiAssert } from '../helpers/aiAssert';

test("Notifications page loads and displays notification history or empty state", async ({ page }) => {
  await test.step("Navigate to the Notifications page", async () => {
    await page.goto('/notifications', { waitUntil: 'domcontentloaded' });
    const closeBtn = page.getByRole('button', { name: 'Close' });
    try {
      await closeBtn.waitFor({ state: 'visible', timeout: 5000 });
      await closeBtn.click();
    } catch {
      // No overlay
    }
    await page.waitForLoadState('domcontentloaded');
  });

  await test.step("Verify the page renders without errors", async () => {
    // Page should not show a crash or error
    await expect(page.locator('body')).toBeVisible();
    await aiAssert(
      page,
      'A notifications page, notification history list, or empty state is visible. The page is not showing a crash or blank white screen.',
      {
        timeout: 60000,
      },
    );
  });
});
