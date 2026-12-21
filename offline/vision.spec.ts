import { expect, test, type Page } from '@playwright/test';
import { aiAssert, callVision } from '../tests/helpers/aiAssert';
import { aiAssertSafe } from '../tests/helpers/aiAssertSafe';

const ember = 'https://proxy.getbloom.app/muse/v1/responses';
const terra = 'https://proxy.getbloom.app/v1/responses';
const originalFetch = globalThis.fetch;
const requests: Request[] = [];
const replies: (Response | Error | ((signal: AbortSignal) => Promise<Response>))[] = [];

test.beforeEach(() => {
  process.env.QA_PROXY_API_KEY = 'mock-key';
  requests.length = replies.length = 0;
  globalThis.fetch = async (url, init) => {
    requests.push(new Request(url, init));
    const reply = replies.shift();
    if (!reply || reply instanceof Error) throw reply;
    return typeof reply === 'function' ? reply(init!.signal!) : reply;
  };
});

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.QA_PROXY_API_KEY;
});

function completed(text: string) {
  const output = [{ content: [{ type: 'output_text', text }] }];
  return new Response('data: ' + JSON.stringify({ type: 'response.completed', response: { output } }));
}

const pass = () => completed('{"pass":true,"reason":"visible"}');
const fail = () => completed('{"pass":false,"reason":"absent"}');
const urls = () => requests.map(r => r.url);
const check = () => callVision('cG5n', 'chart visible', 1000);

for (const [status, message] of [
  [403, 'client restricted'], [400, 'Model does not support image inputs'],
  [400, "This model doesn't support 'input_image'"], [400, 'Image input is not supported'],
  [429, 'busy'], [503, 'unavailable'],
] as const) {
  test(`HTTP ${status} (${message}) retries identical evidence through Terra`, async () => {
    replies.push(new Response(message, { status }), pass());
    expect((await check()).pass).toBe(true);
    expect(urls()).toEqual([ember, terra]);
    const bodies = await Promise.all(requests.map(r => r.json()));
    expect(bodies.map(b => b.model)).toEqual(['muse-ember-1.1', 'gpt-6.1-terra']);
    expect(bodies[0].input).toEqual(bodies[1].input);
    expect(bodies[0].input[0].content).toEqual([
      { type: 'input_image', image_url: 'data:image/png;base64,cG5n' },
      { type: 'input_text', text: expect.stringContaining('chart visible') },
    ]);
    for (const r of requests) {
      expect(r.headers.get('x-proxy-api-key')).toBe('mock-key');
      expect(r.headers.has('authorization')).toBe(false);
      expect(r.redirect).toBe('error');
    }
    for (const body of bodies) expect(body).toMatchObject({ stream: true, store: false });
  });
}

test('missing credentials or screenshot stops before inference', async () => {
  await expect(callVision('', 'chart', 100)).rejects.toThrow('Missing screenshot');
  delete process.env.QA_PROXY_API_KEY;
  await expect(check()).rejects.toThrow('QA_PROXY_API_KEY');
  expect(requests).toHaveLength(0);
});

test('bad request and malformed completed verdicts never switch judges', async () => {
  replies.push(new Response('invalid image mock-key', { status: 400 }),
    completed('mock-key'), completed('{"pass":"true","reason":"visible"}'), completed('{"pass":true}'));
  await expect(check()).rejects.toThrow(/^muse-ember-1.1 HTTP 400$/);
  for (let i = 0; i < 3; i++) await expect(check()).rejects.toThrow(/^Invalid vision verdict$/);
  expect(urls()).toEqual([ember, ember, ember, ember]);
});

test('a partial pass cannot override transport failure or a negative fallback verdict', async () => {
  replies.push(new Response('data: ' + JSON.stringify({
    type: 'response.output_text.delta', delta: '{"pass":true,"reason":"visible"}',
  })), fail());
  expect(await check()).toEqual({ pass: false, reason: 'absent' });
  expect(urls()).toEqual([ember, terra]);
});

test('a stalled primary leaves time for fallback within the original budget', async () => {
  replies.push(signal => new Promise((_, reject) => signal.addEventListener('abort', () => reject())),
    pass());
  expect((await callVision('cG5n', 'chart', 500)).pass).toBe(true);
  expect(urls()).toEqual([ember, terra]);
});

test('negative verdicts poll fresh screenshots starting at Ember', async () => {
  let frame = 0;
  const page = {
    screenshot: async () => Buffer.from(String(++frame)),
    waitForTimeout: async () => {},
  } as Page;
  replies.push(fail(), new Error('offline'), fail(), pass());
  await aiAssert(page, 'chart', { timeout: 5000 });
  expect(urls()).toEqual([ember, ember, terra, ember]);
  const images = await Promise.all(requests.map(async r => (await r.json()).input[0].content[0].image_url));
  expect(images[0]).not.toBe(images[1]);
  expect(images[1]).toBe(images[2]);
  expect(images[2]).not.toBe(images[3]);
});

test('legacy wrapper cannot soften failures or expose provider diagnostics', async () => {
  const page = { screenshot: async () => Buffer.from('png') } as Page;
  const assert = () => aiAssertSafe(page, 'chart', { timeout: 1000, fallback: async () => true });
  replies.push(fail(), new Error('mock-key'), new Response('mock-key', { status: 503 }));
  await expect(assert()).rejects.toThrow('absent');
  await expect(assert()).rejects.toThrow(/^gpt-6.1-terra HTTP 503$/);
  expect(urls()).toEqual([ember, ember, terra]);
});

test('access denied on both routes cannot pass the assertion', async () => {
  replies.push(new Response('restricted', { status: 403 }), new Response('mock-key', { status: 403 }));
  await expect(check()).rejects.toThrow(/^gpt-6.1-terra HTTP 403$/);
  expect(urls()).toEqual([ember, terra]);
});

test('a stalled fallback is aborted within the shared deadline', async () => {
  replies.push(new Error('offline'), signal => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject());
  }));
  await expect(callVision('cG5n', 'chart', 30000, Date.now() + 200)).rejects.toThrow('request failed');
  expect(urls()).toEqual([ember, terra]);
});
