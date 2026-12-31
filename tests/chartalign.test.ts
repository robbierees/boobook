import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A stop once looked hit when price had missed it: the app's table styles had moved the candles 7 pixels down from the lines drawn over them.
describe('the chart and the lines over it stay in step', () => {
  const css = readFileSync(new URL('../web/src/styles.css', import.meta.url), 'utf8');
  it('keeps the app table styles off the chart library table', () => {
    expect(css).toMatch(/\.tv-lightweight-charts table \{[^}]*margin: 0;/);
    expect(css).toMatch(/\.tv-lightweight-charts table tr td \{[^}]*border: 0;[^}]*padding: 0;/);
  });
});
