// One catalogue of everything in the library: every indicator add-on and every strategy, each with a plain card
// (what it is, what it shows, its settings or its exact rule). The AI reads this, so anything added later as an
// add-on file is available to it with no extra wiring.
import type { IndicatorOutput, IndicatorPlugin } from './indicators/api';
import { IND_INFO } from './indicators/info';
import { STRATEGY_REFS, type Reference } from './references';
import { CARDS } from './judgement';

export interface CatalogueItem {
  kind: 'indicator' | 'strategy';
  id: string; name: string; group: string; about: string;
  /** Indicators: the settings that can be changed. */
  settings?: { key: string; label: string; default: number | string | boolean; options?: string[]; min?: number; max?: number }[];
  /** Strategies: the exact rule. */
  rule?: string;
  /** Strategies: the published page the rule came from, and how ours did on its example. */
  reference?: Reference;
  /** Strategies: when the people who teach it take the signal, and when they leave it. */
  judgement?: ReturnType<typeof cardForAi>;
}
/** The card in plain lines, each with the page that says it. */
export function cardForAi(id: string) {
  const c = Object.hasOwn(CARDS, id) ? CARDS[id] : undefined; if (!c) return undefined;
  const say = ([t, s]: [string, number]) => (c.sources.length > 1 ? `${t} (${c.sources[s].name})` : t);
  return { take_it_when: c.take.map(say), leave_it_when: c.leave.map(say), ...(c.tested ? { a_published_test_found: say(c.tested) } : {}), ...(c.ours ? { our_note: c.ours } : {}), sources: c.sources.map((s) => s.url) };
}

export function indicatorCard(p: IndicatorPlugin): CatalogueItem {
  return {
    kind: 'indicator', id: p.id, name: p.name, group: IND_INFO[p.id]?.[0] || p.group || 'Other', about: IND_INFO[p.id]?.[1] || p.about || '',
    settings: p.params.filter((d) => d.type !== 'color').map((d) => ({ key: d.key, label: d.label, default: d.default, ...(d.options ? { options: d.options } : {}), ...(d.min != null ? { min: d.min } : {}), ...(d.max != null ? { max: d.max } : {}) })),
  };
}
export function strategyCard(s: { id: string; name: string; rule: string; group?: string; about?: string }): CatalogueItem {
  return { kind: 'strategy', id: s.id, name: s.name, group: s.group || 'Built in', about: s.about || '', rule: s.rule, ...(STRATEGY_REFS[s.id] ? { reference: STRATEGY_REFS[s.id] } : {}), ...(Object.hasOwn(CARDS, s.id) ? { judgement: cardForAi(s.id) } : {}) };
}

/** Find items by words in the id, name, heading or description. Every word must be there. No words = everything. */
export function searchCatalogue(items: CatalogueItem[], search = '', kind?: string): CatalogueItem[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((x) => (!kind || x.kind === kind) && words.every((w) => `${x.id} ${x.name} ${x.group} ${x.about} ${x.rule || ''}`.toLowerCase().includes(w)));
}

const r = (v: number) => (Math.abs(v) >= 100 ? Math.round(v * 100) / 100 : Number(v.toPrecision(6)));
/**
 * An indicator's output boiled down to numbers an AI can read: the last few values of each line, and the latest
 * levels, zones, marks and drawn lines. `closedUntil` drops anything stamped after the last closed candle.
 */
export function readableOutput(out: IndicatorOutput, last: number, time: (t: number) => string | number): Record<string, unknown> {
  const res: Record<string, unknown> = {};
  const lines = new Map<string, { time: number; value: number; note?: string }[]>(); // a line split into stretches is one line to a reader
  for (const l of out.lines || []) { const k = l.title || l.name; lines.set(k, [...(lines.get(k) || []), ...l.points]); }
  if (lines.size) res.lines = [...lines].slice(0, 12).map(([name, pts]) => ({ name, values: pts.filter((p) => Number.isFinite(p.value)).sort((a, b) => a.time - b.time).slice(-last).map((p) => ({ t: time(p.time), v: r(p.value), ...(p.note ? { note: p.note } : {}) })) }));
  if (out.guides?.length) res.guide_levels = out.guides;
  if (out.levels?.length) res.levels = out.levels.slice(-12).map((l) => ({ label: l.label, price: r(l.price), from: time(l.from) }));
  if (out.boxes?.length) res.zones = out.boxes.slice(-10).map((b) => ({ label: b.label, top: r(b.top), bottom: r(b.bottom), from: time(b.from), ...(b.to != null ? { to: time(b.to) } : { still_open: true }), ...(b.faded ? { already_tested: true } : {}) }));
  if (out.marks?.length) res.marks = out.marks.slice(-10).map((m) => ({ text: m.text, at: time(m.time), price: r(m.price) }));
  if (out.segments?.length) res.drawn_lines = out.segments.slice(-8).map((s) => ({ label: s.label, from: { t: time(s.from.time), price: r(s.from.price) }, to: { t: time(s.to.time), price: r(s.to.price) } }));
  if (!Object.keys(res).length) res.nothing = 'This indicator has nothing to show on these candles.';
  return res;
}
