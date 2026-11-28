import type { ReactNode } from 'react';
import { AlertIcon, CloseIcon, InfoIcon, MicIcon } from './icons.tsx';

export type BannerTone = 'info' | 'warn' | 'error' | 'alert' | 'neutral';

export function Banner({
  tone,
  title,
  children,
  onDismiss,
  action,
  icon,
}: {
  tone: BannerTone;
  title?: string;
  children?: ReactNode;
  onDismiss?: () => void;
  action?: ReactNode;
  icon?: 'mic' | 'alert' | 'info';
}) {
  const ic = icon ?? (tone === 'error' || tone === 'alert' || tone === 'warn' ? 'alert' : 'info');
  return (
    <div className={`banner banner-${tone}`} role={tone === 'alert' || tone === 'error' ? 'alert' : 'status'}>
      <span className="banner-icon">{ic === 'mic' ? <MicIcon /> : ic === 'alert' ? <AlertIcon /> : <InfoIcon />}</span>
      <div className="banner-text">
        {title && <strong>{title}</strong>}
        {children && <div>{children}</div>}
      </div>
      {action}
      {onDismiss && (
        <button type="button" className="icon-btn banner-close" aria-label="Dismiss" onClick={onDismiss}>
          <CloseIcon size={18} />
        </button>
      )}
    </div>
  );
}
