export interface MerchantConfig {
  token: string;
  cashbackRate: number;
}

export const MERCHANTS: Record<string, MerchantConfig> = {
  amazon: { token: "AMZN", cashbackRate: 0.02 },
  tesla: { token: "TSLA", cashbackRate: 0.02 },
  apple: { token: "AAPL", cashbackRate: 0.02 },
  netflix: { token: "NFLX", cashbackRate: 0.03 },
  spotify: { token: "SPOT", cashbackRate: 0.03 },
  "coca-cola": { token: "KO", cashbackRate: 0.05 },
  nvidia: { token: "NVDA", cashbackRate: 0.02 },
};

/** Normalize merchant name from Bridge webhook to our config key */
export function normalizeMerchant(raw: string): string | null {
  const lower = raw.toLowerCase().trim();
  for (const key of Object.keys(MERCHANTS)) {
    if (lower.includes(key)) return key;
  }
  return null;
}
