import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The sliding pill must always sit exactly behind the active choice, so its label is centred in it. If anything moves the
// button after the pill was drawn, the settled pill is snapped back onto it.
vi.mock('../app/src/features/polish', () => ({ reduceMotion: true }));
type Box = { l: number, t: number, w: number, h: number };
const boxes = new Map<Element, Box>();
const rect = (b: Box) => ({ left: b.l, top: b.t, right: b.l + b.w, bottom: b.t + b.h, width: b.w, height: b.h, x: b.l, y: b.t, toJSON() { return {}; } });

describe('pill settles on the active button', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="view"><div class="tabs"><a class="on">Review new</a><a>Categorize</a><a>Places</a></div></div>';
    const c = document.querySelector('.tabs') as HTMLElement, a = c.children[0] as HTMLElement;
    boxes.set(c, { l: 16, t: 0, w: 300, h: 50 });
    boxes.set(a, { l: 20, t: 4, w: 115, h: 42 });
    Element.prototype.getBoundingClientRect = function () { return rect(boxes.get(this) || { l: 0, t: 0, w: 0, h: 0 }) as DOMRect; };
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return boxes.get(this)?.w || 0; } });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return boxes.get(this)?.h || 0; } });
    (HTMLElement.prototype as any).getAnimations = () => [];
    (HTMLElement.prototype as any).animate = () => ({});
  });
  afterEach(() => { vi.useRealTimers(); vi.resetModules(); });

  it('draws the pill on the button and corrects it when the button grows afterwards', async () => {
    await import('../app/src/features/pill');
    await vi.advanceTimersByTimeAsync(50);
    const c = document.querySelector('.tabs') as HTMLElement, a = c.querySelector('a.on') as HTMLElement, p = c.querySelector('.opill') as HTMLElement;
    expect(p).toBeTruthy();
    expect(parseFloat(p.style.width)).toBeCloseTo(115, 1);
    // a late font makes the button wider, with nothing telling the pill
    boxes.set(a, { l: 20, t: 4, w: 123, h: 42 });
    await vi.advanceTimersByTimeAsync(400);
    c.dispatchEvent(new Event('transitionend', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(400);
    expect(parseFloat(p.style.left)).toBeCloseTo(4, 1);
    expect(parseFloat(p.style.width)).toBeCloseTo(123, 1);
  });
  it('phone tab links centre their label when flex stretches them wider than the text', () => {
    expect(readFileSync('app/assets/money.css', 'utf8')).toMatch(/\.tabs a \{ min-height: 44px; display: inline-flex; align-items: center; justify-content: center; \}/);
  });
});
