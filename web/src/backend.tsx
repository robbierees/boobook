// The normal app talks to its own server. The public try-it copy swaps this file for demo/backend.tsx
// (see vite.demo.config.ts), which runs the same app logic inside the browser on fake prices.
export interface DemoBackend {
  request(method: string, url: string, body?: unknown): Promise<unknown>;
  connect(deliver: (m: unknown) => void): void;
  subs(list: { symbol: string; tf: string }[]): void;
}
export const demo: DemoBackend | null = null;
/** True only in the public try-it copy, where there is no bot and no real account. */
export const IS_DEMO: boolean = false;
export function DemoUi(): null { return null; }
/** On the try-it site: whether this market's prices are real there, and a tag on each chart that says so. */
export const realHere = (_symbol: string): boolean => false;
/** On the try-it site: true while the real prices there are still arriving. */
export const useRealUp = (): boolean => true;
export function PriceTag(_: { symbol: string }): null { return null; }
