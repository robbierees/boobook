// "Any AI": the chart agent on an OpenAI-compatible service. A stand-in service answers; nothing leaves the computer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanBase, runOtherAi, type OtherFetch } from '../server/agent-other';
import { otherAiKey, saveKeys, setupStatus } from '../server/setup';

const KEY = 'fake-ai-key-1';
const TOOLS = [{ name: 'get_context', description: 'What is on screen', inputSchema: { type: 'object', properties: {} } }, { name: 'get_candles', description: 'Candles', inputSchema: { type: 'object', properties: { tf: { type: 'string' } }, required: ['tf'] } }];
const reply = (message: unknown, status = 200) => ({ status, ok: status < 300, json: async () => (status < 300 ? { choices: [{ message }] } : message) });
function service(answers: unknown[]) {
  const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
  const fetchImpl: OtherFetch = async (url, init) => { calls.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return answers[calls.length - 1] as any; };
  return { calls, fetchImpl };
}
const base = { baseUrl: 'https://api.example.com/v1/', key: KEY, model: 'some-model', system: 'SYS', prompt: 'User: hi', tools: TOOLS };

describe('any AI (OpenAI-compatible)', () => {
  it('sends the tools in OpenAI\'s format, runs the tool calls it gets back, and returns the final text', async () => {
    const net = service([
      reply({ role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_candles', arguments: '{"tf":"1h"}' } }] }),
      reply({ role: 'assistant', content: 'The trend is up.' }),
    ]);
    const tools: [string, unknown][] = [], texts: string[] = [];
    const out = await runOtherAi({ ...base, fetchImpl: net.fetchImpl, callTool: async (n, a) => { tools.push([n, a]); return { bars: 3 }; }, onText: (t) => texts.push(t), onTool: () => undefined });
    expect(out).toBe('The trend is up.'); expect(texts).toEqual(['The trend is up.']); expect(tools).toEqual([['get_candles', { tf: '1h' }]]);
    expect(net.calls[0].url).toBe('https://api.example.com/v1/chat/completions');
    expect(net.calls[0].headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(net.calls[0].body).toMatchObject({ model: 'some-model', tool_choice: 'auto', messages: [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'User: hi' }] });
    expect(net.calls[0].body.tools[1]).toEqual({ type: 'function', function: { name: 'get_candles', description: 'Candles', parameters: TOOLS[1].inputSchema } });
    expect(net.calls[1].body.messages.slice(2)).toEqual([
      { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_candles', arguments: '{"tf":"1h"}' } }] },
      { role: 'tool', tool_call_id: 'c1', content: '{"bars":3}' },
    ]);
  });

  it('never runs a tool that is not on its list, or one with broken arguments', async () => {
    const net = service([
      reply({ role: 'assistant', content: '', tool_calls: [{ id: 'a', type: 'function', function: { name: 'place_order', arguments: '{}' } }, { id: 'b', type: 'function', function: { name: 'get_candles', arguments: '{oops' } }] }),
      reply({ role: 'assistant', content: 'Done.' }),
    ]);
    let ran = 0;
    await runOtherAi({ ...base, fetchImpl: net.fetchImpl, callTool: async () => { ran++; return {}; }, onText: () => undefined, onTool: () => undefined });
    expect(ran).toBe(0);
    const sent = net.calls[1].body.messages.filter((m: any) => m.role === 'tool').map((m: any) => m.content);
    expect(sent[0]).toMatch(/no tool called place_order/); expect(sent[1]).toMatch(/not valid JSON/);
  });

  it('passes a tool error back to the AI and keeps going', async () => {
    const net = service([reply({ role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'get_context', arguments: '' } }] }), reply({ role: 'assistant', content: 'ok' })]);
    await runOtherAi({ ...base, fetchImpl: net.fetchImpl, callTool: async () => { throw new Error('Feed not connected'); }, onText: () => undefined, onTool: () => undefined });
    expect(net.calls[1].body.messages.at(-1).content).toBe('{"error":"Feed not connected"}');
  });

  it('explains a refused key without repeating the key, and stops a run that never finishes', async () => {
    const bad = service([reply({ error: { message: `Incorrect API key provided: ${KEY}` } }, 401)]);
    const e = await runOtherAi({ ...base, fetchImpl: bad.fetchImpl, callTool: async () => ({}), onText: () => undefined, onTool: () => undefined }).catch((x: Error) => x.message);
    expect(e).toMatch(/refused the key \(401\)/); expect(e).not.toContain(KEY);
    const loop = service(Array.from({ length: 5 }, () => reply({ role: 'assistant', content: null, tool_calls: [{ id: 'x', type: 'function', function: { name: 'get_context', arguments: '{}' } }] })));
    await expect(runOtherAi({ ...base, maxRounds: 3, fetchImpl: loop.fetchImpl, callTool: async () => ({}), onText: () => undefined, onTool: () => undefined })).rejects.toThrow(/without finishing/);
    expect(loop.calls.length).toBe(3);
  });

  it('sends no key header to a local model, and only accepts safe addresses', async () => {
    const net = service([reply({ role: 'assistant', content: 'hi' })]);
    await runOtherAi({ ...base, baseUrl: 'http://127.0.0.1:11434/v1', key: '', fetchImpl: net.fetchImpl, callTool: async () => ({}), onText: () => undefined, onTool: () => undefined });
    expect(net.calls[0].headers.Authorization).toBeUndefined(); expect(net.calls[0].url).toBe('http://127.0.0.1:11434/v1/chat/completions');
    expect(cleanBase('https://api.openai.com/v1/chat/completions')).toBe('https://api.openai.com/v1');
    expect(() => cleanBase('http://example.com/v1')).toThrow(/https/);
    expect(() => cleanBase('https://user:pass@example.com/v1')).toThrow(/key in the AI address/);
    expect(() => cleanBase('not a url')).toThrow();
  });

  it('saves the other AI key in this copy\'s own keys file and never shows it', () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bb-ai-')), 'keys.env');
    expect(saveKeys('', { aiOtherKey: KEY }, f)).toBeNull();
    expect(otherAiKey(f)).toBe(KEY);
    expect(JSON.stringify(setupStatus('', f))).not.toContain(KEY);
    expect((setupStatus('', f) as any).aiOther).toBe(true);
  });
});
