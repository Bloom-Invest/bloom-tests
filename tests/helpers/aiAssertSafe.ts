import { Page } from '@playwright/test';
import { aiAssert } from './aiAssert';

// Keep legacy options source-compatible. Structural checks cannot replace visual evidence.
export async function aiAssertSafe(
  page: Page,
  prompt: string,
  options: {
    timeout?: number;
    fullPage?: boolean;
    fallback?: () => Promise<boolean>;
  } = {},
): Promise<void> {
  await aiAssert(page, prompt, options);
}
