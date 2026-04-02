import { MERCHANTS, normalizeMerchant } from "../config/merchants";

export interface CashbackResult {
  token: string;
  amount: number;
  valueUsd: number;
  rate: number;
}

export function calculateCashback(
  rawMerchant: string,
  amountUsd: number,
  tokenPrices: Record<string, number>,
  rateOverride?: number,
): CashbackResult | null {
  const key = normalizeMerchant(rawMerchant);
  if (!key) return null;

  const config = MERCHANTS[key];
  const price = tokenPrices[config.token];
  if (!price || price === 0) return null;

  const rate = rateOverride ?? config.cashbackRate;
  const cashbackUsd = amountUsd * rate;
  const tokenAmount = cashbackUsd / price;

  return {
    token: config.token,
    amount: tokenAmount,
    valueUsd: cashbackUsd,
    rate,
  };
}
