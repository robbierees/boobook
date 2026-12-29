// Finds every indicator add-on file automatically. Adding a file to shared/indicators/plugins is
// all it takes for a new indicator to show up in the app.
import type { IndicatorPlugin } from '../../shared/indicators/api';

const mods = import.meta.glob('../../shared/indicators/plugins/*.ts', { eager: true }) as Record<string, { default: IndicatorPlugin }>;
export const PLUGINS: Record<string, IndicatorPlugin> = {};
for (const m of Object.values(mods)) if (m.default?.id) PLUGINS[m.default.id] = m.default;

// Strategy add-on files work the same way: a file in shared/strategies/plugins joins the Backtest window by itself.
import type { StrategyPlugin } from '../../shared/strategies/api';
import { registerStrategy } from '../../shared/engine/backtest';
const strat = import.meta.glob('../../shared/strategies/plugins/*.ts', { eager: true }) as Record<string, { default: StrategyPlugin }>;
for (const m of Object.values(strat)) if (m.default?.id) registerStrategy(m.default);
