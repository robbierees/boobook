"""Links Boobook to MetaTrader 5 on this Windows PC. Works with any broker that gives you MetaTrader 5.

  1. Open MetaTrader 5 and sign in (your DEMO account first).
  2. In a terminal:   pip install MetaTrader5
  3. Then:            python brokers/mt5-bridge.py
  4. Copy the key it prints into Boobook: Settings, Connections, MetaTrader 5.
Keep the window open while you use Boobook. Close it to disconnect.

It reads only. To let it pass on orders as well, start it with:   python brokers/mt5-bridge.py --orders
(Boobook still keeps orders locked until Trading is on and the order test has passed on a demo account.)

It answers this computer only, refuses web pages, and wants the key on every request. Your MetaTrader password is never asked for.
Written from MetaQuotes' own pages: https://www.mql5.com/en/docs/python_metatrader5
"""
import hmac, json, math, os, secrets, sys, threading, time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

try:
    import MetaTrader5 as mt5
except ImportError:
    sys.exit("The MetaTrader 5 package is missing. Run:  pip install MetaTrader5   (Windows only)")

PORT = int(os.environ.get("BOOBOOK_MT5_PORT", "4781"))
ORDERS = "--orders" in sys.argv
DATA = os.environ.get("MYCHARTS_DATA") or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")
KEY_FILE, CLOCK_FILE = os.path.join(DATA, "mt5-bridge-key.txt"), os.path.join(DATA, "mt5-clock.json")
LOCK = threading.Lock()  # the MetaTrader package takes one question at a time


