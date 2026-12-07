import assert from 'node:assert/strict';
import test from 'node:test';
import { getApiErrorMessage, requestWithRetry } from './gemini-api.mjs';

test('retries a temporary 503 response and returns the successful response', async () => {
  let attempts = 0;
  const delays = [];
  const response = await requestWithRetry(async () => {
    attempts += 1;
    return attempts === 1
      ? new Response('', { status: 503, headers: { 'retry-after': '0' } })
      : new Response('{}', { status: 200 });
  }, { wait: async (milliseconds) => delays.push(milliseconds) });

  assert.equal(response.status, 200);
  assert.equal(attempts, 2);
  assert.deepEqual(delays, [0]);
});

test('does not retry a permanent 403 response', async () => {
  let attempts = 0;
  const response = await requestWithRetry(async () => {
    attempts += 1;
    return new Response('', { status: 403 });
  });

  assert.equal(response.status, 403);
  assert.equal(attempts, 1);
});

test('stops after four attempts when Gemini keeps returning 503', async () => {
  let attempts = 0;
  const response = await requestWithRetry(async () => {
    attempts += 1;
    return new Response('', { status: 503, headers: { 'retry-after': '0' } });
  }, { wait: async () => {} });

  assert.equal(response.status, 503);
  assert.equal(attempts, 4);
});

test('extracts and limits the provider error message', async () => {
  const response = new Response(JSON.stringify({
    error: { message: 'Quota exceeded\nTry again later.' },
  }), { status: 429 });

  assert.equal(await getApiErrorMessage(response), 'Quota exceeded Try again later.');
});

test('returns an empty provider error message for an unrecognized response', async () => {
  const response = new Response('not json', { status: 429 });

  assert.equal(await getApiErrorMessage(response), '');
});