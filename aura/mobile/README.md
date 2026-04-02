# Aura Mobile App

React Native (Expo) app — the consumer-facing interface for the Aura neobank.

## Screens

| Screen | What it shows |
|--------|-------------|
| **Login** | Sign in or one-tap demo portfolio setup |
| **Home** | Portfolio value, virtual card, recent transactions |
| **Portfolio** | Stock holdings with real-time prices |
| **Card** | Virtual card details, transaction feed |
| **Wealth** | Deposit / withdraw flow |
| **Perks** | xPerx shareholder perks — catalog, eligibility, QR scanner |

## Quick Start

```bash
npm install
npm run ios          # or: npx expo start
```

Requires the Aura backend running on `localhost:3000`.

## Key Files

| File | Purpose |
|------|---------|
| `App.js` | Navigation + font loading |
| `store.js` | Global state (Zustand-style) — auth, portfolio, transactions |
| `api.js` | Backend API client |
| `screens/PerksScreen.js` | xPerx integration — perk cards + QR code scanner |
| `screens/HomeScreen.js` | Portfolio summary + card + recent activity |
| `components/PerksScannerModal.js` | Camera-based QR scanner for Berkshire verification |

## Environment

The app connects to the Aura backend at `localhost:3000` by default. For physical devices, set `EXPO_PUBLIC_API_BASE_URL` to your LAN IP.
