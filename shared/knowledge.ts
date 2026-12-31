// The AI's built-in strategy library. General, widely taught trading methods described in plain words.
// Education only: these describe how a method reads a chart, not advice to trade. Your own strategies
// (added in the Playbook screen) are kept separately and take priority over these.
export interface KnowledgeEntry { id: string; title: string; category: string; summary: string; body: string }

const e = (id: string, category: string, title: string, summary: string, body: string): KnowledgeEntry => ({ id, category, title, summary, body: body.trim() });

export const KNOWLEDGE: KnowledgeEntry[] = [
  e('top-down', 'Foundations', 'Top-down analysis', 'Read the big picture first, then zoom in. Higher timeframes outrank lower ones.', `
Purpose: stop small-timeframe noise from overriding the bigger picture.
Steps:
1. Weekly and daily: which way is price trending (higher highs and higher lows = up; lower highs and lower lows = down; neither = range)? Where are the nearest major support and resistance zones?
2. 4-hour and 1-hour: is price moving toward or away from those zones? Is the smaller trend with or against the bigger one?
3. 15-minute and 5-minute: only used to time things near a level the higher timeframes already flagged.
Rules of thumb: a setup that agrees with the daily trend is stronger than one against it. A level seen on the weekly matters more than one seen only on the 15-minute. If timeframes disagree, say so; "mixed" is a valid reading.
What weakens it: price sitting in the middle of a range with no level nearby.`),

  e('market-structure', 'Foundations', 'Market structure (swings, break of structure, change of character)', 'Trend is defined by swing highs and lows. A break of the last swing against the trend is the first warning of a turn.', `
Uptrend: each swing high and swing low is higher than the one before. Downtrend: the reverse.
Break of structure (BOS): price closes beyond the most recent swing in the direction of the trend. It confirms the trend is continuing.
Change of character (CHoCH): price closes beyond the most recent swing AGAINST the trend (in an uptrend, a close below the last higher low). It is an early warning, not proof of reversal.
Checklist: use closed candles only; a wick through a swing is weaker evidence than a close through it; a swing is only confirmed once enough candles have formed after it.
Invalidation: a structural read is wrong when price closes back beyond the swing that defined it.`),

  e('support-resistance', 'Foundations', 'Support and resistance zones', 'Areas where price has turned several times. Treat them as bands, not exact lines.', `
What makes a zone strong: more separate touches, touches spread over time, sharp moves away from it, and visibility on a higher timeframe.
Role reversal: broken resistance often acts as support afterwards, and the reverse.
How a zone is used: price approaching a strong zone is a place to watch for either a rejection (wicks, a close back inside) or a clean break (a close well beyond, by a meaningful fraction of ATR).
Weakens it: many touches in quick succession (the zone is being worn down), or price sitting on it without bouncing.
Invalidation: a decisive close beyond the far side of the band.`),

  e('trend-rules', 'Trend following', 'Long-term trend following (breakout in, trailing stop out)', 'Get in only after a trend has proved itself, stay in until it actually ends, and accept many small losses for a few large wins.', `
Conditions:
- Best on daily and weekly charts. It does badly in sideways markets, so check the trend first.
- Trend filter: only look for buys while price is above its long average (for example the 200-candle average); below it, stand aside or only look for sells.
- Entry: a close through a wide band or a new high for many candles (a breakout that proves strength), not a guess at a bottom.
- Exit: a trailing stop that only moves in the trade's favour (a percentage under the highest close, a closer band, or a multiple of ATR). There is no profit target: the stop decides when the trend is over.
What to measure on the chart (indicators the user can switch on): trend-filter, band-breakout, percent-trail, ma-ribbon, linreg-trend, trend-score, and also supertrend, donchian, chandelier and adx.
How to report it: say whether the filter is up or down, whether a breakout trend is running and where its trailing stop sits, and the trend score. If the score is between 20 and 80, say plainly that there is no clear trend.
Invalidation: a close through the trailing stop, or a close back under the long average.
`),
  e('trend-pullback', 'Trend following', 'Trend pullback (buy the dip / sell the rally)', 'In a clear trend, wait for price to pull back to value (moving average, prior breakout level or trend line), then look for the trend to resume.', `
Conditions:
1. Clear trend on the higher timeframe (structure of higher highs/lows, price on the right side of a rising or falling EMA).
2. A pullback against the trend into an area of interest: the EMA, a previous breakout level, a trend line or a 38-62% retracement of the last leg.
3. Evidence the pullback is ending: a lower-timeframe break of structure back in the trend direction, or a strong close away from the area.
How the method frames risk: the idea is wrong beyond the pullback's extreme (the swing low in an uptrend). Targets are usually the prior high/low, then a measured extension.
Avoid when: the pullback is deeper than about two thirds of the last leg, the trend has already had many legs, or a major opposing zone is close overhead/underfoot.`),

  e('breakout-retest', 'Breakouts', 'Breakout and retest', 'Price closes through a well-tested level, comes back to test it from the other side, and holds.', `
Conditions:
1. A level or range edge with several touches.
2. A decisive close beyond it (not just a wick), ideally with a wider-than-average candle.
3. A return to the level that holds: wicks into it but closes stay on the breakout side.
How the method frames risk: wrong if price closes back inside the old range. First target is commonly the height of the range projected from the breakout point.
False-break warning signs: the breakout candle closes back inside, the break happens into a higher-timeframe zone, or it happens in thin hours.
Note: not every breakout retests. No retest means this method has no setup; that is fine.`),

  e('range-trading', 'Ranges', 'Range trading (mean reversion)', 'When price is stuck between a clear floor and ceiling, moves from one edge tend to travel back toward the other.', `
Conditions: at least two touches of each edge, a flat-ish higher timeframe, and no strong trend pressing on one side.
The method: interest only near the edges, never in the middle third. Look for rejection at the edge (wick through, close back inside).
Risk framing: wrong on a decisive close outside the range. Typical objective is the midpoint, then the opposite edge.
Avoid when: each bounce is getting weaker (lower highs pressing into support, or higher lows pressing into resistance). That squeeze usually ends in a breakout.`),

  e('liquidity-sweep', 'Smart-money concepts (ICT)', 'Liquidity sweep / stop hunt', 'Price pokes just beyond an obvious high or low, where stop orders cluster, then reverses back inside.', `
Where liquidity sits: equal highs/lows, the previous day's and week's high and low, the Asian session range, obvious swing points.
The pattern: a wick beyond the level followed by a close back inside it. Stronger when it happens at a higher-timeframe zone and is followed by a break of structure the other way on a lower timeframe.
Risk framing: the idea is wrong beyond the extreme of the sweep wick. Objectives are usually the opposing liquidity (the other side of the range).
Caution: a level being taken is not a reversal on its own. Without the close back inside and a structure shift, it may simply be a breakout.`),

  e('fair-value-gap', 'Smart-money concepts (ICT)', 'Fair value gap (imbalance)', 'A three-candle move so fast that the first and third candles do not overlap, leaving a gap price often revisits.', `
Definition: in an up-move, the low of candle 3 is above the high of candle 1; the space between is the gap. Reverse for a down-move.
How it is used: after a strong move that breaks structure, a return into the gap is watched as an area for the move to resume. The midpoint of the gap is a common reference.
Stronger when: the gap formed during a break of structure, sits inside a higher-timeframe zone, and has not been revisited yet.
Invalidation: a close right through the far side of the gap.
ICT's own model (from his free 2022 Mentorship on YouTube, episodes 2, 3 and 6), in order. If a step is missing there is no trade:
1. Direction: decide whether the weekly candle is likely to grow up or down, then find on the daily chart the old high or low price is heading for.
2. On the 15-minute chart mark a clear old high (for a sell) or low (for a buy). The highs and lows of London (2 to 5am New York), New York (7 to 10am) and Asia (7 to 9pm) count.
3. Time: 8:30 to 11am New York, noon at the latest. He teaches it on US index futures (Nasdaq and S&P).
4. Price runs past that old high or low and takes the stops there.
5. Structure shift: price turns quickly and breaks the last short-term swing made before the run, ideally with a strong candle closing beyond it. A small wick through it, or a slow drift, does not convince him.
To look for this sequence, call find_ict_setups.
6. The gap must sit between the extreme of the run and that broken swing. He looks for it on the 5, 4, 3, 2 then 1-minute chart. No gap there means no trade.
7. For a sell the gap should be in the upper half (premium) of the range being traded, for a buy the lower half (discount).
Entry: a limit order at the near edge of the gap (the third candle's high for a sell, its low for a buy). Stop: beyond candle 1 or candle 2. First target: an opposite gap or swing past the middle of the range. Last target: the old low or high on the other side.
His dated example: Nasdaq, 3 February 2022. The 15-minute high was taken at 10:30am New York, price broke the short-term low, and he sold the 1-minute gap at 14,792.50 on futures, with exits at 14,675 and 14,647. This app finds the same gap.
What testing says (60 markets, a year of 15-minute candles, December 2026): ordinary gaps taken blindly won 32% at a target of twice the risk, no better than a random time. Sweep, shift and first gap together, on 15-minute candles, also won 32%. That is NOT a full test of his model, because he enters on 1 to 5-minute candles. So: an ordinary gap is no reason to trade; his full sequence is the one worth reading, unproven here; and keep the spread small next to the stop.
In this app (rules checked against published references on 28/12/2026): a gap needs candle 1 and candle 3 not to overlap, the middle candle to close beyond candle 1, and the middle candle to be a real displacement candle (a big body, not mostly wick). The box runs from candle 1's wick to candle 3's wick; its halfway line is the "consequent encroachment". Once price trades back into it the gap is "tested" and weaker; a close right through ends it, and it can then be re-read the other way round as an "inversion" gap. The measuring engine reports live gaps as type "fvg" in read_measures.`),

  e('order-block', 'Smart-money concepts (ICT)', 'Order block', 'The last opposite-coloured candle before a strong move that breaks structure. Price often reacts when it returns there.', `
Bullish order block: the last down candle before an up-move that breaks a swing high. Bearish: the last up candle before a down-move that breaks a swing low.
Quality checklist: the move away broke structure; it left a fair value gap; the block sits at a discount (lower half of the range) for longs or a premium (upper half) for shorts; it has not been revisited.
Risk framing: wrong on a close beyond the far side of the block.
Caution: charts are full of candidate blocks. Without a structure break and higher-timeframe agreement they are just candles.
In this app (rules checked against published references on 28/12/2026): find the displacement first, then step back to the last opposite candle (a run of them is one zone), boxed high to low; its halfway line is the "mean threshold". The engine requires the move to close beyond a confirmed swing and to contain a big-bodied candle. A fair value gap in the move and a sweep of a nearby swing just before are grading factors that raise the score. Once price trades back in, the block is "mitigated" and weaker; a close right through ends it, and it can then be re-read the other way round as a "breaker". Live blocks are type "order-block" in read_measures.`),

  e('premium-discount', 'Smart-money concepts (ICT)', 'Premium and discount, optimal trade entry', 'Split the current swing range in half. The method prefers buying in the lower half and selling in the upper half; the 62-79% retracement is the "optimal" zone.', `
Take the most recent significant swing low and swing high. Above the 50% line is premium, below is discount.
In an uptrend the method only looks for longs after a pullback into discount; in a downtrend, shorts after a rally into premium.
Optimal trade entry: the 62% to 79% retracement band of the leg, especially where it overlaps an order block or fair value gap.
Invalidation: beyond the start of the leg (the 100% level).`),

  e('ict-forex', 'Smart-money concepts (ICT)', 'ICT forex day model (Asian range, Judas swing, London and New York)', 'How ICT himself trades currency pairs: a false move at the London open, then the real move of the day. Clock times are New York.', `
From his own videos: London Killzone, Judas Swing, Asian Range, New York Killzone, When To Avoid The London Session, and his live GBPUSD trade. To see that trade, call see_strategy_example with the id ict-forex.
Pairs: he uses the ones with the US dollar in them, mainly EURUSD and GBPUSD in London.
Other markets: the same steps can be read on any market (find_ict_setups takes any). The clock times here are his for currency pairs; the US indices are 8:30 to 11am. For anything else we hold no documented hours, so do not call a time his.
1. Direction first, from the daily and weekly charts. Everything below is only taken that way. No clear direction, no trade.
2. Asian range: the high and low from 7pm to midnight New York. He wants it tight. Over 40 pips he is wary or stays out.
3. Mark the opening price at midnight New York.
4. Judas swing, midnight to 5am: when bearish, price first dips under the Asian range, then runs above its high and above the midnight price. That run is the false move and he sells into it. When bullish it is the mirror: a pop above, then a drop under the range low and the midnight price, and he buys there.
5. London window 2am to 5am, New York window 7am to 9am. New York usually continues London's move: price pulls back 62% to 79% of the London leg (70.5% is the middle) and goes again. He avoids new trades from 5am to 7am.
6. Stop: about 35 to 40 pips from a limit order at the range edge, or beyond the high or low just made. He takes part of the profit early, and aims for 50 to 75 pips in a week, not a day.
He stays out of London: the day after a range more than twice the five-day average; in the same direction after three daily closes in a row that way; after a wild Fed day; on jobs-report Friday; before a holiday; when several big news items are due for the pair; and when price has already trended since 8pm.
His dated live trade: GBPUSD, 21 February 2025. The Asian high at 1.26745 was taken at 2am, price dropped hard through the earlier low, and he sold as it came back into the 1-minute gap left at 2am (this app's finder: 1.26608 to 1.26681). Target: the older 5-minute gap at 1.26454 to 1.26483, which was reached.
Also checked: AUDUSD, 27 October 2017. Low at 8:30am, high after it, and the pull-back into the 62% zone at 10am before the rally.
What testing says (28 pairs, one year to December 2026, taken by code every time with a 35-pip stop and a 70-pip target): no better than the same trade at an ordinary time, with or without his filters. London made the day's high or low on 22% of days, and chance alone gives 21%. The code took direction from a simple daily trend, which is not his reading of the chart. So the time of day or the false move is never a reason by itself: say what the bigger charts show, and pass if it is not clear.`),

  e('sessions', 'Timing', 'Sessions and time of day', 'Markets behave differently by session. Opens bring volume and direction; the middle of a session is often quiet.', `
For AUS200: the ASX cash session is 10:00-16:00 Sydney time. The first hour often sets the day's range edges; a break of the first-hour range is a classic intraday signal. Overnight, the index mostly follows US markets.
General pattern (Brisbane time, approximate, shifts with daylight saving): Asia morning, London open late afternoon, New York open late evening. The London and New York opens are where most intraday direction is set for US and European indices.
Uses: prefer setups that trigger near a session open; be sceptical of breakouts in thin hours; note the previous session's high and low as liquidity.
Holidays and half-days have thin trade and unreliable signals.`),

  e('opening-range', 'Timing', 'Opening range breakout and first-hour range', 'Mark the high and low of the first part of the cash session. A break and hold outside it often sets the day\'s direction.', `
Setup: after the first hour (or first 15-30 minutes) closes, mark its high and low.
Continuation: a close outside the range in the direction of the daily trend, ideally with a retest of the range edge that holds.
Failure (fade): a poke outside that closes back inside points toward the other edge.
Risk framing: wrong on a close back inside the range (for a breakout) or beyond the wick extreme (for a fade). Common objective: the range height projected from the edge, then the previous day's high/low.
This app's "First hour range" and "Opening gap" indicators draw these levels at each market's own open (its exchange for share indices, London for currencies, metals and energy, midnight UTC for crypto).`),

  e('vwap', 'Indicators', 'VWAP (volume-weighted average price)', 'The session\'s average price weighted by volume. Above it buyers are in control for the day; below it, sellers.', `
Uses: a trend-day filter (price holding one side of VWAP all session), a pullback reference in an intraday trend, and a mean-reversion magnet on range days.
Caution for this app: index CFDs have no true volume, so the VWAP here uses tick volume. Treat it as a guide, not a precise level.`),

  e('ema', 'Indicators', 'Moving averages (EMA)', 'A smoothed trend line. Slope shows direction; price pulling back to it in a trend is a common area of interest.', `
Reading: rising EMA with price above = uptrend; flat EMA with price crossing back and forth = range (ignore the EMA).
Multi-timeframe: the 15-minute and 60-minute EMAs shown on other timeframes give a quick view of whether the short-term and medium-term trends agree.
Caution: averages lag. They describe what has happened; they do not predict turns.`),

  e('rsi-atr', 'Indicators', 'RSI and ATR', 'RSI measures momentum; ATR measures how far price typically moves. ATR is the yardstick for "how far is far".', `
RSI: above 70 or below 30 shows strong momentum, not an automatic reversal. Divergence (price makes a new high but RSI does not) is a warning the move is tiring, most useful at a higher-timeframe level.
ATR: the average candle range. Used to judge whether a break is decisive (a good fraction of ATR beyond the level), to scale stop distances so normal noise does not hit them, and to compare volatility between markets.`),

  e('patterns', 'Patterns', 'Classic chart patterns', 'Double tops/bottoms, head and shoulders, triangles, flags and wedges. Each has a trigger line and a measured objective.', `
Double top/bottom: two failures at the same level; confirmed only on a close beyond the middle swing (the neckline). Objective: the pattern's height projected from the neckline.
Head and shoulders: three peaks with the middle highest; confirmed on a close through the neckline.
Triangle / wedge: converging lines; direction is unknown until a close outside. A rising wedge in an uptrend leans bearish; a falling wedge in a downtrend leans bullish.
Flag: a sharp move, then a small channel against it; continuation is the base case. Objective: the flagpole length projected from the breakout.
All of them: unconfirmed patterns are only possibilities. Invalidation is a close back beyond the pattern's extreme.`),

  e('risk', 'Risk and discipline', 'Risk management basics', 'Position size comes from the stop distance, not the other way round. Small, consistent risk per idea keeps a losing run survivable.', `
Core ideas:
- Decide where the idea is wrong (the invalidation level) BEFORE thinking about size or target.
- Risk a small fixed fraction of the account per idea (commonly quoted: 0.5-1%). Size = amount risked / distance to the stop.
- Reward-to-risk: compare the distance to a realistic objective with the distance to the invalidation. Below about 1.5 to 1, the setup needs a very high hit rate to be worth it.
- Correlation: AUS200, US500, JPN225 and HK50 often move together; several positions in the same direction are closer to one big position.
- Set a daily loss limit and stop for the day when it is hit.
This is general education. The app is view-only and the AI does not tell you to place trades.`),

  e('journal', 'Risk and discipline', 'Checklist before acting on any setup', 'A short list that catches most avoidable mistakes.', `
1. Does the higher timeframe agree, or at least not disagree?
2. Is price at a level that matters, or in the middle of nowhere?
3. Is there a clear invalidation level, and is the distance to it sensible compared with ATR?
4. Is there room to the next opposing zone (at least 1.5 times the risk)?
5. Is a session open, major news release or holiday about to distort things?
6. Would this still look good if the chart were flipped upside down? (A check against bias.)
If any answer is "no" or "not sure", the honest reading is "no clear setup".`),
];
