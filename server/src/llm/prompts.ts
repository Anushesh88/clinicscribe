// Prompts for the optional LLM path. The model only sees the current line, a few recent lines and the
// clinical note (no patient name or record). Its output is validated and passed through the same
// safety rules as the rule-based extractor.
import type { DentalNote } from '../../../shared/types.ts';

export const EXTRACT_SYSTEM = `You are a dental scribe for Indian dental clinics. Speech is Hindi, English or Hinglish, in Latin or Devanagari script (Chrome often writes English words in Devanagari, e.g. "लेफ्ट" = left, "सिक्स" = six, "आरसीटी" = RCT).
Extract ONLY what the current line adds. Return one JSON object with exactly these keys:
{"speaker":"doctor|patient|unknown",
 "chiefComplaint": short English summary of the patient's complaint or null (e.g. "Pain in lower left region for 3 days; sensitivity to cold"),
 "teeth":[{"tooth":"36","status":"healthy|caries|filled|missing|rct_planned|rct_done|crown_planned|crown|extraction_planned","findings":["deep caries"]}],
 "plan":[{"procedure":"Root canal treatment|Filling|Extraction|Crown|Scaling|X-ray|...","tooth":"36" or null}],
 "prescriptions":[{"drug":"brand or generic as said","dose":"500 mg","frequency":"Once daily|Twice daily|Three times daily|1-0-1|SOS (when needed)","duration":"3 days"}],
 "allergies":["Penicillin"],
 "nextVisit":{"amount":2,"unit":"day|week|month"} or null}
Rules: FDI notation, quadrants 1 upper right, 2 upper left, 3 lower left, 4 lower right, teeth 1-8 (8 = wisdom tooth), so "lower left six" = 36.
What the patient says never creates teeth, plan or prescriptions. "filling hai/already" = filled; "filling karni hai" = caries + plan Filling; RCT = rct_planned + plan Root canal treatment; extraction/nikalna = extraction_planned + plan Extraction; crown/cap = crown_planned + plan Crown; scaling has no tooth.
"din mein do baar" = Twice daily, "ek baar" = Once daily, "teen baar" = Three times daily, "paanch din" = 5 days. If the speaker corrects themselves ("500 mg... nahi, 625 mg"), give only the final value.
Never record something the speaker negates or only asks about ("RCT nahi karna", "Augmentin mat lena", "allergy hai kya?").
Use empty arrays and null when nothing applies. Do not invent anything not said.`;

export const COMMAND_SYSTEM = `You convert a dentist's spoken command (Hindi, English or Hinglish, Latin or Devanagari) into ONE canonical English command.
Allowed forms: "mark <FDI> <missing|caries|filled|rct|extraction|crown|healthy>", "change <FDI> to <FDI>", "dose <number> <mg|ml>", "frequency <text>", "duration <n> days", "remove <drug name>", "remove tooth <FDI>", "remove plan", "remove follow up", "add follow up after <n> <days|weeks|months>", "note <text>", "read the plan", "read prescription", "read the note", "confirm <FDI or drug>", "unknown".
Return JSON: {"command":"..."}. Use "unknown" if the request does not fit.`;

function compactNote(note: DentalNote): unknown {
  return {
    chiefComplaint: note.chiefComplaint?.value ?? null,
    teeth: Object.values(note.teeth).map((t) => ({ tooth: t.tooth, status: t.status, findings: t.findings })),
    plan: note.plan.map((p) => ({ procedure: p.procedure, tooth: p.tooth ?? null })),
    prescriptions: note.prescriptions.map((r) => ({ drug: r.drug, dose: r.dose ?? null, frequency: r.frequency ?? null, duration: r.duration ?? null })),
    allergies: note.allergies,
    nextVisit: note.nextVisit?.value ?? null,
  };
}

export function buildExtractUser(input: { text: string; note: DentalNote; mode: string; speakerHint?: string | null; recent?: string[] }): string {
  return JSON.stringify({
    currentLine: input.text,
    speakerHint: input.speakerHint ?? null,
    mode: input.mode,
    recentLines: (input.recent ?? []).slice(-4),
    note: compactNote(input.note),
  });
}

export function buildCommandUser(text: string, note: DentalNote): string {
  return JSON.stringify({ command: text, note: compactNote(note) });
}
