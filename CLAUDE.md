# bloom-tests

Bloom uses Playwright. Prefer deterministic assertions. Vision calls send screenshots to a provider and can cost money. Use the Bloom proxy for visual checks. Missing evidence fails the check. Run `npm run test:vision` offline. Never commit credentials, tokens or PII.

- To run tests, see [setup](README.md#setup), [all-tests commands](README.md#running-tests) and [vision keys and fallback](README.md#vision-checks-and-ai-keys).
- Before writing or debugging tests, read [Bloom UI pitfalls](README.md#bloom-ui-pitfalls). Call `dismissFeedbackModal(page)` after every navigation and before every assertion. Use `waitFor` for visibility and clean up mutations in `afterAll`.
- For failures, [check app health](README.md#diagnosing-failures-app-vs-test) before changing the test.
