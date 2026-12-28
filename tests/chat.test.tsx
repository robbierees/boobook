import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Md } from '../web/src/Md';

const html = (text: string) => renderToStaticMarkup(createElement(Md, { text }));

describe('AI chat formatting', () => {
  it('shows bold, bullets and tables as normal text with no raw symbols', () => {
    const out = html('**My view: price is climbing.** The latest price is 9038.3.\n\n| Timeframe | What I see | Wrong if |\n|---|---|---|\n| **Weekly** | Inside a ceiling band | Above 9300.5 |\n| **Daily** | Pushed up | Below 8818.2 |\n\n- first point\n- second *point*\n\n## Putting it together\nAll good.');
    expect(out).toContain('<b>My view: price is climbing.</b>');
    expect(out).toContain('<b>Weekly</b>');
    expect(out).toContain('<b>What I see: </b>Inside a ceiling band');
    expect(out).toContain('<b>Wrong if: </b>Below 8818.2');
    expect(out).toContain('first point');
    expect(out).toContain('<i>point</i>');
    expect(out).toContain('Putting it together');
    expect(out).not.toMatch(/\*\*|\|---|\| |##/);
  });
  it('never turns what the AI writes into live page code', () => {
    const out = html('Hello <script>alert(1)</script> **<img src=x onerror=alert(1)>**');
    expect(out).not.toContain('<script>');
    expect(out).not.toContain('<img');
  });
});
