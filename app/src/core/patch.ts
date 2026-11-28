/* Patch: brings the page on screen to match its next drawing by changing only what differs, instead of swapping every
   node. A header, month picker, tab strip, tile or chart whose markup is the same stays the very same element (so it
   doesn't flash, restart an animation, reload an image or lose its hover and focus); one that differs has its words and
   attributes updated in place; only what has no counterpart is added or removed.
   - Parts are paired by identity when they have one (an id, a transaction, a tile), else by position and tag.
   - What the person is doing in is left alone: a focused or edited field keeps its value, an opened <details> stays
     open, a month label that is sliding keeps sliding, a map keeps its tiles. */

const KEEP_CLASS = ['msliding', 'pin', 'pilled'];
// Attributes the page's own code puts on an element after it is drawn (a swipe bound to a row): never taken off
const KEEP_ATTR = new Set(['data-sw']);
const keyOf = (n: Node) => {
  if (n.nodeType !== 1) return '';
  const e = n as HTMLElement, d = e.dataset || {};
  return e.id ? '#' + e.id : d.gid ? 'g' + d.gid : d.w ? 'w' + d.w : d.day && e.tagName === 'TR' ? 'd' + d.day : d.id ? 'i' + d.id : '';
};
const compatible = (a: Node, b: Node) => a.nodeType === b.nodeType && (a.nodeType !== 1 || (a as Element).tagName === (b as Element).tagName) && keyOf(a) === keyOf(b);
const isField = (e: Element): e is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName);
// What the page can be told to leave be
const FROZEN = '.mghost, .opill, .leaflet-container, [data-nopatch]';     // (.opill: the pill behind a tab or segment, put there by features/pill.ts)

function patchAttrs(a: Element, b: Element) {
  for (const n of a.getAttributeNames()) {
    if (b.hasAttribute(n) || KEEP_ATTR.has(n)) continue;
    if (n === 'class') { const keep = KEEP_CLASS.filter(c => a.classList.contains(c)); a.setAttribute('class', keep.join(' ')); if (!keep.length) a.removeAttribute('class'); continue; }
    if (n === 'open' && a.tagName === 'DETAILS') continue;          // opened by the person
    if (isField(a) && (n === 'value' || n === 'checked' || n === 'selected')) continue;
    a.removeAttribute(n);
  }
  for (const n of b.getAttributeNames()) {
    const v = b.getAttribute(n)!;
    if (a.getAttribute(n) === v) continue;
    if (n === 'class') { const keep = KEEP_CLASS.filter(c => a.classList.contains(c)); a.setAttribute('class', (v + ' ' + keep.join(' ')).trim()); continue; }
    if (n === 'open' && a.tagName === 'DETAILS') continue;
    a.setAttribute(n, v);
  }
}
// A field the person is in, or has changed, keeps what they typed; an untouched one follows the new drawing
function patchField(a: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, b: Element) {
  const busy = document.activeElement === a;
  if (a instanceof HTMLInputElement) {
    if (a.type === 'checkbox' || a.type === 'radio') { if (!busy && a.checked === a.defaultChecked) a.checked = b.hasAttribute('checked'); }
    else if (!busy && a.value === a.defaultValue) a.value = b.getAttribute('value') ?? '';
    a.defaultChecked = b.hasAttribute('checked'); a.defaultValue = b.getAttribute('value') ?? a.defaultValue;
  } else if (a instanceof HTMLTextAreaElement) {
    const next = b.textContent || '';
    if (!busy && a.value === a.defaultValue) a.value = next;
    a.defaultValue = next;
  }
}

export type Marks = { added: Element[] };
function patchNode(a: Node, b: Node, marks?: Marks) {
  if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  const ea = a as Element, eb = b as Element;
  if (ea.matches(FROZEN) || ea.isEqualNode(eb)) return;
  patchAttrs(ea, eb);
  if (isField(ea)) {
    patchField(ea, eb);
    if (ea instanceof HTMLSelectElement) patchChildren(ea, eb, marks);
    return;
  }
  patchChildren(ea, eb, marks);
}
export function patchChildren(live: Node, next: Node, marks?: Marks) {
  const old = [...live.childNodes], want = [...next.childNodes];
  const byKey = new Map<string, Node>();
  old.forEach(n => { const k = keyOf(n); if (k && !byKey.has(k)) byKey.set(k, n); });
  const used = new Set<Node>(), out: Node[] = [];
  let at = 0;
  for (const b of want) {
    const k = keyOf(b);
    let a: Node | undefined;
    if (k) { a = byKey.get(k); if (a && (used.has(a) || !compatible(a, b))) a = undefined; }
    else {
      while (at < old.length && (used.has(old[at]) || keyOf(old[at]) || (old[at].nodeType === 1 && (old[at] as Element).matches(FROZEN)))) at++;
      if (at < old.length && compatible(old[at], b)) a = old[at++];
    }
    if (a) { used.add(a); patchNode(a, b, marks); out.push(a); }
    else { out.push(b); if (marks && b.nodeType === 1) marks.added.push(b as Element); }
  }
  old.forEach(n => { if (!used.has(n)) { if (n.nodeType === 1 && (n as Element).matches(FROZEN)) { out.push(n); return; } live.removeChild(n); } });
  // put the parts in order, moving only the ones that aren't already in place
  let ref: Node | null = live.firstChild;
  for (const n of out) {
    if (n === ref) { ref = ref.nextSibling; continue; }
    live.insertBefore(n, ref);
  }
}
// The page on screen (#view's children) becomes `next` (a fragment holding the next drawing); `next` is emptied
export function patchView(view: HTMLElement, next: DocumentFragment, marks?: Marks) { patchChildren(view, next, marks); }
// What a redraw added fades in (and goes back to being plain markup once it has)
export function pinAdded(marks: Marks) {
  marks.added.forEach(n => n.classList.add('pin'));
  setTimeout(() => marks.added.forEach(n => n.classList.remove('pin')), 700);
}
// One element patched into the next drawing's counterpart (the title row, say), keeping the element itself
export function patchInto(live: Element, next: Element) { patchNode(live, next); }
