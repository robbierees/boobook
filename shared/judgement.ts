// When the people who teach each strategy take its signal, and when they leave it. Every line was read on the page named beside it.
// `ours` is our own note, never the author's.
export interface CardSource { name: string; url: string }
/** What to look for, and which of the card's sources says it (0 = the first). */
export type CardLine = [text: string, source: number];
export interface JudgementCard { take: CardLine[]; leave: CardLine[]; sources: CardSource[]; /** what a published test of it found, good or bad */ tested?: CardLine; ours?: string }

const TRT = 'https://therighttrader.com/learn/';
const rt = (page: string, path: string): CardSource => ({ name: `The Right Trader, ${page}`, url: TRT + path });

export const CARDS: Record<string, JudgementCard> = {
  'order-block': {
    sources: [{ name: 'PatternsWizard, order blocks', url: 'https://patternswizard.com/order-block/' }],
    take: [['A close broke the last swing, and this is the last opposite candle before that break.', 0], ['Price is coming back to it for the first time.', 0], ['The move away left a fair value gap, or the move before it took out a nearby high or low. ICT traders look for both.', 0]],
    leave: [['The block is so small that costs eat much of the risk. This is worst on hourly charts.', 0], ['The stop has no room beyond the far edge.', 0], ['The block is the only reason. Treat it as a place, not a signal.', 0]],
    tested: ['646,651 order blocks: they held no more often than random zones of the same size at the same distance.', 0],
  },
  fvg: {
    sources: [{ name: 'ICT 2022 mentorship, episodes 2, 3 and 6', url: 'https://www.youtube.com/watch?v=Bkt8B3kLATQ' }],
    take: [['The weekly and daily charts give a direction and a target.', 0], ['An old high or low was taken first, then price turned and broke the last short-term swing with a strong candle.', 0], ['The gap sits between that extreme and the broken swing, in the upper half of the range for a sell or the lower half for a buy.', 0], ['It is between 8:30 and 11am New York, on a US index.', 0]],
    leave: [['No old high or low was taken first.', 0], ['The swing was only broken by a small wick, or by a slow drift.', 0], ['It is after noon New York.', 0], ['There is no gap in the right place. Then there is no trade.', 0]],
    ours: 'Ordinary gaps taken blindly won 32% at twice the risk on our year of prices, no better than a random time. Use find_ict_setups for his full sequence.',
  },
  sweep: {
    sources: [{ name: 'RoboForex, liquidity sweep', url: 'https://roboforex.com/blog/education/liquidity-sweep/' }],
    take: [['The level is one many people can see: turned price more than once, or the high or low of yesterday or a session.', 0], ['The candle closed back on the original side of the level.', 0], ['After that, a strong move the other way broke the nearest local high or low.', 0]],
    leave: [['Price has only poked through. It may be the start of a real breakout.', 0], ['Price settles beyond the level.', 0], ['The nearest target is closer than the stop, and there is no further one worth waiting for.', 0]],
    tested: ['1,504 wicks beyond a swing with the trend on 4-hour charts: 64% closed beyond the level within 10 candles anyway.', 0],
  },
  break: {
    sources: [{ name: 'Bitsgap, market structure', url: 'https://bitsgap.com/academy/indicators/market-structure' }],
    take: [['Highs and lows are already stepping the same way, so the break continues a trend.', 0], ['The candle closed beyond the swing, by a clear margin such as a tenth of the average daily range, or a second candle closed there too.', 0]],
    leave: [['Only a wick went through.', 0], ['Highs and lows keep repeating at the same levels. That is a range, with no structure to follow.', 0], ['It is the first break against the trend. That is a warning, not an entry by itself.', 0]],
  },
  'ema-pullback': {
    sources: [rt('EMA pullback', 'trading-strategies/ema-pullback-strategy')],
    take: [['The 20 average is on the right side of the 50 and has a real slope.', 0], ['Price dipped to the 20 and then closed back beyond it. The touch alone is not the entry.', 0], ['Support or resistance lines up with the dip.', 0]],
    leave: [['The average is flat. The page calls this the way the rule fails.', 0], ['Price closed through the 50 instead of turning, or the stop would sit beyond the 50.', 0], ['The market is so jumpy that a single candle always touches the average.', 0]],
  },
  'donchian-breakout': {
    sources: [rt('turtle trading', 'trading-strategies/turtle-trading')],
    take: [['Price has left its recent range, not just touched the edge.', 0], ['The last 20-day breakout in this market was not a winner. The Turtles skipped the next one after a win.', 0]],
    leave: [['The last 20-day breakout here was a winner.', 0], ['The market is in a range where breaks keep failing and reversing.', 0]],
    ours: 'Our rule does not apply the skip-after-a-winner rule by itself, so check the last breakout on the chart.',
  },
  'donchian-pullback': {
    sources: [{ name: 'Trading Strategy Guides, ETH 4-hour Donchian channel', url: 'https://it.tradingview.com/chart/ETHUSD/Mz2VrhAL-ETHUSD-4H-DONCHIAN-CHANNEL-STRAETEGY/' }, rt('Donchian channels', 'indicators/donchian-channels')],
    take: [['Price has been crawling along the outer band. The closer it hugs the band, the stronger the trend.', 0], ['This is the pullback to the middle band after that crawl.', 0]],
    leave: [['Price went through the middle band while it was supposed to be trending.', 0], ['Price keeps tagging both bands and failing. In a sideways market the middle line is only a midpoint.', 1]],
  },
  'london-breakout': {
    sources: [rt('London breakout', 'trading-strategies/london-breakout-strategy'), { name: "Trader's Second Brain, GBP/USD test", url: 'https://traderssecondbrain.com/strategies/london-breakout-gbpusd-asian-range' }],
    take: [['A 15-minute candle closed beyond the Asian range between 07:00 and 10:00 UTC.', 0], ['The range was between 0.25 and 0.80 of a normal day (daily ATR).', 0], ['It is the first break of the day.', 0]],
    leave: [['The Asian range was already huge, more than 0.80 of a normal day.', 0], ['The range was tiny, under 0.25 of a normal day, so the spread is most of it.', 0], ['Only a wick went through.', 0], ['The break came at 10:00 UTC or later.', 0], ['News is due. Both sides can break on a news day.', 0]],
    tested: ['GBP/USD, a similar rule over the last 3 years: 40% won and it lost money. A trend filter and a stop-size filter each added money in all 3 years.', 1],
  },
  'ny-opening-range': {
    sources: [rt('opening range breakout', 'trading-strategies/opening-range-breakout'), { name: 'QuantInsti, opening range breakout', url: 'https://www.quantinsti.com/articles/opening-range-breakout-strategy/' }],
    take: [['A liquid market in its main session, and the first side to break.', 0], ['Price stays beyond the range after the break.', 0]],
    leave: [['The opening range is wider than a normal range for that market.', 0], ['A big news release landed inside the opening range.', 0], ['It is a quiet day where price pokes the range and comes back.', 0], ['Price has closed back through the middle of the range.', 0]],
    tested: ['Nasdaq fund, 43 days: only the 5-minute range made money. The 15 and 30-minute ranges lost, and moving the dates by four days flipped the result.', 1],
  },
  'dual-thrust': {
    sources: [{ name: 'QuantConnect, Dual Thrust', url: 'https://www.quantconnect.com/research/15258/dual-thrust-trading-algorithm/p1' }],
    take: [['The market is trending, and the break goes with that trend.', 0]],
    leave: [['The market is very volatile without a trend. It then gives false buys and sells.', 0], ['The break goes against the trend. The page makes those harder to trigger.', 0]],
    tested: ['S&P 500 fund, 2004 to 2017, fixed settings: it lost for its risk, with a 41% fall along the way.', 0],
  },
  'connors-rsi2': {
    sources: [rt('RSI 2', 'trading-strategies/rsi-2-strategy')],
    take: [['Price is above the 200-day average for a buy, below it for a sell.', 0], ['It is a short dip in a larger trend, on an ordinary day.', 0], ['Stricter version: RSI(2) under 5 instead of 10.', 0]],
    leave: [['The 200-day average is flat and price is chopping through it.', 0], ['The drop is about real news, such as earnings or a policy shock.', 0], ['The market often gaps through stops.', 0]],
  },
  'bb-rsi': {
    sources: [rt('Bollinger bands and RSI', 'indicator-strategies/bollinger-bands-and-rsi-strategy')],
    take: [['Price closed outside the band, then closed back inside, and RSI crossed back through 30 or 70 with it.', 0], ['There is room to the middle band, which is the target.', 0]],
    leave: [['Price is walking along the band. That is a trend, not a turn.', 0], ['Only one of the two agrees. The page takes no trade, not a smaller one.', 0], ['The next candle opens back outside the band.', 0]],
  },
  'supertrend-flip': {
    sources: [rt('Supertrend', 'indicators/supertrend')],
    take: [['The flip agrees with the bigger trend, such as the side of the 50 average.', 0], ['Price has just broken out of a range.', 0], ['The candle closed clearly through the line.', 0]],
    leave: [['The market is sideways, so the colour keeps flipping back and forth.', 0], ['ADX is low.', 0], ['A buy is heading straight into a known ceiling.', 0], ['It flipped on a tiny candle.', 0]],
  },
  'macd-cross': {
    sources: [rt('MACD', 'indicators/macd')],
    take: [['Price is above a rising 200 average for a buy, or the daily trend is clearly up. Mirror for a sell.', 0], ['ADX is rising as it crosses.', 0], ['It comes with a break of the last swing, or while price holds a rising average.', 0]],
    leave: [['Price is in the middle of a range.', 0], ['ADX is low and falling.', 0], ['The last swing, where the stop goes, is far away. The page cuts the size.', 0]],
  },
  'ma-cross': {
    sources: [{ name: 'Bitsgap, EMA crossover', url: 'https://bitsgap.com/academy/indicators/ema-crossover-strategy' }],
    take: [['Price is above the 50 average for a buy, or the slow average is already rising.', 0], ['The cross held for one more close, or the two lines have a clear gap between them.', 0], ['The bigger chart has already crossed the same way.', 0]],
    leave: [['The two averages keep crossing back and forth. That is a range.', 0], ['The cross appeared inside a candle that has not closed.', 0]],
    tested: ['4-hour Bitcoin, Ethereum and Solana, late 2026: only 2 winners out of 17 or more trades on each.', 0],
  },
  'adx-di-cross': {
    sources: [rt('ADX settings', 'indicator-strategies/best-adx-settings')],
    take: [['ADX is above 25 and rising, with the right line on top.', 0]],
    leave: [['ADX is under 20.', 0], ['The cross is smaller than the spread.', 0], ['One wild candle is what lifted ADX.', 0], ['ADX is high but the other line is on top. That is a strong trend against you.', 0]],
    ours: 'Our rule fires from ADX 20 up, so between 20 and 25 it is weaker than this page wants.',
  },
  'engulfing-extreme': {
    sources: [{ name: 'VCP Scanner, bullish engulfing', url: 'https://vcpscanner.com/learn/bullish-engulfing-pattern' }],
    take: [['It comes after a decline, at a prior low, a rising average or a fresh multi-month low. Mirror for a sell.', 0], ['The second candle is big: at least half a normal day.', 0], ['Price then closes beyond the whole pattern. Many traders wait for that.', 0]],
    leave: [['There was no decline before it. The page says position matters most.', 0], ['It is not on any level others can see.', 0]],
  },
  'golden-cross': {
    sources: [rt('golden cross', 'indicators/golden-cross')],
    take: [['The 200 average is flat or already rising for a buy.', 0], ['It prints as price breaks out of a long range.', 0], ['Price pulls back to the 50 and closes back above it. This is the page’s second way in.', 0]],
    leave: [['The 200 average is still falling.', 0], ['The two averages are weaving in the middle of a range.', 0], ['A large part of the move is already behind you. This signal is late by design.', 0]],
  },
  'ichimoku-breakout': {
    sources: [rt('Ichimoku cloud', 'indicators/ichimoku-cloud')],
    take: [['Price closed clear of the cloud, with the fast line on the right side of the slow line.', 0], ['The lagging line is clear of price too.', 0]],
    leave: [['Price is sitting inside the cloud. The market has not chosen a side.', 0], ['The next candle closes back inside the cloud.', 0], ['A large part of the move is already over. The cloud is late by design.', 0]],
  },
  'inside-bar': {
    sources: [{ name: 'VCP Scanner, inside day', url: 'https://vcpscanner.com/learn/inside-day-candlestick-pattern' }],
    take: [['It is at a place that matters: a prior high after a rally, or a prior low after a decline.', 0], ['A candle closed out of the first day’s range.', 0]],
    leave: [['It is in the middle of a range, where the page says they mean little.', 0], ['Nothing has closed outside the first day yet. By itself it points neither way.', 0]],
    tested: ['They are common: about one day in nine on 132 stocks.', 0],
  },
  'keltner-breakout': {
    sources: [rt('Keltner channels', 'indicators/keltner-channels')],
    take: [['The middle average is rising for a buy, falling for a sell.', 0], ['The close outside the channel also breaks support or resistance.', 0]],
    leave: [['The middle average is flat and price keeps hitting both bands.', 0], ['The next candle closes back inside. In a range that is a fade, not a breakout.', 0]],
  },
  'psar-flip': {
    sources: [rt('Parabolic SAR', 'indicators/parabolic-sar')],
    take: [['Price is on the right side of the 50 average, or ADX is above 25.', 0], ['Price also breaks the last swing after the flip.', 0]],
    leave: [['Price is in a range. The dots are always in a trade, so they flip over and over.', 0], ['A long wick flipped it, not a close.', 0], ['The next candle closes straight back through the new dot.', 0]],
  },
  'squeeze-breakout': {
    sources: [rt('TTM squeeze', 'indicators/ttm-squeeze')],
    take: [['The squeeze lasted several candles before it let go.', 0], ['Momentum agrees with the direction.', 0], ['There is a level to break and a place for the stop.', 0]],
    leave: [['Price is in the middle of a range.', 0], ['Two squeezes in a row went nowhere. That is a range, not a trend.', 0], ['The first big candle has already gone, so the entry is late.', 0]],
  },
  'turtle-soup': {
    sources: [rt('turtle soup', 'trading-strategies/turtle-soup'), { name: 'StockCharts, turtle soup set-up', url: 'https://articles.stockcharts.com/article/articles-rrg-2018-06-combining-relative-rotation-graphs-and-the-turtle-soup-setup/' }],
    take: [['The old 20-day high or low is at least four days old. StockCharts marks this as important.', 1], ['Price closed back through that old level the same day.', 0]],
    leave: [['The old level was made in the last three days. That is a grind, not a trap.', 0], ['Price closed beyond the new high or low. The breakout is real.', 0], ['The day was wider than three normal days, so the stop is too far.', 0], ['News could gap price through the stop.', 0]],
  },
  nr7: {
    sources: [{ name: 'StockCharts ChartSchool, NR7', url: 'https://chartschool.stockcharts.com/table-of-contents/trading-strategies-and-models/trading-strategies/narrow-range-day-nr7' }],
    take: [['The break goes with the bigger trend. The page uses a trend tool because the pattern itself is neutral.', 0], ['In an uptrend, price has just dipped (short-term oversold). Mirror for a sell.', 0], ['The trade starts working straight away.', 0]],
    leave: [['Price does not carry on in the direction of the break. The page calls that the first warning.', 0], ['There is nothing but the narrow day. They are very frequent.', 0]],
  },
  'three-bar-pullback': {
    sources: [{ name: 'Trading Setups Review, three-bar pullback', url: 'https://www.tradingsetupsreview.com/improved-three-bar-pullback-pattern/' }],
    take: [['TRIX is clearly away from its signal line, not just touching it.', 0], ['The pullback did not reach the last swing low. Mirror for a sell.', 0]],
    leave: [['TRIX came very close to crossing. The page says a careful trader could skip it.', 0], ['The signal is inside a congestion zone.', 0], ['The three candles are gaining speed. It may be a new trend, not a pullback.', 0], ['Price and TRIX disagree.', 0]],
  },
  'prev-day-breakout': {
    sources: [{ name: 'JustWolves, previous day high and low', url: 'https://justwolvestrading.com/learn/breakout-trading/previous-day-high-low-breakouts' }],
    take: [['A candle closed beyond yesterday’s high or low, not just a poke.', 0], ['It broke early. In their test the first hour did better than later.', 0], ['The break held when price came back to the level.', 0]],
    leave: [['Price is back inside yesterday’s range. Get out quickly too.', 0], ['Today opened beyond the level, so it is already behind price.', 0], ['Price has already moved more than a normal day.', 0]],
    tested: ['Three years of the NIFTY 50: 44% closed back inside the same day, and it lost after costs. Trend and inside-day filters did not help.', 0],
  },
};
