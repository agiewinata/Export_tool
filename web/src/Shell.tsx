import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Icon, Logo } from './components/Icon';
import { useApp } from './state';
import { MapPage } from './pages/MapPage';
import { DemandPage } from './pages/DemandPage';
import { RulesPage } from './pages/RulesPage';
import { BuyersPage } from './pages/BuyersPage';
import { TrackingPage } from './pages/TrackingPage';
import { CostsPage } from './pages/CostsPage';
import { DocsPage } from './pages/DocsPage';
import { DealsPage } from './pages/DealsPage';
import { SourcesPage } from './pages/SourcesPage';

const NAV: Array<[string, string, string]> = [
  ['/', 'Map', 'map'],
  ['/demand', 'Demand', 'demand'],
  ['/rules', 'Rules', 'rules'],
  ['/buyers', 'Buyers', 'buyers'],
  ['/tracking', 'Tracking', 'ships'],
  ['/costs', 'Landed cost', 'costs'],
  ['/documents', 'Documents', 'docs'],
  ['/deals', 'Deals', 'deals'],
  ['/sources', 'Data sources', 'sources'],
];

/** Which pages use the product and market pickers in the top bar */
const CONTEXT: Record<string, 'product' | 'both'> = { '/demand': 'product', '/rules': 'both', '/buyers': 'both', '/costs': 'both' };

function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('muara.theme') || ''; } catch { return ''; }
  });
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
  }, [theme]);
  const toggle = () => {
    const dark = theme ? theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    const next = dark ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem('muara.theme', next); } catch { /* ignore */ }
  };
  return [theme, toggle];
}

export function Shell() {
  const { meta, product, market, setProduct, setMarket } = useApp();
  const loc = useLocation();
  const [, toggleTheme] = useTheme();
  const ctx = CONTEXT[loc.pathname];

  useEffect(() => {
    const item = NAV.find(([p]) => p === loc.pathname);
    document.title = item && item[0] !== '/' ? `${item[1]} · Muara` : 'Muara';
  }, [loc.pathname]);

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand"><Logo /><b>Muara</b></div>
        <nav aria-label="Sections">
          {NAV.map(([path, label, icon]) => (
            <NavLink key={path} to={path} end={path === '/'}
              className={({ isActive }) => (isActive ? 'cur' : undefined)}>
              <Icon name={icon} />{label}
            </NavLink>
          ))}
        </nav>
        <p className="railnote">Live data from UN Comtrade, the World Bank, OpenStreetMap and Frankfurter. Tracking needs a Terminal49 key.</p>
      </aside>
      <header className={`top${ctx ? '' : ' noctx'}`}>
        {ctx ? (
          <div className="ctx">
            <label>
              <span className="sr">Product</span>
              <select value={product} onChange={(e) => setProduct(e.target.value)}>
                {meta.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            {ctx === 'both' && (
              <>
                <span className="sep" aria-hidden="true">to</span>
                <label>
                  <span className="sr">Market</span>
                  <select value={market} onChange={(e) => setMarket(e.target.value)}>
                    {meta.markets.map((m) => <option key={m.iso3} value={m.iso3}>{m.name}</option>)}
                  </select>
                </label>
              </>
            )}
          </div>
        ) : (
          <span className="toptitle">{NAV.find(([p]) => p === loc.pathname)?.[1] ?? ''}</span>
        )}
        <button className="iconbtn theme" onClick={toggleTheme} aria-label="Switch light or dark"><Icon name="moon" /></button>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<MapPage />} />
          <Route path="/demand" element={<DemandPage />} />
          <Route path="/rules" element={<RulesPage />} />
          <Route path="/buyers" element={<BuyersPage />} />
          <Route path="/tracking" element={<TrackingPage />} />
          <Route path="/costs" element={<CostsPage />} />
          <Route path="/documents" element={<DocsPage />} />
          <Route path="/deals" element={<DealsPage />} />
          <Route path="/sources" element={<SourcesPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
