import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { emptyNote } from '../../shared/types.ts';
import { llmStatus } from '../src/extract/index.ts';
import { getLlmConfig, setLlmTimeoutMs } from '../src/llm/client.ts';
import { blockedFetch, extract, fetchCalls } from './helpers.ts';

const KEYS = ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'LLM_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL'];
afterEach(() => {
  for (const k of KEYS) delete process.env[k];
  globalThis.fetch = blockedFetch;
});

function mockLlm(content: unknown) {
  let body: any = null;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200 });
  }) as typeof fetch;
  return () => body;
}

test('no key (or empty-string keys): keySet false and no network call', async () => {
  process.env.OPENAI_API_KEY = '';
  process.env.GEMINI_API_KEY = '   ';
  assert.deepEqual(llmStatus(), { keySet: false, provider: null, model: null });
  const before = fetchCalls();
  const r = await extract('36 missing hai', emptyNote(), { speaker: 'doctor' });
  assert.equal(r.engine, 'rules');
  assert.equal(fetchCalls(), before);
});

test('provider config: OpenAI, Gemini, custom; key never exposed by llmStatus', () => {
  assert.equal(getLlmConfig({ GEMINI_API_KEY: 'g' })?.model, 'gemini-2.0-flash');
  assert.equal(getLlmConfig({ LLM_API_KEY: 'k', LLM_BASE_URL: 'http://x/v1/', LLM_MODEL: 'm' })?.baseUrl, 'http://x/v1');
  assert.equal(getLlmConfig({ LLM_API_KEY: 'k' }), null);
  process.env.OPENAI_API_KEY = 'sk-secret';
  const s = llmStatus();
  assert.deepEqual(s, { keySet: true, provider: 'openai', model: 'gpt-4o-mini' });
  assert.ok(!JSON.stringify(s).includes('sk-secret'));
});

test('LLM output goes through the same safety rules', async () => {
  process.env.OPENAI_API_KEY = 'sk-test';
  const sent = mockLlm({
    speaker: 'doctor',
    teeth: [{ tooth: '36', status: 'rct_planned', findings: ['deep caries'] }],
    plan: [{ procedure: 'Root canal treatment', tooth: '36' }],
    prescriptions: [{ drug: 'Hexidine mouthwash', dose: '15 ml', frequency: 'Twice daily' }],
    allergies: [],
    nextVisit: null,
  });
  const note = emptyNote();
  note.allergies = ['Penicillin'];
  const r = await extract('Neeche left side ka six, deep caries hai, RCT karna padega. Hexidine mouthwash 15 ml din mein do baar.', note, { speaker: 'doctor' });
  assert.equal(r.engine, 'llm');
  assert.equal(r.note.teeth['36'].needsConfirm, true);
  assert.equal(r.note.teeth['36'].ask, 'You said lower left six. Tooth 36?');
  assert.equal(r.note.prescriptions[0].ask, 'Hexidine 15 ml. Fifteen or fifty?');
  // the model sees only the line, recent lines and the clinical note
  const body = sent();
  assert.deepEqual(Object.keys(JSON.parse(body.messages[1].content)).sort(), ['currentLine', 'mode', 'note', 'recentLines', 'speakerHint']);
  assert.equal(body.response_format.type, 'json_object');
});

test('LLM-invented drug and allergy conflict are flagged by our rules', async () => {
  process.env.GEMINI_API_KEY = 'g-test';
  mockLlm({ speaker: 'doctor', teeth: [], plan: [], prescriptions: [{ drug: 'Augmentin', dose: '625 mg' }], allergies: ['Penicillin'], nextVisit: null });
  const r = await extract('kuch antibiotic de dete hain', emptyNote(), { speaker: 'doctor' });
  assert.equal(r.note.prescriptions[0].needsConfirm, true);
  assert.deepEqual(r.note.alerts, ['Penicillin allergy: Augmentin prescribed']);
});

test('LLM error or timeout falls back to rules with a warning', async () => {
  process.env.OPENAI_API_KEY = 'sk-test';
  globalThis.fetch = (async () => new Response('nope', { status: 500 })) as typeof fetch;
  const r = await extract('36 missing hai', emptyNote(), { speaker: 'doctor' });
  assert.equal(r.engine, 'rules');
  assert.equal(r.warning, 'AI unavailable, used built-in rules');
  assert.equal(r.note.teeth['36'].status, 'missing');
  setLlmTimeoutMs(30);
  globalThis.fetch = ((_u: unknown, init?: RequestInit) =>
    new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))))) as typeof fetch;
  const t = await extract('46 missing hai', emptyNote(), { speaker: 'doctor' });
  assert.equal(t.warning, 'AI unavailable, used built-in rules');
  assert.equal(t.note.teeth['46'].status, 'missing');
  setLlmTimeoutMs(8000);
});
