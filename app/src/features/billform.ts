/* The bill form's rules in one place, with no page code, so the payload and the checks can be tested: what is sent to Firefly's
   POST /bills and PUT /bills/{id}, and what is refused before anything is sent. */
export type BillInput = {
  name: string, min: string, max: string, date: string, freq: string, skip: string, end: string, ext: string,
  group: string, notes: string, active: boolean, currency: string,
};
export type BillBody = {
  name: string, amount_min: string, amount_max: string, date: string, repeat_freq: string, skip: number, active: boolean,
  notes: string, object_group_title: string, currency_code?: string, end_date?: string | null, extension_date?: string | null,
};
export type BillResult = { body: BillBody, error?: undefined } | { error: string, body?: undefined };

// A typed amount (a number box always gives a dot for the decimal point); NaN when empty or not a number
export const billAmountOf = (s: string): number => String(s).trim() === '' ? NaN : Number(s);

/* `edit`: the bill being changed (an emptied date that was set is then cleared, and the currency is sent so a change is saved). `currency`
   is the bill's currency, which is also what a new bill gets. */
export function billPayload(i: BillInput, edit: boolean, was: { end?: string, ext?: string } = {}): BillResult {
  const name = i.name.trim(), min = billAmountOf(i.min), max = billAmountOf(i.max), skip = i.skip.trim() === '' ? 0 : Number(i.skip);
  if (!name) return { error: 'Give the bill a name.' };
  if (Number.isNaN(min) || Number.isNaN(max)) return { error: 'Enter the lowest and highest amount.' };
  if (min <= 0 || max <= 0) return { error: 'Amounts must be more than zero.' };
  if (max < min) return { error: 'The highest amount can’t be below the lowest.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date)) return { error: 'Pick the due date.' };
  if (!Number.isInteger(skip) || skip < 0) return { error: 'Skip must be a whole number, 0 or more.' };
  if (i.end && i.end < i.date) return { error: 'The bill can’t end before its first due date.' };
  if (i.end && i.ext && i.ext > i.end) return { error: 'Renew or cancel by a date before the bill ends.' };
  const body: BillBody = {
    name, amount_min: String(min), amount_max: String(max), date: i.date, repeat_freq: i.freq, skip, active: i.active, notes: i.notes, object_group_title: i.group.trim(),
  };
  if (i.currency) body.currency_code = i.currency;
  /* end_date and extension_date: Firefly refuses null or '' as "not a valid date" when the bill has none, so a blank box is left out.
     Only a date that was set and is now emptied is sent as null (that is how it is cleared). */
  const date = (now: string, before?: string) => now ? now : edit && before ? null : undefined;
  const end = date(i.end, was.end), ext = date(i.ext, was.ext);
  if (end !== undefined) body.end_date = end;
  if (ext !== undefined) body.extension_date = ext;
  return { body };
}

// The enabled currencies a bill can be in, with the bill's own one kept even if it has since been disabled
export function billCurrencies<T extends { code: string, enabled: boolean }>(all: T[], current: string): T[] {
  return all.filter(c => c.enabled || c.code === current);
}

/* Firefly's validation reply as short plain lines: one per field, repeats dropped, its "field" wording tidied, e.g.
   "The end date is not a valid date. The end date must be after date." becomes "End date: not a valid date." */
export function tidyErrors(errors: Record<string, string[]>): string {
  const lines: string[] = [];
  for (const [field, msgs] of Object.entries(errors)) {
    const label = field.replace(/[._]/g, ' ').replace(/^./, c => c.toUpperCase());
    const parts: string[] = [];
    for (const m of [...new Set(msgs)]) {
      const t = m.replace(/^the /i, '').replace(new RegExp('^' + field.replace(/[._]/g, ' ') + ' ', 'i'), '').replace(/\.$/, '');
      if (t && !parts.includes(t)) parts.push(t);
    }
    // an invalid date makes Firefly add its range rules too; they say nothing more
    const out = parts.includes('is not a valid date') ? ['is not a valid date'] : parts;
    lines.push(label + ' ' + out.join(', ') + '.');
  }
  return [...new Set(lines)].join('\n');
}
