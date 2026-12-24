'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const base = process.env.PAYLINK_URL || 'http://localhost:3000';

async function api(path, { method = 'GET', token, key, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (key) headers['Idempotency-Key'] = key;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(method + ' ' + path + ' -> ' + response.status + ': ' + JSON.stringify(result));
  return result;
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const health = await api('/health');
  assert.equal(health.db, 'up');
  const account = { phone: 'demo-user-' + crypto.randomUUID().slice(0, 12), password: 'local-mock-demo-123' };
  await api('/accounts', { method: 'POST', body: account });
  const { token } = await api('/auth/login', { method: 'POST', body: account });
  await api('/wallet/topups', { method: 'POST', token, body: { amount: '700.00', method: 'card' } });
  const billers = await api('/billers');
  const service = code => billers.find(x => x.code === code).service_id;
  const send = (serviceId, input, amount, key = crypto.randomUUID()) =>
    api('/payments', { method: 'POST', token, key, body: { serviceId, input, amount } });
  const quote = await api('/bills/inquiry', {
    method: 'POST', token, body: { serviceId: service('ELECTROCO'), input: '123456' },
  });
  const key = crypto.randomUUID();
  const electro = await send(service('ELECTROCO'), '123456', quote.amount, key);
  const repeated = await send(service('ELECTROCO'), '123456', quote.amount, key);
  assert.equal(repeated.reference, electro.reference);
  assert.equal(electro.state, 'COMPLETED');
  console.log('ElectroCo:', quote, electro);
  const aqua = await send(service('AQUACO'), '90001', '125.01');
  assert.equal(aqua.state, 'REFUNDED');
  console.log('AquaCo:', await api('/payments/' + aqua.reference, { token }));
  const topup = await send(service('TOPUPNET'), '01000000000', '25.00');
  let current = topup;
  for (let i = 0; i < 20 && current.state === 'UNKNOWN'; i++) {
    await wait(500);
    current = await api('/payments/' + topup.reference, { token });
  }
  assert.equal(current.state, 'COMPLETED');
  console.log('TopUpNet:', current.state, current.reference);
  console.log('Wallet:', await api('/wallet', { token }));
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });
