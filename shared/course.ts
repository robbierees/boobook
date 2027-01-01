// The beginners' course: the lessons, the word list, and the sums behind each exercise. No screen code.
// The charts are real prices: see shared/coursescenes.ts. Facts about Australian rules and losses name their source.
// It teaches how trading works and how people get hurt. It never says what to buy or sell.
import type { Candle } from './types';

export type PlayId = 'leverage' | 'candle' | 'trend' | 'floor' | 'spread' | 'orders' | 'stop' | 'gap' | 'hold' | 'size' | 'streak' | 'edge' | 'wait' | 'scam' | 'trade' | 'ready' | 'kind' | 'mind' | 'ride' | 'grow' | 'mix' | 'plan' | 'average' | 'rsi' | 'macd' | 'atr' | 'volume' | 'width' | 'cutoff' | 'flags' | 'rung' | 'runway';
export interface Choice { t: string; ok?: boolean; /** why it is right or wrong */ why: string }
export type Step =
  | { kind: 'say'; /** the chart or table with the words: see web/src/LearnFigures.tsx */ pic: string; h: string; text: string[]; source?: { name: string; url: string } }
  | { kind: 'play'; h: string; text: string[]; play: PlayId; /** what to do before moving on */ task: string; /** said once it is done */ well: string }
  | { kind: 'ask'; h: string; choices: Choice[] };
export type Part = 'Before you start' | 'Reading a chart' | 'Indicators' | 'Managing a trade' | 'Trends and investing' | 'Mining shares' | 'Before real money';
export interface Lesson { id: string; part: Part; name: string; about: string; mins: number; steps: Step[]; /** the one thing to remember */ keep: string }

const CFD_PAGE = { name: 'Moneysmart (ASIC): contracts for difference', url: 'https://moneysmart.gov.au/complex-investment-products/contracts-for-difference-cfds' };
const SHARE_PAGE = { name: 'Moneysmart (ASIC): how to buy and sell shares', url: 'https://moneysmart.gov.au/shares/how-to-buy-and-sell-shares' };
const SPREAD_PAGE = { name: 'Moneysmart (ASIC): diversification', url: 'https://moneysmart.gov.au/how-to-invest/diversification' };
const school = (name: string, path: string) => ({ name: `StockCharts ChartSchool: ${name}`, url: `https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/${path}` });

