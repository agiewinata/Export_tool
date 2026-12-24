import { useEffect, useState } from 'react';
import { api, type SourceStatus } from '../api';
import { ago } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Ext, PageHead } from '../components/ui';
import { MAP_STYLE } from './MapPage';

interface Info { id: string; name: string; powers: string; cost: string; site: string }

const SOURCES: Info[] = [
  { id: 'comtrade', name: 'UN Comtrade', powers: 'Demand, average import prices, who supplies each country', cost: 'Free. A free key raises the limit and makes the first load faster.', site: 'https://comtradeplus.un.org' },
  { id: 'wits', name: 'World Bank WITS', powers: 'Import tariffs on the Rules and Landed cost pages', cost: 'Free, no key', site: 'https://wits.worldbank.org' },
  { id: 'overpass', name: 'OpenStreetMap', powers: 'Buyer finder', cost: 'Free, no key', site: 'https://www.openstreetmap.org' },
  { id: 'fx', name: 'Frankfurter', powers: 'Exchange rates for Landed cost', cost: 'Free, no key', site: 'https://frankfurter.dev' },
  { id: 'terminal49', name: 'Terminal49', powers: 'Carrier tracking, arrival dates and live ship positions', cost: 'Paid. Reading tracking needs a trial, pay-as-you-go or yearly plan. Live ship positions need their Routing Data add-on.', site: 'https://www.terminal49.com' },
];

export function SourcesPage() {
  const { meta, toast } = useApp();
  const { data, setData } = useLoad<{ statuses: SourceStatus[]; keys: { comtrade: boolean; terminal49: boolean } }>('/api/sources');
  const [busy, setBusy] = useState(false);
  const [tiles, setTiles] = useState<{ ok: boolean; message: string } | null>(null);

  const checkTiles = () => {
    setTiles(null);
    fetch(MAP_STYLE).then(
      (r) => setTiles(r.ok ? { ok: true, message: 'The map style loaded in this browser.' } : { ok: false, message: `OpenFreeMap answered ${r.status}` }),
      () => setTiles({ ok: false, message: 'This browser could not reach OpenFreeMap.' }),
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
      toast(bad ? `${bad} of ${r.checks.length} sources need attention` : 'Every source answered');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const st = (id: string) => data?.statuses.find((s) => s.source === id);

  return (
    <div className="pad">
      <PageHead title="Data sources" actions={<button className="btn" onClick={checkAll} disabled={busy}>{busy ? 'Checking every source' : 'Check all now'}</button>}>
        Where each live figure comes from, and whether its last call worked. Muara checks them all when it starts and every six hours.
      </PageHead>
      <div className="panel scroll">
        <table className="srcs">
          <thead><tr><th>Source</th><th>Used for</th><th>Status</th><th className="hide-s">Cost</th></tr></thead>
          <tbody>
            {SOURCES.map((s) => {
              const x = st(s.id);
              const needsKey = s.id === 'terminal49' && !(data?.keys.terminal49 ?? meta.keys.terminal49);
              return (
                <tr key={s.id} className="static">
                  <td><b><Ext href={s.site}>{s.name}</Ext></b></td>
                  <td className="mute">{s.powers}</td>
                  <td>
                    {needsKey ? <span className="pill warn">Needs a key</span> : !x ? <span className="pill">Not checked yet</span> : <span className={`pill ${x.ok ? 'good' : 'bad'}`}>{x.ok ? 'Working' : 'Not working'}</span>}
                    {x && !needsKey && <small className="block">{x.message} <span className="faint">{ago(x.checkedAt)}</span></small>}
                  </td>
                  <td className="hide-s mute">{s.cost}</td>
                </tr>
              );
            })}
            <tr className="static">
              <td><b><Ext href="https://openfreemap.org">OpenFreeMap</Ext></b></td>
              <td className="mute">Map tiles</td>
              <td>{!tiles ? <span className="pill">Checking</span> : <><span className={`pill ${tiles.ok ? 'good' : 'bad'}`}>{tiles.ok ? 'Working' : 'Not working'}</span><small className="block">{tiles.message}</small></>}</td>
              <td className="hide-s mute">Free, no key</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="two mt2">
        <section className="panel pp">
          <h2>Adding a key</h2>
          <p className="mute mt">Keys go in the file named <code>.env</code> next to the app, then restart Muara. Nothing here is sent anywhere except to that service.</p>
          <ol className="howto">
            <li><b>Terminal49</b> for tracking. Make an account at <Ext href="https://www.terminal49.com">terminal49.com</Ext>, start a trial or plan, copy the API key and add the line <code>TERMINAL49_KEY=your key</code>.</li>
            <li><b>UN Comtrade</b>, optional. Sign up free at <Ext href="https://comtradedeveloper.un.org">comtradedeveloper.un.org</Ext>, subscribe to the free plan and add <code>COMTRADE_KEY=your key</code>.</li>
          </ol>
          {!meta.keys.terminal49 && <Banner tone="warn">Without a Terminal49 key, ships on the map are placed from the dates you enter, and the map says so.</Banner>}
        </section>
        <section className="panel pp">
          <h2>What is live and what isn't</h2>
          <ul className="howto">
            <li><b>Demand</b> uses each country's official yearly import figures. They are the most complete source there is, but countries report them once a year, so they are not day by day.</li>
            <li><b>Tariffs</b> are the standard rate. A certificate of origin can lower it, and your buyer's broker confirms the final rate.</li>
            <li><b>Papers lists</b> are checked by hand and dated, with a link to each agency. For changes, ePing emails you when a country plans new rules.</li>
            <li><b>Buyers</b> are businesses that list themselves on OpenStreetMap. It is not a customs list of importers.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
