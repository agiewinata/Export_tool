// Each test repeats one attack from SECURITY.md against the app and checks that it is stopped.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb } from '../src/db.js';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { setFetch } from '../src/lib/http.js';
import { hostAllowed, Limiter, samePassword, CSP } from '../src/lib/security.js';

const PW = 'correct horse battery staple';
const basic = (p: string) => 'Basic ' + Buffer.from('x:' + p).toString('base64');
let app: Awaited<ReturnType<typeof buildApp>>;

async function start(password = '', allowedHosts: string[] = []) {
  config.appPassword = password;
  config.allowedHosts = allowedHosts;
  app = await buildApp({ db: openDb(':memory:'), serveWeb: false });
}
beforeEach(() => {
  // No outside network in these tests
  setFetch((async () => new Response('offline', { status: 503 })) as typeof fetch);
});
afterEach(async () => {
  config.appPassword = '';
  config.allowedHosts = [];
  await app?.close();
});

describe('password', () => {
  it('compares passwords without giving away their length', () => {
    expect(samePassword(PW, PW)).toBe(true);
    expect(samePassword('correct horse battery stapl', PW)).toBe(false);
    expect(samePassword('', PW)).toBe(false);
  });

  it('refuses everything without the password, writes included', async () => {
    await start(PW);
    expect((await app.inject('/api/deals')).statusCode).toBe(401);
    const w = await app.inject({ method: 'POST', url: '/api/deals', payload: { buyer: 'intruder', product: 'coffee' } });
    expect(w.statusCode).toBe(401);
    const list = (await app.inject({ url: '/api/deals', headers: { authorization: basic(PW) } })).json();
    expect(list.deals).toEqual([]);
  });

  it('locks out an address after 10 wrong guesses, even if the next guess is right', async () => {
    await start(PW);
    for (let i = 0; i < 10; i++) expect((await app.inject({ url: '/api/meta', headers: { authorization: basic('guess' + i) } })).statusCode).toBe(401);
    const locked = await app.inject({ url: '/api/meta', headers: { authorization: basic(PW) } });
    expect(locked.statusCode).toBe(429);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(60);
  });

  it('does not count the browser asking without a password as a guess', async () => {
    await start(PW);
    for (let i = 0; i < 20; i++) await app.inject('/api/meta');
    expect((await app.inject({ url: '/api/meta', headers: { authorization: basic(PW) } })).statusCode).toBe(200);
  });
});

