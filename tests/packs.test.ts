import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { BUILT_IN_PACKS, cleanLibrary, cleanPack, packAdds, packKinds } from '../shared/packs';
import { communityPacks, forgetLibrary, libraryUrl } from '../server/library';
import type { IndicatorPlugin } from '../shared/indicators/api';

const mods = import.meta.glob('../shared/indicators/plugins/*.ts', { eager: true }) as Record<string, { default: IndicatorPlugin }>;
const PLUGINS = Object.fromEntries(Object.values(mods).map((m) => [m.default.id, m.default]));
const ok = { boobook_pack: 1, id: 'my-pack', name: 'My pack', about: 'x', author: 'Sam', parts: { shares: ['bhp.ax', 'AAPL'] } };

describe('add-on packs', () => {
  it('every built-in pack passes its own checks unchanged and only names real indicators', () => {
    expect(BUILT_IN_PACKS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(BUILT_IN_PACKS.map((p) => p.id)).size).toBe(BUILT_IN_PACKS.length);
    for (const p of BUILT_IN_PACKS) {
      expect(cleanPack(JSON.parse(JSON.stringify(p)))).toEqual(p);
      expect(packAdds(p).length).toBe(packKinds(p).length);
      for (const i of p.parts.indicators || []) {
        expect(PLUGINS[i.plugin], `${p.id}: ${i.plugin}`).toBeTruthy();
        for (const k of Object.keys(i.params || {})) expect(PLUGINS[i.plugin].params.some((d) => d.key === k), `${p.id}: ${i.plugin}.${k}`).toBe(true);
      }
    }
  });
  it('the shared shelf file in this repository is valid', () => {
    const c = cleanLibrary(JSON.parse(readFileSync('library/community.json', 'utf8')));
    expect(c.problems).toEqual([]); expect(c.packs.length).toBeGreaterThan(0);
    for (const p of c.packs) { expect(BUILT_IN_PACKS.some((b) => b.id === p.id)).toBe(false); for (const i of p.parts.indicators || []) expect(PLUGINS[i.plugin]).toBeTruthy(); }
  });
  it('refuses things that are not packs', () => {
    for (const bad of [null, 'x', [], {}, { boobook_pack: 2, id: 'abc', name: 'n', parts: {} }, { ...ok, id: 'A B' }, { ...ok, name: '' }, { ...ok, parts: {} }, { ...ok, parts: { shares: ['../../etc'] } }]) expect(() => cleanPack(bad)).toThrow();
    expect(() => cleanPack({ ...ok, parts: { code: 'alert(1)', script: 'x' } })).toThrow(/nothing in it/);
  });
  it('keeps only what it knows, and nothing that could run', () => {
    const p = cleanPack({ ...ok, name: '<img src=x onerror=1>Nice', extra: 'no', from: 'built-in', parts: {
      workspace: { name: 'W', addons: [{ type: 'charts', w: 8, h: 3 }, { type: 'charts', w: 8, h: 3 }, { type: 'evil', w: 4, h: 2 }, { type: 'ai', w: 5, h: 99, onClick: 'x' }] },
      indicators: [{ plugin: 'ema', params: { period: 20, color: '#ffffff', __proto__: { a: 1 }, 'bad key': 1, fn: { toString: 1 } } }, { plugin: '../../x' }],
      theme: { primary: '#112233', highlight: '#112233', up: '#112233', down: '#112233', tint: '#112233', accent: 'url(javascript:1)' },
      screener: { tf: 'D', rules: ['above-200', 'made-up'], match: 'weird', universe: 'Forex' },
      playbook: [{ title: 'T', body: 'B'.repeat(9000) }, { title: '', body: 'x' }],
      shares: ['aapl', 'aapl', 'bad/one'], html: '<script>',
    } });
    expect(p.name).toBe('img src=x onerror=1Nice'); expect((p as any).extra).toBeUndefined(); expect(p.from).toBeUndefined();
    expect(p.parts.workspace!.addons).toEqual([{ type: 'charts', w: 8, h: 3 }, { type: 'ai', w: 4, h: 4 }]);
    expect(p.parts.indicators).toEqual([{ plugin: 'ema', params: { period: 20, color: '#ffffff' } }]);
    expect(p.parts.theme).toBeUndefined();
    expect(p.parts.screener).toEqual({ tf: 'D', rules: ['above-200'], match: 'all', universe: 'Forex' });
    expect(p.parts.playbook).toHaveLength(1); expect(p.parts.playbook![0].body).toHaveLength(4000);
    expect(p.parts.shares).toEqual(['AAPL']); expect(Object.keys(p.parts).sort()).toEqual(['indicators', 'playbook', 'screener', 'shares', 'workspace']);
    expect(({} as any).a).toBeUndefined();
  });
  it('a library file leaves out bad packs and repeats, and says which', () => {
    const c = cleanLibrary({ packs: [ok, { ...ok }, { name: 'Broken' }, { ...ok, id: 'second-one' }] });
    expect(c.packs.map((p) => p.id)).toEqual(['my-pack', 'second-one']); expect(c.problems).toHaveLength(2); expect(c.problems[1]).toContain('Broken');
    expect(cleanLibrary('nonsense').packs).toEqual([]);
  });
});

describe('the shared shelf', () => {
  it('is only ever read from one place on GitHub', () => {
    expect(libraryUrl('')).toBe('https://raw.githubusercontent.com/robbierees/boobook/main/library/community.json');
    expect(libraryUrl('some-one/their.fork')).toBe('https://raw.githubusercontent.com/some-one/their.fork/main/library/community.json');
    for (const bad of ['https://evil.example/x', 'a/b/c', 'a/../b', 'a b/c', '/x', 'a/']) expect(() => libraryUrl(bad)).toThrow();
  });
  it('checks what comes back, keeps it for an hour, and survives GitHub being down', async () => {
    forgetLibrary();
    let asked = 0, status = 200;
    const fake = (async () => { asked++; return { ok: status === 200, status, text: async () => JSON.stringify({ packs: [ok, { junk: true }] }) }; }) as unknown as typeof fetch;
    const d = await communityPacks('', fake, 1000);
    expect(d.packs).toHaveLength(1); expect(d.packs[0].from).toBe('community'); expect(d.problems).toHaveLength(1); expect(d.repo).toBe('robbierees/boobook');
    await communityPacks('', fake, 2000); expect(asked).toBe(1);
    await communityPacks('', fake, 3000, true); expect(asked).toBe(2);
    forgetLibrary(); status = 404;
    const down = await communityPacks('me/fork', fake, 4000);
    expect(down.packs).toEqual([]); expect(down.problems[0]).toMatch(/no library\/community.json in me\/fork/);
    await expect(communityPacks('not a repo', fake)).rejects.toThrow();
  });
});
