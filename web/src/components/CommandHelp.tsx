import { ChevronIcon } from './icons.tsx';

const CONSULT_COMMANDS: [string, string][] = [
  ['Scribe, pause', 'Stop listening for a moment'],
  ['Scribe, resume', 'Start listening again'],
  ['Scribe, mark 46 missing', 'Set a tooth status'],
  ['Scribe, change 36 to 37', 'Fix a tooth number'],
  ['Scribe, note: allergic to penicillin', 'Add a free note'],
  ['Scribe, remove Augmentin', 'Remove a prescription'],
  ['Scribe, end consultation', 'Finish and review'],
  ['Scribe, help', 'Show this list'],
];

const REVIEW_COMMANDS: [string, string][] = [
  ['Haan / Yes', 'Confirm the item being asked'],
  ['Nahi, 37', 'Correct the item being asked'],
  ['Fifteen / Fifty', 'Answer a number question'],
  ['Change 36 to 37', 'Edit a tooth'],
  ['Dose 625 mg', 'Edit a dose'],
  ['Add follow-up after two weeks', 'Set the next visit'],
  ['Read the plan', 'Hear the plan read out'],
  ['Remove Augmentin', 'Remove a prescription'],
  ['Save', 'Save to the patient record'],
];

export function CommandHelp({
  open,
  onToggle,
  phase,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
  phase: 'consult' | 'review';
}) {
  const list = phase === 'review' ? REVIEW_COMMANDS : CONSULT_COMMANDS;
  return (
    <div className={`cmd-help ${open ? 'is-open' : ''}`}>
      <button
        type="button"
        className="cmd-help-toggle"
        aria-expanded={open}
        aria-controls="cmd-help-body"
        onClick={() => onToggle(!open)}
      >
        <ChevronIcon size={18} className="chev" />
        Voice commands
        <span className="muted">{phase === 'review' ? '(wake word optional in review)' : '(start with “Scribe”)'}</span>
      </button>
      {open && (
        <dl id="cmd-help-body" className="cmd-help-body">
          {list.map(([cmd, what]) => (
            <div key={cmd} className="cmd-row">
              <dt>
                <kbd>{cmd}</kbd>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
