import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type Meta } from './api';

interface AppState {
  meta: Meta;
  product: string;
  market: string;
  setProduct: (id: string) => void;
  setMarket: (iso3: string) => void;
  /** Reads the product list again, after you add or change a product */
  reloadMeta: () => Promise<void>;
  toast: (msg: string) => void;
}

const Ctx = createContext<AppState | null>(null);

function stored(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState('');
  const [product, setProductState] = useState(() => stored('muara.product', 'coffee'));
  const [market, setMarketState] = useState(() => stored('muara.market', 'MYS'));
  const [toastMsg, setToastMsg] = useState('');
  const timer = useRef<number>(0);

  const reloadMeta = useCallback(() => api<Meta>('/api/meta').then(setMeta, (e) => setError(e.message)), []);
  useEffect(() => { void reloadMeta(); }, [reloadMeta]);

  const setProduct = useCallback((id: string) => { setProductState(id); store('muara.product', id); }, []);
  const setMarket = useCallback((iso3: string) => { setMarketState(iso3); store('muara.market', iso3); }, []);
  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastMsg(''), 2600);
  }, []);

  if (error) return <div className="boot">Muara could not reach its server. {error}</div>;
  if (!meta) return <div className="boot">Loading Muara</div>;
  const p = meta.products.some((x) => x.id === product) ? product : meta.products[0]!.id;
  const m = meta.markets.some((x) => x.iso3 === market) ? market : meta.markets[0]!.iso3;

  return (
    <Ctx.Provider value={{ meta, product: p, market: m, setProduct, setMarket, toast, reloadMeta }}>
      {children}
      <div className={`toast${toastMsg ? ' on' : ''}`} role="status">{toastMsg}</div>
    </Ctx.Provider>
  );
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

/** Loads a server path. `pollMs` keeps reloading while `shouldPoll` says so. */
export function useLoad<T>(path: string | null, opts: { pollMs?: number; shouldPoll?: (d: T) => boolean } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(path));
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  const pollRef = useRef(opts);
  pollRef.current = opts;

  useEffect(() => {
    if (!path) { setData(null); setLoading(false); return; }
    let alive = true;
    let t = 0;
    setLoading(true);
    setError('');
    const run = () => {
      api<T>(path).then(
        (d) => {
          if (!alive) return;
          setData(d);
          setLoading(false);
          const { pollMs, shouldPoll } = pollRef.current;
          if (pollMs && shouldPoll?.(d)) t = window.setTimeout(run, pollMs);
        },
        (e) => {
          if (!alive) return;
          setError(e.message);
          setLoading(false);
        },
      );
    };
    run();
    return () => { alive = false; window.clearTimeout(t); };
  }, [path, n]);

  return { data, error, loading, reload, setData };
}
