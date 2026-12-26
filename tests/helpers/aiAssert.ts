import { Page, Locator, test } from '@playwright/test';

const muse = { model: 'muse-ember-1.1', url: 'https://proxy.getbloom.app/muse/v1/responses' };
const terra = { model: 'gpt-6.1-terra', url: 'https://proxy.getbloom.app/v1/responses' };
const MAX_TRANSPORT_RETRIES = 2;

export interface AiAssertOptions {
  /** Total budget to keep polling (re-screenshot + re-judge) until the verdict passes. */
  timeout?: number;
  /** Per-request abort timeout (each provider attempt). Defaults to min(timeout, 30000). */
  fetchTimeout?: number;
  fullPage?: boolean;
  /** Scope the screenshot + judgment to a single element. */
  locator?: Locator;
}

export interface Verdict {
  pass: boolean;
  reason: string;
}

class ProviderError extends Error {
  constructor(message: string, readonly retryable = true) {
    super(message);
  }
}

function buildPrompt(prompt: string): string {
  return (
    `You are a strict QA visual assertion checker for a web app screenshot.\n` +
    `Assertion to verify: "${prompt}"\n\n` +
    `Reply with ONLY a JSON object, no prose, no code fences:\n` +
    `{"pass": <true|false>, "reason": "<one concise sentence>"}\n` +
    `pass=true only if the screenshot clearly satisfies the assertion.`
  );
}

export function parseVerdict(content: string): Verdict {
  let verdict;
  try {
    verdict = JSON.parse(content);
  } catch {
    throw new Error('Invalid vision verdict');
  }
  if (typeof verdict?.pass !== 'boolean' || typeof verdict.reason !== 'string' || !verdict.reason.trim()) {
    throw new Error('Invalid vision verdict');
  }
  return { pass: verdict.pass, reason: verdict.reason };
}

// Only trust text once the response completes. A partial stream can look like a pass.
export function parseResponsesSse(sse: string): string {
  const done: string[] = [];
  const deltas: string[] = [];
  for (const line of sse.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    let ev: any;
    try {
      ev = JSON.parse(payload);
    } catch {
      throw new Error('Malformed vision stream');
    }
    if (['error', 'response.failed', 'response.incomplete'].includes(ev?.type)) {
      throw new ProviderError('Vision stream failed');
    }
    if (ev?.type === 'response.completed') {
      if (!ev.response || ev.response.error || (ev.response.status && ev.response.status !== 'completed')) {
        throw new Error('Invalid vision completion');
      }
      const parts: string[] = [];
      for (const item of ev.response?.output ?? []) {
        for (const c of item?.content ?? []) {
          if (c?.type === 'output_text' && typeof c.text === 'string') parts.push(c.text);
        }
      }
      return parts.join('') || (done.length ? done.join('') : deltas.join(''));
    } else if (ev?.type === 'response.output_text.done' && typeof ev.text === 'string') {
      done.push(ev.text);
    } else if (ev?.type === 'response.output_text.delta' && typeof ev.delta === 'string') {
      deltas.push(ev.delta);
    }
  }
  throw new ProviderError('Vision stream ended before completion');
}

async function fetchWithTimeout(
  provider: string,
  url: string,
  init: RequestInit,
  timeout: number,
): Promise<{ status: number; ok: boolean; text: string }> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeout);
  try {
    // Read the body inside the timeout so a stalled stream is also aborted.
    const resp = await fetch(url, { ...init, signal: controller.signal });
    const text = await resp.text();
    return { status: resp.status, ok: resp.ok, text };
  } catch {
    throw new ProviderError(`${provider} request failed`);
  } finally {
    clearTimeout(t);
  }
}

