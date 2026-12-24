import { useEffect, useMemo, useState } from 'react';
import type { DemandResponse, Rates, RulesResponse, Supplier } from '../api';
import { ago, day, fmt, idr, money, inSentence } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Ext, Field, PageHead, SourceLine } from '../components/ui';
import { t } from '../i18n';

/** Currency each market pays in */
const CURRENCY: Record<string, string> = {
  SGP: 'SGD', MYS: 'MYR', THA: 'THB', VNM: 'VND', PHL: 'PHP', JPN: 'JPY', KOR: 'KRW', CHN: 'CNY',
  AUS: 'AUD', IND: 'INR', ARE: 'AED', SAU: 'SAR', USA: 'USD', DEU: 'EUR', NLD: 'EUR',
};

interface Inputs {
  tonnes: number;
  priceKg: number;
  freight: number;
  insurancePct: number;
  tariffPct: number | null;
  taxPct: number | null;
  otherUsd: number;
  costIdrKg: number;
  exportIdr: number;
}

const DEFAULTS: Inputs = { tonnes: 18, priceKg: 5.2, freight: 900, insurancePct: 0.5, tariffPct: null, taxPct: null, otherUsd: 250, costIdrKg: 0, exportIdr: 0 };

function load(product: string): Inputs {
  try {
    const raw = localStorage.getItem(`muara.cost.${product}`);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw), tariffPct: null, taxPct: null } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export function CostsPage() {
  const { meta, product, market } = useApp();
  const [v, setV] = useState<Inputs>(() => load(product));
  useEffect(() => setV(load(product)), [product]);
  useEffect(() => setV((x) => ({ ...x, tariffPct: null, taxPct: null })), [market]);
  useEffect(() => {
    try {
      const { tariffPct: _t, taxPct: _x, ...keep } = v;
      localStorage.setItem(`muara.cost.${product}`, JSON.stringify(keep));
    } catch { /* ignore */ }
  }, [v, product]);

  const fx = useLoad<Rates>('/api/fx');
  const rules = useLoad<RulesResponse>(`/api/rules?product=${product}&market=${market}`);
  const demand = useLoad<DemandResponse>(`/api/demand?product=${product}`);
  const suppliers = useLoad<{ suppliers: Supplier[] }>('/api/suppliers');
  const mine = (suppliers.data?.suppliers ?? []).filter((s) => s.product === product && s.price_idr_kg > 0);
  const m = meta.markets.find((x) => x.iso3 === market)!;
  const p = meta.products.find((x) => x.id === product)!;

  const liveTariff = rules.data?.tariff?.rate ?? null;
  const liveTax = rules.data?.importTax ? Number.parseFloat(rules.data.importTax.rate) : null;
  const tariffPct = v.tariffPct ?? liveTariff ?? 0;
  const taxPct = v.taxPct ?? (Number.isFinite(liveTax) ? liveTax! : 0);
  const cur = CURRENCY[market] ?? 'USD';
  const rate = cur === 'USD' ? 1 : fx.data?.rates[cur] ?? null;
  const usdIdr = fx.data?.rates.IDR ?? null;
  const marketPrice = demand.data?.markets.find((x) => x.iso3 === market)?.latest;

  const c = useMemo(() => {
    const kg = v.tonnes * 1000;
    const goods = kg * v.priceKg;
    const insurance = (goods + v.freight) * (v.insurancePct / 100);
    const cif = goods + v.freight + insurance;
    const duty = cif * (tariffPct / 100);
    const tax = (cif + duty) * (taxPct / 100);
    const landed = cif + duty + tax + v.otherUsd;
    return { kg, goods, insurance, cif, duty, tax, landed, perKg: kg ? landed / kg : 0 };
  }, [v, tariffPct, taxPct]);

  const revenueIdr = usdIdr ? c.goods * usdIdr : null;
  const costIdr = c.kg * v.costIdrKg + v.exportIdr;
  const marginIdr = revenueIdr !== null && v.costIdrKg > 0 ? revenueIdr - costIdr : null;

  const num = (k: keyof Inputs) => ({
    type: 'number', inputMode: 'decimal' as const, min: 0, step: 'any',
    value: v[k] === null ? '' : String(v[k]),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV((x) => ({ ...x, [k]: e.target.value === '' ? (k === 'tariffPct' || k === 'taxPct' ? null : 0) : Number(e.target.value) })),
  });

  const parts = [
    { label: t('Goods'), v: c.goods, color: 'var(--ink2)' },
    { label: t('Freight and insurance'), v: v.freight + c.insurance, color: 'var(--acc)' },
    { label: t('Tariff and tax'), v: c.duty + c.tax, color: 'var(--late)' },
    { label: t('Other'), v: v.otherUsd, color: 'var(--line2)' },
  ];

  return (
    <div className="pad">
      <PageHead title={t('What {product} costs your buyer in {market}', { product: inSentence(p), market: m.name })}>
        {t('Put in your price and freight. The tariff, tax and exchange rates fill in live, and you can change any of them.')}
      </PageHead>
      {fx.error && <Banner tone="bad">{t('Exchange rates did not load:')} {fx.error}</Banner>}
      <div className="split">
        <section className="panel">
          <div className="ph"><h2>{t('Your offer')}</h2></div>
          <div className="form">
            <Field label={t('Tonnes')}><input {...num('tonnes')} /></Field>
            <Field label={t('Your price per kg (USD, FOB)')}><input {...num('priceKg')} /></Field>
            <Field label={t('Sea freight (USD total)')} hint={t('Ask a forwarder for a quote')}><input {...num('freight')} /></Field>
            <Field label={t('Insurance (% of value)')}><input {...num('insurancePct')} /></Field>
            <Field label={t('Import tariff (%)')} hint={liveTariff !== null ? t('Live standard rate {rate}% ({year}). Put 0 if your buyer uses {form}.', { year: rules.data?.tariff?.year ?? '', rate: fmt(liveTariff, 2), form: rules.data?.originFormLabel ?? t('a certificate of origin') }) : rules.loading ? t('Checking the World Bank') : t('No live rate, enter it yourself')}>
              <input {...num('tariffPct')} placeholder={liveTariff !== null ? fmt(liveTariff, 2) : '0'} />
            </Field>
            <Field label={t('Tax at import (%)')} hint={rules.data?.importTax ? `${rules.data.importTax.label}, ${rules.data.importTax.rate}` : t('Ask the buyer if there is one')}>
              <input {...num('taxPct')} placeholder={Number.isFinite(liveTax) && liveTax !== null ? String(liveTax) : '0'} />
            </Field>
            <Field label={t('Other costs at arrival (USD)')} hint={t('Port fees, broker, trucking')} span><input {...num('otherUsd')} /></Field>
          </div>
          <div className="ph" style={{ paddingTop: 4 }}><h2>{t('Your side, in rupiah')}</h2></div>
          <div className="form">
            {mine.length > 0 && (
              <Field label={t('Use a supplier\'s price')} span>
                <select value="" onChange={(e) => { const s = mine.find((x) => String(x.id) === e.target.value); if (s) setV((x) => ({ ...x, costIdrKg: s.price_idr_kg })); }}>
                  <option value="">{t('Pick a supplier')}</option>
                  {mine.map((s) => <option key={s.id} value={s.id}>{s.name}{s.grade ? `, ${s.grade}` : ''}: {t('Rp {n} per kg', { n: fmt(s.price_idr_kg) })}</option>)}
                </select>
              </Field>
            )}
            <Field label={t('What it costs you per kg (Rp)')} hint={t('Buying, drying, sorting, packing')}><input {...num('costIdrKg')} /></Field>
            <Field label={t('Export costs (Rp total)')} hint={t('Trucking to port, papers, fees')}><input {...num('exportIdr')} /></Field>
          </div>
        </section>

        <section className="panel stmt" aria-labelledby="lc-h">
          <h2 id="lc-h">{t('Landed cost')}</h2>
          <p className="num" style={{ marginTop: 10 }}>{money(c.perKg, 2)} <span className="lab">{t('per kg')}</span></p>
          {rate !== null && cur !== 'USD' && <p className="mute">{cur} {fmt(c.perKg * rate, 2)} {t('per kg')}</p>}
          <div className="stack" role="img" aria-label={t('How the landed cost splits')}>
            {parts.filter((x) => x.v > 0).map((x) => <i key={x.label} style={{ width: `${(x.v / c.landed) * 100}%`, background: x.color }} title={x.label} />)}
          </div>
          <div className="lines">
            <div><span>{t('Goods, {t} t at {price}', { t: fmt(v.tonnes, 1), price: money(v.priceKg, 2) })}</span><b>{money(c.goods)}</b></div>
            <div><span>{t('Freight')}</span><b>{money(v.freight)}</b></div>
            <div><span>{t('Insurance')}</span><b>{money(c.insurance)}</b></div>
            <div><span>{t('Tariff {n}%', { n: fmt(tariffPct, 2) })}</span><b>{money(c.duty)}</b></div>
            <div><span>{t('Tax {n}%', { n: fmt(taxPct, 2) })}</span><b>{money(c.tax)}</b></div>
            <div><span>{t('Other')}</span><b>{money(v.otherUsd)}</b></div>
            <div className="t"><span>{t('Total at the buyer\'s door')}</span><b>{money(c.landed)}</b></div>
          </div>
          {marketPrice?.pricePerKg && (
            <p className="mute mt">
              {t('{market} paid an average of {price} per kg for its imports in {year}, before tariff and freight.', { market: m.name, price: money(marketPrice.pricePerKg, 2), year: marketPrice.year })} {v.priceKg > marketPrice.pricePerKg * 1.25 ? t('Your price is well above that, so it needs to be a higher grade.') : v.priceKg < marketPrice.pricePerKg * 0.75 ? t('Your price is well below that, so there may be room to ask more.') : t('Your price is close to that.')}
            </p>
          )}
          <div className="keep">
            <div><p className="num">{revenueIdr !== null ? idr(Math.round(revenueIdr)) : '–'}</p><span>{t('You receive, at {rate} per dollar', { rate: usdIdr ? `Rp ${fmt(usdIdr)}` : '…' })}</span></div>
            <div><p className={`num${marginIdr !== null && marginIdr < 0 ? ' late' : ''}`}>{marginIdr !== null ? idr(Math.round(marginIdr)) : '–'}</p><span>{marginIdr !== null ? t('You keep, {n}% of the sale', { n: fmt((marginIdr / revenueIdr!) * 100, 1) }) : t('Enter your cost per kg to see what you keep')}</span></div>
          </div>
          {fx.data && <p className="faint mt">{t('Exchange rates from {date}, checked {when}.', { date: day(fx.data.date), when: ago(fx.data.fetchedAt) })}{rate === null && cur !== 'USD' ? ' ' + t('The European Central Bank does not publish {cur}, so it is shown in dollars only.', { cur }) : ''}</p>}
          {fx.data?.check && 'idr' in fx.data.check && usdIdr && (
            <p className={`faint${fx.data.check.gap > 0.01 ? ' late' : ''}`}>
              {fx.data.check.gap > 0.01
                ? t('Check this rate: {source} gives Rp {rate} for {date}, {gap}% away from the ECB rate. Your bank\'s rate is the one that counts.', { source: fx.data.check.source, rate: fmt(fx.data.check.idr), date: day(fx.data.check.date), gap: fmt(fx.data.check.gap * 100, 1) })
                : t('Cross-checked: {source} gives Rp {rate} for {date}, within {gap}% of the ECB rate.', { source: fx.data.check.source, rate: fmt(fx.data.check.idr), date: day(fx.data.check.date), gap: fmt(Math.max(fx.data.check.gap * 100, 0.1), 1) })}
            </p>
          )}
        </section>
      </div>
      <SourceLine>
        {t('Exchange rates from')} <Ext href="https://frankfurter.dev">Frankfurter</Ext> {t('(European Central Bank reference rates). Tariff from')} <Ext href="https://wits.worldbank.org">World Bank WITS</Ext>{t('. Average import price from UN Comtrade. This is an estimate to price your offer, not a customs bill.')}
      </SourceLine>
    </div>
  );
}
