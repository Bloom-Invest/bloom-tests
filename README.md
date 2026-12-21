# bloom-tests

E2E tests for Bloom — Playwright with in-house vision assertions via the Bloom proxy.

## What changed (de-Stably)

The suite previously used Stably AI (`aiAssert`, `agent.act`, and the `stably` CLI runner),
which billed a per-call LLM markup. That's gone. Now:

- Runner is vanilla `@playwright/test` (`playwright test`).
- Visual assertions go through `tests/helpers/aiAssert.ts`, which screenshots the page and
  asks the vision model for a `{ pass, reason }` verdict (see "Vision checks and AI keys").
- `agent.act` typing was replaced with deterministic `locator.fill()`.
- `aiAssertSafe()` still exists (same signature) and now delegates to `aiAssert`.

## Setup

```bash
npm install
npx playwright install chromium
```

Set environment variables:
```bash
export QA_PROXY_API_KEY="<your Bloom proxy key>"
export BASE_URL="https://bloom.onrender.com"       # default; override for staging
```

## Vision checks and AI keys

Each screenshot starts with `muse-ember-1.1` at `https://proxy.getbloom.app/muse/v1/responses`.
On a transport or provider failure, the same screenshot and prompt go to
`gpt-6.1-terra` at `https://proxy.getbloom.app/v1/responses`. Both requests use
`x-proxy-api-key` from `QA_PROXY_API_KEY`, `stream: true` and `store: false`.

Fallback covers network failures, timeouts, interrupted streams, HTTP 401/402/403
(including client restrictions), 408, 429, 5xx and HTTP 400 for unsupported image input.
Other bad requests, missing credentials, malformed verdicts and exhausted retries fail the check.
A structural check cannot substitute for a screenshot verdict, including in `aiAssertSafe`.

A completed `pass: false` ends judgment of that frame. To allow late rendering,
Playwright can take a fresh screenshot after two seconds and start again with Ember.
Capture, requests and retries share the assertion deadline (60 seconds by default).
Ember gets at most half the remaining time to leave room for fallback.

## Running tests

Feature specs live in `tests/all-tests/`. Use the `all-tests` project in
`playwright.config.ts` because `chromium` excludes those specs.
`playwright.global-setup.ts` warms the Render instance before the run.
See [observed app behavior](tests/knowledge.md) for feature-specific details.

```bash
npm test                        # all-tests project
npm run test:headed             # browser visible
npm run test:one -- "Stats"     # single test by grep
npm run report                  # open the HTML report
```

## Writing visual assertions

```ts
import { aiAssert } from '../helpers/aiAssert';

// Whole-viewport check
await aiAssert(page, 'The page shows a price chart for AAPL with a visible dollar price');

// Full page (scrolls to capture off-screen content)
await aiAssert(page, 'Related stocks are visible', { fullPage: true });

// Scoped to one element (cheaper, tighter)
await aiAssert(page, 'The header shows a nav bar and avatar', {
  locator: page.locator('header'),
});
```

Prefer plain Playwright assertions for anything deterministic (text, counts, visibility).
Reserve `aiAssert` for genuinely visual/fuzzy checks ("chart is rendered", "looks plausible").
Every AI call costs money and adds latency.

## CI

CI runs `npm run test:vision` with mocked fetch and no app setup before the real
Playwright suite. Only the E2E step reads the existing `QA_PROXY_API_KEY` secret.

## Bloom UI Pitfalls

These are the recurring causes of test failures. Read before writing or debugging tests.

### 1. Feedback Modal Overlays Everything

Bloom shows feedback modals ("How's your Bloom experience so far?" or "Give feedback directly to the founder") unpredictably on any page. They overlay the entire viewport and block all interactions, including `aiAssert`.

**Fix:** Call `dismissFeedbackModal(page)` from `tests/helpers/dismissFeedbackModal.ts` after every page navigation and before every assertion. It exits in ~2s if no modal is present.

### 2. `isVisible({ timeout })` Does NOT Wait

Playwright's `locator.isVisible()` returns immediately regardless of any timeout option. The timeout is **silently ignored**. This is the #1 cause of race conditions.

```ts
// WRONG — returns immediately, modal may not have rendered yet
if (await modal.isVisible({ timeout: 3000 })) { ... }

// RIGHT — actually waits up to 3s
try {
  await modal.waitFor({ state: 'visible', timeout: 3000 });
  // handle modal
} catch {
  // modal never appeared
}
```

### 3. Back Button Has No Accessible Name

The Bloom Header back button renders as `<Button>` with only an SVG arrow icon. No text, no aria-label. `getByRole('button', { name: /back/i })` will never match.

**Fix:** Use `page.goBack()` (Playwright's browser back) instead.

### 4. Chat Send Button Has No Accessible Name

The send button is an SVG icon with no text or aria-label.

**Fix:** Use `input.press('Enter')` to send messages. Wait 3s+ after each send for the message to register and the free-messages counter to update.

### 5. Free Message Limit

`MAX_FREE_MESSAGES = 3` (defined in `frontend/src/components/ChatPage/index.tsx`). The paywall triggers when `messageCount >= 3`. After 3 messages, the counter shows "0 / 3 free messages left today" with a "Subscribe" link. The 4th message attempt shows an inline paywall message.

### 6. Buttons Below the Fold

Buttons like "Copy collection to portfolio" on collection detail pages are often below the viewport. Use `scrollIntoViewIfNeeded()` before clicking.

### 7. Stock Name vs Ticker

The Bloom API returns `name: ""` for some stocks (including AAPL). Bookmark buttons vanish when name is empty. Always select stocks by ticker symbol (`/AAPL/`), never by company name (`'Apple Inc.'`).

### 8. Algolia Search Flakiness

Live search in headless runs can return unexpected results or hang. Prefer navigating directly from collection rows or known URLs instead of relying on search input.

### 9. Inspecting Failures

Runs produce a standard Playwright HTML report (`npx playwright show-report`) plus screenshots
under `test-results/` on failure. An `aiAssert` failure prints the model's `reason` in the error.

### 10. Chronic Timeout Tests

These tests consistently time out even on a healthy app (as of May 2026): error-handling, symbol-page-deep-content, display-stock-news-financials, stock-chart-interactions, watchlist, different-asset-types, portfolio add/edit/delete. Check known-flaky tests first before blaming the app.

## Diagnosing Failures: App vs Test

Before assuming a test is broken, check if the app itself was degraded:

1. Check Render deploys and Sentry for errors during the run window
2. Re-run the failing tests on a healthy app
3. If the same tests fail on both, it's a test issue; fix the test
4. If they only fail during degradation, the tests are fine

## Writing New Tests

- Always import and use `dismissFeedbackModal` after page navigations
- Use `waitFor({ state: 'visible', timeout })` in try/catch, never `isVisible({ timeout })`
- Use `page.goBack()` for back navigation, not button selectors
- Use ticker symbols in selectors, not company names
- Use `scrollIntoViewIfNeeded()` before clicking below-fold elements
- Add `afterAll` cleanup for any state-mutating tests (bookmarks, portfolios)
- Prefer explicit Playwright selectors over `aiAssert` when a deterministic check exists (cheaper, faster)
