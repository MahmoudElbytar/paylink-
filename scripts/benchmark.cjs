'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const autocannon = require('autocannon');

const target = process.env.PAYLINK_BENCH_URL;
if (!target) throw new Error('Set PAYLINK_BENCH_URL to a disposable local PayLink stack.');
const url = new URL(target);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
  throw new Error('The benchmark only supports a loopback URL.');
}

const root = url.origin;
const rate = Number(process.env.PAYLINK_BENCH_RATE ?? 110);
const duration = Number(process.env.PAYLINK_BENCH_SECONDS ?? 60);
const requiredRate = 100;
const connections = 100;
const phonePrefix = crypto.randomUUID().replaceAll('-', '').slice(0, 8);
if (!Number.isInteger(rate) || rate < 1 || !Number.isInteger(duration) || duration < 1) {
  throw new Error('Benchmark rate and duration must be positive whole numbers.');
}

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(root + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  let value;
  try { value = raw ? JSON.parse(raw) : null; } catch { value = raw; }
  if (!response.ok) throw new Error(`${method} ${path} returned ${response.status}: ${raw}`);
  return value;
}

async function createCustomers(adminToken) {
  const billers = await api('/billers');
  const serviceId = billers.find(b => b.code === 'ELECTROCO')?.service_id;
  if (!serviceId) throw new Error('ElectroCo service is missing from the catalog.');

  const accounts = [];
  for (let start = 0; start < connections; start += 10) {
    const batch = await Promise.all(Array.from({ length: Math.min(10, connections - start) }, async (_, offset) => {
      const index = start + offset;
      const credentials = {
        phone: `bench-${phonePrefix}-${index}`,
        password: 'benchmark-synthetic-password',
      };
      await api('/accounts', { method: 'POST', body: credentials });
      const session = await api('/auth/login', { method: 'POST', body: credentials });
      await api('/wallet/topups', {
        method: 'POST',
        token: session.token,
        body: { amount: '1000.00', method: 'card' },
      });
      return { token: session.token, serviceId, index };
    }));
    accounts.push(...batch);
  }
  return accounts;
}

function percentile(samples, ratio) {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(ratio * sorted.length) - 1];
}

async function runBenchmark(accounts) {
  let nextAccount = 0;
  const latencies = [];
  const states = Object.create(null);
  const statusCodes = Object.create(null);
  let responseBodyErrors = 0;

  const result = await new Promise((resolve, reject) => {
    const instance = autocannon({
      url: root + '/payments',
      title: 'PayLink synthetic ElectroCo payments',
      method: 'POST',
      connections,
      duration,
      overallRate: rate,
      sampleInt: 1000,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serviceId: accounts[0].serviceId, input: 'bench-meter', amount: '5.00' }),
      setupClient(client) {
        const account = accounts[nextAccount++ % accounts.length];
        let sequence = 0;
        const setRequest = () => client.setHeadersAndBody({
          Authorization: 'Bearer ' + account.token,
          'Content-Type': 'application/json',
          'Idempotency-Key': `bench-${phonePrefix}-${account.index}-${sequence}`,
        }, JSON.stringify({
          serviceId: account.serviceId,
          input: 'bench-meter',
          amount: '5.00',
        }));
        setRequest();
        client.on('body', body => {
          try {
            const state = JSON.parse(body.toString()).state;
            states[state] = (states[state] ?? 0) + 1;
          } catch {
            responseBodyErrors++;
          }
        });
        client.on('response', (statusCode, _bytes, responseTime) => {
          statusCodes[statusCode] = (statusCodes[statusCode] ?? 0) + 1;
          latencies.push(responseTime);
          sequence++;
          setRequest();
        });
      },
    }, (error, summary) => error ? reject(error) : resolve(summary));
    instance.once('error', reject);
  });

  const responseCount = Object.values(statusCodes).reduce((sum, count) => sum + count, 0);
  const completed = states.COMPLETED ?? 0;
  const summary = {
    measuredAt: new Date().toISOString(),
    nodeVersion: process.version,
    url: root,
    requiredPaymentsPerSecond: requiredRate,
    offeredRequestsPerSecond: rate,
    requestedDurationSeconds: duration,
    measuredDurationSeconds: result.duration,
    connections,
    responses: responseCount,
    averageResponsesPerSecond: result.requests.average,
    minimumResponsesPerSecondInSample: result.requests.min,
    maximumResponsesPerSecondInSample: result.requests.max,
    p95LatencyMs: percentile(latencies, 0.95),
    statusCodes,
    paymentStates: states,
    errors: result.errors,
    timeouts: result.timeouts,
    non2xx: result.non2xx,
    malformedResponses: responseBodyErrors,
  };
  summary.meetsRequirement = result.requests.average >= requiredRate &&
    result.requests.min >= requiredRate;
  await fs.writeFile(
    path.resolve(__dirname, '../docs/phase2/evidence/performance-benchmark.json'),
    JSON.stringify(summary, null, 2) + '\n',
    'utf8',
  );
  console.log(JSON.stringify(summary, null, 2));

  if (!summary.meetsRequirement || completed !== responseCount ||
      result.errors || result.timeouts || result.non2xx || responseBodyErrors ||
      Object.keys(states).some(state => state !== 'COMPLETED')) {
    throw new Error('Benchmark did not meet the target or returned a failed payment.');
  }
}

async function main() {
  const health = await api('/health');
  if (health.db !== 'up') throw new Error('PayLink database is not healthy.');
  const admin = await api('/auth/login', {
    method: 'POST',
    body: { phone: 'demo-admin', password: 'paylink-demo-password' },
  });
  const originalConfig = await api('/admin/config', { token: admin.token });
  const previousVelocityLimit = originalConfig.velocity_max_payments;
  if (!previousVelocityLimit) throw new Error('Could not read the configured velocity limit.');

  let changedConfig = false;
  try {
    await api('/admin/config/velocity_max_payments', {
      method: 'PATCH',
      token: admin.token,
      body: { value: '99999' },
    });
    changedConfig = true;
    const accounts = await createCustomers(admin.token);
    await runBenchmark(accounts);
  } finally {
    if (changedConfig) {
      await api('/admin/config/velocity_max_payments', {
        method: 'PATCH',
        token: admin.token,
        body: { value: previousVelocityLimit },
      });
    }
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
