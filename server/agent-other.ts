// "Any AI": runs the chart agent on any provider that speaks the OpenAI Chat Completions format
// (OpenAI, Google Gemini's OpenAI-compatible address, OpenRouter, Groq, a local Ollama or LM Studio, and others).
// Request and response fields are from OpenAI's API reference: POST {base}/chat/completions with `messages` and
// `tools` ({ type: 'function', function: { name, description, parameters } }); the reply's
// choices[0].message.tool_calls[] ({ id, function: { name, arguments } }) are answered with
// { role: 'tool', tool_call_id, content }.
// The AI gets exactly the chart tools it is handed here and nothing else: no shell, no files, no orders.
// The key is sent only to the address the owner typed and is never logged.

export interface ToolDef { name: string; description?: string; inputSchema?: unknown }
export type OtherFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; json: () => Promise<any>; text?: () => Promise<string> }>;

/** Ready-made addresses for the Settings screen. The owner can type any other OpenAI-compatible address. */
export const AI_PRESETS: { name: string; url: string; model: string; needsKey: boolean }[] = [
  { name: 'OpenAI (ChatGPT models)', url: 'https://api.openai.com/v1', model: 'gpt-4o', needsKey: true },
  { name: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-pro', needsKey: true },
  { name: 'OpenRouter (many models)', url: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o', needsKey: true },
  { name: 'Ollama on this computer', url: 'http://127.0.0.1:11434/v1', model: 'llama3.1', needsKey: false },
];

export function cleanBase(url: string): string {
  const u = new URL(String(url || '').trim()); // throws on rubbish
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('The AI address must start with https:// (http:// is only allowed for an AI running on this computer)');
  if (u.username || u.password) throw new Error('Do not put a key in the AI address');
  return (u.origin + u.pathname).replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

export async function runOtherAi(o: {
  baseUrl: string; key: string; model: string; system: string; prompt: string; tools: ToolDef[];
  callTool: (name: string, args: any) => Promise<unknown>;
  onText: (text: string) => void; onTool: (name: string, input: unknown) => void;
  signal?: AbortSignal; fetchImpl?: OtherFetch; maxRounds?: number;
}): Promise<string> {
  const f = o.fetchImpl || ((globalThis as any).fetch as OtherFetch);
  const url = `${cleanBase(o.baseUrl)}/chat/completions`;
  const allowed = new Set(o.tools.map((t) => t.name));
  const tools = o.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.inputSchema || { type: 'object', properties: {} } } }));
  const messages: any[] = [{ role: 'system', content: o.system }, { role: 'user', content: o.prompt }];
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (o.key) headers.Authorization = `Bearer ${o.key}`;
  let last = '';
  for (let round = 0; round < (o.maxRounds ?? 40); round++) {
    const res = await f(url, { method: 'POST', headers, body: JSON.stringify({ model: o.model, messages, tools, tool_choice: 'auto' }), signal: o.signal });
    if (!res.ok) {
      let why = '';
      try { const b = await res.json(); why = String(b?.error?.message || b?.message || ''); } catch { /* no readable body */ }
      if (o.key) why = why.split(o.key).join('[key]'); // some services echo the key back in the error
      if (res.status === 401 || res.status === 403) throw new Error(`The AI service refused the key (${res.status}). Check the key and the address in Settings, Connections.${why ? ` It said: ${why.slice(0, 200)}` : ''}`);
      if (res.status === 404) throw new Error(`The AI service did not recognise the address or the model "${o.model}" (404).${why ? ` It said: ${why.slice(0, 200)}` : ''}`);
      throw new Error(`The AI service answered ${res.status}${why ? `: ${why.slice(0, 300)}` : ''}`);
    }
    const msg = (await res.json())?.choices?.[0]?.message;
    if (!msg) throw new Error('The AI service sent an answer Boobook could not read. Is the address an OpenAI-compatible one?');
    const text = typeof msg.content === 'string' ? msg.content.trim() : '';
    if (text) { last = text; o.onText(text); }
    const calls: any[] = Array.isArray(msg.tool_calls) ? msg.tool_calls.filter((c: any) => c?.function?.name) : [];
    if (!calls.length) return last;
    messages.push({ role: 'assistant', content: msg.content ?? null, tool_calls: calls });
    for (const c of calls) {
      const name = String(c.function.name);
      let out: unknown;
      if (!allowed.has(name)) out = { error: `There is no tool called ${name}` }; // only the chart tools, whatever the model asks for
      else {
        let args: any = {};
        try { args = c.function.arguments ? JSON.parse(c.function.arguments) : {}; } catch { args = null; }
        if (args === null || typeof args !== 'object') out = { error: 'The tool arguments were not valid JSON' };
        else { o.onTool(name, args); try { out = await o.callTool(name, args); } catch (e) { out = { error: (e as Error).message }; } }
      }
      // this kind of connection takes tool results as text only, so a chart picture is left out and its description in words is kept
      if (out && typeof out === 'object' && '__image' in (out as any)) out = { ...(out as any), __image: undefined, picture: 'This AI connection cannot be sent pictures. Everything drawn is listed in `shows`.' };
      messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(out ?? null).slice(0, 60000) });
    }
  }
  throw new Error('Stopped: the AI kept calling tools without finishing.');
}
