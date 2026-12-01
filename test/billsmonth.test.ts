import { describe, expect, it } from 'vitest';
import { billScope } from '../app/src/pages/bills';

const bill = (id: string, pay: string[], more: Record<string, unknown> = {}, paid: string[] = []) => ({
  id, attributes: { name: id, amount_min: '10', amount_max: '10', repeat_freq: 'monthly', pay_dates: pay.map(d => d + 'T00:00:00-05:00'), paid_dates: paid.map(d => ({ transaction_group_id: 'g' + d, date: d + 'T00:00:00-05:00' })), ...more } });
const DEC = { start: '2026-12-01', end: '2026-12-31' }, T = '2026-12-10';
const ids = (l: { id: string }[]) => l.map(b => b.id).sort();

describe('bills in a month', () => {
  it('lists bills due in the month and moves the rest to not due', () => {
    const { due, rest } = billScope([bill('Monthly', ['2026-12-15']), bill('Yearly', ['2027-07-21'], { repeat_freq: 'yearly' }), bill('SixMonth', ['2027-03-01'], { repeat_freq: 'half-year' })], DEC, T);
    expect(ids(due)).toEqual(['Monthly']);
    expect(ids(rest)).toEqual(['SixMonth', 'Yearly']);
  });
  it('keeps a bill paid in the month', () => {
    expect(ids(billScope([bill('Paid', ['2027-01-05'], {}, ['2026-12-02'])], DEC, T).due)).toEqual(['Paid']);
  });
  it('carries an earlier unpaid date as overdue, but not a future one', () => {
    expect(ids(billScope([bill('Late', ['2026-11-20', '2027-01-20'])], DEC, T).due)).toEqual(['Late']);
    expect(ids(billScope([bill('Soon', ['2026-12-20'])], { start: '2027-01-01', end: '2027-01-31' }, '2026-12-10').due)).toEqual([]);
  });
  it('leaves out a skipped month, and inactive bills', () => {
    const { due, rest } = billScope([bill('EveryOther', ['2027-01-15'], { skip: 1 }), bill('Off', ['2026-12-15'], { active: false })], DEC, T);
    expect(due).toEqual([]);
    expect(ids(rest)).toEqual(['EveryOther', 'Off']);
  });
  it('respects a date range: a bill that ended has no dates left', () => {
    expect(billScope([bill('Ended', [], { end_date: '2026-06-01' })], DEC, T).due).toEqual([]);
  });
});
