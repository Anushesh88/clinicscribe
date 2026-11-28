// OpenAI-compatible chat completions over fetch (no SDK). Never logs or returns the key.

export interface LlmConfig {
  provider: 'openai' | 'gemini' | 'custom';
  baseUrl: string;
  model: string;
  apiKey: string;
}

/** Empty or whitespace-only values count as unset (docker compose passes VAR=""). */
function val(v: string | undefined): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** Reads config from the environment on every call; no side effects. */
export function getLlmConfig(env: Record<string, string | undefined> = process.env): LlmConfig | null {
  const openai = val(env.OPENAI_API_KEY);
  if (openai) return { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: val(env.OPENAI_MODEL) ?? 'gpt-4o-mini', apiKey: openai };
  const gemini = val(env.GEMINI_API_KEY);
  if (gemini) {
    return { provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: val(env.GEMINI_MODEL) ?? 'gemini-2.0-flash', apiKey: gemini };
  }
  const key = val(env.LLM_API_KEY);
  const base = val(env.LLM_BASE_URL);
  const model = val(env.LLM_MODEL);
  if (key && base && model && /^https?:\/\//i.test(base)) return { provider: 'custom', baseUrl: base.replace(/\/+$/, ''), model, apiKey: key };
  return null;
}

let timeoutMs = 8000;
/** For tests only. */
export function setLlmTimeoutMs(ms: number): void {
  timeoutMs = ms;
}

function parseJsonLoose(content: string): unknown {
  const s = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(s);
  } catch {
    const a = s.indexOf('{');
    const b = s.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
    throw new Error('LLM returned invalid JSON');
  }
}

/** One JSON-mode chat completion. Throws on HTTP error, bad JSON or after the timeout (8 s). */
export async function chatJson(cfg: LlmConfig, system: string, user: string): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`LLM request failed (HTTP ${res.status})`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('LLM returned no content');
    return parseJsonLoose(content);
  } finally {
    clearTimeout(timer);
  }
}
