// Shared financial data used across screens

export const CREDIT_LINE = {
  totalLimit:    14200,
  borrowed:      2148.50,
  interest:      18.42,
  maxLtv:        70,
  cardNumber:    '4532 7291 0384 4729',
  cardLast4:     '4729',
  cardExpiry:    '09/28',
  cardCvv:       '341',
};

// Derived values
CREDIT_LINE.available = CREDIT_LINE.totalLimit - CREDIT_LINE.borrowed;
CREDIT_LINE.utilizationPct = Math.round((CREDIT_LINE.borrowed / CREDIT_LINE.totalLimit) * 100);

export const SPENDING_PORTFOLIO = {
  totalValue:   2860,
  gainAmount:   143.80,
  gainLabel:    'this month',
};

export const PORTFOLIO = [
  { symbol: 'AAPLx',  detail: '42 shares',  value: 7250,   change: 4.2,  collateral: true,  boughtValue: 6520,  cashbackValue: 730   },
  { symbol: 'MSFTx',  detail: '15 shares',  value: 5120,   change: 1.1,  collateral: true,  boughtValue: 4610,  cashbackValue: 510   },
  { symbol: 'NFLXx',  detail: '8 shares',   value: 2890,   change: 2.3,  collateral: true,  boughtValue: 2540,  cashbackValue: 350   },
  { symbol: 'TSLAx',  detail: '12 shares',  value: 1540,   change: -0.8, collateral: false, boughtValue: 1390,  cashbackValue: 150   },
  { symbol: 'NVDAx',  detail: '25 shares',  value: 14800,  change: 5.6,  collateral: true,  boughtValue: 13920, cashbackValue: 880   },
  { symbol: 'AMZNx',  detail: '3 shares',   value: 1100,   change: -0.4, collateral: false, boughtValue: 860,   cashbackValue: 240   },
];

// Derived portfolio totals
export const PORTFOLIO_SUMMARY = {
  totalValue:      PORTFOLIO.reduce((s, p) => s + p.value, 0),
  totalBought:     PORTFOLIO.reduce((s, p) => s + p.boughtValue, 0),
  totalCashback:   PORTFOLIO.reduce((s, p) => s + p.cashbackValue, 0),
  totalCollateral: PORTFOLIO.filter(p => p.collateral).reduce((s, p) => s + p.value, 0),
  gainAmount:      1240,
  gainLabel:       'this month',
};

export const CASHBACK_HISTORY = [
  {
    date: 'Today',
    items: [
      { name: 'Coca-Cola',    time: '14:20', amount: '-$2.50',    cashback: '+$1.25',  symbol: 'KOx' },
      { name: 'Amazon',       time: '11:05', amount: '-$18.40',   cashback: '+$9.20',  symbol: 'AMZNx' },
    ],
  },
  {
    date: 'Yesterday',
    items: [
      { name: 'Apple Store',  time: '16:42', amount: '-$149.00',  cashback: '+$14.90', symbol: 'AAPLx' },
      { name: 'Walmart',      time: '09:15', amount: '-$67.30',   cashback: '+$6.73',  symbol: 'WMTx' },
    ],
  },
  {
    date: 'Sun, Mar 30',
    items: [
      { name: 'Netflix',      time: '00:00', amount: '-$11.99',   cashback: '+$3.60',  symbol: 'NFLXx' },
      { name: 'McDonald\'s',  time: '00:00', amount: '-$15.49',   cashback: '+$4.65',  symbol: 'MCDx' },
    ],
  },
  {
    date: 'Fri, Mar 28',
    items: [
      { name: 'Amazon',       time: '19:33', amount: '-$34.99',   cashback: '+$3.50',  symbol: 'AMZNx' },
    ],
  },
];

// Derived monthly summary from history data
function sumHistory(field) {
  return CASHBACK_HISTORY.reduce((sum, group) =>
    sum + group.items.reduce((s, tx) => s + parseFloat(tx[field].replace(/[^0-9.\-]/g, '')), 0),
  0);
}

export const MONTHLY_SUMMARY = {
  earnedMonth: sumHistory('cashback'),
  earnedYear:  487.30,
};

// Perks — each perk requires holding a certain number of shares of a stock
export const PERKS = [
  { id: 'netflix',   symbol: 'NFLXx',  brand: 'Netflix',        discount: '30% off',   benefit: 'Premium monthly subscription',   required: 5,  active: true  },
  { id: 'apple',     symbol: 'AAPLx',  brand: 'Apple',          discount: '15% off',   benefit: 'Apple Store purchases',          required: 20, active: true  },
  { id: 'amazon',    symbol: 'AMZNx',  brand: 'Amazon',         discount: 'Free Ship', benefit: 'Unlimited priority delivery',     required: 2,  active: false },
  { id: 'nvidia',    symbol: 'NVDAx',  brand: 'NVIDIA',         discount: '20% off',   benefit: 'GeForce NOW subscription',        required: 10, active: false },
  { id: 'microsoft', symbol: 'MSFTx',  brand: 'Microsoft',      discount: '25% off',   benefit: 'Microsoft 365 annual plan',       required: 10, active: false },
  { id: 'tesla',     symbol: 'TSLAx',  brand: 'Tesla',          discount: '10% off',   benefit: 'Supercharger network credits',    required: 20, active: false },
  { id: 'mcdonalds', symbol: 'MCDx',   brand: "McDonald's",     discount: '15% off',   benefit: 'Mobile orders worldwide',         required: 5,  active: false },
  { id: 'coca-cola', symbol: 'KOx',    brand: 'Coca-Cola',      discount: '20% off',   benefit: 'Coca-Cola store merchandise',     required: 15, active: false },
  { id: 'walmart',   symbol: 'WMTx',   brand: 'Walmart',        discount: 'Free Ship', benefit: 'Walmart+ membership',             required: 5,  active: false },
  { id: 'meta',      symbol: 'METAx',  brand: 'Meta',           discount: '50% off',   benefit: 'Quest Pro accessories',           required: 8,  active: false },
];

// Helper: get shares held for a symbol from portfolio
export function getSharesHeld(symbol) {
  const item = PORTFOLIO.find(p => p.symbol === symbol);
  if (!item) return 0;
  return parseInt(item.detail) || 0;
}

// Format helpers
export function fmtUsd(n) {
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtUsdWhole(n) {
  return '$' + Math.round(n).toLocaleString('en-US');
}

export function fmtUsdParts(n) {
  const [whole, dec] = n.toFixed(2).split('.');
  return { whole: '$' + Number(whole).toLocaleString('en-US'), decimals: '.' + dec };
}
