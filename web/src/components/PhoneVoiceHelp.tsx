// Shown on phones when live voice fails or hears nothing. The keyboard's own mic does not go through
// the browser's speech service, so it keeps working when a phone refuses to share the microphone.
import { useState } from 'react';
import { voiceReport } from '../voice/index.ts';
import { Banner } from './Banner.tsx';
import { MicIcon } from './icons.tsx';

/** Puts the cursor in the visible typing box, which opens the phone's keyboard. */
function focusTypeBox(): void {
  const box = document.querySelector<HTMLInputElement>('input[data-type-box]:not([disabled])');
  if (!box) return;
  box.focus(); // inside the tap: phones open the keyboard only then
  box.scrollIntoView({ block: 'center' });
}

export function PhoneVoiceHelp({ reason, onDismiss }: { reason: string; onDismiss: () => void }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const [open, setOpen] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(voiceReport());
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  };

  return (
    <Banner tone="warn" icon="mic" title={`${reason} You can still speak: use your keyboard's mic.`} onDismiss={onDismiss}>
      <div className="phone-help">
        <p>Tap the button, tap the mic on your keyboard, speak, then tap Send.</p>
        <button type="button" className="btn btn-primary" onClick={focusTypeBox}>
          <MicIcon size={18} />
          Speak with keyboard
        </button>
        <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary>Fix the normal mic</summary>
          <ol>
            <li>Close other tabs and apps that use the mic, close Chrome fully, then open this page again.</li>
            <li>
              In phone Settings, Apps: allow Microphone for <b>Chrome</b> and for{' '}
              <b>Speech Recognition and Synthesis from Google</b>.
            </li>
            <li>Update both apps in the Play Store.</li>
            <li>
              Try{' '}
              <a href="https://www.google.com/intl/en/chrome/demos/speech.html" target="_blank" rel="noreferrer">
                Google&rsquo;s own speech page
              </a>
              . If it fails there too, the phone is blocking it, not ClinicScribe.
            </li>
          </ol>
          {open && <pre className="mic-report">{voiceReport()}</pre>}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copy()}>
            {copied === 'yes' ? 'Copied' : 'Copy mic report'}
          </button>
          {copied === 'no' && <span className="muted small"> Couldn&rsquo;t copy. Take a screenshot instead.</span>}
        </details>
      </div>
    </Banner>
  );
}
