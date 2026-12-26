import { test, expect } from '@playwright/test';
import { aiAssert } from '../helpers/aiAssert';

/**
 * Test: Chat basic functionality
 * Send a message, verify AI responds, verify suggested follow-up questions.
 */
test("Chat page allows sending messages and receiving AI responses", async ({ page }) => {
  await test.step("Navigate to the Chat page", async () => {
    await page.goto('/chat', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('domcontentloaded');
  });

  await test.step("Verify chat interface loads with suggested questions", async () => {
    const messageInput = page.getByRole('textbox').describe('Chat message input');
    await expect(messageInput).toBeVisible({ timeout: 10000 });

    // Should show suggested question buttons
    const suggestedQuestions = page.locator('button').filter({ hasText: /netflix|P\/E|bloom|NVIDIA|portfolio|invest|market/i });
    await expect(suggestedQuestions.first().describe('Suggested question button')).toBeVisible({ timeout: 10000 });
  });

  await test.step("Click a suggested question and verify AI responds", async () => {
    // Click "What can I do with Bloom?" or similar general question
    const bloomQuestion = page.locator('button').filter({ hasText: /What can I do with Bloom/i });
    try {
      await bloomQuestion.waitFor({ state: 'visible', timeout: 3000 });
      await bloomQuestion.click();
    } catch {
      const firstSuggestion = page.locator('button').filter({ hasText: /netflix|P\/E|invest|NVIDIA|portfolio|market/i }).first();
      await firstSuggestion.click();
    }

    // Wait for the AI to finish processing before asserting on response content.
    // The chat shows a "processing..." indicator while generating; wait for it to appear
    // then disappear, so we know the response is fully rendered.
    const processingIndicator = page.getByText('processing...', { exact: false });
    // First, wait briefly for the processing indicator to appear (it may already be visible)
    await processingIndicator.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {
      // It's possible the response was fast enough that processing already finished
    });
    // Now wait for processing to finish (disappear) with a generous timeout
    await processingIndicator.waitFor({ state: 'hidden', timeout: 180000 });

    // Use aiAssert to verify the AI actually responded with meaningful content.
    await aiAssert(
      page,
      'The chat shows an AI-generated response with investing-related content (not just the original question or loading state).',
      {
        timeout: 60000,
      },
    );
  });

  await test.step("Verify message counter decremented", async () => {
    const counter = page.getByTestId('chat-composer-dock')
      .getByLabel('2 / 3 free messages left today', { exact: true });
    await expect(counter).toBeVisible();
    await expect(counter).toHaveText('2 left');
  });
});
