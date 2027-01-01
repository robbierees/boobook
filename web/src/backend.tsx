// The normal app talks to its own server. The public try-it copy swaps this file for demo/backend.tsx
// (see vite.demo.config.ts), which runs the same app logic inside the browser on real public figures.
export interface DemoBackend {
  request(method: string, url: string, body?: unknown): Promise<unknown>;
  connect(deliver: (m: unknown) => void): void;
  subs(list: { symbol: string; tf: string }[]): void;
}
export const demo: DemoBackend | null = null;
/** True only in the public try-it copy, where there is no bot and no real account. */
export const IS_DEMO: boolean = false;
/** Widgets and ready-made screens the try-it site leaves out, the pairs it can show a real yield gap for, and the company it opens on. Nothing is left out of your own copy. */
export const NOT_OFFERED: ReadonlySet<string> = new Set();
export const YIELD_PAIRS: string[] | null = null;
export const FIRST_COMPANY: string | null = null;
export function DemoUi(): null { return null; }
/** On the try-it site: whether this market's prices are real there, and a tag on each chart that says so. */
export const realHere = (_symbol: string): boolean => false;
/** On the try-it site: true while the real prices there are still arriving. */
export const useRealUp = (): boolean => true;
export function PriceTag(_: { symbol: string }): null { return null; }
