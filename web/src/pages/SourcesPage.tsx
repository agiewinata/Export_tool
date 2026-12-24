import { useEffect, useState } from 'react';
import { api, type SourceStatus } from '../api';
import { ago } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Ext, PageHead } from '../components/ui';
import { MAP_STYLE } from '../lib/geo';
import { k, t } from '../i18n';

interface Info { id: string; name: string; powers: string; cost: string; site: string }

const SOURCES: Info[] = [
  { id: 'comtrade', name: 'UN Comtrade', powers: k('Demand, average import prices, who supplies each country'), cost: k('Free. A free key raises the limit and makes the first load faster.'), site: 'https://comtradeplus.un.org' },
  { id: 'wits', name: 'World Bank WITS', powers: k('Import tariffs on the Rules and Landed cost pages'), cost: k('Free, no key'), site: 'https://wits.worldbank.org' },
  { id: 'overpass', name: 'OpenStreetMap', powers: k('Buyer finder'), cost: k('Free, no key'), site: 'https://www.openstreetmap.org' },
  { id: 'fx', name: 'Frankfurter (ECB)', powers: k('Exchange rates for Landed cost, cross-checked against ExchangeRate-API'), cost: k('Free, no key'), site: 'https://frankfurter.dev' },
  { id: 'ofac', name: 'US Treasury OFAC', powers: k('Buyer check: US sanctions list'), cost: k('Free, no key. Downloaded once a day'), site: 'https://sanctionslist.ofac.treas.gov/Home/static/sdn.html' },
  { id: 'un', name: 'UN Security Council', powers: k('Buyer check: UN sanctions list'), cost: k('Free, no key. Downloaded once a day'), site: 'https://www.un.org/sc/suborg/en/sanctions/un-sc-consolidated-list.html' },
  { id: 'acra', name: 'ACRA on data.gov.sg', powers: k('Buyer check: Singapore company register'), cost: k('Free, no key'), site: 'https://data.gov.sg/dataset/acra-information-on-corporate-entities' },
  { id: 'rdap', name: 'RDAP domain records', powers: k('Buyer check: how old a website is'), cost: k('Free, no key'), site: 'https://about.rdap.org' },
  { id: 'fred', name: 'IMF prices on FRED', powers: k('World prices for coffee, cocoa and rice'), cost: k('Free. A free FRED key is optional'), site: 'https://fred.stlouisfed.org' },
  { id: 'telegram', name: 'Telegram', powers: k('Alerts on your phone'), cost: k('Free. You make your own bot'), site: 'https://core.telegram.org/bots' },
  { id: 'whatsapp', name: 'WhatsApp Cloud API', powers: k('Alerts on WhatsApp'), cost: k('Paid. Meta charges for each message it delivers'), site: 'https://developers.facebook.com/docs/whatsapp/cloud-api' },
  { id: 'terminal49', name: 'Terminal49', powers: k('Carrier tracking, arrival dates and live ship positions'), cost: k('Paid. Reading tracking needs a trial, pay-as-you-go or yearly plan. Live ship positions need their Routing Data add-on.'), site: 'https://www.terminal49.com' },
];

/** Status lines come from the server in English. Translate the common ones; the rest, like error text from a service, stays as the service wrote it. */
function statusMsg(m: string): string {
  const rules: Array<[RegExp, string]> = [
    [/^Last call worked \((.+), (\d{4})\)$/, 'Last call worked ({market}, {year})'],
    [/^Last download worked, ([\d,]+) names$/, 'Last download worked, {n} names'],
    [/^([\d,]+) names\.$/, '{n} names.'],
    [/^(\S+) is up and has free slots\.$/, '{host} is up and has free slots.'],
    [/^(\S+) is up\.$/, '{host} is up.'],
    [/^Rates from (\S+): 1 USD = Rp ([\d,]+)\. (\S+) gives Rp ([\d,]+), ([\d.]+)% apart\.$/, 'Rates from {date}: 1 USD = Rp {rate}. {source} gives Rp {rate2}, {gap}% apart.'],
  ];
  for (const [re, tpl] of rules) {
    const x = re.exec(m);
    if (!x) continue;
    const names = [...tpl.matchAll(/\{(\w+)\}/g)].map((y) => y[1]!);
    return t(tpl, Object.fromEntries(names.map((n, i) => [n, x[i + 1]!])));
  }
  return t(m);
}

