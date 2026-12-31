// A React hook below an early "return" crashes the whole page the first time that return stops being taken, for example
// when the server is slow to answer. It cannot be seen on a fast computer, so every screen file is read for it here.
import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

export function hooksAfterReturn(code: string): number[] {
  const bad: number[] = []; let inside = false, early = false;
  code.split(/\r?\n/).forEach((l, i) => {
    if (/^(export )?(default )?(async )?(function|const) \w+/.test(l)) { inside = true; early = false; }
    else if (/^}/.test(l)) inside = false;
    if (!inside || !/^ {2}\S/.test(l)) return;
    if (early && /\buse[A-Z]\w*(<.*>)?\(/.test(l.replace(/\/\/.*$/, '').replace(/(['"`]).*?\1/g, ''))) bad.push(i + 1);
    if (/^ {2}if \(.*\breturn\b/.test(l)) early = true;
  });
  return bad;
}
it('finds the mistake', () => { expect(hooksAfterReturn('export function A() {\n  if (!x) return null;\n  const [a] = useState<B | null>(null);\n}')).toEqual([3]); expect(hooksAfterReturn('function A() {\n  const a = useState(1);\n  if (!a) return null;\n}')).toEqual([]); });
it('no screen has a hook below an early return', () => {
  const dir = path.join(__dirname, '../web/src'), files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx')); expect(files.length).toBeGreaterThan(20);
  expect(files.flatMap((f) => hooksAfterReturn(fs.readFileSync(path.join(dir, f), 'utf8')).map((n) => `${f}:${n}`))).toEqual([]);
});
