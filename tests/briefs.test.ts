// Briefings: a brief run goes to the briefings list (not the chat's memory), and a failed one says why.
// The AI here is a stand-in service on this PC that speaks the OpenAI chat format; no real AI is called.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

let app: any, agent: any, server: http.Server, events: any[] = [], asked: any[] = [], mode: 'ok' | 'fail' = 'ok';
const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 25)); };

beforeAll(async () => {
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-brief-'));
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      asked.push(JSON.parse(raw));
      if (mode === 'fail') { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":{"message":"bad key"}}'); return; }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '**Overnight** Nothing moved much.' }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { App } = await import('../server/app');
  const { Agent } = await import('../server/agent');
  app = new App(); app.feed.stop();
  app.settings.ai.provider = 'other'; app.settings.ai.otherUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`; app.settings.ai.otherModel = 'stand-in';
  agent = new Agent(app, 0, (e: any) => events.push(e));
});
afterAll(() => { server.close(); });

describe('briefings', () => {
  it('saves the morning brief, tells the phone, and keeps it out of the chat', async () => {
    const sent: string[][] = [];
    agent.notify = (title: string, body: string, key: string) => sent.push([title, body, key]);
    expect(await agent.start({ prompt: '', analyse: false, allowMore: false, brief: 'day' })).toEqual({ ok: true });
    await until(() => !agent.busy());
    const list = agent.listBriefs();
    expect(list).toHaveLength(1); expect(list[0]).toMatchObject({ kind: 'day', text: '**Overnight** Nothing moved much.' });
    expect(sent).toHaveLength(1); expect(sent[0][0]).toBe('Morning brief'); expect(sent[0][1]).toBe('Overnight Nothing moved much.');
    expect(asked[0].messages[0].content).toMatch(/You are writing a BRIEFING/); expect(asked[0].messages[1].content).toMatch(/this morning's brief/);
    expect(agent.history).toHaveLength(0); expect(agent.briefProblem).toBe('');
  });
  it('a week in review is labelled as one, newest first', async () => {
    await agent.start({ prompt: '', analyse: false, allowMore: false, brief: 'week' });
    await until(() => !agent.busy());
    expect(agent.listBriefs().map((b: any) => b.kind)).toEqual(['week', 'day']);
    expect(asked[asked.length - 1].messages[1].content).toMatch(/week in review/);
  });
  it('a failed briefing saves nothing and says why', async () => {
    mode = 'fail';
    await agent.start({ prompt: '', analyse: false, allowMore: false, brief: 'day' });
    await until(() => !agent.busy());
    expect(agent.listBriefs()).toHaveLength(2); expect(agent.briefProblem).toMatch(/key|sign|401/i);
  });
  it('does not run during replay', async () => {
    app.workspace.replay = { active: true, cursor: 1700000000 };
    expect((await agent.start({ prompt: '', analyse: false, allowMore: false, brief: 'day' })).ok).toBe(false);
    app.workspace.replay = undefined;
  });
});
