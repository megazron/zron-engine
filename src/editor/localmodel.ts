// The optional on-device model for Text to Game. WebLLM (Apache-2.0) runs a small instruct model on the GPU
// through WebGPU, in a worker so the editor stays responsive. The weights come from the model's public
// Hugging Face page once (no account) and the browser keeps them in its cache; after that it works offline.
// Without WebGPU, or before the download, the offline generator is used.
import { intentSchema, intentSystemPrompt, INTENT_EXAMPLES, parseIntent, type Intent } from '../engine/index';

export interface ModelChoice { id: string; label: string; sizeMB: number; licence: string; card: string }

/** Both Apache-2.0 (checked on the model cards). 4-bit weights, WebLLM builds from mlc-ai. */
export const MODELS: ModelChoice[] = [
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B Instruct', sizeMB: 880, licence: 'Apache-2.0', card: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct' },
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 0.5B Instruct (smaller, less accurate)', sizeMB: 290, licence: 'Apache-2.0', card: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct' },
];

export interface ReadTiming { loadMs: number; promptTokens: number; outputTokens: number; ms: number; tokPerS: number }

type Engine = {
  chat: { completions: { create(req: unknown): Promise<any> } };
  unload(): Promise<void>;
};

let engine: Engine | null = null;
let loadedId = '';
let loading: Promise<Engine> | null = null;
let lib: typeof import('@mlc-ai/web-llm') | null = null;

async function webllm() {
  lib ??= await import('@mlc-ai/web-llm');
  return lib;
}

/** WebGPU present and an adapter available (the model needs it; shader-f16 is used when the GPU has it). */
export async function hasWebGPU(): Promise<boolean> {
  const gpu = (navigator as any).gpu;
  if (!gpu) return false;
  try { return !!(await gpu.requestAdapter()); } catch { return false; }
}

/** True when the weights are already in this browser's cache (no download needed). */
export async function isCached(id: string): Promise<boolean> {
  try { return await (await webllm()).hasModelInCache(id); } catch { return false; }
}

export async function deleteCached(id: string) {
  if (engine && loadedId === id) { await engine.unload(); engine = null; loadedId = ''; }
  await (await webllm()).deleteModelAllInfoInCache(id);
}

export function loaded() { return engine ? loadedId : ''; }

/** Downloads (first time) and starts the model. `progress` gets 0..1 and a line of text. */
export async function load(id: string, progress: (p: number, text: string) => void): Promise<number> {
  const t0 = performance.now();
  if (engine && loadedId === id) return 0;
  if (engine) { await engine.unload(); engine = null; }
  loading = (async () => {
    const w = await webllm();
    const worker = new Worker(new URL('./localmodel-worker.ts', import.meta.url), { type: 'module' });
    const e = await w.CreateWebWorkerMLCEngine(worker, id, { initProgressCallback: (r: any) => progress(r.progress ?? 0, r.text ?? '') });
    return e as unknown as Engine;
  })();
  try { engine = await loading; loadedId = id; } finally { loading = null; }
  return performance.now() - t0;
}

/** Reads a prompt into an intent. Greedy decoding with a fixed seed: the same prompt gives the same answer. */
export async function readPrompt(prompt: string): Promise<{ intent: Intent | null; raw: string; timing: ReadTiming }> {
  if (!engine) throw new Error('model not loaded');
  const messages: { role: string; content: string }[] = [{ role: 'system', content: intentSystemPrompt() }];
  for (const ex of INTENT_EXAMPLES) messages.push({ role: 'user', content: ex.user }, { role: 'assistant', content: JSON.stringify(ex.intent) });
  messages.push({ role: 'user', content: prompt.slice(0, 600) });
  const t0 = performance.now();
  const r = await engine.chat.completions.create({
    messages,
    temperature: 0,
    seed: 7,
    max_tokens: 700,
    response_format: { type: 'json_object', schema: JSON.stringify(intentSchema) },
  });
  const ms = performance.now() - t0;
  const raw: string = r.choices?.[0]?.message?.content ?? '';
  const u = r.usage ?? {};
  const outputTokens = u.completion_tokens ?? 0;
  return {
    intent: parseIntent(raw),
    raw,
    timing: { loadMs: 0, promptTokens: u.prompt_tokens ?? 0, outputTokens, ms, tokPerS: u.extra?.decode_tokens_per_s ?? (outputTokens / (ms / 1000)) },
  };
}
