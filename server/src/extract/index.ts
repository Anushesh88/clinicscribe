// Extraction entry points used by the server routes. Keep these three exports stable.
import type {
  Change,
  CommandRequest,
  CommandResponse,
  DentalNote,
  Engine,
  ExtractRequest,
  ExtractResponse,
  Speaker,
} from '../../../shared/types.ts';
import { chatJson, getLlmConfig } from '../llm/client.ts';
import { buildCommandUser, COMMAND_SYSTEM } from '../llm/prompts.ts';
import { toHinglish } from './hinglish.ts';
import { runCommandRules } from './commands.ts';
import { llmDelta } from './llmDelta.ts';
import { applyDelta, finalizeNote, sanitizeNote } from './note.ts';
import { rulesDelta, type SegmentInput } from './rules.ts';

export const LLM_WARNING = 'AI unavailable, used built-in rules';

function toInput(req: ExtractRequest): SegmentInput {
  const r = (req ?? {}) as Partial<ExtractRequest>;
  const hint = r.speakerHint === 'doctor' || r.speakerHint === 'patient' || r.speakerHint === 'unknown' ? r.speakerHint : undefined;
  return {
    text: typeof r.text === 'string' ? r.text.slice(0, 2000) : '',
    note: sanitizeNote(r.note),
    mode: r.mode === 'dictation' ? 'dictation' : 'conversation',
    speakerHint: hint as Speaker | undefined,
    recent: Array.isArray(r.recent) ? r.recent.filter((x): x is string => typeof x === 'string').slice(-6).map((x) => x.slice(0, 500)) : undefined,
  };
}

/** Free text shown to people is Hinglish; Devanagari only reaches the note through dictated notes. */
function readable<T extends { note: DentalNote; changes: Change[] }>(res: T): T {
  res.note.notes = res.note.notes.map(toHinglish);
  for (const c of res.changes) c.label = toHinglish(c.label);
  return res;
}

export async function extractSegment(req: ExtractRequest): Promise<ExtractResponse> {
  const input = toInput(req);
  const rules = rulesDelta(input);
  let { delta, speaker } = rules;
  let engine: Engine = 'rules';
  let warning: string | undefined;
  const cfg = getLlmConfig();
  // Self-corrections ("nahi, 625") are resolved deterministically by the rules.
  const isCorrection = rules.delta.renames.length > 0 || rules.delta.rxUpdate?.correction === true;
  if (cfg && input.text.trim() && !isCorrection) {
    try {
      const r = await llmDelta(input, rules, cfg);
      delta = r.delta;
      speaker = r.speaker;
      engine = 'llm';
    } catch {
      warning = LLM_WARNING;
    }
  }
  const note = input.note;
  const changes = applyDelta(note, delta, input.text);
  finalizeNote(note, changes);
  const res: ExtractResponse = { note, changes, speaker, engine };
  if (warning) res.warning = warning;
  return readable(res);
}

export async function runCommand(req: CommandRequest): Promise<CommandResponse> {
  const res = readable(await runCommandRaw(req));
  res.reply = toHinglish(res.reply);
  if (res.readText) res.readText = toHinglish(res.readText);
  return res;
}

async function runCommandRaw(req: CommandRequest): Promise<CommandResponse> {
  const r = (req ?? {}) as Partial<CommandRequest>;
  const safe: CommandRequest = {
    text: typeof r.text === 'string' ? r.text.slice(0, 1000) : '',
    note: sanitizeNote(r.note),
    phase: r.phase === 'review' ? 'review' : 'consult',
    lang: r.lang === 'en-IN' || r.lang === 'ta-IN' ? r.lang : 'hi-IN',
    focus: r.focus && typeof r.focus === 'object' && typeof r.focus.key === 'string' && typeof r.focus.kind === 'string' ? { kind: r.focus.kind, key: r.focus.key } : null,
  };
  const res = runCommandRules(safe);
  const cfg = getLlmConfig();
  if (res.action !== 'unknown' || !cfg || !safe.text.trim()) return res;
  // Rules did not understand: let the LLM rewrite it into a canonical command, then run the rules again.
  try {
    const out = (await chatJson(cfg, COMMAND_SYSTEM, buildCommandUser(safe.text, safe.note))) as { command?: unknown };
    const cmd = typeof out?.command === 'string' ? out.command.slice(0, 300) : '';
    if (!cmd || /^unknown$/i.test(cmd.trim())) return res;
    const again = runCommandRules({ ...safe, text: cmd });
    return again.action === 'unknown' ? res : { ...again, engine: 'llm' };
  } catch {
    return res;
  }
}

export function llmStatus(): { keySet: boolean; provider: string | null; model: string | null } {
  const cfg = getLlmConfig();
  return { keySet: !!cfg, provider: cfg?.provider ?? null, model: cfg?.model ?? null };
}
