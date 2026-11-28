import type { ApiData } from '../core/base';

/* A repayment split into parts is several Firefly bills (Firefly has no bill grouping, and a bill's group is already the loan/subscription
   type). The parts are linked by name: the same base name plus a part marker, "India Qardan (part 1/2)", "India Qardan part 2", "India Qardan #2",
   "India Qardan (2 of 2)". Two or more active bills with the same base name and currency are one split bill; a lone "(part 1)" stays a plain bill. */
const MARK = /^(.*?)[\s–—-]*[([]?\s*(?:(?:part|pt\.?|#)\s*(\d+)(?:\s*(?:\/|of)\s*(\d+))?|(\d+)\s*(?:\/|of)\s*(\d+))\s*[)\]]?\s*$/i;
export function billPart(name: string): { base: string, n: number, of: number } | null {
  const m = MARK.exec(String(name).trim());
  if (!m || !m[1].trim()) return null;
  return { base: m[1].trim(), n: +(m[2] || m[4]), of: +(m[3] || m[5] || 0) };
}
export type BillItem = { key: string, name: string, parts: ApiData[] };
/* Bills in list order, with the parts of a split bill gathered into one item (placed where its first part was). A single bill is an item of one part. */
export function groupBills(bills: ApiData[]): BillItem[] {
  const keyOf = (b: ApiData) => { const p = billPart(b.attributes.name); return p ? p.base.toLowerCase() + '|' + String(b.attributes.currency_code || '') : ''; };
  const count: Record<string, number> = {};
  bills.forEach(b => { const k = keyOf(b); if (k) count[k] = (count[k] || 0) + 1; });
  const out: BillItem[] = [], at: Record<string, BillItem> = {};
  bills.forEach(b => {
    const k = keyOf(b);
    if (!k || count[k] < 2) { out.push({ key: String(b.id), name: b.attributes.name, parts: [b] }); return; }
    if (!at[k]) { at[k] = { key: 'p-' + k.replace(/[^a-z0-9]+/g, '-'), name: billPart(b.attributes.name)!.base, parts: [] }; out.push(at[k]); }
    at[k].parts.push(b);
  });
  out.forEach(i => i.parts.sort((a, b) => (billPart(a.attributes.name)?.n || 0) - (billPart(b.attributes.name)?.n || 0)));
  return out;
}
