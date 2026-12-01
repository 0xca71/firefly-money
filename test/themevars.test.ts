import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyCustom, inkFor, onAccent, ratio, readCustom, THEME_INK } from '../app/src/core/themevars';

const d = document.documentElement, v = (k: string) => d.style.getPropertyValue(k);
beforeEach(() => { localStorage.clear(); d.removeAttribute('style'); d.removeAttribute('data-theme'); });

describe('onAccent', () => {
  it('puts dark text on light accents and white on dark ones', () => {
    expect(onAccent('#37f5ff')).toBe('#0b0b0c');
    expect(onAccent('#7c5cff')).toBe('#ffffff');
  });
});

describe('applyCustom', () => {
  it('lays the current theme’s colors on <html> and leaves other themes’ alone', () => {
    localStorage.setItem('money.themeCustom', JSON.stringify({ glass: { bg: '#102030', accent: '#ffffff', glow1: '#ff0000', frost: 120, blur: 10, motion: false }, nord: { bg: '#000000' } }));
    d.setAttribute('data-theme', 'glass');
    applyCustom();
    expect(v('--bg')).toBe('#102030');
    expect(v('--on-accent')).toBe('#0b0b0c');
    expect(v('--glow1')).toBe('#ff0000');
    expect(v('--glass-tint')).toBe('95%');
    expect(v('--glass-blur')).toBe('10px');
    expect(v('--glass-motion')).toBe('');      // off unless turned on
    applyCustom('nord');
    expect(v('--bg')).toBe('#000000');
    expect(v('--glow1')).toBe('');
    applyCustom('auto');
    expect(v('--bg')).toBe('');
  });
  it('gives Frosted glass the room colors and glass, but not the moving light', () => {
    localStorage.setItem('money.themeCustom', JSON.stringify({ frosted: { glow2: '#ffeedd', tint: '#ffffff', frost: 40, motion: false } }));
    applyCustom('frosted');
    expect(v('--glow2')).toBe('#ffeedd');
    expect(v('--glass-base')).toBe('#ffffff');
    expect(v('--glass-tint')).toBe('40%');
  });
  it('lets the light drift only when Moving light is turned on', () => {
    localStorage.setItem('money.themeCustom', JSON.stringify({ glass: { motion: true }, frosted: { motion: true } }));
    applyCustom('glass');
    expect(v('--glass-motion')).toBe('running');
    applyCustom('frosted');
    expect(v('--glass-motion')).toBe('');
  });
  it('ignores values that aren’t colors', () => {
    localStorage.setItem('money.themeCustom', JSON.stringify({ dark: { bg: 'red;x:1', accent: 'url(x)' } }));
    applyCustom('dark');
    expect(v('--bg')).toBe('');
    expect(v('--accent')).toBe('');
  });
  it('survives a broken saved value', () => {
    localStorage.setItem('money.themeCustom', '{oops');
    expect(readCustom()).toEqual({});
  });
});

describe('a background you pick keeps text readable', () => {
  const css = readFileSync('app/assets/money.css', 'utf8');
  const grab = (theme: string, v: string) => new RegExp('html\\[data-theme="' + theme + '"\\]\\s*\\{[^}]*?' + v + ':\\s*([^;]+);').exec(css)?.[1].trim().toLowerCase();
  it('knows each theme’s own text colours', () => {
    for (const [t, [text, muted, accent]] of Object.entries(THEME_INK)) {
      expect(grab(t, '--text'), t).toBe(text.toLowerCase());
      expect(grab(t, '--muted'), t).toBe(muted.toLowerCase());
      if (accent) expect(grab(t, '--accent'), t).toBe(accent.toLowerCase());
    }
  });
  const shades = ['#000000', '#0b1220', '#1c1c1c', '#3a4a63', '#595959', '#767676', '#808080', '#909090', '#a8a8a8', '#c8d3e0', '#e6e6e6', '#fbfbf8', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00'];
  it('gives text, muted text, status colours and accent 4.5:1 on every shade, in every theme', () => {
    for (const t of Object.keys(THEME_INK)) for (const bg of shades) {
      const k = inkFor(t, bg);
      if (!k) { expect(ratio(THEME_INK[t][0], bg), t + bg).toBeGreaterThanOrEqual(4.5); expect(ratio(THEME_INK[t][1], bg), t + bg).toBeGreaterThanOrEqual(4.5); continue; }
      for (const c of [k.text, k.muted, k.good, k.spend, k.warn, k.accent]) expect(ratio(c, bg), t + bg + c).toBeGreaterThanOrEqual(4.5);
      for (const c of [k.text, k.muted]) expect(ratio(c, k.panel), t + bg + c + ' on cards').toBeGreaterThanOrEqual(4.5);
    }
  });
  it('flips the cards with the text, and leaves a readable theme alone', () => {
    d.setAttribute('data-theme', 'polar');
    localStorage.setItem('money.themeCustom', JSON.stringify({ polar: { bg: '#0b1220' } }));
    applyCustom();
    expect(d.getAttribute('data-ink')).toBe('light');
    expect(ratio(v('--text'), '#0b1220')).toBeGreaterThanOrEqual(10);
    expect(lumOf(v('--panel'))).toBeLessThan(lumOf('#0b1220') + .01);
    localStorage.setItem('money.themeCustom', JSON.stringify({ polar: { bg: '#e8eef5' } }));
    applyCustom();
    expect(d.getAttribute('data-ink')).toBeNull();
    expect(v('--text')).toBe('');
    localStorage.setItem('money.themeCustom', JSON.stringify({ glass: { bg: '#f0f0f0' } }));
    d.setAttribute('data-theme', 'glass'); applyCustom();
    expect(d.getAttribute('data-ink')).toBe('dark');
    expect(v('color-scheme')).toBe('light');
  });
  it('keeps your own accent', () => {
    localStorage.setItem('money.themeCustom', JSON.stringify({ polar: { bg: '#0b1220', accent: '#e4002b' } }));
    d.setAttribute('data-theme', 'polar'); applyCustom();
    expect(v('--accent')).toBe('#e4002b');
  });
});
const lumOf = (hex: string) => ratio(hex, '#000000');
