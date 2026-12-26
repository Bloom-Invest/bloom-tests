import { test, expect } from '@playwright/test';
import { aiAssert } from '../helpers/aiAssert';

/**
 * Test: Symbol page deep content
 * Verify Bottom Line, earnings, news, and "Appears in" sections.
 */
test("Symbol page shows Bottom Line, news, and collection associations", async ({ page }) => {
  await test.step("Navigate to AAPL symbol page", async () => {
    await page.goto('/symbol/AAPL', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('text=/AAPL/').first().describe('AAPL ticker')).toBeVisible({ timeout: 10000 });
  });

  await test.step("Verify price and company name are displayed", async () => {
    await expect(page.locator('text=/\\$[\\d,.]+/').first().describe('Stock price')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('text=/Apple/i').first().describe('Company name')).toBeVisible({ timeout: 5000 });
  });

  await test.step("Verify Bottom Line section with financial metrics", async () => {
    await expect(page.locator('text=/Bottom Line/i').first().describe('Bottom Line heading')).toBeVisible({ timeout: 10000 });

    await aiAssert(
      page,
      'The Bottom Line section shows financial health indicators like profit, growth, price, or activity with colored indicators (green, orange, or red).',
      {
        timeout: 60000,
        fullPage: true,
      },
    );
  });

  await test.step("Verify Key Events or Earnings section exists", async () => {
    await expect(page.locator('text=/Key Events|Earnings Transcripts|Insights/i').first().describe('Key Events or Earnings section')).toBeVisible({ timeout: 10000 });
  });

  await test.step("Scroll down and verify additional sections", async () => {
    await page.evaluate(() => window.scrollBy(0, 3000));
    await page.waitForTimeout(1000);

    await aiAssert(
      page,
      'After scrolling, the page shows additional content such as related industry peers, key events/news, or collection associations for the stock.',
      {
        timeout: 60000,
        fullPage: true,
      },
    );
  });
});
