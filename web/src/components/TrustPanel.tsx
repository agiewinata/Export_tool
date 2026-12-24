import { useEffect, useState } from 'react';
import { api, type TrustResult, type Verdict } from '../api';
import { ago, day } from '../format';
import { useApp } from '../state';
import { Ext } from './ui';
import { k, t } from '../i18n';

export const VERDICT: Record<Verdict, { label: string; tone: string }> = {
  pass: { label: k('Passed'), tone: 'good' },
  warn: { label: k('Check this'), tone: 'warn' },
  fail: { label: k('Failed'), tone: 'bad' },
  unknown: { label: k('Not checked'), tone: '' },
};

export function VerdictPill({ v, children }: { v: Verdict; children?: string }) {
  return <span className={`pill ${VERDICT[v].tone}`}>{children ?? t(VERDICT[v].label)}</span>;
}

/** Runs and shows the buyer trust check for one buyer */
export function TrustPanel({ name, country, website = '', email = '', onResult }: {
  name: string; country: string; website?: string; email?: string; onResult?: (r: TrustResult) => void;
}) {
  const { toast } = useApp();
  const [site, setSite] = useState(website);
  const [mail, setMail] = useState(email);
  const [result, setResult] = useState<TrustResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setSite(website);
    setMail(email);
    setResult(null);
    let alive = true;
    api<{ result: TrustResult | null }>(`/api/trust?name=${encodeURIComponent(name)}&country=${country}`).then((r) => {
      if (!alive || !r.result) return;
      setResult(r.result);
      if (!website && r.result.input.website) setSite(r.result.input.website);
      if (!email && r.result.input.email) setMail(r.result.input.email);
    }, () => {});
    return () => { alive = false; };
  }, [name, country, website, email]);

  async function run() {
    setBusy(true);
    try {
      const r = await api<TrustResult>('/api/trust', { method: 'POST', body: { name, country, website: site, email: mail } });
      setResult(r);
      setOpen(true);
      onResult?.(r);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="trust" aria-labelledby="tr-h">
      <div className="ph0">
        <h3 id="tr-h">{t('Buyer check')}</h3>
        {result && <VerdictPill v={result.verdict} />}
      </div>
      <p className="faint">{t('Looks for this name on the US and UN sanctions lists and in Singapore\'s company register, checks the website\'s age, and looks for common scam signs.')}</p>
      <div className="tfields">
        <label className="fld"><span>{t('Website')}</span><input value={site} onChange={(e) => setSite(e.target.value)} placeholder={t('example.com')} /></label>
        <label className="fld"><span>{t('Email')}</span><input value={mail} onChange={(e) => setMail(e.target.value)} placeholder={t('name@example.com')} /></label>
      </div>
      <div className="acts" style={{ marginTop: 12 }}>
        <button className="btn s" onClick={run} disabled={busy}>{busy ? t('Checking. The first check downloads the lists') : result ? t('Check again') : t('Check this buyer')}</button>
        {result && !busy && <button className="linkbtn" onClick={() => setOpen((x) => !x)}>{open ? t('Hide details') : t('Show details')}</button>}
      </div>
      {result && (
        <>
          <p className={`mt tsum ${VERDICT[result.verdict].tone}`}>{result.summary} <span className="faint">{t('Checked {when}', { when: ago(result.checkedAt) })}.</span></p>
          {open && (
            <ul className="tlist">
              {result.checks.map((c) => (
                <li key={c.id}>
                  <div className="tl1"><b>{c.label}</b><VerdictPill v={c.verdict} /></div>
                  <p>{c.detail}</p>
                  {c.hits && c.hits.length > 0 && (
                    <ul className="sub">
                      {c.hits.slice(0, 5).map((h) => (
                        <li key={h.list + h.id}>{h.name}{h.matched !== h.name ? t(', also known as {name}', { name: h.matched }) : ''} <span className="faint">({h.program || h.type}, {t('{n}% alike', { n: Math.round(h.score * 100) })})</span></li>
                      ))}
                    </ul>
                  )}
                  {c.companies && c.companies.length > 1 && (
                    <ul className="sub">
                      {c.companies.slice(1, 4).map((x) => <li key={x.uen}>{x.name}, UEN {x.uen} <span className="faint">({x.status})</span></li>)}
                    </ul>
                  )}
                  {c.sourceUrl && <p className="faint"><Ext href={c.sourceUrl}>{c.source}</Ext>{c.asOf ? t(', list downloaded {date}', { date: day(new Date(c.asOf).toISOString()) }) : ''}</p>}
                </li>
              ))}
            </ul>
          )}
          <p className="faint mt">{t('A pass is not a guarantee. For a first order, ask for a deposit or a letter of credit.')}</p>
        </>
      )}
    </section>
  );
}
