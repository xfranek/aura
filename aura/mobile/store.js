// store.js — App state from backend + WebSocket real-time updates
import { createContext, useContext, useState, useRef, useCallback } from 'react';
import { api, setToken, WS_URL } from './api';
import { fetchAllPrices, getMidPrice } from './prices';

const Ctx = createContext();

// Enrich portfolio positions with Backed.fi prices when oracle returns 0
function enrichWithPrices(data) {
  if (!data || !data.positions) return data;
  const positions = data.positions.map(p => {
    if (p.priceUSD > 0) return p; // oracle price is fine
    const backedPrice = getMidPrice(p.token + 'x');
    if (!backedPrice) return p;
    const vault = Number(p.balance) || 0;
    const wallet = Number(p.walletBalance) || 0;
    const total = vault + wallet;
    return {
      ...p,
      priceUSD: backedPrice,
      valueUSD: total * backedPrice,
      vaultValueUSD: vault * backedPrice,
      walletValueUSD: wallet * backedPrice,
    };
  });
  const cashBalance = Number(data.cashBalance) || 0;
  const totalValueUSD = positions.reduce((s, p) => s + (p.valueUSD || 0), 0) + cashBalance;
  const totalCollateralValueUSD = positions.reduce((s, p) => s + (p.vaultValueUSD || 0), 0);
  const maxBorrow = positions.reduce((s, p) => s + (p.vaultValueUSD || 0) * (p.ltv || 0), 0);
  const totalDebtUSD = data.totalDebtUSD || 0;
  return {
    ...data,
    positions,
    totalValueUSD,
    totalCollateralValueUSD,
    netBalanceUSD: totalValueUSD - totalDebtUSD,
    availableBorrowUSD: Math.max(0, maxBorrow - totalDebtUSD),
  };
}

export function AppProvider({ children }) {
  const [ready, setReady]               = useState(false);
  const [error, setError]               = useState(null);
  const [user, setUser]                 = useState(null);
  const [portfolio, setPortfolio]       = useState(null);
  const [transactions, setTransactions] = useState(null);
  const [card, setCard]                 = useState(null);
  const [perks, setPerks]               = useState(null);
  const [loggingIn, setLoggingIn]       = useState(false);

  const wsRef    = useRef(null);
  const tokenRef = useRef(null);

  // ── Individual refreshers ──

  const refreshPortfolio = useCallback(() =>
    api.portfolio().then(data => setPortfolio(enrichWithPrices(data))).catch(e => console.warn('portfolio:', e.message)),
  []);
  const refreshTransactions = useCallback(() => api.transactions().then(setTransactions).catch(e => console.warn('tx:', e.message)), []);
  const refreshCard         = useCallback(() => api.card().then(setCard).catch(e => console.warn('card:', e.message)), []);
  const refreshPerks        = useCallback(() => api.perks().then(setPerks).catch(e => console.warn('perks:', e.message)), []);

  const refreshAll = useCallback(
    () => Promise.allSettled([refreshPortfolio(), refreshTransactions(), refreshCard(), refreshPerks()]),
    [refreshPortfolio, refreshTransactions, refreshCard, refreshPerks],
  );

  // ── Auth: login or register ──

  async function login(email, password) {
    setLoggingIn(true);
    setError(null);
    try {
      // Try login first, fall back to register
      let res;
      try {
        res = await api.login(email, password);
      } catch {
        res = await api.register(email, password);
      }

      setToken(res.token);
      tokenRef.current = res.token;
      setUser(res.user);
      setReady(true);

      // Fetch Backed.fi prices first, then load data
      await fetchAllPrices().catch(() => {});
      refreshAll();
      connectWs();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoggingIn(false);
    }
  }

  async function useDemo() {
    setLoggingIn(true);
    setError(null);
    try {
      const res = await api.demoSetup();
      setToken(res.token);
      tokenRef.current = res.token;
      setUser(res.user);
      setReady(true);

      await fetchAllPrices().catch(() => {});
      await refreshAll();
      connectWs();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoggingIn(false);
    }
  }

  // ── WebSocket ──

  function connectWs() {
    try {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;
      ws.onopen = () => { if (tokenRef.current) ws.send(tokenRef.current); };
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === 'payment') refreshAll();
        } catch { /* ignore */ }
      };
      ws.onclose = () => { wsRef.current = null; setTimeout(connectWs, 3000); };
      ws.onerror = () => {};
    } catch {
      setTimeout(connectWs, 5000);
    }
  }

  return (
    <Ctx.Provider value={{
      ready, error, loggingIn, user, login, useDemo,
      portfolio, transactions, card, perks,
      refreshAll, refreshPortfolio, refreshTransactions, refreshCard, refreshPerks,
    }}>
      {children}
    </Ctx.Provider>
  );
}

export function useApp() { return useContext(Ctx); }
