import { describe, expect, it } from 'vitest';
import { billDays, billDueDates, billDues, billScope, billSettled } from '../app/src/pages/bills';
import { billPart, groupBills } from '../app/src/features/billparts';

type Pay = { date: string, amount: string, cur?: string, fa?: string, fc?: string };
const bill = (id: string, name: string, pay: string[], paid: Pay[] = [], more: Record<string, unknown> = {}) => ({
  id, attributes: { name, amount_min: '500', amount_max: '500', currency_code: 'USD', repeat_freq: 'monthly', pay_dates: pay.map(d => d + 'T00:00:00-06:00'),
    paid_dates: paid.map(p => ({ transaction_group_id: 'g' + id + p.date, date: p.date + 'T00:00:00-06:00', amount: p.amount, currency_code: p.cur || 'USD', foreign_amount: p.fa, foreign_currency_code: p.fc })), ...more },
});
const DEC = { start: '2026-12-01', end: '2026-12-31' }, NOV = { start: '2026-11-01', end: '2026-11-30' };

describe('split bill parts', () => {
  it('reads the part marker', () => {
    expect(billPart('India Qardan (part 1/2)')).toEqual({ base: 'India Qardan', n: 1, of: 2 });
    expect(billPart('India Qardan part 2')).toMatchObject({ base: 'India Qardan', n: 2 });
    expect(billPart('India Qardan #2')).toMatchObject({ base: 'India Qardan', n: 2 });
    expect(billPart('India Qardan (2 of 2)')).toMatchObject({ base: 'India Qardan', n: 2 });
    expect(billPart('India Qardan')).toBeNull();
  });
  it('joins parts with the same base name; a lone part or single bill stays alone', () => {
    const items = groupBills([bill('1', 'India Qardan (part 2/2)', []), bill('2', 'Rent', []), bill('3', 'India Qardan (part 1/2)', []), bill('4', 'Loan (part 1)', [])]);
    expect(items.map(i => [i.name, i.parts.map(p => p.id)])).toEqual([['India Qardan', ['3', '1']], ['Rent', ['2']], ['Loan (part 1)', ['4']]]);
  });
  it('does not join parts in different currencies', () => {
    expect(groupBills([bill('1', 'X (part 1/2)', [], [], { currency_code: 'USD' }), bill('2', 'X (part 2/2)', [], [], { currency_code: 'INR' })]).length).toBe(2);
  });
  it('keeps every part in the month list when one is due (same day or different days)', () => {
    const same = billScope([bill('1', 'A (part 1/2)', ['2026-12-01']), bill('2', 'A (part 2/2)', ['2026-12-01'])], DEC, '2026-11-28');
    expect(same.due.length).toBe(2);
    const split = billScope([bill('1', 'A (part 1/2)', ['2026-12-01']), bill('2', 'A (part 2/2)', ['2027-02-01'], [], { repeat_freq: 'quarterly' })], DEC, '2026-11-28');
    expect(split.due.length).toBe(2);
    expect(billScope([bill('9', 'Solo', ['2027-02-01'])], DEC, '2026-11-28').due).toEqual([]);
  });
  it('counts one pill per part group and day, summing the parts once', () => {
    const { days, sum } = billDays([bill('1', 'A (part 1/2)', ['2026-12-01']), bill('2', 'A (part 2/2)', ['2026-12-01'])], '2026-11-28', DEC);
    expect(days['2026-12-01']).toHaveLength(1);
    expect(days['2026-12-01'][0]).toMatchObject({ name: 'A', amt: 1000, n: 2 });
    expect(sum.due).toBe(1000);
  });
  it('one part paid, one not', () => {
    const a = bill('1', 'A (part 1/2)', ['2026-12-01'], [{ date: '2026-11-28', amount: '500' }]), b = bill('2', 'A (part 2/2)', ['2026-12-01']);
    expect(billDueDates(a.attributes, DEC)).toEqual([]);
    expect(billDueDates(b.attributes, DEC)).toEqual(['2026-12-01']);
  });
  it('a single bill is unchanged', () => {
    const solo = bill('1', 'Rent', ['2026-12-01']);
    expect(billDueDates(solo.attributes, DEC)).toEqual(['2026-12-01']);
    expect(billDays([solo], '2026-11-28', DEC).days['2026-12-01']).toHaveLength(1);
  });
});

describe('early and split payments', () => {
  // India Qardan: $1,050 due Dec 1, paid Nov 28 in two INR payments (one with its USD amount, one without), plus Nov 2 for the Nov 1 date
  const qardan = bill('24', 'India Qardan', ['2026-12-01'], [
    { date: '2026-11-28', amount: '57770', cur: 'INR', fa: '617.86', fc: 'USD' }, { date: '2026-11-28', amount: '42230', cur: 'INR' }, { date: '2026-11-02', amount: '100000', cur: 'INR', fa: '1050', fc: 'USD' }],
  { amount_min: '1050', amount_max: '1050' });
  it('counts a payment made days before the due date as paying it', () => {
    const b = bill('1', 'Rent', ['2026-12-01'], [{ date: '2026-11-28', amount: '500' }]);
    expect(billDueDates(b.attributes, DEC)).toEqual([]);
    expect(billSettled(b.attributes, DEC).map(x => x.date)).toEqual(['2026-12-01']);
  });
  it('settles the due date with two payments in another currency', () => {
    expect(billDueDates(qardan.attributes, DEC)).toEqual([]);
    expect(billSettled(qardan.attributes, DEC)[0].payments).toHaveLength(2);
  });
  it('is partly paid when the payments checked fall short', () => {
    const b = bill('1', 'India Qardan', ['2026-12-01'], [{ date: '2026-11-28', amount: '57770', cur: 'INR', fa: '617.86', fc: 'USD' }], { amount_min: '1050', amount_max: '1050' });
    expect(billDues(b.attributes)[0]).toMatchObject({ state: 'part', got: 617.86 });
    expect(billDueDates(b.attributes, DEC)).toEqual(['2026-12-01']);
  });
  it('does not count a payment from the last cycle for this one', () => {
    const b = bill('1', 'Rent', ['2026-12-01'], [{ date: '2026-11-02', amount: '500' }]);
    expect(billDueDates(b.attributes, DEC)).toEqual(['2026-12-01']);
  });
  it('a wrong (far too small) amount does not settle the date', () => {
    const b = bill('1', 'Rent', ['2026-12-01'], [{ date: '2026-11-28', amount: '50' }]);
    expect(billDueDates(b.attributes, DEC)).toEqual(['2026-12-01']);
  });
  it('a variable bill paid inside its range is paid', () => {
    const b = bill('1', 'Power', ['2026-12-01'], [{ date: '2026-11-30', amount: '470' }], { amount_min: '450', amount_max: '600' });
    expect(billDueDates(b.attributes, DEC)).toEqual([]);
  });
  it('shows what each payment covered, without double counting the bill', () => {
    const { days, sum } = billDays([qardan], '2026-11-28', NOV);
    expect(days['2026-11-28']).toHaveLength(1);
    expect(days['2026-11-28'][0].amt).toBeCloseTo(1050, 2);
    expect(sum.paid).toBeCloseTo(2100, 2);      // Nov 2 ($1,050, the Nov 1 date) and Nov 28 ($617.86 + the $432.14 left of $1,050)
  });
});
