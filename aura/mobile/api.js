// api.js — Backend REST client
import { Platform } from 'react-native';

function stripTrailingSlash(value) {
  return value.endsWith('/') ? value.slice(0, -1) : value;
}

function normalizeHttpBase(raw) {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) return stripTrailingSlash(trimmed);
  return `http://${trimmed}`;
}

function resolveApiBase() {
  const envBase = process.env.EXPO_PUBLIC_API_BASE_URL || process.env.EXPO_PUBLIC_BACKEND_BASE_URL;
  if (envBase) {
    const normalized = normalizeHttpBase(envBase);
    if (normalized) return normalized;
  }

  return Platform.OS === 'android'
    ? 'http://10.0.2.2:3000'
    : 'http://127.0.0.1:3000';
}

const BASE = resolveApiBase();

function toWsUrl(baseUrl) {
  return baseUrl.startsWith('https://') ? baseUrl.replace(/^https:\/\//, 'wss://') + '/ws' : baseUrl.replace(/^http:\/\//, 'ws://') + '/ws';
}

let token = null;

export function setToken(t) { token = t; }
export function getToken() { return token; }

async function req(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { ...opts, headers: { ...headers, ...opts.headers } });
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return res.json();
}

export const api = {
  // Auth / Demo
  demoSetup:  ()              => req('/api/demo/setup', { method: 'POST' }),
  login:      (email, pw)     => req('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password: pw }) }),
  register:   (email, pw)     => req('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password: pw }) }),
  simulate:   (merchant, amt) => req('/api/demo/simulate', { method: 'POST', body: JSON.stringify({ merchant, amount: amt }) }),

  // Data
  portfolio:    ()                    => req('/api/portfolio'),
  transactions: (limit = 50, off = 0) => req(`/api/transactions?limit=${limit}&offset=${off}`),
  card:         ()                    => req('/api/card/details'),
  perks:        ()                    => req('/api/perks'),
  scanPerksQr:  (qrContent)           => req('/api/perks/scan-qr', { method: 'POST', body: JSON.stringify({ qrContent }) }),
  scanPerksCode:(code)                => req('/api/perks/scan-code', { method: 'POST', body: JSON.stringify({ code }) }),

  // Actions
  createCard:   ()            => req('/api/card/create', { method: 'POST' }),
  cardStatus:   ()            => req('/api/card/status'),
  provisionCard:()            => req('/api/card/provision', { method: 'POST' }),
  freezeCard:   (freeze)      => req('/api/card/freeze', { method: 'POST', body: JSON.stringify({ freeze }) }),
  ephemeralKey: (client_nonce) => req('/api/card/ephemeral-key', { method: 'POST', body: JSON.stringify({ client_nonce }) }),
  deposit:      (token)       => req('/api/portfolio/deposit', { method: 'POST', body: JSON.stringify({ token }) }),
  depositCash:  (amount)      => req('/api/portfolio/deposit/cash', { method: 'POST', body: JSON.stringify({ amount }) }),
  buyStock:     (token, amountUsd) => req('/api/portfolio/buy', { method: 'POST', body: JSON.stringify({ token, amountUsd }) }),
  sellStock:    (token, shares)    => req('/api/portfolio/sell', { method: 'POST', body: JSON.stringify({ token, shares }) }),
};

export const WS_URL = toWsUrl(BASE);
