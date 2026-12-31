import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// A later rule once undid the one that stacks widgets on an upright tablet, and they were drawn on top of each other.
it('nothing after the upright-tablet block sets the rows or columns of a workspace', () => {
  const css = readFileSync(new URL('../web/src/styles.css', import.meta.url), 'utf8'), last = css.lastIndexOf('.desk-grid {'), block = css.lastIndexOf('@media', last);
  expect(css.slice(block, last)).toContain('(max-width: 900px)');
  expect(css.slice(last, css.indexOf('}', last))).toMatch(/grid-template-columns: repeat\(2.*grid-auto-rows: max-content/);
});
