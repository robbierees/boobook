// Requests to a broker's own program running on THIS computer over https, such as the Interactive Brokers gateway. Such a program makes
// its own certificate, which nothing outside has signed, so the usual check would refuse it. It is skipped for this computer's own
// address and nowhere else: anything on the internet still goes through the normal fetch with every check on.
import https from 'node:https';
import type { BrokerFetch } from './broker';

export const isThisComputer = (host: string) => /^(127\.0\.0\.1|localhost|\[::1\])$/.test(host);
export const ownProgram = (url: string) => { const u = new URL(url); return u.protocol === 'https:' && isThisComputer(u.hostname); };
export const hereFetch: BrokerFetch = (url, init) => new Promise((ok, no) => {
  if (!ownProgram(url)) { no(new Error('hereFetch is only for a program on this computer')); return; }
  const r = https.request(url, { method: init.method, headers: { 'User-Agent': 'Boobook', ...init.headers, ...(init.body === undefined ? {} : { 'Content-Length': String(Buffer.byteLength(init.body)) }) }, signal: init.signal, rejectUnauthorized: false }, (res) => {
    const parts: Buffer[] = []; res.on('data', (d) => parts.push(d)); res.on('error', no);
    res.on('end', () => { const status = res.statusCode || 0, text = Buffer.concat(parts).toString('utf8'); if (status >= 300 && status < 400) { no(new Error('it sent us to another address')); return; } ok({ status, ok: status >= 200 && status < 300, text: async () => text, headers: { get: (n) => { const v = res.headers[n.toLowerCase()]; return Array.isArray(v) ? v.join(', ') : v ?? null; } } }); });
  });
  r.on('error', no); r.end(init.body);
});
