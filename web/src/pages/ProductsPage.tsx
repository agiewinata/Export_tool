import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, type HsMatch, type ProductRow } from '../api';
import { useApp, useLoad } from '../state';
import { Banner, Dialog, Ext, Field, Loading, PageHead } from '../components/ui';
import { Icon } from '../components/Icon';
import { t, tn } from '../i18n';

/** Every product: the six checked by hand and the ones you added, each with its own page */
export function ProductsPage() {
  const { data, error, loading, reload } = useLoad<{ products: ProductRow[]; max: number }>('/api/products');
  const [adding, setAdding] = useState(false);
  const list = data?.products ?? [];
  const mine = list.filter((p) => p.custom);
  const built = list.filter((p) => !p.custom);

  return (
    <div className="pad">
      <PageHead title={t('Products')} actions={<button className="btn" onClick={() => setAdding(true)}><Icon name="plus" size={16} />{t('Add product')}</button>}>
        {t('Each product has its own page with where it sells, the rules, your deals, buyers and suppliers. Add anything you sell: Muara finds its HS code, the 6-digit number every trade source uses.')}
      </PageHead>
      {error && <Banner tone="bad">{error}</Banner>}
      {loading && !data && <Loading />}
      {data && (
        <>
          <h2 className="sech">{t('Your products')}</h2>
          {mine.length === 0 ? (
            <button type="button" className="pempty" onClick={() => setAdding(true)}>
              <span className="pempty-i"><Icon name="plus" size={18} /></span>
              <span><b>{t('No products of your own yet')}</b><small>{t('Add a product to get its own page with live demand, tariffs, buyers and suppliers.')}</small></span>
            </button>
          ) : (
            <ul className="plist">{mine.map((p) => <ProductCard key={p.id} p={p} />)}</ul>
          )}
          <h2 className="sech">{t('Checked by hand')}</h2>
          <ul className="plist">{built.map((p) => <ProductCard key={p.id} p={p} />)}</ul>
        </>
      )}
      <Dialog open={adding} title={t('Add product')} onClose={() => setAdding(false)} wide>
        <ProductForm onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />
      </Dialog>
    </div>
  );
}

function ProductCard({ p }: { p: ProductRow }) {
  const used = [p.deals && tn(p.deals, '{n} deal', '{n} deals'), p.suppliers && tn(p.suppliers, '{n} supplier', '{n} suppliers'), p.shipments && tn(p.shipments, '{n} shipment', '{n} shipments')].filter(Boolean).join(', ');
  return (
    <li>
      <Link to={`/products/${encodeURIComponent(p.id)}`} className="pcard">
        <span className="hs">{p.hs}</span>
        <span className="pc-main">
          <b>{p.name}</b>
          <small>{p.hsLabel}</small>
        </span>
        <span className="pc-side">
          <span className={`pill${p.custom ? ' warn' : ''}`}>{p.custom ? t('Added by you') : t('Checked by hand')}</span>
          {used && <small>{used}</small>}
        </span>
      </Link>
    </li>
  );
}

interface FormValue { name: string; hs: string; isPlant: boolean; keywords: string; notes: string }

