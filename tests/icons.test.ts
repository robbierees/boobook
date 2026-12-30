import { describe, expect, it } from 'vitest';
import { FLAGS, iconFor } from '../shared/icons';

describe('market icons', () => {
  it('gives every index at the broker its own country', () => {
    const want: Record<string, string> = { AUS200: 'AU', CA60: 'CA', CHINAH: 'HK', CN50: 'CN', EURX: 'EU', EUSTX50: 'EU', FRA40: 'FR', GER40: 'DE', HK50: 'HK', HSTECH: 'HK', JPN225: 'JP', JPYX: 'JP', 'KR200-PERP': 'KR', NAS100: 'US', 'NAS100-PERP': 'US', NETH25: 'NL', SPA35: 'ES', SWI20: 'CH', TWN: 'TW', UK100: 'GB', US2000: 'US', US30: 'US', US400: 'US', US500: 'US', USDX: 'US', 'USDX-F': 'US', VIX: 'US' };
    for (const [n, a] of Object.entries(want)) expect([n, iconFor(n, 'index')]).toEqual([n, { kind: 'flag', a }]);
    expect(iconFor('SCI25', 'Singapore 25 Index')).toEqual({ kind: 'flag', a: 'SG' });
  });
  it('gives a currency pair both flags, base first, and can draw every one', () => {
    expect(iconFor('AUDJPY')).toEqual({ kind: 'pair', a: 'AU', b: 'JP' });
    for (const c of 'AUD CAD CHF DKK HUF JPY NOK NZD PLN SGD MXN SEK EUR CNH CZK GBP ILS TRY ZAR HKD THB'.split(' ')) { const x = iconFor(`USD${c}`) as any; expect(x.kind).toBe('pair'); expect(FLAGS).toContain(x.b); expect(x.b).not.toBe('US'); }
  });
  it('tells the metals, energy, crops and coins apart', () => {
    const t = (n: string, d = '') => { const x = iconFor(n, d) as any; return `${x.kind} ${x.text ?? ''}`.trim(); };
    expect(['XAUUSD', 'XAGAUD', 'XPTUSD', 'XPDUSD', 'Copper', 'GOLD-PERP', 'Aluminium'].map((n) => t(n))).toEqual(['metal Au', 'metal Ag', 'metal Pt', 'metal Pd', 'metal Cu', 'metal Au', 'metal Al']);
    expect(['SpotCrude', 'Brent-F', 'Gasoline', 'NatGas', 'Corn', 'BTCUSD', 'ETHAUD', 'XRPUSD'].map((n) => t(n))).toEqual(['oil', 'oil', 'oil', 'gas', 'crop', 'coin ₿', 'coin Ξ', 'coin XRP']);
  });
  it('gives a share its letters and its exchange, and the same look every time', () => {
    expect(iconFor('BHP.AU', 'BHP Group')).toMatchObject({ kind: 'share', text: 'BH', a: 'AU' }); expect(iconFor('$BHP.AX')).toMatchObject({ text: 'BH', a: 'AU' }); expect(iconFor('$AAPL')).toMatchObject({ text: 'AA', a: 'US' });
    expect(iconFor('0700.HK', 'Tencent Holdings')).toMatchObject({ text: 'TE', a: 'HK' }); expect(iconFor('VOD.GB')).toMatchObject({ a: 'GB' });
    expect(iconFor('AAPL.US-24')).toEqual(iconFor('AAPL.US')); expect(iconFor('')).toMatchObject({ kind: 'share' });
  });
});