export function SourcesPage() {
  const { meta, toast } = useApp();
  const { data, setData } = useLoad<{ statuses: SourceStatus[]; keys: { comtrade: boolean; terminal49: boolean; fred: boolean; telegram: boolean; whatsapp: boolean } }>('/api/sources');
  const [busy, setBusy] = useState(false);
  const [tiles, setTiles] = useState<{ ok: boolean; message: string } | null>(null);

  const checkTiles = () => {
    setTiles(null);
    fetch(MAP_STYLE).then(
      (r) => setTiles(r.ok ? { ok: true, message: t('The map style loaded in this browser.') } : { ok: false, message: t('OpenFreeMap answered {n}', { n: r.status }) }),
      () => setTiles({ ok: false, message: t('This browser could not reach OpenFreeMap.') }),
    );
  };
  useEffect(checkTiles, []);

  async function checkAll() {
    setBusy(true);
    checkTiles();
    try {
      const r = await api<{ checks: Array<{ source: string; ok: boolean; message: string }> }>('/api/sources/check', { method: 'POST' });
      const now = Date.now();
      setData((d) => ({ keys: d?.keys ?? meta.keys, statuses: r.checks.map((c) => ({ ...c, checkedAt: now }) as SourceStatus) }));
      const bad = r.checks.filter((c) => !c.ok).length;
      toast(bad ? t('{n} of {total} sources need attention', { n: bad, total: r.checks.length }) : t('Every source answered'));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const st = (id: string) => data?.statuses.find((s) => s.source === id);

  return (
    <div className="pad">
      <PageHead title={t('Data sources')} actions={<button className="btn" onClick={checkAll} disabled={busy}>{busy ? t('Checking every source') : t('Check all now')}</button>}>
        {t('Where each live figure comes from, and whether its last call worked. Muara checks them all when it starts and every six hours.')}
      </PageHead>
      <div className="panel scroll">
        <table className="srcs">
          <thead><tr><th>{t('Source')}</th><th>{t('Used for')}</th><th>{t('Status')}</th><th className="hide-s">{t('Cost')}</th></tr></thead>
          <tbody>
            {SOURCES.map((s) => {
              const x = st(s.id);
              const keys = data?.keys ?? meta.keys;
              const needsKey = (s.id === 'terminal49' && !keys.terminal49) || (s.id === 'whatsapp' && !keys.whatsapp);
              const notSet = s.id === 'telegram' && !keys.telegram;
              return (
                <tr key={s.id} className="static">
                  <td><b><Ext href={s.site}>{s.name}</Ext></b></td>
                  <td className="mute">{t(s.powers)}</td>
                  <td>
                    {needsKey ? <span className="pill warn">{t('Needs a key')}</span> : notSet ? <span className="pill">{t('Not set up')}</span> : !x ? <span className="pill">{t('Not checked yet')}</span> : <span className={`pill ${x.ok ? 'good' : 'bad'}`}>{x.ok ? t('Working') : t('Not working')}</span>}
                    {x && !needsKey && !notSet && <small className="block">{statusMsg(x.message)} <span className="faint">{ago(x.checkedAt)}</span></small>}
                  </td>
                  <td className="hide-s mute">{t(s.cost)}</td>
                </tr>
              );
            })}
            <tr className="static">
              <td><b><Ext href="https://openfreemap.org">{t('OpenFreeMap')}</Ext></b></td>
              <td className="mute">{t('Map tiles')}</td>
              <td>{!tiles ? <span className="pill">{t('Checking')}</span> : <><span className={`pill ${tiles.ok ? 'good' : 'bad'}`}>{tiles.ok ? t('Working') : t('Not working')}</span><small className="block">{tiles.message}</small></>}</td>
              <td className="hide-s mute">{t('Free, no key')}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="two mt2">
        <section className="panel pp">
          <h2>{t('Adding a key')}</h2>
          <p className="mute mt">{t('Keys go in the file named')} <code>.env</code> {t('next to the app, then restart Muara. Nothing here is sent anywhere except to that service.')}</p>
          <ol className="howto">
            <li><b>{t('Terminal49')}</b> {t('for tracking. Make an account at')} <Ext href="https://www.terminal49.com">terminal49.com</Ext>{t(', start a trial or plan, copy the API key and add the line')} <code>TERMINAL49_KEY=your key</code>.</li>
            <li><b>{t('Telegram')}</b> {t('for alerts, free. The Alerts page has the steps.')}</li>
            <li><b>{t('WhatsApp')}</b> {t('for alerts, paid per message. The Alerts page has the steps.')}</li>
            <li><b>{t('FRED')}</b>{t(', optional and free, at')} <Ext href="https://fred.stlouisfed.org/docs/api/api_key.html">fred.stlouisfed.org</Ext>{t('. Add')} <code>FRED_KEY=your key</code>{t('. World prices work without it.')}</li>
            <li><b>{t('UN Comtrade')}</b>{t(', optional. Sign up free at')} <Ext href="https://comtradedeveloper.un.org">comtradedeveloper.un.org</Ext>{t(', subscribe to the free plan and add')} <code>COMTRADE_KEY=your key</code>.</li>
          </ol>
          {!meta.keys.terminal49 && <Banner tone="warn">{t('Without a Terminal49 key, ships on the map are placed from the dates you enter, and the map says so.')}</Banner>}
        </section>
        <section className="panel pp">
          <h2>{t('What is live and what isn\'t')}</h2>
          <ul className="howto">
            <li><b>{t('Demand')}</b> {t('uses each country\'s official yearly import figures. They are the most complete source there is, but countries report them once a year, so they are not day by day.')}</li>
            <li><b>{t('Tariffs')}</b> {t('are the standard rate. A certificate of origin can lower it, and your buyer\'s broker confirms the final rate.')}</li>
            <li><b>{t('Papers lists')}</b> {t('are checked by hand and dated, with a link to each agency. For changes, ePing emails you when a country plans new rules.')}</li>
            <li><b>{t('Buyers')}</b> {t('are businesses that list themselves on OpenStreetMap. It is not a customs list of importers.')}</li>
            <li><b>{t('Buyer check')}</b> {t('searches the sanctions lists and, for Singapore, the company register. For other countries, ask for the buyer\'s registration number and check it yourself.')}</li>
            <li><b>{t('World prices')}</b> {t('are monthly averages from the IMF, not daily market prices.')}</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