export const LESSONS: Lesson[] = [
  { id: 'danger', part: 'Before you start', name: 'What trading is, and the risk', about: 'CFDs, borrowed money and how often people lose', mins: 4, keep: 'Borrowed money makes small moves big. Use as little of it as you can.', steps: [
    { kind: 'say', pic: 'deal', h: 'You are trading the change in a price', text: ['Most brokers offer gold, currencies and share indexes as CFDs, short for contracts for difference. You do not own the thing itself. You and the broker swap the difference between the price when you start and the price when you finish.', 'If price goes your way you are paid the difference. If it goes against you, you pay it.'] },
    { kind: 'say', pic: 'lost', h: 'Most people lose money on them', text: ['Australia’s regulator, ASIC, studied real accounts for the 2023 to 2024 financial year. At least 68% of ordinary clients trading CFDs lost money.', 'So learn first, practise with pretend money, and keep every loss small.'], source: CFD_PAGE },
    { kind: 'play', play: 'leverage', h: 'What borrowed money does', text: ['You put in $1,000 and the broker lets you control a bigger trade. That is leverage. At 10 times, your $1,000 controls $10,000.'], task: 'Find a setting where price falls only 2% but you lose more than half your money.', well: 'Many markets move 2% in an ordinary week, and some in an ordinary day. With enough leverage that takes most of what you put in.' },
    { kind: 'ask', h: 'Your broker offers you 30 times leverage. What does that mean?', choices: [
      { t: 'You should use all of it', why: 'It is the most you are allowed, not what you should use.' },
      { t: 'It is a limit. You choose how little of it to use', ok: true, why: 'Right. In Australia 30 times is the most an ordinary client can be offered, and only on the main currency pairs. Careful traders use far less.' },
      { t: 'You will make 30 times more money', why: 'It makes losses 30 times bigger too. It does not make you right more often.' } ] } ] },

  { id: 'scam', part: 'Before you start', name: 'Scams and fake brokers', about: 'What to check before you send anyone money', mins: 4, keep: 'Check the licence yourself, and never let anyone rush you.', steps: [
    { kind: 'say', pic: 'scam', h: 'New traders are a target', text: ['Investment scams took more than $837 million from Australians in 2025, according to the National Anti-Scam Centre. Fake trading platforms are one of the methods.', 'Before sending money to a broker, look it up on ASIC’s Professional Registers and the Moneysmart investor alert list. Type the address in yourself.', 'A licence does not protect you from bad trades. It means there are rules, and somewhere to complain.'], source: { name: 'Moneysmart (ASIC): check before you invest', url: 'https://moneysmart.gov.au/check-and-report-scams/check-before-you-invest' } },
    { kind: 'play', play: 'scam', h: 'Warning sign, or fine?', text: ['Five things you might really see.'], task: 'Sort all five.', well: 'Pressure, promises and secrecy are the main three. If you see one, close the page.' },
    { kind: 'ask', h: 'Someone online shows big profits and sells their trading signals. What do you know for sure?', choices: [
      { t: 'They are a good trader', why: 'Screenshots are easy to fake, and few people post their losses.' },
      { t: 'They make money selling signals', ok: true, why: 'Right. That is the only part you can be sure of.' },
      { t: 'You will get the same results', why: 'Even honest past results do not promise future ones.' } ] } ] },

  { id: 'you', part: 'Before you start', name: 'What type of trader are you?', about: 'Eight questions about your time, patience and habits', mins: 4, keep: 'Pick the way that fits your life and your nerves, not the one that looks exciting.', steps: [
    { kind: 'say', pic: 'kinds', h: 'Four ways to take part', text: ['Investor: owns things for years and looks about once a month.', 'Trend follower: joins a market that is already moving and stays for weeks or months. Wrong often, in small amounts.', 'Swing trader: holds for days or weeks and checks once or twice a day.', 'Day trader: in and out the same day, at the screen for hours. The hardest of the four.'] },
    { kind: 'say', pic: 'living', h: 'Your temperament decides which one you can keep doing', text: ['A plan only works if you can follow it. Someone who hates waiting will abandon a slow plan. Someone who freezes under pressure will struggle with a fast one.', 'Many beginners choose day trading. A study of people who kept day trading Brazilian index futures found about 1 in 100 earned more than the minimum wage.'], source: { name: 'Chague, De-Losso and Giovannetti: Day Trading for a Living?', url: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=3423101' } },
    { kind: 'play', play: 'kind', h: 'Answer as you are', text: ['There are no wrong answers. This is a starting point, not a scientific test, and it knows nothing about your money.'], task: 'Answer all eight questions.', well: 'Treat this as a first guess and take it again after you have practised. It often changes.' },
    { kind: 'ask', h: 'You have a full-time job and hate checking your phone. Which way is likely to suit you worst?', choices: [
      { t: 'Long-term investing', why: 'That needs the least watching of all.' },
      { t: 'Trend following on daily charts', why: 'That can be done in a few minutes once the day has finished.' },
      { t: 'Day trading', ok: true, why: 'Right. It needs hours of attention while the market is open.' } ] } ] },

  { id: 'mind', part: 'Before you start', name: 'Trading psychology', about: 'Fear, hope, and why people hold on to losers', mins: 5, keep: 'Make the decision while you are calm, write it down, then follow it.', steps: [
    { kind: 'say', pic: 'feelings', h: 'The same chart feels different at each point', text: ['Near a record, the fear of missing out pulls people in. After a big fall, they sell to stop the worry. Then it recovers without them.', 'You cannot switch those feelings off. You can make your decisions before they arrive.'] },
    { kind: 'play', play: 'mind', h: 'Two quick choices', text: ['Go with your first reaction.'], task: 'Make both choices.', well: 'A plan written beforehand protects you from this, because you wrote it when nothing was at stake.' },
    { kind: 'say', pic: 'winners', h: 'Selling winners, keeping losers', text: ['A study of 10,000 share accounts found people sold their winners much more readily than their losers. Afterwards, the winners they had sold went on to do better than the losers they kept.', 'This chart shows one real case of taking a quick profit. It does not always turn out this way, but the habit is common and it is costly.'], source: { name: 'Odean (1998): Are Investors Reluctant to Realize Their Losses?', url: 'https://faculty.haas.berkeley.edu/odean/papers/disposition/disposition.html' } },
    { kind: 'ask', h: 'Your heart is racing while a trade is open. What is the most likely reason?', choices: [
      { t: 'The trade is too big for you', ok: true, why: 'Right. Cut the size until you could forget about it. Calm people follow their plans.' },
      { t: 'You are about to win', why: 'Your body cannot see the next candle. It can tell you that too much is at stake.' },
      { t: 'You should watch it more closely', why: 'Watching every move usually makes the feeling stronger and the decisions worse.' } ] } ] },

  { id: 'candle', part: 'Reading a chart', name: 'Candles', about: 'The four prices in every bar', mins: 3, keep: 'A candle is four prices: where it opened, the highest, the lowest, and where it closed.', steps: [
    { kind: 'say', pic: 'anatomy', h: 'One candle is one slice of time', text: ['On a daily chart each candle covers a day. On a 15-minute chart it covers 15 minutes.', 'The thick part is the body. It runs from the first price to the last. The thin lines are the wicks. They show how far price went before it came back.'] },
    { kind: 'play', play: 'candle', h: 'Build one', text: ['Move the sliders and watch the candle change shape.'], task: 'Make a candle that opened at 100, dropped as low as 96, then recovered to close at 104.', well: 'The long wick underneath shows that sellers pushed price down and buyers pushed it all the way back.' },
    { kind: 'ask', h: 'A candle has a long wick on top and closed near its low. What happened?', choices: [
      { t: 'Price went up, then sellers pushed it back down', ok: true, why: 'Right. It tried to go higher and could not stay there.' },
      { t: 'Price only went up', why: 'If it had only gone up it would have closed near the top.' },
      { t: 'Price will definitely fall next', why: 'It shows what did happen. No candle can promise what comes next.' } ] } ] },

  { id: 'zoom', part: 'Reading a chart', name: 'Timeframes', about: 'The same market, close up and far away', mins: 3, keep: 'Start with the bigger chart, then look closer.', steps: [
    { kind: 'say', pic: 'zoom', h: 'One market, three timeframes', text: ['These charts all show Bitcoin in the same fortnight of 2024. Only the length of each candle changes.', 'A longer timeframe shows the direction. A shorter one shows the detail, and much more noise. Many traders use two: one to decide the direction and one to choose the moment.'] },
    { kind: 'ask', h: 'The daily chart is clearly falling. The 5-minute chart is rising. What is the sensible reading?', choices: [
      { t: 'The trend has changed to up', why: 'A few minutes of rising does not undo weeks of falling.' },
      { t: 'The charts disagree, so one is broken', why: 'Both are right. They are showing different lengths of time.' },
      { t: 'It is a small rise inside a bigger fall', ok: true, why: 'Right. The longer timeframe carries more weight.' } ] } ] },

  { id: 'trend', part: 'Reading a chart', name: 'Trend', about: 'Up, down or sideways', mins: 3, keep: 'If you cannot tell in five seconds which way it is going, treat it as sideways.', steps: [
    { kind: 'say', pic: 'ways', h: 'Look at the highs and the lows', text: ['Going up: each high is higher than the last, and each low is higher too.', 'Going down: each high is lower, and each low is lower.', 'Sideways: price keeps turning back from about the same places.'] },
    { kind: 'play', play: 'trend', h: 'Which way is it going?', text: ['Real ten-week stretches from Bitcoin, Ether and EUR/USD. Look at the whole chart, not the last candle.'], task: 'Get four in a row right.', well: 'You are reading the chart as a whole. Do this first on every chart you open.' },
    { kind: 'ask', h: 'Price has made three higher highs, but the last low is below the one before it. What is the fair reading?', choices: [
      { t: 'The uptrend is in doubt', ok: true, why: 'Right. Higher highs and higher lows make an uptrend, and one of the two has failed. Wait for it to become clear.' },
      { t: 'It is still a strong uptrend', why: 'A strong uptrend keeps making higher lows. This one just stopped.' },
      { t: 'It is now a downtrend', why: 'One lower low is a warning. A downtrend also needs lower highs.' } ] } ] },

  { id: 'floor', part: 'Reading a chart', name: 'Support and resistance', about: 'Areas where price has turned before', mins: 5, keep: 'A level is an area, not a thin line. Where the candle closes is what counts.', steps: [
    { kind: 'say', pic: 'levels', h: 'Places price has turned before', text: ['Support: an area where price stopped falling and turned up.', 'Resistance: an area where it stopped rising and turned down.', 'They matter because many people remember them and place orders there. They do break, so they are places to watch, not promises.'] },
    { kind: 'play', play: 'floor', h: 'Find the support', text: ['Bitcoin in 2018. For months it fell to the same area and turned up again.'], task: 'Tap the chart at the height of that support.', well: 'The shaded band is the support. It is an area: price did not stop at exactly the same number each time. And when it finally closed below, the fall was fast.' },
    { kind: 'ask', h: 'Price dips just under support, then the candle closes back above it. What does that tell you?', choices: [
      { t: 'The support is broken', why: 'Not yet. It went through, but it did not stay there.' },
      { t: 'Buyers stepped in, so it held this time', ok: true, why: 'Right. Where the candle closes tells you more than how far it poked through.' },
      { t: 'Nothing. Levels are useless', why: 'You saw a reaction right at the level. That is what it is there to help you notice.' } ] } ] },

  { id: 'average', part: 'Indicators', name: 'Moving averages', about: 'What an indicator is, and why it is always late', mins: 5, keep: 'An indicator is a sum done on past prices. It describes. It does not predict.', steps: [
    { kind: 'say', pic: 'average', h: 'The average of the last so many closes', text: ['Every indicator is arithmetic on past prices, or on how much was traded. Learn to read price first. Then use an indicator to check what you see.', 'A 20-day average adds the last 20 closes and divides by 20. Tomorrow it drops the oldest day and adds the new one. An exponential average (EMA) does the same job but counts recent days more.', 'A rising line with price above it means the market has been going up. The longer the average, the smoother and the later it is.'], source: school('moving averages', 'technical-overlays/moving-averages-simple-and-exponential') },
    { kind: 'play', play: 'average', h: 'Smooth or quick: you cannot have both', text: ['Change the length and watch two things: how often price crosses the line, and how many days after the top the line first turned down.'], task: 'Try a length of 10 or less, then a length of 60 or more.', well: 'A short average reacts quickly and gives many false turns. A long one is calmer and later. No setting fixes both.' },
    { kind: 'ask', h: 'A sideways market keeps crossing its 20-day average. What should you take from that?', choices: [
      { t: 'Buy and sell at every cross', why: 'In a sideways market most of those crosses go nowhere, and each one costs you.' },
      { t: 'The average has little to say while there is no trend', ok: true, why: 'Right. Averages help in a trend. Sideways, they give one false signal after another.' },
      { t: 'The setting is wrong', why: 'Another length would still cross back and forth, because the market is going nowhere.' } ] } ] },

  { id: 'rsi', part: 'Indicators', name: 'RSI', about: 'How one-sided the move has been', mins: 5, keep: 'Overbought does not mean it must fall. In a strong trend RSI can stay high for weeks.', steps: [
    { kind: 'say', pic: 'rsi', h: 'A score from 0 to 100', text: ['RSI, the relative strength index, compares the size of recent gains with recent losses, usually over 14 candles. J. Welles Wilder published it in 1978.', 'Above 70 is called overbought. Below 30 is called oversold. Those words sound like signals to sell and buy. They only mean the move has been one-sided.'], source: school('RSI', 'technical-indicators/relative-strength-index-rsi') },
    { kind: 'play', play: 'rsi', h: 'What happened after overbought and oversold?', text: ['Each dot is a day RSI crossed above 70 or below 30. The table shows where price was 20 days later.'], task: 'Look at the trending market and the sideways one.', well: 'In the strong trend, selling every time RSI passed 70 would mostly have been a mistake. Work out the trend first, then read RSI.' },
    { kind: 'ask', h: 'A market is rising strongly and RSI reaches 75. What does that tell you?', choices: [
      { t: 'Recent gains have been much bigger than recent losses', ok: true, why: 'Right, and nothing more. It may pause, or it may keep going.' },
      { t: 'It is time to sell', why: 'In a strong trend RSI can stay above 70 while price keeps climbing.' },
      { t: 'The indicator is broken', why: 'It is doing its job. It is measuring how one-sided the move has been.' } ] } ] },

  { id: 'macd', part: 'Indicators', name: 'MACD', about: 'Is the trend speeding up or slowing down?', mins: 5, keep: 'MACD is built from moving averages, so it is late in the same way.', steps: [
    { kind: 'say', pic: 'macd', h: 'The gap between two averages', text: ['MACD takes a 12-candle EMA and subtracts a 26-candle EMA. When the quicker one pulls away, the trend is speeding up.', 'The signal line is a 9-candle EMA of MACD. The bars show the gap between the two. Above zero means the shorter average is above the longer one.', 'The size of MACD depends on the price of the market, so you cannot compare the number between markets.'], source: school('MACD', 'technical-indicators/macd-moving-average-convergence-divergence-oscillator') },
    { kind: 'play', play: 'macd', h: 'What if you followed every cross?', text: ['Buy when MACD crosses above its signal line, and get out when it crosses back. Each shaded stretch is one trade, before costs.'], task: 'Look at both markets.', well: 'The same rule gave very different results in the two. A cross is a prompt to look at the chart, not a reason to trade by itself.' },
    { kind: 'ask', h: 'MACD and a moving average both say up. How much extra proof is the second one?', choices: [
      { t: 'Twice as much', why: 'Both are made from averages of the same closes, so they often agree by design.' },
      { t: 'It guarantees the trade', why: 'Nothing guarantees a trade. Two late signals are still late.' },
      { t: 'Very little, because they measure nearly the same thing', ok: true, why: 'Right. Two tools that are built the same way are close to one opinion counted twice.' } ] } ] },

  { id: 'atr', part: 'Indicators', name: 'ATR and Bollinger Bands', about: 'How far a market usually moves', mins: 5, keep: 'Put the stop outside ordinary movement, then make the trade smaller to suit.', steps: [
    { kind: 'say', pic: 'atr', h: 'ATR measures movement, not direction', text: ['ATR, the average true range, is how far price usually travels in one candle, averaged over 14 candles. It counts any gap from the day before.', 'In March 2020 Bitcoin’s ATR more than doubled. A stop that was sensible in February was inside one ordinary day’s movement a month later.'], source: school('average true range', 'technical-indicators/average-true-range-atr-and-average-true-range-percent-atrp') },
    { kind: 'say', pic: 'bands', h: 'Bollinger Bands draw it on the chart', text: ['The gold line is a 20-day average. The bands sit two standard deviations above and below it, so they widen when price jumps about and narrow when it is quiet.', 'Touching a band is not a signal. In the last part of this chart price rode along the upper band for weeks.'], source: school('Bollinger Bands', 'technical-overlays/bollinger-bands') },
    { kind: 'play', play: 'atr', h: 'Give the trade room', text: ['You buy EUR/USD in November 2022, and you are right: it goes on to rise. Choose how far away the stop is, counted in ATRs.'], task: 'Find a stop that survives to the end.', well: 'The idea was right every time. Only the distance changed. A stop inside ordinary movement gets hit even when you are right.' },
    { kind: 'ask', h: 'ATR doubles. You still want to risk 1%. What changes?', choices: [
      { t: 'Nothing', why: 'The same stop would now be inside ordinary movement.' },
      { t: 'A wider stop and a smaller trade', ok: true, why: 'Right. The stop moves out and the size comes down, so the loss is still 1%.' },
      { t: 'A wider stop and the same size', why: 'Then the loss doubles as well. The size has to come down.' } ] } ] },

  { id: 'volume', part: 'Indicators', name: 'Volume and VWAP', about: 'How much traded, and choosing your tools', mins: 5, keep: 'Two or three tools that answer different questions beat ten that agree with each other.', steps: [
    { kind: 'say', pic: 'volume', h: 'How many took part', text: ['Volume is how much was traded in each candle. A big move on heavy volume had many people behind it. The same move on light volume had few.', 'Currencies and CFDs have no single exchange, so a broker can only show its own count of price changes, called tick volume. Use it as a guide to busy and quiet.'] },
    { kind: 'play', play: 'volume', h: 'Find the busiest day', text: ['Bitcoin late in 2022, the week the FTX exchange failed.'], task: 'Tap the day with the most volume.', well: 'The heaviest trading came with the sharpest fall. Volume often peaks when people are forced out or panic, which tells you about the crowd, not what comes next.' },
    { kind: 'say', pic: 'vwap', h: 'VWAP: the day’s average price', text: ['VWAP is the average price of the day, counting busy times more than quiet ones. It starts again each day, so it belongs on charts of an hour or less.', 'Above it, price is high for that day. Below it, price is low for that day.'], source: school('VWAP', 'technical-overlays/volume-weighted-average-price-vwap') },
    { kind: 'say', pic: 'tools', h: 'Choosing your tools', text: ['Each family answers a different question. Pick one from two or three families, and leave the rest off the chart.', 'Keep the usual settings while you learn. Changing them until the past looks perfect teaches you nothing about tomorrow.'] },
    { kind: 'ask', h: 'Which set of tools gives you the most different information?', choices: [
      { t: 'A 20, a 50 and a 200-day average', why: 'That is one tool three times. They all measure trend.' },
      { t: 'RSI, MACD and a moving average', why: 'All three are worked out from the same closing prices, so they overlap a lot.' },
      { t: 'A moving average, ATR and volume', ok: true, why: 'Right. Direction, usual movement and how much traded are three separate questions.' } ] } ] },

  { id: 'cost', part: 'Managing a trade', name: 'Buying, selling and costs', about: 'Why every trade starts slightly behind', mins: 3, keep: 'You start every trade a little behind. Fewer, better trades cost less.', steps: [
    { kind: 'say', pic: 'both', h: 'You can trade both ways', text: ['Buy, also called going long, if you think price will rise.', 'Sell, also called going short, if you think it will fall. With a CFD you can sell first and buy back later.'] },
    { kind: 'play', play: 'spread', h: 'Two prices, not one', text: ['You buy at the higher price and sell at the lower one. The gap is the spread, and it is one way brokers are paid. This is an example quote.'], task: 'Press Buy, then move the price until you are no longer behind.', well: 'Price had to move your way just to get back to zero.' },
    { kind: 'ask', h: 'You make 20 quick trades a day instead of 2. What changes for certain?', choices: [
      { t: 'You make ten times more', why: 'Nothing about more trades makes them good trades.' },
      { t: 'You pay the trading costs about ten times more', ok: true, why: 'Right. The costs are certain. The profits are not.' },
      { t: 'Your risk goes away', why: 'More trades means more chances to lose, not fewer.' } ] } ] },

  { id: 'orders', part: 'Managing a trade', name: 'Order types', about: 'Market, limit and stop orders on a real chart', mins: 4, keep: 'Market gets you in now. Limit gets you your price, if it comes. Stop waits for price to prove itself.', steps: [
    { kind: 'play', play: 'orders', h: 'Three ways to buy', text: ['Market: buy now at whatever the price is.', 'Limit: buy only at your price or lower. It waits for a dip.', 'Stop: buy only if price rises to your level. It waits for a breakout.'], task: 'Try all three and see which ones are filled.', well: 'A limit order can miss the whole move. A stop order pays more, but only after price has moved your way. Neither is better. They do different jobs.' },
    { kind: 'ask', h: 'You will only buy if price falls back to support. Which order?', choices: [
      { t: 'A limit order at support', ok: true, why: 'Right. It fills at your price or better, and if price never comes back you simply are not in.' },
      { t: 'A market order', why: 'That buys now, at the price you said was too high.' },
      { t: 'A buy stop above price', why: 'That buys when price rises, which is the opposite of what you want.' } ] } ] },

  { id: 'stop', part: 'Managing a trade', name: 'The stop loss', about: 'Decide where you are wrong before you start', mins: 6, keep: 'Choose the stop before you enter, and never move it further away.', steps: [
    { kind: 'say', pic: 'stop', h: 'A stop closes the trade for you', text: ['A stop loss is an order that closes your trade if price goes against you by a set amount.', 'Put it where your idea is proven wrong. If you bought because support was holding, that is below the support.'] },
    { kind: 'play', play: 'stop', h: 'The same bad trade, twice', text: ['You buy Bitcoin on 10 November 2021, the day it set a record. This is what happened next.'], task: 'Run it once with a stop and once without.', well: 'Same market, same mistake. One is a small loss. The other takes most of the money, and there is no point where it feels right to get out.' },
    { kind: 'play', play: 'gap', h: 'A stop is strong, but not perfect', text: ['For three years Switzerland’s central bank held the euro above 1.20 francs. Suppose you bought at 1.2010, trusting that, with a stop at 1.1950.', 'Then one morning, without warning, the bank stopped.'], task: 'Show the next day.', well: 'There was nobody to trade with at 1.1950, so stops were filled far lower. This is rare, but price also jumps over weekends and on big news. Small trades are the only real protection.' },
    { kind: 'ask', h: 'Price is nearly at your stop. You still feel you are right. What now?', choices: [
      { t: 'Move the stop further away to give it room', why: 'This is how small losses turn into huge ones. You chose that spot when you were calm.' },
      { t: 'Buy more, because it is cheaper now', why: 'Adding to a losing trade makes one mistake bigger.' },
      { t: 'Leave it where it is', ok: true, why: 'Right. You already decided where you were wrong. If it is hit, the plan worked: the loss stayed small.' } ] } ] },

  { id: 'hold', part: 'Managing a trade', name: 'Overnight costs and margin', about: 'What it costs to stay in, and when you are closed out', mins: 4, keep: 'Borrowed money is charged every night. The longer you hold, the less of it you should use.', steps: [
    { kind: 'say', pic: 'hold', h: 'The costs you will meet', text: ['Moneysmart lists commission, spreads and overnight financing as the costs of a CFD, and warns they can be high.', 'Your deposit is called margin. If losses eat into it, the broker can ask for more money at short notice, or close the trade for whatever it is worth at the time. You can lose everything in the account.'], source: CFD_PAGE },
    { kind: 'play', play: 'hold', h: 'What staying in costs', text: ['You put in $1,000 and hold. The 7% yearly rate here is only an example. Your broker publishes its own, and it changes.'], task: 'Find a setting where the overnight cost takes more than 10% of your $1,000.', well: 'The charge is on the whole trade, so leverage multiplies it. That is why long-term holders use little or none.' },
    { kind: 'ask', h: 'You want to hold a market for six months. What matters most about costs?', choices: [
      { t: 'The spread, because you pay it first', why: 'You pay it once. Over six months the nightly charge is usually far bigger.' },
      { t: 'The overnight financing, charged every night', ok: true, why: 'Right. Check the rate before you start, and compare it with owning the shares or a fund outright.' },
      { t: 'Costs do not matter if you are right', why: 'They come out of every trade, right or wrong.' } ] } ] },

  { id: 'size', part: 'Managing a trade', name: 'How much to trade', about: 'The sum that keeps one loss small', mins: 5, keep: 'Pick the loss first, about 1% or less. The distance to the stop then tells you the size.', steps: [
    { kind: 'say', pic: 'size', h: 'Start with what you could lose', text: ['A common rule is to risk 1% of the account or less on one trade. With $10,000 that is $100.', 'Divide that by how far away the stop is. The answer is how big the trade can be.'] },
    { kind: 'play', play: 'size', h: 'Get the size right', text: ['Your account is $10,000.'], task: 'Set the size so that a stop 5% away loses $100. Then the stop moves to 10%: fix the size again.', well: 'A stop further away means a smaller trade, not a bigger loss. Boobook works this sum out on every ticket, and now you know what it is doing.' },
    { kind: 'play', play: 'streak', h: 'Plan for a bad run', text: ['Good traders also lose many times in a row now and then. See what ten losses in a row does.'], task: 'Try ten losses in a row at 1%, then at 10%.', well: 'At 1% you are down about a tenth. At 10% you would have to nearly triple what is left just to get back to where you began.' },
    { kind: 'ask', h: 'You have lost three trades today. What should the next trade’s size be?', choices: [
      { t: 'Double, to win it back', why: 'This is called revenge trading, and it empties accounts quickly.' },
      { t: 'The same small percentage, or stop for the day', ok: true, why: 'Right. The size comes from the sum, never from how you feel.' },
      { t: 'Whatever the broker will allow', why: 'The broker’s limit is far above what is sensible for you.' } ] } ] },

  { id: 'edge', part: 'Managing a trade', name: 'Win rate and size of wins', about: 'Why winning often is not enough', mins: 4, keep: 'What you make when right, against what you lose when wrong, matters as much as how often you are right.', steps: [
    { kind: 'say', pic: 'two', h: 'Two numbers, not one', text: ['How often you win is half the story. The other half is how big the wins are next to the losses. This is called reward to risk.', 'Someone who wins 4 times in 10 can come out ahead. Someone who wins 8 times in 10 can still lose.'] },
    { kind: 'play', play: 'edge', h: 'Try 100 trades', text: ['A computer draws the wins and losses at random from the numbers you choose. Every loss costs 1% of the account.'], task: 'Find a mix that wins less than half the time but still makes money on average, and run it.', well: 'Run it a few more times. The same plan gives a different result each time, so never judge a plan on a handful of trades.' },
    { kind: 'ask', h: 'A plan wins 80% of the time. Wins make 0.1% and losses cost 1%. Is it a good plan?', choices: [
      { t: 'Yes, 80% is excellent', why: 'Over 10 trades, 8 wins make 0.8% and 2 losses cost 2%. It loses money.' },
      { t: 'You cannot tell', why: 'You can, because you have both numbers. 8 wins of 0.1% do not cover 2 losses of 1%.' },
      { t: 'No, the losses are far too big for the wins', ok: true, why: 'Right. A high win rate alone tells you very little. Remember that when someone sells you one.' } ] } ] },

  { id: 'wait', part: 'Managing a trade', name: 'News, and when to stay out', about: 'Not trading is a decision too', mins: 4, keep: 'No clear reason, no trade. There will be another one.', steps: [
    { kind: 'say', pic: 'news', h: 'Some times of day are different', text: ['On 10 November 2022 the United States reported inflation of 7.7%. Forecasts had been around 8%. EUR/USD moved more in the next hour than it usually does in two days.', 'Price can jump past stops at these moments and spreads widen. The times are known in advance: check the calendar before you trade.'], source: { name: 'US Bureau of Labor Statistics: consumer prices, October 2022', url: 'https://www.bls.gov/news.release/archives/cpi_11102022.htm' } },
    { kind: 'play', play: 'wait', h: 'Go ahead, or wait?', text: ['Five situations.'], task: 'Answer all five.', well: 'Most of them were “wait”. Waiting for a clear reason is most of the job.' },
    { kind: 'ask', h: 'Price shoots up without you. What is the sensible thing to do?', choices: [
      { t: 'Let it go and wait for the next clear chance', ok: true, why: 'Right. A missed trade costs nothing.' },
      { t: 'Jump in before it goes further', why: 'You would be buying late, with your stop a long way off. This is the fear of missing out.' },
      { t: 'Sell, because it must come back down', why: 'It may keep going for hours. “It must come back” is not a reason.' } ] } ] },

  { id: 'follow', part: 'Trends and investing', name: 'Trend following', about: 'Many small losses and a few large wins', mins: 5, keep: 'Small losses, and let the good ones run until the trend turns.', steps: [
    { kind: 'say', pic: 'join', h: 'Join a move, and stay until it turns', text: ['A trend follower does not guess the top or the bottom. They wait until a market makes a new high, buy, and let a stop follow behind.', 'The red line here is the lowest price of the last 20 days. The trade ends when price falls through it, not when it feels high.'] },
    { kind: 'say', pic: 'works', h: 'Does it work? It depends where', text: ['The same simple rule made money on Bitcoin, which rose a great deal over these years, and lost a little on EUR/USD, which did not. Trend followers trade many markets because nobody knows which one will run.', 'Researchers at AQR tested trend following on many markets going back to 1880 and found it made money on average, with long losing stretches. AQR also sells funds that trade this way.'], source: { name: 'AQR: A Century of Evidence on Trend-Following Investing', url: 'https://www.aqr.com/Insights/Research/Journal-Article/A-Century-of-Evidence-on-Trend-Following-Investing' } },
    { kind: 'play', play: 'ride', h: 'Can you sit still?', text: ['A real trend, with the name hidden. You bought at a new high. The red line is your stop.'], task: 'Stay in or sell, until the trade is over.', well: 'This one was chosen because it ran a long way. Most do not, which is why the losses have to stay small.' },
    { kind: 'ask', h: 'A trend plan wins only 35 times in 100. How can it still make money?', choices: [
      { t: 'It cannot', why: 'It can, if the 35 wins are big enough to cover the 65 small losses.' },
      { t: 'By trading bigger after each loss', why: 'That is how accounts disappear. The size stays the same small percentage.' },
      { t: 'The wins are much bigger than the losses', ok: true, why: 'Right. That only happens if you let the good ones run.' } ] } ] },

  { id: 'invest', part: 'Trends and investing', name: 'Investing in shares', about: 'Owning businesses for years', mins: 5, keep: 'Money you need within five years does not belong in shares.', steps: [
    { kind: 'say', pic: 'shares', h: 'Owning, not guessing', text: ['An investor owns a piece of real businesses. They hope those businesses grow, and that they pay out some profit as dividends. There is no borrowed money and no screen to watch.', 'Australian shares have grown over the long run and fallen hard along the way: about half in 2008. ASIC’s Moneysmart suggests shares only for goals five years or more away.', 'Australian companies often pay dividends with franking credits, which count the tax the company has already paid.'], source: { name: 'Moneysmart (ASIC): develop an investing plan', url: 'https://moneysmart.gov.au/how-to-invest/develop-an-investing-plan' } },
    { kind: 'play', play: 'grow', h: 'A little every month, at real prices', text: ['You buy Australian shares with the same amount on the first of each month. These are real share prices. Dividends would have added more. Fees and tax would have taken some away.'], task: 'Find a five-year stretch that ended with less than you put in.', well: 'Five years was not always long enough. Now make the same start 20 years and compare. The past is not a promise either way.' },
    { kind: 'ask', h: 'You need the money for a car in one year. Where does it belong?', choices: [
      { t: 'Shares, they always go up', why: 'Not in any one year. You might have to sell just after a fall.' },
      { t: 'A savings account', ok: true, why: 'Right. Money you need soon should not be at risk.' },
      { t: 'Day trading, to grow it faster', why: 'Most people who try lose money. This is money you need.' } ] } ] },

  { id: 'mix', part: 'Trends and investing', name: 'Spreading your money', about: 'Mix, funds, fees and records', mins: 5, keep: 'Choose a mix you could hold through a bad year, keep fees low, and keep your records.', steps: [
    { kind: 'say', pic: 'mix', h: 'Different things fall at different times', text: ['Do not rely on one company, one industry or one country. An exchange traded fund (ETF) is bought like a share, and many hold hundreds of companies.', 'Over time the mix drifts. Putting new money into whatever is behind, or selling some of what is ahead, brings it back. That is called rebalancing.', 'Compare yearly fees. They come out every year, whatever the market does.'], source: SPREAD_PAGE },
    { kind: 'play', play: 'mix', h: 'How much could you sit through?', text: ['The same three real falls, with part of your money in cash instead of shares.'], task: 'Find a mix that would have lost less than 20% in 2008.', well: 'Less in shares means smaller falls, and less growth in good years. The right mix is one you will not abandon at the worst moment.' },
    { kind: 'ask', h: 'What should you keep for tax time?', choices: [
      { t: 'The date, price and cost of everything you buy and sell, and dividend statements', ok: true, why: 'Right. Profits and dividends can both be taxed. Rules change, so check the ATO or ask a registered tax agent.' },
      { t: 'Only the trades that made money', why: 'Losses count too. You need the full record.' },
      { t: 'Nothing, the broker does it', why: 'A broker’s report helps, but the records are your responsibility.' } ] } ] },

  { id: 'drill', part: 'Mining shares', name: 'Reading a drill result', about: 'Metres, grade, depth and true width', mins: 6, keep: 'Ask how long, how rich, how deep, and how wide it really is. One number on its own tells you little.', steps: [
    { kind: 'say', pic: 'intercept', h: 'One line, four facts', text: ['Small mining companies drill holes and publish what the laboratory found in the rock. In March 2020 Chalice reported the first hole at its Julimar project near Perth. This is that line, taken apart.', 'Length: how many metres of the hole held metal.', 'Grade: how much metal was in that rock, on average.', 'Depth: where it starts. Shallow rock is cheaper to dig up.'], source: { name: 'Mining.com.au: Chalice’s first hole at Julimar', url: 'https://mining.com.au/chalice-gold-mines-intersects-high-grade-ni-cu-pd-sulphide-at-julimar/' } },
    { kind: 'say', pic: 'grades', h: 'What counts as rich?', text: ['Gold is measured in grams for each tonne of rock. Copper, nickel and zinc are measured as a percentage.', 'In 2021 the average gold mine dug up rock holding 1.29 grams a tonne in an open pit, and 4.15 underground. Going underground costs more, so the rock has to be richer.', 'Those are averages for working mines. A single drill hole says nothing about the rock around it.'], source: { name: 'Kitco: Metals Focus on gold grades', url: 'https://www.kitco.com/news/article/2022-12-02/falling-head-grades-put-pressure-gold-mining-industry-report' } },
    { kind: 'play', play: 'width', h: 'How wide is it really?', text: ['A hole often cuts through a layer of metal at a slant, so the length in the hole is longer than the layer is thick. The thickness is called the true width. Look for the words “down-hole length, true width not known”.'], task: 'Tilt the hole until the layer is less than half as thick as the length reported.', well: 'The report would say 20 metres in both cases. The layer you would dig up is less than half that.' },
    { kind: 'ask', h: 'A company reports “40 m at 0.3 g/t gold from 280 m, true width not known”. What do you have?', choices: [
      { t: 'A big discovery, because 40 metres is long', why: 'Length alone is not enough. The gold is thin and it is deep.' },
      { t: 'Low-grade rock, deep down, of unknown thickness', ok: true, why: 'Right. It is well under the 1.29 average for open pits, and too deep to reach cheaply.' },
      { t: 'Proof that there is a mine there', why: 'No single hole can prove that. It takes many holes and then studies.' } ] } ] },
  { id: 'headline', part: 'Mining shares', name: 'When the headline flatters', about: 'How an average can hide poor rock', mins: 6, keep: 'Take out the best metre and look again. Then look for the holes they did not mention.', steps: [
    { kind: 'say', pic: 'smear', h: 'One rich metre can carry the rest', text: ['These two holes have the same average. In one, the gold is spread evenly. In the other, nearly all of it sits in a single metre.', 'Under the JORC Code, the reporting rules for Australian mining companies, a short rich section inside a long poor one has to be shown. Look for the word “including”.'], source: { name: 'JORC Code, 2012 edition', url: 'https://jorc.org/docs/jorc_code2012.pdf' } },
    { kind: 'play', play: 'cutoff', h: 'Write the headline yourself', text: ['Here is one hole, metre by metre. It is an example to practise on. Choose which metres to put in the headline, then take out the best one and see what is left.'], task: 'Make a headline of 10 metres or more, then take out the best metre.', well: 'Nothing in the headline was false. Only the full list of metres shows how it was made.' },
    { kind: 'say', pic: 'asking', h: 'What to look for in the announcement', text: ['The table at the back matters more than the headline. It should list every hole, including the ones that found nothing.', 'Chalice’s next deep hole was drilled 40 metres further down and did not hit the same solid metal. The company said so. A company that leaves a hole out should explain why.'], source: { name: 'Mining.com.au: Chalice’s next holes at Julimar', url: 'https://mining.com.au/chalice-gold-miness-second-dd-hole-intersects-discovery-zone-at-julimar/' } },
    { kind: 'play', play: 'flags', h: 'Good sign or warning?', text: ['Read each line from an announcement. Does it help you, or is it a reason to slow down?'], task: 'Go through all seven.', well: 'A warning does not mean the company is hiding something. It means you need the answer before you trust the headline.' },
    { kind: 'ask', h: 'The headline says 30 m at 5 g/t gold, including 1 m at 140 g/t. What is the other 29 metres like?', choices: [
      { t: 'About 0.3 g/t', ok: true, why: 'Right. 30 × 5 is 150. Take away 140 and 10 is left, spread over 29 metres.' },
      { t: 'About 5 g/t, the same as the headline', why: 'The one rich metre holds nearly all of it. Take it out and do the sum again.' },
      { t: 'You cannot work it out', why: 'You can. Multiply length by grade, take away the rich part, then divide by what is left.' } ] } ] },
  { id: 'jorc', part: 'Mining shares', name: 'From a hole to a mine', about: 'Resources, reserves, studies and how long it takes', mins: 6, keep: 'A resource is rock that might be worth mining. Only a reserve has been shown to be.', steps: [
    { kind: 'say', pic: 'rungs', h: 'How sure are they?', text: ['The JORC Code sorts a deposit by how much is known about it. More drilling moves it up.', 'Inferred is the least certain. It can never be turned straight into a reserve.', 'An exploration target is only an idea of what might be there. It has to be given as a range, and it is not a resource.', 'This is the 2012 edition. A new one is being written, so check jorc.org.'], source: { name: 'JORC', url: 'https://jorc.org' } },
    { kind: 'play', play: 'rung', h: 'Could a mine be planned on it?', text: ['Only Indicated and Measured resources are known well enough to plan a mine on.'], task: 'Sort all six.', well: 'When you see a big total, look at how much of it is only Inferred.' },
    { kind: 'say', pic: 'studies', h: 'Three studies, each more certain', text: ['A study works out what a mine would cost and earn. The first one, a scoping study, is a rough guess.', 'In August 2023 Chalice published its scoping study. The mine would cost A$1.6 to A$2.3 billion, and the sums used a palladium price of US$2,000 an ounce when it was trading near US$1,250. The shares fell about 25% that day.', 'Always compare the metal price in the study with the price today.'], source: { name: 'Livewire: Chalice and its scoping study', url: 'https://www.livewiremarkets.com/wires/chalice-mining-from-green-metals-darling-to-a-scoping-study-disaster' } },
    { kind: 'say', pic: 'mines', h: 'Most finds are not mines yet', text: ['MinEx Consulting looked at about 3,500 discoveries made from 1950 to 2013. Fewer than half had become mines.', 'Those that did took 12.4 years on average. Gold took about 10 and copper about 17.', 'It thought the true share would end up somewhat higher, because newer finds had not had time.'], source: { name: 'The Northern Miner: what turns a discovery into a mine?', url: 'https://www.northernminer.com/news/pdac-factors-that-affect-whether-a-discovery-turns-into-a-mine/1002948132/' } },
    { kind: 'ask', h: 'A company says it has 2 million ounces of gold, all Inferred. What does that mean?', choices: [
      { t: 'It has 2 million ounces ready to sell', why: 'Nothing has been dug up, and nobody has shown it can be mined at a profit.' },
      { t: 'It can start building the mine now', why: 'Inferred rock is not known well enough to plan a mine on.' },
      { t: 'A rough estimate that needs a lot more drilling', ok: true, why: 'Right. Some of it may never make it into a mine plan.' } ] } ] },
  { id: 'cash', part: 'Mining shares', name: 'Cash, new shares and penny stocks', about: 'Why explorers keep asking for money', mins: 6, keep: 'Check the cash before the drill results. A company with two quarters left will soon be selling new shares.', steps: [
    { kind: 'say', pic: 'cash', h: 'Find out how long the money lasts', text: ['An explorer has nothing to sell yet, so it lives on cash from shareholders. Every three months it files a cash report called an Appendix 5B.', 'Item 8.7 says how many more quarters the money will last. Under two, the company has to explain what it will do about it.'], source: { name: 'ASX: the Appendix 5B form', url: 'https://asx.com.au/documents/regulation/appendix-5b-01-12-19.pdf' } },
    { kind: 'play', play: 'runway', h: 'What a raising does to you', text: ['You own 1% of a company with 500 million shares at 4 cents. It sells new shares to pay for drilling, usually below the market price.'], task: 'Raise enough money to last at least four quarters.', well: 'The company is not smaller. You own less of it, and it has to find more for your part to be worth the same.' },
    { kind: 'say', pic: 'thin', h: 'Cheap shares can trap you', text: ['A share at 2 cents is not cheap because the number is small. What matters is what the whole company is worth, and whether you can sell.', 'Some penny shares trade only a few thousand dollars a day. In Boobook’s screener, check “Traded a day” first.', 'Small shares are also easy to push up. In a pump and dump, people buy quietly, talk the share up online, then sell to everyone who believed them.'], source: { name: 'Moneysmart (ASIC): pump and dump schemes', url: 'https://moneysmart.gov.au/investment-warnings/pump-and-dump-schemes' } },
    { kind: 'ask', h: 'A chat group says a 1 cent miner will “10x this week”. It trades $6,000 a day. What now?', choices: [
      { t: 'Buy a little before everyone else does', why: 'The people posting may already own it, and your buying is how they get out.' },
      { t: 'Leave it, and read the company’s own announcements', ok: true, why: 'Right. With $6,000 a day changing hands, a few people can move the price and you may not be able to sell.' },
      { t: 'Wait for it to double, to be sure', why: 'A share that is easy to push up is just as easy to drop, and often much faster.' } ] } ] },

  { id: 'plan', part: 'Before real money', name: 'A written plan and a journal', about: 'One page to follow, and a record to learn from', mins: 4, keep: 'If it is not written down, it is not a plan.', steps: [
    { kind: 'say', pic: 'plan', h: 'One page is enough', text: ['Write down what you trade, when you get in, when you get out and how much you risk. Someone else should be able to follow it.', 'Keep a journal of every trade. After 30 trades, look for the mistake that costs you most and fix that one first. Boobook keeps both: the plan is under Trading desk, and the journal records each trade.'] },
    { kind: 'play', play: 'plan', h: 'Did they follow the plan?', text: ['The plan: buy only in an uptrend at support, risk 1%, stop for the day after two losses.'], task: 'Judge all five.', well: 'One of the broken ones made money, and it is still a mistake. A journal that only records profit hides that.' },
    { kind: 'ask', h: 'Your plan has lost five trades in a row. You followed it each time. What first?', choices: [
      { t: 'Find a new plan', why: 'Five losses in a row happens to good plans too. Changing each time means you never learn what works.' },
      { t: 'Look back at the journal, and keep the size small until you have at least 30 trades', ok: true, why: 'Right. Small numbers of trades are mostly luck.' },
      { t: 'Double the size', why: 'That turns an ordinary bad run into a serious loss.' } ] } ] },

  { id: 'trade', part: 'Before real money', name: 'Your first practice trade', about: 'Put it together on real past prices', mins: 6, keep: 'Judge the trade by whether you followed the plan, not by whether it won.', steps: [
    { kind: 'say', pic: 'five', h: 'The same five steps every time', text: ['1. Which way is it going?', '2. Where is the nearest support or resistance?', '3. Where would I be wrong? The stop goes there.', '4. Where might it get to? The target goes there.', '5. What size keeps the loss to 1% or less?'] },
    { kind: 'play', play: 'trade', h: 'Your turn', text: ['A real market from the past, with its name and dates hidden, and a pretend $10,000. Choose a side, set your stop and target, then press Play.'], task: 'Finish two practice trades.', well: 'Win or lose, you chose your loss before you started. Now try one more where you decide not to trade at all.' },
    { kind: 'ask', h: 'You followed every step and the trade lost 1%. Was it a bad trade?', choices: [
      { t: 'Yes, it lost money', why: 'Good trades lose all the time. Nobody knows the next move.' },
      { t: 'The stop was the problem', why: 'The stop did its job. It kept the loss at 1%.' },
      { t: 'No. It was a good trade that did not work', ok: true, why: 'Right. A lucky win with no stop is the bad trade.' } ] } ] },

  { id: 'ready', part: 'Before real money', name: 'Are you ready?', about: 'A checklist before you use real money', mins: 3, keep: 'There is no deadline. The market will still be there next year.', steps: [
    { kind: 'say', pic: 'ladder', h: 'Move up slowly', text: ['Most brokers offer a practice account with pretend money. Use one until following your plan is routine.', 'Practice cannot show you how it feels to lose real money, so begin with the smallest size there is.'] },
    { kind: 'play', play: 'ready', h: 'Your checklist', text: ['Tick only what is true today.'], task: 'Read every line and tick the true ones, then press I have read them.', well: 'Anything left unticked is what to work on next.' },
    { kind: 'ask', h: 'Which money is all right to trade with?', choices: [
      { t: 'Next month’s rent, if the chance is good', why: 'Never money you need. Needing to win leads to bad decisions.' },
      { t: 'Borrowed money, paid back from profits', why: 'Then you can lose more than you have.' },
      { t: 'Only money you could lose completely and still be fine', ok: true, why: 'Right. If losing it would hurt you or your family, it is not trading money.' } ] } ] },
];

/** Judging five trades against a written plan: `yes` means it followed the plan. */
export const JUDGED: { t: string; yes: boolean; why: string }[] = [
  { t: 'Bought at support in an uptrend, risked 1%. It lost.', yes: true, why: 'It followed every line. A loss is part of the plan.' },
  { t: 'Bought in a downtrend because it looked cheap. It made 2%.', yes: false, why: 'The plan says uptrends only. It made money and it is still a mistake.' },
  { t: 'Lost twice, then took a third trade that looked very good.', yes: false, why: 'The plan says stop after two losses.' },
  { t: 'Nothing was at support all day, so no trades.', yes: true, why: 'Doing nothing was following the plan.' },
  { t: 'Bought at support in an uptrend, but risked 3% because it felt certain.', yes: false, why: 'The size is part of the plan. Certainty is a feeling.' },
];

export const SITUATIONS: { t: string; go: boolean; why: string }[] = [
  { t: 'The interest rate decision for your market is in 10 minutes.', go: false, why: 'Wait. Price can jump both ways and skip past your stop.' },
  { t: 'Price is going nowhere, in the middle of nothing, and you are bored.', go: false, why: 'Wait. Bored is not a reason.' },
  { t: 'The daily chart is rising, price came back to support and a candle has closed back above it. The stop is clear and the loss would be 1%.', go: true, why: 'You can say why, where you are wrong, and what it would cost. It may still lose, and that is fine.' },
  { t: 'You just lost and want the money back now.', go: false, why: 'Wait. Walk away for an hour. This is when people do the most damage.' },
  { t: 'A friend says this one cannot lose.', go: false, why: 'Wait. Everything can lose. If you cannot explain the trade yourself, it is not yours.' },
];
export const SIGNS: { t: string; bad: boolean; why: string }[] = [
  { t: '“Guaranteed 10% a month.”', bad: true, why: 'Warning sign. Nobody can guarantee that.' },
  { t: 'The broker lets you open a free demo account and take your time.', bad: false, why: 'Fine. You still need to check the licence yourself.' },
  { t: '“This offer closes tonight. Send the deposit now.”', bad: true, why: 'Warning sign. Rushing you is how scams work.' },
  { t: 'You have to pay a “tax” before you can take your money out.', bad: true, why: 'Warning sign. This is a common way to take even more. Stop paying and report it to Scamwatch.' },
  { t: 'The broker’s own site says most of its clients lose money.', bad: false, why: 'Fine. That is an honest risk warning.' },
];
export const READY: string[] = [
  'I have a demo account and have practised for at least two months',
  'I can say why I am in a trade, and where I am wrong, before I press the button',
  'I use a stop on every trade and I do not move it further away',
  'I risk 1% or less on each trade, and I work the size out',
  'I have written down the most I will lose in a day before I stop',
  'I have checked my broker’s licence on ASIC’s register myself',
  'I could lose all of this money and my life would not change',
];

export const WORDS: [string, string][] = [
  ['Appendix 5B', 'The cash report an explorer files every three months. Item 8.7 says how long the money will last.'],
  ['Ask', 'The higher of the two prices. What you pay when you buy.'],
  ['ATR', 'How far a market usually moves in one candle. Short for average true range.'],
  ['Bid', 'The lower of the two prices. What you get when you sell.'],
  ['Bollinger Bands', 'An average with a band above and below it that widens when price jumps about.'],
  ['Breakout', 'Price closing beyond support or resistance that had been holding it.'],
  ['Candle', 'One slice of time on a chart: first price, highest, lowest and last.'],
  ['CFD', 'Contract for difference. You swap the change in price with a broker. You never own the thing itself.'],
  ['Commission', 'A fee some brokers charge for opening and closing a trade.'],
  ['Cut-off grade', 'The lowest grade counted. Rock below it is left out.'],
  ['Demo account', 'A practice account with pretend money and real prices.'],
  ['Dilution', 'Owning a smaller share of a company because it sold new shares.'],
  ['Divergence', 'Price makes a new high or low but an indicator does not. It can be misleading in a strong trend.'],
  ['Dividend', 'A share of a company’s profit paid to the people who own it.'],
  ['Drawdown', 'How far an account has dropped from its highest point.'],
  ['EMA', 'Exponential moving average. An average that counts recent candles more.'],
  ['Entry', 'The price where your trade starts.'],
  ['ETF', 'Exchange traded fund. A fund you buy like a share, often holding many companies.'],
  ['Forex (FX)', 'Trading one currency against another, such as the Australian dollar against the US dollar.'],
  ['Franking credit', 'Tax an Australian company has already paid on the profit behind a dividend.'],
  ['g/t', 'Grams of metal in a tonne of rock. Used for gold and silver.'],
  ['Gap', 'A jump in price with nothing traded in between, often over a weekend.'],
  ['Index', 'One number for a group of shares. AUS200 follows about 200 of the biggest Australian companies.'],
  ['Inferred', 'The least certain kind of mineral resource. Not enough is known to plan a mine on it.'],
  ['Intercept', 'A stretch of a drill hole that held metal, with its length and average grade.'],
  ['JORC Code', 'The rules Australian mining companies follow when they report results, resources and reserves.'],
  ['Leverage', 'Controlling a big trade with a small deposit. It makes wins and losses bigger.'],
  ['Limit order', 'An order to trade only at your price or a better one.'],
  ['Long', 'You bought. You want price to rise.'],
  ['Lot', 'A standard trade size. What one lot is worth differs between markets, so always check.'],
  ['MACD', 'The gap between a quick and a slow average, used to see whether a trend is speeding up or slowing.'],
  ['Margin', 'The deposit the broker holds while your trade is open.'],
  ['Margin call', 'The broker wants more money because your losses are too big for your deposit. It may close your trades instead.'],
  ['Market order', 'Trade now, at whatever the price is.'],
  ['Momentum', 'How quickly price has been moving one way.'],
  ['Moving average', 'The average price over the last so many candles, drawn as a smooth line.'],
  ['Ore reserve', 'The part of a resource that a study has shown could be mined at a profit.'],
  ['Pip', 'A tiny step in a currency price. On most pairs it is the fourth number after the point.'],
  ['Range', 'Price going sideways between support and resistance.'],
  ['Rebalancing', 'Bringing your mix of investments back to the one you chose.'],
  ['Resistance', 'An area where price has stopped rising before. Think of a ceiling.'],
  ['Risk', 'What you lose if your stop is hit. Best thought of as a percentage of your account.'],
  ['RSI', 'A score from 0 to 100 for how one-sided recent moves have been.'],
  ['Short', 'You sold first. You want price to fall.'],
  ['Slippage', 'Getting a slightly different price from the one you asked for, usually when things move fast.'],
  ['Spread', 'The gap between the buying and selling price. It is a cost.'],
  ['Stop loss', 'An order that closes a losing trade at a price you chose.'],
  ['Support', 'An area where price has stopped falling before. Think of a floor.'],
  ['Swap', 'A daily charge, or sometimes a small payment, for keeping a trade open overnight.'],
  ['Target', 'The price where you plan to take your profit. Also called take profit.'],
  ['Tick volume', 'A count of price changes, used where there is no record of the amount traded.'],
  ['Timeframe', 'How much time each candle covers, such as 15 minutes or a day.'],
  ['Trend', 'The overall direction: up, down or sideways.'],
  ['True width', 'How thick a layer really is, not how long the slanted hole was inside it.'],
  ['Volatility', 'How much price jumps about.'],
  ['Volume', 'How much was traded in a candle.'],
  ['VWAP', 'The day’s average price, counting busy times more than quiet ones.'],
];

// ---- the sums ----

/** What a move does to a deposit, in per cent. An ordinary Australian client cannot lose more than the account holds, so it stops at -100. */
export const depositChange = (leverage: number, movePct: number) => Math.max(-100, leverage * movePct);
/** Losing `n` times in a row at the same percentage of what is left: what remains, and the gain needed to get back. */
export function losingRun(riskPct: number, n: number): { left: number; need: number; steps: number[] } {
  const steps = [100]; for (let i = 0; i < n; i++) steps.push(steps[i] * (1 - riskPct / 100));
  const left = steps[n]; return { left, need: 100 * (100 / left - 1), steps };
}
/** Average result of one trade, in per cent of the account, when a loss costs 1% and a win makes `win`%. */
export const averageTrade = (winRate: number, win: number) => (winRate / 100) * win - (1 - winRate / 100);

/** A small repeatable random number maker, so a test and a screen see the same chart. */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** 100 trades one after another: the account in per cent of where it began. */
export function hundred(winRate: number, win: number, seed: number): number[] {
  const r = dice(seed), out = [100]; for (let i = 0; i < 100; i++) out.push(out[i] * (1 + (r() * 100 < winRate ? win : -1) / 100)); return out;
}
export interface Done { how: 'stop' | 'target' | 'time'; at: number; price: number }
/** Plays a trade forward over candles it had not seen. A jump past the stop closes at the next price there is, and if one candle touches both, the stop counts. */
export function playTrade(next: Candle[], side: 'buy' | 'sell', stop: number, target: number): Done {
  const s = side === 'buy' ? 1 : -1;
  for (let i = 0; i < next.length; i++) {
    const c = next[i], worst = s > 0 ? c.low : c.high, best = s > 0 ? c.high : c.low;
    if (s * (c.open - stop) <= 0) return { how: 'stop', at: i, price: c.open };
    if (s * (worst - stop) <= 0) return { how: 'stop', at: i, price: stop };
    if (s * (best - target) >= 0) return { how: 'target', at: i, price: target };
  }
  return { how: 'time', at: next.length - 1, price: next[next.length - 1].close };
}
/** What was good about the plan, whatever the result. */
export function planNotes(side: 'buy' | 'sell', entry: number, stop: number, target: number, usual: number): { ok: boolean; t: string }[] {
  const risk = Math.abs(entry - stop), gain = Math.abs(target - entry);
  return [
    { ok: true, t: `You had a stop, so you knew before you began that the planned loss was 1%.` },
    gain >= risk ? { ok: true, t: `The target was ${(gain / risk).toFixed(1)} times as far away as the stop.` } : { ok: false, t: 'The target was closer than the stop, so you need to win well over half the time.' },
    risk >= usual ? { ok: true, t: 'The stop had room for an ordinary wobble.' } : { ok: false, t: 'The stop was closer than one ordinary candle, so normal wobbling could hit it.' },
  ];
}

/** Lessons finished, kept with the workspace so it follows the person between devices. Unknown names are ignored. */
export const doneLessons = (ids: string[] | undefined) => LESSONS.filter((l) => ids?.includes(l.id)).length;
/** What to do next. Someone whose answers say investor is taken to the investing lessons straight after the first part. */
export function nextLesson(ids: string[] | undefined, kind?: string): Lesson | undefined {
  const left = LESSONS.filter((l) => !ids?.includes(l.id)); return left.find((l) => l.part === 'Before you start') ?? (kind === 'invest' ? left.find((l) => l.id === 'invest' || l.id === 'mix') : undefined) ?? left[0];
}

// ---- which way suits you ----
export type KindId = 'invest' | 'follow' | 'swing' | 'day';
export const KINDS: Record<KindId, { name: string; holds: string; time: string; needs: string; first: string }> = {
  invest: { name: 'Long-term investor', holds: 'Years', time: 'About an hour a month', needs: 'Leaving it alone when it falls. The hard part is doing nothing.', first: 'invest' },
  follow: { name: 'Trend follower', holds: 'Weeks to months', time: 'A few minutes after each day ends', needs: 'Being wrong often and sticking with the plan anyway.', first: 'follow' },
  swing: { name: 'Swing trader', holds: 'Days to weeks', time: 'Half an hour to an hour a day', needs: 'Waiting for a clear place to get in, and holding overnight.', first: 'floor' },
  day: { name: 'Day trader', holds: 'Minutes to hours', time: 'Hours at the screen while the market is open', needs: 'Quick, calm decisions all day, and stopping when you hit your limit.', first: 'size' },
};
export type Trait = 'watch' | 'early' | 'hope' | 'switch' | 'chase' | 'thrill' | 'need' | 'feel' | 'panic';
export const TRAITS: Record<Trait, string> = {
  watch: 'You would check a lot. Set an alert instead, and close the chart.',
  early: 'You would get out early to stop the worry. Trade smaller, so the worry never gets that big.',
  hope: 'You would give a loser more room. This is the most expensive habit there is. Set the stop first and never move it away.',
  switch: 'You would change the plan after a few losses. Agree with yourself on at least 30 trades before you judge it.',
  chase: 'You would bet bigger to win it back. Set a daily loss limit, and walk away when you reach it.',
  thrill: 'You are partly here for the excitement. Good trading is mostly dull. Keep the excitement to practice money.',
  need: 'You need money soon. That pressure ruins decisions. Please leave real money out of this for now.',
  feel: 'You decide on feeling. Write your reason down before every trade. If you cannot, skip it.',
  panic: 'A big fall would push you into selling everything. Take less risk from the start.',
};
export interface Answer { t: string; score: Partial<Record<KindId, number>>; trait?: Trait }
export const ASKS: { q: string; a: Answer[] }[] = [
  { q: 'How much time do you really have on most days?', a: [
    { t: 'Hardly any. An hour or so a month', score: { invest: 3 } }, { t: 'Ten or fifteen minutes in the evening', score: { follow: 3, invest: 1, swing: 1 } }, { t: 'Half an hour to an hour', score: { swing: 3, follow: 1 } }, { t: 'Several hours while markets are open', score: { day: 3, swing: 1 } }] },
  { q: 'How long could you happily wait to find out if you were right?', a: [
    { t: 'An hour or two', score: { day: 3 } }, { t: 'A few days', score: { swing: 3 } }, { t: 'A few months', score: { follow: 3, invest: 1 } }, { t: 'Years', score: { invest: 3 } }] },
  { q: 'A trade is going against you, but it has not reached the point where you said you would get out. What would you honestly do?', a: [
    { t: 'Leave it and get on with my day', score: { follow: 2, swing: 2, invest: 2 } }, { t: 'Check it every few minutes', score: { day: 1 }, trait: 'watch' }, { t: 'Get out now so I can stop worrying', score: { invest: 1 }, trait: 'early' }, { t: 'Give it a bit more room', score: { invest: 1 }, trait: 'hope' }] },
  { q: 'You have lost six times in a row. Each loss was small and you followed the plan. What now?', a: [
    { t: 'Carry on. That is normal', score: { follow: 3, swing: 1, day: 1 } }, { t: 'Take a break, then carry on', score: { swing: 2, follow: 1, invest: 1 } }, { t: 'Find a different plan', score: { invest: 1 }, trait: 'switch' }, { t: 'Go bigger to get it back', score: {}, trait: 'chase' }] },
  { q: 'Could you sleep with a trade open overnight?', a: [
    { t: 'Yes, no trouble', score: { follow: 2, invest: 2, swing: 2 } }, { t: 'Only if it was small', score: { swing: 2, follow: 1, invest: 1 } }, { t: 'No, I would want everything closed', score: { day: 3 } }] },
  { q: 'What do you most want from this?', a: [
    { t: 'To build up savings over many years', score: { invest: 3, follow: 1 } }, { t: 'To learn a skill, slowly', score: { follow: 2, swing: 2 } }, { t: 'The excitement', score: {}, trait: 'thrill' }, { t: 'Money, fairly soon', score: {}, trait: 'need' }] },
  { q: 'How do you usually make decisions?', a: [
    { t: 'Slowly. I like to think about it', score: { invest: 2, follow: 2 } }, { t: 'I make a plan and stick to it', score: { follow: 2, swing: 2 } }, { t: 'Quickly and calmly', score: { day: 3, swing: 1 } }, { t: 'Quickly, on how I feel', score: {}, trait: 'feel' }] },
  { q: 'Something you own drops 20%. What happens next?', a: [
    { t: 'I keep holding. I bought it for the long run', score: { invest: 3 } }, { t: 'I would already be out, because I had a rule', score: { follow: 2, swing: 2, day: 1 } }, { t: 'I would sell everything and feel sick', score: {}, trait: 'panic' }] },
];
export interface Fit { best: KindId; next: KindId; traits: Trait[]; /** the answers say not to use real money at all for now */ notYet: boolean; /** the answers lean to the fast way but the habits say to begin slower */ slower: boolean }
const SLOW_FIRST: KindId[] = ['invest', 'follow', 'swing', 'day'];
/** Adds up the answers. A tie goes to the slower way. Two or more risky habits move a day trader to the next best way. */
export function fitOf(picks: number[]): Fit {
  const sum: Record<KindId, number> = { invest: 0, follow: 0, swing: 0, day: 0 }, traits: Trait[] = [];
  picks.forEach((p, i) => { const a = ASKS[i]?.a[p]; if (!a) return; for (const k of SLOW_FIRST) sum[k] += a.score[k] ?? 0; if (a.trait) traits.push(a.trait); });
  const order = [...SLOW_FIRST].sort((a, b) => sum[b] - sum[a] || SLOW_FIRST.indexOf(a) - SLOW_FIRST.indexOf(b)), slower = order[0] === 'day' && traits.length >= 2;
  return { best: slower ? order[1] : order[0], next: slower ? 'day' : order[1], traits, notYet: traits.includes('need'), slower };
}

// ---- mining results ----
/** The real thickness of a layer, when a hole cuts it at this angle (90 is straight through). */
export const trueWidth = (length: number, angle: number): number => length * Math.sin((angle * Math.PI) / 180);
/** An example hole, grams of gold a tonne in each metre from 40 m down. Made up to practise on, and the page says so. */
export const HOLE = [0.1, 0.2, 0.4, 0.3, 0.6, 0.5, 38, 1.4, 0.7, 0.3, 0.5, 0.2, 0.4, 0.1, 0.1, 0.2], HOLE_TOP = 40;
/** The average grade of the metres from a to b, with the best one left out if asked (the length left is the metres counted). */
export function headline(a: number, b: number, noBest = false, hole = HOLE): { m: number; grade: number; best: number } { const v = hole.slice(a, b + 1), best = Math.max(...v), sum = v.reduce((x, y) => x + y, 0), m = v.length - (noBest ? 1 : 0); return { m, grade: m ? (sum - (noBest ? best : 0)) / m : 0, best }; }
/** Selling new shares: how long the money lasts after, how many shares there are, and what 1% becomes. Money in millions, price in cents. */
export function raising(cash: number, spend: number, raise: number, cents: number, shares = 500): { quarters: number; shares: number; yours: number } { const more = (raise * 100) / cents; return { quarters: (cash + raise) / spend, shares: shares + more, yours: shares / (shares + more) }; }
export const FLAGS: { t: string; yes: boolean; why: string }[] = [
  { t: '“A table of every hole drilled is attached, including five with no significant result.”', yes: true, why: 'You can see the misses as well as the hits.' },
  { t: '“Visible gold seen in the drill core. Laboratory results are six weeks away.”', yes: false, why: 'Seeing it is not measuring it. Wait for the laboratory.' },
  { t: '“12 m at 9 g/t gold. True width is estimated at 7 m.”', yes: true, why: 'They have told you how thick it is, not only how long the hole was in it.' },
  { t: '“25 m at 6 g/t gold equivalent”, with no prices or recoveries given', yes: false, why: 'Several metals have been added together. Without each grade and the prices used, you cannot check the sum.' },
  { t: '“Results are next door to a 5 million ounce mine.”', yes: false, why: 'Metal on the other side of a fence says little about this side.' },
  { t: '“Six holes, 50 m apart, all hit the same layer.”', yes: true, why: 'Several holes that agree tell you far more than one good one.' },
  { t: '“Best hole: 3 m at 60 g/t. Other holes will be reported later.”', yes: false, why: 'Picking out the best one without the rest gives no idea of the whole.' } ];
export const RUNGS: { t: string; yes: boolean; why: string }[] = [
  { t: 'Exploration target: 20 to 40 million tonnes', yes: false, why: 'This is an idea to go and test. It is not a resource.' },
  { t: 'Indicated resource: 8 million tonnes', yes: true, why: 'Indicated is known well enough to plan and study a mine.' },
  { t: 'Inferred resource: 30 million tonnes', yes: false, why: 'Inferred is too uncertain. It needs more drilling first.' },
  { t: 'Measured resource: 3 million tonnes', yes: true, why: 'Measured is the best known kind of resource.' },
  { t: 'One hole with 19 m of good grade', yes: false, why: 'A single hole is only a result. Nobody knows how far it goes.' },
  { t: 'Probable ore reserve: 6 million tonnes', yes: true, why: 'A reserve has already been through a study that showed it could be mined.' } ];

// ---- trend following and investing ----
/** The stop after each candle: the lowest price of the last `back` candles before it, and it never moves down. */
export function followStop(k: Candle[], back = 15, first = 94): number[] {
  const out: number[] = []; for (let i = 0; i < k.length; i++) { const low = i >= back ? Math.min(...k.slice(i - back, i).map((c) => c.low)) : first; out.push(Math.max(low, out[i - 1] ?? first)); } return out;
}
/** Where that stop takes you out: the first candle that trades through it. */
export function rideEnd(k: Candle[], stops: number[]): { at: number; price: number } { const i = k.findIndex((c, n) => c.low < stops[n]); return i < 0 ? { at: k.length - 1, price: k[k.length - 1].close } : { at: i, price: Math.min(k[i].open, stops[i]) }; }
/** One candle in words, for the beginner's chart. */
export function candleWords(c: Candle, before: Candle | undefined, usual: number): string {
  const size = c.high - c.low, top = c.high - Math.max(c.open, c.close), under = Math.min(c.open, c.close) - c.low, ch = before ? 100 * (c.close / before.close - 1) : 0;
  const way = Math.abs(c.close - c.open) < size * 0.1 ? 'It closed about where it opened, so neither side won.' : c.close > c.open ? 'It closed higher than it opened: buyers won the day.' : 'It closed lower than it opened: sellers won the day.';
  const wick = top > size * 0.5 ? ' Price went well above that and was pushed back down.' : under > size * 0.5 ? ' Price went well below that and was pushed back up.' : '';
  const big = usual > 0 ? (size > usual * 1.5 ? ' A much bigger day than usual.' : size < usual * 0.6 ? ' A quieter day than usual.' : ' An ordinary sized day.') : '';
  return `${way}${wick}${before ? ` It finished ${Math.abs(ch).toFixed(2)}% ${ch >= 0 ? 'above' : 'below'} the day before.` : ''}${big}`;
}