/** Add or change a product. The HS code is picked from the official list, never typed freely. */
export function ProductForm({ initial, onSaved, onCancel }: { initial?: ProductRow; onSaved: (id: string) => void; onCancel: () => void }) {
  const { reloadMeta, setProduct, toast } = useApp();
  const nav = useNavigate();
  const [v, setV] = useState<FormValue>(() => ({ name: initial?.name ?? '', hs: initial?.hs ?? '', isPlant: initial?.isPlant ?? true, keywords: initial?.keywords.join(', ') ?? '', notes: initial?.notes ?? '' }));
  const [picked, setPicked] = useState<HsMatch | null>(initial ? { code: initial.hs, text: initial.hsLabel, heading: '', chapter: '' } : null);
  const [q, setQ] = useState(initial?.name ?? '');
  const [results, setResults] = useState<HsMatch[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const seq = useRef(0);

  // Search as you type, a moment after the last key, and only show the newest answer
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults(null); return; }
    const n = ++seq.current;
    const timer = window.setTimeout(() => {
      setSearching(true);
      api<{ results: HsMatch[] }>(`/api/hs?q=${encodeURIComponent(term)}`)
        .then((r) => { if (n === seq.current) { setResults(r.results); setSearchErr(''); } })
        .catch((e) => { if (n === seq.current) setSearchErr((e as Error).message); })
        .finally(() => { if (n === seq.current) setSearching(false); });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [q]);

  async function save(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (v.name.trim().length < 2) errs.name = t('What is the product called?');
    if (!picked) errs.hs = t('Pick the HS code that fits your product.');
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const body = { name: v.name.trim(), hs: picked!.code, isPlant: v.isPlant, keywords: v.keywords.split(',').map((s) => s.trim()).filter(Boolean), notes: v.notes.trim() };
      const saved = initial
        ? await api<{ id: string }>(`/api/products/${encodeURIComponent(initial.id)}`, { method: 'PATCH', body })
        : await api<{ id: string }>('/api/products', { method: 'POST', body });
      await reloadMeta();
      setProduct(saved.id);
      toast(initial ? t('{name} saved', { name: body.name }) : t('{name} added', { name: body.name }));
      onSaved(saved.id);
      if (!initial) nav(`/products/${encodeURIComponent(saved.id)}`);
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : undefined;
      if (fields?.length) setErrors(Object.fromEntries(fields.map((f) => [f.path, f.message])));
      else toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form pform" onSubmit={save} noValidate>
      <Field label={t('What do you sell?')} error={errors.name} hint={t('In your own words, for example Kopi Gayo arabica or Dried mango slices')}>
        <input id="pf-name" value={v.name} maxLength={80} autoComplete="off" onChange={(e) => { const name = e.target.value; setV({ ...v, name }); if (!picked) setQ(name); }} />
      </Field>

      <div className={`hsbox${errors.hs ? ' err' : ''}`}>
        <div className="hsq">
          <label className="fld"><span>{t('Find its HS code')}</span>
            <span className="search">
              <Icon name="search" size={16} />
              <input id="pf-hs" value={q} maxLength={80} autoComplete="off" onChange={(e) => setQ(e.target.value)} placeholder={t('Type what it is, in English or Indonesian, or a code')} />
            </span>
          </label>
          <small className="faint">{t('Indonesian customs uses 8 digits (BTKI). The trade sources use the first 6, which are the same in every country.')}</small>
        </div>
        {searchErr && <p className="late">{searchErr}</p>}
        {searching && !results && <p className="faint">{t('Searching the HS list')}</p>}
        {results && results.length === 0 && <p className="faint">{t('Nothing matches. Try a simpler word, like the main ingredient, or the English name.')}</p>}
        {results && results.length > 0 && (
          <ul className="hslist" role="listbox" aria-label={t('HS codes that match')}>
            {results.slice(0, 12).map((r) => (
              <li key={r.code}>
                <button type="button" role="option" aria-selected={picked?.code === r.code} className={picked?.code === r.code ? 'on' : undefined} onClick={() => { setPicked(r); setErrors({ ...errors, hs: '' }); }}>
                  <span className="hs">{r.code}</span>
                  <span><b>{r.text}</b><small>{r.chapter}{r.heading && r.heading !== r.text ? `, ${r.heading}` : ''}</small></span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {picked ? (
          <p className="hspick"><Icon name="rules" size={16} /><span>{t('Muara will look up HS {code}: {text}. If you are unsure, check the code with your customs broker or on INSW before you ship.', { code: picked.code, text: picked.text })} <Ext href="https://insw.go.id">INSW</Ext></span></p>
        ) : errors.hs ? <p className="late">{errors.hs}</p> : null}
      </div>

      <label className="tick">
        <input type="checkbox" checked={v.isPlant} onChange={(e) => setV({ ...v, isPlant: e.target.checked })} />
        <span>{t('It comes from a plant: beans, fruit, spices, grain, leaves or wood. This adds the plant quarantine papers.')}</span>
      </label>
      <Field label={t('Words buyers use (optional)')} hint={t('Up to 4 words, separated by commas. Muara looks for businesses that mention them. Leave empty to use the product name.')}>
        <input id="pf-kw" value={v.keywords} maxLength={120} onChange={(e) => setV({ ...v, keywords: e.target.value })} placeholder={t('vanilla, spices')} />
      </Field>
      <Field label={t('Notes (optional)')}>
        <textarea id="pf-notes" value={v.notes} maxLength={1000} rows={3} onChange={(e) => setV({ ...v, notes: e.target.value })} />
      </Field>
      <div className="acts">
        <button className="btn" disabled={busy}>{busy ? t('Saving') : initial ? t('Save product') : t('Add product')}</button>
        <button type="button" className="btn s" onClick={onCancel}>{t('Cancel')}</button>
      </div>
    </form>
  );
}
