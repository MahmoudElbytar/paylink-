import { spawn, ChildProcess } from 'node:child_process';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { once } from 'node:events';
import { AquaCoAdapter } from './aquaco';
import { ElectroCoAdapter } from './electroco';
import { TopUpNetAdapter } from './topupnet';
import { BillerFactory } from './index';
import { decimalAmount, parseDecimalAmount } from './adapter';

const processes: ChildProcess[] = [];
let receiver: Server;
const callbacks: { token: string | undefined; data: unknown }[] = [];

function launch(biller: string, vars: NodeJS.ProcessEnv = {}): Promise<string> {
  return new Promise((resolveUrl, reject) => {
    const python = process.platform === 'win32' ? 'python' : 'python3';
    const child = spawn(python, ['-u', resolve('mock-billers/server.py')], {
      env: { ...process.env, MOCK_BILLER: biller, MOCK_PORT: '0', ...vars },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    processes.push(child);
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Mock ${biller} did not start: ${stderr}`)), 3500);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('exit', code => { clearTimeout(timer); reject(new Error(`Mock ${biller} exited ${code}: ${stderr}`)); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
      const port = /listening on (\d+)/.exec(stdout)?.[1];
      if (port) {
        clearTimeout(timer);
        resolveUrl(`http://localhost:${port}`);
      }
    });
  });
}

function flags<T>(name: string, value: string, action: () => Promise<T>): Promise<T> {
  const old = process.env[name];
  process.env[name] = value;
  return action().finally(() => {
    if (old === undefined) delete process.env[name];
    else process.env[name] = old;
  });
}

describe('PayLink real HTTP mock contract', () => {
  let electro: string;
  let aqua: string;
  let topup: string;
  beforeAll(async () => {
    receiver = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => { body += chunk.toString(); });
      req.on('end', () => {
        const header = req.headers['x-callback-token'];
        callbacks.push({ token: Array.isArray(header) ? header[0] : header,
          data: JSON.parse(body) as unknown });
        res.writeHead(204).end();
      });
    });
    receiver.listen(0, '127.0.0.1');
    await once(receiver, 'listening');
    [electro, aqua, topup] = await Promise.all([
      launch('electro', { ELECTRO_MOCK_SECRET: 'test-secret', ELECTRO_SLOW_SECONDS: '0.30' }),
      launch('aqua', { AQUA_LATENCY_SECONDS: '0' }),
      launch('topup', {
        TOPUP_CALLBACK_URL: `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`,
        TOPUP_CALLBACK_TOKEN: 'test-callback', TOPUP_CALLBACK_DELAY: '0.04',
      }),
    ]);
  });

  afterAll(async () => {
    await Promise.all(processes.map(async child => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
      const completion = once(child, 'exit');
      child.kill();
      await completion;
    }));
    await new Promise<void>((done, reject) => {
      receiver.close(error => { if (error) reject(error); else done(); });
    });
  });

  it('signs the complete v2 path and uses integer piasters', async () => {
    const adapter = new ElectroCoAdapter(electro, 'test-secret');
    expect(await adapter.inquiry('meter & 1')).toBe(35000n);
    await expect(new ElectroCoAdapter(electro, 'wrong-secret').inquiry('meter')).rejects.toThrow('HTTP 401');
    expect(await adapter.pay('elec/1', 'meter', 35000n, 500)).toBe('paid');
    expect(await adapter.query('elec/1', 500)).toBe('paid');
    expect(await adapter.query('missing', 500)).toBe('unknown');
    await expect(adapter.pay('elec-unsafe', 'meter', 2n ** 60n, 500)).rejects.toThrow(RangeError);
  });

  it('observes Unknown after timeout and re-queries the existing reference', async () => {
    const adapter = new ElectroCoAdapter(electro, 'test-secret');
    expect(await flags('ELECTRO_MOCK_MODE', 'slow',
      () => adapter.pay('elec-slow', 'meter', 35000n, 50))).toBe('unknown');
    expect(await adapter.query('elec-slow', 500)).toBe('paid');
  });

  it('converts SOAP amounts, escapes XML, and checks refusal on re-query', async () => {
    const adapter = new AquaCoAdapter(aqua);
    expect(await adapter.inquiry('consumer<&>')).toBe(12500n);
    await expect(adapter.inquiry('')).rejects.toThrow();
    expect(await adapter.pay(`aqua-"&<`, 'consumer<&>', 12500n, 500)).toBe('paid');
    expect(await adapter.pay('aqua-bad', 'consumer', 12501n, 500)).toBe('failed');
    expect(await adapter.query('aqua-bad', 500)).toBe('failed');
    expect(await adapter.query('missing', 500)).toBe('unknown');
  });

  it('does not treat TopUpNet acceptance as completion, then receives two callbacks', async () => {
    const adapter = new TopUpNetAdapter(topup);
    expect(await adapter.inquiry('01012345678')).toBeNull();
    expect(await flags('TOPUP_MOCK_MODE', 'duplicate',
      () => adapter.pay('topup/duplicate', '01012345678', 999n, 500))).toBe('unknown');
    for (let i = 0; callbacks.length < 2 && i < 40; i++) {
      await new Promise(resolveTimer => setTimeout(resolveTimer, 25));
    }
    expect(callbacks).toEqual(Array.from({ length: 2 }, () => ({
      token: 'test-callback', data: { reference: 'topup/duplicate', status: 'success' },
    })));
    expect(await adapter.query('topup/duplicate', 500)).toBe('paid');
  });

  it('maps a connection failure conservatively', async () => {
    const adapter = new TopUpNetAdapter('http://localhost:1');
    expect(await adapter.pay('outage', '01012345678', 1000n, 100)).toBe('unknown');
    await expect(adapter.inquiry('01012345678')).rejects.toThrow();
  });
});

describe('adapter factory and exact decimal amounts', () => {
  it('resolves codes and permits another integration without payment changes', () => {
    const factory = new BillerFactory();
    expect(factory.get(' electroco ')).toBeInstanceOf(ElectroCoAdapter);
    expect(factory.get('AQUACO')).toBeInstanceOf(AquaCoAdapter);
    expect(factory.get('TopUpNet')).toBeInstanceOf(TopUpNetAdapter);
    const futureBiller = {
      inquiry: async () => 42n, pay: async () => 'paid' as const, query: async () => 'paid' as const,
    };
    factory.register('demo', futureBiller);
    expect(factory.get('DEMO')).toBe(futureBiller);
    expect(() => factory.get('unconfigured')).toThrow('No adapter');
  });

  it('keeps amounts exact', () => {
    expect(parseDecimalAmount('123456789123456789.01')).toBe(12345678912345678901n);
    expect(parseDecimalAmount('125')).toBe(12500n);
    expect(decimalAmount(1n)).toBe('0.01');
    expect(() => parseDecimalAmount('1.001')).toThrow(TypeError);
    expect(() => decimalAmount(0n)).toThrow(RangeError);
  });
});
