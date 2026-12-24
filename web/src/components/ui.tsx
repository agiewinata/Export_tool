import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';
import { t } from '../i18n';

export function PageHead({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="ttl">
      <div>
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {actions && <div className="acts0">{actions}</div>}
    </div>
  );
}

export function Banner({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'bad'; children: ReactNode }) {
  return <div className={`banner ${tone}`} role={tone === 'bad' ? 'alert' : undefined}>{children}</div>;
}

export function Loading({ children }: { children?: ReactNode }) {
  return <div className="loading" role="status"><span className="spin" aria-hidden="true" />{children ?? t('Loading')}</div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children && <div className="mute">{children}</div>}
    </div>
  );
}

export function SourceLine({ children }: { children: ReactNode }) {
  return <p className="srcline">{children}</p>;
}

/** Only web, mail and phone links are opened. A link from outside data such as javascript: is shown as plain text. */
export function safeHref(href: string): string | null {
  try {
    const u = new URL(href, window.location.origin);
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

export function Ext({ href, children }: { href: string; children: ReactNode }) {
  const safe = safeHref(href);
  if (!safe) return <span>{children}</span>;
  return <a href={safe} target="_blank" rel="noreferrer noopener">{children}</a>;
}

export function Dialog({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={wide ? 'wide' : undefined} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={title}>
      <div className="dhead">
        <h2>{title}</h2>
        <button className="iconbtn" onClick={onClose} aria-label={t('Close')}><Icon name="close" /></button>
      </div>
      {open && children}
    </dialog>
  );
}

export function Field({ label, children, hint, error, span }: { label: string; children: ReactNode; hint?: string; error?: string; span?: boolean }) {
  return (
    <label className={`fld${span ? ' span' : ''}${error ? ' err' : ''}`}>
      <span>{label}</span>
      {children}
      {error ? <small className="late">{error}</small> : hint ? <small>{hint}</small> : null}
    </label>
  );
}
