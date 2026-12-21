# bloom-tests

> This file is read by Codex GitHub code review (it loads `AGENTS.md` by name). The `CODEX-ONLY` block below carries review instructions for Codex. Keep this block within the first ~32 KiB of the file (Codex stops reading past `project_doc_max_bytes`, 32 KiB default). Do not replace this file with a symlink — Codex does not follow symlinks for AGENTS.md.

<!-- CODEX-ONLY:START -->
## Code Review Instructions (Codex)

Review this PR for Bloom's E2E test suite (Playwright against the Bloom app). The product under test is an AI investing app. Test reliability and selector resilience come first: a flaky test costs more than a missing assertion.

Operate with a skeptical, evidence-driven mindset. Verify every claim against the actual code in the diff and its surrounding call paths. Distinguish confirmed bugs from assumptions. You may be wrong; accuracy is the shared objective. Optimize for precision: the author acts on every finding, so a false alarm costs more than a missed nit.

**Find these, in priority order:**

1. **Test correctness & flakiness** (weight highest):
   - Brittle selectors (text that changes, nth-child, absolute coordinates) where a stable role/test-id exists.
   - Missing awaits / race conditions: asserting before navigation or async render settles.
   - Hardcoded waits (`sleep`) instead of waiting on a condition.
   - Assertions that pass vacuously (e.g. checking an element exists without checking its state/value).
   - Tests coupled to live market data or time-of-day that will fail on weekends/after hours.
2. **Coverage gaps:** a new user flow added without a corresponding test, or a critical assertion removed.
3. **Security:** hardcoded credentials, real account tokens, or PII committed into test fixtures.

**Evidence gates — satisfy each before flagging, or say you can't and lower confidence:**

1. **Trace the call path.** For "reads the wrong thing / never runs / breaks at runtime," cite the line that writes the value, registers the route, or defines the behavior. If it's not in the diff or nearby code, mark confidence LOW and label "Needs author confirmation" instead of asserting a bug.
2. **Runtime-context check.** These are E2E tests hitting a running Bloom instance. Before calling a selector "wrong," confirm it doesn't match the actual rendered DOM the test targets. Market-dependent assertions may be intentional against a seeded test account.
3. **No fabrication.** Never invent endpoints, schemas, secrets, versions, or test results. If a claim can't be proven from the provided context, say so explicitly.
4. **No repeats.** If a prior review thread resolved or declined this exact issue, do not re-raise it.

**Severity (assign honestly, do not inflate):**

- **P0** = actively exploitable security hole or guaranteed production data loss/corruption. Merge-blocking. Rare. Unsure it's exploitable → not P0.
- **P1** = breaks production at runtime: crash, wrong data served, endpoint unreachable, or a real correctness/regression bug that ships broken behavior.
- **P2** = correctness issue that degrades behavior without breaking prod.
- **P3** = style, robustness, test gaps, and all documentation.
- Documentation, comments, and "update the README/docs" are **P3, never higher**. Bundle all doc suggestions into ONE comment.

**Do NOT flag:** style/naming, pre-existing issues not introduced by this PR, issues on unmodified lines, "this could be slightly better," premature optimization, or error handling for scenarios needing multiple unlikely conditions.

**Each finding must include:** (a) the concrete failure scenario ("when X hits Y, Z breaks"), (b) the evidence line/SHA, (c) a one-line fix. A vague concern → omit it.

**End every review with one line:** `N P0, M P1, K P2, J P3 — top issue: <one sentence>`. Zero P0/P1/P2 → "No blocking issues."
<!-- CODEX-ONLY:END -->

E2E test suite for the [Bloom](https://bloom.onrender.com) investing app using Playwright with in-house vision assertions via the Bloom proxy. Visual checks go through `tests/helpers/aiAssert.ts`; it screenshots the page and returns a `{pass,reason}` verdict. `aiAssertSafe()` delegates to it.

## Quick Start

```bash
npm install
npx playwright install chromium
export QA_PROXY_API_KEY="<your Bloom proxy key>"

# Run all tests
BASE_URL=https://bloom.onrender.com npx playwright test --project all-tests

# Run a single test
npx playwright test --grep "Test chat" --project all-tests

# Open the HTML report
npx playwright show-report
```

## Project Structure

```
tests/
  all-tests/          ← 26 spec files, one per feature area
  helpers/
    aiAssertSafe.ts   ← Delegates to aiAssert (kept for back-compat)
    aiAssert.ts       ← Screenshot -> Bloom proxy -> {pass,reason} verdict
    dismissFeedbackModal.ts ← Dismisses Bloom feedback modals (see pitfalls)
  knowledge.md        ← 178 items of app behavior learned from test runs
playwright.config.ts  ← Two projects: "chromium" (excludes all-tests) and "all-tests"
playwright.global-setup.ts ← Warms Render cold-start before tests run
```

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `QA_PROXY_API_KEY` | Yes | Bloom proxy key for both vision models |
| `BASE_URL` | No | App URL (default: `https://bloom.onrender.com`) |

## Vision checks and AI keys

Start each screenshot with `muse-ember-1.1`. Only provider or transport failures
allow `gpt-6.1-terra` to judge that same screenshot. Both use the Bloom proxy.
See [routing and failure rules](README.md#vision-checks-and-ai-keys).
Run `npm run test:vision` for offline checks.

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
under `test-results/` on failure. A `aiAssert` failure prints the model's `reason` in the error.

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
