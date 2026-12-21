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
