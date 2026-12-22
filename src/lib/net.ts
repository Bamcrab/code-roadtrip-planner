import { createStore, get, set } from 'idb-keyval';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * These are free, volunteer-run services with a one-request-per-second policy.
 * Every host gets its own lane that spaces out request starts.
 */
const nextSlot = new Map<string, number>();
export async function politeJson<T>(url: string, init: RequestInit = {}, spacing = 1000): Promise<{ status: number; body: T }> {
  const host = new URL(url).host;
  for (let attempt = 0; ; attempt++) {
    const at = Math.max(Date.now(), nextSlot.get(host) ?? 0);
    nextSlot.set(host, at + spacing);
    await sleep(at - Date.now());
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) });
      if ((res.status === 429 || res.status >= 500) && attempt < 1) { await sleep(2500); continue; }
      return { status: res.status, body: (await res.json()) as T };
    } catch (e) {
      if (attempt >= 1) throw e;
      await sleep(1500);
    }
  }
}

/** Results are kept on the device, so reopening a trip costs the services nothing. */
const db = typeof indexedDB === 'undefined' ? null : createStore('daymark-cache', 'results');
const mem = new Map<string, Promise<unknown>>();
export function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = mem.get(key);
  if (hit) return hit as Promise<T>;
  const p = (async () => {
    const stored = db ? await get<T>(key, db).catch(() => undefined) : undefined;
    if (stored !== undefined) return stored;
    const fresh = await load();
    if (db) void set(key, fresh, db).catch(() => {});
    return fresh;
  })();
  mem.set(key, p);
  p.catch(() => mem.delete(key));
  return p;
}
export async function peek<T>(key: string): Promise<T | undefined> {
  return db ? get<T>(key, db).catch(() => undefined) : undefined;
}
