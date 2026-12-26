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

Bloom uses Playwright. Prefer deterministic assertions. Vision calls send screenshots to a provider and can cost money. Use the Bloom proxy for visual checks. Missing evidence fails the check. Run `npm run test:vision` offline. Never commit credentials, tokens or PII.

- To run tests, see [setup](README.md#setup), [all-tests commands](README.md#running-tests) and [vision keys and fallback](README.md#vision-checks-and-ai-keys).
- Before writing or debugging tests, read [Bloom UI pitfalls](README.md#bloom-ui-pitfalls). Call `dismissFeedbackModal(page)` after every navigation and before every assertion. Use `waitFor` for visibility and clean up mutations in `afterAll`.
- For failures, [check app health](README.md#diagnosing-failures-app-vs-test) before changing the test.
