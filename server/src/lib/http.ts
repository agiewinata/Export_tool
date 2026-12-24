import { config } from '../config.js';

export class SourceError extends Error {
  constructor(
    public source: string,
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = 'SourceError';
  }
}

export interface FetchOpts {
  source: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  retries?: number;
  /** First wait before a retry, doubled each time. A Retry-After header from the server wins. */
  retryWaitMs?: number;
}

export type FetchFn = typeof fetch;
let fetchImpl: FetchFn = (...args) => fetch(...args);

/** Tests swap the network for recorded responses */
export function setFetch(fn: FetchFn): void {
  fetchImpl = fn;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchText(url: string, opts: FetchOpts): Promise<{ status: number; text: string }> {
  const retries = opts.retries ?? 1;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20_000);
    try {
      const res = await fetchImpl(url, {
        method: opts.method ?? 'GET',
        headers: { 'User-Agent': config.userAgent, Accept: 'application/json, text/xml;q=0.9, */*;q=0.8', ...opts.headers },
        body: opts.body,
        signal: ctrl.signal,
      });
      const text = await res.text();
      // Retry on rate limits and server errors only
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const after = Number(res.headers.get('retry-after'));
        const wait = Number.isFinite(after) && after > 0 ? Math.min(after, 60) * 1000 : (opts.retryWaitMs ?? 1500) * 2 ** attempt;
        await sleep(wait);
        continue;
      }
      return { status: res.status, text };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(1000 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  const msg = lastErr instanceof Error ? (lastErr.name === 'AbortError' ? 'timed out' : lastErr.message) : 'network error';
  throw new SourceError(opts.source, `Could not reach ${opts.source}: ${msg}`);
}

export async function fetchJson<T>(url: string, opts: FetchOpts): Promise<{ status: number; json: T | null; text: string }> {
  const { status, text } = await fetchText(url, opts);
  let json: T | null = null;
  try {
    json = text ? (JSON.parse(text) as T) : null;
  } catch {
    json = null;
  }
  return { status, json, text };
}

/** Runs tasks one at a time with a gap, for sources with strict rate limits */
export class Queue {
  private chain: Promise<unknown> = Promise.resolve();
  constructor(public gapMs: number) {}
  run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task, task);
    this.chain = next.then(
      () => sleep(this.gapMs),
      () => sleep(this.gapMs),
    );
    return next;
  }
}

/**
 * Starts tasks with a gap between starts, with up to `max` running at once. For sources that limit
 * how often you may ask but take a long time to answer each question.
 */
export class ParallelQueue {
  private active = 0;
  private waiting: Array<() => void> = [];
  private nextStart = 0;
  constructor(public gapMs: number, public max: number) {}
  async run<T>(task: () => Promise<T>): Promise<T> {
    while (this.active >= this.max) await new Promise<void>((r) => this.waiting.push(r));
    this.active++;
    const wait = Math.max(0, this.nextStart - Date.now());
    this.nextStart = Math.max(Date.now(), this.nextStart) + this.gapMs;
    if (wait) await sleep(wait);
    try {
      return await task();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}