def read_key():
    try:
        with open(KEY_FILE, encoding="utf8") as f:
            k = f.read().strip()
        if len(k) >= 30:
            return k
    except OSError:
        pass
    os.makedirs(DATA, exist_ok=True)
    k = secrets.token_urlsafe(32)
    fd = os.open(KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf8") as f:
        f.write(k)
    return k


class Say(Exception):
    """A clear answer that is not a success. 4xx = nothing was done. 5xx = it may or may not have been."""
    def __init__(self, code, why):
        super().__init__(why)
        self.code = code


# ---- time. MetaTrader stamps everything with the broker's own clock, not UTC, whatever its pages say. The gap is measured from live prices.
def us_summer(utc):
    """Is New York on summer time at this moment (Unix seconds, UTC)?"""
    y = datetime.fromtimestamp(utc, timezone.utc).year
    march, nov = datetime(y, 3, 1, tzinfo=timezone.utc), datetime(y, 11, 1, tzinfo=timezone.utc)
    start = march + timedelta(days=(6 - march.weekday()) % 7 + 7, hours=7)
    end = nov + timedelta(days=(6 - nov.weekday()) % 7, hours=6)
    return start.timestamp() <= utc < end.timestamp()


class Clock:
    """Most forex brokers run 7 hours ahead of New York, so their day ends when New York closes. That moves with New York's summer time."""
    def __init__(self):
        self.gap, self.at, self.new_york = None, 0, False  # gap = seconds ahead of UTC right now
        try:  # what it was last time, so charts also open on a weekend, when no price is moving
            with open(CLOCK_FILE, encoding="utf8") as f:
                was = json.load(f)
            self.new_york = was["new_york"] is True
            self.gap = (10800 if us_summer(time.time()) else 7200) if self.new_york else int(was["gap"])
        except (OSError, ValueError, KeyError, TypeError):
            pass

    def see(self, tick_time):
        d = tick_time - time.time()
        g = round(d / 1800) * 1800
        if abs(d - g) <= 90 and abs(g) <= 14 * 3600 and (self.gap is None or g > self.gap or time.time() - self.at > 3600):  # an old price looks like a smaller gap, so the biggest wins
            self.gap, self.at = g, time.time()
            self.new_york = g == (10800 if us_summer(time.time()) else 7200)
            try:
                with open(CLOCK_FILE, "w", encoding="utf8") as f:
                    json.dump({"gap": g, "new_york": self.new_york}, f)
            except OSError:
                pass

    def ahead(self, utc):
        if self.gap is None:
            raise Say(503, "The broker's clock is not known yet because no live price has arrived. Try again when a market is open.")
        return (10800 if us_summer(utc) else 7200) if self.new_york else self.gap

    def utc(self, server):
        return int(server - self.ahead(server - self.ahead(server)))

    def server(self, utc):
        return int(utc + self.ahead(utc))


CLOCK = Clock()
TFS = {n: getattr(mt5, "TIMEFRAME_" + n) for n in ("M1", "M5", "M15", "M30", "H1", "H2", "H4", "D1", "W1", "MN1")}


def need(x, what):
    if x is None:
        raise Say(502, f"MetaTrader 5 could not {what}: {mt5.last_error()}")
    return x


def link():
    if mt5.terminal_info() is None and not mt5.initialize():
        raise Say(503, "MetaTrader 5 is not open, or not signed in")


def symbol(name):
    i = mt5.symbol_info(name)
    if i is None:
        raise Say(404, f"{name} is not a market here")
    if not i.visible and not mt5.symbol_select(name, True):
        raise Say(422, f"MetaTrader 5 would not show {name}")
    return i


def tick(name):
    symbol(name)
    t = mt5.symbol_info_tick(name)
    if t is None or not t.time:
        return None
    CLOCK.see(t.time)
    return t


def learn_clock():
    """Before any candle is given: look at a few busy markets for a fresh price."""
    if CLOCK.gap is not None:
        return
    names = [s.name for s in (mt5.symbols_get() or []) if s.visible][:25]
    for n in names:
        tick(n)


# ---- what Boobook may ask
PLAIN = [getattr(mt5, n) for n in ("SYMBOL_CALC_MODE_FOREX", "SYMBOL_CALC_MODE_FOREX_NO_LEVERAGE", "SYMBOL_CALC_MODE_CFD", "SYMBOL_CALC_MODE_CFDINDEX", "SYMBOL_CALC_MODE_CFDLEVERAGE") if hasattr(mt5, n)]


def markets(_):
    out = []
    for s in need(mt5.symbols_get(), "list its markets"):
        plain = s.trade_calc_mode in PLAIN and s.trade_contract_size > 0  # profit is simply price move x contract x lots. Others get no sizes, so Boobook will not trade them
        out.append({"symbol": s.name, "about": s.description, "digits": s.digits, "base": s.currency_base, "currency": s.currency_profit, "lot": s.trade_contract_size if plain else None,
                    "min": s.volume_min if plain else None, "max": s.volume_max if plain else None, "step": s.volume_step if plain else None, "pair": s.trade_calc_mode in PLAIN[:2]})
    return out


def prices(q):
    out = []
    for n in [x for x in q.get("symbols", "").split("|") if x][:60]:
        t = tick(n)
        if t is None:
            continue
        out.append({"symbol": n, "bid": t.bid, "ask": t.ask, "last": t.last, "age": None if CLOCK.gap is None else int(time.time() - CLOCK.utc(t.time))})
    return out


def candles(q):
    tf, n = TFS.get(q.get("tf", "")), max(1, min(5000, int(q.get("count", "500"))))
    if tf is None:
        raise Say(400, "no such timeframe")
    symbol(q["symbol"]); learn_clock()
    rows = need(mt5.copy_rates_from(q["symbol"], tf, CLOCK.server(int(q["to"]) - 1), n), "read those candles")
    return [[CLOCK.utc(int(r["time"])), float(r["open"]), float(r["high"]), float(r["low"]), float(r["close"]), int(r["tick_volume"])] for r in rows]


def account(_):
    a = need(mt5.account_info(), "read the account"); learn_clock()
    buy, out = (mt5.ORDER_TYPE_BUY, mt5.ORDER_TYPE_BUY_LIMIT, mt5.ORDER_TYPE_BUY_STOP), []
    kinds = {mt5.ORDER_TYPE_BUY_LIMIT: "limit", mt5.ORDER_TYPE_SELL_LIMIT: "limit", mt5.ORDER_TYPE_BUY_STOP: "stop", mt5.ORDER_TYPE_SELL_STOP: "stop"}
    for p in need(mt5.positions_get(), "read your trades"):
        out.append({"id": p.ticket, "kind": "position", "symbol": p.symbol, "side": "buy" if p.type == mt5.POSITION_TYPE_BUY else "sell", "lots": p.volume, "price": p.price_open, "sl": p.sl, "tp": p.tp, "at": CLOCK.utc(p.time), "tag": p.comment, "from": p.identifier})
    for o in need(mt5.orders_get(), "read your waiting orders"):
        if o.type in kinds:
            out.append({"id": o.ticket, "kind": "order", "type": kinds[o.type], "symbol": o.symbol, "side": "buy" if o.type in buy else "sell", "lots": o.volume_current, "price": o.price_open, "sl": o.sl, "tp": o.tp, "at": CLOCK.utc(o.time_setup), "tag": o.comment})
    return {"demo": a.trade_mode == mt5.ACCOUNT_TRADE_MODE_DEMO, "balance": a.balance, "profit": a.profit, "currency": a.currency, "netting": a.margin_mode != mt5.ACCOUNT_MARGIN_MODE_RETAIL_HEDGING, "orders": ORDERS, "trades": out}


# ---- orders, only when started with --orders
UNCLEAR = {10011, 10012, 10031}  # an error while it was being handled, timed out, no connection


def send(r):
    if not ORDERS:
        raise Say(403, "The MetaTrader link is reading only. Start it with --orders to allow orders")
    x = mt5.order_send(r)
    if x is None:
        raise Say(502, f"MetaTrader 5 gave no answer: {mt5.last_error()}")
    if x.retcode in (mt5.TRADE_RETCODE_DONE, mt5.TRADE_RETCODE_DONE_PARTIAL, mt5.TRADE_RETCODE_PLACED):
        return {"id": x.order, "price": x.price}
    raise Say(504 if x.retcode in UNCLEAR else 422, f"{x.comment or 'refused'} ({x.retcode})")


def filling(i):  # which ways of filling this market allows: 1 = all or nothing, 2 = as much as there is
    return mt5.ORDER_FILLING_FOK if i.filling_mode & 1 else mt5.ORDER_FILLING_IOC if i.filling_mode & 2 else mt5.ORDER_FILLING_RETURN


def deal(name, side, lots, extra):
    i, t = symbol(name), tick(name)
    if t is None:
        raise Say(422, "no price right now")
    return send({"action": mt5.TRADE_ACTION_DEAL, "symbol": name, "volume": lots, "type": mt5.ORDER_TYPE_BUY if side == "buy" else mt5.ORDER_TYPE_SELL, "price": t.ask if side == "buy" else t.bid,
                 "deviation": max(20, int(i.spread) * 3), "type_time": mt5.ORDER_TIME_GTC, "type_filling": filling(i), **extra})


def number(v, what, zero=False):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0 or (v == 0 and not zero):
        raise Say(400, f"{what} is not a proper number")
    return float(v)


def place(b):
    side, kind, name = b.get("side"), b.get("type"), str(b.get("symbol"))
    if side not in ("buy", "sell") or kind not in ("market", "limit", "stop"):
        raise Say(400, "not an order this link knows")
    lots, more = number(b.get("lots"), "The size"), {"sl": number(b.get("sl"), "The stop"), "tp": number(b.get("tp"), "The target"), "comment": str(b.get("tag", ""))[:20]}
    if kind == "market":
        return deal(name, side, lots, more)
    symbol(name)
    return send({"action": mt5.TRADE_ACTION_PENDING, "symbol": name, "volume": lots, "type": getattr(mt5, f"ORDER_TYPE_{side.upper()}_{kind.upper()}"), "price": number(b.get("entry"), "The price"), "type_time": mt5.ORDER_TIME_GTC, "type_filling": mt5.ORDER_FILLING_RETURN, **more})


def one(kind, ticket):
    l = mt5.positions_get(ticket=ticket) if kind == "positions" else mt5.orders_get(ticket=ticket)
    if not l:
        raise Say(404, "That trade is no longer open")
    return l[0]


def change(kind, ticket, b):
    x, sl, tp = one(kind, ticket), number(b.get("sl"), "The stop", True), number(b.get("tp"), "The target", True)
    if kind == "positions":
        return send({"action": mt5.TRADE_ACTION_SLTP, "position": ticket, "symbol": x.symbol, "sl": sl, "tp": tp})
    return send({"action": mt5.TRADE_ACTION_MODIFY, "order": ticket, "symbol": x.symbol, "price": x.price_open, "sl": sl, "tp": tp, "type_time": mt5.ORDER_TIME_GTC})


def close(kind, ticket, b):
    x = one(kind, ticket)
    if kind == "orders":
        return send({"action": mt5.TRADE_ACTION_REMOVE, "order": ticket})
    lots = number(b["lots"], "The size") if b.get("lots") is not None else x.volume
    return deal(x.symbol, "sell" if x.type == mt5.POSITION_TYPE_BUY else "buy", min(lots, x.volume), {"position": ticket, "comment": "Boobook close"})


class Handler(BaseHTTPRequestHandler):
    server_version, sys_version = "Boobook", ""
    key = ""

    def log_message(self, *_):  # never write addresses or keys anywhere
        pass

    def answer(self, code, body):
        d = json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(d))); self.end_headers(); self.wfile.write(d)

    def go(self, method):
        try:
            if self.headers.get("Origin") is not None or self.headers.get("Host") not in (f"127.0.0.1:{PORT}", f"localhost:{PORT}"):
                raise Say(403, "web pages may not use this")
            if not hmac.compare_digest(self.headers.get("X-Boobook-Key", "").encode(), self.key.encode()):
                raise Say(401, "wrong key")
            size = int(self.headers.get("Content-Length") or 0)
            if size > 20000:
                raise Say(413, "too long")
            b = json.loads(self.rfile.read(size) or b"{}") if size else {}
            u = urlsplit(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}; p = [unquote(x) for x in u.path.strip("/").split("/")]
            with LOCK:
                link(); self.answer(200, self.route(method, p, q, b))
        except Say as e:
            self.answer(e.code, {"message": str(e)})
        except (KeyError, ValueError, TypeError) as e:
            self.answer(400 if method == "GET" else 500, {"message": f"could not read that request ({type(e).__name__})"})

    def route(self, method, p, q, b):
        reads = {"markets": markets, "prices": prices, "candles": candles, "account": account}
        if method == "GET" and len(p) == 2 and p[0] == "v1" and p[1] in reads:
            return reads[p[1]](q)
        if p == ["v1", "orders"] and method == "POST":
            return place(b)
        if len(p) == 3 and p[0] == "v1" and p[1] in ("orders", "positions") and p[2].isdigit() and method in ("PUT", "DELETE"):
            return (change if method == "PUT" else close)(p[1], int(p[2]), b)
        raise Say(404, "no such address")

    def do_GET(self): self.go("GET")
    def do_POST(self): self.go("POST")
    def do_PUT(self): self.go("PUT")
    def do_DELETE(self): self.go("DELETE")


def main():
    if not mt5.initialize():
        sys.exit(f"Could not reach MetaTrader 5. Open it, sign in, and run this again. It said: {mt5.last_error()}")
    Handler.key = read_key(); a = mt5.account_info()
    ThreadingHTTPServer.allow_reuse_address = False
    try:
        s = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        sys.exit(f"Port {PORT} is already in use. Is this already running in another window?")
    kind = "no account" if a is None else "DEMO account" if a.trade_mode == mt5.ACCOUNT_TRADE_MODE_DEMO else "LIVE account"
    print(f"MetaTrader 5 is linked ({kind}, {'orders allowed' if ORDERS else 'reading only'}).\n\nKey for Boobook (Settings, Connections, MetaTrader 5):\n\n    {Handler.key}\n\nKeep this window open. Press Ctrl+C to stop.", flush=True)
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
