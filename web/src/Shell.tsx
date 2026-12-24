import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Icon, Logo } from './components/Icon';
import { useApp } from './state';
import { api, type AlertsResponse } from './api';
import { Loading } from './components/ui';
import { k, lang, setLang, t } from './i18n';

// Each screen is loaded when it is first opened, so the app starts fast on a phone
const MapPage = lazy(() => import('./pages/MapPage').then((m) => ({ default: m.MapPage })));
const DemandPage = lazy(() => import('./pages/DemandPage').then((m) => ({ default: m.DemandPage })));
const RulesPage = lazy(() => import('./pages/RulesPage').then((m) => ({ default: m.RulesPage })));
const BuyersPage = lazy(() => import('./pages/BuyersPage').then((m) => ({ default: m.BuyersPage })));
const TrackingPage = lazy(() => import('./pages/TrackingPage').then((m) => ({ default: m.TrackingPage })));
const CostsPage = lazy(() => import('./pages/CostsPage').then((m) => ({ default: m.CostsPage })));
const DocsPage = lazy(() => import('./pages/DocsPage').then((m) => ({ default: m.DocsPage })));
const DealsPage = lazy(() => import('./pages/DealsPage').then((m) => ({ default: m.DealsPage })));
const SourcesPage = lazy(() => import('./pages/SourcesPage').then((m) => ({ default: m.SourcesPage })));
const AlertsPage = lazy(() => import('./pages/AlertsPage').then((m) => ({ default: m.AlertsPage })));
const PricesPage = lazy(() => import('./pages/PricesPage').then((m) => ({ default: m.PricesPage })));
const PaymentsPage = lazy(() => import('./pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage })));
const ProductsPage = lazy(() => import('./pages/ProductsPage').then((m) => ({ default: m.ProductsPage })));
const ProductPage = lazy(() => import('./pages/ProductPage').then((m) => ({ default: m.ProductPage })));
const SuppliersPage = lazy(() => import('./pages/SuppliersPage').then((m) => ({ default: m.SuppliersPage })));

const NAV: Array<[string, string, string]> = [
  ['/', k('Map'), 'map'],
  ['/products', k('Products'), 'box'],
  ['/demand', k('Demand'), 'demand'],
  ['/prices', k('World prices'), 'prices'],
  ['/rules', k('Rules'), 'rules'],
  ['/buyers', k('Buyers'), 'buyers'],
  ['/deals', k('Deals'), 'deals'],
  ['/tracking', k('Tracking'), 'ships'],
  ['/payments', k('Payments'), 'payments'],
  ['/costs', k('Landed cost'), 'costs'],
  ['/suppliers', k('Suppliers'), 'suppliers'],
  ['/documents', k('Documents'), 'docs'],
  ['/alerts', k('Alerts'), 'bell'],
  ['/sources', k('Data sources'), 'sources'],
];

/** Which pages use the product and market pickers in the top bar */
const CONTEXT: Record<string, 'product' | 'both'> = { '/demand': 'product', '/prices': 'product', '/rules': 'both', '/buyers': 'both', '/costs': 'both' };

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

/** Number of unread alerts, checked when you change page, every few minutes, and after the Alerts page changes them */
function useUnread(path: string): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => api<AlertsResponse>('/api/alerts').then((r) => alive && setN(r.unread), () => {});
    load();
    const t = window.setInterval(load, 3 * 60_000);
    window.addEventListener('muara:alerts', load);
    return () => { alive = false; window.clearInterval(t); window.removeEventListener('muara:alerts', load); };
  }, [path]);
  return n;
}

export function Shell() {
  const { meta, product, market, setProduct, setMarket } = useApp();
  const loc = useLocation();
  const [, toggleTheme] = useTheme();
  const ctx = CONTEXT[loc.pathname];
  const unread = useUnread(loc.pathname);

  useEffect(() => {
    const item = NAV.find(([p]) => p === loc.pathname);
    document.title = item && item[0] !== '/' ? `${t(item[1])} · Muara` : 'Muara';
  }, [loc.pathname]);

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand"><Logo /><b>Muara</b></div>
        <nav aria-label={t('Sections')}>
          {NAV.map(([path, label, icon]) => (
            <NavLink key={path} to={path} end={path === '/'}
              className={({ isActive }) => (isActive ? 'cur' : undefined)}>
              <Icon name={icon} />{t(label)}
              {path === '/alerts' && unread > 0 && <span className="n badge" aria-label={t('{n} new', { n: unread })}>{unread}</span>}
            </NavLink>
          ))}
        </nav>
        <p className="railnote">{t('Live data from the UN, the World Bank, the IMF, OpenStreetMap and others. Carrier tracking needs a Terminal49 key.')}</p>
      </aside>
      <header className={`top${ctx ? '' : ' noctx'}`}>
        {ctx ? (
          <div className="ctx">
            <label>
              <span className="sr">{t('Product')}</span>
              <select value={product} onChange={(e) => setProduct(e.target.value)}>
                {meta.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            {ctx === 'both' && (
              <>
                <span className="sep" aria-hidden="true">{t('to')}</span>
                <label>
                  <span className="sr">{t('Market')}</span>
                  <select value={market} onChange={(e) => setMarket(e.target.value)}>
                    {meta.markets.map((m) => <option key={m.iso3} value={m.iso3}>{m.name}</option>)}
                  </select>
                </label>
              </>
            )}
          </div>
        ) : (
          <span className="toptitle">{t(NAV.find(([p]) => p === loc.pathname)?.[1] ?? '')}</span>
        )}
        <NavLink to="/alerts" className="iconbtn bell" aria-label={unread ? t('Alerts, {n} new', { n: unread }) : t('Alerts')}>
          <Icon name="bell" />{unread > 0 && <span className="bdot">{unread > 9 ? '9+' : unread}</span>}
        </NavLink>
        <button className="langbtn" onClick={() => setLang(lang() === 'id' ? 'en' : 'id')} aria-label={lang() === 'id' ? 'Switch to English' : 'Ganti ke Bahasa Indonesia'} title={lang() === 'id' ? 'English' : 'Bahasa Indonesia'}>
          <span className={lang() === 'en' ? 'on' : undefined}>EN</span><span className={lang() === 'id' ? 'on' : undefined}>ID</span>
        </button>
        <button className="iconbtn theme" onClick={toggleTheme} aria-label={t('Switch light or dark')}><Icon name="moon" /></button>
      </header>
      <main>
        <Suspense fallback={<div className="pad"><Loading /></div>}>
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
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="/prices" element={<PricesPage />} />
          <Route path="/payments" element={<PaymentsPage />} />
          <Route path="/suppliers" element={<SuppliersPage />} />
          <Route path="/products" element={<ProductsPage />} />
          <Route path="/products/:id" element={<ProductPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </main>
    </div>
  );
}
