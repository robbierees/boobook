// Lets YOUR OWN AI program read your Boobook, and nothing more. Your AI program starts this file by itself and talks to it over the
// standard AI connection, MCP. Switch it on first in Boobook: Settings, Connections, "Let your own AI read Boobook". There is no order tool.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const FILE = path.join(process.env.MYCHARTS_DATA || path.join(import.meta.dirname, '..', 'data'), 'reader.json');
const OFF = 'Boobook is not sharing with your AI yet. Open Boobook, go to Settings, Connections, and switch on "Let your own AI read Boobook".';
async function call(what, body) {
  let s; try { s = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { throw new Error(OFF); } // read each time, so switching it off works at once
  if (!s.on || !s.key) throw new Error(OFF);
  let r; try { r = await fetch(`http://127.0.0.1:${Number(s.port)}/agent-tools/reader/${what}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-reader-key': s.key }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(90000) }); }
  catch (e) { throw new Error(e?.name === 'TimeoutError' ? 'Boobook took too long to answer.' : 'Boobook is not running on this computer. Start it, then ask again.'); }
  if (r.status === 403) throw new Error(OFF); return r.json();
}
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const rl = readline.createInterface({ input: process.stdin }); let busy = 0, ended = false; const finish = () => { if (ended && !busy) process.exit(0); };
rl.on('line', async (line) => {
  let m; try { m = JSON.parse(line); } catch { return; } if (m?.id === undefined || !m.method) return; busy++; // no id = a notice: nothing to answer
  try {
    if (m.method === 'initialize') send({ id: m.id, result: { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'boobook', version: '1.0.0' }, instructions: 'Reads the owner\'s own Boobook trading charts: prices, measured support and resistance, trend lines, chart pictures, indicators, screeners, calendar and news. Call about_boobook first, then find_market for exact names. Prefer these measured figures to your own memory of prices. It cannot trade. Past results are not a forecast, and nothing here is personal advice.' } });
    else if (m.method === 'ping') send({ id: m.id, result: {} });
    else if (m.method === 'tools/list') send({ id: m.id, result: { tools: (await call('list')).tools } });
    else if (m.method === 'tools/call') {
      let r; try { r = await call('call', { name: m.params?.name, args: m.params?.arguments || {} }); } catch (e) { r = { error: e.message }; }
      const out = r.error ? { error: r.error } : r.result, content = []; if (typeof out?.__image === 'string') { content.push({ type: 'image', data: out.__image, mimeType: 'image/png' }); delete out.__image; }
      content.push({ type: 'text', text: JSON.stringify(out) }); send({ id: m.id, result: { content, isError: !!r.error } });
    } else send({ id: m.id, error: { code: -32601, message: 'Method not found' } });
  } catch (e) { send({ id: m.id, error: { code: -32000, message: String(e?.message || e) } }); }
  busy--; finish();
});
rl.on('close', () => { ended = true; finish(); });
