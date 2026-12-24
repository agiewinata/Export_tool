// Protections that apply to every request. Each one answers a real attack, written up in SECURITY.md:
// - forged Host names (DNS rebinding), so a web page can't talk to a Muara on your own computer
// - requests sent from other websites (cross-site request forgery)
// - browser protection headers, so injected script can't run and the app can't be framed
// - limits on password guessing and on the actions that call outside services

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { config } from '../config.js';

/** Counts events per key in a sliding time window */
export class Limiter {
  private hits = new Map<string, number[]>();
  constructor(private max: number, private windowMs: number) {}
  /** Adds one event. Returns how many seconds to wait if over the limit, or 0. */
  hit(key: string, now = Date.now()): number {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 10_000) this.prune(now);
    return list.length > this.max ? Math.ceil((list[0]! + this.windowMs - now) / 1000) : 0;
  }
  /** True when the key is already over the limit, without adding an event */
  blocked(key: string, now = Date.now()): number {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    return list.length >= this.max ? Math.ceil((list[0]! + this.windowMs - now) / 1000) : 0;
  }
  clear(key: string): void {
    this.hits.delete(key);
  }
  private prune(now: number) {
    for (const [k, v] of this.hits) if (!v.some((t) => now - t < this.windowMs)) this.hits.delete(k);
  }
}

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Compares passwords in constant time, without giving away their length */
export function samePassword(given: string, want: string): boolean {
  return timingSafeEqual(digest(given), digest(want));
}

function hostName(host: string | undefined): string {
  if (!host) return '';
  const h = host.trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(1, h.indexOf(']'));
  return h.replace(/:\d+$/, '');
}

/** Host names the app answers to. IP addresses can't be used for DNS rebinding, so they are always fine. */
export function hostAllowed(host: string | undefined, allowed: string[], passwordSet: boolean): boolean {
  const h = hostName(host);
  if (!h) return false;
  if (isIP(h) || h === 'localhost' || h.endsWith('.localhost')) return true;
  if (allowed.some((a) => a === h || (a.startsWith('*.') && h.endsWith(a.slice(1))))) return true;
  // With a password, a page on another site can't get in anyway, so any name is fine unless a list was given
  return passwordSet && !allowed.length;
}

/** The Content Security Policy: only Muara's own files run, and the map tiles are the only outside source */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tiles.openfreemap.org",
  "font-src 'self' data:",
  "connect-src 'self' https://tiles.openfreemap.org",
  "worker-src 'self' blob:",
  "child-src blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Actions that call paid or rate-limited outside services, or send messages, and how often each may run */
const COSTLY: Array<{ test: (req: FastifyRequest) => boolean; max: number; windowMs: number; what: string }> = [
  { test: (r) => r.method === 'POST' && r.url.startsWith('/api/sources/check'), max: 4, windowMs: 10 * 60_000, what: 'check all sources' },
  { test: (r) => r.method === 'POST' && r.url.startsWith('/api/alerts/test'), max: 3, windowMs: 10 * 60_000, what: 'send a test message' },
  { test: (r) => r.method === 'POST' && r.url.startsWith('/api/alerts/run'), max: 10, windowMs: 10 * 60_000, what: 'check for alerts' },
  { test: (r) => r.method === 'POST' && r.url.startsWith('/api/trust'), max: 30, windowMs: 10 * 60_000, what: 'check a buyer' },
  { test: (r) => r.method === 'POST' && /^\/api\/shipments\/\d+\/refresh/.test(r.url), max: 20, windowMs: 10 * 60_000, what: 'refresh tracking' },
  { test: (r) => r.method === 'GET' && r.url.startsWith('/api/buyers'), max: 120, windowMs: 10 * 60_000, what: 'search for buyers' },
  { test: (r) => r.method === 'GET' && r.url.startsWith('/api/hs'), max: 200, windowMs: 10 * 60_000, what: 'search for HS codes' },
  { test: (r) => r.method === 'POST' && r.url.startsWith('/api/products'), max: 30, windowMs: 10 * 60_000, what: 'add products' },
  { test: (r) => UNSAFE.has(r.method) && r.url.startsWith('/api/'), max: 600, windowMs: 10 * 60_000, what: 'save changes' },
];

export interface SecurityOptions {
  password: string;
  allowedHosts: string[];
}

export function registerSecurity(app: FastifyInstance, opts: SecurityOptions = { password: config.appPassword, allowedHosts: config.allowedHosts }) {
  const passwordSet = Boolean(opts.password);
  const failed = new Limiter(10, 15 * 60_000);
  const costly = COSTLY.map((c) => ({ ...c, limiter: new Limiter(c.max, c.windowMs) }));

  // Headers on every answer, including errors
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    reply.header('Cross-Origin-Resource-Policy', 'same-origin');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    // Once the app is reached over HTTPS, the browser is told to never use plain HTTP for it again
    if (req.protocol === 'https') reply.header('Strict-Transport-Security', 'max-age=31536000');
    if (!req.url.startsWith('/api/')) reply.header('Content-Security-Policy', CSP);
    else reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.addHook('onRequest', async (req, reply) => {
    // 1. Forged Host names
    if (!hostAllowed(req.headers.host, opts.allowedHosts, passwordSet)) {
      return deny(reply, 421, 'This address is not one Muara answers to. Add it to ALLOWED_HOSTS in .env if it is yours.');
    }
    // 2. Requests sent from another website
    if (UNSAFE.has(req.method)) {
      const site = req.headers['sec-fetch-site'];
      const origin = req.headers.origin;
      const fromElsewhere = site === 'cross-site' || (typeof origin === 'string' && origin !== 'null' && hostName(safeHost(origin)) !== hostName(req.headers.host));
      if (fromElsewhere || origin === 'null') return deny(reply, 403, 'Changes can only be made from Muara itself.');
    }
    // 3. Password, with a limit on wrong guesses from one address
    if (passwordSet) {
      const wait = failed.blocked(req.ip);
      if (wait) return deny(reply.header('Retry-After', String(wait)), 429, `Too many wrong passwords. Try again in ${Math.ceil(wait / 60)} minutes.`);
      const m = (req.headers.authorization ?? '').match(/^Basic ([A-Za-z0-9+/=]+)$/);
      const pass = m ? Buffer.from(m[1]!, 'base64').toString().split(':').slice(1).join(':') : '';
      if (!samePassword(pass, opts.password)) {
        // A browser first asks without a password; only count real guesses
        if (m) failed.hit(req.ip);
        reply.header('WWW-Authenticate', 'Basic realm="Muara", charset="UTF-8"');
        return deny(reply, 401, 'Password needed');
      }
      failed.clear(req.ip);
    }
    // 4. Limits on actions that cost money or call rate-limited services
    for (const c of costly) {
      if (!c.test(req)) continue;
      const wait = c.limiter.hit(req.ip);
      if (wait) return deny(reply.header('Retry-After', String(wait)), 429, `You can ${c.what} again in ${Math.max(1, Math.ceil(wait / 60))} minutes.`);
      break;
    }
  });
}

function safeHost(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return '';
  }
}

function deny(reply: FastifyReply, code: number, error: string) {
  reply.code(code).send({ error });
  return reply;
}
