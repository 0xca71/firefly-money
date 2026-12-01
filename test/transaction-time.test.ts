import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CACHE } from '../app/src/core/api';
import { App, S, el } from '../app/src/core/base';
import { normAccount } from '../app/src/core/lists';
import { collectTx, editTx, newTx, renderTxForm } from '../app/src/features/txform';

vi.mock('../app/src/core/router', () => ({ route: vi.fn() }));

const split = (date: string, id = '1') => ({ transaction_journal_id: id, type: 'withdrawal', date, description: 'Coffee', amount: '4.50',
  source_id: '1', source_name: 'Checking', destination_name: 'Cafe', currency_code: 'USD' });
const original = { id: '7', attributes: { group_title: 'Coffee run', transactions: [split('2026-11-01T01:20:32-04:00'), split('2026-11-01T02:52:41-05:00', '2')] } };
let entry: typeof original;
let writes: string[][];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-03-09T02:35:00Z'));
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  document.body.innerHTML = '<main id="app"><div id="view"></div></main><div id="drawer"></div><div id="scrim"></div><div id="toast"></div>';
  const a = normAccount({ id: '1', attributes: { name: 'Checking', type: 'asset', currency_code: 'USD' } });
  S.lists = { accounts: [a], own: [a], byId: { '1': a }, expense: [], revenue: [], categories: [], budgets: [], bills: [], tags: [], currencies: [], foreign: [] };
  S.listsAt = Date.now(); S.currency = 'USD'; S.form = null; S.drawerHero = null;
  CACHE.clear(); localStorage.clear(); writes = [];
  entry = structuredClone(original);
  vi.stubGlobal('fetch', async (url: URL, init?: RequestInit) => {
    const answer = (data: unknown) => Response.json({ data });
    if (url.pathname === '/api/v1/configuration/app.timezone') return answer({ value: 'America/New_York' });
    if (init?.method === 'POST' || init?.method === 'PUT') {
      const body: { transactions: { date: string }[] } = JSON.parse(String(init.body));
      writes.push(body.transactions.map(s => s.date));
      entry.attributes.transactions = body.transactions.map(({ date }, i) => split(date.length === 19 ? date + '-05:00' : date, String(i + 1)));
      return answer(entry);
    }
    if (url.pathname === '/api/v1/transactions/7') return answer(entry);
    if (url.pathname === '/api/v1/transactions') return answer([]);
    throw new Error('Unexpected request: ' + url);
  });
});

afterEach(() => {
  vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); S.form = null;
});

const input = (k: string) => el<HTMLInputElement>(k);
const save = () => App.saveTx(el<HTMLFormElement>('txForm'));

describe('transaction time', () => {
  it('prefills the current ledger time, keeps it across a date change, and reads it back after saving', async () => {
    await newTx({ amount: '4.50', description: 'Coffee', counter: 'Cafe' });
    expect([input('f-date').value, input('f-time').value]).toEqual(['2026-03-08', '22:35']);
    input('f-date').value = '2026-11-15';
    collectTx(); renderTxForm();
    expect(input('f-time').value).toBe('22:35');
    await save();
    expect(writes).toEqual([['2026-11-15T22:35:00']]);
    S.listsAt = Date.now();
    await editTx('7');
    expect([input('f-date').value, input('f-time').value]).toEqual(['2026-11-15', '22:35']);
  });

  it('does not rewrite distinct split timestamps, even when the first time is ambiguous in DST', async () => {
    await editTx('7');
    expect(input('f-time').value).toBe('01:20');
    document.querySelector<HTMLTextAreaElement>('[data-k="notes"]')!.value = 'Receipt checked';
    await save();
    expect(writes).toEqual([['2026-11-01T01:20:32-04:00', '2026-11-01T02:52:41-05:00']]);
  });

  it('moves each split to the selected date without replacing its clock time', async () => {
    await editTx('7');
    input('f-date').value = '2026-11-10';
    await save();
    expect(writes).toEqual([['2026-11-10T01:20:32', '2026-11-10T02:52:41']]);
  });
});
