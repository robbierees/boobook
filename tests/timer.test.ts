import { describe, expect, it } from 'vitest';
import { candleCloses, crossLabel, timeLeft } from '../shared/timer';
import type { Tf } from '../shared/types';

const at = (s: string) => Date.parse(`2026-${s}:00Z`) / 1000, iso = (t: number) => new Date(t * 1000).toISOString().slice(5, 16);
const NOW = at('12-31T01:55'); // Thursday
describe('time left on the candle', () => {
  it.each<[Tf, string, string]>([ // start of the newest candle, as the broker gives them, and when the one forming now closes
    ['1m', '12-31T01:54', '12-31T01:56'], ['5m', '12-31T01:55', '12-31T02:00'], ['15m', '12-31T01:45', '12-31T02:00'], ['30m', '12-31T01:30', '12-31T02:00'],
    ['1h', '12-31T00:00', '12-31T02:00'], ['2h', '12-31T00:00', '12-31T02:00'], ['4h', '12-30T18:00', '12-31T02:00'], ['D', '12-29T22:00', '12-31T22:00'],
    ['W', '12-20T22:00', '01-01T22:00'], ['M', '10-31T21:00', '12-31T22:00'],
  ])('%s', (tf, last, end) => { expect(iso(candleCloses(at(last), tf, NOW, 'AUS200'))).toBe(end); });
  it('a week runs to Sunday for crypto, and for anything still trading on Saturday', () => {
    expect(iso(candleCloses(at('12-27T22:00'), 'W', NOW, 'BTCUSD'))).toBe('01-03T22:00');
    expect(iso(candleCloses(at('12-20T22:00'), 'W', at('12-26T10:00'), 'AUS200'))).toBe('12-27T22:00');
  });
  it('starts again the moment a candle closes', () => {
    expect(candleCloses(at('12-31T01:45'), '15m', at('12-31T02:00'), 'AUS200') - at('12-31T02:00')).toBe(900);
  });
  it('sits under the crosshair, above it at the foot of the chart, and never on the current price', () => {
    expect(crossLabel(100, 300, 500)).toBe(120); expect(crossLabel(490, 300, 500)).toBe(470);
    expect([270, 280, 300, 319].map((c) => crossLabel(c, 300, 500))).toEqual([undefined, undefined, undefined, undefined]);
    expect(crossLabel(260, 300, 500)).toBe(280); expect(crossLabel(320, 300, 500)).toBe(340);
  });
  it('is written short', () => {
    expect([0, 7, 247, 3599.2, 3600, 9069, 86399, 86400, 309600].map(timeLeft)).toEqual(['0:00', '0:07', '4:07', '1:00:00', '1:00:00', '2:31:09', '23:59:59', '1d 0h', '3d 14h']);
  });
});
