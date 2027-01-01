"""A pretend MetaTrader 5 for the tests: the same names, fields and answers as MetaQuotes' official package pages show. No broker, no network."""
import math, os, time
from types import SimpleNamespace as N

AHEAD = int(os.environ.get("FAKE_MT5_AHEAD", "7200")); DEMO = os.environ.get("FAKE_MT5_LIVE") != "1"; QUIET = os.environ.get("FAKE_MT5_SHUT") == "1"
for i, n in enumerate(["BUY", "SELL", "BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"]): globals()["ORDER_TYPE_" + n] = i
STEP = {"M1": 60, "M5": 300, "M15": 900, "M30": 1800, "H1": 3600, "H2": 7200, "H4": 14400, "D1": 86400, "W1": 604800, "MN1": 2592000}
for n in STEP: globals()["TIMEFRAME_" + n] = n
POSITION_TYPE_BUY, POSITION_TYPE_SELL = 0, 1
ACCOUNT_TRADE_MODE_DEMO, ACCOUNT_MARGIN_MODE_RETAIL_HEDGING = 0, 2
SYMBOL_CALC_MODE_FOREX, SYMBOL_CALC_MODE_CFD, SYMBOL_CALC_MODE_FUTURES = 0, 2, 1
TRADE_ACTION_DEAL, TRADE_ACTION_PENDING, TRADE_ACTION_SLTP, TRADE_ACTION_MODIFY, TRADE_ACTION_REMOVE = 1, 5, 6, 7, 8
ORDER_TIME_GTC, ORDER_FILLING_FOK, ORDER_FILLING_IOC, ORDER_FILLING_RETURN = 0, 0, 1, 2
TRADE_RETCODE_PLACED, TRADE_RETCODE_DONE, TRADE_RETCODE_DONE_PARTIAL = 10008, 10009, 10010
at = lambda t: round(1.1 + 0.02 * math.sin(t / 50000) + 0.003 * math.sin(t / 1700), 5)
SYMS = [N(name=n, description=d, digits=5, currency_base=b, currency_profit=c, trade_contract_size=s, volume_min=0.01, volume_max=500.0, volume_step=0.01, trade_calc_mode=m, visible=True, filling_mode=1, spread=17)
        for n, d, b, c, s, m in [("EURUSD.a", "Euro", "EUR", "USD", 100000.0, 0), ("AUDUSD.a", "Aussie", "AUD", "USD", 100000.0, 0), ("SPI.fut", "A future", "AUD", "AUD", 25.0, 1)]]
pos, orders, seq = [], [], [557416535]
now = lambda: time.time() + AHEAD
initialize = lambda *a, **k: True
shutdown = lambda: None
terminal_info = lambda: N(connected=True)
last_error = lambda: (1, "Success")
account_info = lambda: N(trade_mode=0 if DEMO else 2, balance=5000.0, profit=0.0, currency="AUD", margin_mode=2)
symbols_get = lambda *a: tuple(SYMS)
symbol_info = lambda n: next((s for s in SYMS if s.name == n), None)
symbol_select = lambda n, on: True
def symbol_info_tick(n):
    p = at(math.floor(time.time() / 60) * 60)
    return N(time=int(now() - (200000 if QUIET else 0)), bid=p, ask=round(p + 0.0001, 5), last=0.0)
def copy_rates_from(symbol, tf, frm, count):
    s, out, small = STEP[tf], [], 60; anchor = 4 * 86400 if tf == "W1" else 0; t = (min(frm, int(now())) - anchor) // s * s + anchor
    small = 60 if s <= 14400 else 900
    while len(out) < count:
        x = [at(u - AHEAD) for u in range(t, min(t + s, int(now()) + 1), small)]
        out.append(dict(time=t, open=x[0], high=max(x), low=min(x), close=x[-1], tick_volume=5)); t -= s
    return out[::-1]
positions_get = lambda ticket=None: tuple(p for p in pos if ticket in (None, p.ticket))
orders_get = lambda ticket=None: tuple(o for o in orders if ticket in (None, o.ticket))
def order_send(r):
    done = lambda i: N(retcode=10009, order=i, price=r.get("price", 0), comment="Request executed"); a = r["action"]
    if a == TRADE_ACTION_DEAL and "position" in r:
        p = positions_get(r["position"])[0]
        if p.type == r["type"]: return N(retcode=10013, order=0, price=0, comment="Invalid request")
        p.volume = round(p.volume - r["volume"], 2)
        if p.volume <= 0: pos.remove(p)
        return done(seq[0])
    if a in (TRADE_ACTION_DEAL, TRADE_ACTION_PENDING):
        if round(r["volume"] * 100, 6) % 1: return N(retcode=10014, order=0, price=0, comment="Invalid volume")
        seq[0] += 1; x = dict(ticket=seq[0], symbol=r["symbol"], type=r["type"], price_open=r["price"], sl=r["sl"], tp=r["tp"], comment=r["comment"])
        if a == TRADE_ACTION_DEAL: pos.append(N(**x, volume=r["volume"], time=int(now()), identifier=seq[0]))
        else: orders.append(N(**x, volume_current=r["volume"], time_setup=int(now())))
        return done(seq[0])
    if a == TRADE_ACTION_REMOVE: orders.remove(orders_get(r["order"])[0]); return done(r["order"])
    x = positions_get(r["position"])[0] if a == TRADE_ACTION_SLTP else orders_get(r["order"])[0]; x.sl, x.tp = r["sl"], r["tp"]; return done(x.ticket)