async function callProxy(
  route: typeof muse,
  apiKey: string,
  imageB64: string,
  prompt: string,
  timeout: number,
): Promise<string> {
  const body = {
    model: route.model,
    stream: true,
    store: false,
    // Includes thinking. Ember can spend over 1,500 tokens before it answers.
    max_output_tokens: 4000,
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_image', image_url: `data:image/png;base64,${imageB64}` },
          { type: 'input_text', text: buildPrompt(prompt) },
        ],
      },
    ],
  };
  const resp = await fetchWithTimeout(
    route.model,
    route.url,
    {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
        'x-proxy-api-key': apiKey,
      },
      body: JSON.stringify(body),
    },
    timeout,
  );
  if (!resp.ok) {
    const { status, text } = resp;
    const message = `${route.model} HTTP ${status}`;
    if (status === 408 || status === 429 || status >= 500) throw new ProviderError(message);
    // A model capability error is distinct from a malformed screenshot or request.
    const detail = text.replace(/doesn't/gi, 'does not').replace(/[_'"`]/g, ' ').replace(/\s+/g, ' ');
    const unsupportedImage = status === 400 && (
      /does not support (?:input images?|images?|vision)|unsupported image (?:input|capability)/i.test(detail) ||
      /(?:input image|image(?:s| url| inputs?)?|vision) (?:is |are )?(?:not supported|unsupported|only supported by)/i.test(detail)
    );
    if ([401, 402, 403].includes(status) || unsupportedImage) throw new ProviderError(message, false);
    throw new Error(message);
  }
  return parseResponsesSse(resp.text);
}

function remaining(deadline: number): number {
  const ms = deadline - Date.now();
  if (ms <= 0) throw new Error('Vision assertion timed out');
  return ms;
}

export async function callVision(
  imageB64: string,
  prompt: string,
  fetchTimeout: number,
  deadline = Date.now() + fetchTimeout,
): Promise<Verdict> {
  const key = process.env.QA_PROXY_API_KEY?.trim();
  if (!key) throw new Error('QA_PROXY_API_KEY is required');
  if (!imageB64.trim() || !prompt.trim()) throw new Error('Missing screenshot or assertion');

  // Reserve time for Terra even if Ember stalls. Only provider errors cross this boundary.
  const primaryTimeout = Math.min(fetchTimeout, Math.ceil(remaining(deadline) / 2));
  let content: string;
  try {
    content = await callProxy(muse, key, imageB64, prompt, primaryTimeout);
  } catch (err) {
    if (!(err instanceof ProviderError)) throw err;
    const fallbackTimeout = Math.min(fetchTimeout, remaining(deadline));
    console.warn(`[aiAssert] ${err.message}; trying ${terra.model}`);
    content = await callProxy(terra, key, imageB64, prompt, fallbackTimeout);
  }
  remaining(deadline);
  const verdict = parseVerdict(content);
  verdict.reason = verdict.reason.replaceAll(key, '[redacted]');
  return verdict;
}

/**
 * Visual assertion. Throws (failing the test) when the model judges the
 * screenshot does not satisfy `prompt`.
 */
export async function aiAssert(
  page: Page,
  prompt: string,
  options: AiAssertOptions = {},
): Promise<void> {
  const { timeout = 60000, fullPage = false, locator } = options;
  const fetchTimeout = options.fetchTimeout ?? Math.min(timeout, 30000);
  const shotTarget = locator ?? page;

  const deadline = Date.now() + timeout;
  const POLL_INTERVAL_MS = 2000;
  let lastFailure: Error | null = null;
  let transportRetries = 0;

  // Poll: re-screenshot + re-judge until the verdict passes or the budget expires.
  // This mirrors Playwright's expect()/Stably's aiAssert so content that renders a
  // few seconds after DOM load is not a false failure.
  do {
    const buffer = await shotTarget.screenshot({
      ...(locator ? {} : { fullPage }),
      timeout: remaining(deadline),
    });
    const imageB64 = buffer.toString('base64');

    try {
      const verdict = await callVision(imageB64, prompt, fetchTimeout, deadline);
      if (verdict.pass) {
        test.info().annotations.push({
          type: 'aiAssert-pass',
          description: `${prompt.slice(0, 120)} :: ${verdict.reason.slice(0, 160)}`,
        });
        return;
      }
      // Genuine visual FAIL — remember it and re-poll (content may still render).
      lastFailure = new Error(
        `aiAssert FAILED\n  Assertion: ${prompt}\n  Model reason: ${verdict.reason}`,
      );
    } catch (err) {
      if (err instanceof ProviderError && err.retryable && transportRetries < MAX_TRANSPORT_RETRIES) {
        const delay = 1500 * ++transportRetries;
        if (Date.now() + delay < deadline) {
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
      }
      throw err;
    }

    if (Date.now() + POLL_INTERVAL_MS >= deadline) break;
    await page.waitForTimeout(POLL_INTERVAL_MS);
  } while (Date.now() < deadline);

  throw (
    lastFailure ??
    new Error(`aiAssert: no verdict within ${timeout}ms\n  Assertion: ${prompt}`)
  );
}
