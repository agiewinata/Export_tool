import { useEffect, useMemo, useState } from 'react';
import type { DemandResponse, Rates, RulesResponse, Supplier } from '../api';
import { ago, fmt, idr, money } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Ext, Field, PageHead, SourceLine } from '../components/ui';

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
    { label: 'Goods', v: c.goods, color: 'var(--ink2)' },
    { label: 'Freight and insurance', v: v.freight + c.insurance, color: 'var(--acc)' },
    { label: 'Tariff and tax', v: c.duty + c.tax, color: 'var(--late)' },
    { label: 'Other', v: v.otherUsd, color: 'var(--line2)' },
  ];

  return (
    <div className="pad">
      <PageHead title={`What ${p.name.toLowerCase()} costs your buyer in ${m.name}`}>
        Put in your price and freight. The tariff, tax and exchange rates fill in live, and you can change any of them.
      </PageHead>
      {fx.error && <Banner tone="bad">Exchange rates did not load: {fx.error}</Banner>}
      <div className="split">
        <section className="panel">
          <div className="ph"><h2>Your offer</h2></div>
          <div className="form">
            <Field label="Tonnes"><input {...num('tonnes')} /></Field>
            <Field label="Your price per kg (USD, FOB)"><input {...num('priceKg')} /></Field>
            <Field label="Sea freight (USD total)" hint="Ask a forwarder for a quote"><input {...num('freight')} /></Field>
            <Field label="Insurance (% of value)"><input {...num('insurancePct')} /></Field>
            <Field label="Import tariff (%)" hint={liveTariff !== null ? `Live standard rate ${fmt(liveTariff, 2)}%. Put 0 if your buyer uses ${rules.data?.originForm ?? 'a certificate of origin'}.` : rules.loading ? 'Checking the World Bank' : 'No live rate, enter it yourself'}>
              <input {...num('tariffPct')} placeholder={liveTariff !== null ? fmt(liveTariff, 2) : '0'} />
            </Field>
            <Field label="Tax at import (%)" hint={rules.data?.importTax ? `${rules.data.importTax.label}, ${rules.data.importTax.rate}` : 'Ask the buyer if there is one'}>
              <input {...num('taxPct')} placeholder={Number.isFinite(liveTax) && liveTax !== null ? String(liveTax) : '0'} />
            </Field>
            <Field label="Other costs at arrival (USD)" hint="Port fees, broker, trucking" span><input {...num('otherUsd')} /></Field>
          </div>
          <div className="ph" style={{ paddingTop: 4 }}><h2>Your side, in rupiah</h2></div>
          <div className="form">
            {mine.length > 0 && (
              <Field label="Use a supplier's price" span>
                <select value="" onChange={(e) => { const s = mine.find((x) => String(x.id) === e.target.value); if (s) setV((x) => ({ ...x, costIdrKg: s.price_idr_kg })); }}>
                  <option value="">Pick a supplier</option>
                  {mine.map((s) => <option key={s.id} value={s.id}>{s.name}{s.grade ? `, ${s.grade}` : ''}: Rp {fmt(s.price_idr_kg)} per kg</option>)}
                </select>
              </Field>
            )}
            <Field label="What it costs you per kg (Rp)" hint="Buying, drying, sorting, packing"><input {...num('costIdrKg')} /></Field>
            <Field label="Export costs (Rp total)" hint="Trucking to port, papers, fees"><input {...num('exportIdr')} /></Field>
          </div>
        </section>

        <section className="panel stmt" aria-labelledby="lc-h">
          <h2 id="lc-h">Landed cost</h2>
          <p className="num" style={{ marginTop: 10 }}>{money(c.perKg, 2)} <span className="lab">per kg</span></p>
          {rate !== null && cur !== 'USD' && <p className="mute">{cur} {fmt(c.perKg * rate, 2)} per kg</p>}
          <div className="stack" role="img" aria-label="How the landed cost splits">
            {parts.filter((x) => x.v > 0).map((x) => <i key={x.label} style={{ width: `${(x.v / c.landed) * 100}%`, background: x.color }} title={x.label} />)}
          </div>
          <div className="lines">
            <div><span>Goods, {fmt(v.tonnes, 1)} t at {money(v.priceKg, 2)}</span><b>{money(c.goods)}</b></div>
            <div><span>Freight</span><b>{money(v.freight)}</b></div>
            <div><span>Insurance</span><b>{money(c.insurance)}</b></div>
            <div><span>Tariff {fmt(tariffPct, 2)}%</span><b>{money(c.duty)}</b></div>
            <div><span>Tax {fmt(taxPct, 2)}%</span><b>{money(c.tax)}</b></div>
            <div><span>Other</span><b>{money(v.otherUsd)}</b></div>
            <div className="t"><span>Total at the buyer's door</span><b>{money(c.landed)}</b></div>
          </div>
          {marketPrice?.pricePerKg && (
            <p className="mute mt">
              {m.name} paid an average of <b className="ink">{money(marketPrice.pricePerKg, 2)}</b> per kg for its imports in {marketPrice.year}, before tariff and freight. {v.priceKg > marketPrice.pricePerKg * 1.25 ? 'Your price is well above that, so it needs to be a higher grade.' : v.priceKg < marketPrice.pricePerKg * 0.75 ? 'Your price is well below that, so there may be room to ask more.' : 'Your price is close to that.'}
            </p>
          )}
          <div className="keep">
            <div><p className="num">{revenueIdr !== null ? idr(Math.round(revenueIdr)) : '–'}</p><span>You receive, at {usdIdr ? `Rp ${fmt(usdIdr)}` : '…'} per dollar</span></div>
            <div><p className={`num${marginIdr !== null && marginIdr < 0 ? ' late' : ''}`}>{marginIdr !== null ? idr(Math.round(marginIdr)) : '–'}</p><span>{marginIdr !== null ? `You keep, ${fmt((marginIdr / revenueIdr!) * 100, 1)}% of the sale` : 'Enter your cost per kg to see what you keep'}</span></div>
          </div>
          {fx.data && <p className="faint mt">Exchange rates from {fx.data.date}, checked {ago(fx.data.fetchedAt)}.{rate === null && cur !== 'USD' ? ` The European Central Bank does not publish ${cur}, so it is shown in dollars only.` : ''}</p>}
        </section>
      </div>
      <SourceLine>
        Exchange rates from <Ext href="https://frankfurter.dev">Frankfurter</Ext> (European Central Bank reference rates). Tariff from <Ext href="https://wits.worldbank.org">World Bank WITS</Ext>. Average import price from UN Comtrade. This is an estimate to price your offer, not a customs bill.
      </SourceLine>
    </div>
  );
}
