import { type ApiData, S, arr, todayIso } from './base';
import { LS } from './helpers';
import { tidyErrors } from '../features/billform';
import { progPages, progReq } from './progress';

/* ================= API ================= */
export class AuthError extends Error {}
// What api() throws for a failed response: the message to show, and the HTTP status.
export type ApiError = Error & { status?: number, network?: boolean };
// Responses are kept in memory until something changes (your edits), you pull to refresh, or the app comes back
// after a while. Nothing is saved on the device (see dropSavedCopies).
export type CacheEntry = { t: number, v: ApiData };
export const CACHE = new Map<string, CacheEntry>(), INFLIGHT = new Map<string, Promise<ApiData>>();
export const PAGES = new Map();     // page key → { frag, scroll, feed, html, chart }
// Cached responses older than S.freshAfter are fetched again. After a change (S.dirtyAt), saved responses are only
// "out of date", not thrown away: the page you're on reloads fresh, other pages show their saved data at once and
// then quietly update (see revalidate()).
export function clearCache() { S.dirtyAt = Date.now(); S.listsAt = 0; PAGES.forEach(p => { p.stale = true; }); }

/* ---------- No copies on the device ----------
   Money is a layer on top of Firefly III and keeps none of its data: responses live only in this tab's memory.
   Earlier versions saved a copy (IndexedDB 'money-cache', and /api/ answers in the service worker's cache) so the
   app could open with old data; whatever is left of those is deleted when the app starts and at sign-out. */