describe('forged host names (DNS rebinding)', () => {
  it('only answers to localhost and IP addresses when there is no password', async () => {
    await start();
    expect((await app.inject({ url: '/api/meta', headers: { host: 'localhost:8080' } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/meta', headers: { host: '192.168.1.20:8080' } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/meta', headers: { host: '[::1]:8080' } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/meta', headers: { host: 'evil.example' } })).statusCode).toBe(421);
    expect((await app.inject({ url: '/api/meta', headers: { host: 'localhost.evil.example' } })).statusCode).toBe(421);
  });

  it('answers to names in ALLOWED_HOSTS', () => {
    expect(hostAllowed('muara.example.com', ['muara.example.com'], false)).toBe(true);
    expect(hostAllowed('a.muara.example.com', ['*.muara.example.com'], false)).toBe(true);
    expect(hostAllowed('evil.example', ['muara.example.com'], true)).toBe(false);
    expect(hostAllowed('anything.example', [], true)).toBe(true);
    expect(hostAllowed(undefined, [], true)).toBe(false);
  });
});

describe('requests from other websites (CSRF)', () => {
  it('refuses changes sent from another site', async () => {
    await start();
    const body = { buyer: 'csrf', product: 'coffee' };
    expect((await app.inject({ method: 'POST', url: '/api/deals', payload: body, headers: { origin: 'https://evil.example' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/deals', payload: body, headers: { 'sec-fetch-site': 'cross-site' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: '/api/deals/1', headers: { origin: 'null' } })).statusCode).toBe(403);
    // From Muara itself it works
    expect((await app.inject({ method: 'POST', url: '/api/deals', payload: body, headers: { origin: 'http://localhost:80', 'sec-fetch-site': 'same-origin' } })).statusCode).toBe(201);
  });
});

describe('browser protection headers', () => {
  it('sends them on every answer', async () => {
    await start();
    const r = await app.inject('/api/meta');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(CSP).toContain("script-src 'self'");
    expect(CSP).toContain("frame-ancestors 'none'");
    expect(CSP).not.toContain('unsafe-eval');
  });
});

describe('values that are not on the lists', () => {
  it('refuses made-up ports, products and countries', async () => {
    await start();
    const base = { reference: 'X', product: 'coffee', weight_kg: 1, buyer: 'B', buyer_country: 'SGP', from_port: 'IDTPP', to_port: 'SGSIN' };
    expect((await app.inject({ method: 'POST', url: '/api/shipments', payload: base })).statusCode).toBe(201);
    for (const bad of [{ to_port: '"><b>' }, { from_port: 'XXXXX' }, { product: '<svg/onload=1>' }, { buyer_country: 'ZZZ' }, { tracking_type: 'container', tracking_number: '<script>' }, { incoterm: 'X<b>' }]) {
      expect((await app.inject({ method: 'POST', url: '/api/shipments', payload: { ...base, ...bad } })).statusCode).toBe(400);
    }
    expect((await app.inject({ method: 'POST', url: '/api/suppliers', payload: { name: 'S', product: 'gold' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/checklist', payload: { key: '<img src=x>', done: true } })).statusCode).toBe(400);
  });
});

describe('limits on costly actions', () => {
  it('lets the test message be sent 3 times in 10 minutes, then waits', async () => {
    await start();
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await app.inject({ method: 'POST', url: '/api/alerts/test', payload: { channel: 'telegram' } })).statusCode);
    expect(codes.slice(0, 3).every((c) => c !== 429)).toBe(true);
    expect(codes.slice(3)).toEqual([429, 429]);
  });

  it('counts events in a moving window', () => {
    const l = new Limiter(2, 1000);
    expect(l.hit('a', 0)).toBe(0);
    expect(l.hit('a', 10)).toBe(0);
    expect(l.hit('a', 20)).toBeGreaterThan(0);
    expect(l.hit('a', 2000)).toBe(0);
    expect(l.hit('b', 20)).toBe(0);
  });
});

describe('error messages', () => {
  it('does not show the inside of the server', async () => {
    await start();
    app.get('/api/boom', async () => {
      throw new Error('SQLITE_ERROR: no such column: secret_internal_name');
    });
    const r = await app.inject('/api/boom');
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toMatch(/SQLITE|secret_internal_name/);
  });
});

describe('saving a change', () => {
  it('keeps the fields that were not sent', async () => {
    await start();
    const p = (await app.inject({ method: 'POST', url: '/api/payments', payload: { buyer: 'Kopi Co', amount_usd: 100, due_date: '2027-01-15', label: 'Deposit' } })).json();
    const paid = (await app.inject({ method: 'PATCH', url: `/api/payments/${p.id}`, payload: { paid_on: '2026-12-24' } })).json();
    expect(paid).toMatchObject({ buyer: 'Kopi Co', due_date: '2027-01-15', label: 'Deposit', paid_on: '2026-12-24' });
    const d = (await app.inject({ method: 'POST', url: '/api/deals', payload: { buyer: 'B', product: 'coffee', tonnes: 19, next_step: 'keep me' } })).json();
    const moved = (await app.inject({ method: 'PATCH', url: `/api/deals/${d.id}`, payload: { stage: 2 } })).json();
    expect(moved).toMatchObject({ next_step: 'keep me', tonnes: 19, stage: 2 });
    const s = (await app.inject({ method: 'POST', url: '/api/shipments', payload: { reference: 'R1', product: 'coffee', weight_kg: 5, buyer: 'B', buyer_country: 'SGP', from_port: 'IDTPP', to_port: 'SGSIN', incoterm: 'CIF', notes: 'n' } })).json();
    const st = (await app.inject({ method: 'PATCH', url: `/api/shipments/${s.id}`, payload: { step: 2 } })).json();
    expect(st).toMatchObject({ incoterm: 'CIF', notes: 'n', step: 2 });
  });
});
