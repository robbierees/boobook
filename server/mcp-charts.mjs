// Tiny bridge that gives the AI agent its chart tools (and nothing else).
// Claude Code starts this file and talks to it over stdin/stdout using the MCP protocol
// (one JSON message per line). Every tool call is forwarded to the local my-charts server.
import readline from 'node:readline';

const BASE = process.env.MYCHARTS_URL;
const TOKEN = process.env.MYCHARTS_AGENT_TOKEN;

async function call(path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-token': TOKEN },
    body: JSON.stringify(body ?? {}),
  });
  return r.json();
}

function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return; // notification: nothing to answer
  try {
    if (m.method === 'initialize') {
      send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'charts', version: '1.0.0' } } });
    } else if (m.method === 'ping') {
      send({ jsonrpc: '2.0', id: m.id, result: {} });
    } else if (m.method === 'tools/list') {
      const r = await call('/agent-tools/list');
      send({ jsonrpc: '2.0', id: m.id, result: { tools: r.tools } });
    } else if (m.method === 'tools/call') {
      const r = await call('/agent-tools/call', { name: m.params?.name, args: m.params?.arguments || {} });
      const out = r.result ?? { error: r.error }, content = [];
      if (out && typeof out === 'object' && typeof out.__image === 'string') { content.push({ type: 'image', data: out.__image, mimeType: 'image/png' }); delete out.__image; } // a chart picture the AI can look at
      content.push({ type: 'text', text: JSON.stringify(out) });
      send({ jsonrpc: '2.0', id: m.id, result: { content, isError: !!r.error } });
    } else {
      send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
    }
  } catch (e) {
    send({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: String(e?.message || e) } });
  }
});
rl.on('close', () => process.exit(0));
