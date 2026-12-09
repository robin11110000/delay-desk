import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../src/api/router.mjs';
import { config } from '../src/config.mjs';

process.env.DELAYDESK_STORE = 'memory';
config.sessionSecret = 'router-test-secret-router-test-secret';
const A = '3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G';
const call = (method, path, body = {}, headers = {}) => route({ method, path, body, headers, query: {} });

test('status reports an unconfigured desk honestly and never leaks secrets', async () => {
  const r = await call('GET', '/api/status');
  assert.equal(r.status, 200);
  assert.equal(r.body.ready, false);
  assert.ok(!JSON.stringify(r.body).includes(config.sessionSecret));
});

test('quote refuses without a valid wallet account and without a configured desk', async () => {
  assert.equal((await call('POST', '/api/quote', { flight: 'UA1', thresholdMin: 10, account: 'nope' })).status, 400);
  assert.equal((await call('POST', '/api/quote', { flight: 'UA1', thresholdMin: 10, account: A })).status, 503);
});

test('policy and sponsor endpoints reject forged or missing quote tokens', async () => {
  assert.equal((await call('POST', '/api/policy', { token: 'x.y' })).status, 400);
  assert.equal((await call('POST', '/api/sponsor', { token: '' })).status, 400);
});

test('cron endpoint requires its secret', async () => {
  assert.equal((await call('POST', '/api/cron/run')).status, 401);
});

test('verification endpoints validate input before touching the chain', async () => {
  assert.equal((await call('POST', '/api/verify/request', { account: 'bad' })).status, 400);
  assert.equal((await call('POST', '/api/verify/request', { account: A })).status, 503);
});

test('unknown routes 404', async () => { assert.equal((await call('GET', '/api/nope')).status, 404); });
