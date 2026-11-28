import { useCallback, useEffect, useRef, useState } from 'react';
import { uid } from '../lib/util.ts';
import { CloseIcon } from './icons.tsx';

export type ToastKind = 'info' | 'ok' | 'warn' | 'error' | 'alert';
export interface ToastInput {
  kind: ToastKind;
  title: string;
  lines?: string[];
  ttl?: number;
}
export interface ToastItem extends ToastInput {
  id: string;
}
export type PushToast = (t: ToastInput) => void;

const MAX_TOASTS = 5;

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<string, number>());

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const h = timers.current.get(id);
    if (h) window.clearTimeout(h);
    timers.current.delete(id);
  }, []);

  const push = useCallback<PushToast>(
    (t) => {
      const id = uid('toast');
      setToasts((prev) => [...prev, { ...t, id }].slice(-MAX_TOASTS));
      const ttl = t.ttl ?? (t.kind === 'error' || t.kind === 'alert' ? 7000 : 4500);
      timers.current.set(id, window.setTimeout(() => dismiss(id), ttl));
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach((h) => window.clearTimeout(h));
      map.clear();
    };
  }, []);

  return { toasts, push, dismiss };
}

export function ToastStack({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: string) => void }) {
  return (
    <div className="toast-stack" aria-live="polite" aria-relevant="additions">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <div className="toast-body">
            <strong>{t.title}</strong>
            {t.lines && t.lines.length > 0 && (
              <ul>
                {t.lines.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            )}
          </div>
          <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={() => onDismiss(t.id)}>
            <CloseIcon size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
