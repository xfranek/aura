// Fetch xStock prices from Backed.fi API once on app load
import { STOCK_LIST } from './stocks';

let priceCache = {};
let loaded = false;

export async function fetchAllPrices() {
  const results = await Promise.allSettled(
    STOCK_LIST.map(async (symbol) => {
      const res = await fetch(`https://api.backed.fi/api/v1/quotes/assets/${symbol}`);
      if (!res.ok) return null;
      const data = await res.json();
      return { symbol, bid: data.bid / 100, ask: data.ask / 100 };
    })
  );

  for (const r of results) {
    if (r.status === 'fulfilled' && r.value) {
      const { symbol, bid, ask } = r.value;
      priceCache[symbol] = { bid, ask, mid: (bid + ask) / 2 };
    }
  }
  loaded = true;
  return priceCache;
}

export function getPrice(symbol) {
  return priceCache[symbol] || null;
}

export function getMidPrice(symbol) {
  const p = priceCache[symbol];
  return p ? p.mid : null;
}

export function isPricesLoaded() {
  return loaded;
}