export function dropSavedCopies() {
  try { indexedDB.deleteDatabase('money-cache'); } catch (e) { /* no IndexedDB */ }
  try { if (window.caches) return caches.open('money-v1').then(c => c.keys().then(ks => Promise.all(ks.filter(k => new URL(k.url).pathname.startsWith('/api/')).map(k => c.delete(k))))).then(() => {}, () => {}); } catch (e) { /* no Cache Storage */ }
  return Promise.resolve();
}
export type ApiOpts = {
  params?: Record<string, string | number | boolean | null | undefined>,
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown, raw?: BodyInit, contentType?: string,
  as?: 'blob' | 'text', fresh?: boolean, keepCache?: boolean,
  keepalive?: boolean,      // let the request finish even if the page is closing (a delete committed on the way out)
};
// Numbers for months that have ended (a balance on Sep 30, September's spending) only change when someone edits
// old transactions. So when the app opens or refreshes, those saved answers are kept for an hour instead of being
// fetched again: a change made here still marks them out of date (S.dirtyAt), pull to refresh fetches them again
// (S.settledAfter), and Settings → Recalculate everything throws them away.
const SETTLED_FOR = 36e5;
function settled(u: URL) {
  const q = u.searchParams, end = q.get('end') || q.get('date');
  return !!end && /^\d{4}-\d{2}-\d{2}$/.test(end) && end < todayIso().slice(0, 8) + '01' && !q.has('query');
}
// Settings → "Leave out closed accounts": transactions to or from an inactive account stay out of lists and totals.
// lists() fills the two sets; a closed account's own page still shows everything it has.
export const HIDE = { active: [] as string[], inactive: new Set<string>() };
export const hideClosed = () => !!LS.get('hideInactive', false) && HIDE.inactive.size > 0;
// Insight totals take the accounts to count, so ask for the open ones only; lists drop the groups that touch a closed one.
export function hideParams(path: string, u: URL) {
  if (!hideClosed() || !path.startsWith('/insight/') || u.searchParams.has('accounts[]')) return;
  HIDE.active.forEach(id => u.searchParams.append('accounts[]', id));
}
export function hideGroups(path: string, res: ApiData): ApiData {
  if (!hideClosed() || !/^\/(transactions|search\/transactions|(budgets|categories|tags|bills)\/[^/]+\/transactions)$/.test(path) || !res || !Array.isArray(res.data)) return res;
  const closed = (t: ApiData) => HIDE.inactive.has(String(t.source_id)) || HIDE.inactive.has(String(t.destination_id));
  return { ...res, data: res.data.filter((g: ApiData) => !((g.attributes && g.attributes.transactions) || []).some(closed)) };
}
export async function api(path: string, opt: ApiOpts = {}): Promise<ApiData> {
  const u = new URL('/api/v1' + path, location.origin);
  for (const [k, v] of Object.entries(opt.params || {})) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
  const method = opt.method || 'GET';
  if (method === 'GET') hideParams(path, u);
  if (method === 'GET' && !opt.as && !opt.fresh) {
    const key = u.toString(), hit = CACHE.get(key);
    if (hit && (hit.t >= S.freshAfter || (hit.t >= (S.settledAfter || 0) && Date.now() - hit.t < SETTLED_FOR && settled(u)))) {
      if (hit.t >= S.dirtyAt) return hit.v;
      if (S.swr && !S.swrOff) { S.staleTok = S.tok; return hit.v; }      // out of date: show it now, update after
    }
    if (INFLIGHT.has(key)) return INFLIGHT.get(key);
    const pr = apiRaw(u, opt).then(v => hideGroups(path, v)).then(v => { const e = { t: Date.now(), v }; CACHE.set(key, e); return v; }).finally(() => INFLIGHT.delete(key));
    INFLIGHT.set(key, pr);
    return pr;
  }
  const out = await apiRaw(u, opt);
  if (method !== 'GET' && !opt.keepCache) clearCache();
  return out;
}
// Firefly (often a small PHP server on a NAS) drops requests when too many arrive at once: the proxy then
// answers 502/503/504, or Firefly says 429. So at most NET_MAX requests are sent at a time, and reads that
// fail like that (or lose the connection) are retried a few times before the error is shown. A 429 (too many
// requests, from Firefly or this server's rate limit) means nothing was done, so writes are retried after one too.
export const READ_MS = 25000;
const NET_MAX = 6, NET_RETRY = [400, 1200, 3000], NET_BUSY = new Set([429, 502, 503, 504]);
let netActive = 0;
const netQueue: (() => void)[] = [];
// How many requests are being sent or waiting, so loading ahead can wait until the network is quiet
export const netBusy = () => netActive + netQueue.length;
async function netSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (netActive >= NET_MAX) await new Promise<void>(res => netQueue.push(res));
  netActive++;
  try { return await fn(); } finally { netActive--; const next = netQueue.shift(); if (next) next(); }
}
/* ---------- Is Firefly III reachable? (the status pill, features/ffstatus.ts) ---------- */
// Every answer says something: a 502/503/504 from the proxy means Firefly didn't answer, a 401 without the
// sign-in header means Firefly turned the token down, anything else means it's there. Losing the connection to
// this server altogether ('money') says nothing about Firefly itself, but its data can't be reached either way.
export type FfState = 'checking' | 'ok' | 'down' | 'auth' | 'offline';
export const FF = { state: 'checking' as FfState, why: '', at: 0, okAt: 0, ms: 0 };      // okAt: Firefly last answered; ms: how fast (the ping)
export function ffSeen(state: FfState, why = '') {
  FF.at = Date.now();
  if (state === 'ok' || state === 'auth') FF.okAt = FF.at;
  if (FF.state === state && FF.why === why) return;
  FF.state = state; FF.why = why;
  dispatchEvent(new Event('money-ff'));
}
// What a response says about Firefly. An answer from Firefly (or its 401) is taken as it is. A failure is only a
// suspicion: a busy Firefly drops the odd request, and blanking the page for one would be worse than the failed
// card, so it asks the connection ping (features/ffstatus.ts) to check now, and only the ping says Firefly is down.
// The old service worker answered reads with a saved copy (sent with its old Date): that says nothing at all.
export const ffSuspect = () => dispatchEvent(new Event('money-ff-suspect'));
export function ffSeenResponse(r: Response, ping = false) {
  const date = r.headers.get('Date'), age = date ? Date.now() - Date.parse(date) : NaN;
  const failed = (r.status === 503 && !date) || (r.status >= 502 && r.status <= 504);
  // A reverse proxy or captive portal in front of Firefly can answer 200 with its own HTML (a sign-in page) for
  // any path: that isn't Firefly answering, so don't take it as "connected" just because the status is ok.
  const masked = r.ok && (r.headers.get('Content-Type') || '').includes('text/html');
  if (failed && !ping) ffSuspect();
  else if (failed) ffSeen('down', r.status === 503 && !date ? 'money' : '');
  else if (r.status === 401) ffSeen('auth');
  else if (masked) { if (ping) ffSeen('down'); else ffSuspect(); }
  else if (!(age > 12e4)) ffSeen('ok');      // a reply over two minutes old came from a saved copy
}
export const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));
// The browser couldn't reach this server at all (connection dropped, laptop waking up, app restarting):
// fetch only says "Failed to fetch", so say what that means and mark it so the page can retry by itself.
function unreachable(e: unknown): unknown {
  if (!(e instanceof TypeError)) return e;
  if (navigator.onLine) ffSuspect(); else ffSeen('offline');
  const err: ApiError = new Error('Couldn’t reach Money. The connection dropped or the app is restarting.'); err.network = true; return err;
}
// Returns { r, body }: the slot is held until the whole response has arrived, not just its headers.
async function netFetch(u: URL, init: RequestInit, blob: boolean): Promise<{ r: Response, body: string | Blob }> {
  const pq = progReq(u.pathname);      // what the loading bar reports (core/progress.ts)
  try { return await netFetchTry(u, init, blob, pq); } finally { pq.done(); }
}
async function netFetchTry(u: URL, init: RequestInit, blob: boolean, pq: ReturnType<typeof progReq>): Promise<{ r: Response, body: string | Blob }> {
  const read = init.method === 'GET';
  for (let attempt = 0; ; attempt++) {
    let res: { r: Response, body: string | Blob } | null = null, r: Response | null = null, wait = NET_RETRY[attempt];
    // A read that never answers (a connection the phone dropped while the app was in the background, a proxy that
    // hangs) would hold its slot, and every other request waiting behind it, until the page is reloaded: so a read
    // gives up after READ_MS and is tried again like any other lost connection. (Writes are never repeated.)
    try {
      res = await netSlot(async () => {
        const ac = read && typeof AbortController !== 'undefined' ? new AbortController() : null, timer = ac ? setTimeout(() => ac.abort(), READ_MS) : 0;
        pq.stage('sending');
        try { const x = await fetch(u, ac ? { ...init, signal: ac.signal } : init); pq.stage('receiving'); return { r: x, body: await (blob && x.ok ? x.blob() : x.text()) }; }
        catch (e) { if (ac && ac.signal.aborted) throw new TypeError('Failed to fetch'); throw e; }
        finally { clearTimeout(timer); }
      });
      r = res.r;
    }
    catch (e) { if (!read || wait === undefined || !navigator.onLine) throw unreachable(e); }
    if (r && !((read && NET_BUSY.has(r.status) || r.status === 429) && wait !== undefined && navigator.onLine)) return res!;
    const ra = r ? +(r.headers.get('Retry-After') as string) : 0;
    if (ra > 0) wait = Math.min(10000, ra * 1000);
    pq.stage('retrying', attempt + 1);
    await sleep(wait + Math.random() * 200);
    pq.stage('queued');
  }
}
async function apiRaw(u: URL, opt: ApiOpts): Promise<ApiData> {
  const { r, body } = await netFetch(u, {
    method: opt.method || 'GET', cache: 'no-store',
    headers: { Accept: opt.as ? '*/*' : 'application/vnd.api+json', 'Content-Type': opt.raw ? (opt.contentType || 'application/octet-stream') : 'application/json', 'X-Money': '1' },
    body: opt.raw ? opt.raw : opt.body ? JSON.stringify(opt.body) : undefined,
    ...(opt.keepalive ? { keepalive: true } : {}),
  }, opt.as === 'blob');
  if (r.status === 401 && r.headers.get('X-Dash-Auth')) throw new AuthError('Please sign in again.');
  ffSeenResponse(r);
  if (r.status === 204) return null;
  if (opt.as === 'blob' && r.ok) return body;
  const txt = body as string;
  if (opt.as === 'text' && r.ok) return txt;
  let j: ApiData = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { /* not JSON */ }
  if (!r.ok) {
    let msg = (j && j.errors && typeof j.errors === 'object') ? tidyErrors(j.errors as Record<string, string[]>) : (j && j.message) || ('Request failed (' + r.status + ')');
    if (r.status === 401) msg = 'Firefly III rejected the access token. Check FIREFLY_TOKEN in the app settings.';
    if (r.status === 404 && !j) msg = 'Not found';
    if (r.status === 409 && (!j || !j.message)) msg = 'Firefly refused because this is still in use.';
    if (NET_BUSY.has(r.status) && !(j && j.message)) msg = 'Firefly III didn’t respond (' + r.status + '). It may be busy or restarting. Try again in a moment.';
    const err: ApiError = new Error(msg); err.status = r.status; throw err;
  }
  return j;
}
// Run fn over items, a few at a time (Firefly handles parallel writes to different transactions fine).
export async function eachLimited<T>(items: T[], n: number, fn: (item: T, i: number) => Promise<unknown>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}
// getAll stops after this many pages (100 rows each). When a list is longer, CAP.at is set so the page that
// asked can say it shows only the latest ones (Firefly lists newest first).
export const MAX_PAGES = 60, CAP = { at: 0 };
export const capNote = (n = MAX_PAGES * 100) => 'Showing the latest ' + n.toLocaleString('en-US') + '.';
// fresh: skip the saved answer (even an out-of-date one that would be shown first and updated later)
export async function getAll(path: string, params: ApiOpts['params'] = {}, fresh = false): Promise<ApiData[]> {
  const first = await api(path, { params: { ...params, page: 1, limit: 100 }, fresh });
  const total = (first && first.meta && first.meta.pagination && first.meta.pagination.total_pages) || 1, pages = Math.min(MAX_PAGES, total);
  if (total > MAX_PAGES) CAP.at = Date.now();
  progPages(path, pages);
  const out = [...arr(first)];
  for (let p = 2; p <= pages; p += 6) {      // remaining pages, six at a time
    const batch = await Promise.all(Array.from({ length: Math.min(6, pages - p + 1) }, (_, i) => api(path, { params: { ...params, page: p + i, limit: 100 }, fresh })));
    batch.forEach(r => out.push(...arr(r)));
  }
  return out;
}
