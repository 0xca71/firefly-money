import { describe, expect, it } from 'vitest';
import { billAmountOf, billCurrencies, billPayload, tidyErrors, type BillInput } from '../app/src/features/billform';
import { billPart, groupBills } from '../app/src/features/billparts';
import { moneyIn, S } from '../app/src/core/base';
import { readFileSync } from 'node:fs';

const ok: BillInput = { name: 'India Qardan', min: '100000', max: '100000', date: '2026-12-05', freq: 'monthly', skip: '0', end: '', ext: '', group: '', notes: '', active: true, currency: 'INR' };
const mk = (id: string, name: string, cur: string) => ({ id, attributes: { name, amount_min: '1', amount_max: '1', currency_code: cur, repeat_freq: 'monthly', pay_dates: [], paid_dates: [] } });

describe('bill form payload', () => {
  it('sends the currency and amounts as strings, and no null dates when the bill has none', () => {
    const r = billPayload(ok, true);
    expect(r.body).toEqual({ name: 'India Qardan', amount_min: '100000', amount_max: '100000', date: '2026-12-05', repeat_freq: 'monthly', skip: 0, active: true, notes: '', object_group_title: '',
      currency_code: 'INR' });
  });
  it('round-trips dates, and only clears a date that was set', () => {
    const both = { ...ok, end: '2027-06-01', ext: '2027-05-01' };
    expect(billPayload(both, true, { end: '2027-06-01', ext: '2027-05-01' }).body).toMatchObject({ end_date: '2027-06-01', extension_date: '2027-05-01' });
    expect(billPayload(ok, true, { end: '2027-06-01', ext: '2027-05-01' }).body).toMatchObject({ end_date: null, extension_date: null });
    const onlyExt = billPayload({ ...ok, end: '2027-06-01' }, true, { end: '2027-06-01' }).body!;
    expect(onlyExt.end_date).toBe('2027-06-01'); expect('extension_date' in onlyExt).toBe(false);
    expect(billPayload({ ...ok, currency: 'USD' }, true).body!.currency_code).toBe('USD');
  });
  it('tidies Firefly’s run-on validation reply', () => {
    const e = ['The end date is not a valid date.', 'The end date must be a date after date.', 'The end date must be a date after 1970-01-02.', 'The end date must be a date before 2038-01-17.'];
    expect(tidyErrors({ end_date: e, extension_date: e.map(x => x.replace('end', 'extension')) })).toBe('End date is not a valid date.\nExtension date is not a valid date.');
    expect(tidyErrors({ end_date: ['The end date must be a date after date.', 'The end date must be a date after date.'] })).toBe('End date must be a date after date.');
  });
  it('a new bill only sends the dates it has', () => {
    const b = billPayload(ok, false).body!;
    expect('end_date' in b || 'extension_date' in b).toBe(false);
    expect(billPayload({ ...ok, end: '2027-01-01' }, false).body!.end_date).toBe('2027-01-01');
  });
  it('refuses what Firefly would refuse', () => {
    expect(billPayload({ ...ok, name: ' ' }, true).error).toMatch(/name/);
    expect(billPayload({ ...ok, min: '' }, true).error).toMatch(/lowest and highest/);
    expect(billPayload({ ...ok, min: '0' }, true).error).toMatch(/more than zero/);
    expect(billPayload({ ...ok, min: '200', max: '100' }, true).error).toMatch(/highest amount can’t be below/);
    expect(billPayload({ ...ok, date: '' }, true).error).toMatch(/due date/);
    expect(billPayload({ ...ok, skip: '1.5' }, true).error).toMatch(/whole number/);
    expect(billPayload({ ...ok, skip: '-1' }, true).error).toMatch(/whole number/);
    expect(billPayload({ ...ok, end: '2026-01-01' }, true).error).toMatch(/before its first due date/);
    expect(billPayload({ ...ok, end: '2027-01-01', ext: '2027-02-01' }, true).error).toMatch(/before the bill ends/);
  });
  it('reads amounts', () => { expect(billAmountOf('1250.5')).toBe(1250.5); expect(billAmountOf('')).toBeNaN(); expect(billAmountOf('abc')).toBeNaN(); });
  it('lists enabled currencies and keeps the bill’s own even when disabled', () => {
    const all = [{ code: 'USD', enabled: true }, { code: 'INR', enabled: false }, { code: 'EUR', enabled: false }];
    expect(billCurrencies(all, 'USD').map(c => c.code)).toEqual(['USD']);
    expect(billCurrencies(all, 'INR').map(c => c.code)).toEqual(['USD', 'INR']);
  });
});

describe('bill currency and name', () => {
  it('writes 100000 INR with Indian grouping', () => {
    S.currency = 'USD';
    expect(moneyIn(100000, 'INR')).toBe('₹1,00,000.00');
  });
  it('split parts group by name and currency, so a rename or currency change regroups them', () => {
    expect(billPart('India Qardan (part 1/2)')).toMatchObject({ base: 'India Qardan' });
    expect(groupBills([mk('1', 'India Qardan (part 1/2)', 'INR'), mk('2', 'India Qardan (part 2/2)', 'INR')]).length).toBe(1);
    expect(groupBills([mk('1', 'India Qardan (part 1/2)', 'INR'), mk('2', 'India Qardan (part 2/2)', 'USD')]).length).toBe(2);
    expect(groupBills([mk('1', 'India Qardan (part 1/2)', 'INR'), mk('2', 'Qardan (part 2/2)', 'INR')]).length).toBe(2);
  });
  it('the form is wired to the payload, the currency picker and the confirmed delete', () => {
    const src = readFileSync('app/src/pages/bills.ts', 'utf8');
    expect(src).toContain('billPayload(');
    expect(src).toContain('id="bl-cur"');
    expect(src).toContain('App.billCur()');
    expect(src).toContain("App.deleteThing('bills'");
  });
});
